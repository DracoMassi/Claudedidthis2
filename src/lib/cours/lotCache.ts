import { sha256Hex, sha256Text } from '../hash';
import type { Db } from '../storage/db';
import type { Lot } from './chunk';

/**
 * Cache local des transcriptions de lots PDF indexé par empreinte SHA-256 du contenu
 * + contexte (pages, consigne, programme, lexique, mode). Évite de re-facturer des tokens
 * si l'utilisateur réimporte le même cours ou relance une file partiellement terminée.
 */
const INDEX_KEY = 'lot-cache:index';
const entryKey = (hash: string) => `lot-cache:${hash}`;
const MAX_ENTRIES = 80;

export type CachedLotEntry = {
  md: string;
  updatedAt: number;
};

export async function computeLotCacheKey(lot: Pick<Lot, 'data' | 'fromPage' | 'toPage' | 'mime'>, signature: string): Promise<string> {
  const [dataHash, sigHash] = await Promise.all([
    sha256Hex(lot.data),
    sha256Text(`${lot.mime ?? 'application/pdf'}|${lot.fromPage}-${lot.toPage}|${signature}`),
  ]);
  return `${dataHash.slice(0, 24)}-${sigHash.slice(0, 16)}`;
}

export async function getCachedLotMarkdown(db: Db, cacheKey: string): Promise<string | null> {
  if (!cacheKey) return null;
  try {
    const entry = (await db.get(entryKey(cacheKey))) as CachedLotEntry | undefined;
    if (entry && typeof entry.md === 'string' && entry.md.trim()) return entry.md;
  } catch { /* cache indisponible */ }
  return null;
}

export async function setCachedLotMarkdown(db: Db, cacheKey: string, md: string): Promise<void> {
  if (!cacheKey || !md.trim()) return;
  try {
    const existing = ((await db.get(INDEX_KEY)) as string[] | undefined) ?? [];
    const next = [...existing.filter((k) => k !== cacheKey), cacheKey];
    await db.put(entryKey(cacheKey), { md, updatedAt: Date.now() } satisfies CachedLotEntry);
    while (next.length > MAX_ENTRIES) {
      const oldest = next.shift();
      if (oldest) await db.put(entryKey(oldest), undefined);
    }
    await db.put(INDEX_KEY, next);
  } catch { /* stockage plein ou indisponible */ }
}

export async function inspectLotCache(db: Db): Promise<{ count: number; bytes: number }> {
  try {
    const existing = ((await db.get(INDEX_KEY)) as string[] | undefined) ?? [];
    let count = 0;
    let bytes = 0;
    for (const k of existing) {
      const entry = (await db.get(entryKey(k))) as CachedLotEntry | undefined;
      if (entry && typeof entry.md === 'string') {
        count += 1;
        bytes += entry.md.length * 2;
      }
    }
    return { count, bytes };
  } catch {
    return { count: 0, bytes: 0 };
  }
}

export async function clearLotCache(db: Db): Promise<void> {
  try {
    const existing = ((await db.get(INDEX_KEY)) as string[] | undefined) ?? [];
    for (const k of existing) await db.put(entryKey(k), undefined);
    await db.put(INDEX_KEY, []);
  } catch { /* ignoré */ }
}
