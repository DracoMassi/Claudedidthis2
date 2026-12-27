import type { ProgramEntry } from './programmes';

/**
 * Extraits structurés des programmes officiels de PSI (BO CPGE 2022) :
 * attentes exactes, théorèmes exigibles et bornes strictes (hors-programme).
 */
export const PSI_PROGRAMME: ProgramEntry[] = [
  // ───────── MATHÉMATIQUES PSI ─────────
  {
    id: 'psi-maths-algebre-reduction',
    matiere: 'maths',
    niveau: 'psi',
    titre: 'Algèbre linéaire, réduction et espaces euclidiens',
    keywords: ['reduction', 'valeur', 'propre', 'vecteur', 'propre', 'polynome', 'caracteristique', 'diagonalisation', 'trigonalisation', 'euclidien', 'symetrique', 'spectral', 'orthogonal', 'adjoint', 'projection', 'gram', 'schmidt'],
    capacites: [
      'Diagonaliser/trigonaliser une matrice, exploiter polynômes annulateurs et appliquer la réduction aux systèmes différentiels et suites récurrentes.',
      'Manipuler espaces euclidiens, projection orthogonale, isométries vectorielles et théorème spectral réel.',
    ],
    theoremesExigibles: [
      'Caractérisation des matrices diagonalisables et théorème spectral pour les matrices symétriques réelles.',
    ],
    horsProgramme: [
      'Réduction de Jordan complète et espaces hermitiens complexes généraux (hors programme PSI).',
    ],
  },
  {
    id: 'psi-maths-analyse-series-integrales',
    matiere: 'maths',
    niveau: 'psi',
    titre: 'Séries numériques/entières, intégrales généralisées et TCD',
    keywords: ['serie', 'numerique', 'fonctions', 'uniforme', 'normale', 'entiere', 'rayon', 'dse', 'integrale', 'generalisee', 'tcd', 'convergence', 'dominee', 'parametre', 'leibniz', 'equadiff'],
    capacites: [
      'Déterminer convergence simple/uniforme/normale, rayon de convergence et DSE de fonctions usuelles.',
      'Étudier intégrales généralisées, appliquer TCD, théorèmes de continuité/dérivabilité sous le signe ∫ et résoudre EDL/systèmes différentiels.',
    ],
    theoremesExigibles: [
      'Théorème de convergence dominée (TCD), convergence normale ⇒ convergence uniforme et continuité/dérivation d’une intégrale à paramètre.',
    ],
    horsProgramme: [
      'Intégrale de Lebesgue abstraite et topologie générale hors normes usuelles.',
    ],
  },
  {
    id: 'psi-maths-probas-evn',
    matiere: 'maths',
    niveau: 'psi',
    titre: 'Probabilités discrètes (univers dénombrable) et EVN',
    keywords: ['probabilite', 'denombrable', 'poisson', 'geometrique', 'binomiale', 'esperance', 'variance', 'covariance', 'tchebychev', 'grands', 'nombres', 'norme', 'ouvert', 'ferme', 'compact', 'gradient', 'hessienne', 'extremum'],
    capacites: [
      'Utiliser lois géométrique et de Poisson, espérance/variance, inégalité de Bienaymé-Tchebychev et loi faible des grands nombres.',
      'Manipuler normes en dimension finie, compacité, gradient, dérivées partielles et recherche d’extremums locaux.',
    ],
    theoremesExigibles: [
      'Théorème de transfert, linéarité de l’espérance et loi faible des grands nombres.',
    ],
    horsProgramme: [
      'Variables aléatoires continues à densité avancées (hors introduction éventuelle en physique).',
    ],
  },

  // ───────── PHYSIQUE PSI ─────────
  {
    id: 'psi-phys-fluides',
    matiere: 'physique',
    niveau: 'psi',
    titre: 'Mécanique des fluides (Euler, Bernoulli, Navier-Stokes et bilans)',
    keywords: ['fluide', 'euler', 'bernoulli', 'navier', 'stokes', 'viscosite', 'reynolds', 'poiseuille', 'couette', 'pertes', 'charge', 'debit', 'bilan', 'quantite', 'mouvement', 'pascal', 'laminar', 'turbulent', 'trainee', 'portance'],
    capacites: [
      'Écrire la dérivation particulaire, l’équation d’Euler et le théorème de Bernoulli (écoulement parfait, stationnaire, incompressible).',
      'Calculer le nombre de Reynolds, résoudre les écoulements visqueux laminaires (Poiseuille, Couette) et appliquer les bilans macroscopiques (masse, quantité de mouvement, énergie / pertes de charge).',
    ],
    theoremesExigibles: [
      'Théorème de Bernoulli, conservation du débit volumique, formule de Poiseuille et théorème d’Euler (bilans de quantité de mouvement).',
    ],
    horsProgramme: [
      'Modélisation fine de la turbulence (k-ε) et couches limites compressibles supersoniques.',
    ],
  },
  {
    id: 'psi-phys-electromagnetisme-oem',
    matiere: 'physique',
    niveau: 'psi',
    titre: 'Électromagnétisme, Maxwell, OEM, ferromagnétisme et guidage',
    keywords: ['maxwell', 'poynting', 'onde', 'oppm', 'plasma', 'conducteur', 'effet', 'peau', 'guide', 'onde', 'reflexion', 'ferromagnetisme', 'hysteresis', 'circuit', 'magnetique', 'hopkinson', 'transformateur', 'induction'],
    capacites: [
      'Exploiter équations de Maxwell, vecteur de Poynting, propagation dans le vide, conducteur ohmique (effet de peau), plasma et guide d’ondes rectangulaire.',
      'Modéliser circuits magnétiques (théorème d’Ampère généralisé, réluctance, Hopkinson), matériaux ferromagnétiques et transformateur réel/idéal.',
    ],
    theoremesExigibles: [
      'Équations de Maxwell, bilan de Poynting, fréquence de coupure d’un guide d’ondes et formule de Boucherot (transformateur).',
    ],
    horsProgramme: [
      'Formulation tensorielle covariante de l’électromagnétisme.',
    ],
  },
  {
    id: 'psi-phys-electronique-optique-thermo',
    matiere: 'physique',
    niveau: 'psi',
    titre: 'Électronique (AO, oscillateurs, rétroaction), optique et transferts thermiques',
    keywords: ['aop', 'ali', 'oscillateur', 'barkhausen', 'wien', 'comparateur', 'hysteresis', 'retroaction', 'modulation', 'demodulation', 'optique', 'ondulatoire', 'michelson', 'interference', 'diffraction', 'thermique', 'fourier', 'conduction', 'convection', 'rayonnement', 'systeme', 'ouvert'],
    capacites: [
      'Étudier montages à ALI linéaires et saturés (comparateur à hystérésis, multivibrateur), oscillateurs quasi-sinusoïdaux (critère de Barkhausen) et modulation/démodulation.',
      'Maîtriser optique ondulatoire (Young, Michelson, réseaux) et transferts thermiques (loi de Fourier, résistance thermique, convection, bilan 1er/2e principe sur système ouvert).',
    ],
    theoremesExigibles: [
      'Condition d’auto-oscillation de Barkhausen, formule de Fresnel et loi de Fourier j_Q = -λ grad T.',
    ],
    horsProgramme: [
      'Conception analogique sur silicium (transistors MOS submicroniques) et diffraction de Fresnel quantitative.',
    ],
  },

  // ───────── CHIMIE PSI ─────────
  {
    id: 'psi-chimie-thermo-electro',
    matiere: 'chimie',
    niveau: 'psi',
    titre: 'Thermochimie, électrochimie, corrosion et courbes i-E',
    keywords: ['thermochimie', 'enthalpie', 'entropie', 'gibbs', 'affinite', 'vant', 'hoff', 'electrochimie', 'courbe', 'i-e', 'corrosion', 'passivation', 'anodique', 'cathodique', 'pile', 'electrolyse', 'faraday', 'nernst', 'diagramme', 'ellingham'],
    capacites: [
      'Étudier équilibres chimiques avec Δ_rH°, Δ_rG°, loi de van ’t Hoff et diagrammes d’Ellingham (lecture des domaines de stabilité / réduction).',
      'Exploiter courbes courant-potentiel (i-E), corrosion humide, protection cathodique/anode sacrificielle et rendement faradique d’une électrolyse.',
    ],
    theoremesExigibles: [
      'Loi de van ’t Hoff, Δ_rG° = -RT ln K°(T) et lois de Faraday pour l’électrolyse.',
    ],
    horsProgramme: [
      'Cinétique électrochimique Butler-Volmer quantitative.',
    ],
  },

  // ───────── SCIENCES DE L'INGÉNIEUR (S2I) PSI ─────────
  {
    id: 'psi-si-dynamique-rdm',
    matiere: 'si',
    niveau: 'psi',
    titre: 'Dynamique du solide, équilibrage, hyperstatisme et RDM',
    keywords: ['dynamique', 'pfd', 'cinetique', 'inertie', 'matrice', 'huygens', 'equilibrage', 'tec', 'hyperstatisme', 'mobilite', 'statique', 'rdm', 'cohesion', 'torseur', 'effort', 'tranchant', 'moment', 'flechissant', 'traction', 'torsion', 'flexion', 'contrainte', 'hooke'],
    capacites: [
      'Mener l’étude dynamique complète d’un mécanisme (torseurs cinétique/dynamique, matrice d’inertie, Huygens, équilibrage statique/dynamique, TEC).',
      'Déterminer degré d’hyperstatisme et mobilités, et calculer le torseur de cohésion d’une poutre (traction, torsion, flexion plane simple, loi de Hooke).',
    ],
    theoremesExigibles: [
      'PFD, théorème de l’énergie cinétique, formule de mobilité/hyperstatisme et relation de Navier σ = -M_f y / I.',
    ],
    horsProgramme: [
      'Mécanique des milieux continus 3D non linéaire et éléments finis complets.',
    ],
  },
  {
    id: 'psi-si-asservissement-electrotech',
    matiere: 'si',
    niveau: 'psi',
    titre: 'Asservissements, correcteurs, électronique de puissance et moteurs',
    keywords: ['slci', 'correcteur', 'pid', 'avance', 'retard', 'bode', 'black', 'nyquist', 'marge', 'phase', 'gain', 'stabilite', 'precision', 'hacheur', 'onduleur', 'redresseur', 'mlI', 'pwm', 'mcc', 'moteur', 'synchrone', 'asynchrone', 'glissement', 'champ', 'tournant'],
    capacites: [
      'Dimensionner des correcteurs P, PI, PD, PID ou à avance de phase pour assurer stabilité (marges), précision et rapidité.',
      'Analyser convertisseurs statiques (hacheur, onduleur MLI, redresseur) et moteurs électriques (MCC, asynchrone à glissement, synchrone).',
    ],
    theoremesExigibles: [
      'Critère du revers (marges de gain/phase), glissement g = (Ω_s - Ω)/Ω_s et bilan de puissance d’une machine asynchrone.',
    ],
    horsProgramme: [
      'Synthèse H∞ / commande prédictive MPC et convertisseurs résonants haute fréquence.',
    ],
  },
  {
    id: 'psi-si-sed-sysml',
    matiere: 'si',
    niveau: 'psi',
    titre: 'Ingénierie système SysML et systèmes à événements discrets (PSI)',
    keywords: ['sysml', 'exigence', 'ibd', 'bdd', 'stm', 'etat', 'transition', 'logique', 'combinatoire', 'sequentielle', 'chronogramme', 'grafcet', 'capteur', 'chaine', 'energie'],
    capacites: [
      'Relier exigences chiffrées, architecture structurelle (SysML), simulation multiphysique et diagrammes d’états/chronogrammes.',
      'Valider l’écart entre performances attendues, simulées et mesurées.',
    ],
    theoremesExigibles: [
      'Règles d’évolution d’un diagramme d’états (stm) et lois de De Morgan.',
    ],
    horsProgramme: [
      'Synthèse VHDL/FPGA industrielle.',
    ],
  },

  // ───────── INFORMATIQUE (ITC) PSI ─────────
  {
    id: 'psi-info-itc',
    matiere: 'informatique',
    niveau: 'psi',
    titre: 'Informatique tronc commun PSI : graphes, DP, jeux et SQL',
    keywords: ['python', 'graphe', 'bfs', 'dfs', 'dijkstra', 'astar', 'programmation', 'dynamique', 'glouton', 'minmax', 'alphabeta', 'knn', 'kmeans', 'sql', 'join', 'group', 'by', 'euler', 'rk4', 'numerique'],
    capacites: [
      'Résoudre des problèmes algorithmiques (graphes BFS/DFS/Dijkstra, DP, gloutons, minimax/alpha-bêta, k-NN/k-means).',
      'Maîtriser méthodes numériques Python (Euler, résolution de systèmes linéaires) et requêtes SQL relationnelles.',
    ],
    theoremesExigibles: [
      'Correction de Dijkstra (poids ≥ 0) et ordre de convergence de la méthode d’Euler explicite.',
    ],
    horsProgramme: [
      'Optimisation stochastique profonde et systèmes distribués complexes.',
    ],
  },
];
