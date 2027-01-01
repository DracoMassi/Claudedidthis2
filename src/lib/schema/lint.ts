import type { Fiche, Problem } from '../types';
import { graphProblems, type Graphe } from '../graph/plot';
import { sanitizeSvg } from '../render/sanitizeSvg';
import { titleHasFormula } from '../render/titleFit';

// Mêmes règles que INTERDITS dans orchestrate.py (aligned reste autorisé).
const INTERDITS: [RegExp, string][] = [
  [/\\usepackage/, '\\usepackage'],
  [/\\begin\{(?:align|equation|eqnarray)\*?\}/, 'environnement align/equation'],
  [/\\tikz/, '\\tikz'],
  [/\\textbf/, '\\textbf'],
];

/** Vrai si le texte contient `\[` ou `\(` précédé d'un nombre pair de backslashes (ignore donc `\\[4pt]`). */
function hasForbiddenMathDelim(t: string): boolean {
  for (let i = 0; i < t.length - 1; i++) {
    if (t[i] === '\\' && (t[i + 1] === '[' || t[i + 1] === '(')) {
      let bs = 0;
      for (let k = i - 1; k >= 0 && t[k] === '\\'; k--) bs++;
      if (bs % 2 === 0) return true;
    }
  }
  return false;
}

function* textes(o: unknown, path = ''): Generator<[string, string]> {
  if (typeof o === 'string') yield [path, o];
  else if (Array.isArray(o)) for (let i = 0; i < o.length; i++) yield* textes(o[i], `${path}/${i}`);
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) yield* textes(v, `${path}/${k}`);
}

export function lintLatex(fiche: Fiche): Problem[] {
  const out: Problem[] = [];
  const formulaInTitle = titleHasFormula(fiche.meta?.titre ?? '');
  if (formulaInTitle) {
    out.push({
      code: 'lint',
      path: '/meta/titre',
      message: `Titre avec formule interdit (${formulaInTitle}) : utilise du français pur sans LaTeX dans le titre.`,
    });
  }
  for (const [path, t] of textes(fiche)) {
    for (const [re, label] of INTERDITS) {
      if (re.test(t)) out.push({ code: 'lint', message: `LaTeX interdit (${label}) dans : ${t.slice(0, 60)}…`, path });
    }
    if (hasForbiddenMathDelim(t)) {
      out.push({ code: 'lint', message: `LaTeX interdit (\\[ ou \\() dans : ${t.slice(0, 60)}…`, path });
    }
  }
  fiche.pages.forEach((pg, i) => pg.blocks.forEach((b, j) => {
    const path = `/pages/${i}/blocks/${j}`;
    if (b.type === 'graphe') {
      for (const message of graphProblems(b as unknown as Graphe)) out.push({ code: 'lint', message: `Graphe : ${message}`, path });
    } else if (b.type === 'figure') {
      const rawSvg = typeof b.svg === 'string' ? b.svg : '';
      const cleaned = sanitizeSvg(rawSvg);
      if (!cleaned || !/<svg\b/i.test(cleaned) || !/<(path|circle|rect|line|polygon|polyline|ellipse|text|g)\b/i.test(cleaned)) {
        out.push({
          code: 'lint',
          message: 'Figure : le SVG est vide ou ne contient aucun tracé géométrique valide après filtrage.',
          path,
        });
      }
    } else if (b.type === 'formule') {
      const latex = typeof b.latex === 'string' ? b.latex.trim() : '';
      if (!latex || /^\$|\$$/.test(latex)) {
        out.push({
          code: 'lint',
          message: 'Formule : le champ latex doit être non vide et sans délimiteurs $.',
          path,
        });
      }
    }
  }));
  return out;
}
