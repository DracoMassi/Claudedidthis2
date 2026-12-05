import type { Fiche, Problem } from '../types';
import { graphProblems, type Graphe } from '../graph/plot';

// Mêmes règles que INTERDITS dans orchestrate.py (aligned reste autorisé).
const INTERDITS: [RegExp, string][] = [
  [/\\usepackage/, '\\usepackage'],
  [/\\begin\{(?:align|equation|eqnarray)\*?\}/, 'environnement align/equation'],
  [/\\\[|\\\(/, '\\[ ou \\('],
  [/\\tikz/, '\\tikz'],
  [/\\textbf/, '\\textbf'],
];

function* textes(o: unknown, path = ''): Generator<[string, string]> {
  if (typeof o === 'string') { if (!path.endsWith('/rendu/svg')) yield [path, o]; }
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
    if (b.type !== 'graphe') return;
    for (const message of graphProblems(b as unknown as Graphe)) out.push({ code: 'lint', message: `Graphe : ${message}`, path: `/pages/${i}/blocks/${j}` });
  }));
  return out;
}
