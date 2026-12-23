const MIN = 60_000;
const DAY = 24 * 3600_000;

type BudgetEntry = { t: number; m?: string };

/**
 * Plafonds locaux de requêtes (protège le quota gratuit).
 * Supporte un suivi par modèle (sans qu'un modèle saturé ne bloque les autres), tout en restant
 * rétrocompatible avec les anciens historiques numériques (`[ts1, ts2, ...]`) et les appels sans modèle.
 */
export class RequestBudget {
  private limits: { perMinute: number; perDay: number };
  private now: () => number;
  private key?: string;
  private entries: BudgetEntry[] = [];

  constructor(limits: { perMinute: number; perDay: number }, now: () => number = () => Date.now(), storageKey?: string) {
    this.limits = limits;
    this.now = now;
    this.key = storageKey;
    if (storageKey) {
      try {
        const raw = JSON.parse(localStorage.getItem(storageKey) ?? '[]') as unknown;
        if (Array.isArray(raw)) {
          this.entries = raw
            .map((x): BudgetEntry | null => {
              if (typeof x === 'number') return { t: x };
              if (x && typeof x === 'object' && typeof (x as BudgetEntry).t === 'number') {
                const m = typeof (x as BudgetEntry).m === 'string' && (x as BudgetEntry).m ? (x as BudgetEntry).m : undefined;
                return { t: (x as BudgetEntry).t, ...(m ? { m } : {}) };
              }
              return null;
            })
            .filter((x): x is BudgetEntry => x !== null);
        }
      } catch { /* historique illisible : on repart de zéro */ }
    }
  }

  private prune(): void {
    const c = this.now() - DAY;
    this.entries = this.entries.filter((e) => e.t > c);
  }

  private save(): void {
    if (!this.key) return;
    try {
      localStorage.setItem(this.key, JSON.stringify(this.entries));
    } catch { /* ignoré */ }
  }

  private scoped(model?: string): number[] {
    if (!model) return this.entries.map((e) => e.t);
    // Les entrées sans modèle (historiques / manuelles) s'appliquent par prudence à tous les modèles.
    return this.entries.filter((e) => !e.m || e.m === model).map((e) => e.t);
  }

  canSend(model?: string): boolean {
    this.prune();
    const t = this.now();
    const times = this.scoped(model);
    return times.filter((x) => x > t - MIN).length < this.limits.perMinute && times.length < this.limits.perDay;
  }

  record(model?: string): number {
    this.prune();
    const ts = this.now();
    const m = model?.trim() || undefined;
    this.entries.push(m ? { t: ts, m } : { t: ts });
    this.save();
    return ts;
  }

  /** Annule un envoi enregistré (5xx, erreur réseau ou annulation avant réponse). */
  refund(ts?: number, model?: string): void {
    const m = model?.trim() || undefined;
    if (ts !== undefined) {
      let idx = -1;
      for (let i = this.entries.length - 1; i >= 0; i--) {
        const e = this.entries[i];
        if (e.t === ts && (!m || e.m === m)) {
          idx = i;
          break;
        }
      }
      if (idx !== -1) this.entries.splice(idx, 1);
    } else if (m) {
      for (let i = this.entries.length - 1; i >= 0; i--) {
        if (this.entries[i].m === m) {
          this.entries.splice(i, 1);
          break;
        }
      }
    } else {
      this.entries.pop();
    }
    this.save();
  }

  used(model?: string): { day: number; limit: number } {
    this.prune();
    return { day: this.scoped(model).length, limit: this.limits.perDay };
  }

  /** Consommation agrégée par modèle sur la dernière minute et les dernières 24 h. */
  usedByModel(): Record<string, { minute: number; day: number }> {
    this.prune();
    const t = this.now();
    const out: Record<string, { minute: number; day: number }> = {};
    for (const e of this.entries) {
      const k = e.m ?? '_global';
      if (!out[k]) out[k] = { minute: 0, day: 0 };
      out[k].day += 1;
      if (e.t > t - MIN) out[k].minute += 1;
    }
    return out;
  }

  waitSeconds(model?: string): number {
    this.prune();
    if (this.canSend(model)) return 0;
    const t = this.now();
    const times = this.scoped(model);
    const inMin = times.filter((x) => x > t - MIN);
    let wait = 0;
    if (inMin.length >= this.limits.perMinute) wait = Math.max(wait, inMin[inMin.length - this.limits.perMinute] + MIN - t);
    if (times.length >= this.limits.perDay) wait = Math.max(wait, times[times.length - this.limits.perDay] + DAY - t);
    return Math.ceil(wait / 1000);
  }
}
