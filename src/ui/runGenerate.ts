import type { GeminiFilePart } from '../lib/gemini/client';
import { DEFAULT_FILES_API_THRESHOLD, uploadGeminiFile } from '../lib/gemini/files';
import { buildPrompt, splitCourseBatches } from '../lib/generate/context';
import { auditFicheCoverage } from '../lib/generate/coverage';
import { MAX_TOURS, generateFiche, generateMultiPartFiche } from '../lib/generate/loop';
import { formatProgramContext, type ProgramEntry } from '../lib/generate/programmes';
import { extractReferenceSlice, loadReferenceDocs } from '../lib/generate/referenceDocs';
import type { RefSet } from '../lib/generate/refs';
import { ensureFontsReady } from '../lib/render/fontsReady';
import { loadSources } from '../lib/generate/sources';
import { finishJob, isRunning, startJob, updateJob, updateJobStream } from '../lib/jobs/store';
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
  startJob('generate', {
    title: o.brief.sujet || o.brief.id,
    steps: MAX_TOURS,
    ref: o.brief.id,
    message: 'Préparation de ton espace : charte, exemples et cours…',
    stations: ['Rédaction', 'Reprise', 'Contrôle', 'Finalisation'],
  });
  try {
    await ensureFontsReady();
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

    const allowMultiPart = o.brief.format !== 'post'
      && (o.brief.densite === 'exhaustif' || ((o.brief.source_cours?.length ?? 0) > 0 && o.brief.densite !== 'synthese'));
    const batches = allowMultiPart ? splitCourseBatches(src.sections, 18_000) : [];

    // Si des PDF de référence lourds accompagnent plusieurs lots, on les téléverse une seule fois via l'API Files.
    if (files.length && s.geminiKey && batches.length > 1) {
      for (const [i, f] of files.entries()) {
        if (f.data.byteLength >= DEFAULT_FILES_API_THRESHOLD && !f.fileUri) {
          const uri = await uploadGeminiFile({
            key: s.geminiKey,
            mime: f.mime,
            data: f.data,
            displayName: `gen-ref-${i + 1}`,
          });
          if (uri) f.fileUri = uri;
        }
      }
    }

    let result;
    if (batches.length > 1) {
      let currentPart = 1;
      let totalStepsDone = 0;
      let systemForDeps = '';
      const totalBatches = batches.length;
      updateJob('generate', { step: 1, steps: totalBatches * MAX_TOURS, message: `Cours long détecté (${totalBatches} parties) : préparation…` });

      const onTour = () => {
        totalStepsDone += 1;
        updateJob('generate', { step: totalStepsDone });
      };
      const onEvent = (e: { message: string }) => updateJob('generate', { message: `Partie ${currentPart}/${totalBatches} · ${e.message}` });
      const onPhase = (m: string) => updateJob('generate', { message: `Partie ${currentPart}/${totalBatches} · ${m}` });
      const onStream = (lines: string[]) => updateJobStream('generate', lines);
      const checks = makeGenerateDeps(s, '', () => undefined, onEvent, onPhase, 'fiche_stem', onStream);

      result = await generateMultiPartFiche(
        o.brief,
        batches,
        (batch, part, partBrief) => {
          const p = buildPrompt({
            charte: src.charte,
            schema: schema as object,
            examples: src.examples,
            sections: batch,
            brief: partBrief,
            refs: o.refs,
            programme,
            referenceLabels,
            referenceSnippets,
            compareMode: o.compareMode,
            part,
          });
          systemForDeps = p.system;
          return { ...p, files };
        },
        {
          llm: async (messages) => makeGenerateDeps(s, systemForDeps, onTour, onEvent, onPhase, 'fiche_stem', onStream).llm(messages),
          validate: checks.validate,
          lint: checks.lint,
          render: checks.render,
        },
        {
          onPart: (idx) => {
            currentPart = idx;
            updateJob('generate', { message: `Partie ${idx}/${totalBatches} : génération approfondie du cours…` });
          },
        },
      );
    } else {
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
      result = await generateFiche(o.brief, { ...prompt, files }, makeGenerateDeps(
        s, prompt.system,
        (n) => updateJob('generate', { step: n }),
        (e) => updateJob('generate', { message: e.message }),
        (m) => updateJob('generate', { message: m }),
        'fiche_stem',
        (lines) => updateJobStream('generate', lines),
      ));
    }

    const savedDraft = result.ok && Boolean(result.fiche) && !result.error;
    if (savedDraft) {
      await putDraftFrom(o.db, o.brief, result);
    }
    const pagesCount = result.fiche?.pages.length ?? 0;
    const pagesSuffix = pagesCount > 1 ? ` (${pagesCount} pages)` : '';
    let coverageNote = '';
    if (savedDraft && result.fiche && src.sections.length > 0) {
      const cov = auditFicheCoverage(src.sections.join('\n\n'), result.fiche);
      if (cov.expected.length > 0) {
        const pct = Math.round(cov.ratio * 100);
        coverageNote = cov.missing.length > 0
          ? ` · Couverture ${pct}% (${cov.missing.length} point${cov.missing.length > 1 ? 's' : ''} à vérifier)`
          : ` · Couverture ${pct}%`;
      }
    }
    const message = result.error ? messageFor(result.error)
      : !savedDraft ? "La génération n'a pas abouti — aucun brouillon gardé dans Relire."
      : `Brouillon prêt${pagesSuffix}${coverageNote} après ${result.tours} tour${result.tours > 1 ? 's' : ''}`;
    finishJob('generate', { state: result.error ? 'error' : 'done', outcome: result.error ? 'error' : savedDraft ? 'ok' : 'warn', message, problems: result.problems, ref: o.brief.id });
  } catch (e) {
    finishJob('generate', { state: 'error', outcome: 'error', message: messageFor(e) });
  }
  return true;
}
