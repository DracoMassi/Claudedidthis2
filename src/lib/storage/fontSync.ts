import { ensureFontsReady, trackFontLoad } from '../render/fontsReady';
import type { Db } from './db';
import { loadCustomFonts } from './fontsDb';

let activeSync: Promise<string[]> | null = null;
let initialized = false;

export function resetFontSyncStateForTest(): void {
  activeSync = null;
  initialized = false;
}

/**
 * Charge les polices locales enregistrées dans IndexedDB et attend qu'elles soient prêtes.
 */
export function syncRemoteFontsNow(
  dbPromise: Promise<Db>,
  opts: { force?: boolean } = {},
): Promise<string[]> {
  if (activeSync && !opts.force) return activeSync;
  const run = (async () => {
    const db = await dbPromise;
    const localLoaded = await loadCustomFonts(db);
    if (localLoaded.length) await ensureFontsReady(500);
    return localLoaded;
  })();

  const tracked = trackFontLoad(run);
  activeSync = tracked;
  void tracked.finally(() => {
    if (activeSync === tracked) activeSync = null;
  });
  return tracked;
}

/** Démarre le chargement des polices locales au lancement. */
export function initFontLoader(dbPromise: Promise<Db>): () => void {
  if (!initialized) {
    initialized = true;
    void syncRemoteFontsNow(dbPromise);
  }
  return () => undefined;
}
