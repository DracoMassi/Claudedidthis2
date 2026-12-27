import type { ProgramEntry } from './programmes';

/**
 * Extraits structurés des programmes officiels de PCSI (BO CPGE 2021) :
 * attentes exactes, théorèmes exigibles et bornes strictes (hors-programme).
 */
export const PCSI_PROGRAMME: ProgramEntry[] = [
  // ───────── MATHÉMATIQUES PCSI ─────────
  {
    id: 'pcsi-maths-logique-complexes',
    matiere: 'maths',
    niveau: 'pcsi',
    titre: 'Logique, calculs algébriques, complexes et trigonométrie',
    keywords: ['logique', 'quantificateur', 'recurrence', 'somme', 'produit', 'binome', 'complexe', 'module', 'argument', 'euler', 'moivre', 'racine', 'unite', 'trigonometrie'],
    capacites: [
      'Rédiger avec rigueur (quantificateurs, récurrence, analyse-synthèse) et manipuler sommes/produits (télescopage, Newton).',
      'Maîtriser forme algébrique, trigonométrique et exponentielle des complexes, racines n-ièmes de l’unité et interprétations géométriques.',
    ],
    theoremesExigibles: [
      'Inégalité triangulaire et cas d’égalité dans C ; formules d’Euler et de Moivre.',
    ],
    horsProgramme: [
      'Théorie axiomatique des ensembles (ZFC), géométrie projective et similitudes indirectes générales.',
    ],
  },
  {
    id: 'pcsi-maths-analyse-fonctions-edl',
    matiere: 'maths',
    niveau: 'pcsi',
    titre: 'Fonctions usuelles, primitives et équations différentielles linéaires',
    keywords: ['fonction', 'usuelle', 'exponentielle', 'logarithme', 'arcsin', 'arccos', 'arctan', 'hyperbolique', 'primitive', 'ipp', 'changement', 'variable', 'equation', 'differentielle', 'edl', 'cauchy', 'variation', 'constante'],
    capacites: [
      'Étudier les fonctions usuelles (exp, ln, x^α, sh, ch, th, arcsin, arccos, arctan) et calculer des primitives (IPP, changement de variable).',
      'Résoudre les EDL d’ordre 1 et d’ordre 2 à coefficients constants (second membre exponentiel-polynôme ou trigonométrique).',
    ],
    theoremesExigibles: [
      'Structure de l’ensemble des solutions d’une EDL et théorème de Cauchy (unicité avec conditions initiales).',
    ],
    horsProgramme: [
      'Théorème de Cauchy-Lipschitz général non linéaire.',
    ],
  },
  {
    id: 'pcsi-maths-suites-continuite-dl',
    matiere: 'maths',
    niveau: 'pcsi',
    titre: 'Suites, limites, continuité, dérivabilité, convexité et DL',
    keywords: ['suite', 'reel', 'borne', 'superieure', 'monotone', 'adjacente', 'bolzano', 'weierstrass', 'continuite', 'tvi', 'bijection', 'derivee', 'rolle', 'taf', 'taylor', 'young', 'dl', 'developpement', 'limite', 'convexe', 'jensen'],
    capacites: [
      'Étudier suites monotones, adjacentes, récurrentes et utiliser o, O, ~.',
      'Appliquer TVI, bijection monotone, théorème des bornes atteintes, Rolle, TAF et formule de Taylor-Young.',
      'Calculer des développements limités (opérations, intégration, limites, asymptotes) et exploiter la convexité.',
    ],
    theoremesExigibles: [
      'Théorème de la limite monotone, TVI, théorème des bornes atteintes, Rolle, TAF et Taylor-Young.',
    ],
    horsProgramme: [
      'Critère de Cauchy abstrait dans R et séries entières (vus en spé PC/PSI).',
    ],
  },
  {
    id: 'pcsi-maths-polynomes-algebre',
    matiere: 'maths',
    niveau: 'pcsi',
    titre: 'Polynômes, espaces vectoriels, applications linéaires et matrices',
    keywords: ['polynome', 'division', 'racine', 'multiplicite', 'fraction', 'rationnelle', 'espace', 'vectoriel', 'base', 'dimension', 'rang', 'application', 'lineaire', 'noyau', 'image', 'matrice', 'passage', 'pivot', 'gauss', 'determinant', 'systeme'],
    capacites: [
      'Factoriser dans C[X] et R[X] et décomposer une fraction rationnelle simple.',
      'Appliquer le théorème du rang, la formule de Grassmann, le pivot de Gauss et les changements de base (P^{-1}AP).',
      'Calculer des déterminants (opérations élémentaires, développement, Vandermonde).',
    ],
    theoremesExigibles: [
      'Théorème du rang (dim E = dim Ker u + rg u), caractérisation de l’inversibilité par det(A) ≠ 0.',
    ],
    horsProgramme: [
      'Réduction des endomorphismes (valeurs propres, diagonalisation, Cayley-Hamilton : programme de spé PC/PSI).',
    ],
  },
  {
    id: 'pcsi-maths-integration-series-probas',
    matiere: 'maths',
    niveau: 'pcsi',
    titre: 'Intégration, séries numériques, euclidien et probabilités finies',
    keywords: ['integration', 'integrale', 'riemann', 'serie', 'numerique', 'convergence', 'absolue', 'produit', 'scalaire', 'euclidien', 'cauchy', 'schwarz', 'gram', 'schmidt', 'projection', 'orthogonale', 'denombrement', 'probabilite', 'bayes', 'esperance', 'variance', 'binomiale', 'tchebychev'],
    capacites: [
      'Utiliser sommes de Riemann, Taylor avec reste intégral et déterminer la nature de séries numériques (comparaison, Riemann).',
      'Construire une base orthonormée (Gram-Schmidt) et calculer un projeté orthogonal en dimension finie.',
      'Appliquer probabilités totales, Bayes, indépendance, E(X), V(X), Markov et Bienaymé-Tchebychev sur un univers fini.',
    ],
    theoremesExigibles: [
      'Cauchy-Schwarz et cas d’égalité ; linéarité de l’espérance et Koenig-Huygens ; convergence absolue ⇒ convergence.',
    ],
    horsProgramme: [
      'Intégrales généralisées, séries de fonctions, variables à densité et univers infini dénombrable (programme de spé PC/PSI).',
    ],
  },

  // ───────── PHYSIQUE PCSI ─────────
  {
    id: 'pcsi-phys-signaux-optique-quantique',
    matiere: 'physique',
    niveau: 'pcsi',
    titre: 'Signaux, oscillateurs, ondes, optique géométrique et quantique',
    keywords: ['oscillateur', 'harmonique', 'onde', 'progressive', 'stationnaire', 'interference', 'superposition', 'optique', 'descartes', 'lentille', 'miroir', 'gauss', 'quantique', 'photon', 'broglie', 'heisenberg', 'puits'],
    capacites: [
      'Résoudre l’oscillateur harmonique, décrire propagation 1D, interférences et ondes stationnaires.',
      'Appliquer Snell-Descartes, les conditions de Gauss et les relations de conjugaison des lentilles minces.',
      'Relier dualité onde-particule (de Broglie), inégalités de Heisenberg et quantification dans le puits infini 1D.',
    ],
    theoremesExigibles: [
      'Lois de Snell-Descartes, conjugaison des lentilles minces et λ = h/p.',
    ],
    horsProgramme: [
      'Optique ondulatoire quantitative (Michelson, diffraction de Fraunhofer) et équation de Schrödinger 3D.',
    ],
  },
  {
    id: 'pcsi-phys-elec',
    matiere: 'physique',
    niveau: 'pcsi',
    titre: 'Électrocinétique, circuits 1er/2e ordre, RSF et filtrage',
    keywords: ['circuit', 'arqs', 'kirchhoff', 'rc', 'rl', 'rlc', 'regime', 'sinusoidal', 'rsf', 'impedance', 'resonance', 'filtre', 'bode', 'aop', 'amplificateur', 'lineaire', 'millman'],
    capacites: [
      'Établir et résoudre les équations de circuits du 1er et 2e ordre (libre et forcé, facteur de qualité Q).',
      'Passer en notation complexe en RSF, tracer les diagrammes de Bode asymptotiques et identifier la nature d’un filtre.',
      'Modéliser un amplificateur opérationnel (ALI) idéal en régime linéaire (montages inverseur, non-inverseur, suiveur, intégrateur).',
    ],
    theoremesExigibles: [
      'Lois de Kirchhoff, pont diviseur, théorème de Millman et condition de résonance du RLC série.',
    ],
    horsProgramme: [
      'Transformée de Laplace formelle en physique (réservée à la S2I) et électronique haute fréquence.',
    ],
  },
  {
    id: 'pcsi-phys-meca-fluides',
    matiere: 'physique',
    niveau: 'pcsi',
    titre: 'Mécanique du point, forces centrales, rotation et statique des fluides',
    keywords: ['mecanique', 'pfd', 'cinematique', 'energie', 'moment', 'cinetique', 'tmc', 'kepler', 'force', 'centrale', 'lorentz', 'particule', 'solide', 'rotation', 'axe', 'fixe', 'statique', 'fluide', 'archimede', 'pression', 'barometrique'],
    capacites: [
      'Étudier le mouvement en coordonnées cartésiennes/cylindriques/sphériques, PFD, énergie mécanique, portraits de phase et forces centrales (Kepler).',
      'Résoudre le mouvement d’une particule chargée dans E/B et d’un solide en rotation autour d’un axe fixe (TMC scalaire).',
      'Appliquer la statique des fluides (grad P = ρg, loi barométrique isotherme, poussée d’Archimède).',
    ],
    theoremesExigibles: [
      'Lois de Kepler, conservation du moment cinétique, TMC scalaire autour d’un axe fixe et théorème d’Archimède.',
    ],
    horsProgramme: [
      'Dynamique des fluides (Euler, Navier-Stokes, Bernoulli) et référentiels non galiléens (programme de spé PC/PSI).',
    ],
  },
  {
    id: 'pcsi-phys-thermo-induction',
    matiere: 'physique',
    niveau: 'pcsi',
    titre: 'Thermodynamique, changements d’état et induction électromagnétique',
    keywords: ['thermodynamique', 'gaz', 'parfait', 'premier', 'second', 'principe', 'enthalpie', 'entropie', 'carnot', 'machine', 'laplace', 'clapeyron', 'induction', 'faraday', 'lenz', 'auto-induction', 'mutuelle', 'champ', 'magnetique'],
    capacites: [
      'Calculer W, Q, ΔU, ΔH, ΔS = S_ech + S_cree, le rendement d’une machine ditherme et étudier un corps pur diphasé.',
      'Appliquer la loi de Faraday, la loi de Lenz, les forces de Laplace et coupler équations électrique/mécanique.',
    ],
    theoremesExigibles: [
      'Relations de Mayer, lois de Laplace (PV^γ = cte), rendement de Carnot 1 - T_F/T_C et loi de Faraday e = -dΦ/dt.',
    ],
    horsProgramme: [
      'Potentiels thermodynamiques F et G, identités de Maxwell et équations de Maxwell locales.',
    ],
  },

  // ───────── CHIMIE PCSI (spécificité importante : chimie organique !) ─────────
  {
    id: 'pcsi-chimie-transformation-cinetique',
    matiere: 'chimie',
    niveau: 'pcsi',
    titre: 'Transformation chimique, équilibres et cinétique',
    keywords: ['transformation', 'avancement', 'quotient', 'equilibre', 'cinetique', 'vitesse', 'ordre', 'demi-reaction', 'arrhenius', 'aeqs', 'mecanisme', 'catalyse', 'optimisation'],
    capacites: [
      'Établir tableau d’avancement, Q_r, K°(T) et sens d’évolution spontanée.',
      'Déterminer un ordre réactionnel (méthode intégrale, temps de demi-réaction, dégénérescence), utiliser Arrhenius et l’AEQS.',
    ],
    theoremesExigibles: [
      'Lois intégrées d’ordres 0, 1 et 2 et critère d’évolution Q_r / K°.',
    ],
    horsProgramme: [
      'Cinétique électrochimique quantitative (courbes i-E vues en PC/PSI).',
    ],
  },
  {
    id: 'pcsi-chimie-architecture-solutions',
    matiere: 'chimie',
    niveau: 'pcsi',
    titre: 'Architecture de la matière, cristallographie et équilibres en solution',
    keywords: ['atome', 'klechkowski', 'lewis', 'vsepr', 'mesomerie', 'cristal', 'maille', 'cfc', 'cc', 'ionique', 'acide', 'base', 'ph', 'pka', 'titrage', 'precipitation', 'ks', 'complexation', 'kf', 'nernst', 'eph', 'pourbaix'],
    capacites: [
      'Établir configuration électronique, schéma de Lewis, mésomérie, géométrie VSEPR et calculs de maille cristalline (Z, compacité, ρ, NaCl, CsCl).',
      'Maîtriser acido-basicité (RP), titrages, précipitation (K_s, effet d’ion commun, influence du pH), complexation (K_f) et diagrammes E-pH (Nernst).',
    ],
    theoremesExigibles: [
      'Compacité CFC π√2/6 ≈ 0,74, Henderson-Hasselbalch, Nernst et condition de précipitation Q_r > K_s.',
    ],
    horsProgramme: [
      'Coefficients d’activité Debye-Hückel et théorie du champ cristallin quantitative.',
    ],
  },
  {
    id: 'pcsi-chimie-organique',
    matiere: 'chimie',
    niveau: 'pcsi',
    titre: 'Chimie organique PCSI : stéréochimie, SN1/SN2, E1/E2 et carbonyle',
    keywords: ['organique', 'stereochimie', 'chiralite', 'enantiomere', 'diastereoisomere', 'cip', 'r', 's', 'z', 'e', 'sn1', 'sn2', 'e1', 'e2', 'nucleophile', 'electrophile', 'alcene', 'addition', 'organomagnesien', 'grignard', 'alcool', 'oxydation', 'carbonyle', 'ceton', 'aldehyde', 'ir', 'rmn', 'spectroscopie', 'synthese'],
    capacites: [
      'Déterminer configuration absolue R/S (règles CIP), Z/E, chiralité, énantiomérie/diastéréoisomérie et analyse conformationnelle (Newman, chaise du cyclohexane).',
      'Identifier et écrire les mécanismes fondamentaux : SN1/SN2, E1/E2, addition électrophile sur alcènes, réactivité des organomagnésiens (RMgX), oxydation des alcools, protection de fonction.',
      'Exploiter des spectres IR et RMN ¹H (déplacement chimique, intégration, multiplicité n+1).',
    ],
    theoremesExigibles: [
      'Stéréospécificité (inversion de Walden en SN2, anti-élimination en E2) et règle de Markovnikov (régiosélectivité).',
    ],
    horsProgramme: [
      'Réactions péricycliques (Diels-Alder / Woodward-Hoffmann) et synthèse asymétrique catalytique (vues en PC / master).',
    ],
  },

  // ───────── SCIENCES DE L'INGÉNIEUR (S2I) PCSI ─────────
  {
    id: 'pcsi-si-mecanique',
    matiere: 'si',
    niveau: 'pcsi',
    titre: 'Ingénierie système, cinématique, statique et dynamique (S2I PCSI)',
    keywords: ['sysml', 'chaine', 'energie', 'transmission', 'willis', 'cinematique', 'torseur', 'varignon', 'rsg', 'statique', 'pfs', 'coulomb', 'frottement', 'dynamique', 'inertie', 'tec', 'hyperstatisme', 'liaison'],
    capacites: [
      'Lire/compléter diagrammes SysML, chaînes d’énergie/information et calculer rapports de transmission (engrenages, trains épicycloïdaux, vis-écrou).',
      'Appliquer torseurs cinématiques, Varignon, fermeture géométrique/cinématique, RSG, PFS (avec frottement de Coulomb) et approche énergétique (TEC).',
    ],
    theoremesExigibles: [
      'Relation de Varignon, PFS, théorème de l’énergie cinétique et formule de Willis.',
    ],
    horsProgramme: [
      'Calcul aux éléments finis et formalisme de Lagrange complet.',
    ],
  },
  {
    id: 'pcsi-si-slci-sed',
    matiere: 'si',
    niveau: 'pcsi',
    titre: 'SLCI, asservissements et systèmes à événements discrets (PCSI)',
    keywords: ['slci', 'laplace', 'transfert', 'ftbo', 'ftbf', 'black', 'bode', 'stabilite', 'precision', 'rapidite', 'sed', 'boole', 'karnaugh', 'stm', 'etat', 'chronogramme'],
    capacites: [
      'Modéliser par fonction de transfert (Laplace), simplifier un schéma-bloc (Black), tracer Bode et évaluer stabilité/précision/rapidité.',
      'Concevoir et lire logique combinatoire/séquentielle et diagrammes d’états SysML (stm).',
    ],
    theoremesExigibles: [
      'Théorèmes de la valeur initiale/finale et formule de Black.',
    ],
    horsProgramme: [
      'Correcteurs numériques discrets avancés (transformée en z).',
    ],
  },

  // ───────── INFORMATIQUE (ITC) PCSI ─────────
  {
    id: 'pcsi-info-itc',
    matiere: 'informatique',
    niveau: 'pcsi',
    titre: 'Informatique tronc commun PCSI : Python, complexité, graphes et SQL',
    keywords: ['python', 'complexite', 'invariant', 'flottant', 'ieee', 'recursivite', 'tri', 'fusion', 'rapide', 'pile', 'file', 'arbre', 'graphe', 'bfs', 'dfs', 'dijkstra', 'glouton', 'dynamique', 'sql', 'join'],
    capacites: [
      'Écrire/prouver des algorithmes Python (invariants, variants, complexité en O(·), flottants IEEE 754).',
      'Maîtriser récursivité, tris efficaces, piles/files/arbres/graphes (BFS, DFS, Dijkstra), gloutons/DP et requêtes SQL.',
    ],
    theoremesExigibles: [
      'Complexités O(log n) de la dichotomie, O(n log n) du tri fusion et validité de Dijkstra (poids ≥ 0).',
    ],
    horsProgramme: [
      'Arbres AVL/rouge-noir rééquilibrés et flots maximums.',
    ],
  },
];
