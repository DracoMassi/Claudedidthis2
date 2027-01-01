import type { Brief, Fiche, Statut } from '../types';
import { MAX_FICHE_TITRE_CHARS } from '../render/titleFit';
import { refsToPrompt, type RefSet } from './refs';
import { splitSectionsWithIntro } from './sections';

const STOP_WORDS = new Set([
  'le', 'la', 'les', 'de', 'des', 'du', 'un', 'une', 'et', 'ou', 'en', 'au', 'aux',
  'ce', 'cet', 'cette', 'ces', 'se', 'sa', 'son', 'ses', 'par', 'pour', 'sur', 'dans',
  'avec', 'sans', 'qui', 'que', 'quoi', 'dont', 'est', 'sont', 'etre', 'pas', 'plus',
  'tres', 'tout', 'tous', 'ne', 'ni', 'si', 'il', 'elle', 'on', 'nous', 'vous', 'ils',
  'elles', 'car', 'donc', 'or', 'mais', 'vers', 'chez', 'sous', 'entre', 'aux', 'the',
]);

export const normText = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export const extractKeywords = (s: string): string[] =>
  [...new Set((normText(s).match(/[a-z0-9]{2,}/g) ?? []).filter((w) => !STOP_WORDS.has(w)))];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const countHits = (normalizedText: string, words: string[]): number => {
  let total = 0;
  for (const w of words) {
    if (w.length <= 3) {
      const m = normalizedText.match(new RegExp(`\\b${escapeRe(w)}\\b`, 'g'));
      if (m) total += m.length;
    } else {
      const c = normalizedText.split(w).length - 1;
      if (c > 0) total += Math.min(8, c);
    }
  }
  return total;
};

/** Fiches de la même matière : d'abord celles marquées `exemple`, puis par proximité de mots-clés avec le sujet. */
export function pickExamples(fiches: Fiche[], brief: Brief, k = 2): Fiche[] {
  const w = extractKeywords(`${brief.sujet} ${brief.chapitre}`);
  return fiches
    .filter((f) => f.meta.matiere === brief.matiere)
    .map((f) => ({ f, ex: f.meta.exemple === true ? 1 : 0, s: countHits(normText(JSON.stringify(f)), w) }))
    .sort((a, b) => b.ex - a.ex || b.s - a.s)
    .slice(0, k)
    .map((x) => x.f);
}

/** Sections de cours proches du sujet ; les cours ciblés et `verifie` passent devant ; respecte un plafond `k` et `maxChars`. */
export function pickCourseSections(
  cours: { md?: string; sections?: { titre: string; texte: string }[]; statut: Statut; targeted?: boolean }[],
  brief: Brief,
  k = 3,
  maxChars?: number,
): string[] {
  const w = extractKeywords([
    brief.sujet,
    brief.chapitre,
    ...(brief.contenu_obligatoire ?? []),
  ].join(' '));

  const ranked = cours
    .flatMap((c, cIdx) =>
      (c.sections ?? splitSectionsWithIntro(c.md ?? '')).map((s, sIdx) => {
        const titleHits = countHits(normText(s.titre), w);
        const bodyHits = countHits(normText(s.texte), w);
        const rawScore = titleHits * 3 + bodyHits;
        return {
          ...s,
          cIdx,
          sIdx,
          targeted: c.targeted ? 0 : 1,
          rang: c.statut === 'verifie' ? 0 : 1,
          s: rawScore,
        };
      }),
    )
    .filter((x) => x.s > 0 || x.targeted === 0)
    .sort((a, b) => {
      if (a.targeted !== b.targeted) return a.targeted - b.targeted;
      if (a.rang !== b.rang) return a.rang - b.rang;
      // Pour un cours ciblé (ou complet), on préserve l'ordre pédagogique d'origine des chapitres/sections.
      if (a.targeted === 0) return a.cIdx - b.cIdx || a.sIdx - b.sIdx;
      return b.s - a.s || a.cIdx - b.cIdx || a.sIdx - b.sIdx;
    });

  const limit = k > 0 && Number.isFinite(k) ? k : Infinity;
  const chosen: string[] = [];
  let totalChars = 0;
  for (const item of ranked) {
    if (chosen.length >= limit) break;
    const formatted = `## ${item.titre}\n${item.texte}`;
    if (maxChars !== undefined && chosen.length > 0 && totalChars + formatted.length > maxChars) {
      continue;
    }
    chosen.push(formatted);
    totalChars += formatted.length;
  }
  return chosen;
}

/** Découpe une section très longue en sous-morceaux cohérents (sur les paragraphes) pour éviter toute troncature. */
export function splitSectionIfLarge(section: string, maxChars = 18_000): string[] {
  if (section.length <= maxChars) return [section];
  const lines = section.split('\n');
  const headingMatch = lines[0]?.match(/^##\s+(.+)$/);
  const heading = headingMatch ? headingMatch[1].trim() : '';
  const body = headingMatch ? lines.slice(1).join('\n').trim() : section;
  const blocks = body.split(/\n{2,}/);
  const chunks: string[] = [];
  let current = '';

  const pushChunk = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    if (!heading) {
      chunks.push(clean);
      return;
    }
    const prefix = chunks.length === 0 ? `## ${heading}\n` : `## ${heading} (suite)\n`;
    chunks.push(`${prefix}${clean}`);
  };

  for (const block of blocks) {
    if (block.length > maxChars) {
      if (current) { pushChunk(current); current = ''; }
      for (let i = 0; i < block.length; i += maxChars) {
        pushChunk(block.slice(i, i + maxChars));
      }
      continue;
    }
    const candidate = current ? `${current}\n\n${block}` : block;
    if (candidate.length > maxChars && current) {
      pushChunk(current);
      current = block;
    } else {
      current = candidate;
    }
  }
  if (current) pushChunk(current);
  return chunks.length ? chunks : [section];
}

/** Regroupe les extraits de cours en lots bornés (~18k car./lot) pour générer en plusieurs passes sans perte ni survol. */
export function splitCourseBatches(sections: string[], maxBatchChars = 18_000): string[][] {
  if (sections.length === 0) return [];
  const expanded = sections.flatMap((s) => splitSectionIfLarge(s, maxBatchChars));
  const batches: string[][] = [];
  let cur: string[] = [];
  let curLen = 0;

  for (const sec of expanded) {
    if (cur.length > 0 && curLen + sec.length > maxBatchChars) {
      batches.push(cur);
      cur = [];
      curLen = 0;
    }
    cur.push(sec);
    curLen += sec.length;
  }
  if (cur.length > 0) batches.push(cur);
  return batches;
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

export type PromptPartInfo = {
  index: number;
  total: number;
  coveredTopics?: string[];
};

function withTitleLimit(schema: object): object {
  const s = schema as { properties?: { meta?: { properties?: { titre?: Record<string, unknown> } } } };
  if (!s?.properties?.meta?.properties?.titre) return schema;
  return {
    ...s,
    properties: {
      ...s.properties,
      meta: {
        ...s.properties.meta,
        properties: {
          ...s.properties.meta.properties,
          titre: { ...s.properties.meta.properties.titre, maxLength: MAX_FICHE_TITRE_CHARS },
        },
      },
    },
  };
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
  part?: PromptPartInfo;
}): { system: string; user: string } {
  const format = i.brief.format ?? 'fiche';
  const densite = i.brief.densite ?? 'standard';
  const hasProgramme = Boolean(i.programme?.trim());
  const hasManuals = Boolean(i.referenceLabels?.length || i.referenceSnippets?.length);
  const compareRules = hasProgramme || hasManuals
    ? `
- PROGRAMME & MANUELS DE RÉFÉRENCE :${hasProgramme ? '\n  • Respecte scrupuleusement le programme officiel fourni (hypothèses exactes, grandeurs, unités SI, démonstrations/théorèmes exigibles). N’introduis PAS les notions marquées « HORS PROGRAMME ».' : ''}${hasManuals ? '\n  • Des extraits ou PDF de manuels de référence (Tout-en-un, cours officiel, annales) sont joints : croise-les avec les extraits de cours de l’étudiant pour vérifier les définitions, les unités, corriger les notations imprécises et enrichir les exemples ou démonstrations.' : ''}${i.compareMode ? '\n  • MODE COMPARAISON CRITIQUE ACTIVÉ : si un extrait du cours de l’étudiant omet une hypothèse, une unité ou laisse une imprécision par rapport au manuel ou au programme officiel, corrige-la directement dans la définition, le théorème, la méthode ou la démonstration concernée.' : ''}`
    : '';

  const densityRule =
    format === 'post'
      ? '- Format « post » : pages courtes de 1080×1350.'
      : densite === 'exhaustif'
        ? '- Format « fiche exhaustive A4 » (SANS LIMITE DE PAGES) : couvre l’INTÉGRALITÉ absolue du chapitre et des extraits fournis sans résumer, éluder ni sacrifier aucune notion. Transforme CHAQUE définition, loi/théorème (avec hypothèses exactes), étape de démonstration, formule avec unités et signification des grandeurs, méthode/protocole pas à pas, cas particulier et exemple concret en blocs structurés complets. Produis autant de pages A4 bien structurées que le cours l’exige (6, 10, 15, 20+ pages si nécessaire). Lors d’une retouche de débordement A4, DÉPLACE les derniers blocs sur une page supplémentaire au lieu de supprimer ou abréger du cours.'
        : densite === 'synthese'
          ? '- Format « fiche synthèse A4 » : 1 à 2 pages denses allant droit à l’essentiel (définitions, lois clés, formulaire avec unités, méthode/protocole réflexe).'
          : i.brief.source_cours?.length
            ? '- Format « fiche » (A4) : couvre en profondeur toutes les notions des extraits fournis sans survol superficiel, sur autant de pages A4 que nécessaire.'
            : '- Format « fiche » (A4) : une page dense par idée directrice.';

  const partRule = i.part
    ? `\n- PARTIE ${i.part.index}/${i.part.total} D'UNE FICHE MULTI-PARTIES : traite UNIQUEMENT et EN PROFONDEUR les extraits fournis ci-dessous pour cette partie, sans résumer et sans répéter les thèmes déjà traités dans les parties précédentes${i.part.coveredTopics?.length ? ` (${i.part.coveredTopics.join(', ')})` : ''}.`
    : '';

  const system = `Tu es l'auteur des fiches Séquentia, niveau ${i.brief.niveau} (Physique-Chimie en priorité, ainsi que Mathématiques et Sciences de l'ingénieur en lycée et CPGE).
Tu réponds UNIQUEMENT par un objet JSON conforme au schéma ci-dessous. Aucun texte autour.

RÈGLES
- Identité éditoriale Séquentia : fiches de cours propres et directes façon manuel scientifique (définitions nettes, rappel des lois, formulaire avec grandeurs et unités SI, démonstrations pas-à-pas structurées, étapes à suivre / protocoles / méthodes, exemples d'application, schémas et graphes clairs).
- Interdictions strictes : N'AJOUTE JAMAIS de bloc « piege » ni de bloc « qcm ». Ces deux types de blocs sont exclus des fiches Séquentia.
- Rigueur et intégrité : hypothèses explicites, unités SI exactes et vérifiées (ex. champ électrique en $\\text{V}\\cdot\\text{m}^{-1}$, conductivité molaire en $\\text{S}\\cdot\\text{m}^2\\cdot\\text{mol}^{-1}$), signes et dérivées contrôlés, quantificateurs corrects, orthographe soignée (aucune coquille ni phrase dupliquée).
- Archétypes de mise en page à privilégier selon le sujet :
  • Formule avec légende latérale : sur un bloc "formule" physique/chimique ou formule paramétrée, renseigne "grandeurs": [{"symbole":"$U$","nom":"tension","unite":"V"}] pour afficher chaque variable et son unité SI à droite de l'équation.
  • Comparaison / opposition (2 à 4 colonnes) : utilise "comparaison" dès que le cours oppose des cas ou doctrines (ex. Charge / Décharge, Conductimétrique / pH-métrique, Artiste / Artisan, Déontologique / Conséquentialiste / Minimale).
  • Tableau structuré de référence : utilise "tableau" pour les primitives, valeurs remarquables trigonométriques, nomenclature, groupes caractéristiques, lois de probabilité ou bilans comparatifs.
  • Démonstration justifiée : dans "demonstration", chaque étape comporte l'enchaînement mathématique/physique suivi de sa justification courte (« car… », « d'après… »).
  • Formulaire pur : pour une fiche de révision dense d'équations, privilégie "formulaire" (libellé à gauche, équation à droite).
  • Méthode pas à pas : dans "methode", numérote des étapes directement actionnables (ex. Initialisation / Hérédité / Conclusion, projection d'une force, protocole de titrage).
  • Schémas récurrents : si un schéma vectoriel aide (repère de Frenet, plan incliné projeté, circuit RC, lunette afocale, pile/électrolyse, titrage tangentes/conductimétrie, cercle trigo, aire sous courbe, convexité), produis un tracé "graphe" ou "figure" géométrique sobre et lisible (zéro autocollant, zéro décoration inutile, zéro URL).
- Ne contredis jamais les extraits de cours fournis (sauf erreur manifeste contredite par le manuel de référence et le programme officiel, auquel cas tu rectifies selon le BO) ; si une information manque, omets-la.
- LaTeX entre $...$ ou $$...$$ dans les textes. Dans le JSON, échappe chaque backslash : "\\\\frac{a}{b}".
- formule.latex : LaTeX BRUT, jamais de $ autour. N'ajoute PAS de champ "legende" sur les blocs "formule" (utilise "grandeurs" pour les variables/unités et réserve "legende" aux blocs "graphe", "figure" et "tableau").
- Utilise les macros de la charte (\\R, \\dd, \\e, \\i, \\abs{}, \\inte{a}{b}, \\card…). Pas de \\usepackage, pas de TikZ, pas de \\textbf dans les formules ; équations multilignes en aligned uniquement.
- Titre principal (meta.titre) : concis et percutant, ${MAX_FICHE_TITRE_CHARS} caractères MAXIMUM, en français pur SANS formule mathématique ni LaTeX (aucun $, \\frac, \\vec, ^, _) (doit tenir sur UNE seule ligne centrée en grand format, sans sous-titre collé avec « : »).
- schema_version = "1.1" (ou "1.2" si la fiche contient un bloc graphe) ; meta.statut = "a_verifier" ; meta.format = "${format}".
- Blocs disponibles : "definition", "theoreme" (lois, principes, théorèmes), "demonstration", "methode" (étapes à suivre, protocole), "formule" (latex, grandeurs?:[{symbole, nom, unite?}]), "formulaire" (titre, lignes:[{label, latex}]), "comparaison" (titre, colonnes:[{titre, points}]), "tableau" (titre, entetes, lignes, legende?), "proprietes", "exemple", "question_cours" (question, reponse), "contre_exemple" (propriete, exemple), "algorithme" (titre, code, complexite?), "graphe", "figure".${graphRules(i.brief.schemas)}${compareRules}
${densityRule}${partRule}

CHARTE ÉDITORIALE
${i.charte}

SCHÉMA
${JSON.stringify(withTitleLimit(i.schema))}
`;
  const ex = i.examples.length ? i.examples.map((f) => JSON.stringify(f)).join('\n---\n') : '(aucun exemple disponible)';
  const cs = i.sections.length ? i.sections.join('\n---\n') : '(aucun extrait de cours disponible)';
  const refs = i.refs ? refsToPrompt(i.refs) : '';
  const progPart = i.programme?.trim() ? `\n\nPROGRAMME OFFICIEL & BORNES HORS-PROGRAMME :\n${i.programme.trim()}` : '';
  const docsPart = i.referenceLabels?.length || i.referenceSnippets?.length
    ? `\n\nMANUELS & DOCUMENTS DE RÉFÉRENCE JOINTS (PDF/texte pour comparaison) :\n${(i.referenceLabels ?? []).map((l) => `- ${l}`).join('\n')}${i.referenceSnippets?.length ? `\n\n${i.referenceSnippets.join('\n---\n')}` : ''}`
    : '';
  const partNote = i.part ? `\n\nPORTÉE DE CETTE PASSE : Partie ${i.part.index} sur ${i.part.total}.` : '';
  const user = `EXEMPLES DE FICHES (style à imiter) :\n${ex}\n\n${refs ? `${refs}\n\n` : ''}EXTRAITS DE COURS (source de vérité) :\n${cs}${progPart}${docsPart}${partNote}\n\nBRIEF :\n${JSON.stringify(i.brief)}`;
  return { system, user };
}
