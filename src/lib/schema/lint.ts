import type { Fiche, Problem } from '../types';
import { graphProblems, type Graphe } from '../graph/plot';
import { sanitizeSvg } from '../render/sanitizeSvg';

// Mêmes règles que INTERDITS dans orchestrate.py (aligned reste autorisé).
const INTERDITS: [RegExp, string][] = [
  [/\\usepackage/, '\\usepackage'],
  [/\\begin\{(?:align|equation|eqnarray)\*?\}/, 'environnement align/equation'],
  [/\\\[|\\\(/, '\\[ ou \\('],
  [/\\tikz/, '\\tikz'],
  [/\\textbf/, '\\textbf'],
];

function* textes(o: unknown, path = ''): Generator<[string, string]> {
  if (typeof o === 'string') yield [path, o];
  else if (Array.isArray(o)) for (let i = 0; i < o.length; i++) yield* textes(o[i], `${path}/${i}`);
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) yield* textes(v, `${path}/${k}`);
}

export function lintLatex(fiche: Fiche): Problem[] {
  const out: Problem[] = [];
  for (const [path, t] of textes(fiche)) {
    for (const [re, label] of INTERDITS) {
      if (re.test(t)) out.push({ code: 'lint', message: `LaTeX interdit (${label}) dans : ${t.slice(0, 60)}…`, path });
    }
  }
  fiche.pages.forEach((pg, i) => pg.blocks.forEach((b, j) => {
    const path = `/pages/${i}/blocks/${j}`;
    if (b.type === 'graphe') {
      for (const message of graphProblems(b as unknown as Graphe)) out.push({ code: 'lint', message: `Graphe : ${message}`, path });
    } else if (b.type === 'qcm') {
      const choix = Array.isArray(b.choix) ? b.choix : [];
      const rep = b.reponse;
      if (choix.length === 0 || typeof rep !== 'number' || !Number.isInteger(rep) || rep < 0 || rep >= choix.length) {
        out.push({
          code: 'lint',
          message: `QCM : l’indice de réponse (${String(rep)}) doit être compris entre 0 et ${Math.max(0, choix.length - 1)}`,
          path,
        });
      }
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
