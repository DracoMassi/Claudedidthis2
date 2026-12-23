/**
 * Circuit breaker par modèle Gemini : évite de marteler un modèle en 429/503 sur chaque lot
 * d'un scan multi-pages en mémorisant temporairement un cooldown et en privilégiant les modèles sains.
 */
export type CircuitReason = 'quota' | 'busy';

export type CircuitEntry = {
  until: number;
  failures: number;
  reason: CircuitReason;
};

const STORAGE_KEY = 'sequentia.circuits';
const MIN_QUOTA_COOLDOWN_SEC = 15;
const MAX_QUOTA_COOLDOWN_SEC = 600;
const BASE_BUSY_COOLDOWN_SEC = 45;
const MAX_BUSY_COOLDOWN_SEC = 300;

export class CircuitBreaker {
  private entries = new Map<string, CircuitEntry>();
  private storageKey?: string;
  private now: () => number;

  constructor(storageKey?: string, now: () => number = () => Date.now()) {
    this.storageKey = storageKey;
    this.now = now;
    this.load();
  }

  private load(): void {
    if (!this.storageKey) return;
    try {
      const raw = JSON.parse(localStorage.getItem(this.storageKey) ?? '{}') as Record<string, CircuitEntry>;
      if (!raw || typeof raw !== 'object') return;
      const t = this.now();
      for (const [model, e] of Object.entries(raw)) {
        if (e && typeof e.until === 'number' && e.until > t && typeof e.failures === 'number') {
          this.entries.set(model, {
            until: e.until,
            failures: e.failures,
            reason: e.reason === 'busy' ? 'busy' : 'quota',
          });
        }
      }
    } catch { /* stockage indisponible ou corrompu */ }
  }

  private save(): void {
    if (!this.storageKey) return;
    try {
      const obj: Record<string, CircuitEntry> = {};
      const t = this.now();
      for (const [model, e] of this.entries.entries()) {
        if (e.until > t) obj[model] = e;
      }
      if (Object.keys(obj).length === 0) localStorage.removeItem(this.storageKey);
      else localStorage.setItem(this.storageKey, JSON.stringify(obj));
    } catch { /* ignoré */ }
  }

  private prune(t = this.now()): void {
    let changed = false;
    for (const [model, e] of this.entries.entries()) {
      if (e.until <= t) {
        this.entries.delete(model);
        changed = true;
      }
    }
    if (changed) this.save();
  }

  /** Temps de cooldown restant en millisecondes (0 si le modèle est sain). */
  remainingMs(model: string): number {
    if (!model) return 0;
    const t = this.now();
    const e = this.entries.get(model);
    if (!e || e.until <= t) return 0;
    return e.until - t;
  }

  /** Enregistre une saturation quota (429) ou serveur (5xx) pour ce modèle. */
  trip(model: string, reason: CircuitReason, retryAfterSec?: number): number {
    if (!model) return 0;
    const t = this.now();
    const prev = this.entries.get(model);
    const failures = prev && prev.until > t ? prev.failures + 1 : (prev?.failures ?? 0) + 1;
    let sec: number;
    if (reason === 'quota') {
      sec = Math.min(MAX_QUOTA_COOLDOWN_SEC, Math.max(MIN_QUOTA_COOLDOWN_SEC, Math.ceil(retryAfterSec ?? 60)));
    } else {
      sec = Math.min(MAX_BUSY_COOLDOWN_SEC, BASE_BUSY_COOLDOWN_SEC * 2 ** Math.min(failures - 1, 3));
    }
    const until = t + sec * 1000;
    this.entries.set(model, { until, failures, reason });
    this.save();
    return sec * 1000;
  }

  /** Efface le cooldown dès qu'un modèle répond correctement. */
  clear(model: string): void {
    if (!model) return;
    if (this.entries.delete(model)) this.save();
  }

  /**
   * Place les modèles sains devant ceux en cooldown, tout en conservant ces derniers en dernier recours
   * (dans l'ordre du cooldown le plus court) afin de ne jamais bloquer totalement l'utilisateur.
   */
  orderHealthy(models: string[]): string[] {
    const uniq = [...new Set(models.filter(Boolean))];
    if (uniq.length <= 1) return uniq;
    const healthy: string[] = [];
    const cooling: { model: string; rem: number }[] = [];
    for (const m of uniq) {
      const rem = this.remainingMs(m);
      if (rem > 0) cooling.push({ model: m, rem });
      else healthy.push(m);
    }
    cooling.sort((a, b) => a.rem - b.rem);
    return [...healthy, ...cooling.map((c) => c.model)];
  }

  snapshot(): Record<string, CircuitEntry> {
    this.prune();
    return Object.fromEntries(this.entries.entries());
  }

  reset(): void {
    this.entries.clear();
    if (this.storageKey) {
      try { localStorage.removeItem(this.storageKey); } catch { /* ignoré */ }
    }
  }
}

export const globalCircuitBreaker = new CircuitBreaker(STORAGE_KEY);
