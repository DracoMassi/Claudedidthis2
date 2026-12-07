import type { GeminiFilePart } from '../lib/gemini/client';
import { buildPrompt } from '../lib/generate/context';
import { MAX_TOURS, generateFiche } from '../lib/generate/loop';
import { formatProgramContext, type ProgramEntry } from '../lib/generate/programmes';
import { extractReferenceSlice, loadReferenceDocs } from '../lib/generate/referenceDocs';
import type { RefSet } from '../lib/generate/refs';
import { loadSources } from '../lib/generate/sources';
import { finishJob, isRunning, startJob, updateJob } from '../lib/jobs/store';
import schema from '../lib/schema/schema.json';
import { CorpusStore, type CorpusRepoLike } from '../lib/storage/corpus';
import type { Db } from '../lib/storage/db';
import { getSettings } from '../lib/storage/settings';
import type { Brief } from '../lib/types';
import { putDraftFrom } from './draftFrom';
import { makeGenerateDeps } from './geminiDeps';
import { messageFor } from './messages';

export type ReferenceSelection = {
  docId: string;
  fromPage: number;
  toPage: number;
};

/**
 * Lance la génération d'une fiche, hors de tout composant : elle continue quand on change d'onglet, et sa progression
 * est publiée dans le store des tâches. Renvoie false si une génération est déjà en cours.
 */
export async function runGenerate(o: {
  repo: CorpusRepoLike | null;
  db: Db;
  brief: Brief;
  refs?: RefSet;
  programEntries?: ProgramEntry[];
  referenceSelections?: ReferenceSelection[];
  compareMode?: boolean;
}): Promise<boolean> {
  if (isRunning('generate')) return false;
  const s = getSettings();
  const corpus = o.repo ?? new CorpusStore(o.db, null);
  startJob('generate', { title: o.brief.sujet || o.brief.id, steps: MAX_TOURS, ref: o.brief.id, message: 'Préparation de ton espace : charte, exemples et cours…' });
  try {
    await document.fonts?.ready;
    let src;
    try { src = await loadSources(corpus, o.db, o.brief); }
    catch (e) {
      const hasRemote = corpus instanceof CorpusStore && corpus.hasRemote;
      finishJob('generate', { state: 'error', outcome: 'error', message: messageFor(e, { source: hasRemote ? 'github' : 'gemini' }) });
      return true;
    }

    const programme = o.programEntries?.length ? formatProgramContext(o.programEntries) : undefined;
    const referenceLabels: string[] = [];
    const referenceSnippets: string[] = [];
    const files: GeminiFilePart[] = [];

    if (o.referenceSelections?.length) {
      updateJob('generate', { message: 'Découpe ciblée des manuels / PDF de référence…' });
      const docs = await loadReferenceDocs(o.db);
      const byId = new Map(docs.map((d) => [d.id, d]));
      let totalBytes = 0;
      for (const sel of o.referenceSelections) {
        const doc = byId.get(sel.docId);
        if (!doc) continue;
        const slice = await extractReferenceSlice(doc, sel.fromPage, sel.toPage);
        referenceLabels.push(slice.label);
        if (slice.textSnippet) {
          referenceSnippets.push(`### ${slice.label}\n${slice.textSnippet}`);
        }
        if (slice.file) {
          if (totalBytes + slice.file.data.byteLength <= 15 * 1024 * 1024) {
            files.push(slice.file);
            totalBytes += slice.file.data.byteLength;
          }
        }
      }
    }

    const prompt = buildPrompt({
      charte: src.charte,
      schema: schema as object,
      examples: src.examples,
      sections: src.sections,
      brief: o.brief,
      refs: o.refs,
      programme,
      referenceLabels,
      referenceSnippets,
      compareMode: o.compareMode,
    });
    updateJob('generate', { step: 1, message: 'Préparation de la requête…' });
    const result = await generateFiche(o.brief, { ...prompt, files }, makeGenerateDeps(
      s, prompt.system,
      (n) => updateJob('generate', { step: n }),
      (e) => updateJob('generate', { message: e.message }),
      (m) => updateJob('generate', { message: m }),
    ));
    await putDraftFrom(o.db, o.brief, result);
    const message = result.error ? messageFor(result.error)
      : !result.ok ? "La fiche n'a pas passé tous les contrôles. Le dernier essai est gardé dans les brouillons"
      : `Brouillon prêt après ${result.tours} tour${result.tours > 1 ? 's' : ''}`;
    finishJob('generate', { state: result.error ? 'error' : 'done', outcome: result.error ? 'error' : result.ok ? 'ok' : 'warn', message, problems: result.problems, ref: o.brief.id });
  } catch (e) {
    finishJob('generate', { state: 'error', outcome: 'error', message: messageFor(e) });
  }
  return true;
}
