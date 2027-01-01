import type { Problem } from '../types';

/**
 * Cadre typographique verrouillé pour les polycopiés de maths CPGE dans Séquentia.
 * Source unique partagée par l'import, la normalisation, les schémas SVG et la recette PDF A4.
 */

export const SVG_XML_SAFETY_RULES =
  'Sécurité & XML strict : interdit `<script>`, `<style>`, `<foreignObject>`, attributs `on*`, `url(...)` externes, entités HTML non-XML (comme `&nbsp;` : utilise de vraies espaces UTF-8), `font-size < 11`, et `marker-end`/`fill`/`stroke` pointant vers un `id` non déclaré dans `<defs>`.';

export const MATH_SVG_STYLE_RULES =
  `LANGUE FRANÇAISE OBLIGATOIRE : tous les textes visibles (\`<text>\`, \`<tspan>\`, \`aria-label\`, \`<title>\`) doivent être rédigés STRICTEMENT en français (ex. « Extrémité 5' », « Liaison hydrogène », « Structure de l’ADN » — JAMAIS d’anglais, même si un manuel ou modèle de référence est anglophone). Palette par défaut (maths et schémas sobres) : fond transparent (aucun \`<rect>\` de fond ni cadre externe arrondi — géré automatiquement par Séquentia en mode clair, sombre et PDF), texte \`#0F172A\`, axes/traits \`#1E293B\`, accent principal \`#DD0033\`, accent secondaire \`#0A66C2\`. Palette fonctionnelle étendue autorisée (teintes sobres et contrastées) dès que l’original code plusieurs entités distinctes (solides en SI, atomes en cristallographie, rayons optiques, forces). Police obligatoire \`"IBM Plex Sans", Inter, system-ui, sans-serif\` (JAMAIS de police fantaisie ou de titrage large). \`viewBox\` AJUSTÉ au plus près du schéma réel (sans grand vide inutile : largeur \`360\` à \`680\`, hauteur \`200\` à \`520\`, marges équilibrées de \`20–28px\`). ${SVG_XML_SAFETY_RULES}`;

export const FOUR_PASS_PDF_RULES = [
  'PASSE 1 — FIDÉLITÉ MATHÉMATIQUE : n’invente aucune hypothèse ni démonstration ; conserve les repères `<!-- page N -->` sans couper une phrase ; signale les passages vraiment flous par `[illisible]` ou en `> **Remarque.**`.',
  'PASSE 2 — NORMALISATION & DOUBLONS : unifie les notations avec les macros de la charte (`\\R`, `\\N`, `\\Z`, `\\Q`, `\\C`, `\\K`, `\\dd`, `\\e`, `\\i`, `\\card`, `\\eps`, `\\inte{a}{b}`, `\\abs{}`, `\\norm{}`) ; supprime toute section strictement dupliquée issue d’un doublon de scan sans perdre d’énoncé unique ; structure les preuves multi-étapes (`1. ... 2. ... 3. ...`) en puces ou courts paragraphes aérés à l’intérieur de `> **Démonstration.**`.',
  'PASSE 3 — FIGURES & MICRO-TYPOGRAPHIE : retire les `$...$` autour des dates ou nombres courants (`276 av. J.-C.`, `1 à 50`, `4 000 €`) ; coupe toute équation longue (> 90 car.) en `$$ \\begin{aligned} ... \\end{aligned} $$` ; respecte les espaces insécables françaises avant `:`, `;`, `!`, `?` ; conserve intacts les blocs `:::figure`, ```graphe, ```circuit et ```svg.',
  'PASSE 4 — QA VISUELLE A4 : si des captures PNG sont jointes, vérifie l’absence de débordement horizontal, de coupure brutale d’encadré, de chevauchement dans les figures et de titre orphelin.',
].join('\n');

const MACRO_REPLACEMENTS: [RegExp, string][] = [
  [/\\mathbb\s*\{\s*R\s*\}/g, '\\R'],
  [/\\mathbb\s*\{\s*N\s*\}/g, '\\N'],
  [/\\mathbb\s*\{\s*Z\s*\}/g, '\\Z'],
  [/\\mathbb\s*\{\s*Q\s*\}/g, '\\Q'],
  [/\\mathbb\s*\{\s*C\s*\}/g, '\\C'],
  [/\\mathbb\s*\{\s*K\s*\}/g, '\\K'],
  [/\\operatorname\s*\{\s*Card\s*\}/g, '\\card'],
  [/\\operatorname\s*\{\s*card\s*\}/g, '\\card'],
  [/\\varepsilon\b/g, '\\eps'],
];

/** Normalise les notations LaTeX brutes vers les macros verrouillées, uniquement à l'intérieur des délimiteurs maths. */
export function normalizeMathMacrosInExpr(expr: string): string {
  let out = expr;
  for (const [re, rep] of MACRO_REPLACEMENTS) {
    out = out.replace(re, rep);
  }
  return out;
}

function transformMarkdownSegments(
  md: string,
  fn: { prose?: (text: string) => string; math?: (expr: string, display: boolean) => string },
): string {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let inCode = false;
  let inFigure = false;
  let inDisplayMath = false;
  let mathBuf: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();

    if (inDisplayMath) {
      const endIdx = line.indexOf('$$');
      if (endIdx !== -1) {
        mathBuf.push(line.slice(0, endIdx));
        const rawExpr = mathBuf.join('\n');
        const nextExpr = fn.math ? fn.math(rawExpr, true) : rawExpr;
        const tail = line.slice(endIdx + 2);
        out.push(`${nextExpr}$$${fn.prose ? fn.prose(tail) : tail}`);
        mathBuf = [];
        inDisplayMath = false;
      } else {
        mathBuf.push(line);
      }
      continue;
    }

    if (!inCode && /^:::figure\s*$/i.test(trimmed)) {
      inFigure = true;
      out.push(line);
      continue;
    }
    if (inFigure) {
      if (trimmed === ':::') inFigure = false;
      out.push(line);
      continue;
    }
    if (trimmed.startsWith('```')) {
      inCode = !inCode;
      out.push(line);
      continue;
    }
    if (inCode || /^<!--/.test(trimmed)) {
      out.push(line);
      continue;
    }

    // Ligne contenant $$ seul ouvrant un bloc multiligne
    if (trimmed === '$$') {
      inDisplayMath = true;
      mathBuf = [];
      out.push('$$');
      continue;
    }

    // Traitement inline (hors code inline `...`)
    let res = '';
    let i = 0;
    while (i < line.length) {
      if (line[i] === '`') {
        const end = line.indexOf('`', i + 1);
        if (end !== -1) {
          res += line.slice(i, end + 1);
          i = end + 1;
          continue;
        }
      }
      if (line.startsWith('$$', i)) {
        const end = line.indexOf('$$', i + 2);
        if (end !== -1) {
          const expr = line.slice(i + 2, end);
          res += `$$${fn.math ? fn.math(expr, true) : expr}$$`;
          i = end + 2;
          continue;
        }
      }
      if (line[i] === '$' && (i === 0 || line[i - 1] !== '\\')) {
        let end = i + 1;
        while (end < line.length && (line[end] !== '$' || line[end - 1] === '\\')) end++;
        if (end < line.length) {
          const expr = line.slice(i + 1, end);
          // Laisse intacts les `$1$`, `$276$` gérés par la passe prose si demandée
          res += `$${fn.math ? fn.math(expr, false) : expr}$`;
          i = end + 1;
          continue;
        }
      }
      let nextSpecial = i;
      while (nextSpecial < line.length && line[nextSpecial] !== '$' && line[nextSpecial] !== '`') {
        nextSpecial++;
      }
      const chunk = line.slice(i, nextSpecial);
      res += fn.prose ? fn.prose(chunk) : chunk;
      i = nextSpecial;
    }
    out.push(res);
  }

  if (inDisplayMath && mathBuf.length) {
    out.push(...mathBuf);
  }

  return out.join('\n');
}

/** Applique la normalisation des macros verrouillées sur tout le cours (hors code et `:::figure`). */
export function normalizeMathMacros(md: string): string {
  return transformMarkdownSegments(md, {
    math: (expr) => normalizeMathMacrosInExpr(expr),
  });
}

/**
 * Corrige les faux délimiteurs maths autour des nombres courants (`$276$ av. J.-C.`, `de $1$ à $50$`, `$4000\text{€}$`)
 * et uniformise les espaces insécables françaises avant `:`, `;`, `!`, `?` (uniquement en prose).
 */
export function applyFrenchMathTypography(md: string): string {
  // 1. Retrait prudent des `$N$` purement numériques dans des contextes textuels évidents
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  let inCode = false;
  let inFigure = false;
  const cleaned = lines.map((line) => {
    const t = line.trim();
    if (!inCode && /^:::figure\s*$/i.test(t)) {
      inFigure = true;
      return line;
    }
    if (inFigure) {
      if (t === ':::') inFigure = false;
      return line;
    }
    if (t.startsWith('```')) {
      inCode = !inCode;
      return line;
    }
    if (inCode || /^<!--/.test(t)) return line;

    return line
      .replace(/\$(\d{1,4})\$\s*(av\.\s*J\.-C\.|ap\.\s*J\.-C\.)/gi, '$1 $2')
      .replace(/\bde\s+\$(\d+)\$\s+à\s+\$(\d+)\$/gi, 'de $1 à $2')
      .replace(/\$(\d[\d\s]*)(?:\\text\{\s*€\s*\}|\s*€)\$/g, '$1 €');
  });

  // 2. Normalisation macros + espaces insécables françaises devant ponctuation double
  return transformMarkdownSegments(cleaned.join('\n'), {
    math: (expr) => normalizeMathMacrosInExpr(expr),
    prose: (chunk) => {
      // Évite de toucher aux URLs ou aux chemins
      if (/https?:\/\//i.test(chunk)) return chunk;
      return chunk
        .replace(/ +([;!?»])/g, '\u00A0$1')
        .replace(/« +/g, '«\u00A0');
    },
  });
}

const normHeading = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

export type DuplicateSectionWarning = {
  level: number;
  title: string;
  count: number;
  lines: number[];
};

/** Repère les sections `##` / `###` strictement répétées (ex. doublon de scan dans un PDF). */
export function detectDuplicateSections(md: string): DuplicateSectionWarning[] {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const seen = new Map<string, DuplicateSectionWarning>();
  let inCode = false;
  let inFigure = false;

  lines.forEach((line, idx) => {
    const t = line.trim();
    if (!inCode && /^:::figure\s*$/i.test(t)) {
      inFigure = true;
      return;
    }
    if (inFigure) {
      if (t === ':::') inFigure = false;
      return;
    }
    if (t.startsWith('```')) {
      inCode = !inCode;
      return;
    }
    if (inCode) return;

    const m = line.match(/^(#{2,3})\s+(.+)$/);
    if (!m) return;
    const title = m[2].trim();
    const key = `${m[1].length}:${normHeading(title)}`;
    const prev = seen.get(key);
    if (prev) {
      prev.count++;
      prev.lines.push(idx + 1);
    } else {
      seen.set(key, { level: m[1].length, title, count: 1, lines: [idx + 1] });
    }
  });

  return [...seen.values()].filter((s) => s.count >= 2 && normHeading(s.title).length >= 5);
}

/** Repère les équations `$$ ... $$` sur une seule ligne trop longues pour la largeur A4. */
export function findWideDisplayMath(md: string, maxChars = 98): { line: number; length: number; preview: string }[] {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const warnings: { line: number; length: number; preview: string }[] = [];
  let inCode = false;
  let inFigure = false;
  let inBlock = false;
  let blockStart = 0;
  let blockLines: string[] = [];

  const inspect = (expr: string, lineNo: number) => {
    const clean = expr.trim();
    if (!clean) return;
    if (/\\begin\{(?:aligned|align\*?|gather\*?|cases|array|matrix|pmatrix|bmatrix|vmatrix)\}|\\\\/i.test(clean)) {
      return;
    }
    if (clean.length > maxChars) {
      warnings.push({
        line: lineNo,
        length: clean.length,
        preview: clean.length > 64 ? `${clean.slice(0, 61)}…` : clean,
      });
    }
  };

  lines.forEach((line, idx) => {
    const t = line.trim();
    if (!inCode && /^:::figure\s*$/i.test(t)) {
      inFigure = true;
      return;
    }
    if (inFigure) {
      if (t === ':::') inFigure = false;
      return;
    }
    if (t.startsWith('```')) {
      inCode = !inCode;
      return;
    }
    if (inCode) return;

    if (inBlock) {
      if (t.includes('$$')) {
        blockLines.push(line.slice(0, line.indexOf('$$')));
        inspect(blockLines.join(' '), blockStart);
        inBlock = false;
        blockLines = [];
      } else {
        blockLines.push(line);
      }
      return;
    }

    if (t.startsWith('$$') && t.endsWith('$$') && t.length > 4) {
      inspect(t.slice(2, -2), idx + 1);
      return;
    }
    if (t === '$$') {
      inBlock = true;
      blockStart = idx + 1;
      blockLines = [];
    }
  });

  return warnings;
}

export type PdfRecipeReport = {
  duplicates: DuplicateSectionWarning[];
  wideMath: { line: number; length: number; preview: string }[];
  pendingPlaceholders: number;
  problems: Problem[];
};

/** Exécute la checklist de recette CPGE (doublons, formules trop larges, placeholders). */
export function runPdfRecipeChecklist(md: string): PdfRecipeReport {
  const duplicates = detectDuplicateSections(md);
  const wideMath = findWideDisplayMath(md);
  const placeholderMatches = md.match(/\[(?:Figure|Sch[eé]ma|Graphe|Courbe|Diagramme|Circuit)\s*:\s*[^\]]+\]/gi) ?? [];
  const problems: Problem[] = [];

  for (const dup of duplicates) {
    problems.push({
      code: 'lint',
      message: `Section dupliquée (${dup.count}×) : « ${dup.title} » (lignes ${dup.lines.join(', ')})`,
    });
  }
  for (const wm of wideMath) {
    problems.push({
      code: 'lint',
      message: `Équation potentiellement trop large ligne ${wm.line} (${wm.length} car.) : passer en \\begin{aligned}…\\end{aligned}`,
    });
  }

  return {
    duplicates,
    wideMath,
    pendingPlaceholders: placeholderMatches.length,
    problems,
  };
}

export type DeduplicateResult = {
  md: string;
  changed: boolean;
  removedBlocks: number;
  removedSections: number;
  removedEmptyPages: number;
  upgradedBlocks: number;
};

/** Renvoie les numéros `<!-- page N -->` qui contiennent réellement du texte avant le repère suivant. */
export function nonEmptyPageMarkers(md: string): number[] {
  const re = /<!--\s*page\s+(\d+)\s*-->/gi;
  const matches = [...md.matchAll(re)];
  const nonEmpty: number[] = [];
  for (let i = 0; i < matches.length; i++) {
    const start = (matches[i].index ?? 0) + matches[i][0].length;
    const end = i + 1 < matches.length ? (matches[i + 1].index ?? md.length) : md.length;
    const slice = md
      .slice(start, end)
      .replace(/^\s*---\s*$/gm, '')
      .trim();
    if (slice.length > 0) nonEmpty.push(Number(matches[i][1]));
  }
  return nonEmpty;
}

type ParsedBlock =
  | { kind: 'page'; raw: string; page: number }
  | { kind: 'hr'; raw: string }
  | { kind: 'heading'; raw: string; level: number; title: string }
  | { kind: 'code' | 'figure'; raw: string }
  | { kind: 'callout'; raw: string; calloutKind: string }
  | { kind: 'paragraph'; raw: string; isFigurePlaceholder: boolean };

function extractCalloutKind(raw: string): string {
  const firstLine = raw.split('\n')[0] ?? '';
  const m = firstLine.match(/^>\s*\*\*\s*([^*:(—–]+)/);
  if (!m) return '';
  const norm = normHeading(m[1]).replace(/\.+$/, '').trim();
  if (norm === 'exemples') return 'exemple';
  if (norm === 'demonstrations' || norm === 'demo' || norm === 'preuve') return 'demonstration';
  if (norm === 'remarques') return 'remarque';
  if (norm === 'proprietes') return 'propriete';
  if (norm === 'definitions') return 'definition';
  if (norm === 'theoremes') return 'theoreme';
  if (norm === 'methodes') return 'methode';
  if (norm === 'consequences') return 'consequence';
  if (norm === 'corollaires') return 'corollaire';
  if (norm === 'conjectures') return 'conjecture';
  return norm;
}

function canonicalizeBlockText(raw: string): string {
  return raw
    .replace(/<!--\s*page\s+\d+\s*-->/gi, ' ')
    .replace(/^>\s?/gm, ' ')
    .replace(/^#{1,6}\s+/gm, ' ')
    .replace(/\\(?:mathbb|mathrm|mathbf|mathcal)\s*\{\s*([A-Za-z])\s*\}/g, '$1')
    .replace(/\\text\s*\{\s*([^}]*)\s*\}/g, ' $1 ')
    .replace(/\\operatorname\s*\{\s*([^}]*)\s*\}/g, ' $1 ')
    .replace(/\\(?:abs|lvert|rvert)\b/g, '|')
    .replace(/\\(?:land|wedge)\b/g, ' wedge ')
    .replace(/\\(?:lor|vee)\b/g, ' vee ')
    .replace(/\\(?:iff|Longleftrightarrow)\b/g, ' iff ')
    .replace(/\\(?:implies|Rightarrow)\b/g, ' implies ')
    .replace(/\\(?:impliedby|Leftarrow)\b/g, ' impliedby ')
    .replace(/\\(?:leq|le)\b/g, ' le ')
    .replace(/\\(?:geq|ge)\b/g, ' ge ')
    .replace(/\\(?:neq|ne)\b/g, ' neq ')
    .replace(/\\(?:llbracket)\b/g, ' [[ ')
    .replace(/\\(?:rrbracket)\b/g, ' ]] ')
    .replace(/\\(?:lfloor|rfloor|lceil|rceil)\b/g, ' ')
    .replace(/\\(?:dots|cdots|ldots)\b/g, ' ... ')
    .replace(/\\(?:quad|qquad)\b/g, ' ')
    .replace(/\\[;,:!]/g, ' ')
    .replace(/\\times\b/g, ' x ')
    .replace(/\\nmid\b/g, ' nmid ')
    .replace(/\\mid\b/g, ' mid ')
    .replace(/\\begin\{array\}\{[^}]*\}/g, ' array ')
    .replace(/\\end\{array\}|\\hline/g, ' ')
    .replace(/\\([RZZQCKN])\b/g, '$1')
    .replace(/[*_`~$]/g, ' ')
    .replace(/^\s*[-*•]\s+/gm, ' ')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[—–]/g, ' ')
    .replace(/[^a-z0-9|<>=+\-^\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function blockRichnessScore(raw: string): number {
  let score = raw.replace(/\s+/g, '').length;
  if (/\\begin\{array\}/i.test(raw)) score += 300;
  if (/\\begin\{(?:aligned|cases)\}/i.test(raw)) score += 120;
  if (/\$\$/.test(raw)) score += 40;
  return score;
}

function parseBodyBlocks(body: string): ParsedBlock[] {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const blocks: ParsedBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Bloc :::figure ... :::
    if (/^:::figure\s*$/i.test(trimmed)) {
      const buf = [line];
      i++;
      while (i < lines.length) {
        buf.push(lines[i]);
        if (lines[i].trim() === ':::') {
          i++;
          break;
        }
        i++;
      }
      blocks.push({ kind: 'figure', raw: buf.join('\n') });
      continue;
    }

    // Bloc de code ``` ... ```
    if (trimmed.startsWith('```')) {
      const buf = [line];
      i++;
      while (i < lines.length) {
        buf.push(lines[i]);
        if (lines[i].trim().startsWith('```')) {
          i++;
          break;
        }
        i++;
      }
      blocks.push({ kind: 'code', raw: buf.join('\n') });
      continue;
    }

    // Marqueur de page isolé
    const pm = trimmed.match(/^<!--\s*page\s+(\d+)\s*-->$/i);
    if (pm) {
      blocks.push({ kind: 'page', raw: trimmed, page: Number(pm[1]) });
      i++;
      continue;
    }

    // Séparateur ---
    if (/^-{3,}$/.test(trimmed)) {
      blocks.push({ kind: 'hr', raw: '---' });
      i++;
      continue;
    }

    // Titre Markdown
    const hm = line.match(/^(#{1,6})\s+(.+)$/);
    if (hm) {
      blocks.push({ kind: 'heading', raw: line.trimEnd(), level: hm[1].length, title: hm[2].trim() });
      i++;
      continue;
    }

    // Bloc citation / encadré > ...
    if (trimmed.startsWith('>')) {
      const buf: string[] = [];
      let inMath = false;
      while (i < lines.length) {
        const cur = lines[i];
        const ct = cur.trim();
        if (!ct) break;
        if (!inMath && !ct.startsWith('>')) break;
        buf.push(cur.trimEnd());
        const dd = (ct.match(/\$\$/g) ?? []).length;
        if (dd % 2 === 1) inMath = !inMath;
        i++;
      }
      const raw = buf.join('\n');
      blocks.push({ kind: 'callout', raw, calloutKind: extractCalloutKind(raw) });
      continue;
    }

    // Paragraphe ordinaire (incluant $$ ... $$ multilignes rattachés sans ligne vide)
    const buf: string[] = [];
    let inMath = false;
    while (i < lines.length) {
      const cur = lines[i];
      const ct = cur.trim();
      if (!inMath) {
        if (!ct) break;
        if (buf.length > 0) {
          if (
            /^<!--\s*page\s+\d+\s*-->$/i.test(ct) ||
            /^-{3,}$/.test(ct) ||
            /^#{1,6}\s+/.test(cur) ||
            ct.startsWith('>') ||
            ct.startsWith('```') ||
            /^:::figure\s*$/i.test(ct)
          ) {
            break;
          }
        }
      }
      buf.push(cur.trimEnd());
      const dd = (ct.match(/\$\$/g) ?? []).length;
      if (dd % 2 === 1) inMath = !inMath;
      i++;
    }
    const raw = buf.join('\n');
    const isFigurePlaceholder = /^\[(?:Figure|Sch[eé]ma|Graphe|Courbe|Diagramme|Circuit)\s*:/i.test(raw.trim());
    blocks.push({ kind: 'paragraph', raw, isFigurePlaceholder });
  }

  return blocks;
}

function tokenSet(norm: string): Set<string> {
  return new Set(norm.split(' ').filter((w) => w.length >= 1));
}

function bigramSet(norm: string): Set<string> {
  const words = norm.split(' ').filter((w) => w.length >= 1);
  const out = new Set<string>();
  for (let i = 0; i + 1 < words.length; i++) {
    out.add(`${words[i]}_${words[i + 1]}`);
  }
  return out;
}

function similarityStats(a: Set<string>, b: Set<string>): { jaccard: number; containAInB: number; containBInA: number } {
  if (!a.size || !b.size) return { jaccard: 0, containAInB: 0, containBInA: 0 };
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  const union = a.size + b.size - inter;
  return {
    jaccard: inter / union,
    containAInB: inter / a.size,
    containBInA: inter / b.size,
  };
}

/**
 * Supprime de façon déterministe (0 token IA, aucune invention) :
 * - les sections `##` / `###` strictement répétées (en conservant tout bloc unique sous ces titres) ;
 * - les blocs dupliqués (exacts ou quasi-identiques issus de doublons de scan), en gardant la version la plus riche (ex. tableaux de divisions) ;
 * - les repères `<!-- page N -->` vides consécutifs et les séparateurs `---` redondants.
 */
export function deduplicateCoursMarkdown(md: string): DeduplicateResult {
  const normalizedInput = md.replace(/\r\n/g, '\n');
  let frontMatter = '';
  let body = normalizedInput;
  if (normalizedInput.startsWith('---\n')) {
    const endIdx = normalizedInput.indexOf('\n---\n', 4);
    if (endIdx !== -1) {
      frontMatter = normalizedInput.slice(0, endIdx + 5);
      body = normalizedInput.slice(endIdx + 5);
    }
  }

  const parsed = parseBodyBlocks(body);
  const kept: (ParsedBlock | { kind: 'dropped' })[] = [];
  const seenHeadings = new Set<string>();

  type SeenEntry = {
    keptIndex: number;
    kind: 'callout' | 'paragraph';
    calloutKind: string;
    isFigurePlaceholder: boolean;
    norm: string;
    tokens: Set<string>;
    bigrams: Set<string>;
    score: number;
  };
  const seenEntries: SeenEntry[] = [];

  let removedBlocks = 0;
  let removedSections = 0;
  let removedEmptyPages = 0;
  let upgradedBlocks = 0;

  for (const block of parsed) {
    if (block.kind === 'heading') {
      const hNorm = normHeading(block.title);
      const hKey = `${block.level}:${hNorm}`;
      if (block.level >= 2 && block.level <= 3 && hNorm.length >= 5 && seenHeadings.has(hKey)) {
        removedSections++;
        continue;
      }
      seenHeadings.add(hKey);
      kept.push(block);
      continue;
    }

    if (block.kind === 'callout' || block.kind === 'paragraph') {
      const norm = canonicalizeBlockText(block.raw);
      const tokens = tokenSet(norm);
      const bigrams = bigramSet(norm);
      const score = blockRichnessScore(block.raw);
      const calloutKind = block.kind === 'callout' ? block.calloutKind : '';
      const isFig = block.kind === 'paragraph' && block.isFigurePlaceholder;

      let matchIdx = -1;
      for (let j = 0; j < seenEntries.length; j++) {
        const entry = seenEntries[j];

        // 1. Doublon exact (hors lignes très courtes de moins de 16 caractères ou légendes de figures)
        if (norm.length >= 16 && entry.norm === norm) {
          if (block.kind === entry.kind && (!calloutKind || !entry.calloutKind || calloutKind === entry.calloutKind)) {
            matchIdx = j;
            break;
          }
        }

        // 2. Légende [Figure : ...] identique ou quasi-identique
        if (isFig && entry.isFigurePlaceholder) {
          const stats = similarityStats(tokens, entry.tokens);
          if (stats.jaccard >= 0.8) {
            matchIdx = j;
            break;
          }
          continue;
        }

        // 3. Quasi-doublon d'un même type de bloc (callout de même nature ou paragraphe long)
        if (block.kind !== entry.kind) continue;
        if (block.kind === 'callout' && calloutKind !== entry.calloutKind) continue;

        const minTokens = Math.min(tokens.size, entry.tokens.size);
        if (minTokens < 12) continue;

        const stats = similarityStats(tokens, entry.tokens);
        const bgStats = similarityStats(bigrams, entry.bigrams);
        const highJaccard = stats.jaccard >= 0.8 && bgStats.jaccard >= 0.68;
        const highContainment =
          minTokens >= 14 &&
          ((stats.containAInB >= 0.85 && bgStats.containAInB >= 0.72) ||
            (stats.containBInA >= 0.85 && bgStats.containBInA >= 0.72));
        if (highJaccard || highContainment) {
          matchIdx = j;
          break;
        }
      }

      if (matchIdx !== -1) {
        const existing = seenEntries[matchIdx];
        const newHasArray = /\\begin\{array\}/i.test(block.raw);
        const oldHasArray = /\\begin\{array\}/i.test(
          kept[existing.keptIndex]?.kind === 'dropped' ? '' : (kept[existing.keptIndex] as ParsedBlock).raw,
        );
        const stats = similarityStats(tokens, existing.tokens);
        const clearlyRicher =
          (newHasArray && !oldHasArray) ||
          (stats.containBInA >= 0.85 && score > existing.score * 1.15);

        if (clearlyRicher) {
          // Remplace l'ancienne version par la plus complète (ex. tableau de divisions posées)
          kept[existing.keptIndex] = block;
          existing.norm = norm;
          existing.tokens = tokens;
          existing.bigrams = bigrams;
          existing.score = score;
          upgradedBlocks++;
        }
        removedBlocks++;
        continue;
      }

      const idx = kept.length;
      kept.push(block);
      if (norm.length >= 16 || isFig) {
        seenEntries.push({
          keptIndex: idx,
          kind: block.kind,
          calloutKind,
          isFigurePlaceholder: isFig,
          norm,
          tokens,
          bigrams,
          score,
        });
      }
      continue;
    }

    if (block.kind === 'figure' || (block.kind === 'code' && /^```\s*svg\b/i.test(block.raw.trim()))) {
      const svgMatch = block.raw.match(/<svg[\s\S]*?<\/svg>/i);
      const svgSig = svgMatch ? svgMatch[0].replace(/\s+/g, '') : '';
      if (svgSig.length >= 24) {
        const prevIdx = kept.length - 1;
        const prevBlock = prevIdx >= 0 ? kept[prevIdx] : null;
        const prevIsSvg =
          prevBlock &&
          prevBlock.kind !== 'dropped' &&
          (prevBlock.kind === 'figure' || (prevBlock.kind === 'code' && /^```\s*svg\b/i.test(prevBlock.raw.trim())));
        if (prevIsSvg) {
          const prevMatch = prevBlock.raw.match(/<svg[\s\S]*?<\/svg>/i);
          const prevSig = prevMatch ? prevMatch[0].replace(/\s+/g, '') : '';
          if (prevSig === svgSig) {
            const newIsRicher = block.kind === 'figure' && (prevBlock.kind === 'code' || (/^original:/im.test(block.raw) && !/^original:/im.test(prevBlock.raw)));
            if (newIsRicher) {
              kept[prevIdx] = block;
              upgradedBlocks++;
            }
            removedBlocks++;
            continue;
          }
        }
      }
    }

    kept.push(block);
  }

  // Nettoie les repères <!-- page N --> devenus vides (ou consécutifs comme page 6..10) et les --- redondants
  const finalBlocks: ParsedBlock[] = [];
  const active = kept.filter((b): b is ParsedBlock => b.kind !== 'dropped');

  for (let i = 0; i < active.length; i++) {
    const b = active[i];
    if (b.kind === 'page') {
      // Vérifie s'il existe du vrai contenu avant le prochain repère <!-- page M --> ou la fin
      let hasContent = false;
      for (let j = i + 1; j < active.length; j++) {
        if (active[j].kind === 'page') break;
        if (active[j].kind !== 'hr') {
          hasContent = true;
          break;
        }
      }
      if (!hasContent) {
        removedEmptyPages++;
        continue;
      }
    }
    if (b.kind === 'hr') {
      const prev = finalBlocks[finalBlocks.length - 1];
      if (!prev || prev.kind === 'hr' || prev.kind === 'page') continue;
    }
    finalBlocks.push(b);
  }

  while (finalBlocks.length && finalBlocks[finalBlocks.length - 1].kind === 'hr') {
    finalBlocks.pop();
  }

  const changed = removedBlocks > 0 || removedSections > 0 || removedEmptyPages > 0;
  if (!changed) {
    return {
      md: normalizedInput,
      changed: false,
      removedBlocks: 0,
      removedSections: 0,
      removedEmptyPages: 0,
      upgradedBlocks: 0,
    };
  }

  const rebuiltBody = finalBlocks.map((b) => b.raw).join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
  const rebuilt = `${frontMatter}${rebuiltBody}`;
  return {
    md: normalizedInput.endsWith('\n') ? `${rebuilt}\n` : rebuilt,
    changed: true,
    removedBlocks,
    removedSections,
    removedEmptyPages,
    upgradedBlocks,
  };
}

