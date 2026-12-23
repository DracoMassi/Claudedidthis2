import { toBase64 } from '../bytes';
import { sha256Hex } from '../hash';
import { isAbortError, withTimeoutSignal } from '../net';

/**
 * Cache et client Gemini Files API : évite de ré-envoyer plusieurs Mo de PDF en base64
 * à chaque lot de scan, chaque partie de génération ou chaque tour de correction.
 * En cas d'indisponibilité ou d'erreur CORS/upload, repli transparent sur `inlineData`.
 */
export const DEFAULT_FILES_API_THRESHOLD = 1024 * 1024; // 1 Mo
const FILES_TTL_MS = 46 * 3600_000; // Les fichiers Gemini expirent après 48 h (marge de sécurité de 2 h).
const STORAGE_KEY = 'sequentia.geminiFiles';
const UPLOAD_TIMEOUT_MS = 60_000;

export type CachedGeminiFile = {
  hash: string;
  mime: string;
  fileUri: string;
  name?: string;
  expiresAt: number;
};

export type GeminiInlineOrFilePart =
  | { inlineData: { mimeType: string; data: string } }
  | { fileData: { mimeType: string; fileUri: string } };

let memoryCache = new Map<string, CachedGeminiFile>();
const inflightUploads = new Map<string, Promise<string | null>>();

function readStore(): Map<string, CachedGeminiFile> {
  const out = new Map<string, CachedGeminiFile>();
  const now = Date.now();
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, CachedGeminiFile>;
    if (raw && typeof raw === 'object') {
      for (const [k, v] of Object.entries(raw)) {
        if (v && typeof v.fileUri === 'string' && typeof v.expiresAt === 'number' && v.expiresAt > now) {
          out.set(k, v);
        }
      }
    }
  } catch { /* stockage indisponible */ }
  for (const [k, v] of memoryCache.entries()) {
    if (v.expiresAt > now) out.set(k, v);
  }
  return out;
}

function writeStore(map: Map<string, CachedGeminiFile>): void {
  const now = Date.now();
  const pruned = new Map<string, CachedGeminiFile>();
  for (const [k, v] of map.entries()) {
    if (v.expiresAt > now) pruned.set(k, v);
  }
  memoryCache = pruned;
  try {
    if (pruned.size === 0) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(pruned.entries())));
  } catch { /* ignoré */ }
}

function cacheKeyFor(hash: string, keyFingerprint: string): string {
  return `${keyFingerprint}:${hash}`;
}

async function keyScope(apiKey: string): Promise<string> {
  const h = await sha256Hex(new TextEncoder().encode(apiKey));
  return h.slice(0, 12);
}

export function clearGeminiFileCache(): void {
  memoryCache.clear();
  inflightUploads.clear();
  try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignoré */ }
}

export async function getCachedGeminiFileUri(
  apiKey: string,
  data: Uint8Array,
  now = Date.now(),
): Promise<string | null> {
  if (!apiKey) return null;
  const [hash, scope] = await Promise.all([sha256Hex(data), keyScope(apiKey)]);
  const entry = readStore().get(cacheKeyFor(hash, scope));
  if (!entry || entry.expiresAt <= now) return null;
  return entry.fileUri;
}

/**
 * Envoie un binaire via l'API Files de Gemini (upload multipart simple) et met en cache
 * son `fileUri` pendant 46 h. Renvoie `null` en cas d'échec afin de permettre un repli `inlineData`.
 */
export async function uploadGeminiFile(o: {
  key: string;
  mime: string;
  data: Uint8Array;
  displayName?: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<string | null> {
  if (!o.key || !o.data.byteLength) return null;
  const [hash, scope] = await Promise.all([sha256Hex(o.data), keyScope(o.key)]);
  const ck = cacheKeyFor(hash, scope);

  const existing = readStore().get(ck);
  if (existing && existing.expiresAt > Date.now()) {
    return existing.fileUri;
  }

  const inflight = inflightUploads.get(ck);
  if (inflight) return inflight;

  const task = (async (): Promise<string | null> => {
    const f = o.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
    const comp = withTimeoutSignal(o.signal, o.timeoutMs ?? UPLOAD_TIMEOUT_MS);
    try {
      const boundary = `sequentia_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      const meta = JSON.stringify({ file: { display_name: o.displayName || `sequentia-${hash.slice(0, 10)}` } });
      const head = new TextEncoder().encode(
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${o.mime}\r\n\r\n`,
      );
      const tail = new TextEncoder().encode(`\r\n--${boundary}--\r\n`);
      const body = new Uint8Array(head.byteLength + o.data.byteLength + tail.byteLength);
      body.set(head, 0);
      body.set(o.data, head.byteLength);
      body.set(tail, head.byteLength + o.data.byteLength);

      const res = await f(
        `https://generativelanguage.googleapis.com/upload/v1beta/files?uploadType=multipart&key=${encodeURIComponent(o.key)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
          body,
          signal: comp.signal,
        },
      );
      if (!res.ok) return null;
      const json = (await res.json()) as { file?: { uri?: string; name?: string; mimeType?: string } };
      const fileUri = json.file?.uri;
      if (!fileUri) return null;

      const store = readStore();
      store.set(ck, {
        hash,
        mime: json.file?.mimeType || o.mime,
        fileUri,
        name: json.file?.name,
        expiresAt: Date.now() + FILES_TTL_MS,
      });
      writeStore(store);
      return fileUri;
    } catch (err) {
      if (isAbortError(err) && o.signal?.aborted) throw err;
      return null;
    } finally {
      comp.cleanup();
      inflightUploads.delete(ck);
    }
  })();

  inflightUploads.set(ck, task);
  return task;
}

/**
 * Construit la partie Gemini optimale pour un fichier : réutilise ou téléverse via Files API
 * lorsqu'un fichier dépasse `minBytes` (défaut 1 Mo), sinon reste en `inlineData`.
 */
export async function toGeminiPart(o: {
  key?: string;
  mime: string;
  data: Uint8Array;
  fileUri?: string;
  displayName?: string;
  minBytes?: number;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}): Promise<GeminiInlineOrFilePart> {
  if (o.fileUri) {
    return { fileData: { mimeType: o.mime, fileUri: o.fileUri } };
  }
  const threshold = o.minBytes ?? DEFAULT_FILES_API_THRESHOLD;
  if (o.key && o.data.byteLength >= threshold) {
    const uri = await uploadGeminiFile({
      key: o.key,
      mime: o.mime,
      data: o.data,
      displayName: o.displayName,
      fetchImpl: o.fetchImpl,
      signal: o.signal,
    });
    if (uri) return { fileData: { mimeType: o.mime, fileUri: uri } };
  }
  return { inlineData: { mimeType: o.mime, data: toBase64(o.data) } };
}
