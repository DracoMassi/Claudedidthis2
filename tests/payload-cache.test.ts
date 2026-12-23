import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearLotCache,
  computeLotCacheKey,
  getCachedLotMarkdown,
  setCachedLotMarkdown,
} from '../src/lib/cours/lotCache';
import { transcribeRobust, transcriptionContextSignature } from '../src/lib/cours/transcribe';
import { buildBody } from '../src/lib/gemini/client';
import { clearGeminiFileCache, toGeminiPart, uploadGeminiFile } from '../src/lib/gemini/files';
import { generateFiche } from '../src/lib/generate/loop';
import { sha256Hex, sha256Text } from '../src/lib/hash';
import { openDb } from '../src/lib/storage/db';
import type { Brief } from '../src/lib/types';

const okGeminiJson = (text: string) =>
  new Response(
    JSON.stringify({
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }],
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );

describe('sha256 & cache de fichiers Gemini Files API', () => {
  beforeEach(() => {
    localStorage.clear();
    clearGeminiFileCache();
  });

  afterEach(() => {
    clearGeminiFileCache();
    vi.restoreAllMocks();
  });

  it('calcule des empreintes déterministes et distinctes', async () => {
    const a = await sha256Text('cours-mpsi-1');
    const b = await sha256Text('cours-mpsi-1');
    const c = await sha256Text('cours-mpsi-2');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(await sha256Hex(new Uint8Array([1, 2, 3]))).toHaveLength(a.length);
  });

  it('téléverse une seule fois par empreinte + clé API et réutilise fileUri', async () => {
    const uploadFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          file: {
            uri: 'https://generativelanguage.googleapis.com/v1beta/files/abc123',
            name: 'files/abc123',
            mimeType: 'application/pdf',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const pdf = new Uint8Array(1024).fill(7);

    const uri1 = await uploadGeminiFile({
      key: 'KEY_A',
      mime: 'application/pdf',
      data: pdf,
      displayName: 'manuel.pdf',
      fetchImpl: uploadFetch,
    });
    const uri2 = await uploadGeminiFile({
      key: 'KEY_A',
      mime: 'application/pdf',
      data: pdf,
      displayName: 'manuel.pdf',
      fetchImpl: uploadFetch,
    });
    expect(uri1).toBe('https://generativelanguage.googleapis.com/v1beta/files/abc123');
    expect(uri2).toBe(uri1);
    expect(uploadFetch).toHaveBeenCalledTimes(1);

    // Une autre clé API possède son propre espace de cache.
    await uploadGeminiFile({
      key: 'KEY_B',
      mime: 'application/pdf',
      data: pdf,
      fetchImpl: uploadFetch,
    });
    expect(uploadFetch).toHaveBeenCalledTimes(2);
  });

  it('bascule en repli transparent sur inlineData si trop petit ou si upload échoue', async () => {
    const small = new Uint8Array([10, 20, 30]);
    const smallPart = await toGeminiPart({ key: 'K', mime: 'application/pdf', data: small });
    expect('inlineData' in smallPart).toBe(true);

    const big = new Uint8Array(2048).fill(9);
    const failFetch = vi.fn(async () => new Response('err', { status: 500 }));
    const fallbackPart = await toGeminiPart({
      key: 'K',
      mime: 'application/pdf',
      data: big,
      minBytes: 1024,
      fetchImpl: failFetch,
    });
    expect(failFetch).toHaveBeenCalledTimes(1);
    expect('inlineData' in fallbackPart).toBe(true);

    const body = buildBody('sys', [
      { role: 'user', text: 'txt', files: [{ mime: 'application/pdf', data: big, fileUri: 'https://files/xyz' }] },
    ]) as { contents: { parts: Record<string, unknown>[] }[] };
    expect(body.contents[0].parts[0]).toEqual({ fileData: { mimeType: 'application/pdf', fileUri: 'https://files/xyz' } });
  });

  it('transcribeRobust partage l’upload Files API d’une référence lourde entre plusieurs lots', async () => {
    const bigRef = new Uint8Array(1_100_000).fill(3);
    const uploadUrls: string[] = [];
    const callBodies: string[] = [];

    const fetchImpl: typeof fetch = async (url, init) => {
      const u = String(url);
      if (u.includes('/upload/v1beta/files')) {
        uploadUrls.push(u);
        return new Response(
          JSON.stringify({ file: { uri: 'https://generativelanguage.googleapis.com/v1beta/files/ref99', mimeType: 'application/pdf' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      callBodies.push(String(init?.body ?? ''));
      return okGeminiJson('<!-- page 1 -->\n# Chapitre');
    };

    const cfg = { key: 'K-TEST', models: ['m1'], fetchImpl, circuitBreaker: null };
    const ctx = { referenceFiles: [{ mime: 'application/pdf', data: bigRef }] };

    await transcribeRobust({ cfg, lot: { index: 0, fromPage: 1, toPage: 1, data: new Uint8Array([1, 2, 3]) }, context: ctx });
    await transcribeRobust({ cfg, lot: { index: 1, fromPage: 2, toPage: 2, data: new Uint8Array([4, 5, 6]) }, context: ctx });

    expect(uploadUrls).toHaveLength(1);
    expect(callBodies).toHaveLength(2);
    expect(callBodies[0]).toContain('files/ref99');
    expect(callBodies[1]).toContain('files/ref99');
  });
});

describe('generateFiche : fenêtre glissante compacte sans PDF sur les tours de correction', () => {
  const brief: Brief = {
    id: 'test-compact',
    matiere: 'maths',
    niveau: 'mpsi',
    chapitre: 'Séries',
    sujet: 'Séries numériques',
    densite: 'exhaustif',
    source_cours: ['c.md'],
  };

  it('envoie les fichiers binaires uniquement au tour 1 et conserve 3 messages compacts aux tours suivants', async () => {
    const snapshots: { role: string; text: string; hasFiles: boolean }[][] = [];
    let turn = 0;

    const res = await generateFiche(
      brief,
      {
        system: 'sys',
        user: 'BRIEF_TEXT',
        files: [{ mime: 'application/pdf', data: new Uint8Array([1, 2, 3, 4]) }],
      },
      {
        llm: async (messages) => {
          turn++;
          snapshots.push(messages.map((m) => ({ role: m.role, text: m.text, hasFiles: Boolean(m.files?.length) })));
          return JSON.stringify({ draft: turn });
        },
        validate: () => (turn < 3 ? [{ code: 'schema', message: `err-${turn}` }] : []),
        lint: () => [],
        render: () => ({ katexErrors: [], overflow: [] }),
      },
      4,
    );

    expect(res.ok).toBe(true);
    expect(res.tours).toBe(3);

    // Tour 1 : demande initiale + fichier PDF
    expect(snapshots[0]).toEqual([{ role: 'user', text: 'BRIEF_TEXT', hasFiles: true }]);

    // Tour 2 : pas de PDF, brouillon 1 + err-1
    expect(snapshots[1].map((m) => m.role)).toEqual(['user', 'model', 'user']);
    expect(snapshots[1].every((m) => !m.hasFiles)).toBe(true);
    expect(snapshots[1][1].text).toBe('{"draft":1}');
    expect(snapshots[1][2].text).toContain('err-1');

    // Tour 3 : toujours 3 messages compacts (pas d'accumulation du brouillon 1 ni de err-1)
    expect(snapshots[2].map((m) => m.role)).toEqual(['user', 'model', 'user']);
    expect(snapshots[2].every((m) => !m.hasFiles)).toBe(true);
    expect(snapshots[2][1].text).toBe('{"draft":2}');
    expect(snapshots[2][2].text).toContain('err-2');
    expect(snapshots[2][2].text).not.toContain('err-1');
  });
});

describe('lotCache : cache local SHA-256 des lots transcrits', () => {
  it('restitue le Markdown en cache, distingue les contextes et borne la taille du cache', async () => {
    const db = await openDb();
    await clearLotCache(db);

    const lot = { data: new Uint8Array([10, 20, 30, 40]), fromPage: 1, toPage: 3, mime: 'application/pdf' };
    const sig1 = await transcriptionContextSignature({ programme: 'BO 2021', glossary: [] });
    const sig2 = await transcriptionContextSignature({ programme: 'BO 2025', glossary: [] });

    const k1 = await computeLotCacheKey(lot, sig1);
    const k2 = await computeLotCacheKey(lot, sig2);
    const k3 = await computeLotCacheKey({ ...lot, fromPage: 4, toPage: 6 }, sig1);
    expect(k1).not.toBe(k2);
    expect(k1).not.toBe(k3);

    expect(await getCachedLotMarkdown(db, k1)).toBeNull();
    await setCachedLotMarkdown(db, k1, '<!-- page 1 -->\n# Intégration');
    expect(await getCachedLotMarkdown(db, k1)).toBe('<!-- page 1 -->\n# Intégration');

    // Éviction LRU/FIFO au-delà de 80 entrées
    for (let i = 0; i < 85; i++) {
      await setCachedLotMarkdown(db, `synthetic-${i}`, `# Lot ${i}`);
    }
    expect(await getCachedLotMarkdown(db, k1)).toBeNull();
    expect(await getCachedLotMarkdown(db, 'synthetic-84')).toBe('# Lot 84');

    await clearLotCache(db);
    expect(await getCachedLotMarkdown(db, 'synthetic-84')).toBeNull();
  });
});
