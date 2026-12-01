import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { runJob } from '../remote/run-job';
import { ImportQueue } from '../src/lib/cours/queue';
import { NetworkError } from '../src/lib/errors';
import { fromBase64 } from '../src/lib/bytes';
import { GithubRepo } from '../src/lib/github/repo';
import { specPath, type JobSpec } from '../src/lib/remote/spec';
import { checkPending } from '../src/lib/remote/status';
import { flushOutbox, loadPending, queueJob, savePending } from '../src/lib/remote/upload';
import { openDb } from '../src/lib/storage/db';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const spec = (id = 'j1', kind: JobSpec['kind'] = 'generate'): JobSpec => ({
  version: 1, id, kind, title: 'Rolle', createdAt: '2026-11-28T10:00:00Z',
  brief: { id: 'b', matiere: 'maths', niveau: 'mpsi', chapitre: 'C', sujet: 'Rolle' }, options: { modeles: ['m1'], tours: 4, lotPages: 2 },
});
const reply = (text: string) => json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] });

describe('génération en arrière-plan sur GitHub', () => {
  it('envoi : UN commit pour tous les fichiers, branche créée au besoin (création, blobs, arbre, commit, référence)', async () => {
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
    expect(bodies['POST /git/trees']).toMatchObject({ base_tree: 't1', tree: [{ path: 'jobs/j1/job.json', sha: 'b1' }, { path: 'jobs/j1/cours/a.pdf', sha: 'b2' }] });
    expect(bodies['POST /git/commits']).toMatchObject({ tree: 't2', parents: ['m1'] });
  });

  it('boîte d’envoi : rien n’est perdu hors connexion, reprise sans doublon, aucun secret dans la tâche', async () => {
    const db = await openDb();
    const commitFiles = vi.fn(async () => 'c');
    const readFileAt = vi.fn(async () => null);
    const repo = { commitFiles, readFileAt } as never;
    await queueJob(db, spec(), [{ name: 'cours/a.pdf', data: new Uint8Array([1, 2, 3]) }]);
    commitFiles.mockRejectedValueOnce(new NetworkError());
    await expect(flushOutbox(repo, db)).rejects.toBeInstanceOf(NetworkError); // pas de réseau : la tâche reste dans la boîte
    expect(await loadPending(db)).toEqual([]);
    const sent = await flushOutbox(repo, db); // le réseau revient
    expect(sent.map((s) => s.id)).toEqual(['j1']);
    expect(commitFiles).toHaveBeenCalledTimes(2);
    const files = (commitFiles.mock.calls[1] as unknown as [string, { path: string; b64: string }[]])[1];
    expect(files.map((x) => x.path)).toEqual(['jobs/j1/job.json', 'jobs/j1/cours/a.pdf']);
    const texte = new TextDecoder().decode(fromBase64(files[0].b64));
    expect(JSON.parse(texte)).toMatchObject({ id: 'j1', kind: 'generate', options: { modeles: ['m1'] } });
    expect(texte).not.toMatch(/key|token|secret/i);
    expect(await flushOutbox(repo, db)).toEqual([]); // boîte vide : rien à renvoyer
    readFileAt.mockResolvedValueOnce({ content: '{}', sha: 's' } as never); // déjà présente sur GitHub : comptée comme envoyée
    await queueJob(db, spec('j1'));
    expect((await flushOutbox(repo, db)).length).toBe(1);
    expect(commitFiles).toHaveBeenCalledTimes(2);
    expect((await loadPending(db)).filter((p) => p.id === 'j1')).toHaveLength(1);
  });

  it('retour : l’avancement est relu, les résultats prêts sont importés (brouillon, cours) et sortent de la liste', async () => {
    const db = await openDb();
    const draft = { id: 'j1', fiche: null, raw: 'x', brief: spec().brief, problems: [], updatedAt: 1 };
    const files: Record<string, unknown> = {
      'jobs/j1/status.json': { etat: 'termine', etape: 'Terminé', maj: '', resultat: 'ok' }, 'jobs/j1/result.json': draft,
      'jobs/j2/status.json': { etat: 'termine', etape: 'Terminé', maj: '', resultat: 'warn' }, 'jobs/j2/result.json': { md: '# Cours\n\n<!-- page 1 -->\nTexte.' },
      'jobs/j3/status.json': { etat: 'en_cours', etape: 'Lot 2 sur 5', maj: '' },
      'jobs/j4/status.json': { etat: 'erreur', etape: 'Échec', maj: '', message: 'Gemini surchargé' },
    };
    const repo = { readFileAt: vi.fn(async (p: string) => (p in files ? { content: JSON.stringify(files[p]), sha: 's' } : null)) } as never;
    const mk = (id: string, kind: 'generate' | 'cours') => ({ id, kind, title: id, sentAt: 1, tab: kind === 'cours' ? 'Cours' as const : 'Générer' as const });
    await savePending(db, [mk('j1', 'generate'), mk('j2', 'cours'), mk('j3', 'generate'), mk('j4', 'generate'), mk('j5', 'generate')]);
    const out = await checkPending(repo, db);
    const by = Object.fromEntries(out.map((o) => [o.job.id, o]));
    expect([by.j1.resultat, by.j2.resultat, by.j3.resultat, by.j4.resultat, by.j5.resultat]).toEqual(['ok', 'warn', undefined, 'error', undefined]);
    expect(by.j3.message).toBe('Lot 2 sur 5');
    expect(by.j4.message).toBe('Gemini surchargé');
    expect(by.j5.message).toContain('En attente');
    expect((await db.getDraft('j1'))?.raw).toBe('x');
    expect(await new ImportQueue(db, async () => '').markdown('j2')).toContain('Texte.');
    expect(await db.get('import-meta:j2')).toMatchObject({ statut: 'a_verifier' });
    expect((await loadPending(db)).map((p) => p.id)).toEqual(['j3', 'j5']);
    expect(await checkPending(repo, db)).toHaveLength(2); // une relecture n'importe rien de plus
    expect(specPath('j1')).toBe('jobs/j1/job.json');
  });

  it('exécution sur GitHub : génération (état à chaque tour, annulation) et transcription de PDF', async () => {
    const dossier = () => { const d = mkdtempSync(join(tmpdir(), 'seq-')); const contenu = join(d, 'contenu'); const job = join(d, 'jobs', 'j1'); mkdirSync(contenu); mkdirSync(job, { recursive: true }); return { contenu, job }; };
    const lire = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
    const fast = { sleep: async () => {}, random: () => 0, log: () => {} };
    // génération : Gemini ne renvoie jamais de JSON valide → 4 tours, brouillon conservé, verdict « warn »
    let { contenu, job } = dossier();
    writeFileSync(join(job, 'job.json'), JSON.stringify(spec()));
    const messages: string[] = [];
    const fetchImpl = vi.fn(async () => reply('ceci n’est pas du JSON')) as unknown as typeof fetch;
    const st = await runJob({ contentDir: contenu, jobDir: job, key: 'K', fetchImpl, retry: fast, publish: (m) => messages.push(m) });
    expect(st).toMatchObject({ etat: 'termine', resultat: 'warn' });
    expect(fetchImpl).toHaveBeenCalledTimes(4);
    expect(messages.some((m) => m.includes('Tour 1 sur 4'))).toBe(true);
    expect(lire(join(job, 'status.json'))).toMatchObject({ etat: 'termine' });
    expect(lire(join(job, 'result.json'))).toMatchObject({ id: 'b', brief: { sujet: 'Rolle' } });
    // annulation demandée : l'exécution s'arrête avant d'appeler Gemini
    ({ contenu, job } = dossier());
    writeFileSync(join(job, 'job.json'), JSON.stringify(spec()));
    writeFileSync(join(job, 'cancel'), 'annuler');
    const f2 = vi.fn() as unknown as typeof fetch;
    expect(await runJob({ contentDir: contenu, jobDir: job, key: 'K', fetchImpl: f2, retry: fast })).toMatchObject({ etat: 'annule' });
    expect(f2).not.toHaveBeenCalled();
    // tâche illisible : erreur claire, sans plantage
    ({ contenu, job } = dossier());
    writeFileSync(join(job, 'job.json'), JSON.stringify({ version: 9, kind: 'rm -rf /' }));
    expect(await runJob({ contentDir: contenu, jobDir: job, key: 'K', fetchImpl: f2, retry: fast })).toMatchObject({ etat: 'erreur' });
    // transcription : 3 pages en lots de 2, une transcription par lot, repères de page contrôlés
    ({ contenu, job } = dossier());
    const pdf = await PDFDocument.create();
    for (let i = 0; i < 3; i++) pdf.addPage([200, 200]);
    mkdirSync(join(job, 'cours'));
    writeFileSync(join(job, 'cours', 'a.pdf'), await pdf.save());
    writeFileSync(join(job, 'job.json'), JSON.stringify({ ...spec('j1', 'cours'), brief: undefined, meta: { matiere: 'maths', niveau: 'mpsi', chapitre: 'Dérivation', source: 'a.pdf' } }));
    const transcrire = vi.fn(async (_u: string, init?: RequestInit) => {
      const m = /pages de (\d+) à (\d+)/.exec(String(init?.body)) ?? ['', '1', '1'];
      return reply(Array.from({ length: Number(m[2]) - Number(m[1]) + 1 }, (_, k) => `<!-- page ${Number(m[1]) + k} -->\nTexte de cours suffisamment long.`).join('\n\n'));
    }) as unknown as typeof fetch;
    expect(await runJob({ contentDir: contenu, jobDir: job, key: 'K', fetchImpl: transcrire, retry: fast })).toMatchObject({ etat: 'termine', resultat: 'ok' });
    expect(transcrire).toHaveBeenCalledTimes(2);
    expect(readFileSync(join(job, 'result.md'), 'utf8')).toContain('<!-- page 3 -->');
    expect(lire(join(job, 'result.json')).meta.chapitre).toBe('Dérivation');
  });
});
