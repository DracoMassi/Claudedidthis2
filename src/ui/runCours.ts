import { toBase64 } from '../lib/bytes';
import { computeLotCacheKey, getCachedLotMarkdown, setCachedLotMarkdown } from '../lib/cours/lotCache';
import { deduplicateCoursMarkdown } from '../lib/cours/mathPdfKit';
import { ImportQueue } from '../lib/cours/queue';
import { auditAndRepairFinalCours, quickCleanCoursMarkdown } from '../lib/cours/repair';
import { transcribeLot, transcribeRobust, transcriptionContextSignature, transcriptionPrompt, type TranscriptionContext } from '../lib/cours/transcribe';
import { checkPageMarkers, findEmptyPages, verifyLot } from '../lib/cours/verify';
import { NetworkError, RateLimitError } from '../lib/errors';
import { RequestBudget } from '../lib/gemini/budget';
import { type RobustCfg } from '../lib/gemini/robust';
import { resolveModelsForTask } from '../lib/gemini/router';
import { finishJob, getJob, isRunning, startJob, updateJob } from '../lib/jobs/store';
import {
  ackBackgroundJob,
  enqueueBackgroundJob,
  getBackgroundJobStatus,
  getFirebaseIdToken,
  getRelayConfig,
  loadPushSubscription,
} from '../lib/relay/supabaseRelay';
import type { Db } from '../lib/storage/db';
import { getSettings } from '../lib/storage/settings';
import { messageFor } from './messages';

const MAX_RELAY_RAW_BYTES = 8.5 * 1024 * 1024; // ~11,3 Mo en base64 (< 12 Mo serveur)

async function tryTranscribeViaRelay(params: {
  lot: { index: number; fromPage: number; toPage: number; mime?: string; data: Uint8Array };
  title: string;
  model: string;
  geminiKey: string;
  context?: TranscriptionContext;
  onMessage: (m: string) => void;
}): Promise<string | null> {
  const s = getSettings();
  if (!s.backgroundRelayEnabled || !params.geminiKey.trim() || params.context?.referenceFiles?.length) {
    return null;
  }
  if (params.lot.data.byteLength > MAX_RELAY_RAW_BYTES) return null;

  let token: string;
  try {
    token = await getFirebaseIdToken();
  } catch {
    return null;
  }

  const relay = getRelayConfig({ url: s.supabaseRelayUrl, vapidPublicKey: s.vapidPublicKey });
  const prompt = transcriptionPrompt(params.lot as Parameters<typeof transcriptionPrompt>[0], params.context);
  if (prompt.length > 59_000) return null;

  let jobId: string;
  try {
    const enq = await enqueueBackgroundJob(relay.url, token, {
      title: params.title,
      fromPage: params.lot.fromPage,
      toPage: params.lot.toPage,
      model: params.model,
      prompt,
      mimeType: params.lot.mime ?? 'application/pdf',
      base64Data: toBase64(params.lot.data),
      geminiApiKey: params.geminiKey.trim(),
      pushSubscription: loadPushSubscription(),
      appUrl: typeof window !== 'undefined' ? window.location.origin : undefined,
    });
    jobId = enq.id;
  } catch {
    return null;
  }

  params.onMessage(`Lot ${params.lot.index + 1} confié au relais Supabase (tu peux verrouiller l’écran)…`);
  const deadline = Date.now() + 155_000;
  let refreshed = false;

  while (Date.now() < deadline) {
    await new Promise((r) => window.setTimeout(r, 3_000));
    let job;
    try {
      job = await getBackgroundJobStatus(relay.url, token, jobId);
    } catch {
      if (!refreshed) {
        refreshed = true;
        try { token = await getFirebaseIdToken(true); continue; } catch { /* ignore */ }
      }
      continue;
    }
    if (!job) break;
    if (job.status === 'done') {
      void ackBackgroundJob(relay.url, token, jobId).catch(() => undefined);
      if (job.result_md) return job.result_md;
      throw new Error('Réponse vide retournée par le relais.');
    }
    if (job.status === 'error') {
      void ackBackgroundJob(relay.url, token, jobId).catch(() => undefined);
      throw new Error(job.error || 'Échec du lot côté relais Supabase.');
    }
  }
  return null;
}

/** Reprises automatiques : au plus 3 d'affilée, puis on laisse la main. */
const MAX_AUTO = 3;
let timer: number | undefined;
let autoTries = 0;
type QueuedCoursTask = { db: Db; id: string; title: string; context?: TranscriptionContext };
let pending: QueuedCoursTask | null = null;
let onlineListenerBound = false;
const queuedRuns: QueuedCoursTask[] = [];
const queueListeners = new Set<() => void>();

function ensureOnlineResumeListener(): void {
  if (onlineListenerBound || typeof window === 'undefined') return;
  onlineListenerBound = true;
  window.addEventListener('online', () => {
    if (!pending || isRunning('cours')) return;
    resumeNow();
  });
}

function notifyQueue(): void {
  for (const cb of queueListeners) {
    try { cb(); } catch { /* ignore */ }
  }
}

export function getQueuedCoursIds(): string[] {
  return queuedRuns.map((t) => t.id);
}

export function subscribeCoursQueue(cb: () => void): () => void {
  queueListeners.add(cb);
  return () => { queueListeners.delete(cb); };
}

export function dequeueCoursRun(id: string): void {
  const idx = queuedRuns.findIndex((t) => t.id === id);
  if (idx >= 0) {
    queuedRuns.splice(idx, 1);
    notifyQueue();
  }
}

export function clearCoursQueue(): void {
  if (!queuedRuns.length) return;
  queuedRuns.length = 0;
  notifyQueue();
}

function advanceCoursQueue(): void {
  if (isRunning('cours') || pending || queuedRuns.length === 0) return;
  const next = queuedRuns.shift()!;
  notifyQueue();
  window.setTimeout(() => {
    void startCoursRun(next.db, next.id, next.title, false, next.context);
  }, 50);
}

/**
 * Lance immédiatement si rien ne tourne, sinon ajoute l'import à la file d'attente FIFO
 * qui s'enchaînera automatiquement dès la fin du cours en cours.
 */
export function enqueueCoursRun(
  db: Db,
  id: string,
  title: string,
  context?: TranscriptionContext,
): 'started' | 'queued' | 'already' {
  const activeRef = getJob('cours')?.state === 'running' ? getJob('cours')?.ref : null;
  if (activeRef === id || pending?.id === id || queuedRuns.some((t) => t.id === id)) {
    return 'already';
  }
  if (!isRunning('cours') && !pending && getJob('cours')?.state !== 'waiting') {
    void startCoursRun(db, id, title, false, context);
    return 'started';
  }
  queuedRuns.push({ db, id, title, context });
  notifyQueue();
  return 'queued';
}

/** File d'import branchée sur Gemini : reprises, routeur par tâche, plafonds locaux, contrôle de chaque lot. */
function buildQueue(
  db: Db,
  onErr: (e: unknown) => void,
  onMessage: (m: string) => void,
  context?: TranscriptionContext,
  opts?: { bypassCache?: boolean },
): ImportQueue {
  const s = getSettings();
  const budget = new RequestBudget({ perMinute: s.maxPerMinute, perDay: s.maxPerDay }, undefined, 'sequentia.budget');
  let sigPromise: Promise<string> | null = null;
  const getSig = () => {
    if (!sigPromise) sigPromise = transcriptionContextSignature(context);
    return sigPromise;
  };
  return new ImportQueue(db, async (lot) => {
    try {
      const cacheKey = await computeLotCacheKey(lot, await getSig());
      const hasValidPages = (candidate: string, target: { fromPage: number; toPage: number }) => {
        const m = checkPageMarkers(candidate, target);
        const empty = findEmptyPages(candidate, target);
        return !m.missing.length && !m.unexpected.length && !m.duplicated.length && m.ordered && !empty.length;
      };
      if (!opts?.bypassCache) {
        const cached = await getCachedLotMarkdown(db, cacheKey);
        if (cached && hasValidPages(cached, lot)) {
          onMessage(`Lot ${lot.index + 1} récupéré du cache local (0 token consommé)`);
          return cached;
        }
      }
      // Modèles relus à chaque lot : tout changement de routage ou de modèle agit dès le lot suivant.
      const r = resolveModelsForTask('ocr_scan', getSettings());
      const cfg: RobustCfg = {
        key: s.geminiKey,
        models: r.models,
        budget,
        task: r.task,
        taskLabel: r.taskLabel,
        reason: r.reason,
        onEvent: (e) => onMessage(`${r.taskLabel} · ${e.message}`),
      };
      const md = await transcribeLot(lot, {
        llm: async (l) => {
          const relayMd = await tryTranscribeViaRelay({
            lot: l,
            title: getJob('cours')?.title ?? 'Cours',
            model: r.primary,
            geminiKey: getSettings().geminiKey || s.geminiKey,
            context,
            onMessage,
          });
          if (relayMd !== null) return relayMd;
          return transcribeRobust({ cfg, lot: l, context });
        },
      });
      if (hasValidPages(md, lot)) {
        await setCachedLotMarkdown(db, cacheKey, md);
      }
      return md;
    } catch (e) { onErr(e); throw e; }
  }, (lot, md) => verifyLot(lot, md));
}

async function runPostScanFinalAudit(
  db: Db,
  q: ImportQueue,
  id: string,
  title: string,
  context?: TranscriptionContext,
): Promise<{ message: string; outcome: 'ok' | 'warn' }> {
  const rawMd = await q.markdown(id);
  const meta = (await db.get(`import-meta:${id}`)) as { chapitre?: string; matiere?: string; niveau?: string } | undefined;
  const s = getSettings();
  const budget = new RequestBudget({ perMinute: s.maxPerMinute, perDay: s.maxPerDay }, undefined, 'sequentia.budget');
  const r = resolveModelsForTask('layout', s);
  const cfg: RobustCfg = {
    key: s.geminiKey,
    models: r.models,
    budget,
    task: r.task,
    taskLabel: r.taskLabel,
    reason: r.reason,
    onEvent: (e) => updateJob('cours', { message: `${r.taskLabel} · ${e.message}` }),
  };

  updateJob('cours', { message: `Contrôle du rendu final (${r.primary}) et auto-correction par Gemini…` });
  try {
    const lots = await q.lots(id);
    const audit = await auditAndRepairFinalCours({
      cfg,
      md: rawMd,
      title: meta?.chapitre || title,
      matiere: meta?.matiere,
      niveau: meta?.niveau,
      lots,
      programme: context?.programme,
      referenceLabels: context?.referenceLabels,
      referenceSnippets: context?.referenceSnippets,
      referenceFiles: context?.referenceFiles,
      compareMode: context?.compareMode,
    });

    const status: 'corrected' | 'partial' = audit.problemsAfter.length > 0 ? 'partial' : 'corrected';
    const summary = audit.aiCorrected
      ? `Rendu final inspecté (${audit.snapshotCount > 0 ? `${audit.snapshotCount} page${audit.snapshotCount > 1 ? 's' : ''} visuelle${audit.snapshotCount > 1 ? 's' : ''}` : 'Markdown & KaTeX'}) et auto-corrigé par Gemini avant affichage.`
      : audit.problemsAfter.length > 0
        ? `Rendu final contrôlé : ${audit.problemsAfter.length} point${audit.problemsAfter.length > 1 ? 's' : ''} reste${audit.problemsAfter.length > 1 ? 'nt' : ''} à vérifier.`
        : 'Rendu final contrôlé par Gemini : aucune anomalie majeure restante.';

    await q.saveFinalResult(id, audit.md, {
      ...(audit.changed ? { beforeMd: rawMd } : {}),
      note: summary,
      status,
    });

    if (audit.problemsAfter.length > 0) {
      return {
        outcome: 'warn',
        message: `Transcription terminée et relue par Gemini (${audit.problemsAfter.length} point${audit.problemsAfter.length > 1 ? 's' : ''} à vérifier dans Relire).`,
      };
    }
    return {
      outcome: 'ok',
      message: audit.aiCorrected
        ? 'Transcription terminée et rendu final auto-corrigé par Gemini avant affichage.'
        : 'Transcription terminée et validée après contrôle du rendu final.',
    };
  } catch {
    const cleaned = deduplicateCoursMarkdown(quickCleanCoursMarkdown(rawMd, meta?.chapitre || title)).md;
    await q.saveFinalResult(id, cleaned, {
      ...(cleaned !== rawMd ? { beforeMd: rawMd } : {}),
      note: 'Nettoyage & dédoublonnage automatiques appliqués : l’audit visuel Gemini n’a pas abouti. Tu peux le relancer dans l’éditeur.',
      status: 'failed',
    });
    return {
      outcome: 'warn',
      message: 'Transcription terminée, mais l’audit visuel Gemini a échoué. Tu peux le relancer dans Relire.',
    };
  }
}

/** Annule la reprise automatique prévue (la progression reste enregistrée). */
export function cancelAuto(): void {
  window.clearTimeout(timer);
  timer = undefined;
  pending = null;
  autoTries = 0;
  if (getJob('cours')?.state === 'waiting') finishJob('cours', { state: 'error', outcome: 'warn', message: 'Reprise automatique annulée. La progression est gardée : reprends quand tu veux' });
}

/** Relance tout de suite au lieu d'attendre la fin du délai. */
export function resumeNow(): void {
  if (!pending) return;
  const c = pending;
  window.clearTimeout(timer);
  pending = null;
  void startCoursRun(c.db, c.id, c.title, true, c.context);
}

const phaseText = (p: { index: number; total: number }) => `Lot ${p.index + 1} sur ${p.total}`;

/**
 * Transcrit les lots restants d'un import, puis donne à Gemini une copie du rendu final pour auto-correction
 * avant affichage à l'utilisateur. Continue quand on change d'onglet ; après une pause réseau ou quota court,
 * repart seul (3 fois au plus). Renvoie false si une transcription est déjà en cours.
 */
export async function startCoursRun(
  db: Db,
  id: string,
  title: string,
  auto = false,
  context?: TranscriptionContext,
): Promise<boolean> {
  if (isRunning('cours')) return false;
  ensureOnlineResumeListener();
  window.clearTimeout(timer);
  pending = null;
  if (!auto) autoTries = 0;
  startJob('cours', { title, ref: id, steps: 1, message: "Reprise de l'import…" });
  let last: unknown;
  const q = buildQueue(db, (e) => { last = e; }, (m) => updateJob('cours', { message: m }), context);
  try {
    const r = await q.run(id, (p) => {
      if (p.phase === 'start') {
        const rr = resolveModelsForTask('ocr_scan', getSettings());
        updateJob('cours', { step: p.index + 1, steps: p.total, message: `${phaseText(p)} : transcription par Gemini (${rr.primary})…` });
      }
      else updateJob('cours', { message: `${phaseText(p)} ${p.state === 'ok' ? 'transcrit et vérifié' : p.state === 'suspect' ? 'transcrit, à contrôler' : 'en échec'}` });
    });
    if (r === 'done') {
      autoTries = 0;
      if (context?.autoAudit !== false) {
        const res = await runPostScanFinalAudit(db, q, id, title, context);
        finishJob('cours', { state: 'done', outcome: res.outcome, message: res.message });
      } else {
        const rawMd = await q.markdown(id);
        const deduped = deduplicateCoursMarkdown(quickCleanCoursMarkdown(rawMd, title));
        if (deduped.md !== rawMd) {
          await q.saveFinalResult(id, deduped.md, {
            beforeMd: rawMd,
            note: 'Doublons et résidus mécaniques nettoyés automatiquement.',
            status: 'corrected',
          });
        }
        finishJob('cours', { state: 'done', outcome: 'ok', message: 'Transcription terminée (doublons et résidus nettoyés automatiquement).' });
      }
    } else if (last instanceof NetworkError && navigator.onLine === false) {
      pending = { db, id, title, context };
      updateJob('cours', { state: 'waiting', message: 'Connexion perdue. En attente du réseau : reprendra automatiquement dès le retour de la 4G/Wi-Fi. La progression est gardée' });
    } else if ((last instanceof NetworkError || (last instanceof RateLimitError && last.retryAfterSec <= 120)) && autoTries < MAX_AUTO && navigator.onLine !== false) {
      autoTries += 1;
      const delay = last instanceof RateLimitError ? last.retryAfterSec + 1 : 30;
      pending = { db, id, title, context };
      updateJob('cours', { state: 'waiting', resumeAt: Date.now() + delay * 1000, message: `${messageFor(last)}. Nouvel essai automatique (${autoTries}/${MAX_AUTO}). La progression est gardée` });
      timer = window.setTimeout(() => { pending = null; void startCoursRun(db, id, title, true, context); }, delay * 1000);
    } else {
      finishJob('cours', { state: 'error', outcome: 'error', message: `${last ? messageFor(last) : 'En pause'}. La progression est gardée` });
    }
  } catch (e) {
    finishJob('cours', { state: 'error', outcome: 'error', message: messageFor(e) });
  }
  if (!pending) advanceCoursQueue();
  return true;
}

/** Relance un seul lot (suspect ou en échec), puis recontrôle le rendu final si tous les lots sont prêts. */
export async function rerunCoursLot(
  db: Db,
  id: string,
  i: number,
  title: string,
  context?: TranscriptionContext,
): Promise<boolean> {
  if (isRunning('cours')) return false;
  window.clearTimeout(timer);
  pending = null;
  startJob('cours', { title: `${title} · lot ${i + 1}`, ref: id, steps: 1, message: `Relance du lot ${i + 1}…` });
  try {
    const q = buildQueue(db, () => undefined, (m) => updateJob('cours', { message: m }), context, { bypassCache: true });
    const st = await q.rerun(id, i, (p) => {
      const rr = resolveModelsForTask('ocr_scan', getSettings());
      updateJob('cours', { step: 1, message: `Lot ${p.index + 1} : transcription par Gemini (${rr.primary})…` });
    });
    const prog = await q.progress(id);
    if (context?.autoAudit !== false && prog.done >= prog.total) {
      const res = await runPostScanAuditMessage(db, q, id, title, context, st.state, i);
      finishJob('cours', { state: 'done', outcome: st.state === 'ok' ? 'ok' : 'warn', message: res });
    } else {
      finishJob('cours', { state: 'done', outcome: st.state === 'ok' ? 'ok' : 'warn', message: st.state === 'ok' ? `Lot ${i + 1} relu et vérifié` : `Lot ${i + 1} retranscrit, mais il reste à contrôler` });
    }
  } catch (e) {
    finishJob('cours', { state: 'error', outcome: 'error', message: messageFor(e) });
  }
  return true;
}

async function runPostScanAuditMessage(
  db: Db,
  q: ImportQueue,
  id: string,
  title: string,
  context: TranscriptionContext | undefined,
  lotState: 'pending' | 'ok' | 'suspect' | 'failed',
  i: number,
): Promise<string> {
  const res = await runPostScanFinalAudit(db, q, id, title, context);
  if (lotState === 'ok') return res.message;
  return `Lot ${i + 1} retranscrit puis auto-contrôlé par Gemini (vérifie le passage dans Relire).`;
}
