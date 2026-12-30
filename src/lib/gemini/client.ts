import { toBase64 } from '../bytes';
import { AuthError, BlockedError, NetworkError, RateLimitError, ServerBusyError } from '../errors';
import { isAbortError, withTimeoutSignal } from '../net';
import type { TokenUsage } from './journal';

export type GeminiFilePart = { mime: string; data: Uint8Array; fileUri?: string };
export type Msg = { role: 'user' | 'model'; text: string; files?: GeminiFilePart[] };
export type GeminiResult = { text: string; finishReason?: string; usage?: TokenUsage };

/** Statuts qui signalent une surcharge ou une panne passagère : on réessaie. */
export const RETRYABLE_STATUS = new Set([500, 502, 503, 504, 529]);
export const DEFAULT_GEMINI_TIMEOUT_MS = 90_000;
export const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 60_000;

type RawUsageMetadata = {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  totalTokenCount?: number;
  cachedContentTokenCount?: number;
};

type RawGeminiPayload = {
  candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: RawUsageMetadata;
};

function parseUsage(u?: RawUsageMetadata): TokenUsage | undefined {
  if (!u || typeof u !== 'object') return undefined;
  const promptTokens = Number(u.promptTokenCount ?? 0);
  const candidatesTokens = Number(u.candidatesTokenCount ?? 0);
  const totalTokens = Number(u.totalTokenCount ?? promptTokens + candidatesTokens);
  if (!Number.isFinite(totalTokens) || totalTokens <= 0) return undefined;
  const cachedTokens = Number(u.cachedContentTokenCount ?? 0);
  return {
    promptTokens: Number.isFinite(promptTokens) ? promptTokens : 0,
    candidatesTokens: Number.isFinite(candidatesTokens) ? candidatesTokens : 0,
    totalTokens,
    ...(Number.isFinite(cachedTokens) && cachedTokens > 0 ? { cachedTokens } : {}),
  };
}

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

type PostOpts = {
  key: string;
  model: string;
  body: unknown;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
};

/** Envoie un corps `generateContent` à Gemini ; renvoie le texte, la raison d'arrêt et les tokens consommés. */
export async function postGeminiDetailed(o: PostOpts): Promise<GeminiResult> {
  const f = o.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const comp = withTimeoutSignal(o.signal, o.timeoutMs ?? DEFAULT_GEMINI_TIMEOUT_MS);
  try {
    let r: Response;
    try {
      r = await f(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(o.model)}:generateContent?key=${encodeURIComponent(o.key)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(o.body),
        signal: comp.signal,
      });
    } catch (err) {
      if (comp.didTimeout()) throw new NetworkError("Gemini n'a pas répondu à temps");
      if (isAbortError(err) || o.signal?.aborted) throw err;
      // Une erreur CORS peut masquer un 503 : on ne dit jamais « clé invalide » ici.
      throw new NetworkError("Gemini n'a pas répondu");
    }
    if (r.status === 429) throw new RateLimitError(await retryAfterSec(r));
    if (r.status === 401 || r.status === 403) throw new AuthError('Clé refusée');
    if (r.status === 400 && /api key/i.test(await r.clone().text())) throw new AuthError('Clé refusée');
    if (RETRYABLE_STATUS.has(r.status)) throw new ServerBusyError(r.status);
    if (!r.ok) throw new NetworkError(`Gemini a répondu ${r.status}`);
    const j = (await r.json()) as RawGeminiPayload;
    const cand = j.candidates?.[0];
    const text = cand?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    const finishReason = cand?.finishReason;
    const usage = parseUsage(j.usageMetadata);
    if (!text) {
      if (j.promptFeedback?.blockReason) throw new BlockedError(j.promptFeedback.blockReason);
      if (finishReason && ['SAFETY', 'RECITATION', 'PROHIBITED_CONTENT', 'BLOCKLIST'].includes(finishReason)) throw new BlockedError(finishReason);
      throw new NetworkError('Réponse vide de Gemini');
    }
    return { text, finishReason, ...(usage ? { usage } : {}) };
  } finally {
    comp.cleanup();
  }
}

/** Comme postGeminiDetailed, mais ne renvoie que le texte. */
export async function postGemini(o: PostOpts): Promise<string> {
  return (await postGeminiDetailed(o)).text;
}

export const NANO_BANANA_MODEL = 'gemini-3.1-flash-lite-image';

/**
 * Génère une illustration raster (PNG/JPEG) via Nano Banana (`gemini-3.1-flash-lite-image`)
 * pour les cas exceptionnels où un schéma vectoriel SVG ne suffit pas (ex. anatomie, illustration organique).
 */
export async function generateNanoBananaImage(o: {
  key: string;
  prompt: string;
  sourceImage?: { mime: string; data: Uint8Array };
  model?: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<{ dataUrl: string; mime: string }> {
  const f = o.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const model = (o.model || NANO_BANANA_MODEL).trim();
  const parts: unknown[] = [];
  if (o.sourceImage) {
    parts.push({
      inlineData: {
        mimeType: o.sourceImage.mime,
        data: toBase64(o.sourceImage.data),
      },
    });
  }
  parts.push({ text: o.prompt });

  const comp = withTimeoutSignal(o.signal, o.timeoutMs ?? DEFAULT_GEMINI_TIMEOUT_MS);
  try {
    let r: Response;
    try {
      r = await f(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(o.key)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts }],
            generationConfig: {
              responseModalities: ['IMAGE'],
            },
          }),
          signal: comp.signal,
        },
      );
    } catch (err) {
      if (comp.didTimeout()) throw new NetworkError('Nano Banana n’a pas répondu à temps.');
      if (isAbortError(err) || o.signal?.aborted) throw err;
      throw new NetworkError('Nano Banana n’a pas répondu.');
    }
    if (r.status === 429) throw new RateLimitError(await retryAfterSec(r));
    if (r.status === 401 || r.status === 403) throw new AuthError('Clé refusée (vérifie que la facturation est active pour la génération d’images).');
    if (RETRYABLE_STATUS.has(r.status)) throw new ServerBusyError(r.status);
    if (!r.ok) {
      const txt = await r.text().catch(() => '');
      throw new NetworkError(`Nano Banana a répondu ${r.status}${txt && txt.length < 180 ? ` : ${txt}` : ''}`);
    }
    const j = (await r.json()) as {
      candidates?: {
        content?: {
          parts?: { inlineData?: { mimeType?: string; data?: string }; text?: string }[];
        };
      }[];
    };
    const imgPart = j.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
    if (!imgPart?.inlineData?.data) {
      throw new NetworkError('Nano Banana n’a renvoyé aucune image (vérifie l’accès au modèle image sur ta clé).');
    }
    const mime = imgPart.inlineData.mimeType || 'image/png';
    return {
      mime,
      dataUrl: `data:${mime};base64,${imgPart.inlineData.data}`,
    };
  } finally {
    comp.cleanup();
  }
}

/**
 * Envoie un corps `streamGenerateContent?alt=sse` à Gemini et transmet le texte accumulé
 * à chaque morceau reçu. Le délai d'inactivité est réinitialisé à chaque fragment reçu.
 */
export async function postGeminiStreamDetailed(
  o: PostOpts & { onChunk?: (accumulatedText: string) => void },
): Promise<GeminiResult> {
  const f = o.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const comp = withTimeoutSignal(o.signal, o.timeoutMs ?? DEFAULT_STREAM_IDLE_TIMEOUT_MS);
  try {
    let r: Response;
    try {
      r = await f(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(o.model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(o.key)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(o.body),
          signal: comp.signal,
        },
      );
    } catch (err) {
      if (comp.didTimeout()) throw new NetworkError("Gemini n'a pas répondu à temps");
      if (isAbortError(err) || o.signal?.aborted) throw err;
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
      const j = (await r.json()) as RawGeminiPayload;
      const cand = j.candidates?.[0];
      const text = cand?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
      const finishReason = cand?.finishReason;
      const usage = parseUsage(j.usageMetadata);
      if (!text) {
        if (j.promptFeedback?.blockReason) throw new BlockedError(j.promptFeedback.blockReason);
        if (finishReason && ['SAFETY', 'RECITATION', 'PROHIBITED_CONTENT', 'BLOCKLIST'].includes(finishReason)) throw new BlockedError(finishReason);
        throw new NetworkError('Réponse vide de Gemini');
      }
      o.onChunk?.(text);
      return { text, finishReason, ...(usage ? { usage } : {}) };
    }

    const reader = r.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let accumulated = '';
    let finishReason: string | undefined;
    let blockReason: string | undefined;
    let usage: TokenUsage | undefined;

    const consumeEvent = (rawEvent: string) => {
      for (const line of rawEvent.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const j = JSON.parse(payload) as RawGeminiPayload;
          if (j.promptFeedback?.blockReason) blockReason = j.promptFeedback.blockReason;
          const u = parseUsage(j.usageMetadata);
          if (u) usage = u;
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

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        comp.resetTimer();
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
        let sep = buffer.indexOf('\n\n');
        while (sep !== -1) {
          consumeEvent(buffer.slice(0, sep));
          buffer = buffer.slice(sep + 2);
          sep = buffer.indexOf('\n\n');
        }
      }
    } catch (err) {
      if (comp.didTimeout()) throw new NetworkError("Le flux Gemini a été interrompu (délai dépassé)");
      if (isAbortError(err) || o.signal?.aborted) throw err;
      throw new NetworkError("Le flux Gemini a été interrompu");
    }

    buffer += decoder.decode();
    if (buffer.trim()) consumeEvent(buffer);

    if (!accumulated && buffer.trim().startsWith('{')) {
      try {
        const j = JSON.parse(buffer.trim()) as RawGeminiPayload;
        if (j.promptFeedback?.blockReason) blockReason = j.promptFeedback.blockReason;
        const u = parseUsage(j.usageMetadata);
        if (u) usage = u;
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
    return { text: accumulated, finishReason, ...(usage ? { usage } : {}) };
  } finally {
    comp.cleanup();
  }
}

export function buildBody(system: string, messages: Msg[]): unknown {
  return {
    systemInstruction: { parts: [{ text: system }] },
    contents: messages.map((m) => ({
      role: m.role,
      parts: [
        ...(m.files?.length
          ? m.files.map((f) => (f.fileUri
            ? { fileData: { mimeType: f.mime, fileUri: f.fileUri } }
            : { inlineData: { mimeType: f.mime, data: toBase64(f.data) } }))
          : []),
        { text: m.text },
      ],
    })),
    generationConfig: { responseMimeType: 'application/json', temperature: 0.3 },
  };
}

export function callGemini(o: { key: string; model: string; system: string; messages: Msg[]; fetchImpl?: typeof fetch }): Promise<string> {
  return postGemini({ key: o.key, model: o.model, fetchImpl: o.fetchImpl, body: buildBody(o.system, o.messages) });
}
