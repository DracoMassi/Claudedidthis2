import type { Problem } from '../types';

/**
 * Cadre typographique verrouillé pour les polycopiés de maths CPGE dans Séquentia.
 * Source unique partagée par l'import, la normalisation, les schémas SVG et la recette PDF A4.
 */

export const MATH_SVG_STYLE_RULES =
  'Palette verrouillée : fond `#FFFFFF` arrondi (`rx="12"`, bord `#E2E8F0`), texte `#0F172A`, axes/traits `#1E293B`, accent principal `#DD0033`, accent secondaire `#0A66C2`, police `Inter, system-ui, -apple-system, sans-serif`, `viewBox="0 0 680 H"` avec marges explicites sans texte collé ni débordement. Interdit : `<script>`, `<style>`, `<foreignObject>`, attributs `on*`.';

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
