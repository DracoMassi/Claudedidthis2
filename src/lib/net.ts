/** Utilitaires réseau compatibles tous navigateurs (dont Safari / iPadOS < 17.4 sans AbortSignal.any). */

export function makeAbortError(message = 'Requête annulée'): Error {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

export function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

export type ComposedSignal = {
  signal: AbortSignal;
  didTimeout: () => boolean;
  cleanup: () => void;
};

/**
 * Compose un AbortSignal appelant éventuel avec un timeout interne.
 * Pour les flux SSE, `resetTimer()` permet de réinitialiser le délai d'inactivité à chaque morceau reçu.
 */
export function withTimeoutSignal(
  parentSignal?: AbortSignal,
  timeoutMs?: number,
): ComposedSignal & { resetTimer: () => void } {
  const ctrl = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const onParentAbort = () => {
    clearTimer();
    if (!ctrl.signal.aborted) {
      ctrl.abort(parentSignal?.reason ?? makeAbortError());
    }
  };

  const resetTimer = () => {
    clearTimer();
    if (timeoutMs && timeoutMs > 0 && !ctrl.signal.aborted) {
      timer = setTimeout(() => {
        timedOut = true;
        ctrl.abort(makeAbortError('Délai réseau dépassé'));
      }, timeoutMs);
    }
  };

  if (parentSignal) {
    if (parentSignal.aborted) {
      onParentAbort();
    } else {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
  }
  resetTimer();

  const cleanup = () => {
    clearTimer();
    if (parentSignal) {
      parentSignal.removeEventListener('abort', onParentAbort);
    }
  };

  return {
    signal: ctrl.signal,
    didTimeout: () => timedOut,
    resetTimer,
    cleanup,
  };
}

/** Attente interruptible immédiatement via AbortSignal (lève AbortError sans attendre la fin du délai). */
export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(makeAbortError());
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(makeAbortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, Math.max(0, ms));
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
