export type ProgramEntry = {
  id: string;
  matiere: 'maths' | 'physique' | 'chimie' | 'si' | 'informatique';
  niveau: 'mpsi';
  titre: string;
  keywords: string[];
  capacites: string[];
  theoremesExigibles: string[];
  horsProgramme: string[];
};

/**
 * Extraits structurés des programmes officiels de MPSI (BO CPGE) :
 * attentes exactes, démonstrations exigibles et bornes strictes (hors-programme).
 */
export const MPSI_PROGRAMME: ProgramEntry[] = [
  // ───────── MATHÉMATIQUES MPSI ─────────
  {
    id: 'mpsi-maths-logique',
    matiere: 'maths',
    niveau: 'mpsi',
    titre: 'Raisonnement, ensembles, applications et relations',
    keywords: ['logique', 'quantificateur', 'recurrence', 'ensemble', 'application', 'injection', 'surjection', 'bijection', 'equivalence', 'ordre'],
    capacites: [
      'Manier les quantificateurs ∀, ∃, leur négation et la rédaction par analyse-synthèse.',
      'Maîtriser injectivité, surjectivité, bijectivité, image directe et image réciproque.',
      'Manipuler relations d’équivalence (classes d’équivalence) et relations d’ordre.',
    ],
    theoremesExigibles: [
      'Caractérisation d’une bijection via l’existence d’une application réciproque et composition de deux bijections.',
    ],
    horsProgramme: [
      'Théorie axiomatique des ensembles (ZFC), ordinaux et cardinaux infinis (théorème de Cantor-Bernstein hors programme).',
    ],
  },
  {
    id: 'mpsi-maths-complexes',
    matiere: 'maths',
    niveau: 'mpsi',
    titre: 'Nombres complexes et trigonométrie',
    keywords: ['complexe', 'module', 'argument', 'moivre', 'euler', 'racine', 'unite', 'similitude', 'trigonometrie'],
    capacites: [
      'Linéariser et développer via formules d’Euler et de Moivre.',
      'Résoudre z^n = a et caractériser les racines n-ièmes de l’unité.',
      'Interpréter géométriquement |z - a|, arg((c-a)/(b-a)), translations, homothéties et rotations.',
    ],
    theoremesExigibles: [
      'Inégalité triangulaire et cas d’égalité dans C.',
      'Somme des racines n-ièmes de l’unité et factorisation de z^n - 1.',
    ],
    horsProgramme: [
      'Étude générale des similitudes indirectes complexes ou géométrie projective.',
    ],
  },
  {
    id: 'mpsi-maths-equadiff',
    matiere: 'maths',
    niveau: 'mpsi',
    titre: 'Primitives et équations différentielles linéaires',
    keywords: ['primitive', 'integral', 'equation', 'differentielle', 'edl', 'cauchy', 'variation', 'constante', 'ipp', 'changement'],
    capacites: [
      'Intégration par parties et changement de variable sur un intervalle.',
      'Résolution complète des EDL d’ordre 1 : y’ + a(x)y = b(x) avec raccord éventuel.',
      'Résolution des EDL d’ordre 2 à coefficients constants : y’’ + ay’ + by = f(x) (second membre exponentiel-polynôme).',
    ],
    theoremesExigibles: [
      'Théorème de structure des solutions d’une EDL et existence/unicité pour le problème de Cauchy en ordre 1 et ordre 2 à coefficients constants.',
    ],
    horsProgramme: [
      'Théorème de Cauchy-Lipschitz non linéaire ou général d’ordre 2 à coefficients non constants.',
    ],
  },
  {
    id: 'mpsi-maths-suites',
    matiere: 'maths',
    niveau: 'mpsi',
    titre: 'Nombres réels et suites numériques',
    keywords: ['reel', 'borne', 'superieure', 'suite', 'convergence', 'monotone', 'adjacente', 'bolzano', 'weierstrass', 'cauchy', 'recurrente', 'negligeable', 'equivalent'],
    capacites: [
      'Utiliser la propriété de la borne supérieure dans R et la caractérisation séquentielle.',
      'Étudier des suites récurrentes u_{n+1} = f(u_n) et des suites récurrentes linéaires d’ordre 2.',
      'Manipuler o, O et ~ sur les suites (compatibilité produit/quotient, interdiction de sommer sans précaution).',
    ],
    theoremesExigibles: [
      'Théorème de la limite monotone et théorème des suites adjacentes.',
      'Théorème de Bolzano-Weierstrass (toute suite réelle bornée admet une sous-suite convergente).',
    ],
    horsProgramme: [
      'Suites de Cauchy dans R en tant que critère abstrait (la complétude s’exprime via la borne supérieure et Bolzano-Weierstrass ; critères de Cauchy vus en MP).',
    ],
  },
  {
    id: 'mpsi-maths-continuite',
    matiere: 'maths',
    niveau: 'mpsi',
    titre: 'Limites et continuité des fonctions',
    keywords: ['limite', 'continuite', 'tvi', 'intermediaire', 'segment', 'borne', 'bijection', 'uniforme', 'heine'],
    capacites: [
      'Caractériser limite et continuité avec ε-η et séquentiellement.',
      'Prolonger par continuité et étudier la continuité uniforme sur un intervalle.',
      'Appliquer TVI et théorème de la bijection monotone avec précision sur les bornes.',
    ],
    theoremesExigibles: [
      'Théorème des valeurs intermédiaires (TVI) et corollaire de la bijection continue strictement monotone.',
      'Théorème des bornes atteintes (image continue d’un segment [a, b] est un segment).',
      'Théorème de Heine (continuité sur un segment implique continuité uniforme — admis ou démontré selon contexte).',
    ],
    horsProgramme: [
      'Topologie générale des espaces métriques ou normés (étudiée en MP/MPI).',
    ],
  },
  {
    id: 'mpsi-maths-derivabilite-dl',
    matiere: 'maths',
    niveau: 'mpsi',
    titre: 'Dérivabilité, formule de Taylor et développements limités',
    keywords: ['derivee', 'rolle', 'accroissements', 'finis', 'taf', 'taylor', 'young', 'developpement', 'limite', 'dl', 'convexe', 'convexite', 'jensen'],
    capacites: [
      'Maîtriser les opérations sur les DL (somme, produit, quotient, composition, intégration).',
      'Calculer des limites, positions relatives et asymptotes à l’aide de DL.',
      'Exploiter la convexité (inégalité de Jensen, cordes, dérivée seconde).',
    ],
    theoremesExigibles: [
      'Théorème de Rolle et théorème des accroissements finis (TAF) avec démonstration.',
      'Formule de Taylor-Young (avec reste en o((x-a)^n)) et inégalité de Taylor-Lagrange.',
      'Théorème de la limite de la dérivée (prolongement C^1).',
    ],
    horsProgramme: [
      'Fonctions holomorphes / développements en séries entières (vus en spé MP).',
    ],
  },
  {
    id: 'mpsi-maths-arithmetique',
    matiere: 'maths',
    niveau: 'mpsi',
    titre: 'Arithmétique dans Z et structures algébriques',
    keywords: ['arithmetique', 'euclide', 'pgcd', 'ppcm', 'bezout', 'gauss', 'premier', 'congruence', 'fermat', 'groupe', 'anneau', 'corps', 'lagrange'],
    capacites: [
      'Résoudre des équations diophantiennes ax + by = c et des systèmes de congruences.',
      'Manipuler sous-groupes, morphismes de groupes, sous-groupes de Z, groupes symétriques S_n (cycles, transpositions, signature).',
      'Utiliser les propriétés de base des anneaux (Z/nZ) et corps.',
    ],
    theoremesExigibles: [
      'Théorème de Bézout et lemme de Gauss, décomposition en facteurs premiers.',
      'Petit théorème de Fermat ; dans S_n, décomposition en produit de cycles à supports disjoints.',
    ],
    horsProgramme: [
      'Théorème chinois dans sa forme abstraite d’idéaux comaximaux (les idéaux généraux et anneaux principaux sont vus en MP).',
    ],
  },
  {
    id: 'mpsi-maths-polynomes',
    matiere: 'maths',
    niveau: 'mpsi',
    titre: 'Polynômes et fractions rationnelles',
    keywords: ['polynome', 'division', 'euclidienne', 'racine', 'multiplicite', 'alembert', 'gauss', 'irreductible', 'lagrange', 'fraction', 'rationnelle', 'elements', 'simples'],
    capacites: [
      'Utiliser la division euclidienne dans K[X], l’ordre de multiplicité via les dérivées successives.',
      'Factoriser dans C[X] et dans R[X] ; relier coefficients et racines.',
      'Décomposer en éléments simples sur C et R (pôles simples et doubles).',
    ],
    theoremesExigibles: [
      'Division euclidienne dans K[X], théorème de d’Alembert-Gauss (admis).',
      'Caractérisation des polynômes irréductibles de C[X] et R[X].',
    ],
    horsProgramme: [
      'Polynômes à plusieurs variables, résultants et théorie de Galois.',
    ],
  },
  {
    id: 'mpsi-maths-algebre-lineaire',
    matiere: 'maths',
    niveau: 'mpsi',
    titre: 'Espaces vectoriels, dimension finie, matrices et déterminants',
    keywords: ['espace', 'vectoriel', 'famille', 'libre', 'generatrice', 'base', 'dimension', 'rang', 'application', 'lineaire', 'noyau', 'image', 'matrice', 'passage', 'determinant', 'cramer', 'pivot'],
    capacites: [
      'Montrer qu’une famille est libre/génératrice/base ; utiliser le théorème de la base incomplète.',
      'Appliquer le théorème du rang, manipuler projecteurs et symétries.',
      'Effectuer changements de base (P^{-1}AP), calculer rang et inversibilité par pivot de Gauss.',
      'Calculer des déterminants (développement, opérations élémentaires, Vandermonde).',
    ],
    theoremesExigibles: [
      'Théorème du rang (dim E = dim Ker u + rg u) avec démonstration.',
      'Équivalence des caractérisations d’un isomorphisme en dimension finie égale.',
      'Caractérisation de l’inversibilité par det(A) ≠ 0 et det(AB) = det(A)det(B).',
    ],
    horsProgramme: [
      'Réduction des endomorphismes (valeurs propres, diagonalisation, trigonalisation, Cayley-Hamilton sont au programme de MP, hors programme MPSI).',
    ],
  },
  {
    id: 'mpsi-maths-euclidien',
    matiere: 'maths',
    niveau: 'mpsi',
    titre: 'Espaces préhilbertiens réels et espaces euclidiens',
    keywords: ['produit', 'scalaire', 'prehilbertien', 'euclidien', 'cauchy', 'schwarz', 'orthogonal', 'gram', 'schmidt', 'projection', 'isometrie', 'orthogonale'],
    capacites: [
      'Appliquer Cauchy-Schwarz et Minkowski, manipuler identités de polarisation.',
      'Construire une base orthonormée par le procédé de Gram-Schmidt.',
      'Calculer le projeté orthogonal et la distance à un sous-espace vectoriel.',
    ],
    theoremesExigibles: [
      'Inégalité de Cauchy-Schwarz et cas d’égalité (avec démonstration).',
      'Théorème de projection orthogonale sur un sous-espace de dimension finie.',
    ],
    horsProgramme: [
      'Espaces hermitiens complexes et théorème spectral (réduction des endomorphismes symétriques, au programme de MP).',
    ],
  },
  {
    id: 'mpsi-maths-integration-series',
    matiere: 'maths',
    niveau: 'mpsi',
    titre: 'Intégration sur un segment et séries numériques',
    keywords: ['integration', 'integrale', 'riemann', 'somme', 'taylor', 'reste', 'serie', 'numerique', 'convergence', 'absolue', 'riemann', 'comparaison'],
    capacites: [
      'Manipuler sommes de Riemann pour calculer des limites.',
      'Utiliser Taylor avec reste intégral.',
      'Déterminer la nature d’une série numérique (termes positifs, comparaison série-intégrale, convergence absolue).',
    ],
    theoremesExigibles: [
      'Formule de Taylor avec reste intégral (par récurrence et IPP).',
      'Convergence des séries de Riemann ∑ 1/n^α et lien convergence absolue ⇒ convergence.',
    ],
    horsProgramme: [
      'Intégrales généralisées sur un intervalle quelconque et séries de fonctions / séries entières (programme de MP).',
    ],
  },
  {
    id: 'mpsi-maths-probas',
    matiere: 'maths',
    niveau: 'mpsi',
    titre: 'Dénombrement et probabilités sur un univers fini',
    keywords: ['denombrement', 'combinaison', 'probabilite', 'conditionnelle', 'bayes', 'independance', 'variable', 'aleatoire', 'esperance', 'variance', 'binomiale', 'bernoulli', 'markov', 'bienayme', 'tchebychev'],
    capacites: [
      'Compter avec bijections, formules de Pascal et Vandermonde, binôme de Newton.',
      'Appliquer probabilités totales, formule de Bayes et indépendance mutuelle vs deux à deux.',
      'Calculer E(X), V(X), Cov(X,Y) et majorer avec Markov / Bienaymé-Tchebychev.',
    ],
    theoremesExigibles: [
      'Formule des probabilités composées, probabilités totales et formule de Bayes.',
      'Linéarité de l’espérance, formule de Koenig-Huygens, inégalités de Markov et Bienaymé-Tchebychev.',
    ],
    horsProgramme: [
      'Univers infini dénombrable (loi géométrique, loi de Poisson) et variables aléatoires à densité (programme de MP).',
    ],
  },

  // ───────── PHYSIQUE MPSI ─────────
  {
    id: 'mpsi-phys-optique',
    matiere: 'physique',
    niveau: 'mpsi',
    titre: 'Optique géométrique',
    keywords: ['optique', 'descartes', 'refraction', 'reflexion', 'lentille', 'miroir', 'gauss', 'conjugaison', 'grandissement', 'oeil', 'appareil'],
    capacites: [
      'Appliquer les lois de Snell-Descartes et la condition de réflexion totale.',
      'Tracer des rayons à travers une lentille mince convergente/divergente ou un miroir sphérique dans les conditions de Gauss.',
      'Appliquer les relations de conjugaison et grandissement de Descartes et Newton.',
    ],
    theoremesExigibles: [
      'Conditions de stigmatisme approché de Gauss ; formules de conjugaison des lentilles minces.',
    ],
    horsProgramme: [
      'Optique ondulatoire (interférences, diffraction quantitative, réseau — vus en MP).',
    ],
  },
  {
    id: 'mpsi-phys-elec',
    matiere: 'physique',
    niveau: 'mpsi',
    titre: 'Signaux, circuits linéaires, RSF et filtrage',
    keywords: ['circuit', 'kirchhoff', 'rc', 'rl', 'rlc', 'oscillateur', 'regime', 'sinusoidal', 'force', 'rsf', 'impedance', 'resonance', 'filtre', 'bode', 'passe-bas', 'passe-bande'],
    capacites: [
      'Établir et résoudre l’équation différentielle d’un circuit du 1er ou 2e ordre (régimes libre et forcé, facteur de qualité Q).',
      'Passer en notation complexe en RSF, tracer les diagrammes de Bode asymptotiques.',
      'Identifier la nature et la fréquence de coupure d’un filtre linéaire et l’action sur un signal périodique.',
    ],
    theoremesExigibles: [
      'Lois de Kirchhoff, pont diviseur, théorème de Millman / Superposition en linéaire.',
      'Condition et bande passante de résonance en intensité et en tension pour le RLC série.',
    ],
    horsProgramme: [
      'Transformée de Laplace formelle en physique (réservée à la SI) et quadripoles avancés.',
    ],
  },
  {
    id: 'mpsi-phys-meca',
    matiere: 'physique',
    niveau: 'mpsi',
    titre: 'Mécanique du point, énergie, moment cinétique et forces centrales',
    keywords: ['mecanique', 'pfd', 'newton', 'cinematique', 'referentiel', 'energie', 'cinetique', 'potentielle', 'moment', 'cinetique', 'kepler', 'force', 'centrale', 'satellite', 'coriolis'],
    capacites: [
      'Exprimer position, vitesse, accélération en coordonnées cartésiennes, cylindriques et sphériques.',
      'Utiliser PFD, théorème de l’énergie mécanique et portraits de phase (positions d’équilibre et stabilité).',
      'Appliquer le théorème du moment cinétique ; étudier un mouvement à force centrale newtonienne (lois de Kepler, énergie potentielle effective).',
    ],
    theoremesExigibles: [
      'Conservation du moment cinétique et loi des aires pour un mouvement à force centrale.',
      'Trois lois de Kepler et expression de l’énergie mécanique sur une orbite circulaire ou elliptique.',
    ],
    horsProgramme: [
      'Mécanique analytique (Lagrangien / Hamiltonien) et mécanique du solide en rotation quelconque (axe non fixe — vu en MP).',
    ],
  },
  {
    id: 'mpsi-phys-thermo',
    matiere: 'physique',
    niveau: 'mpsi',
    titre: 'Thermodynamique : 1er & 2e principes, machines et corps pur',
    keywords: ['thermodynamique', 'gaz', 'parfait', 'premier', 'principe', 'enthalpie', 'second', 'entropie', 'carnot', 'machine', 'rendement', 'corps', 'pur', 'clapeyron', 'transition'],
    capacites: [
      'Calculer travail W, transfert thermique Q, ΔU et ΔH pour un gaz parfait ou une phase condensée.',
      'Établir un bilan entropique ΔS = S_ech + S_cree et discuter réversibilité.',
      'Calculer le rendement/efficacité d’une machine thermique ditherme (théorème de Carnot) et lire un diagramme P-v avec titre massique en vapeur.',
    ],
    theoremesExigibles: [
      'Relations de Mayer et lois de Laplace (PV^γ = cte) pour une transformation adiabatique réversible d’un GP à γ constant.',
      'Inégalité de Clausius et rendement maximal de Carnot 1 - T_F / T_C.',
    ],
    horsProgramme: [
      'Potentiels thermodynamiques F et G, identités de Maxwell et thermodynamique statistique (programme de spé).',
    ],
  },
  {
    id: 'mpsi-phys-induction',
    matiere: 'physique',
    niveau: 'mpsi',
    titre: 'Induction électromagnétique et forces de Laplace',
    keywords: ['induction', 'faraday', 'lenz', 'flux', 'laplace', 'rails', 'auto-induction', 'mutuelle', 'electromoteur', 'lorentz'],
    capacites: [
      'Calculer un champ magnétique simple, une force de Laplace et une f.é.m. induite par loi de Faraday.',
      'Coupler équations électrique et mécanique (rails de Laplace, haut-parleur, conversion électromécanique).',
    ],
    theoremesExigibles: [
      'Loi de Faraday e = -dΦ/dt et loi de modération de Lenz.',
    ],
    horsProgramme: [
      'Équations de Maxwell locales complètes, ondes électromagnétiques et rayonnement (programme de MP).',
    ],
  },

  // ───────── CHIMIE MPSI ─────────
  {
    id: 'mpsi-chimie-cinetique',
    matiere: 'chimie',
    niveau: 'mpsi',
    titre: 'Cinétique chimique et mécanismes réactionnels',
    keywords: ['cinetique', 'vitesse', 'ordre', 'demi-reaction', 'arrhenius', 'aeqs', 'mecanisme', 'catalyse', 'degenerescence'],
    capacites: [
      'Déterminer un ordre partiel/global (méthode intégrale, temps de demi-réaction, dégénérescence de l’ordre).',
      'Appliquer la loi d’Arrhenius et l’approximation des états quasi-stationnaires (AEQS) sur un mécanisme simple.',
    ],
    theoremesExigibles: [
      'Lois intégrées d’ordres 0, 1 et 2 et expression de t_{1/2} associée.',
    ],
    horsProgramme: [
      'Théorie cinétique des collisions détaillée et cinétique électrochimique (courbes i-E vues en spé).',
    ],
  },
  {
    id: 'mpsi-chimie-architecture',
    matiere: 'chimie',
    niveau: 'mpsi',
    titre: 'Architecture de la matière et cristallographie',
    keywords: ['atome', 'quantique', 'configuration', 'klechkowski', 'lewis', 'vsepr', 'geometrie', 'cristal', 'maille', 'compacite', 'cfc', 'cc'],
    capacites: [
      'Établir configuration électronique (règle de Klechkowski, exceptions Cr/Cu), schéma de Lewis et géométrie VSEPR.',
      'Calculer multiplicité Z, coordinence, compacité et masse volumique dans les mailles cubique simple, CC et CFC.',
    ],
    theoremesExigibles: [
      'Compacité maximale π√2/6 ≈ 0,74 pour le réseau CFC (empilement compact).',
    ],
    horsProgramme: [
      'Théorie quantitative des orbitales moléculaires (diagrammes d’OM de molécules diatomiques complexes vus selon options/spé).',
    ],
  },
  {
    id: 'mpsi-chimie-solutions',
    matiere: 'chimie',
    niveau: 'mpsi',
    titre: 'Équilibres en solution aqueuse et diagrammes E-pH',
    keywords: ['solution', 'acide', 'base', 'ph', 'pka', 'tampon', 'titrage', 'precipitation', 'ks', 'oxydoreduction', 'nernst', 'potentiel', 'pourbaix', 'eph'],
    capacites: [
      'Prévoir une réaction acido-basique, de précipitation ou d’oxydo-réduction (RP prépondérante) et calculer le pH ou la solubilité.',
      'Utiliser la formule de Nernst et construire/lire un diagramme potentiel-pH (domaines d’immunité, corrosion, dismutation).',
    ],
    theoremesExigibles: [
      'Relation de Henderson-Hasselbalch pH = pKa + log([A-]/[AH]) et formule de Nernst.',
    ],
    horsProgramme: [
      'Thermochimie avancée des électrolytes non idéaux (coefficients d’activité Debye-Hückel).',
    ],
  },

  // ───────── SCIENCES DE L'INGÉNIEUR MPSI ─────────
  {
    id: 'mpsi-si-slci',
    matiere: 'si',
    niveau: 'mpsi',
    titre: 'Systèmes Linéaires Continus Invariants (SLCI) et asservissements',
    keywords: ['slci', 'laplace', 'transfert', 'ftbo', 'ftbf', 'black', 'bode', 'nyquist', 'stabilite', 'precision', 'rapidite', 'pid', 'ordre'],
    capacites: [
      'Passer du domaine temporel au domaine de Laplace, simplifier un schéma-bloc (formule de Black).',
      'Identifier réponses indicielle et fréquentielle des systèmes du 1er et 2e ordre, tracer Bode.',
      'Évaluer stabilité (marges de gain/phase) et précision (erreur statique/de traînage, théorème de la valeur finale).',
    ],
    theoremesExigibles: [
      'Théorèmes de la valeur initiale et de la valeur finale, formule de Black FTBF = H/(1 + H·R).',
    ],
    horsProgramme: [
      'Synthèse optimale de correcteurs numériques discrets (transformée en z avancée).',
    ],
  },
];

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Sélectionne automatiquement les chapitres officiels de MPSI pertinents pour un sujet/chapitre donné. */
export function matchProgramEntries(matiere: string, niveau: string, query: string, limit = 2): ProgramEntry[] {
  if (niveau !== 'mpsi') return [];
  const pool = MPSI_PROGRAMME.filter((p) => p.matiere === matiere);
  if (!pool.length) return [];
  const words = [...new Set(norm(query).match(/[a-z0-9]{3,}/g) ?? [])];
  if (!words.length) return pool.slice(0, limit);

  return pool
    .map((entry) => {
      const hay = norm(`${entry.titre} ${entry.keywords.join(' ')} ${entry.capacites.join(' ')}`);
      const pts = words.reduce((acc, w) => acc + (hay.includes(w) ? (entry.keywords.some((k) => norm(k).includes(w)) ? 3 : 1) : 0), 0);
      return { entry, pts };
    })
    .filter((x) => x.pts > 0)
    .sort((a, b) => b.pts - a.pts)
    .slice(0, limit)
    .map((x) => x.entry);
}

/** Met en forme les attentes et bornes hors-programme pour le prompt Gemini. */
export function formatProgramContext(entries: ProgramEntry[]): string {
  if (!entries.length) return '';
  return entries
    .map((e) => [
      `### Programme officiel MPSI — ${e.titre}`,
      `Capacités attendues :\n- ${e.capacites.join('\n- ')}`,
      `Théorèmes / démonstrations exigibles :\n- ${e.theoremesExigibles.join('\n- ')}`,
      `Bornes strictes (HORS PROGRAMME MPSI) :\n- ${e.horsProgramme.join('\n- ')}`,
    ].join('\n'))
    .join('\n\n');
}
