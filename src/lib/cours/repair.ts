import { toBase64 } from '../bytes';
import { robustPost, type RobustCfg } from '../gemini/robust';
import type { Problem } from '../types';
import { checkMarkdown } from './checks';
import type { Lot } from './chunk';
import { captureCoursRenderSnapshot, type RenderedPageImage } from './renderSnapshot';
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
  const lines = md.replace(/\r\n/g, '\n').split('\n');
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

/** Vérifie que l'auto-correction IA n'a ni tronqué le cours ni supprimé de repères `<!-- page N -->`. */
export function shouldAcceptRepairedMarkdown(beforeMd: string, afterMd: string): boolean {
  const afterTrim = afterMd.trim();
  if (!afterTrim) return false;
  const beforeLen = beforeMd.replace(/\s+/g, '').length;
  const afterLen = afterTrim.replace(/\s+/g, '').length;
  if (beforeLen > 120 && afterLen < beforeLen * 0.45) return false;

  const beforePages = [...new Set(pageMarkers(beforeMd))];
  if (beforePages.length >= 2) {
    const afterPages = new Set(pageMarkers(afterTrim));
    if (beforePages.some((p) => !afterPages.has(p))) return false;
  }
  return true;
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
  const isMpsi = (o.niveau ?? '').trim().toLowerCase() === 'mpsi';
  const isHumanities = isHumanitiesSubject(o.matiere);
  const roleLabel = isHumanities
    ? 'professeur agrégé de lettres / sciences humaines et relecteur éditorial'
    : isMpsi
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
    '4. STRUCTURE & REPÈRES : supprime les lignes parasites du type `de 15 à 15`, assure la présence d’un titre principal `# Chapitre`, harmonise les transitions entre lots et conserve tous les repères `<!-- page N -->` existants sans couper les phrases.',
    '5. SCHÉMAS & NOTES : préserve et améliore au besoin les schémas sous forme de blocs ```circuit { ... }```, ```graphe { ... }```, `[Figure : description précise]` ou `[Note en marge : ...]`.',
  ];

  if (o.hasRenderedImages) {
    targets.push(
      '6. COPIE DU RENDU FINAL JOINTE : inspecte attentivement les captures PNG du rendu final (formules KaTeX, phrases cassées, majuscules, badges [illisible], schémas SVG) et corrige tout défaut visible avant que l’étudiant ne consulte le cours.',
    );
  }

  if (o.compareMode || o.programme?.trim() || o.referenceLabels?.length) {
    targets.push(
      `${o.hasRenderedImages ? '7' : '6'}. Mode comparaison critique : vérifie la conformité avec le programme officiel${isMpsi ? ' MPSI' : ''} et les manuels joints (hypothèses/notions exactes, cas limites, et signale brièvement en \`> **Remarque (BO).**\` si un point dépasse le programme).`,
    );
  }

  parts.push(targets.join('\n'));

  if (o.problems?.length) {
    parts.push(`=== PROBLÈMES DÉTECTÉS AUTOMATIQUEMENT SUR LE RENDU FINAL ===\n${o.problems.map((p) => `- [${p.code}] ${p.message}`).join('\n')}`);
  }
  if (o.userInstruction?.trim()) {
    parts.push(`=== CONSIGNE PRIORITAIRE DE L'ÉTUDIANT ===\n${o.userInstruction.trim()}`);
  }
  if (o.programme?.trim()) {
    parts.push(`=== PROGRAMME OFFICIEL${isMpsi ? ' MPSI (BO CPGE)' : ''} ===\n${o.programme.trim()}`);
  }
  if (o.referenceLabels?.length) {
    parts.push(`=== MANUELS & DOCUMENTS DE RÉFÉRENCE JOINTS ===\n${o.referenceLabels.map((l) => `- ${l}`).join('\n')}`);
  }
  if (o.referenceSnippets?.length) {
    parts.push(`=== EXTRAITS DES MANUELS DE RÉFÉRENCE ===\n${o.referenceSnippets.join('\n\n')}`);
  }

  parts.push(`=== COURS À RÉPARER ===\n${o.md}`);
  parts.push('Réponds uniquement par le Markdown complet corrigé (sans balise ```markdown englobante ni commentaire extérieur).');
  return parts.join('\n\n');
}

/** Répare et enrichit un cours via Gemini en joignant les lots sources, la copie PNG du rendu final et les manuels de référence. */
export async function repairCoursWithGemini(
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
    if (totalBytes + lot.data.byteLength > MAX_INLINE_BYTES) break;
    totalBytes += lot.data.byteLength;
    parts.push({ inlineData: { mimeType: lot.mime ?? 'application/pdf', data: toBase64(lot.data) } });
  }
  for (const ref of o.referenceFiles ?? []) {
    if (totalBytes + ref.data.byteLength > MAX_INLINE_BYTES) break;
    totalBytes += ref.data.byteLength;
    parts.push({ inlineData: { mimeType: ref.mime, data: toBase64(ref.data) } });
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

  return r.text
    .trim()
    .replace(/^```(?:markdown|md)?\s*\n?/i, '')
    .replace(/\n?```\s*$/, '')
    .trim();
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
        '1. INTÉGRITÉ PÉDAGOGIQUE ABSOLUE : ne supprime aucune notion, hypothèse, démonstration, exemple ou formule, et conserve tous les repères `<!-- page N -->` existants sans couper une phrase en deux.',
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

  if (o.problems?.length) {
    parts.push(`=== POINTS TECHNIQUES DÉTECTÉS ===\n${o.problems.map((p) => `- [${p.code}] ${p.message}`).join('\n')}`);
  }
  if (o.userInstruction?.trim()) {
    parts.push(`=== PRÉFÉRENCE DE MISE EN PAGE ===\n${o.userInstruction.trim()}`);
  }
  parts.push(`=== COURS MARKDOWN À METTRE EN PAGE ===\n${o.md}`);
  parts.push('Réponds uniquement par le Markdown complet mis en page (sans balise ```markdown englobante ni commentaire extérieur).');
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
  const cleanedMd = quickCleanCoursMarkdown(o.md, o.title);
  const capture =
    o.captureSnapshot ??
    ((md) => captureCoursRenderSnapshot(md, { title: o.title, matiere: o.matiere, maxPages: 5 }));

  const beforeSnap = await capture(cleanedMd);
  const parts: unknown[] = [];
  let totalBytes = 0;

  for (const img of beforeSnap.renderedImages) {
    if (totalBytes + img.data.byteLength > MAX_INLINE_BYTES) break;
    totalBytes += img.data.byteLength;
    parts.push({ inlineData: { mimeType: img.mime, data: toBase64(img.data) } });
  }

  parts.push({
    text: buildPdfLayoutPrompt({
      md: cleanedMd,
      title: o.title,
      matiere: o.matiere,
      niveau: o.niveau,
      pageCount: beforeSnap.pageCount,
      problems: beforeSnap.problems,
      userInstruction: o.userInstruction,
      hasRenderedImages: beforeSnap.renderedImages.length > 0,
    }),
  });

  const res = await robustPost(o.cfg, {
    contents: [{ role: 'user', parts }],
    generationConfig: { temperature: 0.15, responseMimeType: 'text/plain' },
  });

  const optimized = res.text
    .trim()
    .replace(/^```(?:markdown|md)?\s*\n?/i, '')
    .replace(/\n?```\s*$/, '')
    .trim();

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
