/**
 * Gestionnaire léger du Screen Wake Lock API : garde l'écran actif pendant un import PDF
 * ou une génération Gemini en cours, libère le verrou dès la fin et le réacquiert
 * automatiquement quand l'utilisateur revient sur l'onglet.
 */

export interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
  addEventListener: (type: 'release', listener: () => void) => void;
  removeEventListener?: (type: 'release', listener: () => void) => void;
}

export interface WakeLockHost {
  requestWakeLock?: () => Promise<WakeLockSentinelLike>;
  isVisible?: () => boolean;
  onVisibilityChange?: (cb: () => void) => () => void;
}

export interface WakeLockController {
  setWanted: (wanted: boolean) => Promise<void>;
  isHeld: () => boolean;
  dispose: () => void;
}

function defaultHost(): WakeLockHost {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return {};
  const wl = (navigator as unknown as { wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> } }).wakeLock;
  return {
    requestWakeLock: wl && typeof wl.request === 'function' ? () => wl.request('screen') : undefined,
    isVisible: () => typeof document === 'undefined' || document.visibilityState === 'visible',
    onVisibilityChange: (cb) => {
      if (typeof document === 'undefined') return () => {};
      document.addEventListener('visibilitychange', cb);
      return () => document.removeEventListener('visibilitychange', cb);
    },
  };
}

export function createWakeLockController(host: WakeLockHost = defaultHost()): WakeLockController {
  let wanted = false;
  let sentinel: WakeLockSentinelLike | null = null;
  let requesting = false;
  let disposed = false;

  const onSentinelRelease = () => {
    sentinel = null;
  };

  const releaseNow = async () => {
    const cur = sentinel;
    sentinel = null;
    if (!cur) return;
    cur.removeEventListener?.('release', onSentinelRelease);
    try {
      await cur.release();
    } catch {
      /* Déjà relâché par le navigateur ou l'OS */
    }
  };

  const acquireIfNeeded = async () => {
    if (disposed || !wanted || sentinel || requesting) return;
    if (!host.requestWakeLock) return;
    if (host.isVisible && !host.isVisible()) return;
    requesting = true;
    try {
      const next = await host.requestWakeLock();
      if (disposed || !wanted) {
        await next.release().catch(() => {});
        return;
      }
      sentinel = next;
      sentinel.addEventListener('release', onSentinelRelease);
    } catch {
      /* Mode économie d'énergie, permission refusée ou API bloquée : échec silencieux */
    } finally {
      requesting = false;
    }
  };

  const unsubVisibility = host.onVisibilityChange
    ? host.onVisibilityChange(() => {
      if (wanted && (!host.isVisible || host.isVisible())) {
        void acquireIfNeeded();
      }
    })
    : () => {};

  return {
    async setWanted(nextWanted: boolean) {
      wanted = nextWanted;
      if (wanted) await acquireIfNeeded();
      else await releaseNow();
    },
    isHeld: () => Boolean(sentinel && !sentinel.released),
    dispose() {
      disposed = true;
      wanted = false;
      unsubVisibility();
      void releaseNow();
    },
  };
}

/** Branche automatiquement un Wake Lock sur un store de tâches actives (`subscribe` + `hasActiveJob`). */
export function attachJobWakeLock(
  subscribe: (cb: () => void) => () => void,
  hasActiveJob: () => boolean,
  host?: WakeLockHost,
): () => void {
  const ctrl = createWakeLockController(host);
  const sync = () => {
    void ctrl.setWanted(hasActiveJob());
  };
  sync();
  const unsub = subscribe(sync);
  return () => {
    unsub();
    ctrl.dispose();
  };
}
