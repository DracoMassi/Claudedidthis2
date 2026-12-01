import { ImportQueue } from '../cours/queue';
import type { GithubRepo } from '../github/repo';
import type { Db, Draft } from '../storage/db';
import { JOBS_BRANCH, cancelPath, resultPath, statusPath, type JobStatus } from './spec';
import { loadPending, savePending, type PendingJob } from './upload';

type RemoteRepo = Pick<GithubRepo, 'readFileAt' | 'commitFiles'>;

export async function readStatus(repo: RemoteRepo, id: string): Promise<JobStatus | null> {
  const f = await repo.readFileAt(statusPath(id), JOBS_BRANCH);
  if (!f) return null;
  try { return JSON.parse(f.content) as JobStatus; } catch { return null; }
}

/** Demande l'annulation : le runner vérifie ce fichier entre deux étapes. */
export async function requestCancel(repo: RemoteRepo, id: string): Promise<void> {
  await repo.commitFiles(JOBS_BRANCH, [{ path: cancelPath(id), b64: btoa('annuler') }], 'Annulation demandée');
}

export type PendingOutcome = { job: PendingJob; etat: JobStatus['etat'] | 'inconnu'; status: JobStatus | null; message: string; resultat?: 'ok' | 'warn' | 'error' };

/**
 * Relit l'état de chaque tâche envoyée. Quand le résultat est prêt, il est importé en local (brouillon de fiche, ou import
 * de cours à relire) et la tâche sort de la liste. Une relecture ne change rien si rien n'a bougé.
 */
export async function checkPending(repo: RemoteRepo, db: Db): Promise<PendingOutcome[]> {
  const out: PendingOutcome[] = [];
  let pending = await loadPending(db);
  for (const job of [...pending]) {
    const status = await readStatus(repo, job.id);
    if (!status || status.etat === 'en_attente' || status.etat === 'en_cours') {
      out.push({ job, etat: status?.etat ?? 'en_attente', status, message: status?.etape ?? 'En attente du démarrage sur GitHub…' });
      continue;
    }
    if (status.etat === 'termine') {
      const res = await repo.readFileAt(resultPath(job.id), JOBS_BRANCH);
      if (!res) { out.push({ job, etat: 'en_cours', status, message: 'Résultat en cours d’écriture…' }); continue; }
      const data = JSON.parse(res.content) as Record<string, unknown>;
      if (job.kind === 'generate') await db.putDraft({ ...(data as unknown as Draft), updatedAt: Date.now() });
      else {
        const meta = { ...(job.meta ?? { matiere: 'maths', niveau: 'mpsi', chapitre: job.title, source: job.title }), statut: 'a_verifier' as const };
        await new ImportQueue(db, async () => '').importDone(job.id, String(data.md ?? ''));
        await db.put(`import-meta:${job.id}`, meta);
      }
      out.push({ job, etat: 'termine', status, message: status.message ?? 'Terminé', resultat: status.resultat === 'warn' ? 'warn' : 'ok' });
    } else {
      out.push({ job, etat: status.etat, status, message: status.message ?? (status.etat === 'annule' ? 'Annulé' : 'Échec sur GitHub'), resultat: 'error' });
    }
    pending = pending.filter((p) => p.id !== job.id);
    await savePending(db, pending);
  }
  return out;
}
