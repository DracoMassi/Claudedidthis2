import type { ProgramEntry } from './programmes';

/**
 * Extraits structurés des programmes officiels de MP (BO CPGE 2022) :
 * attentes exactes, théorèmes exigibles et bornes strictes (hors-programme).
 */
export const MP_PROGRAMME: ProgramEntry[] = [
  // ───────── MATHÉMATIQUES MP ─────────
  {
    id: 'mp-maths-reduction',
    matiere: 'maths',
    niveau: 'mp',
    titre: 'Algèbre linéaire avancée et réduction des endomorphismes',
    keywords: ['reduction', 'valeur', 'propre', 'vecteur', 'propre', 'polynome', 'caracteristique', 'minimal', 'diagonalisation', 'trigonalisation', 'cayley', 'hamilton', 'dunford', 'nilpotent', 'noyaux', 'iteres', 'endomorphisme'],
    capacites: [
      'Calculer polynôme caractéristique, sous-espaces propres, caractériser diagonalisabilité et trigonalisabilité.',
      'Appliquer lemme des noyaux, polynômes annulateurs (polynôme minimal), théorème de Cayley-Hamilton et décomposition en blocs.',
      'Résoudre des systèmes différentiels linéaires et des puissances de matrices via la réduction.',
    ],
    theoremesExigibles: [
      'Lemme des noyaux, théorème de Cayley-Hamilton et caractérisation de la diagonalisabilité (polynôme annulateur scindé à racines simples).',
    ],
    horsProgramme: [
      'Réduction de Jordan complète (seuls les cas de nilpotence/trigonalisation simples sont attendus).',
    ],
  },
  {
    id: 'mp-maths-euclidien-spectral',
    matiere: 'maths',
    niveau: 'mp',
    titre: 'Espaces euclidiens, endomorphismes symétriques et théorème spectral',
    keywords: ['euclidien', 'adjoint', 'symetrique', 'autoadjoint', 'orthogonal', 'spectral', 'isometrie', 'positive', 'definie', 'quadratique', 'rayleigh', 'gram', 'schmidt', 'hermitien'],
    capacites: [
      'Manipuler adjoint u^*, endomorphismes orthogonaux O(n)/SO(n) et symétriques (positifs, définis positifs).',
      'Appliquer le théorème spectral pour diagonaliser en base orthonormée et minorer/majorer avec le quotient de Rayleigh.',
    ],
    theoremesExigibles: [
      'Théorème spectral réel : tout endomorphisme symétrique d’un espace euclidien est diagonalisable en base orthonormée.',
    ],
    horsProgramme: [
      'Opérateurs compacts en dimension infinie et théorie spectrale des espaces de Hilbert généraux.',
    ],
  },
  {
    id: 'mp-maths-topologie-evn',
    matiere: 'maths',
    niveau: 'mp',
    titre: 'Topologie des espaces vectoriels normés (EVN)',
    keywords: ['topologie', 'norme', 'evn', 'boule', 'ouvert', 'ferme', 'adherence', 'interieur', 'compact', 'bolzano', 'weierstrass', 'equivalence', 'normes', 'continuite', 'lipschitzienne', 'complet', 'cauchy', 'banach', 'picard', 'connexe'],
    capacites: [
      'Étudier ouverts, fermés, adhérence, intérieur, compacité (en dimension finie : fermé borné) et continuité d’applications linéaires/multilinéaires.',
      'Utiliser l’équivalence de toutes les normes en dimension finie et la caractérisation séquentielle.',
    ],
    theoremesExigibles: [
      'Équivalence des normes en dimension finie, compacité des fermés bornés en dimension finie, continuité d’une application linéaire en dimension finie.',
    ],
    horsProgramme: [
      'Théorème de Baire, théorème de Hahn-Banach et topologie quotient générale.',
    ],
  },
  {
    id: 'mp-maths-suites-series-fonctions',
    matiere: 'maths',
    niveau: 'mp',
    titre: 'Suites et séries de fonctions, séries entières',
    keywords: ['suite', 'serie', 'fonctions', 'convergence', 'simple', 'uniforme', 'normale', 'interversion', 'limite', 'derivee', 'integrale', 'serie', 'entiere', 'rayon', 'abel', 'cauchy', 'hadamard', 'developpement', 'dse', 'euler'],
    capacites: [
      'Distinguer convergence simple, uniforme et normale ; appliquer les théorèmes d’interversion (continuité, dérivation, intégration sur segment).',
      'Déterminer le rayon de convergence d’une série entière, son développement (DSE) et résoudre des équations différentielles par séries entières.',
    ],
    theoremesExigibles: [
      'Convergence normale ⇒ convergence uniforme ; continuité/dérivabilité terme à terme ; lemme d’Abel pour les séries entières.',
    ],
    horsProgramme: [
      'Séries de Fourier générales (remplacées par polynômes trigonométriques / Parseval selon contexte) et théorème d’Abel radial (sauf énoncé guidé).',
    ],
  },
  {
    id: 'mp-maths-integration-generalisee',
    matiere: 'maths',
    niveau: 'mp',
    titre: 'Intégrales généralisées, convergence dominée et intégrales à paramètre',
    keywords: ['integrale', 'generalisee', 'impropre', 'integrable', 'riemann', 'convergence', 'dominee', 'tcd', 'monotone', 'integration', 'terme', 'parametre', 'leibniz', 'gamma', 'fubini', 'tonelli'],
    capacites: [
      'Étudier la nature d’une intégrale généralisée (comparaison, équivalents, intégration par parties, absolue convergence).',
      'Appliquer le théorème de convergence dominée (TCD), l’intégration terme à terme et les théorèmes de continuité/dérivabilité (Leibniz) sous le signe ∫.',
    ],
    theoremesExigibles: [
      'Théorème de convergence dominée (TCD), théorème de continuité et de dérivation (C^1) d’une intégrale à paramètre.',
    ],
    horsProgramme: [
      'Construction formelle de la mesure de Lebesgue et théorème de Fubini général.',
    ],
  },
  {
    id: 'mp-maths-equadiff-calcul-diff',
    matiere: 'maths',
    niveau: 'mp',
    titre: 'Systèmes différentiels linéaires et calcul différentiel',
    keywords: ['systeme', 'differentiel', 'wronskien', 'cauchy', 'lipschitz', 'exponentielle', 'matrice', 'calcul', 'differentiel', 'derivee', 'partielle', 'gradient', 'jacobienne', 'hessienne', 'schwarz', 'extremum', 'optimisation', 'differentielle'],
    capacites: [
      'Résoudre X’ = A(t)X + B(t) (exponentielle de matrice si A constante, Cauchy-Lipschitz linéaire, wronskien).',
      'Calculer différentielle, dérivées partielles, gradient, matrice jacobienne, règle de la chaîne et extremums locaux (hessienne en dimension finie).',
    ],
    theoremesExigibles: [
      'Théorème de Cauchy-Lipschitz linéaire, théorème de Schwarz (symétrie de la hessienne pour f C²).',
    ],
    horsProgramme: [
      'Théorème d’inversion locale et théorème des fonctions implicites en général.',
    ],
  },
  {
    id: 'mp-maths-probas-denombrables',
    matiere: 'maths',
    niveau: 'mp',
    titre: 'Probabilités sur un univers au plus dénombrable',
    keywords: ['probabilite', 'denombrable', 'tribu', 'sigma', 'additivite', 'monotone', 'variable', 'aleatoire', 'discrete', 'geometrique', 'poisson', 'generatrice', 'esperance', 'variance', 'covariance', 'borel', 'cantelli', 'loi', 'faible', 'grands', 'nombres'],
    capacites: [
      'Manipuler espaces probabilisés, continuité monotone, séries de lois discrètes (géométrique, Poisson, binomiale).',
      'Calculer espérance/variance (convergence absolue), fonction génératrice G_X(t) et utiliser l’inégalité de Bienaymé-Tchebychev (loi faible des grands nombres).',
    ],
    theoremesExigibles: [
      'Théorème de transfert, linéarité de l’espérance, formule de Koenig-Huygens et loi faible des grands nombres.',
    ],
    horsProgramme: [
      'Variables aléatoires à densité continues (gaussienne, exponentielle) et théorème central limite (non exigibles en MP).',
    ],
  },

  // ───────── PHYSIQUE MP ─────────
  {
    id: 'mp-phys-meca-non-galileen',
    matiere: 'physique',
    niveau: 'mp',
    titre: 'Mécanique en référentiel non galiléen',
    keywords: ['referentiel', 'non', 'galileen', 'coriolis', 'entrainement', 'inertie', 'pfd', 'terrestre', 'foucault', 'maree', 'equilibre', 'relatif'],
    capacites: [
      'Exprimer forces d’inertie d’entraînement (f_{ie}) et de Coriolis (f_{ic}) et appliquer le PFD en référentiel non galiléen.',
      'Étudier le caractère approché galiléen du référentiel terrestre (pendule de Foucault, déviation vers l’Est) et la théorie des marées.',
    ],
    theoremesExigibles: [
      'Expression de f_{ie} = -m a_e et f_{ic} = -2m ω ∧ v_r ; théorème de l’énergie cinétique relatif (f_{ic} ne travaille pas).',
    ],
    horsProgramme: [
      'Relativité générale et mécanique analytique avancée.',
    ],
  },
  {
    id: 'mp-phys-electromagnetisme-oem',
    matiere: 'physique',
    niveau: 'mp',
    titre: 'Électromagnétisme, équations de Maxwell et ondes électromagnétiques',
    keywords: ['maxwell', 'gauss', 'ampere', 'faraday', 'flux', 'poynting', 'energie', 'electromagnetique', 'onde', 'plane', 'oppm', 'dalembert', 'polarisation', 'plasma', 'conducteur', 'effet', 'peau', 'reflexion', 'metal', 'dipole', 'rayonnement'],
    capacites: [
      'Appliquer les équations de Maxwell locales/intégrales, théorèmes de Gauss et d’Ampère (symétries et invariances).',
      'Écrire l’équation de d’Alembert, le vecteur de Poynting, étudier une OPPM dans le vide, un conducteur ohmique (effet de peau) ou un plasma (relation de dispersion).',
      'Décrire la réflexion sur un conducteur parfait (onde stationnaire, pression de radiation).',
    ],
    theoremesExigibles: [
      'Les 4 équations de Maxwell, équation de conservation locale de la charge et bilan d’énergie de Poynting.',
    ],
    horsProgramme: [
      'Jauges covariantes relativistes et équations de Maxwell dans un milieu anisotrope général.',
    ],
  },
  {
    id: 'mp-phys-optique-ondulatoire',
    matiere: 'physique',
    niveau: 'mp',
    titre: 'Optique ondulatoire : interférences, Michelson et diffraction',
    keywords: ['optique', 'ondulatoire', 'interference', 'young', 'difference', 'marche', 'coherence', 'temporelle', 'spatiale', 'michelson', 'lame', 'air', 'coin', 'anneaux', 'newton', 'diffraction', 'fraunhofer', 'reseau', 'fresnel'],
    capacites: [
      'Calculer différence de marche δ, éclairement (formule de Fresnel), contraste et interfrange (trous d’Young, lame d’air, coin d’air au Michelson).',
      'Analyser cohérence temporelle (longueur de cohérence) et spatiale, et appliquer la formule des réseaux.',
    ],
    theoremesExigibles: [
      'Formule de Fresnel I = I_1 + I_2 + 2√(I_1 I_2) cos(2πδ/λ) et condition de contraste maximal.',
    ],
    horsProgramme: [
      'Diffraction de Fresnel en champ proche quantitative et optique non linéaire.',
    ],
  },
  {
    id: 'mp-phys-thermo-transferts',
    matiere: 'physique',
    niveau: 'mp',
    titre: 'Thermodynamique : potentiels, systèmes ouverts et transferts thermiques',
    keywords: ['thermodynamique', 'diffusion', 'thermique', 'fourier', 'conduction', 'convection', 'newton', 'rayonnement', 'stefan', 'boltzmann', 'resistance', 'thermique', 'potentiel', 'identite', 'maxwell', 'detente', 'joule', 'thomson', 'systeme', 'ouvert'],
    capacites: [
      'Appliquer le premier/second principe aux systèmes ouverts en régime permanent (détente de Joule-Thomson, turbines).',
      'Écrire la loi de Fourier j_Q = -λ grad T, l’équation de la chaleur, la loi de Newton (convection) et les résistances thermiques série/parallèle.',
    ],
    theoremesExigibles: [
      'Loi de Fourier, équation de diffusion thermique 1D et conservation d’enthalpie h_s = h_e en détente de Joule-Thomson.',
    ],
    horsProgramme: [
      'Thermodynamique hors équilibre linéaire avancée (relations d’Onsager).',
    ],
  },
  {
    id: 'mp-phys-quantique-stat',
    matiere: 'physique',
    niveau: 'mp',
    titre: 'Mécanique quantique (Schrödinger 1D) et physique statistique',
    keywords: ['quantique', 'schrodinger', 'stationnaire', 'marche', 'barriere', 'tunnel', 'puits', 'probabilite', 'courant', 'boltzmann', 'facteur', 'statistique', 'equipartition', 'capacite', 'thermique', 'debye', 'dulong', 'petit', 'maxwell'],
    capacites: [
      'Résoudre l’équation de Schrödinger 1D stationnaire sur des potentiels constants par morceaux (puits infini/fini, marche, effet tunnel).',
      'Utiliser le facteur de Boltzmann P(E) ∝ exp(-E / k_B T), la distribution des vitesses de Maxwell et le théorème d’équipartition de l’énergie.',
    ],
    theoremesExigibles: [
      'Conservation de la norme ∫|ψ|² dx = 1, continuité de ψ et ψ’ (potentiel fini) et loi de Boltzmann.',
    ],
    horsProgramme: [
      'Statistiques quantiques de Fermi-Dirac et Bose-Einstein complètes (calculs de potentiels chimiques).',
    ],
  },

  // ───────── CHIMIE MP ─────────
  {
    id: 'mp-chimie-thermo-electro',
    matiere: 'chimie',
    niveau: 'mp',
    titre: 'Thermochimie, électrochimie, piles et courbes courant-potentiel',
    keywords: ['thermochimie', 'enthalpie', 'reaction', 'hess', 'entropie', 'gibbs', 'affinite', 'vant', 'hoff', 'equilibre', 'electrochimie', 'courbe', 'i-e', 'surtension', 'corrosion', 'passivation', 'protection', 'cathodique', 'electrolyse', 'pile', 'faraday'],
    capacites: [
      'Calculer Δ_rH°, Δ_rS°, Δ_rG°, K°(T) (loi de van ’t Hoff), affinité chimique et déplacement d’équilibre (Le Chatelier).',
      'Interpréter des courbes i-E (systèmes rapides/lents, vagues de diffusion, corrosion uniforme/différentielle, passivation, électrolyse et loi de Faraday).',
    ],
    theoremesExigibles: [
      'Relation Δ_rG°(T) = -RT ln K°(T) et loi de van ’t Hoff d(ln K°)/dT = Δ_rH°/(RT²).',
    ],
    horsProgramme: [
      'Équation de Butler-Volmer complète démontrée quantitativement.',
    ],
  },

  // ───────── S2I (OPTION SI) MP ─────────
  {
    id: 'mp-si-asservissement-meca',
    matiere: 'si',
    niveau: 'mp',
    titre: 'Asservissements avancés, correcteurs et dynamique des solides (MP)',
    keywords: ['correcteur', 'pid', 'proportionnel', 'integral', 'derive', 'avance', 'retard', 'phase', 'bode', 'nyquist', 'black', 'marge', 'gain', 'stabilite', 'precision', 'dynamique', 'inertie', 'pfd', 'tec', 'huygens', 'moteur', 'mcc', 'hacheur'],
    capacites: [
      'Synthétiser et régler un correcteur P, PI, PD, PID ou à avance de phase pour respecter marges de phase/gain, erreur et temps de réponse.',
      'Conduire une étude dynamique complète d’un mécanisme poly-articulé (inertie, PFD, TEC, dimensionnement d’actionneur MCC).',
    ],
    theoremesExigibles: [
      'Critère du revers (marges de gain/phase) et théorème de l’énergie cinétique.',
    ],
    horsProgramme: [
      'Commande optimale LQ / filtre de Kalman.',
    ],
  },

  // ───────── INFORMATIQUE (ITC) MP ─────────
  {
    id: 'mp-info-itc',
    matiere: 'informatique',
    niveau: 'mp',
    titre: 'Informatique tronc commun MP : graphes, IA de jeux, DP et SQL',
    keywords: ['graphe', 'bfs', 'dfs', 'dijkstra', 'astar', 'minmax', 'alphabeta', 'jeu', 'apprentissage', 'knn', 'kmeans', 'regression', 'programmation', 'dynamique', 'glouton', 'sql', 'group', 'by', 'join', 'pile', 'file', 'arbre'],
    capacites: [
      'Implémenter algorithmes de graphes (BFS, DFS, Dijkstra, A*), programmation dynamique et arbres de jeux (minimax / élagage alpha-bêta).',
      'Expliquer et coder k-NN et k-moyennes (apprentissage supervisé / non supervisé) ainsi que des requêtes SQL complexes.',
    ],
    theoremesExigibles: [
      'Correction de Dijkstra (poids ≥ 0) et équivalence du résultat entre minimax et élagage alpha-bêta.',
    ],
    horsProgramme: [
      'Réseaux de neurones profonds (backpropagation multi-couches) et optimisation convexe avancée.',
    ],
  },
];
