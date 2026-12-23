import { AuthError, NetworkError, RateLimitError, ServerBusyError } from '../errors';
import { abortableSleep, isAbortError, makeAbortError } from '../net';
import type { CircuitBreaker } from './circuit';
import { logAttempt, type AttemptEvent, type TokenUsage } from './journal';

export type RetryEvent = AttemptEvent & { message: string };
export type RetryCtx = {
  signal?: AbortSignal;
  setUsage: (u?: TokenUsage) => void;
};
export type RetryOpts = {
  /** Modèle principal, puis modèles de secours dans l'ordre. */
  models: string[];
  /** Essais par modèle (défaut 4 : attentes de 1, 2 et 4 s entre les essais). */
  maxAttempts?: number;
  /** Au-delà de cette attente (secondes), un quota n'est plus attendu : on passe au modèle suivant. */
  maxQuotaWaitSec?: number;
  /** Signal d'annulation : interrompt immédiatement l'appel et les attentes de reprise. */
  signal?: AbortSignal;
  /** Circuit breaker par modèle : évite de marteler un modèle déjà en 429/503. */
  circuitBreaker?: CircuitBreaker | null;
  /** Autorise la bascule vers le modèle suivant lorsqu'un plafond local (par modèle) est atteint. */
  allowLocalFallback?: boolean;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  now?: () => number;
  onEvent?: (e: RetryEvent) => void;
  log?: (e: AttemptEvent) => void;
  task?: string;
  taskLabel?: string;
  reason?: string;
};

/**
 * Exécute `fn` avec reprises. Surcharge (5xx/529) : attente exponentielle avec aléa puis modèle de secours.
 * Quota court : on attend le délai indiqué. Quota long ou épuisé : bascule + cooldown du modèle.
 * Annulation (AbortSignal) : arrêt immédiat sans reprise.
 * Si tout échoue, l'erreur du modèle principal est relancée (c'est la plus parlante).
 */
export async function withRetry<T>(fn: (model: string, ctx: RetryCtx) => Promise<T>, o: RetryOpts): Promise<T> {
  const uniq = [...new Set(o.models.filter(Boolean))];
  if (!uniq.length) throw new Error('Aucun modèle configuré');
  const cb = o.circuitBreaker ?? null;
  const models = cb ? cb.orderHealthy(uniq) : uniq;
  const rnd = o.random ?? Math.random;
  const now = o.now ?? Date.now;
  const max = o.maxAttempts ?? 4;
  const maxQuota = o.maxQuotaWaitSec ?? 20;
  const log = o.log ?? logAttempt;
  const sleep = o.sleep
    ? (ms: number) => (o.signal?.aborted ? Promise.reject(makeAbortError()) : o.sleep!(ms))
    : (ms: number) => abortableSleep(ms, o.signal);

  const emit = (e: Omit<AttemptEvent, 't'>, message: string) => {
    const full = {
      ...e,
      t: now(),
      message,
      ...(o.task ? { task: o.task } : {}),
      ...(o.taskLabel ? { taskLabel: o.taskLabel } : {}),
      ...(o.reason ? { reason: o.reason } : {}),
    };
    log(full);
    o.onEvent?.(full);
  };

  if (o.signal?.aborted) {
    emit({ model: models[0], attempt: 1, outcome: 'aborted', ms: 0 }, 'Appel annulé');
    throw makeAbortError();
  }

  let primaryError: unknown;
  for (const [mi, model] of models.entries()) {
    const next = models[mi + 1];
    let lastErr: unknown;
    for (let attempt = 1; attempt <= max; attempt++) {
      if (o.signal?.aborted) {
        emit({ model, attempt, outcome: 'aborted', ms: 0 }, 'Appel annulé');
        throw makeAbortError();
      }
      const t0 = now();
      let usage: TokenUsage | undefined;
      try {
        const r = await fn(model, { signal: o.signal, setUsage: (u) => { usage = u; } });
        cb?.clear(model);
        emit(
          { model, attempt, outcome: 'ok', ms: now() - t0, ...(usage ? { usage } : {}) },
          `Réponse reçue (${model})`,
        );
        return r;
      } catch (e) {
        lastErr = e;
        const ms = now() - t0;
        if (isAbortError(e) || o.signal?.aborted) {
          emit({ model, attempt, outcome: 'aborted', ms }, 'Appel annulé');
          throw e;
        }
        if (e instanceof AuthError) { emit({ model, attempt, outcome: 'auth', ms }, 'Clé refusée'); throw e; }
        if (e instanceof RateLimitError) {
          if (e.local) {
            const canSpill = Boolean(o.allowLocalFallback && next);
            emit({ model, attempt, outcome: 'quota', ms }, canSpill ? `Plafond local (${model}), bascule sur ${next}` : `Quota local atteint (${e.retryAfterSec} s)`);
            if (canSpill) break;
            throw e;
          }
          if (e.retryAfterSec <= maxQuota && attempt < max) {
            const w = e.retryAfterSec * 1000 + rnd() * 300;
            emit({ model, attempt, outcome: 'quota', waitMs: w, ms }, `Quota atteint, nouvel essai dans ${Math.ceil(w / 1000)} s`);
            await sleep(w);
            continue;
          }
          cb?.trip(model, 'quota', e.retryAfterSec);
          emit(
            { model, attempt, outcome: 'quota', ms },
            next ? `Quota atteint (${model}, ${e.retryAfterSec} s), bascule sur ${next}` : `Quota atteint (${e.retryAfterSec} s)`,
          );
          break;
        }
        if (e instanceof ServerBusyError) {
          if (attempt < max) {
            const w = Math.min(1000 * 2 ** (attempt - 1), 16_000) + rnd() * 500;
            emit({ model, attempt, outcome: 'busy', status: e.status, waitMs: w, ms },
              `Serveur surchargé (${e.status}), nouvel essai dans ${Math.ceil(w / 1000)} s (essai ${attempt + 1}/${max})`);
            await sleep(w);
            continue;
          }
          cb?.trip(model, 'busy');
          emit({ model, attempt, outcome: 'busy', status: e.status, ms },
            next ? `Modèle ${model} indisponible (${e.status}), bascule sur ${next}` : `Modèle ${model} indisponible (${e.status})`);
          break;
        }
        if (e instanceof NetworkError) {
          if (attempt < 2) {
            emit({ model, attempt, outcome: 'network', waitMs: 1000, ms }, 'Pas de réponse, nouvel essai dans 1 s');
            await sleep(1000);
            continue;
          }
          emit({ model, attempt, outcome: 'network', ms }, 'Pas de réponse du réseau');
          if (mi > 0) break; // un modèle de secours qui échoue ne masque pas l'erreur du principal
          throw e;
        }
        emit({ model, attempt, outcome: 'other', ms }, (e as Error).message ?? 'Erreur');
        if (mi > 0) break;
        throw e;
      }
    }
    if (mi === 0) primaryError = lastErr;
  }
  throw primaryError;
}
