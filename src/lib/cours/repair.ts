import { toBase64 } from '../bytes';
import { TruncatedError } from '../errors';
import { toGeminiPart } from '../gemini/files';
import { robustPost, type RobustCfg } from '../gemini/robust';
import { getProgrammeLabel, isProgramNiveau } from '../generate/programmes';
import type { Problem } from '../types';
import { INLINE_AI_DIRECTIVE_RULE, MARKDOWN_FORMAT_RULE, checkMarkdown, cleanColonContainers, detectInlineAiDirectives, unwrapMarkdownFence } from './checks';
import type { Lot } from './chunk';
import {
  applyFrenchMathTypography,
  deduplicateCoursMarkdown,
  FOUR_PASS_PDF_RULES,
  nonEmptyPageMarkers,
} from './mathPdfKit';
import { captureCoursRenderSnapshot, type RenderedPageImage } from './renderSnapshot';
import { extractAbbreviationCandidates, formatGlossaryForPrompt, loadGlossary, queuePendingCandidates } from './abbreviations';
import { MAX_INLINE_BYTES } from './transcribe';
import { pageMarkers } from './verify';

export type IllisibleHit = {
  start: number;
  end: number;
  label: string;
  page?: number;
};

const ILLISIBLE_RE = /\[(?:illisible|lot non transcrit[^\]]*)\]/gi;
const NOISE_LINE_RE = /^(?:#{1,4}\s*)?\[?\s*de\s+\d+\s+[àa]\s+\d+\s*\]?\s*$/i;

/** Nettoie les résidus mécaniques fréquents (lignes « de N à M », `\text{...}` hors maths, titre `#` manquant). */
export function quickCleanCoursMarkdown(md: string, fallbackTitle?: string): string {
  // Répare les cours déjà stockés : fence englobante (même nue non refermée), conteneurs
  // ::: inconnus déballés, ::: orphelins retirés, :::figure mal formés normalisés.
  const lines = cleanColonContainers(unwrapMarkdownFence(md)).split('\n');
  const cleanedLines: string[] = [];
  let inCode = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('```')) {
      inCode = !inCode;
      cleanedLines.push(line);
      continue;
    }
    if (!inCode && NOISE_LINE_RE.test(trimmed)) continue;

    if (inCode) {
      cleanedLines.push(line);
      continue;
    }

    // Supprime \text{...} uniquement hors des délimiteurs $...$ / $$...$$
    let out = '';
    let i = 0;
    while (i < line.length) {
      if (line.startsWith('$$', i)) {
        const end = line.indexOf('$$', i + 2);
        if (end !== -1) {
          out += line.slice(i, end + 2);
          i = end + 2;
          continue;
        }
      }
      if (line[i] === '$' && (i === 0 || line[i - 1] !== '\\')) {
        let end = i + 1;
        while (end < line.length && (line[end] !== '$' || line[end - 1] === '\\')) end++;
        if (end < line.length) {
          out += line.slice(i, end + 1);
          i = end + 1;
          continue;
        }
      }
      if (line.startsWith('\\text{', i)) {
        const close = line.indexOf('}', i + 6);
        if (close > i + 6) {
          out += line.slice(i + 6, close);
          i = close + 1;
          continue;
        }
      }
      out += line[i];
      i++;
    }
    cleanedLines.push(out);
  }

  let res = cleanedLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  res = applyFrenchMathTypography(res);
  const title = fallbackTitle?.trim();
  if (title && !/^#\s+\S/m.test(res)) {
    res = `# ${title}\n\n${res}`.trim();
  }
  return res;
}

/** Repère tous les passages `[illisible]` et `[lot non transcrit ...]` avec leur numéro de page associé. */
export function findIllisibleOffsets(md: string): IllisibleHit[] {
  const hits: IllisibleHit[] = [];
  const pageMarks = [...md.matchAll(/<!--\s*page\s+(\d+)\s*-->/g)].map((m) => ({
    index: m.index ?? 0,
    page: Number(m[1]),
  }));

  let m: RegExpExecArray | null;
  const re = new RegExp(ILLISIBLE_RE.source, 'gi');
  while ((m = re.exec(md)) !== null) {
    const start = m.index;
    let page: number | undefined;
    for (const pm of pageMarks) {
      if (pm.index <= start) page = pm.page;
      else break;
    }
    hits.push({ start, end: start + m[0].length, label: m[0], page });
  }
  return hits;
}

/** Sélectionne les lots source (PDF ou images) correspondant aux pages contenant `[illisible]` ou un lot échoué. */
export function pickIllisibleLots(md: string, lots: Lot[], maxLots = 2): Lot[] {
  if (!lots.length) return [];
  const hits = findIllisibleOffsets(md);
  if (!hits.length) return [];

  const chosen: Lot[] = [];
  const seenIdx = new Set<number>();

  for (const h of hits) {
    if (h.page === undefined) continue;
    const match = lots.find((l) => h.page! >= l.fromPage && h.page! <= l.toPage);
    if (match && !seenIdx.has(match.index)) {
      seenIdx.add(match.index);
      chosen.push(match);
      if (chosen.length >= maxLots) return chosen;
    }
  }

  if (!chosen.length) {
    return lots.slice(0, maxLots);
  }
  return chosen;
}

/** Vérifie que l'auto-correction IA n'a ni tronqué le cours ni supprimé de repères `<!-- page N -->` non vides ou de sections uniques. */
export function shouldAcceptRepairedMarkdown(beforeMd: string, afterMd: string): boolean {
  const afterTrim = afterMd.trim();
  if (!afterTrim) return false;

  // On compare au cours dédupliqué pour accepter les vraies suppressions de doublons sans autoriser les troncatures.
  const dedupBefore = deduplicateCoursMarkdown(beforeMd);
  const baselineMd = dedupBefore.changed ? dedupBefore.md : beforeMd;

  const beforeLen = baselineMd.replace(/\s+/g, '').length;
  const afterLen = afterTrim.replace(/\s+/g, '').length;
  const minRatio = beforeLen > 240 ? 0.78 : 0.45;
  if (beforeLen > 120 && afterLen < beforeLen * minRatio) return false;

  const beforePages = [...new Set(nonEmptyPageMarkers(baselineMd))];
  if (beforePages.length >= 2) {
    const afterPages = new Set(pageMarkers(afterTrim));
    if (beforePages.some((p) => !afterPages.has(p))) return false;
  }

  const beforeHeadings = (baselineMd.match(/^##\s+\S/gm) ?? []).length;
  if (beforeHeadings >= 4) {
    const afterHeadings = (afterTrim.match(/^##\s+\S/gm) ?? []).length;
    if (afterHeadings < Math.ceil(beforeHeadings * 0.65)) return false;
  }

  return true;
}

/**
 * Découpe un long cours Markdown en tronçons inférieurs à `maxChars` sans jamais couper
 * à l'intérieur d'un bloc de code (```) ou d'équations ($$...$$).
 */
export function splitCoursIntoChunks(md: string, maxChars = 9000): string[] {
  const normalized = md.replace(/\r\n/g, '\n');
  if (normalized.length <= maxChars) return [normalized];

  const lines = normalized.split('\n');
  const blocks: string[] = [];
  let buf: string[] = [];
  let inCode = false;
  let inMath = false;

  const flush = () => {
    if (buf.length) {
      blocks.push(buf.join('\n'));
      buf = [];
    }
  };

  for (const line of lines) {
    const t = line.trim();
    const isCodeFence = t.startsWith('```');
    const isDisplayMathFence = !inCode && t === '$$';
    const isBoundary =
      !inCode &&
      !inMath &&
      buf.length > 0 &&
      (/^<!--\s*page\s+\d+\s*-->$/i.test(t) || /^##\s+\S/.test(t));

    if (isBoundary) {
      flush();
    }

    buf.push(line);

    if (isCodeFence) {
      inCode = !inCode;
    } else if (isDisplayMathFence) {
      inMath = !inMath;
    } else if (!inCode && t.startsWith('$$') && t.endsWith('$$') && t.length > 4) {
      // Bloc $$...$$ sur une seule ligne : ne bascule pas inMath
    } else if (!inCode && t.includes('$$')) {
      const count = (t.match(/\$\$/g) ?? []).length;
      if (count % 2 === 1) inMath = !inMath;
    }
  }
  flush();

  // Si un bloc dépasse encore maxChars, sous-découpe sur les lignes vides hors code/maths
  const sizedBlocks: string[] = [];
  for (const block of blocks) {
    if (block.length <= maxChars) {
      sizedBlocks.push(block);
      continue;
    }
    const subLines = block.split('\n');
    let subBuf: string[] = [];
    let subInCode = false;
    let subInMath = false;
    for (const line of subLines) {
      const t = line.trim();
      const canSplitHere = !subInCode && !subInMath && t === '' && subBuf.join('\n').length >= maxChars * 0.6;
      subBuf.push(line);
      if (t.startsWith('```')) subInCode = !subInCode;
      else if (!subInCode && t === '$$') subInMath = !subInMath;
      else if (!subInCode && t.includes('$$')) {
        const count = (t.match(/\$\$/g) ?? []).length;
        if (count % 2 === 1) subInMath = !subInMath;
      }
      if (canSplitHere) {
        sizedBlocks.push(subBuf.join('\n'));
        subBuf = [];
      }
    }
    if (subBuf.length) sizedBlocks.push(subBuf.join('\n'));
  }

  const chunks: string[] = [];
  let cur = '';
  for (const b of sizedBlocks) {
    if (!cur) {
      cur = b;
    } else if (cur.length + 1 + b.length <= maxChars) {
      cur += `\n${b}`;
    } else {
      chunks.push(cur);
      cur = b;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

function cleanGeminiMarkdownResponse(text: string): string {
  const stripped = unwrapMarkdownFence(text).trim();
  const { cleanMd, candidates } = extractAbbreviationCandidates(stripped);
  if (candidates.length) queuePendingCandidates(candidates);
  return cleanMd;
}

const HUMANITIES_MATIERES = new Set([
  'philosophie',
  'philo',
  'histoire',
  'anglais',
  'lettres',
  'francais',
  'français',
  'langues',
]);

function isHumanitiesSubject(matiere?: string): boolean {
  return HUMANITIES_MATIERES.has((matiere ?? '').trim().toLowerCase());
}

export type CoursRepairOptions = {
  md: string;
  matiere?: string;
  niveau?: string;
  problems?: Problem[];
  programme?: string;
  referenceLabels?: string[];
  referenceSnippets?: string[];
  compareMode?: boolean;
  userInstruction?: string;
  hasRenderedImages?: boolean;
  isAutoAudit?: boolean;
};

/** Construit le prompt de réparation / enrichissement / inspection du rendu final du cours Markdown. */
export function buildRepairPrompt(o: CoursRepairOptions): string {
  const hasCpgeBo = isProgramNiveau(o.niveau ?? '');
  const boLabel = hasCpgeBo ? getProgrammeLabel(o.niveau ?? '') : '';
  const isHumanities = isHumanitiesSubject(o.matiere);
  const roleLabel = isHumanities
    ? 'professeur agrégé de lettres / sciences humaines et relecteur éditorial'
    : hasCpgeBo
      ? 'professeur agrégé de CPGE et relecteur éditorial'
      : 'professeur et relecteur éditorial académique';

  const parts: string[] = [
    o.isAutoAudit
      ? `Tu es ${roleLabel}. L'étudiant n'a PAS encore vu ce cours scanné : tu viens de recevoir une copie directe de son rendu final avant affichage pour relire chaque phrase, corriger la langue, les majuscules, les passages [illisible] et le rendu.`
      : `Tu es ${roleLabel}. Relis intégralement ce cours issu d'un scan, rends chaque phrase claire et naturelle, corrige les majuscules/accords et lève les passages [illisible] sans en dénaturer la structure.`,
  ];

  const targets: string[] = [
    '1. RELECTURE PHRASE PAR PHRASE & LISIBILITÉ : relis tout le texte phrase par phrase pour rendre chaque phrase grammaticalement correcte et immédiatement compréhensible. Recolle les mots coupés en fin de ligne ou hachés par le scan/OCR, corrige les coquilles d’OCR, les accords et la ponctuation, rétablis scrupuleusement les majuscules (débuts de phrase, après un point, noms propres, titres d’œuvres/théorèmes) et supprime les majuscules parasites en milieu de phrase, sans inventer de notions absentes du cours.',
    '2. CORRECTION DES [illisible] : remplace chaque marqueur `[illisible]` ou `[lot non transcrit ...]` en t’appuyant sur les pages sources jointes (si présentes), le sens exact de la phrase, la cohérence disciplinaire et les manuels/programmes fournis. Ne laisse `[illisible]` que si un mot ou symbole isolé est absolument impossible à reconstituer avec certitude.',
    isHumanities
      ? '3. TYPOGRAPHIE & UNITÉS : ne mets JAMAIS des montants ou mots ordinaires (`4000 €`, dates, pourcentages) entre délimiteurs LaTeX `$...$` ; réserve `$...$` uniquement à d’éventuelles notations formelles et supprime tout `\\text{...}` hors maths.'
      : '3. FORMULES & LATEX : corrige toutes les erreurs de syntaxe LaTeX / KaTeX (délimiteurs $...$ / $$...$$, accolades manquantes, commandes inconnues ; supprime les `\\text{...}` hors des `$`, sans entourer des mots ou prix courants comme `€` dans `$...$`) sans modifier le sens des équations.',
    '4. STRUCTURE, DOUBLONS & PLAN STRICT : supprime les lignes parasites du type `de 15 à 15`, assure la hiérarchie exacte `# Chapitre`, `## I. Grande partie`, `### A. Sous-partie`, `#### 1. Sous-section` sans déplacer les parties uniques, préserve la numérotation des définitions/théorèmes et conserve les repères `<!-- page N -->` non vides (supprime les repères vides consécutifs). NE COMPLÈTE PAS et NE RÉÉCRIS PAS en double une notion, un théorème, une démonstration ou une section déjà présente ; si un passage ou une section est dupliqué, conserve une seule version (la plus complète) et supprime le doublon.',
    '5. SCHÉMAS & NOTES : préserve intacts tous les blocs `:::figure ... :::` (choix schéma original / généré) ; pour tout schéma dessiné (même s’il est resté en `[Figure : ...]`), reconstruis le concept proprement en ```circuit { ... }```, ```graphe { ... }```, ```chimie```, ```chrono``` ou en un bloc ```svg vectoriel épuré (`viewBox="0 0 680 H"`, géométrie droite/symétrique, sans script ni style) au lieu de laisser un placeholder vide (réserve `[Figure : ...]` aux vraies photos/cartes/anatomies) ; préserve `[Note en marge : ...]`.',
  ];

  if (o.hasRenderedImages) {
    targets.push(
      '6. COPIE DU RENDU FINAL JOINTE : inspecte attentivement les captures PNG du rendu final (formules KaTeX, phrases cassées, majuscules, badges [illisible], schémas SVG) et corrige tout défaut visible avant que l’étudiant ne consulte le cours.',
    );
  }

  if (o.compareMode || o.programme?.trim() || o.referenceLabels?.length) {
    targets.push(
      `${o.hasRenderedImages ? '7' : '6'}. Mode comparaison critique : vérifie la conformité avec le programme officiel${boLabel ? ` ${boLabel}` : ''} et les manuels joints (hypothèses/notions exactes, cas limites, et signale brièvement en \`> **Remarque (BO).**\` si un point dépasse le programme).`,
    );
  }

  parts.push(targets.join('\n'));
  parts.push(INLINE_AI_DIRECTIVE_RULE);

  const inlineDirs = detectInlineAiDirectives(o.md);
  if (inlineDirs.length) {
    parts.push(
      `=== CONSIGNES IA TROUVÉES DANS LE TEXTE À EXÉCUTER PUIS SUPPRIMER ===\n${inlineDirs.map((d) => `- Ligne ${d.line} : « ${d.snippet} »`).join('\n')}`,
    );
  }

  const glossaryBlock = formatGlossaryForPrompt(loadGlossary());
  if (glossaryBlock) parts.push(glossaryBlock);

  if (o.problems?.length) {
    parts.push(`=== PROBLÈMES DÉTECTÉS AUTOMATIQUEMENT SUR LE RENDU FINAL ===\n${o.problems.map((p) => `- [${p.code}] ${p.message}`).join('\n')}`);
  }
  if (o.userInstruction?.trim()) {
    parts.push(`=== CONSIGNE PRIORITAIRE DE L'ÉTUDIANT ===\n${o.userInstruction.trim()}`);
  }
  if (o.programme?.trim()) {
    parts.push(`=== PROGRAMME OFFICIEL${boLabel ? ` ${boLabel} (BO CPGE)` : ''} ===\n${o.programme.trim()}`);
  }
  if (o.referenceLabels?.length) {
    parts.push(`=== MANUELS & DOCUMENTS DE RÉFÉRENCE JOINTS ===\n${o.referenceLabels.map((l) => `- ${l}`).join('\n')}`);
  }
  if (o.referenceSnippets?.length) {
    parts.push(`=== EXTRAITS DES MANUELS DE RÉFÉRENCE ===\n${o.referenceSnippets.join('\n\n')}`);
  }

  parts.push(`=== COURS À RÉPARER ===\n${o.md}`);
  parts.push(`Réponds uniquement par le Markdown complet corrigé. ${MARKDOWN_FORMAT_RULE}`);
  return parts.join('\n\n');
}

async function runSingleRepairCall(
  o: CoursRepairOptions & {
    cfg: RobustCfg;
    sourceLots?: Lot[];
    referenceFiles?: { mime: string; data: Uint8Array }[];
    renderedImages?: { mime: string; data: Uint8Array; page?: number }[];
  },
): Promise<string> {
  const parts: unknown[] = [];
  let totalBytes = 0;

  for (const img of o.renderedImages ?? []) {
    if (totalBytes + img.data.byteLength > MAX_INLINE_BYTES) break;
    totalBytes += img.data.byteLength;
    parts.push({ inlineData: { mimeType: img.mime, data: toBase64(img.data) } });
  }
  for (const lot of o.sourceLots ?? []) {
    const part = await toGeminiPart({
      key: o.cfg.key,
      mime: lot.mime ?? 'application/pdf',
      data: lot.data,
      displayName: `repair-lot-${lot.fromPage}-${lot.toPage}`,
      fetchImpl: o.cfg.fetchImpl,
      signal: o.cfg.signal,
    });
    const isFileUri = 'fileData' in part;
    if (!isFileUri && totalBytes + lot.data.byteLength > MAX_INLINE_BYTES) break;
    if (!isFileUri) totalBytes += lot.data.byteLength;
    parts.push(part);
  }
  for (const [i, ref] of (o.referenceFiles ?? []).entries()) {
    const part = await toGeminiPart({
      key: o.cfg.key,
      mime: ref.mime,
      data: ref.data,
      displayName: `repair-ref-${i + 1}`,
      fetchImpl: o.cfg.fetchImpl,
      signal: o.cfg.signal,
    });
    const isFileUri = 'fileData' in part;
    if (!isFileUri && totalBytes + ref.data.byteLength > MAX_INLINE_BYTES) break;
    if (!isFileUri) totalBytes += ref.data.byteLength;
    parts.push(part);
  }

  parts.push({
    text: buildRepairPrompt({
      ...o,
      hasRenderedImages: (o.renderedImages?.length ?? 0) > 0,
    }),
  });

  const r = await robustPost(o.cfg, {
    contents: [{ role: 'user', parts }],
    generationConfig: { temperature: 0.15, responseMimeType: 'text/plain' },
  });

  if (r.finishReason === 'MAX_TOKENS') {
    throw new TruncatedError('Réponse tronquée par Gemini lors de la réparation du cours.');
  }

  return cleanGeminiMarkdownResponse(r.text);
}

const CHUNK_REPAIR_THRESHOLD = 9500;

/** Répare et enrichit un cours via Gemini en joignant les lots sources, la copie PNG du rendu final et les manuels de référence. */
export async function repairCoursWithGemini(
  o: CoursRepairOptions & {
    cfg: RobustCfg;
    sourceLots?: Lot[];
    referenceFiles?: { mime: string; data: Uint8Array }[];
    renderedImages?: { mime: string; data: Uint8Array; page?: number }[];
  },
): Promise<string> {
  // Déduplique de façon déterministe avant découpage afin que Gemini ne voie jamais une même section dans deux tronçons.
  const deduped = deduplicateCoursMarkdown(o.md);
  const workingMd = deduped.changed ? deduped.md : o.md;
  const chunks = workingMd.length > CHUNK_REPAIR_THRESHOLD ? splitCoursIntoChunks(workingMd, 9000) : [workingMd];
  if (chunks.length <= 1) {
    return runSingleRepairCall({ ...o, md: workingMd });
  }

  const outChunks: string[] = [];
  let truncatedCount = 0;

  for (let idx = 0; idx < chunks.length; idx++) {
    const chunk = chunks[idx];
    const chunkPages = new Set(pageMarkers(chunk));
    const chunkLots = chunkPages.size
      ? (o.sourceLots ?? []).filter((l) => {
          for (let p = l.fromPage; p <= l.toPage; p++) {
            if (chunkPages.has(p)) return true;
          }
          return false;
        })
      : idx === 0
        ? o.sourceLots
        : undefined;

    try {
      const candidate = await runSingleRepairCall({
        ...o,
        md: chunk,
        sourceLots: chunkLots,
        renderedImages: idx === 0 ? o.renderedImages : undefined,
        referenceFiles: idx === 0 ? o.referenceFiles : undefined,
        userInstruction: [
          `Partie ${idx + 1}/${chunks.length} d'un long cours : ne réécris que ce tronçon sans ajouter de titre # si absent.`,
          o.userInstruction?.trim(),
        ]
          .filter(Boolean)
          .join('\n'),
      });
      outChunks.push(shouldAcceptRepairedMarkdown(chunk, candidate) ? candidate : chunk);
    } catch (e) {
      if (e instanceof TruncatedError) {
        truncatedCount++;
        outChunks.push(chunk);
      } else {
        throw e;
      }
    }
  }

  if (truncatedCount === chunks.length) {
    throw new TruncatedError('Réponse tronquée par Gemini sur tous les tronçons du cours.');
  }

  const merged = outChunks.join('\n\n').trim();
  // Passe finale de sécurité contre toute répétition réintroduite à la jonction des tronçons.
  return deduplicateCoursMarkdown(merged).md.trim();
}

export type PostScanAuditResult = {
  md: string;
  changed: boolean;
  aiCorrected: boolean;
  problemsBefore: Problem[];
  problemsAfter: Problem[];
  snapshotCount: number;
  pageCount: number;
};

/**
 * Contrôle et corrige automatiquement le cours complet juste après la transcription d'un scan :
 * génère une copie visuelle + DOM du rendu final, la fournit à Gemini avec les pages source et le programme,
 * et applique la version corrigée avant que l'étudiant ne l'ouvre.
 */
export async function auditAndRepairFinalCours(o: {
  cfg: RobustCfg;
  md: string;
  title?: string;
  matiere?: string;
  niveau?: string;
  lots?: Lot[];
  programme?: string;
  referenceLabels?: string[];
  referenceSnippets?: string[];
  referenceFiles?: { mime: string; data: Uint8Array }[];
  compareMode?: boolean;
  captureSnapshot?: (md: string) => Promise<{
    problems: Problem[];
    pageCount: number;
    renderedImages: RenderedPageImage[];
  }>;
}): Promise<PostScanAuditResult> {
  const cleanedMd = quickCleanCoursMarkdown(o.md, o.title);
  const snapshot = o.captureSnapshot
    ? await o.captureSnapshot(cleanedMd)
    : await captureCoursRenderSnapshot(cleanedMd, {
        title: o.title,
        matiere: o.matiere,
        maxPages: 5,
      });

  let sourceLots = pickIllisibleLots(cleanedMd, o.lots ?? [], 2);
  if (!sourceLots.length && snapshot.problems.length > 0 && o.lots?.length) {
    sourceLots = o.lots.slice(0, 1);
  }

  const repaired = await repairCoursWithGemini({
    cfg: o.cfg,
    md: cleanedMd,
    matiere: o.matiere,
    niveau: o.niveau,
    problems: snapshot.problems,
    programme: o.programme,
    referenceLabels: o.referenceLabels,
    referenceSnippets: o.referenceSnippets,
    compareMode: o.compareMode,
    sourceLots,
    referenceFiles: o.referenceFiles,
    renderedImages: snapshot.renderedImages,
    isAutoAudit: true,
  });

  const accepted = shouldAcceptRepairedMarkdown(cleanedMd, repaired);
  const finalMd = accepted ? repaired : cleanedMd;
  const problemsAfter = checkMarkdown(finalMd);

  return {
    md: finalMd,
    changed: finalMd !== o.md,
    aiCorrected: accepted && repaired !== cleanedMd,
    problemsBefore: snapshot.problems,
    problemsAfter,
    snapshotCount: snapshot.renderedImages.length,
    pageCount: snapshot.pageCount,
  };
}

/**
 * Relecture & correction à la demande d'un cours scanné (depuis Bibliothèque ou Cours) :
 * corrige chaque phrase, les majuscules, la ponctuation, les formules KaTeX et les [illisible].
 */
export async function proofreadScannedCoursWithGemini(o: {
  cfg: RobustCfg;
  md: string;
  title?: string;
  matiere?: string;
  niveau?: string;
  userInstruction?: string;
  captureSnapshot?: (md: string) => Promise<{
    problems: Problem[];
    pageCount: number;
    renderedImages: RenderedPageImage[];
  }>;
}): Promise<{ md: string; changed: boolean; remainingIllisibles: number }> {
  const cleanedMd = quickCleanCoursMarkdown(o.md, o.title);
  const snapshot = o.captureSnapshot
    ? await o.captureSnapshot(cleanedMd)
    : await captureCoursRenderSnapshot(cleanedMd, {
        title: o.title,
        matiere: o.matiere,
        maxPages: 4,
      });

  const extraInstruction = [
    'Relis attentivement chaque phrase comme un relecteur humain : rétablis toutes les majuscules manquantes, corrige les majuscules fautives, répare la ponctuation et les coupures de scan, rends chaque phrase fluide et claire, et corrige les [illisible] grâce au contexte.',
    o.userInstruction?.trim(),
  ]
    .filter(Boolean)
    .join('\n');

  const repaired = await repairCoursWithGemini({
    cfg: o.cfg,
    md: cleanedMd,
    matiere: o.matiere,
    niveau: o.niveau,
    problems: snapshot.problems,
    renderedImages: snapshot.renderedImages,
    userInstruction: extraInstruction,
  });

  const accepted = shouldAcceptRepairedMarkdown(cleanedMd, repaired);
  const finalMd = accepted ? repaired : cleanedMd;

  return {
    md: finalMd,
    changed: finalMd !== o.md,
    remainingIllisibles: findIllisibleOffsets(finalMd).length,
  };
}

export type PdfLayoutOptions = {
  md: string;
  title?: string;
  matiere?: string;
  niveau?: string;
  pageCount?: number;
  problems?: Problem[];
  userInstruction?: string;
  hasRenderedImages?: boolean;
};

export function buildPdfLayoutPrompt(o: PdfLayoutOptions): string {
  const metaLine = [o.matiere?.toUpperCase(), o.title].filter(Boolean).join(' · ');
  const isHumanities = isHumanitiesSubject(o.matiere);
  const roleLine = isHumanities
    ? `Tu es maquettiste éditorial universitaire (lettres & sciences humaines). Optimise uniquement la MISE EN PAGE Markdown de ce cours${metaLine ? ` (${metaLine})` : ''} pour produire un polycopié PDF A4 d'allure livresque, fluide et agréable à lire.`
    : `Tu es maquettiste typographe spécialisé en polycopiés scientifiques A4. Optimise uniquement la MISE EN PAGE Markdown/LaTeX de ce cours${metaLine ? ` (${metaLine})` : ''} pour produire un PDF A4 imprimable, aéré et parfaitement lisible.`;

  const rules = isHumanities
    ? [
        'RÈGLES STRICTES DE MISE EN PAGE ÉDITORIALE (PDF A4) :',
        '1. INTÉGRITÉ PÉDAGOGIQUE ABSOLUE : ne supprime aucune notion, citation, analyse ou exemple. Conserve les repères `<!-- page N -->` au début du paragraphe ou de la section correspondante sans jamais couper une phrase en deux.',
        '2. HIÉRARCHIE DE LIVRE UNIFIÉE : un seul titre principal `# Titre` en tête, puis des chapitres/parties uniformes `## Chapitre 1 — ...` (évite d’alterner `CHAPITRE 1`, `Chapitre II`, `1)`) et des sous-sections `### ...`.',
        '3. PARAGRAPHES RESPIRANTS & LISTES PROPRES : découpe les murs de texte de plus de 6–7 lignes en paragraphes équilibrés ; transforme les énumérations brutes (`1) ... 2) ...`) ou notes de prise de notes en listes structurées ou sous-sections propres.',
        '4. CITATIONS & NOTES ÉDITORIALES : mets les citations d’œuvres ou idées majeures en `> ...` ou `> **Remarque.**`, et conserve les remarques marginales sous la forme propre `[Note en marge : ...]`.',
        '5. ZÉRO CODE TECHNIQUE OU FAUX LATEX : retire toute syntaxe LaTeX erronée sur des nombres courants (écris `4 000 €` en texte normal, jamais `$4000\\text{€}$`), et veille à ce que les mentions de schémas suivent `[Schéma : description précise]`.',
      ]
    : [
        'RÈGLES STRICTES DE MISE EN PAGE PDF :',
        '1. INTÉGRITÉ PÉDAGOGIQUE & ZÉRO DOUBLON : ne supprime aucune notion, hypothèse, démonstration, exemple ou formule unique, et conserve les repères `<!-- page N -->` non vides sans couper une phrase. En revanche, supprime toute section ou encadré strictement dupliqué (en gardant la version la plus complète) et ne complète JAMAIS un passage déjà présent.',
        '2. HIÉRARCHIE A4 CLAIRE : un seul titre `# Chapitre` en tête, puis des sections numérotées `## 1. ...` et sous-sections `### ...` bien espacées par des lignes vides (évite les titres isolés sans contenu dessous).',
        '3. ZÉRO PAVÉ INDIGESTE : découpe tout paragraphe dense (> 5 lignes) en paragraphes courts, listes à puces/numérotées (`-` ou `1.`) ou tableaux Markdown compacts (`| ... |`) qui tiennent dans la largeur A4.',
        '4. ENCADRÉS PÉDAGOGIQUES STANDARDISÉS : mets en valeur les énoncés clés avec les préfixes exacts `> **Définition.**`, `> **Théorème.**`, `> **Propriété.**`, `> **Méthode.**`, `> **Piège.**`, `> **Exemple.**`, `> **Remarque.**` (un bloc par idée pour ne pas dépasser une page A4).',
        '5. ÉQUATIONS & SCHÉMAS A4 : passe les formules longues ou multi-lignes en blocs `$$ ... $$` (ou `\\begin{aligned} ... \\end{aligned}`) pour éviter tout débordement horizontal ; préserve intacts les blocs ```circuit```, ```graphe``` et `[Figure : ...]` ; corrige toute erreur KaTeX éventuelle.',
      ];

  rules.push(
    o.hasRenderedImages
      ? `6. INSPECTION DES CAPTURES A4 (${o.pageCount ?? '?'} pages actuelles) : regarde les PNG joints de la pagination PDF réelle pour repérer les pages trop tassées, les titres isolés, les formules qui débordent ou les listes mal coupées, et réorganise le balisage en conséquence.`
      : `6. PAGINATION ACTUELLE ESTIMÉE : ${o.pageCount ?? '?'} pages A4. Équilibre la densité des blocs pour éviter les pages quasi vides ou les murs de texte.`,
  );

  const parts: string[] = [roleLine, rules.join('\n')];
  if (!isHumanities) {
    parts.push(`=== MÉTHODE EN 4 PASSES VERROUILLÉE ===\n${FOUR_PASS_PDF_RULES}`);
  }

  if (o.problems?.length) {
    parts.push(`=== POINTS TECHNIQUES DÉTECTÉS ===\n${o.problems.map((p) => `- [${p.code}] ${p.message}`).join('\n')}`);
  }
  if (o.userInstruction?.trim()) {
    parts.push(`=== PRÉFÉRENCE DE MISE EN PAGE ===\n${o.userInstruction.trim()}`);
  }
  parts.push(`=== COURS MARKDOWN À METTRE EN PAGE ===\n${o.md}`);
  parts.push(`Réponds uniquement par le Markdown complet mis en page. ${MARKDOWN_FORMAT_RULE}`);
  return parts.join('\n\n');
}

export type PdfLayoutOptimizationResult = {
  md: string;
  changed: boolean;
  aiOptimized: boolean;
  pagesBefore: number;
  pagesAfter: number;
  problemsBefore: Problem[];
  problemsAfter: Problem[];
  snapshotCount: number;
};

async function runSingleLayoutCall(o: {
  cfg: RobustCfg;
  md: string;
  title?: string;
  matiere?: string;
  niveau?: string;
  pageCount: number;
  problems: Problem[];
  userInstruction?: string;
  renderedImages: RenderedPageImage[];
}): Promise<string> {
  const parts: unknown[] = [];
  let totalBytes = 0;

  for (const img of o.renderedImages) {
    if (totalBytes + img.data.byteLength > MAX_INLINE_BYTES) break;
    totalBytes += img.data.byteLength;
    parts.push({ inlineData: { mimeType: img.mime, data: toBase64(img.data) } });
  }

  parts.push({
    text: buildPdfLayoutPrompt({
      md: o.md,
      title: o.title,
      matiere: o.matiere,
      niveau: o.niveau,
      pageCount: o.pageCount,
      problems: o.problems,
      userInstruction: o.userInstruction,
      hasRenderedImages: o.renderedImages.length > 0,
    }),
  });

  const res = await robustPost(o.cfg, {
    contents: [{ role: 'user', parts }],
    generationConfig: { temperature: 0.15, responseMimeType: 'text/plain' },
  });

  if (res.finishReason === 'MAX_TOKENS') {
    throw new TruncatedError('Réponse tronquée par Gemini lors de la mise en page PDF.');
  }

  return cleanGeminiMarkdownResponse(res.text);
}

/**
 * Appel IA dédié à la mise en page PDF A4 d'un cours :
 * capture la pagination A4 actuelle (PNG + métriques DOM), demande à Gemini de rééquilibrer
 * titres, encadrés, tableaux et formules `$$` sans perdre le contenu, puis contrôle le nouveau rendu.
 */
export async function optimizeCoursLayoutForPdf(o: {
  cfg: RobustCfg;
  md: string;
  title?: string;
  matiere?: string;
  niveau?: string;
  userInstruction?: string;
  captureSnapshot?: (md: string) => Promise<{
    problems: Problem[];
    pageCount: number;
    renderedImages: RenderedPageImage[];
  }>;
}): Promise<PdfLayoutOptimizationResult> {
  const cleanedMd = deduplicateCoursMarkdown(quickCleanCoursMarkdown(o.md, o.title)).md;
  const capture =
    o.captureSnapshot ??
    ((md) => captureCoursRenderSnapshot(md, { title: o.title, matiere: o.matiere, maxPages: 5 }));

  const beforeSnap = await capture(cleanedMd);
  const chunks = cleanedMd.length > CHUNK_REPAIR_THRESHOLD ? splitCoursIntoChunks(cleanedMd, 9000) : [cleanedMd];

  let optimized: string;
  if (chunks.length <= 1) {
    optimized = await runSingleLayoutCall({
      cfg: o.cfg,
      md: cleanedMd,
      title: o.title,
      matiere: o.matiere,
      niveau: o.niveau,
      pageCount: beforeSnap.pageCount,
      problems: beforeSnap.problems,
      userInstruction: o.userInstruction,
      renderedImages: beforeSnap.renderedImages,
    });
  } else {
    const outChunks: string[] = [];
    let truncatedCount = 0;
    for (let idx = 0; idx < chunks.length; idx++) {
      const chunk = chunks[idx];
      try {
        const candidate = await runSingleLayoutCall({
          cfg: o.cfg,
          md: chunk,
          title: o.title,
          matiere: o.matiere,
          niveau: o.niveau,
          pageCount: beforeSnap.pageCount,
          problems: idx === 0 ? beforeSnap.problems : [],
          userInstruction: [
            `Partie ${idx + 1}/${chunks.length} : conserve exactement les limites de ce tronçon sans supprimer de notions.`,
            o.userInstruction?.trim(),
          ]
            .filter(Boolean)
            .join('\n'),
          renderedImages: idx === 0 ? beforeSnap.renderedImages : [],
        });
        outChunks.push(shouldAcceptRepairedMarkdown(chunk, candidate) ? candidate : chunk);
      } catch (e) {
        if (e instanceof TruncatedError) {
          truncatedCount++;
          outChunks.push(chunk);
        } else {
          throw e;
        }
      }
    }
    if (truncatedCount === chunks.length) {
      throw new TruncatedError('Réponse tronquée par Gemini sur tous les tronçons de mise en page.');
    }
    optimized = outChunks.join('\n\n').trim();
  }

  const accepted = shouldAcceptRepairedMarkdown(cleanedMd, optimized);
  const finalMd = accepted ? optimized : cleanedMd;
  const afterSnap = accepted && optimized !== cleanedMd ? await capture(finalMd) : beforeSnap;

  return {
    md: finalMd,
    changed: finalMd !== o.md,
    aiOptimized: accepted && optimized !== cleanedMd,
    pagesBefore: beforeSnap.pageCount,
    pagesAfter: afterSnap.pageCount,
    problemsBefore: beforeSnap.problems,
    problemsAfter: checkMarkdown(finalMd).length ? checkMarkdown(finalMd) : afterSnap.problems,
    snapshotCount: beforeSnap.renderedImages.length,
  };
}
