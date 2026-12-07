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

export function buildPrompt(i: {
  charte: string;
  schema: object;
  examples: Fiche[];
  sections: string[];
  brief: Brief;
  refs?: RefSet;
  programme?: string;
  referenceLabels?: string[];
  referenceSnippets?: string[];
  compareMode?: boolean;
}): { system: string; user: string } {
  const format = i.brief.format ?? 'fiche';
  const hasProgramme = Boolean(i.programme?.trim());
  const hasManuals = Boolean(i.referenceLabels?.length || i.referenceSnippets?.length);
  const compareRules = hasProgramme || hasManuals
    ? `
- PROGRAMME & MANUELS DE RÉFÉRENCE :${hasProgramme ? '\n  • Respecte scrupuleusement le programme officiel fourni (hypothèses exactes, quantificateurs, démonstrations/théorèmes exigibles). N’introduis PAS les notions marquées « HORS PROGRAMME » (ou signale brièvement en piège/remarque qu’une extension est hors programme si le cours de l’étudiant l’évoque).' : ''}${hasManuals ? '\n  • Des extraits ou PDF de manuels de référence (Tout-en-un, cours officiel, annales) sont joints : croise-les avec les extraits de cours de l’étudiant pour vérifier les définitions, corriger les notations imprécises et enrichir les exemples ou contre-exemples classiques.' : ''}${i.compareMode ? '\n  • MODE COMPARAISON CRITIQUE ACTIVÉ : si un extrait du cours de l’étudiant omet une hypothèse, inverse une implication ou laisse une imprécision par rapport au manuel ou au programme officiel, corrige-la rigoureusement et ajoute un bloc "piege" dédié aux erreurs classiques / points de vigilance du jury.' : ''}`
    : '';

  const system = `Tu es l'auteur des fiches Séquentia, niveau ${i.brief.niveau} (classes préparatoires et lycée).
Tu réponds UNIQUEMENT par un objet JSON conforme au schéma ci-dessous. Aucun texte autour.

RÈGLES
- Rigueur : hypothèses explicites, quantificateurs corrects, aucune affirmation non justifiée.
- Ne contredis jamais les extraits de cours fournis (sauf erreur manifeste contredite par le manuel de référence et le programme officiel, auquel cas tu rectifies selon le BO) ; si une information manque, omets-la.
- LaTeX entre $...$ ou $$...$$ dans les textes. Dans le JSON, échappe chaque backslash : "\\\\frac{a}{b}".
- formule.latex : LaTeX BRUT, jamais de $ autour. N'ajoute PAS de champ "legende" sur les blocs "formule" (réserve "legende" uniquement aux blocs "graphe" et "figure").
- Utilise les macros de la charte (\\R, \\dd, \\e, \\i, \\abs{}, \\inte{a}{b}, \\card…). Pas de \\usepackage, pas de TikZ, pas de \\textbf dans les formules ; équations multilignes en aligned uniquement.
- schema_version = "1.1" (ou "1.2" si la fiche contient un bloc graphe) ; meta.statut = "a_verifier" ; meta.format = "${format}".${graphRules(i.brief.schemas)}${compareRules}
- Format « fiche » (A4) : une page dense par idée directrice. Format « post » : pages courtes de 1080×1350.

CHARTE ÉDITORIALE
${i.charte}

SCHÉMA
${JSON.stringify(i.schema)}
`;
  const ex = i.examples.length ? i.examples.map((f) => JSON.stringify(f)).join('\n---\n') : '(aucun exemple disponible)';
  const cs = i.sections.length ? i.sections.join('\n---\n') : '(aucun extrait de cours disponible)';
  const refs = i.refs ? refsToPrompt(i.refs) : '';
  const progPart = i.programme?.trim() ? `\n\nPROGRAMME OFFICIEL & BORNES HORS-PROGRAMME :\n${i.programme.trim()}` : '';
  const docsPart = i.referenceLabels?.length || i.referenceSnippets?.length
    ? `\n\nMANUELS & DOCUMENTS DE RÉFÉRENCE JOINTS (PDF/texte pour comparaison) :\n${(i.referenceLabels ?? []).map((l) => `- ${l}`).join('\n')}${i.referenceSnippets?.length ? `\n\n${i.referenceSnippets.join('\n---\n')}` : ''}`
    : '';
  const user = `EXEMPLES DE FICHES (style à imiter) :\n${ex}\n\n${refs ? `${refs}\n\n` : ''}EXTRAITS DE COURS (source de vérité) :\n${cs}${progPart}${docsPart}\n\nBRIEF :\n${JSON.stringify(i.brief)}`;
  return { system, user };
}
