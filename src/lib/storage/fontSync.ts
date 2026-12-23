import { loadFonts } from '../github/fonts';
import { GithubRepo } from '../github/repo';
import { ensureFontsReady, trackFontLoad } from '../render/fontsReady';
import { addAvailableFonts } from '../render/typo';
import type { Db } from './db';
import { loadCustomFonts, saveRemoteFontCache } from './fontsDb';
import { getSettings } from './settings';

let syncedRepoKey = '';
let activeSync: Promise<string[]> | null = null;
let initialized = false;

export function resetFontSyncStateForTest(): void {
  syncedRepoKey = '';
  activeSync = null;
  initialized = false;
}

/**
 * Synchronise immédiatement les polices depuis IndexedDB puis, si un dépôt GitHub est configuré,
 * depuis `fonts/` (ex. Andaluz-Regular.otf, melbourne.ttf, melbournebold.ttf) et les met en cache hors ligne.
 */
export function syncRemoteFontsNow(
  dbPromise: Promise<Db>,
  opts: { force?: boolean; allowWithoutModeAvance?: boolean } = {},
): Promise<string[]> {
  if (activeSync && !opts.force) return activeSync;
  const run = (async () => {
    const db = await dbPromise;
    const localLoaded = await loadCustomFonts(db);
    if (localLoaded.length) await ensureFontsReady(500);
    const cfg = getSettings();
    const hasRepo = Boolean(cfg.owner.trim() && cfg.repo.trim());
    if (!hasRepo) {
      return localLoaded;
    }
    const repoKey = `${cfg.owner.trim()}/${cfg.repo.trim()}#${cfg.githubToken.trim()}`;
    if (!opts.force && syncedRepoKey === repoKey) {
      return localLoaded;
    }
    const buffered: { path: string; family: string; weight: string; style: string; data: ArrayBuffer }[] = [];
    const res = await loadFonts(new GithubRepo(cfg.owner, cfg.repo, cfg.githubToken), {
      onFontData: (item) => buffered.push(item),
    });
    if (res.loaded.length) {
      addAvailableFonts(res.loaded);
      syncedRepoKey = repoKey;
    }
    if (buffered.length) {
      await saveRemoteFontCache(db, buffered);
    }
    await ensureFontsReady(800);
    return [...new Set([...localLoaded, ...res.loaded])];
  })();

  const tracked = trackFontLoad(run);
  activeSync = tracked;
  void tracked.finally(() => {
    if (activeSync === tracked) activeSync = null;
  });
  return tracked;
}

/** Démarre le chargement des polices au lancement et resynchronise si GitHub/coffre Drive est configuré plus tard. */
export function initFontLoader(dbPromise: Promise<Db>): () => void {
  if (!initialized) {
    initialized = true;
    void syncRemoteFontsNow(dbPromise);
  }
  if (typeof window === 'undefined') return () => undefined;
  const onSettingsChanged = () => {
    void syncRemoteFontsNow(dbPromise);
  };
  const onOnline = () => {
    void syncRemoteFontsNow(dbPromise);
  };
  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      void syncRemoteFontsNow(dbPromise);
    }
  };
  window.addEventListener('sequentia-settings-changed', onSettingsChanged);
  window.addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', onVisibilityChange);
  return () => {
    window.removeEventListener('sequentia-settings-changed', onSettingsChanged);
    window.removeEventListener('online', onOnline);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };
}
