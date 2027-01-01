import { toBase64 } from '../bytes';
import { TruncatedError } from '../errors';
import { postGemini } from '../gemini/client';
import { toGeminiPart } from '../gemini/files';
import { robustPost, type RobustCfg } from '../gemini/robust';
import { sha256Hex } from '../hash';
import { extractAbbreviationCandidates, formatGlossaryForPrompt, loadGlossary, queuePendingCandidates } from './abbreviations';
import { INLINE_AI_DIRECTIVE_RULE } from './checks';
import { SVG_SCHEMA_PROMPT_RULE } from './figureBlocks';
import { buildSvgLibraryPromptHint } from './svgLibrary';
import type { GlossaryEntry } from '../gemini/router';
import type { Lot } from './chunk';

export type TranscriptionContext = {
  programme?: string;
  referenceLabels?: string[];
  referenceSnippets?: string[];
  referenceFiles?: { mime: string; data: Uint8Array }[];
  compareMode?: boolean;
  autoAudit?: boolean;
  /** Lexique d'abréviations (si omis, lit les réglages locaux). */
  glossary?: GlossaryEntry[];
  /** Demande à Gemini de signaler les abréviations manuscrites inconnues en fin de réponse. */
  detectAbbreviations?: boolean;
};

/** Consigne de transcription (spec §7.2), enrichie par le plan strict, le lexique d'abréviations et le BO officiel (MPSI, PCSI, MP, PSI). */
export function transcriptionPrompt(lot: Lot, ctx?: TranscriptionContext): string {
  const glossary = ctx?.glossary ?? loadGlossary();
  const glossaryBlock = formatGlossaryForPrompt(glossary);

  const pageCount = Math.max(1, lot.toPage - lot.fromPage + 1);
  const pageMappingRule =
    pageCount === 1
      ? `- Ce fichier contient UNIQUEMENT la page ${lot.fromPage} du document d'origine (c'est sa seule et unique page). Commence impérativement ta réponse par <!-- page ${lot.fromPage} --> (format <!-- page N -->) et n'ajoute AUCUN autre marqueur. N'écris JAMAIS « de N à M » dans le texte visible du cours.`
      : `- Commence chaque page par <!-- page N --> (N = numéro de la page dans le document d'origine). Ce PDF est un extrait de ${pageCount} pages, respecte exactement cette correspondance : ${Array.from({ length: pageCount }, (_, k) => `page ${k + 1} du fichier = <!-- page ${lot.fromPage + k} -->`).join(', ')}. Ne saute AUCUNE page, ne laisse AUCUN marqueur vide, ne recommence JAMAIS à <!-- page 1 --> (si ce lot ne commence pas à la page 1), et n'écris JAMAIS « de N à M » dans le texte visible du cours.`;

  const parts: string[] = [
    `Transcris fidèlement les pages de ${lot.fromPage} à ${lot.toPage} de ce cours en Markdown.

1. PAGES & FIDÉLITÉ (priorité absolue)
${pageMappingRule}
- Ne reformule JAMAIS une définition, un théorème, une propriété, un quantificateur ni une démonstration ; n’invente aucune hypothèse ni suite hors de ces pages.
- Corrige uniquement l’orthographe, la casse (majuscules de début de phrase et noms propres, sans majuscules aléatoires), la ponctuation et les coupures de fin de ligne issues du scan.
- Passages flous : exploite d’abord le sens de la phrase, le contexte scientifique et les documents d’appui pour déchiffrer ; n’écris [illisible] qu’en tout dernier recours.

2. CONSIGNES ADRESSÉES À L’IA DANS LE TEXTE
- ${INLINE_AI_DIRECTIVE_RULE}

3. STRUCTURE & LATEX
- Plan strict fidèle au document source : # (chapitre unique si présent), ## (grandes parties romaines, ex. ## I. Espaces vectoriels), ### (sous-parties lettrées, ex. ### A. Familles libres), #### (sous-sections numérotées, ex. #### 1. Caractérisation). Préserve la numérotation et les encadrés sans fusionner ni déplacer de sections.
- Blocs pédagogiques en citation : > **Définition N.** / > **Théorème N (nom).** / > **Proposition N.** / > **Corollaire N.** / > **Démonstration.** / > **Exemple.** / > **Remarque.** / > **Piège.** / > **Méthode.**
- Formules en LaTeX entre $…$ (ou $$…$$), avec les macros \\R, \\dd, \\e, \\i, \\abs{}, \\inte{a}{b}, \\card, \\j, \\jj, \\Arg, \\Arctan (n’utilise jamais \\text{...} hors des délimiteurs $…$).

4. SCHÉMAS & JSON STRICT
- Tableaux en Markdown pur (\`| Col 1 | Col 2 |\`), jamais en HTML \`<table><tr><td>\`.
- ${SVG_SCHEMA_PROMPT_RULE}`,
  ];

  const svgLibraryHint = buildSvgLibraryPromptHint({
    discipline: ctx?.programme,
    maxApproved: 1,
    maxRejected: 4,
  });
  if (svgLibraryHint) {
    parts.push(svgLibraryHint);
  }
  if (glossaryBlock) {
    parts.push(glossaryBlock);
  }
  if (ctx?.detectAbbreviations !== false) {
    parts.push(
      `=== DÉTECTION D’ABRÉVIATIONS MANUSCRITES ===\nSi tu rencontres une abréviation manuscrite ou personnelle absente du lexique et potentiellement ambiguë (ex. « cqfd », « evn », « f° », « th. », « prop. », « p.p. », etc.), ajoute TOUT À LA FIN de ta réponse une unique ligne invisible au format :\n<!-- abbrev_candidates: [{"abbr":"...","guess":"développement proposé","context":"court extrait"}] -->\nN’ajoute cette ligne que s’il existe vraiment de nouvelles abréviations incertaines.`,
    );
  }
  if (ctx?.programme?.trim()) {
    parts.push(
      `=== PROGRAMME OFFICIEL & BORNES HORS-PROGRAMME ===\n${ctx.programme.trim()}\nUtilise ce programme pour orthographier exactement les théorèmes, hypothèses et notations exigibles.`,
    );
  }
  if (ctx?.referenceLabels?.length) {
    parts.push(
      `=== MANUELS & DOCUMENTS DE RÉFÉRENCE JOINTS ===\n${ctx.referenceLabels.map((l) => `- ${l}`).join('\n')}`,
    );
  }
  if (ctx?.referenceSnippets?.length) {
    parts.push(`=== EXTRAITS TEXTE DES RÉFÉRENCES ===\n${ctx.referenceSnippets.join('\n\n')}`);
  }
  if (ctx?.compareMode) {
    parts.push(
      `MODE COMPARAISON CRITIQUE ACTIF : compare le cours avec le programme officiel et les références fournies pour résoudre les notations ambiguës, éviter les faux [illisible] et ajouter si pertinent une courte remarque (> **Remarque (BO).** ...) sur une hypothèse oubliée ou une borne hors-programme.`,
    );
  }

  parts.push('Réponds uniquement par le Markdown (suivi éventuellement de la ligne invisible abbrev_candidates).');
  return parts.join('\n\n');
}

/** Force un unique repère `<!-- page N -->` fiable lorsqu'un lot ne contient qu'une seule page. */
export function normalizeSinglePageMarker(md: string, pageNumber: number): string {
  const withoutMarks = md.replace(/<!--\s*page\s+\d+\s*-->\s*/gi, '').trim();
  return withoutMarks ? `<!-- page ${pageNumber} -->\n${withoutMarks}` : `<!-- page ${pageNumber} -->`;
}

export async function transcribeLot(lot: Lot, deps: { llm(lot: Lot): Promise<string> }): Promise<string> {
  const t = await deps.llm(lot);
  const cleaned = t.trim().replace(/^```(?:markdown|md)?\s*\n?/i, '').replace(/\n?```\s*$/, '').trim();
  const { cleanMd, candidates } = extractAbbreviationCandidates(cleaned);
  if (candidates.length) queuePendingCandidates(candidates);
  return lot.fromPage === lot.toPage && cleanMd ? normalizeSinglePageMarker(cleanMd, lot.fromPage) : cleanMd;
}

function buildTranscriptionParts(lot: Lot, ctx?: TranscriptionContext): unknown[] {
  const parts: unknown[] = [
    { inlineData: { mimeType: lot.mime ?? 'application/pdf', data: toBase64(lot.data) } },
  ];
  let totalBytes = lot.data.byteLength;
  for (const ref of ctx?.referenceFiles ?? []) {
    if (totalBytes + ref.data.byteLength > MAX_INLINE_BYTES) break;
    totalBytes += ref.data.byteLength;
    parts.push({ inlineData: { mimeType: ref.mime, data: toBase64(ref.data) } });
  }
  parts.push({ text: transcriptionPrompt(lot, ctx) });
  return parts;
}

async function buildTranscriptionPartsAsync(
  lot: Lot,
  ctx: TranscriptionContext | undefined,
  opts: { key?: string; fetchImpl?: typeof fetch; signal?: AbortSignal },
): Promise<unknown[]> {
  const parts: unknown[] = [
    await toGeminiPart({
      key: opts.key,
      mime: lot.mime ?? 'application/pdf',
      data: lot.data,
      displayName: `lot-${lot.fromPage}-${lot.toPage}`,
      fetchImpl: opts.fetchImpl,
      signal: opts.signal,
    }),
  ];
  let totalBytes = lot.data.byteLength;
  for (const [i, ref] of (ctx?.referenceFiles ?? []).entries()) {
    const part = await toGeminiPart({
      key: opts.key,
      mime: ref.mime,
      data: ref.data,
      displayName: `ref-${i + 1}`,
      fetchImpl: opts.fetchImpl,
      signal: opts.signal,
    });
    const isFileUri = 'fileData' in part;
    if (!isFileUri && totalBytes + ref.data.byteLength > MAX_INLINE_BYTES) break;
    if (!isFileUri) totalBytes += ref.data.byteLength;
    parts.push(part);
  }
  parts.push({ text: transcriptionPrompt(lot, ctx) });
  return parts;
}

/** Empreinte stable du contexte de transcription pour invalider le cache local si le lexique, les consignes ou les références changent. */
export async function transcriptionContextSignature(ctx?: TranscriptionContext): Promise<string> {
  const base = { v: 2, aiDir: 1 };
  if (!ctx) return JSON.stringify(base);
  const refHashes = await Promise.all((ctx.referenceFiles ?? []).map((f) => sha256Hex(f.data)));
  const glossary = ctx.glossary ?? loadGlossary();
  return JSON.stringify({
    ...base,
    p: ctx.programme?.trim() ?? '',
    l: ctx.referenceLabels ?? [],
    s: ctx.referenceSnippets ?? [],
    r: refHashes,
    c: Boolean(ctx.compareMode),
    d: ctx.detectAbbreviations !== false,
    g: glossary.map((e) => `${e.abbr}=${e.expansion}`),
  });
}

export function transcribeWithGemini(o: {
  key: string;
  model: string;
  lot: Lot;
  context?: TranscriptionContext;
  fetchImpl?: typeof fetch;
}): Promise<string> {
  return postGemini({
    key: o.key,
    model: o.model,
    fetchImpl: o.fetchImpl,
    body: {
      contents: [{ role: 'user', parts: buildTranscriptionParts(o.lot, o.context) }],
      generationConfig: { temperature: 0.1, responseMimeType: 'text/plain' },
    },
  });
}

/** Taille maximale approximative d'un envoi en ligne (à confirmer dans la documentation Gemini). */
export const MAX_INLINE_BYTES = 18 * 1024 * 1024;

/** Transcription avec reprises, cache Files API pour les gros PDF, modèle de secours et refus d'une réponse coupée (finishReason MAX_TOKENS). */
export async function transcribeRobust(o: { cfg: RobustCfg; lot: Lot; context?: TranscriptionContext }): Promise<string> {
  if (o.lot.data.byteLength > MAX_INLINE_BYTES) throw new TruncatedError(`Lot trop lourd (${Math.round(o.lot.data.byteLength / 1048576)} Mo)`);
  const parts = await buildTranscriptionPartsAsync(o.lot, o.context, {
    key: o.cfg.key,
    fetchImpl: o.cfg.fetchImpl,
    signal: o.cfg.signal,
  });
  const r = await robustPost(o.cfg, {
    contents: [{ role: 'user', parts }],
    generationConfig: { temperature: 0.1, responseMimeType: 'text/plain' },
  });
  if (r.finishReason === 'MAX_TOKENS') throw new TruncatedError();
  return r.text;
}
