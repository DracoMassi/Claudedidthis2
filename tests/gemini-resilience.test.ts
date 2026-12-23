import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { refreshRssCache } from '../src/lib/cours/kholle';
import { NetworkError, RateLimitError, ServerBusyError } from '../src/lib/errors';
import { RequestBudget } from '../src/lib/gemini/budget';
import { CircuitBreaker, globalCircuitBreaker } from '../src/lib/gemini/circuit';
import { postGeminiDetailed, postGeminiStreamDetailed } from '../src/lib/gemini/client';
import { clearJournal, journalStats, recentAttempts } from '../src/lib/gemini/journal';
import { withRetry } from '../src/lib/gemini/retry';
import { robustPost } from '../src/lib/gemini/robust';
import { abortableSleep, isAbortError, makeAbortError, withTimeoutSignal } from '../src/lib/net';

const jsonRes = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

const sseRes = (events: unknown[]) => {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const e of events) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
};

describe('RequestBudget par modèle', () => {
  beforeEach(() => localStorage.clear());

  it('isole les quotas par modèle et expose usedByModel()', () => {
    let t = 1_000_000;
    const b = new RequestBudget({ perMinute: 2, perDay: 5 }, () => t);
    b.record('m1');
    b.record('m1');
    expect(b.canSend('m1')).toBe(false);
    expect(b.canSend('m2')).toBe(true);
    expect(b.used('m1')).toEqual({ day: 2, limit: 5 });
    expect(b.used('m2')).toEqual({ day: 0, limit: 5 });
    expect(b.usedByModel()).toEqual({ m1: { minute: 2, day: 2 } });

    t += 61_000;
    expect(b.canSend('m1')).toBe(true);
    expect(b.usedByModel()).toEqual({ m1: { minute: 0, day: 2 } });
  });

  it('supporte la rétrocompatibilité des tableaux numériques et rembourse par modèle', () => {
    const key = 'test.budget.legacy';
    const now = 5_000_000;
    localStorage.setItem(key, JSON.stringify([now - 1000]));
    const b = new RequestBudget({ perMinute: 2, perDay: 5 }, () => now, key);
    expect(b.used('m1').day).toBe(1);
    const ts = b.record('m1');
    expect(b.canSend('m1')).toBe(false);
    expect(b.canSend('m2')).toBe(true);
    b.refund(ts, 'm1');
    expect(b.canSend('m1')).toBe(true);
    expect(b.used('m1').day).toBe(1);
    expect(b.usedByModel()._global).toEqual({ minute: 1, day: 1 });
  });
});

describe('CircuitBreaker', () => {
  beforeEach(() => localStorage.clear());

  it('gère les cooldowns quota/busy, ordonne les modèles sains et persiste dans localStorage', () => {
    let t = 1_000_000;
    const key = 'test.circuits';
    const cb = new CircuitBreaker(key, () => t);

    expect(cb.trip('m1', 'quota', 60)).toBe(60_000);
    expect(cb.trip('m2', 'busy')).toBe(45_000);
    expect(cb.remainingMs('m1')).toBe(60_000);
    expect(cb.remainingMs('m2')).toBe(45_000);
    expect(cb.orderHealthy(['m1', 'm2', 'm3'])).toEqual(['m3', 'm2', 'm1']);

    // Rechargement depuis localStorage
    const cb2 = new CircuitBreaker(key, () => t);
    expect(cb2.orderHealthy(['m1', 'm2', 'm3'])).toEqual(['m3', 'm2', 'm1']);

    // Backoff exponentiel sur busy
    t += 46_000;
    expect(cb.remainingMs('m2')).toBe(0);
    expect(cb.trip('m2', 'busy')).toBe(90_000);

    // Clear sur succès
    cb.clear('m1');
    expect(cb.remainingMs('m1')).toBe(0);
    expect(cb.orderHealthy(['m1', 'm2'])).toEqual(['m1', 'm2']);
  });
});

describe('withTimeoutSignal & abortableSleep', () => {
  afterEach(() => vi.useRealTimers());

  it('compose le signal parent et réinitialise le délai via resetTimer()', () => {
    vi.useFakeTimers();
    const comp = withTimeoutSignal(undefined, 100);
    vi.advanceTimersByTime(60);
    expect(comp.signal.aborted).toBe(false);
    comp.resetTimer();
    vi.advanceTimersByTime(60);
    expect(comp.signal.aborted).toBe(false);
    vi.advanceTimersByTime(50);
    expect(comp.signal.aborted).toBe(true);
    expect(comp.didTimeout()).toBe(true);
    comp.cleanup();

    const parent = new AbortController();
    const comp2 = withTimeoutSignal(parent.signal, 5000);
    parent.abort(makeAbortError('Stop'));
    expect(comp2.signal.aborted).toBe(true);
    expect(comp2.didTimeout()).toBe(false);
    comp2.cleanup();
  });

  it('interrompt abortableSleep immédiatement', async () => {
    const ctrl = new AbortController();
    const p = abortableSleep(10_000, ctrl.signal);
    ctrl.abort();
    await expect(p).rejects.toSatisfy((e: unknown) => isAbortError(e));
  });
});

describe('Gemini resilience : usageMetadata, circuit breaker, spillover, abort & timeout', () => {
  beforeEach(() => {
    localStorage.clear();
    globalCircuitBreaker.reset();
    clearJournal();
  });

  afterEach(() => {
    globalCircuitBreaker.reset();
    clearJournal();
    vi.restoreAllMocks();
  });

  it('extrait usageMetadata en JSON et en streaming SSE puis agrège via journalStats()', async () => {
    const rJson = await postGeminiDetailed({
      key: 'K',
      model: 'm1',
      body: {},
      fetchImpl: async () =>
        jsonRes({
          candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'ok-json' }] } }],
          usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50, totalTokenCount: 150, cachedContentTokenCount: 20 },
        }),
    });
    expect(rJson.usage).toEqual({ promptTokens: 100, candidatesTokens: 50, totalTokens: 150, cachedTokens: 20 });

    const seen: string[] = [];
    const rStream = await postGeminiStreamDetailed({
      key: 'K',
      model: 'm2',
      body: {},
      onChunk: (txt) => seen.push(txt),
      fetchImpl: async () =>
        sseRes([
          { candidates: [{ content: { parts: [{ text: 'Hel' }] } }] },
          {
            candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'lo' }] } }],
            usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 10, totalTokenCount: 50 },
          },
        ]),
    });
    expect(rStream.text).toBe('Hello');
    expect(seen).toEqual(['Hel', 'Hello']);
    expect(rStream.usage).toEqual({ promptTokens: 40, candidatesTokens: 10, totalTokens: 50 });

    // Intégration via robustPost + journalStats()
    await robustPost(
      {
        key: 'K',
        models: ['m1'],
        fetchImpl: async () =>
          jsonRes({
            candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'via-robust' }] } }],
            usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
          }),
      },
      {},
    );
    await robustPost(
      {
        key: 'K',
        models: ['m2'],
        onStreamText: () => {},
        fetchImpl: async () =>
          sseRes([
            {
              candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'stream-robust' }] } }],
              usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 15, totalTokenCount: 35 },
            },
          ]),
      },
      {},
    );

    const stats = journalStats();
    expect(stats.ok).toBe(2);
    expect(stats.totalTokens).toBe(50);
    expect(stats.byModel.m1.tokens).toBe(15);
    expect(stats.byModel.m2.tokens).toBe(35);
  });

  it('contourne un modèle en cooldown sur l’appel suivant (429 ou 5xx épuisé)', async () => {
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (url) => {
      const m = String(url).includes('/m1:') ? 'm1' : 'm2';
      calls.push(m);
      if (m === 'm1') return jsonRes({ error: { message: 'busy' } }, 503);
      return jsonRes({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'ok' }] } }] });
    };

    const res1 = await robustPost(
      { key: 'K', models: ['m1', 'm2'], fetchImpl, retry: { maxAttempts: 2, sleep: async () => {}, random: () => 0 } },
      {},
    );
    expect(res1.text).toBe('ok');
    expect(calls).toEqual(['m1', 'm1', 'm2']);
    expect(globalCircuitBreaker.remainingMs('m1')).toBeGreaterThan(0);

    calls.length = 0;
    const res2 = await robustPost(
      { key: 'K', models: ['m1', 'm2'], fetchImpl, retry: { maxAttempts: 2, sleep: async () => {}, random: () => 0 } },
      {},
    );
    expect(res2.text).toBe('ok');
    expect(calls).toEqual(['m2']);
  });

  it('bascule sur le modèle de secours quand le plafond local du principal est atteint', async () => {
    const b = new RequestBudget({ perMinute: 1, perDay: 10 }, () => 1_000_000);
    b.record('m1');
    const calls: string[] = [];
    const res = await robustPost(
      {
        key: 'K',
        models: ['m1', 'm2'],
        budget: b,
        circuitBreaker: null,
        fetchImpl: async (url) => {
          const m = String(url).includes('/m1:') ? 'm1' : 'm2';
          calls.push(m);
          return jsonRes({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'fallback' }] } }] });
        },
        retry: { sleep: async () => {} },
      },
      {},
    );
    expect(res.text).toBe('fallback');
    expect(calls).toEqual(['m2']);

    // Si tous les modèles sont saturés, RateLimitError locale est levée
    await expect(
      robustPost(
        {
          key: 'K',
          models: ['m1', 'm2'],
          budget: b,
          circuitBreaker: null,
          fetchImpl: async () => jsonRes({}),
        },
        {},
      ),
    ).rejects.toBeInstanceOf(RateLimitError);
  });

  it('annule immédiatement via AbortSignal sans retry ni cooldown et rembourse le budget', async () => {
    const b = new RequestBudget({ perMinute: 5, perDay: 10 }, () => 1_000_000);
    const ctrl = new AbortController();
    const calls: number[] = [];

    const p = robustPost(
      {
        key: 'K',
        models: ['m1', 'm2'],
        budget: b,
        signal: ctrl.signal,
        fetchImpl: async (_url, init) => {
          calls.push(1);
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(makeAbortError()), { once: true });
          });
        },
        retry: { maxAttempts: 4 },
      },
      {},
    );

    ctrl.abort();
    await expect(p).rejects.toSatisfy((e: unknown) => isAbortError(e));
    expect(calls).toHaveLength(1);
    expect(b.used('m1').day).toBe(0);
    expect(globalCircuitBreaker.remainingMs('m1')).toBe(0);
    expect(recentAttempts().at(-1)?.outcome).toBe('aborted');

    // Annulation pendant la veille exponentielle
    const ctrl2 = new AbortController();
    let tries = 0;
    const p2 = withRetry(
      async () => {
        tries++;
        if (tries === 1) {
          setTimeout(() => ctrl2.abort(), 15);
          throw new ServerBusyError(503);
        }
        return 'never';
      },
      { models: ['m1'], signal: ctrl2.signal, maxAttempts: 4 },
    );
    await expect(p2).rejects.toSatisfy((e: unknown) => isAbortError(e));
    expect(tries).toBe(1);
  });

  it('convertit un timeout interne en NetworkError et rembourse le budget', async () => {
    const b = new RequestBudget({ perMinute: 5, perDay: 10 }, () => 1_000_000);
    await expect(
      robustPost(
        {
          key: 'K',
          models: ['m1'],
          budget: b,
          timeoutMs: 25,
          fetchImpl: async (_url, init) =>
            new Promise<Response>((_resolve, reject) => {
              init?.signal?.addEventListener('abort', () => reject(makeAbortError()), { once: true });
            }),
          retry: { maxAttempts: 1, sleep: async () => {} },
        },
        {},
      ),
    ).rejects.toBeInstanceOf(NetworkError);
    expect(b.used('m1').day).toBe(0);
  });

  it('gère timeout et annulation dans refreshRssCache', async () => {
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(makeAbortError()), { once: true });
      }),
    );

    const timedOut = await refreshRssCache('https://example.com/feed.xml', { timeoutMs: 25 });
    expect(timedOut.ok).toBe(false);
    expect(timedOut.error).toContain('temps');

    const ctrl = new AbortController();
    const p = refreshRssCache('https://example.com/feed.xml', { signal: ctrl.signal, timeoutMs: 5000 });
    ctrl.abort();
    const aborted = await p;
    expect(aborted.ok).toBe(false);
    expect(aborted.error).toContain('annulée');
  });
});
