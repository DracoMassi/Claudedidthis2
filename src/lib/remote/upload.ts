import { toBase64 } from '../bytes';
import type { GithubRepo } from '../github/repo';
import type { Db } from '../storage/db';
import { JOBS_BRANCH, jobDir, specPath, type JobSpec } from './spec';

type RemoteRepo = Pick<GithubRepo, 'commitFiles' | 'readFileAt'>;
export type OutboxFile = { path: string; b64: string };
type OutboxEntry = { spec: JobSpec; files: OutboxFile[] };
export type PendingJob = { id: string; kind: JobSpec['kind']; title: string; sentAt: number; tab: 'Générer' | 'Cours'; meta?: JobSpec['meta'] };

const OUTBOX = 'remote-outbox';
const PENDING = 'remote-pending';
const list = async (db: Db, key: string): Promise<string[]> => { const v = await db.get(key); return Array.isArray(v) ? (v as string[]) : []; };

export async function loadPending(db: Db): Promise<PendingJob[]> {
  const v = await db.get(PENDING);
  return Array.isArray(v) ? (v as PendingJob[]) : [];
}
export const savePending = (db: Db, jobs: PendingJob[]): Promise<void> => db.put(PENDING, jobs);

/**
 * Met la tâche dans la boîte d'envoi locale : rien n'est perdu si le réseau coupe, l'envoi reprendra tout seul.
 * `pdfs` : fichiers à joindre (data brute), rangés dans jobs/<id>/cours/.
 */
export async function queueJob(db: Db, spec: JobSpec, pdfs: { name: string; data: Uint8Array }[] = []): Promise<void> {
  const files: OutboxFile[] = [
    { path: specPath(spec.id), b64: toBase64(new TextEncoder().encode(`${JSON.stringify(spec, null, 2)}\n`)) },
    ...pdfs.map((p) => ({ path: `${jobDir(spec.id)}/${p.name}`, b64: toBase64(p.data) })),
  ];
  await db.put(`${OUTBOX}:${spec.id}`, { spec, files } satisfies OutboxEntry);
  await db.put(OUTBOX, [...new Set([...(await list(db, OUTBOX)), spec.id])]);
}

/**
 * Envoie les tâches en attente : un seul commit par tâche. Une tâche déjà présente sur la branche compte comme envoyée
 * (reprise après coupure sans doublon). Renvoie les tâches envoyées maintenant.
 */
export async function flushOutbox(repo: RemoteRepo, db: Db): Promise<PendingJob[]> {
  const sent: PendingJob[] = [];
  for (const id of await list(db, OUTBOX)) {
    const entry = (await db.get(`${OUTBOX}:${id}`)) as OutboxEntry | undefined;
    if (!entry) continue;
    const deja = await repo.readFileAt(specPath(id), JOBS_BRANCH);
    if (!deja) await repo.commitFiles(JOBS_BRANCH, entry.files, `Tâche : ${entry.spec.title}`);
    const job: PendingJob = { id, kind: entry.spec.kind, title: entry.spec.title, sentAt: Date.now(), tab: entry.spec.kind === 'cours' ? 'Cours' : 'Générer', meta: entry.spec.meta };
    await savePending(db, [...(await loadPending(db)).filter((p) => p.id !== id), job]);
    await db.put(`${OUTBOX}:${id}`, undefined);
    await db.put(OUTBOX, (await list(db, OUTBOX)).filter((x) => x !== id));
    sent.push(job);
  }
  return sent;
}
