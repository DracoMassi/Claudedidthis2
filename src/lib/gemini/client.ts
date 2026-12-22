import { toBase64 } from '../bytes';
import { AuthError, BlockedError, NetworkError, RateLimitError, ServerBusyError } from '../errors';

export type GeminiFilePart = { mime: string; data: Uint8Array };
export type Msg = { role: 'user' | 'model'; text: string; files?: GeminiFilePart[] };
export type GeminiResult = { text: string; finishReason?: string };

/** Statuts qui signalent une surcharge ou une panne passagère : on réessaie. */
export const RETRYABLE_STATUS = new Set([500, 502, 503, 504, 529]);

async function retryAfterSec(r: Response): Promise<number> {
  const h = Number(r.headers.get('retry-after'));
  if (Number.isFinite(h) && h > 0) return Math.ceil(h);
  try {
    const j = (await r.clone().json()) as { error?: { details?: { retryDelay?: string }[] } };
    const d = j.error?.details?.find((x) => typeof x.retryDelay === 'string')?.retryDelay;
    const m = d?.match(/(\d+(?:\.\d+)?)s/);
    if (m) return Math.ceil(Number(m[1]));
  } catch { /* corps absent */ }
  return 30;
}

type PostOpts = { key: string; model: string; body: unknown; fetchImpl?: typeof fetch };

/** Envoie un corps `generateContent` à Gemini ; renvoie le texte ET la raison d'arrêt ; traduit les échecs en erreurs typées. */
export async function postGeminiDetailed(o: PostOpts): Promise<GeminiResult> {
  const f = o.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  let r: Response;
  try {
    r = await f(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(o.model)}:generateContent?key=${encodeURIComponent(o.key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(o.body),
    });
  } catch {
    // Une erreur CORS peut masquer un 503 : on ne dit jamais « clé invalide » ici.
    throw new NetworkError("Gemini n'a pas répondu");
  }
  if (r.status === 429) throw new RateLimitError(await retryAfterSec(r));
  if (r.status === 401 || r.status === 403) throw new AuthError('Clé refusée');
  if (r.status === 400 && /api key/i.test(await r.clone().text())) throw new AuthError('Clé refusée');
  if (RETRYABLE_STATUS.has(r.status)) throw new ServerBusyError(r.status);
  if (!r.ok) throw new NetworkError(`Gemini a répondu ${r.status}`);
  const j = (await r.json()) as {
    candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[];
    promptFeedback?: { blockReason?: string };
  };
  const cand = j.candidates?.[0];
  const text = cand?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  const finishReason = cand?.finishReason;
  if (!text) {
    if (j.promptFeedback?.blockReason) throw new BlockedError(j.promptFeedback.blockReason);
    if (finishReason && ['SAFETY', 'RECITATION', 'PROHIBITED_CONTENT', 'BLOCKLIST'].includes(finishReason)) throw new BlockedError(finishReason);
    throw new NetworkError('Réponse vide de Gemini');
  }
  return { text, finishReason };
}

/** Comme postGeminiDetailed, mais ne renvoie que le texte. */
export async function postGemini(o: PostOpts): Promise<string> {
  return (await postGeminiDetailed(o)).text;
}

/**
 * Envoie un corps `streamGenerateContent?alt=sse` à Gemini et transmet le texte accumulé
 * à chaque morceau reçu. Retombe sur la lecture JSON standard si le corps n'est pas un flux SSE.
 */
export async function postGeminiStreamDetailed(
  o: PostOpts & { onChunk?: (accumulatedText: string) => void },
): Promise<GeminiResult> {
  const f = o.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  let r: Response;
  try {
    r = await f(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(o.model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(o.key)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(o.body),
      },
    );
  } catch {
    throw new NetworkError("Gemini n'a pas répondu");
  }
  if (r.status === 429) throw new RateLimitError(await retryAfterSec(r));
  if (r.status === 401 || r.status === 403) throw new AuthError('Clé refusée');
  if (r.status === 400 && /api key/i.test(await r.clone().text())) throw new AuthError('Clé refusée');
  if (RETRYABLE_STATUS.has(r.status)) throw new ServerBusyError(r.status);
  if (!r.ok) throw new NetworkError(`Gemini a répondu ${r.status}`);

  const ct = (r.headers?.get?.('content-type') ?? '').toLowerCase();
  const hasReader = !!r.body && typeof r.body.getReader === 'function';
  if (!hasReader || (ct && !ct.includes('event-stream') && ct.includes('application/json'))) {
    const j = (await r.json()) as {
      candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[];
      promptFeedback?: { blockReason?: string };
    };
    const cand = j.candidates?.[0];
    const text = cand?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    const finishReason = cand?.finishReason;
    if (!text) {
      if (j.promptFeedback?.blockReason) throw new BlockedError(j.promptFeedback.blockReason);
      if (finishReason && ['SAFETY', 'RECITATION', 'PROHIBITED_CONTENT', 'BLOCKLIST'].includes(finishReason)) throw new BlockedError(finishReason);
      throw new NetworkError('Réponse vide de Gemini');
    }
    o.onChunk?.(text);
    return { text, finishReason };
  }

  const reader = r.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let accumulated = '';
  let finishReason: string | undefined;
  let blockReason: string | undefined;

  const consumeEvent = (rawEvent: string) => {
    for (const line of rawEvent.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const j = JSON.parse(payload) as {
          candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[];
          promptFeedback?: { blockReason?: string };
        };
        if (j.promptFeedback?.blockReason) blockReason = j.promptFeedback.blockReason;
        const cand = j.candidates?.[0];
        if (cand?.finishReason) finishReason = cand.finishReason;
        const delta = cand?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
        if (delta) {
          accumulated += delta;
          o.onChunk?.(accumulated);
        }
      } catch {
        /* fragment partiel ignoré */
      }
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
    let sep = buffer.indexOf('\n\n');
    while (sep !== -1) {
      consumeEvent(buffer.slice(0, sep));
      buffer = buffer.slice(sep + 2);
      sep = buffer.indexOf('\n\n');
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) consumeEvent(buffer);

  if (!accumulated && buffer.trim().startsWith('{')) {
    try {
      const j = JSON.parse(buffer.trim()) as {
        candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[];
        promptFeedback?: { blockReason?: string };
      };
      if (j.promptFeedback?.blockReason) blockReason = j.promptFeedback.blockReason;
      const cand = j.candidates?.[0];
      if (cand?.finishReason) finishReason = cand.finishReason;
      const plainText = cand?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
      if (plainText) {
        accumulated = plainText;
        o.onChunk?.(accumulated);
      }
    } catch {
      /* pas un JSON complet */
    }
  }

  if (!accumulated) {
    if (blockReason) throw new BlockedError(blockReason);
    if (finishReason && ['SAFETY', 'RECITATION', 'PROHIBITED_CONTENT', 'BLOCKLIST'].includes(finishReason)) throw new BlockedError(finishReason);
    throw new NetworkError('Réponse vide de Gemini');
  }
  return { text: accumulated, finishReason };
}

export function buildBody(system: string, messages: Msg[]): unknown {
  return {
    systemInstruction: { parts: [{ text: system }] },
    contents: messages.map((m) => ({
      role: m.role,
      parts: [
        ...(m.files?.length ? m.files.map((f) => ({ inlineData: { mimeType: f.mime, data: toBase64(f.data) } })) : []),
        { text: m.text },
      ],
    })),
    generationConfig: { responseMimeType: 'application/json', temperature: 0.3 },
  };
}

export function callGemini(o: { key: string; model: string; system: string; messages: Msg[]; fetchImpl?: typeof fetch }): Promise<string> {
  return postGemini({ key: o.key, model: o.model, fetchImpl: o.fetchImpl, body: buildBody(o.system, o.messages) });
}
