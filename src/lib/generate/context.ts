import type { Brief, Fiche, Statut } from '../types';
import { stripRendu } from '../figures/rendu';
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

export const CIRCUIT_EXEMPLE = '{"type":"circuit","legende":"Circuit RC série","elements":[{"id":"e","comp":"source_tension","a":"M1","b":"A","dir":"haut","label":"e(t)"},{"id":"R","comp":"resistance","a":"A","b":"B","dir":"droite","label":"R"},{"id":"C","comp":"condensateur","a":"B","b":"M2","dir":"bas","label":"C"},{"id":"w","comp":"fil","a":"M2","b":"M1","dir":"gauche"}],"masse":["M1"],"fleches":[{"type":"tension","element":"C","label":"u_C"},{"type":"courant","element":"R","label":"i"}]}';
export const SYSML_EXEMPLE = '{"type":"sysml","diagramme":"bdd","legende":"Décomposition du portail","noeuds":[{"id":"sys","genre":"bloc","nom":"Portail","compartiments":[{"titre":"values","lignes":["masse : kg"]}]},{"id":"mot","genre":"bloc","nom":"Motoréducteur"},{"id":"cmd","genre":"bloc","nom":"Commande"}],"liens":[{"de":"sys","vers":"mot","genre":"composition","mult_vers":"1"},{"de":"sys","vers":"cmd","genre":"composition","mult_vers":"1"}]}';

/** Schémas électriques et SysML : Gemini DÉCRIT (netlist, nœuds et liens), le code calcule la mise en page et refuse l'incohérent. */
const FIGURES_RULES = `
- Schémas électriques : bloc "circuit". Tu décris une NETLIST orientée, jamais des coordonnées : le code calcule la mise en page et refuse toute incohérence.
  Un « nœud » est un POINT du schéma (un coin, une jonction) ; deux points de même potentiel se relient par un composant "fil". Un circuit est une boucle fermée : chaque nœud touche au moins 2 éléments (sauf les « bornes » ouvertes).
  elements : [{id (unique), comp, a, b, dir, label?, valeur?}] ; dir = direction de a vers b : droite, gauche, haut ou bas. Toute boucle doit se refermer (autant de droite que de gauche, autant de haut que de bas) ; une branche en dérivation = un fil vertical qui descend, un composant, un fil qui revient.
  comp : resistance, condensateur, bobine, source_tension (la borne + est b), source_courant (la flèche va de a vers b), source_alternative, diode (anode a, cathode b), diode_zener, led, interrupteur, voltmetre, amperemetre, lampe, moteur, fil.
  Ampli-op : {id, comp:"ampli_op", inv, noninv, sortie} (entrées à gauche, « − » en haut, sortie à droite ; "retourne":true échange « + » et « − »). Les nœuds inv et noninv sont à l'entrée : pour brancher un fil qui monte ou descend, ajoute un "fil" vertical.
  label = nom en LaTeX simple SANS $ (R_1, C, e(t), u_C) ; valeur = valeur avec unité (10\\\\,k\\\\Omega).
  Recettes (le code refuse un schéma qui se croise, se superpose ou ne se referme pas) :
  · dérivation : nœud haut, fil vers la droite, composant vers le bas, fil de retour vers la gauche jusqu'au rail du bas ; relie le nœud du bas au rail par un "fil".
  · un composant ne doit jamais passer sur un nœud non relié (ex. une entrée d'ampli-op) : fais partir le composant par un "fil" latéral, puis vers le bas.
  · ampli-op inverseur : "−" en haut (défaut) ; non inverseur : "retourne":true (« + » en haut) pour que la source et la masse ne se croisent pas. Contre-réaction : fil depuis inv vers le haut (ou le bas si retourne), résistance horizontale, fil vers la sortie.
  · pour écarter deux parties qui ne sont pas reliées (ex. source à l'extérieur d'un pont), "placement":[{noeud, relation, de}] avec relation = gauche_de | droite_de | au_dessus_de | au_dessous_de | aligne_h | aligne_v : aucun lien électrique, mise en page seulement.
  masse : [nœuds à la masse] (en bas du circuit : aucun élément ne doit en partir vers le bas) ; bornes : [nœuds ouverts, ex. la sortie] ; etiquettes : {nœud: texte}.
  fleches : [{type:"tension"|"courant", element:id, label, sens?}] : tension : flèche pointant vers la borne a (convention récepteur) ou "sens":"b" ; courant : de a vers b par défaut.
  Au plus 26 éléments ; une légende toujours renseignée. Exemple : ${CIRCUIT_EXEMPLE}
- Schémas SysML : bloc "sysml", champ diagramme = bdd | ibd | exigences | cas_utilisation | etats | sequence. Tu décris noeuds et liens, jamais de positions : la mise en page est automatique.
  noeuds [{id, genre, nom, …}] : bdd → "bloc" (compartiments:[{titre:"values"|"operations"|"parts", lignes:[…]}], stereotype? ) ou "acteur" ; ibd → "partie" (nom « moteur : MoteurCC ») + cadre:"bloc englobant" ; exigences → "exigence" (nom, ref, texte), "bloc", "test" ; cas_utilisation → "acteur", "cas" + cadre:"système" ; etats → "initial", "etat" (compartiments lignes « entry / … »), "final".
  liens [{de, vers, genre, nom?, mult_de?, mult_vers?}] : bdd → composition (de = le tout), agregation, association, generalisation (de = spécifique, vers = général), dependance ; ibd → connecteur (fleche:true pour un flux, nom = le flux) ; exigences → contient, derive (de la dérivée vers la source), satisfait (du bloc vers l'exigence), raffine, verifie (du test vers l'exigence) ; cas_utilisation → association, inclusion, extension, generalisation ; etats → transition (nom = « événement [garde] / action »).
  sequence : participants [{id, nom}] et messages [{de, vers, texte, genre?: synchrone|asynchrone|retour}] dans l'ordre chronologique (de = vers pour un message à soi-même).
  Reste sobre : 14 nœuds, 26 liens, 6 participants, 16 messages au plus ; une légende toujours renseignée. Exemple : ${SYSML_EXEMPLE}
- Tous les blocs de figure acceptent "largeur" (30 à 100, en % de la largeur de la page ; par défaut la taille naturelle). N'écris JAMAIS le champ "rendu" : il est produit par le code.`;

/** Consignes sur les figures : Gemini DÉCRIT (données), le code dessine. `figures` : le rendu Python (matplotlib, Graphviz) est disponible. */
export function graphRules(mode: 'auto' | 'oui' | 'non' | undefined, figures = false): string {
  if (mode === 'non') return "\n- N'ajoute aucun bloc « graphe », « circuit », « sysml » ni « figure »";
  return `
- Graphes : quand un repère aide (fonctions, suites, tangentes, aires, comparaison de courbes), ajoute un bloc "graphe". Tu DÉCRIS le graphe, tu ne le dessines pas : axes {x:{min,max,pas?,label?}, y:{…}}, courbes [{expr, domaine?, label?, style?}], points, droites ({x:…} ou {y:…} pour une asymptote), zones {haut, bas, de, a}.
  expr : variable x seule ; opérateurs + - * / ^ ; multiplication TOUJOURS explicite (2*x, jamais 2x) ; fonctions sin cos tan asin acos atan sinh cosh tanh exp ln log sqrt abs ; constantes pi et e.
  Choisis des bornes qui montrent tous les éléments importants, 1 à 3 courbes, une légende toujours renseignée.${mode === 'oui' ? '\n  Ajoute au moins un graphe dès que le sujet s’y prête.' : ''}
  Exemple : ${GRAPH_EXEMPLE}${figures ? FIGURES_RULES : ''}`;
}

/** Règles du mode exhaustif : couvrir TOUT le cours fourni, sans rien inventer. Vérifié par le code (coverage.ts). */
export const EXHAUSTIF_RULES = `
MODE EXHAUSTIF (demandé) :
- La fiche couvre TOUT le contenu des extraits de cours : chaque définition, théorème, propriété, formule, méthode, exemple et piège qui s'y trouve a son bloc. N'omets rien et ne réduis pas à une phrase une notion que le cours détaille.
- Tu disposes de 8 pages au plus : une idée directrice par page, autant de blocs que nécessaire ; ne condense pas pour tenir sur une seule page.
- Chaque théorème dont le cours donne la démonstration est suivi d'un bloc "demonstration" ; chaque méthode du cours a son bloc "methode" ; garde les exemples du cours.
- Exhaustif ne veut pas dire inventé : tout ce qui n'est pas dans les extraits reste hors de la fiche.
- Le code contrôle la couverture : chaque section des extraits doit se retrouver dans la fiche. Quand il signale des sections manquantes, AJOUTE les blocs correspondants et conserve tout le reste.
`;

export function buildPrompt(i: { charte: string; schema: object; examples: Fiche[]; sections: string[]; brief: Brief; refs?: RefSet; figures?: boolean }): { system: string; user: string } {
  const format = i.brief.format ?? 'fiche';
  const system = `Tu es l'auteur des fiches Séquentia, niveau ${i.brief.niveau} (classes préparatoires et lycée).
Tu réponds UNIQUEMENT par un objet JSON conforme au schéma ci-dessous. Aucun texte autour.

RÈGLES
- Rigueur : hypothèses explicites, quantificateurs corrects, aucune affirmation non justifiée.
- Ne contredis jamais les extraits de cours fournis ; si une information manque, omets-la.
- LaTeX entre $...$ ou $$...$$ dans les textes. Dans le JSON, échappe chaque backslash : "\\\\frac{a}{b}".
- formule.latex : LaTeX BRUT, jamais de $ autour.
- Utilise les macros de la charte (\\R, \\dd, \\e, \\i, \\abs{}, \\inte{a}{b}, \\card…). Pas de \\usepackage, pas de TikZ, pas de \\textbf dans les formules ; équations multilignes en aligned uniquement.
- schema_version = "1.1" ("1.2" si la fiche contient un bloc graphe, "1.3" si elle contient un bloc circuit ou sysml) ; meta.statut = "a_verifier" ; meta.format = "${format}".${graphRules(i.brief.schemas, i.figures)}
- ${i.brief.exhaustif ? 'Format « fiche » (A4) : pages denses, voir le mode exhaustif ci-dessous. Format « post » : pages courtes de 1080×1350, aussi nombreuses que nécessaire.' : 'Format « fiche » (A4) : une page dense par idée directrice. Format « post » : pages courtes de 1080×1350.'}${i.brief.exhaustif ? EXHAUSTIF_RULES : ''}

CHARTE ÉDITORIALE
${i.charte}

SCHÉMA
${JSON.stringify(i.schema)}
`;
  const ex = i.examples.length ? i.examples.map((f) => JSON.stringify(stripRendu(f))).join('\n---\n') : '(aucun exemple disponible)';
  const cs = i.sections.length ? i.sections.join('\n---\n') : '(aucun extrait de cours disponible)';
  const refs = i.refs ? refsToPrompt(i.refs) : '';
  const user = `EXEMPLES DE FICHES (style à imiter) :\n${ex}\n\n${refs ? `${refs}\n\n` : ''}EXTRAITS DE COURS (source de vérité) :\n${cs}\n\nBRIEF :\n${JSON.stringify(i.brief)}`;
  return { system, user };
}
