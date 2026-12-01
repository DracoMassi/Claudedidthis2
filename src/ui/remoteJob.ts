import { NetworkError } from '../lib/errors';
import { MAX_TOURS } from '../lib/generate/loop';
import type { RefSet } from '../lib/generate/refs';
import type { GithubRepo } from '../lib/github/repo';
import { modelsOf } from '../lib/gemini/robust';
import { finishJob, getJob, isActive, startJob, updateJob } from '../lib/jobs/store';
import { newJobId, safePdfName, type JobSpec } from '../lib/remote/spec';
import { checkPending, requestCancel, type PendingOutcome } from '../lib/remote/status';
import { flushOutbox, loadPending, queueJob } from '../lib/remote/upload';
import type { Db } from '../lib/storage/db';
import { getSettings } from '../lib/storage/settings';
import type { Brief } from '../lib/types';
import { messageFor } from './messages';

const POLL_MS = 15_000;
let timer: number | undefined;

/** Tâche « générer une fiche » : le brief et les références partent, GitHub fait le reste (sources lues dans le dépôt). */
export const generateSpec = (brief: Brief, refs: RefSet, now = Date.now()): JobSpec => ({
  version: 1, id: newJobId(brief.sujet || brief.chapitre, now), kind: 'generate', title: brief.sujet || brief.chapitre, createdAt: new Date(now).toISOString(),
  brief, refs, options: { modeles: modelsOf(getSettings()), tours: MAX_TOURS },
});

/** Tâche « transcrire des PDF de cours » : les PDF partent une seule fois, le découpage et la transcription se font sur GitHub. */
export const coursSpec = (meta: NonNullable<JobSpec['meta']>, noms: string[], now = Date.now()): JobSpec => ({
  version: 1, id: newJobId(meta.chapitre, now), kind: 'cours', title: meta.chapitre, createdAt: new Date(now).toISOString(),
  meta, fichiers: noms.map((n) => `cours/${safePdfName(n)}`),
  options: { modeles: modelsOf(getSettings()), tours: 1, lotPages: getSettings().lotPages },
});

const tabOfSpec = (s: JobSpec) => (s.kind === 'cours' ? 'Cours' as const : 'Générer' as const);

function show(r: PendingOutcome): void {
  const cur = getJob('remote');
  if (!cur || cur.ref !== r.job.id || !isActive('remote')) startJob('remote', { title: r.job.title, steps: 3, ref: r.job.id, tab: r.job.tab, message: '' });
  if (r.resultat) {
    updateJob('remote', { step: 3 });
    finishJob('remote', { state: r.resultat === 'error' ? 'error' : 'done', outcome: r.resultat, message: r.resultat === 'error' ? r.message : `${r.job.kind === 'cours' ? 'Cours transcrit sur GitHub, prêt à relire' : 'Brouillon prêt, généré sur GitHub'}${r.resultat === 'warn' ? ' (des contrôles restent à corriger)' : ''}` });
  } else updateJob('remote', { step: 2, message: `Sur GitHub : ${r.message}` });
}

/** Relit l'état des tâches envoyées, importe les résultats prêts, et arrête la surveillance quand plus rien n'attend. */
export async function poll(repo: GithubRepo, db: Db): Promise<void> {
  try {
    for (const r of await checkPending(repo, db)) show(r);
  } catch (e) {
    if (!(e instanceof NetworkError)) { stopPolling(); finishJob('remote', { state: 'error', outcome: 'error', message: messageFor(e, { source: 'github' }) }); }
    return;
  }
  if ((await loadPending(db)).length === 0) stopPolling();
}
export function stopPolling(): void { window.clearInterval(timer); timer = undefined; }
export function startPolling(repo: GithubRepo, db: Db): void {
  if (timer !== undefined) return;
  timer = window.setInterval(() => void poll(repo, db), POLL_MS);
  void poll(repo, db);
}

/** À l'ouverture de l'appli et au retour du réseau : envoie ce qui attend dans la boîte d'envoi, puis reprend la surveillance. */
export async function reconcile(repo: GithubRepo, db: Db): Promise<void> {
  try { await flushOutbox(repo, db); } catch { return; } // pas de réseau : on retentera plus tard
  if ((await loadPending(db)).length) startPolling(repo, db);
}

/** Envoie une tâche à GitHub. Renvoie false si une tâche distante est déjà en cours. */
export async function sendRemote(o: { repo: GithubRepo; db: Db; spec: JobSpec; pdfs?: { name: string; data: Uint8Array }[] }): Promise<boolean> {
  if (isActive('remote')) return false;
  startJob('remote', { title: o.spec.title, steps: 3, ref: o.spec.id, tab: tabOfSpec(o.spec), message: 'Enregistrement dans la boîte d’envoi…' });
  try {
    await queueJob(o.db, o.spec, o.pdfs?.map((p) => ({ ...p, name: `cours/${safePdfName(p.name)}` })));
    updateJob('remote', { step: 1, message: 'Envoi à GitHub (un seul commit)…' });
    await flushOutbox(o.repo, o.db);
    updateJob('remote', { step: 2, message: 'Envoyé ✓ Tu peux quitter l’appli : GitHub travaille. Le résultat sera importé à ton retour.' });
    startPolling(o.repo, o.db);
  } catch (e) {
    finishJob('remote', e instanceof NetworkError
      ? { state: 'error', outcome: 'warn', message: 'Pas de réseau : la tâche est gardée sur l’appareil et partira dès que la connexion revient (rouvre l’appli à ce moment-là).' }
      : { state: 'error', outcome: 'error', message: messageFor(e, { source: 'github' }) });
  }
  return true;
}

/** Demande l'annulation de la tâche distante en cours. */
export async function cancelRemote(repo: GithubRepo): Promise<void> {
  const j = getJob('remote');
  if (!j?.ref) return;
  try { await requestCancel(repo, j.ref); updateJob('remote', { message: 'Annulation demandée : elle sera prise en compte à la prochaine étape sur GitHub' }); }
  catch (e) { updateJob('remote', { message: messageFor(e, { source: 'github' }) }); }
}
