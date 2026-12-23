import { NetworkError, RateLimitError, ServerBusyError } from '../errors';
import { isAbortError } from '../net';
import { postGeminiDetailed, postGeminiStreamDetailed, type GeminiResult } from './client';
import type { RequestBudget } from './budget';
import { globalCircuitBreaker, type CircuitBreaker } from './circuit';
import { withRetry, type RetryEvent, type RetryOpts } from './retry';

export type RobustCfg = {
  key: string;
  /** Modèle principal puis modèles de secours. */
  models: string[];
  /** Plafonds locaux par modèle : chaque tentative est comptée, et remboursée sur 5xx/réseau/annulation. */
  budget?: RequestBudget;
  /** Circuit breaker par défaut (globalCircuitBreaker). Passer `null` pour le désactiver. */
  circuitBreaker?: CircuitBreaker | null;
  /** Signal d'annulation propagé jusqu'au fetch et aux délais de reprise. */
  signal?: AbortSignal;
  /** Timeout par tentative (ou délai d'inactivité pour le streaming SSE). */
  timeoutMs?: number;
  onEvent?: (e: RetryEvent) => void;
  /** Reçoit le texte accumulé en direct lorsque le flux SSE est actif. */
  onStreamText?: (accumulatedText: string) => void;
  fetchImpl?: typeof fetch;
  retry?: Partial<RetryOpts>;
  /** Métadonnées de tâche pour le journal de transparence des appels Gemini. */
  task?: string;
  taskLabel?: string;
  reason?: string;
};

/**
 * Modèles à essayer, dans l'ordre. Par défaut le principal puis le secours ; si le secours est « actif » (bouton de bascule),
 * il passe en premier et le principal devient le repli. Sans modèle de secours renseigné, la bascule est sans effet.
 */
export const modelsOf = (s: { model: string; modelSecours?: string; modeleActif?: 'principal' | 'secours' }): string[] => {
  const main = s.model.trim();
  const alt = (s.modelSecours ?? '').trim();
  return (s.modeleActif === 'secours' && alt ? [alt, main] : [main, alt]).filter(Boolean);
};

/** Un appel Gemini avec plafond local par modèle, circuit breaker, reprises, annulation et modèle de secours. */
export function robustPost(cfg: RobustCfg, body: unknown): Promise<GeminiResult> {
  const signal = cfg.signal ?? cfg.retry?.signal;
  const circuitBreaker = cfg.circuitBreaker !== undefined
    ? cfg.circuitBreaker
    : (cfg.retry?.circuitBreaker !== undefined ? cfg.retry.circuitBreaker : globalCircuitBreaker);
  return withRetry(async (model, ctx) => {
    let ticket: number | undefined;
    if (cfg.budget) {
      if (!cfg.budget.canSend(model)) throw new RateLimitError(cfg.budget.waitSeconds(model), true);
      ticket = cfg.budget.record(model);
    }
    try {
      const res = cfg.onStreamText
        ? await postGeminiStreamDetailed({
            key: cfg.key,
            model,
            body,
            fetchImpl: cfg.fetchImpl,
            signal: ctx.signal,
            timeoutMs: cfg.timeoutMs,
            onChunk: cfg.onStreamText,
          })
        : await postGeminiDetailed({
            key: cfg.key,
            model,
            body,
            fetchImpl: cfg.fetchImpl,
            signal: ctx.signal,
            timeoutMs: cfg.timeoutMs,
          });
      ctx.setUsage(res.usage);
      return res;
    } catch (e) {
      if (e instanceof ServerBusyError || e instanceof NetworkError || isAbortError(e)) {
        cfg.budget?.refund(ticket, model);
      }
      throw e;
    }
  }, {
    ...cfg.retry,
    models: cfg.models,
    signal,
    circuitBreaker,
    allowLocalFallback: cfg.retry?.allowLocalFallback ?? true,
    onEvent: cfg.onEvent,
    task: cfg.task ?? cfg.retry?.task,
    taskLabel: cfg.taskLabel ?? cfg.retry?.taskLabel,
    reason: cfg.reason ?? cfg.retry?.reason,
  });
}
