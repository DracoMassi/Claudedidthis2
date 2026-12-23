/** Journal des appels à Gemini (derniers essais), pour comprendre les échecs et la consommation de tokens. */
export type TokenUsage = {
  promptTokens: number;
  candidatesTokens: number;
  totalTokens: number;
  cachedTokens?: number;
};

export type AttemptEvent = {
  t: number;
  model: string;
  attempt: number;
  outcome: 'ok' | 'busy' | 'quota' | 'network' | 'auth' | 'aborted' | 'other';
  status?: number;
  waitMs?: number;
  ms?: number;
  message?: string;
  task?: string;
  taskLabel?: string;
  reason?: string;
  usage?: TokenUsage;
};

const KEY = 'sequentia.journal';
const MAX = 40;
let memory: AttemptEvent[] = [];

function read(): AttemptEvent[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    return Array.isArray(raw) ? (raw as AttemptEvent[]) : [];
  } catch { return memory; }
}
function write(list: AttemptEvent[]): void {
  memory = list;
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* stockage indisponible : copie en mémoire seulement */ }
}

export function logAttempt(e: AttemptEvent): void { write([...read(), e].slice(-MAX)); }
export function recentAttempts(): AttemptEvent[] { return read(); }
export function clearJournal(): void { write([]); }

export type JournalStats = {
  total: number;
  ok: number;
  quota: number;
  busy: number;
  network: number;
  aborted: number;
  avgMs: number;
  totalTokens: number;
  byModel: Record<string, { ok: number; fail: number; tokens: number }>;
};

/** Agrège les derniers appels du journal pour mesurer le taux de succès, la latence et les tokens consommés. */
export function journalStats(): JournalStats {
  const list = read();
  let ok = 0;
  let quota = 0;
  let busy = 0;
  let network = 0;
  let aborted = 0;
  let msSum = 0;
  let msCount = 0;
  let totalTokens = 0;
  const byModel: Record<string, { ok: number; fail: number; tokens: number }> = {};

  for (const e of list) {
    if (!byModel[e.model]) byModel[e.model] = { ok: 0, fail: 0, tokens: 0 };
    if (e.outcome === 'ok') {
      ok++;
      byModel[e.model].ok++;
    } else {
      if (e.outcome === 'quota') quota++;
      else if (e.outcome === 'busy') busy++;
      else if (e.outcome === 'network') network++;
      else if (e.outcome === 'aborted') aborted++;
      if (e.outcome !== 'aborted') byModel[e.model].fail++;
    }
    if (typeof e.ms === 'number' && Number.isFinite(e.ms)) {
      msSum += e.ms;
      msCount++;
    }
    if (e.usage?.totalTokens) {
      totalTokens += e.usage.totalTokens;
      byModel[e.model].tokens += e.usage.totalTokens;
    }
  }

  return {
    total: list.length,
    ok,
    quota,
    busy,
    network,
    aborted,
    avgMs: msCount ? Math.round(msSum / msCount) : 0,
    totalTokens,
    byModel,
  };
}
