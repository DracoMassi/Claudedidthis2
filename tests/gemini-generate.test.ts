import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runJob } from '../remote/run-job';
import { fromBase64 } from '../src/lib/bytes';
import { clearLotCache } from '../src/lib/cours/lotCache';
import { ImportQueue } from '../src/lib/cours/queue';
import { transcribeRobust } from '../src/lib/cours/transcribe';
import { AuthError, BlockedError, NetworkError, NotFoundError, RateLimitError, ServerBusyError, TruncatedError } from '../src/lib/errors';
import { RequestBudget } from '../src/lib/gemini/budget';
import { callGemini, postGeminiDetailed } from '../src/lib/gemini/client';
import { extractJson } from '../src/lib/gemini/json';
import { withRetry } from '../src/lib/gemini/retry';
import { modelsOf, robustPost } from '../src/lib/gemini/robust';
import { buildPrompt, pickCourseSections, pickExamples, splitCourseBatches } from '../src/lib/generate/context';
import { generateFiche, generateMultiPartFiche, type GenerateDeps } from '../src/lib/generate/loop';
import { EMPTY_REFS, blockLabel, countBlocks, loadRefs, mergeRef, refFromFiche, refFromJson, refsToPrompt, removeBlock, removeRef, saveRefs } from '../src/lib/generate/refs';
import { splitSections, splitSectionsWithIntro } from '../src/lib/generate/sections';
import { loadSources } from '../src/lib/generate/sources';
import { GithubRepo } from '../src/lib/github/repo';
import { dismissJob, finishJob, getJob, isActive, isRunning, resetJobs, startJob, subscribeJobs, updateJob } from '../src/lib/jobs/store';
import { specPath, type JobSpec } from '../src/lib/remote/spec';
import { checkPending } from '../src/lib/remote/status';
import { flushOutbox, loadPending, queueJob, savePending } from '../src/lib/remote/upload';
import { openDb, type Db } from '../src/lib/storage/db';
import { saveSettings } from '../src/lib/storage/settings';
import type { Brief, Fiche } from '../src/lib/types';
import { messageFor } from '../src/ui/messages';
import { cancelAuto, resumeNow, startCoursRun } from '../src/ui/runCours';
import { runGenerate } from '../src/ui/runGenerate';

const resp = (status: number, body: unknown = {}, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const okResp = (text: string, finishReason = 'STOP') => resp(200, { candidates: [{ finishReason, content: { parts: [{ text }] } }] });
const asFetch = (f: unknown) => f as typeof fetch;
const fast = { sleep: async () => {}, random: () => 0, log: () => {} };

describe('Gemini client, JSON, budget, robustPost & bascule', () => {
  const call = (f: (u: string, i?: RequestInit) => Promise<Response>) =>
    callGemini({ key: 'K', model: 'm1', system: 'sys', messages: [{ role: 'user', text: 'salut' }], fetchImpl: vi.fn(f) as unknown as typeof fetch });

  it('extractJson retire les balises et signale un JSON tronqué', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(() => extractJson('{"a": 1, "b": [')).toThrowError(expect.objectContaining({ code: 'json' }));
  });

  it('callGemini et postGeminiDetailed gèrent réponses, erreurs HTTP, blocage et réseau', async () => {
    let seen: { url: string; body: any } | undefined;
    const t = await call(async (url, init) => {
      seen = { url, body: JSON.parse(String(init?.body)) };
      return resp(200, { candidates: [{ content: { parts: [{ text: '{"ok":' }, { text: 'true}' }] } }] });
    });
    expect(t).toBe('{"ok":true}');
    expect(seen?.url).toContain('/models/m1:generateContent');
    expect(seen?.url).toContain('key=K');
    expect(seen?.body.systemInstruction.parts[0].text).toBe('sys');
    expect(seen?.body.contents).toEqual([{ role: 'user', parts: [{ text: 'salut' }] }]);
    expect(seen?.body.generationConfig.responseMimeType).toBe('application/json');

    await expect(call(async () => resp(429, {}, { 'retry-after': '12' }))).rejects.toMatchObject({ name: 'RateLimitError', retryAfterSec: 12 });
    for (const s of [401, 403]) await expect(call(async () => resp(s))).rejects.toBeInstanceOf(AuthError);
    await expect(call(async () => { throw new TypeError('Failed to fetch'); })).rejects.toBeInstanceOf(NetworkError);

    const post = (r: () => Response) => postGeminiDetailed({ key: 'K', model: 'm', body: {}, fetchImpl: asFetch(async () => r()) });
    for (const s of [500, 502, 503, 504, 529]) await expect(post(() => resp(s))).rejects.toMatchObject({ name: 'ServerBusyError', status: s });
    await expect(post(() => resp(529))).rejects.toBeInstanceOf(NetworkError);
    expect(await post(() => okResp('x', 'MAX_TOKENS'))).toEqual({ text: 'x', finishReason: 'MAX_TOKENS' });
    await expect(post(() => resp(200, { promptFeedback: { blockReason: 'SAFETY' } }))).rejects.toBeInstanceOf(BlockedError);
    await expect(post(() => resp(200, { candidates: [{ content: { parts: [] } }] }))).rejects.toBeInstanceOf(NetworkError);
  });

  it('RequestBudget bloque après perMinute et libère après 61s', () => {
    let t = 0;
    const b = new RequestBudget({ perMinute: 5, perDay: 100 }, () => t);
    for (let i = 0; i < 5; i++) { expect(b.canSend()).toBe(true); b.record(); }
    expect(b.canSend()).toBe(false);
    expect(b.waitSeconds()).toBeGreaterThan(0);
    t = 61_000;
    expect(b.canSend()).toBe(true);

    const bConc = new RequestBudget({ perMinute: 5, perDay: 100 }, () => t);
    t = 1000;
    const ticket1 = bConc.record();
    t = 2000;
    const ticket2 = bConc.record();
    expect(bConc.used().day).toBe(2);
    bConc.refund(ticket1);
    expect(bConc.used().day).toBe(1);
    t = 61_500;
    // ticket2 (t=2000) reste encore dans la fenêtre de 60s ; ticket1 (t=1000) a bien été remboursé
    bConc.refund(ticket2);
    expect(bConc.used().day).toBe(0);
  });

  it('robustPost rembourse les 529, bascule après 4 essais et respecte le plafond local', async () => {
    const budget = new RequestBudget({ perMinute: 10, perDay: 100 });
    const seq = [resp(529), okResp('{"a":1}')];
    const f = vi.fn(async () => seq.shift() as Response);
    expect((await robustPost({ key: 'K', models: ['m'], budget, fetchImpl: asFetch(f), retry: fast }, {})).text).toBe('{"a":1}');
    expect(budget.used().day).toBe(1);

    const urls: string[] = [];
    const f2 = vi.fn(async (u: string) => { urls.push(u); return u.includes('/models/p:') ? resp(529) : okResp('ok'); });
    expect((await robustPost({ key: 'K', models: ['p', 's'], fetchImpl: asFetch(f2), retry: fast }, {})).text).toBe('ok');
    expect(urls.filter((u) => u.includes('/models/p:'))).toHaveLength(4);

    const b2 = new RequestBudget({ perMinute: 1, perDay: 100 });
    b2.record();
    const g = vi.fn();
    await expect(robustPost({ key: 'K', models: ['m'], budget: b2, fetchImpl: asFetch(g), retry: fast }, {})).rejects.toBeInstanceOf(RateLimitError);
    expect(g).not.toHaveBeenCalled();
  });

  it('transcribeRobust, modelsOf et messages d’erreur', async () => {
    const lot = { index: 0, fromPage: 1, toPage: 2, data: new Uint8Array([1, 2, 3]) };
    const cfg = (f: unknown) => ({ key: 'K', models: ['m'], fetchImpl: asFetch(f), retry: fast });
    await expect(transcribeRobust({ cfg: cfg(async () => okResp('# début', 'MAX_TOKENS')), lot })).rejects.toBeInstanceOf(TruncatedError);
    expect(await transcribeRobust({ cfg: cfg(async () => okResp('# Cours')), lot })).toBe('# Cours');

    expect(modelsOf({ model: 'a', modelSecours: ' b ' })).toEqual(['a', 'b']);
    expect(modelsOf({ model: 'a', modelSecours: 'b', modeleActif: 'secours' })).toEqual(['b', 'a']);
    expect(modelsOf({ model: 'a', modelSecours: '', modeleActif: 'secours' })).toEqual(['a']);
    expect(messageFor(new ServerBusyError(529))).toContain('surchargé (529)');
    expect(messageFor(new TruncatedError())).toContain('Réduis le nombre de pages');
    expect(messageFor(new BlockedError('SAFETY'))).toContain('SAFETY');
  });
});

describe('withRetry', () => {
  const setup = (models: string[]) => {
    const sleeps: number[] = [];
    const events: string[] = [];
    return { sleeps, events, o: { models, sleep: async (ms: number) => { sleeps.push(ms); }, random: () => 0, log: () => {}, onEvent: (e: { message: string }) => events.push(e.message) } };
  };

  it('backoff 529, bascule secours, arrêt immédiat sur auth/plafond, quota court/long et réseau', async () => {
    let t = setup(['a']), n = 0;
    expect(await withRetry(async () => { if (++n < 3) throw new ServerBusyError(529); return 'ok'; }, t.o)).toBe('ok');
    expect(t.sleeps).toEqual([1000, 2000]);

    t = setup(['a', 'b']);
    const calls: string[] = [];
    expect(await withRetry(async (m) => { calls.push(m); if (m === 'a') throw new ServerBusyError(529); return m; }, t.o)).toBe('b');
    expect(calls).toEqual(['a', 'a', 'a', 'a', 'b']);
    expect(t.sleeps).toEqual([1000, 2000, 4000]);
    expect(t.events.some((m) => m.includes('bascule sur b'))).toBe(true);

    await expect(withRetry(async (m) => { throw m === 'a' ? new ServerBusyError(529) : new NetworkError('404'); }, setup(['a', 'b']).o)).rejects.toMatchObject({ status: 529 });

    for (const err of [new AuthError(), new Error('boum'), new RateLimitError(60, true)]) {
      let k = 0;
      await expect(withRetry(async () => { k++; throw err; }, setup(['a', 'b']).o)).rejects.toBe(err);
      expect(k).toBe(1);
    }

    t = setup(['a']); n = 0;
    expect(await withRetry(async () => { if (++n === 1) throw new RateLimitError(5); return 'ok'; }, t.o)).toBe('ok');
    expect(t.sleeps).toEqual([5000]);

    t = setup(['a', 'b']);
    expect(await withRetry(async (m) => { if (m === 'a') throw new RateLimitError(60); return m; }, t.o)).toBe('b');
    expect(t.sleeps).toEqual([]);

    let nr = 0;
    await expect(withRetry(async () => { nr++; throw new NetworkError(); }, setup(['a', 'b']).o)).rejects.toBeInstanceOf(NetworkError);
    expect(nr).toBe(2);
  });
});

describe('context, generateFiche & références', () => {
  const v10: Fiche = JSON.parse(readFileSync('tests/fixtures/fiche-v10.json', 'utf8'));
  const brief: Brief = { id: 'b', matiere: 'maths', niveau: 'mpsi', chapitre: 'Continuité', sujet: 'théorème des valeurs intermédiaires' };
  const ficheOf = (titre: string, extra: Partial<Fiche['meta']> = {}): Fiche => ({ ...v10, meta: { ...v10.meta, titre, ...extra } });

  it('splitSections, pickExamples, pickCourseSections et buildPrompt', () => {
    expect(splitSections('# Titre\nintro\n## A\nun\n## B\ndeux')).toEqual([{ titre: 'A', texte: 'un' }, { titre: 'B', texte: 'deux' }]);

    const proche = ficheOf('Valeurs intermédiaires');
    const loin = ficheOf('Dénombrement');
    const exemple = ficheOf('Autre sujet', { exemple: true });
    expect(pickExamples([loin, proche, exemple], brief, 2).map((f) => f.meta.titre)).toEqual(['Autre sujet', 'Valeurs intermédiaires']);

    const cours = [
      { md: '## TVI\nle théorème des valeurs intermédiaires version brouillon', statut: 'a_verifier' as const },
      { md: '## TVI\nle théorème des valeurs intermédiaires version validée\n## Autre\nrien', statut: 'verifie' as const },
      { md: '## Dérivée\nrien à voir', statut: 'verifie' as const },
    ];
    const r = pickCourseSections(cours, brief, 3);
    expect(r).toHaveLength(2);
    expect(r[0]).toContain('version validée');
    expect(r[1]).toContain('brouillon');

    const p = buildPrompt({ charte: 'CHARTE-XYZ', schema: { title: 'SCHEMA-ABC' }, examples: [], sections: [], brief });
    expect(p.system).toContain('CHARTE-XYZ');
    expect(p.system).toContain('SCHEMA-ABC');
    expect(p.system).toContain('mpsi');
    expect(p.user).toContain('"sujet"');
    expect(p.user).toContain('aucun exemple');
  });

  it('generateFiche : tour 1, correction tour 2, 4 tours en échec et interruption 429', async () => {
    const prompt = { system: 's', user: 'u' };
    const bon = JSON.stringify(v10);
    const deps = (llm: GenerateDeps['llm'], over: Partial<GenerateDeps> = {}): GenerateDeps => ({
      llm, validate: () => [], lint: () => [], render: () => ({ katexErrors: [], overflow: [] }), ...over,
    });

    const llm1 = vi.fn(async () => bon);
    expect(await generateFiche(brief, prompt, deps(llm1))).toMatchObject({ ok: true, tours: 1 });
    expect(llm1).toHaveBeenCalledTimes(1);

    let n = 0;
    const llm2 = vi.fn(async () => bon);
    const validate = vi.fn(() => (++n === 1 ? [{ code: 'schema' as const, message: 'latex interdit ici', path: '/pages/0' }] : []));
    expect(await generateFiche(brief, prompt, deps(llm2, { validate }))).toMatchObject({ ok: true, tours: 2 });
    const second = llm2.mock.calls[1][0] as { role: string; text: string }[];
    expect(second.at(-1)?.text).toContain('latex interdit ici');
    expect(second.map((m) => m.role)).toEqual(['user', 'model', 'user']);

    const llm3 = vi.fn(async () => '{"pas": "une fiche"');
    const r3 = await generateFiche(brief, prompt, deps(llm3));
    expect(r3).toMatchObject({ ok: false, tours: 4, last: '{"pas": "une fiche"' });
    expect(r3.problems[0].code).toBe('json');

    let n4 = 0;
    const llm4 = vi.fn(async () => { if (++n4 === 2) throw new RateLimitError(12); return '{"x":1}'; });
    const r4 = await generateFiche(brief, prompt, deps(llm4, { validate: () => [{ code: 'schema' as const, message: 'invalide' }] }));
    expect(r4).toMatchObject({ ok: false, tours: 1, last: '{"x":1}' });
    expect(r4.error).toBeInstanceOf(RateLimitError);
  });

  it('références de la bibliothèque : sélection, JSON collé, fusion, prompt et persistance', async () => {
    const fiche: Fiche = {
      schema_version: '1.1',
      meta: { titre: 'Continuité', matiere: 'maths', niveau: 'mpsi', chapitre: 'C', statut: 'verifie' },
      pages: [
        { titre_page: 'Bases', blocks: [{ type: 'definition', terme: 'Continuité', enonce: 'f est continue en a si…' }, { type: 'theoreme', nom: 'TVI', enonce: 'Soit f…' }] },
        { blocks: [{ type: 'formule', latex: '\\int_a^b f' }, { type: 'question_cours', question: 'Quelle propriété ?', reponse: 'Énoncé.' }] },
      ],
    };
    expect(blockLabel(fiche.pages[0].blocks[0])).toBe('Définition : Continuité');
    expect(blockLabel(fiche.pages[1].blocks[0])).toBe('Formule : \\int_a^b f');
    expect(blockLabel({ type: 'exemple', enonce: 'x'.repeat(200) }).length).toBeLessThan(80);
    expect(refFromFiche(fiche, 'p').blocks.map((b) => [b.page, b.index])).toEqual([[0, 0], [0, 1], [1, 0], [1, 1]]);
    expect(refFromFiche(fiche, 'p', (page, i) => page === 1 && i === 0).blocks).toHaveLength(1);

    expect(refFromJson(JSON.stringify(fiche)).blocks).toHaveLength(4);
    expect(refFromJson(JSON.stringify(fiche.pages[0].blocks), 'mes blocs')).toMatchObject({ titre: 'mes blocs' });
    expect(refFromJson('{"type":"formulaire","titre":"Loi","lignes":[{"label":"GP","latex":"PV=nRT"}]}').blocks).toHaveLength(1);
    expect(() => refFromJson('pas du json')).toThrow('pas du JSON valide');
    expect(() => refFromJson('[1,2]')).toThrow('Aucun bloc reconnu');

    const a = refFromFiche(fiche, 'f', (p, i) => p === 0 && i === 0);
    let set = mergeRef(mergeRef(EMPTY_REFS, a), refFromFiche(fiche, 'f', (p) => p === 0));
    expect([set.items.length, countBlocks(set)]).toEqual([1, 2]);
    expect(mergeRef(set, refFromFiche(fiche, 'autre')).items).toHaveLength(2);
    set = removeBlock(removeBlock(set, 'f', 0, 0), 'f', 0, 1);
    expect(set.items).toHaveLength(0);
    expect(removeRef(mergeRef(EMPTY_REFS, a), 'f').items).toEqual([]);

    const full = mergeRef(EMPTY_REFS, refFromFiche(fiche, 'f'));
    expect(refsToPrompt(EMPTY_REFS)).toBe('');
    expect(refsToPrompt(full)).toContain('inspire-toi');
    expect(refsToPrompt({ ...full, mode: 'reprendre' })).toContain('BLOCS À REPRENDRE');
    expect(refsToPrompt(full, 120)).toMatch(/\(\d+ blocs? omis/);
    const base = { charte: 'C', schema: {}, examples: [], sections: [], brief };
    const avec = buildPrompt({ ...base, refs: full }).user;
    expect(avec.indexOf('RÉFÉRENCES')).toBeGreaterThan(avec.indexOf('EXEMPLES DE FICHES'));
    expect(avec.indexOf('RÉFÉRENCES')).toBeLessThan(avec.indexOf('EXTRAITS DE COURS'));

    const db = await openDb();
    const saved = mergeRef({ items: [], mode: 'reprendre' }, refFromFiche(fiche, 'f'));
    await saveRefs(db, saved);
    expect(await loadRefs(db)).toEqual(saved);
    await db.put('generate-refs', 'n’importe quoi');
    expect(await loadRefs(db)).toEqual(EMPTY_REFS);
  });
});

describe('store des tâches', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1_000_000); resetJobs(); });
  afterEach(() => { vi.useRealTimers(); resetJobs(); });

  it('suivi de tâche, « since », reprise et fermeture', () => {
    const f = vi.fn();
    const off = subscribeJobs(f);
    updateJob('generate', { step: 3 });
    expect(f).not.toHaveBeenCalled();
    startJob('generate', { title: 'Rolle', steps: 4, message: 'a' });
    expect(getJob('generate')).toMatchObject({ state: 'running', step: 0, steps: 4, title: 'Rolle' });
    vi.setSystemTime(1_005_000);
    updateJob('generate', { message: 'a' });
    expect(getJob('generate')?.since).toBe(1_000_000);
    updateJob('generate', { message: 'b' });
    expect(getJob('generate')?.since).toBe(1_005_000);
    vi.setSystemTime(1_007_000);
    updateJob('generate', { step: 2 });
    expect(getJob('generate')).toMatchObject({ since: 1_007_000, startedAt: 1_000_000 });
    expect(f).toHaveBeenCalledTimes(4);
    off();
    expect(isRunning('generate') && !isRunning('cours')).toBe(true);

    startJob('cours', { title: 't', steps: 2, message: 'm' });
    updateJob('cours', { state: 'waiting', resumeAt: 5 });
    expect([isActive('cours'), isRunning('cours'), getJob('cours')?.resumeAt]).toEqual([true, false, 5]);
    updateJob('cours', { state: 'running' });
    expect(getJob('cours')?.resumeAt).toBeUndefined();
    finishJob('cours', { state: 'done', outcome: 'warn', message: 'fini', problems: [{ code: 'json', message: 'x' }] });
    expect(getJob('cours')).toMatchObject({ state: 'done', outcome: 'warn', message: 'fini', problems: [{ code: 'json', message: 'x' }] });
    expect(isActive('cours')).toBe(false);
    dismissJob('cours');
    expect(getJob('cours')?.dismissed).toBe(true);
  });
});

describe('génération en arrière-plan sur GitHub (remote)', () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const spec = (id = 'j1', kind: JobSpec['kind'] = 'generate'): JobSpec => ({
    version: 1, id, kind, title: 'Rolle', createdAt: '2026-11-28T10:00:00Z',
    brief: { id: 'b', matiere: 'maths', niveau: 'mpsi', chapitre: 'C', sujet: 'Rolle' }, options: { modeles: ['m1'], tours: 4, lotPages: 2 },
  });

  it('commitFiles sur branche jobs, boîte d’envoi hors ligne et relecture de résultats', async () => {
    const calls: string[] = [];
    const bodies: Record<string, unknown> = {};
    let n = 0;
    const f = vi.fn(async (u: string, init?: RequestInit) => {
      const path = u.replace('https://api.github.com/repos/o/r', '') || '/';
      const key = `${init?.method ?? 'GET'} ${path}`;
      calls.push(key);
      if (init?.body) bodies[key] = JSON.parse(String(init.body));
      if (key === 'GET /git/ref/heads/jobs') return json({}, 404);
      if (key === 'GET /') return json({ default_branch: 'main' });
      if (key === 'GET /git/ref/heads/main') return json({ object: { sha: 'm1' } });
      if (key === 'GET /git/commits/m1') return json({ tree: { sha: 't1' } });
      if (key === 'POST /git/blobs') return json({ sha: `b${++n}` });
      if (key === 'POST /git/trees') return json({ sha: 't2' });
      if (key === 'POST /git/commits') return json({ sha: 'c2' });
      return json({});
    });
    const repo = new GithubRepo('o', 'r', 'tok', f as unknown as typeof fetch);
    expect(await repo.commitFiles('jobs', [{ path: 'jobs/j1/job.json', b64: 'AA==' }, { path: 'jobs/j1/cours/a.pdf', b64: 'BB==' }], 'Tâche')).toBe('c2');
    expect(calls.filter((c) => c === 'POST /git/commits')).toHaveLength(1);
    expect(calls.filter((c) => c === 'POST /git/blobs')).toHaveLength(2);
    expect(calls).toContain('POST /git/refs');
    expect(calls[calls.length - 1]).toBe('PATCH /git/refs/heads/jobs');
    expect(bodies['POST /git/refs']).toEqual({ ref: 'refs/heads/jobs', sha: 'm1' });

    const db = await openDb();
    const commitFiles = vi.fn(async () => 'c');
    const readFileAt = vi.fn(async () => null);
    const rMock = { commitFiles, readFileAt } as never;
    await queueJob(db, spec(), [{ name: 'cours/a.pdf', data: new Uint8Array([1, 2, 3]) }]);
    commitFiles.mockRejectedValueOnce(new NetworkError());
    await expect(flushOutbox(rMock, db)).rejects.toBeInstanceOf(NetworkError);
    expect(await loadPending(db)).toEqual([]);
    const sent = await flushOutbox(rMock, db);
    expect(sent.map((s) => s.id)).toEqual(['j1']);
    const files = (commitFiles.mock.calls[1] as unknown as [string, { path: string; b64: string }[]])[1];
    const texte = new TextDecoder().decode(fromBase64(files[0].b64));
    expect(JSON.parse(texte)).toMatchObject({ id: 'j1', kind: 'generate' });
    expect(texte).not.toMatch(/key|token|secret/i);
    expect(await flushOutbox(rMock, db)).toEqual([]);
    readFileAt.mockResolvedValueOnce({ content: '{}', sha: 's' } as never);
    await queueJob(db, spec('j1'));
    expect((await flushOutbox(rMock, db)).length).toBe(1);
    expect((await loadPending(db)).filter((p) => p.id === 'j1')).toHaveLength(1);

    const db2 = await openDb();
    const draft = { id: 'j1', fiche: null, raw: 'x', brief: spec().brief, problems: [], updatedAt: 1 };
    const statusFiles: Record<string, unknown> = {
      'jobs/j1/status.json': { etat: 'termine', etape: 'Terminé', maj: '', resultat: 'ok' }, 'jobs/j1/result.json': draft,
      'jobs/j2/status.json': { etat: 'termine', etape: 'Terminé', maj: '', resultat: 'warn' }, 'jobs/j2/result.json': { md: '# Cours\n\n<!-- page 1 -->\nTexte.' },
      'jobs/j3/status.json': { etat: 'en_cours', etape: 'Lot 2 sur 5', maj: '' },
      'jobs/j4/status.json': { etat: 'erreur', etape: 'Échec', maj: '', message: 'Gemini surchargé' },
    };
    const rStatus = { readFileAt: vi.fn(async (p: string) => (p in statusFiles ? { content: JSON.stringify(statusFiles[p]), sha: 's' } : null)) } as never;
    const mk = (id: string, kind: 'generate' | 'cours') => ({ id, kind, title: id, sentAt: 1, tab: kind === 'cours' ? 'Cours' as const : 'Générer' as const });
    await savePending(db2, [mk('j1', 'generate'), mk('j2', 'cours'), mk('j3', 'generate'), mk('j4', 'generate'), mk('j5', 'generate')]);
    const out = await checkPending(rStatus, db2);
    const by = Object.fromEntries(out.map((o) => [o.job.id, o]));
    expect([by.j1.resultat, by.j2.resultat, by.j3.resultat, by.j4.resultat, by.j5.resultat]).toEqual(['ok', 'warn', undefined, 'error', undefined]);
    expect(by.j3.message).toBe('Lot 2 sur 5');
    expect((await db2.getDraft('j1'))?.raw).toBe('x');
    expect(await new ImportQueue(db2, async () => '').markdown('j2')).toContain('Texte.');
    expect(specPath('j1')).toBe('jobs/j1/job.json');
  });

  it('runJob exécute génération, annulation, erreur et transcription PDF', async () => {
    const dossier = () => { const d = mkdtempSync(join(tmpdir(), 'seq-')); const contenu = join(d, 'contenu'); const job = join(d, 'jobs', 'j1'); mkdirSync(contenu); mkdirSync(job, { recursive: true }); return { contenu, job }; };
    const lire = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
    let { contenu, job } = dossier();
    writeFileSync(join(job, 'job.json'), JSON.stringify(spec()));
    const messages: string[] = [];
    const fetchImpl = vi.fn(async () => okResp('ceci n’est pas du JSON')) as unknown as typeof fetch;
    const st = await runJob({ contentDir: contenu, jobDir: job, key: 'K', fetchImpl, retry: fast, publish: (m) => messages.push(m) });
    expect(st).toMatchObject({ etat: 'termine', resultat: 'warn' });
    expect(fetchImpl).toHaveBeenCalledTimes(4);
    expect(messages.some((m) => m.includes('Tour 1 sur 4'))).toBe(true);
    expect(lire(join(job, 'result.json'))).toMatchObject({ id: 'b', brief: { sujet: 'Rolle' } });

    ({ contenu, job } = dossier());
    writeFileSync(join(job, 'job.json'), JSON.stringify(spec()));
    writeFileSync(join(job, 'cancel'), 'annuler');
    const f2 = vi.fn() as unknown as typeof fetch;
    expect(await runJob({ contentDir: contenu, jobDir: job, key: 'K', fetchImpl: f2, retry: fast })).toMatchObject({ etat: 'annule' });
    expect(f2).not.toHaveBeenCalled();

    ({ contenu, job } = dossier());
    writeFileSync(join(job, 'job.json'), JSON.stringify({ version: 9, kind: 'rm -rf /' }));
    expect(await runJob({ contentDir: contenu, jobDir: job, key: 'K', fetchImpl: f2, retry: fast })).toMatchObject({ etat: 'erreur' });

    ({ contenu, job } = dossier());
    const pdf = await PDFDocument.create();
    for (let i = 0; i < 3; i++) pdf.addPage([200, 200]);
    mkdirSync(join(job, 'cours'));
    writeFileSync(join(job, 'cours', 'a.pdf'), await pdf.save());
    writeFileSync(join(job, 'job.json'), JSON.stringify({ ...spec('j1', 'cours'), brief: undefined, meta: { matiere: 'maths', niveau: 'mpsi', chapitre: 'Dérivation', source: 'a.pdf' } }));
    const transcrire = vi.fn(async (_u: string, init?: RequestInit) => {
      const m = /pages de (\d+) à (\d+)/.exec(String(init?.body)) ?? ['', '1', '1'];
      return okResp(Array.from({ length: Number(m[2]) - Number(m[1]) + 1 }, (_, k) => `<!-- page ${Number(m[1]) + k} -->\nTexte de cours suffisamment long.`).join('\n\n'));
    }) as unknown as typeof fetch;
    expect(await runJob({ contentDir: contenu, jobDir: job, key: 'K', fetchImpl: transcrire, retry: fast })).toMatchObject({ etat: 'termine', resultat: 'ok' });
    expect(transcrire).toHaveBeenCalledTimes(2);
    expect(readFileSync(join(job, 'result.md'), 'utf8')).toContain('<!-- page 3 -->');
  });
});

describe('runners UI (startCoursRun & runGenerate)', () => {
  const transcription = (init?: RequestInit) => {
    const m = /pages de (\d+) à (\d+)/.exec(String(init?.body ?? ''));
    const [a, b] = m ? [Number(m[1]), Number(m[2])] : [1, 1];
    return okResp(Array.from({ length: b - a + 1 }, (_, k) => `<!-- page ${a + k} -->\nTexte de cours suffisamment long.`).join('\n\n'));
  };
  const lot = (i: number) => ({ index: i, fromPage: i + 1, toPage: i + 1, data: new Uint8Array([i, 1]), mime: 'image/png' });
  let db: Db;
  const seen: string[] = [];
  let off: () => void;

  beforeEach(async () => {
    localStorage.clear();
    resetJobs();
    db = await openDb();
    saveSettings({ geminiKey: 'K', model: 'principal-m', modelSecours: '', modeleActif: 'principal', maxPerMinute: 100, maxPerDay: 1000 });
    seen.length = 0;
    off = subscribeJobs(() => { const j = getJob('cours') ?? getJob('generate'); if (j) seen.push(j.message); });
  });
  afterEach(() => { off(); vi.unstubAllGlobals(); vi.useRealTimers(); cancelAuto(); resetJobs(); });

  it('startCoursRun : progression lot par lot, bascule modèle, reprise auto annulable et « Reprendre maintenant »', async () => {
    const enqueue = async (n = 2) => { await new ImportQueue(db, async () => '').enqueue('imp', Array.from({ length: n }, (_, i) => lot(i))); };
    await enqueue();
    saveSettings({ modelSecours: 'secours-m', modeleActif: 'secours', geminiRoutingMode: 'manuel' });
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (u: string, init?: RequestInit) => { urls.push(u); return transcription(init); }));
    startJob('cours', { title: 'autre', steps: 1, message: 'm' });
    expect(await startCoursRun(db, 'imp', 'T')).toBe(false);
    resetJobs();
    expect(await startCoursRun(db, 'imp', 'Optique')).toBe(true);
    expect(getJob('cours')).toMatchObject({ state: 'done', outcome: 'ok', steps: 2, step: 2, title: 'Optique', ref: 'imp' });
    expect(urls[0]).toContain('/models/secours-m:');
    expect(seen).toContain('Lot 1 sur 2 : transcription par Gemini (secours-m)…');
    expect(seen).toContain('Lot 2 sur 2 transcrit et vérifié');

    resetJobs();
    await clearLotCache(db);
    await enqueue();
    vi.useFakeTimers();
    let up = false;
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: RequestInit) => { if (!up) throw new TypeError('Failed to fetch'); return transcription(init); }));
    const waitSettled = async (pr: Promise<unknown>) => {
      let done = false;
      void pr.finally(() => { done = true; });
      for (let i = 0; i < 10 && !done; i++) {
        await vi.advanceTimersByTimeAsync(500);
      }
      await pr;
    };
    const p = startCoursRun(db, 'imp', 'T');
    await waitSettled(p);
    expect(getJob('cours')).toMatchObject({ state: 'waiting' });
    expect(getJob('cours')?.message).toContain('Nouvel essai automatique (1/3)');
    cancelAuto();
    expect(getJob('cours')).toMatchObject({ state: 'error', outcome: 'warn' });
    const q = startCoursRun(db, 'imp', 'T');
    await waitSettled(q);
    up = true;
    resumeNow();
    await vi.waitFor(() => expect(getJob('cours')?.state).toBe('done'));
  });

  it('runGenerate : 4 tours avec références, erreur dépôt sans appel Gemini, et blocage si tâche en cours', async () => {
    const repo = { listTree: vi.fn(async () => []), readFile: vi.fn(async () => { throw new NotFoundError(); }) } as never;
    const brief = { id: 'b', matiere: 'maths', niveau: 'mpsi', chapitre: 'C', sujet: 'TVI' };
    const fiche: Fiche = { schema_version: '1.1', meta: { titre: 'Source', matiere: 'maths', niveau: 'mpsi', chapitre: 'C', statut: 'verifie' }, pages: [{ blocks: [{ type: 'theoreme', nom: 'Rolle', enonce: 'Soit f…' }] }] };

    const bodies: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: RequestInit) => { bodies.push(String(init?.body)); return okResp('ceci n’est pas du JSON'); }));
    const refs = mergeRef({ ...EMPTY_REFS, mode: 'reprendre' }, refFromFiche(fiche, 'corpus/json/maths/s.json'));
    expect(await runGenerate({ repo, db, brief, refs })).toBe(true);
    expect(getJob('generate')).toMatchObject({ state: 'done', outcome: 'warn', step: 4, steps: 4, ref: 'b' });
    expect(bodies).toHaveLength(4);
    expect(bodies[0]).toContain('BLOCS À REPRENDRE');
    expect(bodies[0]).toContain('Rolle');
    expect(seen.some((m) => m.includes('Tour 1 sur 4 : envoi à Gemini (gemini-3.5-flash-lite'))).toBe(true);
    expect(await db.getDraft('b')).toBeUndefined();

    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    await runGenerate({ repo: { listTree: vi.fn(async () => { throw new TypeError('x'); }), readFile: vi.fn() } as never, db, brief });
    expect(getJob('generate')).toMatchObject({ state: 'error', outcome: 'error' });
    expect(f).not.toHaveBeenCalled();
    startJob('generate', { title: 'autre', steps: 4, message: 'm' });
    expect(await runGenerate({ repo, db, brief })).toBe(false);
  });

  it('mode fiche exhaustive : splitSectionsWithIntro, tokens courts (dl/rc), classement >6 cours, prompt exhaustif et overflowDetails', async () => {
    // 1. splitSectionsWithIntro préserve l'intro avant ## et fonctionne sans ##
    expect(splitSectionsWithIntro('---\nmatiere: physique\n---\n# Filtres\nLoi des mailles et pont diviseur.\n## Bode\nGain en dB.')).toEqual([
      { titre: 'Introduction / Notions clés', texte: 'Loi des mailles et pont diviseur.' },
      { titre: 'Bode', texte: 'Gain en dB.' },
    ]);
    expect(splitSectionsWithIntro('# Résumé\nTexte sans sous-titre.')).toEqual([
      { titre: 'Résumé', texte: 'Texte sans sous-titre.' },
    ]);

    // 2. pickCourseSections reconnait les tokens techniques courts (dl, rc) avec bornes de mot
    const rcBrief: Brief = {
      id: 'rc',
      matiere: 'physique',
      niveau: 'mpsi',
      chapitre: 'Circuit RC',
      sujet: 'Réponse indicielle et DL',
      densite: 'exhaustif',
    };
    const pickedShort = pickCourseSections(
      [
        { md: '## Régime libre RC\nÉquation différentielle du circuit RC.', statut: 'verifie' as const },
        { md: '## Autre chapitre\nMédecine générale sans rapport.', statut: 'verifie' as const },
      ],
      rcBrief,
      10,
      20000,
    );
    expect(pickedShort).toHaveLength(1);
    expect(pickedShort[0]).toContain('circuit RC');

    // 3. loadSources classe par pertinence avant lecture même avec >10 cours dans la matière
    const files: Record<string, string> = {};
    const tree = Array.from({ length: 10 }, (_, idx) => {
      const slug = idx === 8 ? 'z-developpements-limites' : `a-chapitre-${idx}`;
      const path = `corpus/cours/maths/${slug}.md`;
      files[path] = `---\nmatiere: maths\nniveau: mpsi\nchapitre: ${slug}\nstatut: verifie\n---\n# ${slug}\n## Formules\nDéveloppements limités de Taylor-Young.`;
      return { path, sha: `s-${idx}`, type: 'blob' as const };
    });
    const fakeRepo = {
      listTree: async () => tree,
      readFile: async (p: string) => {
        if (p in files) return { content: files[p], sha: '1' };
        throw new NotFoundError();
      },
    };
    const exhaustifBrief: Brief = {
      id: 'dl',
      matiere: 'maths',
      niveau: 'mpsi',
      chapitre: 'Développements limités',
      sujet: 'Taylor-Young',
      densite: 'exhaustif',
    };
    const loaded = await loadSources(fakeRepo, db, exhaustifBrief);
    expect(loaded.sections.some((s) => s.includes('Taylor-Young'))).toBe(true);

    // 4. buildPrompt et loop en mode exhaustif conservent le contenu lors d'un débordement chiffré en pixels
    const promptEx = buildPrompt({ charte: 'C', schema: {}, examples: [], sections: loaded.sections, brief: exhaustifBrief });
    expect(promptEx.system).toContain('fiche exhaustive A4');
    expect(promptEx.system).toContain('DÉPLACE les derniers blocs');

    const v10: Fiche = JSON.parse(readFileSync('tests/fixtures/fiche-v10.json', 'utf8'));
    let calls = 0;
    const llmOv = vi.fn(async () => JSON.stringify(v10));
    const resOv = await generateFiche(exhaustifBrief, promptEx, {
      llm: llmOv,
      validate: () => [],
      lint: () => [],
      render: () => (++calls === 1
        ? { katexErrors: [], overflow: [1], overflowDetails: [{ page: 1, extraPx: 145, blocks: 5 }] }
        : { katexErrors: [], overflow: [], overflowDetails: [] }),
    });
    expect(resOv.ok).toBe(true);
    const feedback = (llmOv.mock.calls[1][0] as { text: string }[]).at(-1)!.text;
    expect(feedback).toContain('+145 px sur 5 blocs');
    expect(feedback).toContain('sans supprimer de notions du cours');
  });

  it('passe outre les plafonds : >12 sections, >24k car. dans l’ordre du cours, >8 pages et génération multi-parties', async () => {
    const longBody = 'Définition précise et démonstration complète. '.repeat(80); // ~3.5k par section
    const sectionsMd = Array.from({ length: 16 }, (_, idx) => `## Section ${idx + 1}\n${longBody} (repère S${idx + 1})`).join('\n\n');
    const coursePath = 'corpus/cours/maths/algebre-lineaire.md';
    const fakeRepo = {
      listTree: async () => [{ path: coursePath, sha: 's1', type: 'blob' as const }],
      readFile: async (p: string) => {
        if (p === coursePath) return { content: `---\nmatiere: maths\nniveau: mpsi\nchapitre: Algèbre linéaire\nstatut: verifie\n---\n# Algèbre linéaire\n\n${sectionsMd}`, sha: '1' };
        throw new NotFoundError();
      },
    };
    const targetedBrief: Brief = {
      id: 'alg',
      matiere: 'maths',
      niveau: 'mpsi',
      chapitre: 'Algèbre linéaire',
      sujet: 'Espaces vectoriels',
      densite: 'exhaustif',
      source_cours: [coursePath],
    };

    const loaded = await loadSources(fakeRepo, db, targetedBrief);
    expect(loaded.sections).toHaveLength(16);
    expect(loaded.sections[0]).toContain('repère S1');
    expect(loaded.sections[15]).toContain('repère S16');

    const batches = splitCourseBatches(loaded.sections, 18_000);
    expect(batches.length).toBeGreaterThanOrEqual(3);

    const seenParts: string[] = [];
    const perPartPageCount = 4;
    const llm = vi.fn(async (msgs: { role: string; text: string }[]) => {
      const userTxt = msgs[0].text;
      seenParts.push(userTxt);
      const partFiche: Fiche = {
        schema_version: '1.1',
        meta: { titre: 'Algèbre linéaire', matiere: 'maths', niveau: 'mpsi', chapitre: 'Algèbre linéaire', statut: 'a_verifier' },
        pages: Array.from({ length: perPartPageCount }, (_, k) => ({
          titre_page: `Page ${k + 1}`,
          blocks: [{ type: 'definition', terme: `Terme ${k + 1}`, enonce: 'Énoncé rigoureux.' }],
        })),
      };
      return JSON.stringify(partFiche);
    });

    const multi = await generateMultiPartFiche(
      targetedBrief,
      batches,
      (batch, part, partBrief) => buildPrompt({ charte: 'C', schema: {}, examples: [], sections: batch, brief: partBrief, part }),
      { llm, validate: () => [], lint: () => [], render: () => ({ katexErrors: [], overflow: [] }) },
    );

    expect(multi.ok).toBe(true);
    expect(multi.fiche?.pages.length).toBe(batches.length * perPartPageCount);
    expect(multi.fiche?.pages.length).toBeGreaterThan(8);
    expect(seenParts[0]).toContain('Partie 1 sur');
    expect(seenParts.at(-1)).toContain(`Partie ${batches.length} sur ${batches.length}`);
  });
});
