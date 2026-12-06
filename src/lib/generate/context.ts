import type { Brief, Fiche, Statut } from '../types';
import { refsToPrompt, type RefSet } from './refs';
import { splitSections } from './sections';

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const mots = (s: string) => [...new Set(norm(s).match(/[a-z0-9]{4,}/g) ?? [])];
const score = (text: string, words: string[]) => {
  const t = norm(text);
  return words.reduce((n, w) => n + (t.split(w).length - 1), 0);
};

/** Fiches de la même matière : d'abord celles marquées `exemple`, puis par proximité de mots-clés avec le sujet. */
export function pickExamples(fiches: Fiche[], brief: Brief, k = 2): Fiche[] {
  const w = mots(`${brief.sujet} ${brief.chapitre}`);
  return fiches
    .filter((f) => f.meta.matiere === brief.matiere)
    .map((f) => ({ f, ex: f.meta.exemple === true ? 1 : 0, s: score(JSON.stringify(f), w) }))
    .sort((a, b) => b.ex - a.ex || b.s - a.s)
    .slice(0, k)
    .map((x) => x.f);
}

/** Sections de cours proches du sujet ; les cours `verifie` passent avant `a_verifier` ; les sections hors-sujet sont écartées. */
export function pickCourseSections(cours: { md?: string; sections?: { titre: string; texte: string }[]; statut: Statut }[], brief: Brief, k = 3): string[] {
  const w = mots(`${brief.sujet} ${brief.chapitre}`);
  return cours
    .flatMap((c) => (c.sections ?? splitSections(c.md ?? '')).map((s) => ({ ...s, rang: c.statut === 'verifie' ? 0 : 1, s: score(`${s.titre} ${s.texte}`, w) })))
    .filter((x) => x.s > 0)
    .sort((a, b) => a.rang - b.rang || b.s - a.s)
    .slice(0, k)
    .map((x) => `## ${x.titre}\n${x.texte}`);
}

const GRAPH_EXEMPLE = '{"type":"graphe","legende":"Courbe de f(x)=x²−1 et sa tangente en 1","axes":{"x":{"min":-3,"max":3,"label":"x"},"y":{"min":-2,"max":8,"label":"y"}},"courbes":[{"expr":"x^2-1","label":"f"},{"expr":"2*x-2","label":"tangente","style":"tirets"}],"points":[{"x":1,"y":0,"label":"A","marque":"croix"}]}';

/** Consignes sur les graphes : Gemini DÉCRIT le graphe (données), l'appli le dessine. */
export function graphRules(mode: 'auto' | 'oui' | 'non' | undefined): string {
  if (mode === 'non') return "\n- N'ajoute aucun bloc « graphe » ni « figure »";
  return `
- Graphes : quand un repère aide (fonctions, suites, tangentes, aires, comparaison de courbes), ajoute un bloc "graphe". Tu DÉCRIS le graphe, tu ne le dessines pas : axes {x:{min,max,pas?,label?}, y:{…}}, courbes [{expr, domaine?, label?, style?}], points, droites ({x:…} ou {y:…} pour une asymptote), zones {haut, bas, de, a}.
  expr : variable x seule ; opérateurs + - * / ^ ; multiplication TOUJOURS explicite (2*x, jamais 2x) ; fonctions sin cos tan asin acos atan sinh cosh tanh exp ln log sqrt abs ; constantes pi et e.
  Choisis des bornes qui montrent tous les éléments importants, 1 à 3 courbes, une légende toujours renseignée.${mode === 'oui' ? '\n  Ajoute au moins un graphe dès que le sujet s’y prête.' : ''}
  Exemple : ${GRAPH_EXEMPLE}`;
}

export function buildPrompt(i: { charte: string; schema: object; examples: Fiche[]; sections: string[]; brief: Brief; refs?: RefSet }): { system: string; user: string } {
  const format = i.brief.format ?? 'fiche';
  const system = `Tu es l'auteur des fiches Séquentia, niveau ${i.brief.niveau} (classes préparatoires et lycée).
Tu réponds UNIQUEMENT par un objet JSON conforme au schéma ci-dessous. Aucun texte autour.

RÈGLES
- Rigueur : hypothèses explicites, quantificateurs corrects, aucune affirmation non justifiée.
- Ne contredis jamais les extraits de cours fournis ; si une information manque, omets-la.
- LaTeX entre $...$ ou $$...$$ dans les textes. Dans le JSON, échappe chaque backslash : "\\\\frac{a}{b}".
- formule.latex : LaTeX BRUT, jamais de $ autour. N'ajoute PAS de champ "legende" sur les blocs "formule" (réserve "legende" uniquement aux blocs "graphe" et "figure").
- Utilise les macros de la charte (\\R, \\dd, \\e, \\i, \\abs{}, \\inte{a}{b}, \\card…). Pas de \\usepackage, pas de TikZ, pas de \\textbf dans les formules ; équations multilignes en aligned uniquement.
- schema_version = "1.1" (ou "1.2" si la fiche contient un bloc graphe) ; meta.statut = "a_verifier" ; meta.format = "${format}".${graphRules(i.brief.schemas)}
- Format « fiche » (A4) : une page dense par idée directrice. Format « post » : pages courtes de 1080×1350.

CHARTE ÉDITORIALE
${i.charte}

SCHÉMA
${JSON.stringify(i.schema)}
`;
  const ex = i.examples.length ? i.examples.map((f) => JSON.stringify(f)).join('\n---\n') : '(aucun exemple disponible)';
  const cs = i.sections.length ? i.sections.join('\n---\n') : '(aucun extrait de cours disponible)';
  const refs = i.refs ? refsToPrompt(i.refs) : '';
  const user = `EXEMPLES DE FICHES (style à imiter) :\n${ex}\n\n${refs ? `${refs}\n\n` : ''}EXTRAITS DE COURS (source de vérité) :\n${cs}\n\nBRIEF :\n${JSON.stringify(i.brief)}`;
  return { system, user };
}
