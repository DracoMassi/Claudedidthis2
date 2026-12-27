import { MP_PROGRAMME } from './programmesMp';
import { PCSI_PROGRAMME } from './programmesPcsi';
import { PSI_PROGRAMME } from './programmesPsi';

export type ProgramNiveau = 'mpsi' | 'pcsi' | 'mp' | 'psi';

export const SUPPORTED_PROGRAM_NIVEAUX: readonly ProgramNiveau[] = ['mpsi', 'pcsi', 'mp', 'psi'];

export const PROGRAM_NIVEAU_LABELS: Record<ProgramNiveau, string> = {
  mpsi: 'MPSI',
  pcsi: 'PCSI',
  mp: 'MP',
  psi: 'PSI',
};

export type ProgramEntry = {
  id: string;
  matiere: 'maths' | 'physique' | 'chimie' | 'si' | 'informatique';
  niveau: ProgramNiveau;
  titre: string;
  keywords: string[];
  capacites: string[];
  theoremesExigibles: string[];
  horsProgramme: string[];
};

export function isProgramNiveau(niveau: string): niveau is ProgramNiveau {
  return SUPPORTED_PROGRAM_NIVEAUX.includes(niveau.trim().toLowerCase() as ProgramNiveau);
}

export function getProgrammeLabel(niveau: string): string {
  const key = niveau.trim().toLowerCase() as ProgramNiveau;
  return PROGRAM_NIVEAU_LABELS[key] ?? niveau.toUpperCase();
}

/**
 * Extraits structurés des programmes officiels de MPSI (BO CPGE 2021) :
 * attentes exactes, démonstrations exigibles et bornes strictes (hors-programme).
 * Couvre les 5 matières scientifiques : Mathématiques, Physique, Chimie, S2I et Informatique.
 */
export const MPSI_PROGRAMME: ProgramEntry[] = [
  // ───────── MATHÉMATIQUES MPSI ─────────
  {
    id: 'mpsi-maths-logique',
    matiere: 'maths',
    niveau: 'mpsi',
    titre: 'Raisonnement, ensembles, applications et relations',
    keywords: ['logique', 'quantificateur', 'recurrence', 'ensemble', 'application', 'injection', 'surjection', 'bijection', 'equivalence', 'ordre', 'analyse', 'synthese'],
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
    id: 'mpsi-maths-calcul-alg',
    matiere: 'maths',
    niveau: 'mpsi',
    titre: 'Calculs algébriques, sommes, produits et systèmes linéaires',
    keywords: ['somme', 'produit', 'telescopage', 'indexation', 'newton', 'binome', 'factorisation', 'systeme', 'lineaire', 'pivot', 'gauss', 'coefficient', 'binomial', 'inegalite', 'triangulaire'],
    capacites: [
      'Manipuler les symboles ∑ et ∏ (changement d’indice, télescopage, inversion de sommes doubles).',
      'Appliquer la formule du binôme de Newton et la factorisation de a^n - b^n.',
      'Résoudre un système linéaire par l’algorithme du pivot de Gauss (opérations élémentaires, discussion selon un paramètre).',
    ],
    theoremesExigibles: [
      'Formule du binôme de Newton, sommes géométriques et somme des k, k², k³.',
      'Conservation des solutions d’un système linéaire par opérations élémentaires sur les lignes.',
    ],
    horsProgramme: [
      'Théorie générale des matrices creuses et factorisations numériques LU/Cholesky (sauf mise en œuvre simple en info).',
    ],
  },
  {
    id: 'mpsi-maths-fonctions-usuelles',
    matiere: 'maths',
    niveau: 'mpsi',
    titre: 'Fonctions usuelles et étude de fonctions',
    keywords: ['exponentielle', 'logarithme', 'puissance', 'hyperbolique', 'cosh', 'sinh', 'tanh', 'arcsin', 'arccos', 'arctan', 'trigonometrie', 'parite', 'periodicite', 'bijection', 'derivee'],
    capacites: [
      'Maîtriser domaine, dérivée, variations, limites et équivalents de exp, ln, x^α, sh, ch, th.',
      'Manipuler les fonctions circulaires réciproques arcsin, arccos, arctan (domaines exacts, formules de composition).',
      'Résoudre des équations et inéquations trigonométriques et étudier des courbes planes y = f(x).',
    ],
    theoremesExigibles: [
      'Dérivées exactes de arcsin, arccos, arctan et identités classiques (arcsin x + arccos x = π/2, arctan x + arctan(1/x) = ±π/2).',
    ],
    horsProgramme: [
      'Fonctions hyperboliques réciproques (argsh, argch, argth) comme formules exigibles par cœur (peuvent être introduites en exercice).',
    ],
  },
  {
    id: 'mpsi-maths-complexes',
    matiere: 'maths',
    niveau: 'mpsi',
    titre: 'Nombres complexes et trigonométrie',
    keywords: ['complexe', 'module', 'argument', 'moivre', 'euler', 'racine', 'unite', 'similitude', 'trigonometrie', 'rotation', 'homothetie', 'translation'],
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
    keywords: ['primitive', 'integral', 'equation', 'differentielle', 'edl', 'cauchy', 'variation', 'constante', 'ipp', 'changement', 'variable'],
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
    keywords: ['reel', 'borne', 'superieure', 'suite', 'convergence', 'monotone', 'adjacente', 'bolzano', 'weierstrass', 'recurrente', 'negligeable', 'equivalent', 'densite'],
    capacites: [
      'Utiliser la propriété de la borne supérieure dans R et la caractérisation séquentielle (densité de Q et R\\Q).',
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
    titre: 'Dérivabilité, convexité, Taylor et développements limités',
    keywords: ['derivee', 'rolle', 'accroissements', 'finis', 'taf', 'taylor', 'young', 'lagrange', 'developpement', 'limite', 'dl', 'convexe', 'convexite', 'jensen', 'leibniz'],
    capacites: [
      'Maîtriser la formule de Leibniz et les opérations sur les DL (somme, produit, quotient, composition, intégration).',
      'Calculer des limites, positions relatives et asymptotes à l’aide de DL.',
      'Exploiter la convexité (inégalité de Jensen, cordes, dérivée seconde, positions relatives par rapport aux tangentes).',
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
    keywords: ['arithmetique', 'euclide', 'pgcd', 'ppcm', 'bezout', 'gauss', 'premier', 'congruence', 'fermat', 'groupe', 'anneau', 'corps', 'lagrange', 'permutation', 'signature'],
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
      'Factoriser dans C[X] et dans R[X] ; relier coefficients et racines (Viète).',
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
    titre: 'Espaces vectoriels, dimension finie et applications linéaires',
    keywords: ['espace', 'vectoriel', 'sous-espace', 'somme', 'directe', 'supplementaire', 'famille', 'libre', 'generatrice', 'base', 'dimension', 'rang', 'application', 'lineaire', 'noyau', 'image', 'projecteur', 'symetrie', 'isomorphisme'],
    capacites: [
      'Montrer qu’une famille est libre/génératrice/base ; utiliser le théorème de la base incomplète et la formule de Grassmann.',
      'Appliquer le théorème du rang, caractériser projecteurs (p² = p) et symétries (s² = id).',
      'Manipuler sommes directes, sous-espaces supplémentaires et formes linéaires (hyperplans).',
    ],
    theoremesExigibles: [
      'Théorème du rang (dim E = dim Ker u + rg u) avec démonstration.',
      'Équivalence des caractérisations d’un isomorphisme en dimension finie égale.',
      'Formule de Grassmann : dim(F + G) = dim F + dim G - dim(F ∩ G).',
    ],
    horsProgramme: [
      'Réduction des endomorphismes (valeurs propres, diagonalisation, trigonalisation, Cayley-Hamilton sont au programme de MP, hors programme MPSI).',
    ],
  },
  {
    id: 'mpsi-maths-matrices-det',
    matiere: 'maths',
    niveau: 'mpsi',
    titre: 'Matrices, changements de base et déterminants',
    keywords: ['matrice', 'passage', 'changement', 'base', 'semblable', 'equivalente', 'rang', 'trace', 'determinant', 'cramer', 'pivot', 'vandermonde', 'comatrice', 'inverse'],
    capacites: [
      'Écrire la matrice d’une application linéaire et effectuer des changements de base (B = P^{-1}AP ou Q^{-1}AP).',
      'Calculer rang, trace et inverse d’une matrice par pivot de Gauss.',
      'Calculer des déterminants (développement par rapport à une ligne/colonne, opérations élémentaires, Vandermonde, déterminant par blocs triangulaires).',
    ],
    theoremesExigibles: [
      'Caractérisation de l’inversibilité par det(A) ≠ 0, multiplicativité det(AB) = det(A)det(B) et invariance par similitude.',
    ],
    horsProgramme: [
      'Polynôme caractéristique, valeurs propres et réduction (programme de MP).',
    ],
  },
  {
    id: 'mpsi-maths-euclidien',
    matiere: 'maths',
    niveau: 'mpsi',
    titre: 'Espaces préhilbertiens réels et espaces euclidiens',
    keywords: ['produit', 'scalaire', 'prehilbertien', 'euclidien', 'cauchy', 'schwarz', 'orthogonal', 'gram', 'schmidt', 'projection', 'isometrie', 'orthogonale', 'pythagore'],
    capacites: [
      'Appliquer Cauchy-Schwarz et Minkowski, manipuler identités de polarisation et théorème de Pythagore.',
      'Construire une base orthonormée par le procédé de Gram-Schmidt.',
      'Calculer le projeté orthogonal et la distance à un sous-espace vectoriel ; étudier les matrices orthogonales O(n) et isométries vectorielles.',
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
    titre: 'Intégration sur un segment et sommes de Riemann',
    keywords: ['integration', 'integrale', 'riemann', 'somme', 'taylor', 'reste', 'continu', 'morceaux', 'subdivision', 'darboux'],
    capacites: [
      'Utiliser linéarité, positivité, relation de Chasles et inégalité de Cauchy-Schwarz intégrale.',
      'Manipuler sommes de Riemann pour calculer des limites.',
      'Appliquer la formule de Taylor avec reste intégral (par récurrence et IPP).',
    ],
    theoremesExigibles: [
      'Théorème fondamental de l’analyse (dérivée de x ↦ ∫_a^x f(t) dt).',
      'Formule de Taylor avec reste intégral et convergence des sommes de Riemann pour f continue.',
    ],
    horsProgramme: [
      'Intégrale de Lebesgue et intégrales généralisées sur un intervalle quelconque (programme de MP).',
    ],
  },
  {
    id: 'mpsi-maths-series',
    matiere: 'maths',
    niveau: 'mpsi',
    titre: 'Séries numériques',
    keywords: ['serie', 'numerique', 'convergence', 'absolue', 'riemann', 'comparaison', 'reste', 'partielle', 'telescopique', 'geometrique', 'exponentielle', 'alternee'],
    capacites: [
      'Déterminer la nature d’une série numérique (termes positifs, équivalents, négligeabilité, comparaison série-intégrale).',
      'Utiliser le lien suite-série (séries télescopiques) et la convergence absolue.',
      'Estimer sommes partielles et restes via comparaison série-intégrale.',
    ],
    theoremesExigibles: [
      'Convergence des séries géométriques et des séries de Riemann ∑ 1/n^α (α > 1).',
      'Convergence absolue ⇒ convergence ; critère spécial des séries alternées (selon progression MPSI/MP — vérifier le poly du prof).',
    ],
    horsProgramme: [
      'Séries de fonctions, convergence uniforme, séries entières et séries de Fourier (programme de MP).',
    ],
  },
  {
    id: 'mpsi-maths-probas',
    matiere: 'maths',
    niveau: 'mpsi',
    titre: 'Dénombrement et probabilités sur un univers fini',
    keywords: ['denombrement', 'combinaison', 'probabilite', 'conditionnelle', 'bayes', 'independance', 'variable', 'aleatoire', 'esperance', 'variance', 'covariance', 'binomiale', 'bernoulli', 'markov', 'bienayme', 'tchebychev'],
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
    id: 'mpsi-phys-signaux',
    matiere: 'physique',
    niveau: 'mpsi',
    titre: 'Oscillateur harmonique, propagation d’un signal et superposition',
    keywords: ['oscillateur', 'harmonique', 'ressort', 'pendule', 'propagation', 'onde', 'progressive', 'stationnaire', 'retard', 'dephasage', 'superposition', 'interference', 'celerite', 'longueur', 'fourier', 'spectre', 'battement'],
    capacites: [
      'Établir et résoudre l’équation différentielle de l’oscillateur harmonique (mécanique ou électrique) et son bilan énergétique.',
      'Modéliser une onde progressive 1D s(x,t) = f(t - x/c), relier déphasage, retard, période et longueur d’onde.',
      'Étudier la superposition de deux ondes sinusoïdales (interférences constructives/destructives, ondes stationnaires sur une corde).',
    ],
    theoremesExigibles: [
      'Conditions d’interférences constructives et destructives en fonction de la différence de marche ou du déphasage.',
      'Fréquences propres (harmoniques) d’une onde stationnaire fixée aux deux extrémités.',
    ],
    horsProgramme: [
      'Équation de d’Alembert 3D, diffraction quantitative de Fraunhofer et transformée de Fourier continue (vues en MP).',
    ],
  },
  {
    id: 'mpsi-phys-optique',
    matiere: 'physique',
    niveau: 'mpsi',
    titre: 'Optique géométrique',
    keywords: ['optique', 'descartes', 'refraction', 'reflexion', 'totale', 'lentille', 'miroir', 'gauss', 'conjugaison', 'grandissement', 'oeil', 'appareil', 'fibre'],
    capacites: [
      'Appliquer les lois de Snell-Descartes et la condition de réflexion totale (fibre optique).',
      'Tracer des rayons à travers une lentille mince convergente/divergente ou un miroir sphérique dans les conditions de Gauss.',
      'Appliquer les relations de conjugaison et grandissement de Descartes et Newton.',
    ],
    theoremesExigibles: [
      'Conditions de stigmatisme approché de Gauss ; formules de conjugaison des lentilles minces.',
    ],
    horsProgramme: [
      'Optique ondulatoire (interféromètre de Michelson, diffraction quantitative, réseau — vus en MP).',
    ],
  },
  {
    id: 'mpsi-phys-quantique',
    matiere: 'physique',
    niveau: 'mpsi',
    titre: 'Introduction à la mécanique quantique',
    keywords: ['quantique', 'photon', 'planck', 'broglie', 'dualite', 'heisenberg', 'incertitude', 'schrodinger', 'puits', 'potentiel', 'quantification', 'energie', 'spectre'],
    capacites: [
      'Relier énergie et quantité de mouvement du photon (E = hν, p = h/λ) et calculer la longueur d’onde de de Broglie.',
      'Utiliser qualitativement les inégalités de Heisenberg temps-énergie et position-impulsion (Δx·Δp_x ≳ ħ/2).',
      'Interpréter la quantification des niveaux d’énergie d’une particule confinée dans un puits infini 1D.',
    ],
    theoremesExigibles: [
      'Relation de de Broglie λ = h/p et niveaux d’énergie E_n = n²h²/(8mL²) du puits infini 1D.',
    ],
    horsProgramme: [
      'Résolution générale de l’équation de Schrödinger 3D, opérateurs hermitiens, spin et effet tunnel quantitatif.',
    ],
  },
  {
    id: 'mpsi-phys-elec',
    matiere: 'physique',
    niveau: 'mpsi',
    titre: 'Signaux, circuits linéaires, RSF et filtrage',
    keywords: ['circuit', 'kirchhoff', 'arqs', 'rc', 'rl', 'rlc', 'oscillateur', 'regime', 'sinusoidal', 'force', 'rsf', 'impedance', 'resonance', 'filtre', 'bode', 'passe-bas', 'passe-bande', 'millman', 'thevenin'],
    capacites: [
      'Établir et résoudre l’équation différentielle d’un circuit du 1er ou 2e ordre (régimes libre et forcé, facteur de qualité Q).',
      'Passer en notation complexe en RSF, tracer les diagrammes de Bode asymptotiques.',
      'Identifier la nature et la fréquence de coupure d’un filtre linéaire et son action sur un signal périodique.',
    ],
    theoremesExigibles: [
      'Lois de Kirchhoff, pont diviseur, théorème de Millman / Superposition en linéaire.',
      'Condition et bande passante de résonance en intensité et en tension pour le RLC série.',
    ],
    horsProgramme: [
      'Transformée de Laplace formelle en physique (réservée à la SI) et quadripôles avancés.',
    ],
  },
  {
    id: 'mpsi-phys-particule-eb',
    matiere: 'physique',
    niveau: 'mpsi',
    titre: 'Mouvement d’une particule chargée dans E et B',
    keywords: ['lorentz', 'particule', 'chargee', 'electrique', 'magnetique', 'cyclotron', 'helice', 'wien', 'deviation', 'puissance', 'vitesse'],
    capacites: [
      'Écrire la force de Lorentz F = q(E + v ∧ B) et vérifier que la force magnétique ne travaille pas.',
      'Résoudre le mouvement dans un champ E uniforme (parabole) ou B uniforme (cercle / hélice, pulsation cyclotron ω_c = |q|B/m).',
      'Expliquer le principe d’un filtre de vitesse (sélecteur de Wien) ou d’un spectromètre de masse.',
    ],
    theoremesExigibles: [
      'Rayon et pulsation cyclotron ; conservation de l’énergie cinétique dans un champ B statique pur.',
    ],
    horsProgramme: [
      'Effets relativistes à grande vitesse et rayonnement synchrotron quantitatif.',
    ],
  },
  {
    id: 'mpsi-phys-meca',
    matiere: 'physique',
    niveau: 'mpsi',
    titre: 'Mécanique du point, énergie, moment cinétique et forces centrales',
    keywords: ['mecanique', 'pfd', 'newton', 'cinematique', 'referentiel', 'energie', 'cinetique', 'potentielle', 'moment', 'cinetique', 'kepler', 'force', 'centrale', 'satellite', 'portrait', 'phase', 'frenet'],
    capacites: [
      'Exprimer position, vitesse, accélération en coordonnées cartésiennes, cylindriques et sphériques (et repère de Frenet).',
      'Utiliser PFD, théorème de l’énergie mécanique et portraits de phase (positions d’équilibre et stabilité).',
      'Appliquer le théorème du moment cinétique ; étudier un mouvement à force centrale newtonienne (lois de Kepler, énergie potentielle effective).',
    ],
    theoremesExigibles: [
      'Conservation du moment cinétique et loi des aires pour un mouvement à force centrale.',
      'Trois lois de Kepler et expression de l’énergie mécanique sur une orbite circulaire ou elliptique.',
    ],
    horsProgramme: [
      'Mécanique analytique (Lagrangien / Hamiltonien) et mécanique dans un référentiel non galiléen (Coriolis/entraînement vus en MP/PC/PSI).',
    ],
  },
  {
    id: 'mpsi-phys-solide-rotation',
    matiere: 'physique',
    niveau: 'mpsi',
    titre: 'Solide en rotation autour d’un axe fixe',
    keywords: ['solide', 'rotation', 'axe', 'fixe', 'inertie', 'moment', 'couple', 'tmc', 'pendule', 'pesant', 'torsion', 'energie', 'cinetique', 'liaison', 'pivot'],
    capacites: [
      'Appliquer le théorème du moment cinétique scalaire (J_Δ dω/dt = ∑ M_Δ) pour un solide en rotation autour d’un axe fixe.',
      'Calculer l’énergie cinétique E_c = ½ J_Δ ω² et le travail/puissance d’un couple.',
      'Établir l’équation du pendule pesant (petits angles et portrait de phase).',
    ],
    theoremesExigibles: [
      'TMC scalaire autour d’un axe fixe et théorème de l’énergie cinétique en rotation.',
    ],
    horsProgramme: [
      'Tenseur d’inertie complet et précession gyroscopique quelconque en physique MPSI (la matrice d’inertie est vue en SI / spé).',
    ],
  },
  {
    id: 'mpsi-phys-fluides',
    matiere: 'physique',
    niveau: 'mpsi',
    titre: 'Statique des fluides',
    keywords: ['statique', 'fluide', 'pression', 'hydrostatique', 'archimede', 'poussee', 'barometrique', 'atmosphere', 'isotherme', 'gradient', 'manometre'],
    capacites: [
      'Appliquer la relation fondamentale de la statique des fluides (grad P = ρ g) en coordonnées cartésiennes.',
      'Calculer la pression dans un fluide incompressible (P + ρgz = cte) et dans une atmosphère isotherme de gaz parfait.',
      'Évaluer la poussée d’Archimède et la résultante des forces de pression sur une paroi plane simple.',
    ],
    theoremesExigibles: [
      'Loi fondamentale de l’hydrostatique, loi barométrique exponentielle et théorème d’Archimède.',
    ],
    horsProgramme: [
      'Dynamique des fluides (équations d’Euler, Navier-Stokes, Bernoulli — vues en PC/PSI).',
    ],
  },
  {
    id: 'mpsi-phys-thermo',
    matiere: 'physique',
    niveau: 'mpsi',
    titre: 'Thermodynamique : 1er & 2e principes, machines et corps pur',
    keywords: ['thermodynamique', 'gaz', 'parfait', 'premier', 'principe', 'enthalpie', 'second', 'entropie', 'carnot', 'machine', 'rendement', 'corps', 'pur', 'clapeyron', 'transition', 'phase', 'laplace'],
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
    keywords: ['induction', 'faraday', 'lenz', 'flux', 'laplace', 'rails', 'auto-induction', 'mutuelle', 'electromoteur', 'champ', 'magnetique', 'solenoide'],
    capacites: [
      'Calculer un champ magnétique simple (solénoïde infini, spire), une force de Laplace et une f.é.m. induite par loi de Faraday.',
      'Coupler équations électrique et mécanique (rails de Laplace, haut-parleur, spire en rotation, conversion électromécanique).',
      'Exploiter l’auto-induction (L) et l’induction mutuelle (M) dans un bilan énergétique.',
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
    id: 'mpsi-chimie-transformation',
    matiere: 'chimie',
    niveau: 'mpsi',
    titre: 'Transformation chimique, avancement et équilibre chimique',
    keywords: ['transformation', 'avancement', 'quotient', 'reaction', 'constante', 'equilibre', 'activite', 'evolution', 'optimisation', 'stoechiometrie', 'rendement', 'tableau'],
    capacites: [
      'Dresser un tableau d’avancement, exprimer les activités chimiques (soluté, gaz parfait, phase condensée pure).',
      'Calculer le quotient de réaction Q_r et prévoir le sens d’évolution spontanée par comparaison avec K°(T).',
      'Optimiser un procédé chimique (excès de réactif, retrait de produit, rupture d’équilibre).',
    ],
    theoremesExigibles: [
      'Loi d’action de masse à l’équilibre : Q_{r,eq} = K°(T) et critère d’évolution Q_r < K° ⇒ sens direct.',
    ],
    horsProgramme: [
      'Thermochimie complète des grandeurs standard de réaction Δ_rG°, Δ_rH°, loi de van ’t Hoff (programme de spé / PCSI selon détail).',
    ],
  },
  {
    id: 'mpsi-chimie-cinetique',
    matiere: 'chimie',
    niveau: 'mpsi',
    titre: 'Cinétique chimique et mécanismes réactionnels',
    keywords: ['cinetique', 'vitesse', 'ordre', 'demi-reaction', 'arrhenius', 'aeqs', 'mecanisme', 'catalyse', 'degenerescence', 'acte', 'elementaire'],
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
    titre: 'Architecture de la matière, Lewis/VSEPR et cristallographie',
    keywords: ['atome', 'quantique', 'configuration', 'klechkowski', 'pauli', 'hund', 'lewis', 'vsepr', 'geometrie', 'polarite', 'cristal', 'maille', 'compacite', 'cfc', 'cc', 'ionique', 'alliage', 'defaut', 'nacl', 'cscl'],
    capacites: [
      'Établir configuration électronique (Klechkowski, Pauli, Hund, exceptions Cr/Cu), schéma de Lewis, mésomérie et géométrie VSEPR.',
      'Calculer multiplicité Z, coordinence, compacité et masse volumique dans les mailles cubique simple, CC, CFC et cristaux ioniques usuels (NaCl, CsCl, ZnS blende).',
      'Identifier alliages de substitution/insertion et défauts ponctuels (lacunes, sites interstitiels octaédriques/tétraédriques).',
    ],
    theoremesExigibles: [
      'Compacité maximale π√2/6 ≈ 0,74 pour le réseau CFC (empilement compact) et π√3/8 ≈ 0,68 pour le CC.',
    ],
    horsProgramme: [
      'Théorie quantitative des orbitales moléculaires (diagrammes d’OM complexes vus selon options/spé).',
    ],
  },
  {
    id: 'mpsi-chimie-solutions',
    matiere: 'chimie',
    niveau: 'mpsi',
    titre: 'Équilibres acido-basiques, oxydoréduction et diagrammes E-pH',
    keywords: ['solution', 'acide', 'base', 'ph', 'pka', 'tampon', 'titrage', 'oxydoreduction', 'nernst', 'potentiel', 'pourbaix', 'eph', 'predominance', 'dismutation', 'corrosion'],
    capacites: [
      'Prévoir une réaction acido-basique ou d’oxydo-réduction (méthode de la réaction prépondérante) et calculer un pH.',
      'Utiliser la formule de Nernst et exploiter un titrage (équivalence, choix d’indicateur, suivi pH-métrique/conductimétrique).',
      'Construire et lire un diagramme potentiel-pH (domaines d’immunité, corrosion, passivation, dismutation).',
    ],
    theoremesExigibles: [
      'Relation de Henderson-Hasselbalch pH = pKa + log([A-]/[AH]) et formule de Nernst.',
    ],
    horsProgramme: [
      'Thermochimie avancée des électrolytes non idéaux (coefficients d’activité Debye-Hückel).',
    ],
  },
  {
    id: 'mpsi-chimie-precipitation',
    matiere: 'chimie',
    niveau: 'mpsi',
    titre: 'Précipitation, solubilité, influence du pH et complexation',
    keywords: ['precipitation', 'solubilite', 'ks', 'pks', 'ion', 'commun', 'complexation', 'kf', 'kd', 'existence', 'ph', 'dissolution'],
    capacites: [
      'Prévoir l’apparition ou la dissolution d’un précipité via Q_r et K_s ; tracer un diagramme d’existence.',
      'Calculer une solubilité s avec effet d’ion commun ou en fonction du pH (ions acido-basiques).',
      'Écrire la constante de formation K_f (ou dissociation K_d) d’un complexe et son impact sur la solubilité.',
    ],
    theoremesExigibles: [
      'Condition de précipitation Q_r > K_s et relation K_s = [M^{n+}]^a [X^{m-}]^b à saturation.',
    ],
    horsProgramme: [
      'Théorie du champ cristallin quantitative et spectroscopie UV-visible avancée des complexes.',
    ],
  },

  // ───────── SCIENCES DE L'INGÉNIEUR (S2I) MPSI ─────────
  {
    id: 'mpsi-si-ingenierie',
    matiere: 'si',
    niveau: 'mpsi',
    titre: 'Ingénierie système, SysML et cahier des charges',
    keywords: ['sysml', 'ingenierie', 'systeme', 'exigence', 'req', 'cas', 'utilisation', 'bdd', 'ibd', 'sequence', 'cahier', 'charges', 'ecart', 'performance', 'fonctionnelle', 'structurelle'],
    capacites: [
      'Lire et compléter les diagrammes SysML exigibles : exigences (req), cas d’utilisation (uc), blocs (bdd/ibd), séquence (sd).',
      'Identifier les flux matière/énergie/information et caractériser les écarts entre système souhaité, simulé et réel.',
      'Rédiger une exigence mesurable avec critère et niveau chiffré.',
    ],
    theoremesExigibles: [
      'Distinction stricte entre analyse fonctionnelle (besoin, critères, niveaux) et architecture structurelle (blocs, ports, flux).',
    ],
    horsProgramme: [
      'Méthodes industrielles avancées de gestion de projet (cycle V complet détaillé hors besoins d’analyse).',
    ],
  },
  {
    id: 'mpsi-si-chaines',
    matiere: 'si',
    niveau: 'mpsi',
    titre: 'Chaînes d’énergie, d’information et transmissions mécaniques',
    keywords: ['chaine', 'energie', 'information', 'actionneur', 'capteur', 'hacheur', 'reducteur', 'engrenage', 'train', 'epicycloidal', 'willis', 'vis', 'ecrou', 'poulie', 'courroie', 'rendement', 'moteur', 'mcc'],
    capacites: [
      'Identifier les fonctions génériques : Alimenter, Distribuer, Convertir, Transmettre / Acquérir, Traiter, Communiquer.',
      'Calculer rapports de transmission et rendements pour engrenages, trains épicycloïdaux (formule de Willis), systèmes vis-écrou et poulies-courroies.',
      'Modéliser une machine à courant continu (MCC) : u = Ri + e, e = K_e ω, C_m = K_t i.',
    ],
    theoremesExigibles: [
      'Formule de Willis pour un train épicycloïdal : (ω_s - ω_ps)/(ω_e - ω_ps) = (-1)^n ∏ Z_men / ∏ Z_menées.',
      'Relation de puissance P = C ω = F v et rendement global η = P_sortie / P_entrée.',
    ],
    horsProgramme: [
      'Dimensionnement complet à la fatigue des dentures (ISO 6336) et commande vectorielle avancée des machines synchrones.',
    ],
  },
  {
    id: 'mpsi-si-cinematique',
    matiere: 'si',
    niveau: 'mpsi',
    titre: 'Géométrie, torseurs cinématiques et cinématique du solide',
    keywords: ['cinematique', 'torseur', 'solide', 'liaison', 'graphe', 'fermeture', 'geometrique', 'varignon', 'roulement', 'sans', 'glissement', 'rsg', 'composition', 'vitesse', 'acceleration', 'loi', 'entree', 'sortie', 'figure', 'calcul', 'parametrage'],
    capacites: [
      'Paramétrer un mécanisme (repères, figures de calcul), tracer le graphe des liaisons et écrire les torseurs cinématiques de chaque liaison normalisée.',
      'Appliquer la formule de Varignon (changement de point d’un torseur) et la fermeture cinématique sur une chaîne fermée.',
      'Traduire une condition de roulement sans glissement (RSG : V(I ∈ S1/S2) = 0) et déterminer la loi entrée-sortie.',
    ],
    theoremesExigibles: [
      'Équiprojectivité et champ des vitesses d’un solide indéformable (relation de Varignon).',
      'Composition des vecteurs vitesses de rotation, vitesses et accélérations (avec accélération de Coriolis en cinématique SI).',
    ],
    horsProgramme: [
      'Cinématique analytique des robots redondants à plus de 6 axes sans guidance (matrices jacobiennes avancées vues en spé).',
    ],
  },
  {
    id: 'mpsi-si-statique',
    matiere: 'si',
    niveau: 'mpsi',
    titre: 'Statique du solide, liaisons, torseurs d’efforts et frottements',
    keywords: ['statique', 'pfs', 'isolement', 'bilan', 'ame', 'torseur', 'effort', 'action', 'mecanique', 'liaison', 'parfaite', 'frottement', 'coulomb', 'adherence', 'hyperstatisme', 'mobilite', 'graphe', 'structure', 'equilibre'],
    capacites: [
      'Isoler un solide ou ensemble de solides, réaliser le bilan des actions mécaniques extérieures (BAME) et écrire les torseurs d’actions transmissibles par les liaisons parfaites.',
      'Appliquer le Principe Fondamental de la Statique (PFS : 6 équations scalaires) et choisir judicieusement le point de réduction des moments.',
      'Modéliser le frottement sec par les lois de Coulomb (adhérence ||T|| ≤ f ||N||, glissement ||T|| = f ||N|| opposé à V_g) et étudier l’arc-boutement.',
    ],
    theoremesExigibles: [
      'Principe Fondamental de la Statique (PFS) : ∑ {T_{ext→S}} = {0} et principe des actions mutuelles.',
      'Théorème des deux forces et des trois forces coplanaires pour la statique plane.',
    ],
    horsProgramme: [
      'Élasticité 3D et calculs aux éléments finis (RDM complète traitée en PSI/PT selon filière).',
    ],
  },
  {
    id: 'mpsi-si-dynamique',
    matiere: 'si',
    niveau: 'mpsi',
    titre: 'Dynamique du solide, inertie et approche énergétique',
    keywords: ['dynamique', 'pfd', 'cinetique', 'inertie', 'matrice', 'huygens', 'theoreme', 'energie', 'puissance', 'tec', 'inertie', 'equivalente', 'couple', 'moteur', 'acceleration'],
    capacites: [
      'Déterminer centre de masse, matrice d’inertie (symétries, théorème d’Huygens) et torseurs cinétique et dynamique d’un solide.',
      'Appliquer le PFD ou le théorème de l’énergie cinétique / puissance (TEC) en prenant en compte les puissances intérieures dissipées (frottements, rendements).',
      'Calculer l’inertie équivalente ramenée sur l’arbre moteur.',
    ],
    theoremesExigibles: [
      'Théorème de l’énergie cinétique : dE_c/dt = P_{ext→E} + P_{int→E}.',
      'Théorème de Huygens et relation entre moment dynamique et dérivée du moment cinétique.',
    ],
    horsProgramme: [
      'Formalisme de Lagrange complet en MPSI S2I (on privilégie PFD et théorème de l’énergie cinétique).',
    ],
  },
  {
    id: 'mpsi-si-slci',
    matiere: 'si',
    niveau: 'mpsi',
    titre: 'Systèmes Linéaires Continus Invariants (SLCI) et asservissements',
    keywords: ['slci', 'laplace', 'transfert', 'ftbo', 'ftbf', 'black', 'bode', 'nyquist', 'stabilite', 'precision', 'rapidite', 'pid', 'correcteur', 'ordre', 'retard', 'erreur', 'statique', 'trainage'],
    capacites: [
      'Passer du domaine temporel au domaine de Laplace, simplifier un schéma-bloc (formule de Black).',
      'Identifier réponses indicielle et fréquentielle des systèmes du 1er et 2e ordre (K, τ, ω_0, z), tracer Bode asymptotique et réel.',
      'Évaluer stabilité (marges de gain/phase, pôles), précision (erreur statique/de traînage, théorème de la valeur finale) et rapidité (tr5%).',
    ],
    theoremesExigibles: [
      'Théorèmes de la valeur initiale et de la valeur finale, formule de Black FTBF = H/(1 + H·R).',
    ],
    horsProgramme: [
      'Synthèse optimale de correcteurs numériques discrets (transformée en z avancée).',
    ],
  },
  {
    id: 'mpsi-si-sed',
    matiere: 'si',
    niveau: 'mpsi',
    titre: 'Systèmes à événements discrets, logique et diagrammes d’états',
    keywords: ['sed', 'discret', 'logique', 'combinatoire', 'sequentielle', 'boole', 'karnaugh', 'chronogramme', 'stm', 'etat', 'transition', 'evenement', 'garde', 'grafcet', 'capteur'],
    capacites: [
      'Simplifier une fonction logique combinatoire (algèbre de Boole, tableau de Karnaugh) et lire un chronogramme.',
      'Lire, concevoir et vérifier un diagramme d’états SysML (stm) avec événements déclencheurs, conditions de garde et actions (entry/do/exit).',
      'Différencier logique combinatoire et logique séquentielle.',
    ],
    theoremesExigibles: [
      'Lois de De Morgan et règles d’évolution d’un diagramme d’états (exclusivité, franchissement de transition).',
    ],
    horsProgramme: [
      'Synthèse VHDL/FPGA et automates programmables industriels complexes.',
    ],
  },

  // ───────── INFORMATIQUE (ITC) MPSI ─────────
  {
    id: 'mpsi-info-python-complexite',
    matiere: 'informatique',
    niveau: 'mpsi',
    titre: 'Algorithmique en Python, invariants et complexité',
    keywords: ['python', 'algorithme', 'boucle', 'invariant', 'terminaison', 'correction', 'variant', 'complexite', 'grand', 'o', 'dichotomie', 'tableau', 'liste', 'cout'],
    capacites: [
      'Écrire et tracer des fonctions Python propres (listes, chaînes, boucles for/while, compréhension, gestion d’effets de bord et alias).',
      'Prouver terminaison (variant de boucle) et correction (invariant de boucle).',
      'Analyser la complexité temporelle et spatiale dans le pire cas en O(·), notamment recherche séquentielle et dichotomie.',
    ],
    theoremesExigibles: [
      'Complexité O(log n) de la recherche dichotomique sur un tableau trié.',
    ],
    horsProgramme: [
      'Programmation objet avancée, décorateurs et métaclasses en ITC MPSI.',
    ],
  },
  {
    id: 'mpsi-info-representation',
    matiere: 'informatique',
    niveau: 'mpsi',
    titre: 'Représentation des nombres entiers, flottants et codage',
    keywords: ['binaire', 'hexadecimal', 'complement', 'deux', 'entier', 'flottant', 'ieee', '754', 'mantisse', 'exposant', 'precision', 'arrondi', 'utf8', 'ascii', 'codage'],
    capacites: [
      'Convertir entre bases 2, 10 et 16 ; manipuler la représentation en complément à deux sur n bits.',
      'Comprendre la structure IEEE 754 (signe, exposant décalé, mantisse) et ses pièges (erreur d’arrondi, non-associativité, test d’égalité ==).',
      'Expliquer les principes du codage des caractères (ASCII / UTF-8).',
    ],
    theoremesExigibles: [
      'Bornes exactes des entiers signés en complément à deux sur n bits : [-2^{n-1}, 2^{n-1} - 1].',
    ],
    horsProgramme: [
      'Arithmétique multiprécision et circuits additionneurs matériels détaillés.',
    ],
  },
  {
    id: 'mpsi-info-recursivite',
    matiere: 'informatique',
    niveau: 'mpsi',
    titre: 'Récursivité, tris et méthode diviser pour régner',
    keywords: ['recursivite', 'pile', 'appel', 'tri', 'insertion', 'selection', 'fusion', 'rapide', 'quicksort', 'mergesort', 'diviser', 'regner', 'maitre'],
    capacites: [
      'Concevoir une fonction récursive avec cas de base et appel strictement décroissant (variant).',
      'Implémenter et comparer tri par insertion, tri fusion (O(n log n) garanti) et tri rapide (O(n log n) en moyenne, O(n²) au pire).',
      'Appliquer diviser pour régner (exponentiation rapide, tri fusion, recherche du maximum).',
    ],
    theoremesExigibles: [
      'Complexité de l’exponentiation rapide en O(log n) multiplications et du tri fusion en O(n log n).',
    ],
    horsProgramme: [
      'Théorème maître général dans ses cas dégénérés (en ITC on résout la récurrence directement sur arbre d’appels).',
    ],
  },
  {
    id: 'mpsi-info-structures',
    matiere: 'informatique',
    niveau: 'mpsi',
    titre: 'Structures de données (piles, files, dictionnaires, arbres)',
    keywords: ['structure', 'pile', 'lifo', 'file', 'fifo', 'dictionnaire', 'hachage', 'arbre', 'binaire', 'hauteur', 'taille', 'prefixe', 'infixe', 'suffixe', 'abr'],
    capacites: [
      'Choisir et implémenter une pile (LIFO), une file (FIFO) ou un dictionnaire (table de hachage, coût amorti O(1)).',
      'Définir récursivement un arbre binaire (taille, hauteur, feuilles) et écrire les parcours préfixe, infixe, suffixe et largeur.',
      'Manipuler les arbres binaires de recherche (ABR) : recherche, insertion et coût selon l’équilibrage.',
    ],
    theoremesExigibles: [
      'Relation entre hauteur h et taille n d’un arbre binaire : h ≤ n - 1 et n ≤ 2^{h+1} - 1.',
    ],
    horsProgramme: [
      'Rééquilibrage complet d’arbres AVL / rouge-noir (traité hors tronc commun / MPI).',
    ],
  },
  {
    id: 'mpsi-info-graphes',
    matiere: 'informatique',
    niveau: 'mpsi',
    titre: 'Graphes : représentations et parcours (BFS, DFS, Dijkstra)',
    keywords: ['graphe', 'sommet', 'arete', 'arc', 'matrice', 'adjacence', 'liste', 'parcours', 'largeur', 'bfs', 'profondeur', 'dfs', 'dijkstra', 'connexite', 'cycle', 'biparti', 'plus', 'court', 'chemin'],
    capacites: [
      'Représenter un graphe (orienté ou non, pondéré ou non) par matrice ou listes d’adjacence et comparer leur coût mémoire/temps.',
      'Écrire parcours en largeur (BFS : plus court chemin en nombre d’arcs) et parcours en profondeur (DFS : composantes connexes, détection de cycles).',
      'Appliquer l’algorithme de Dijkstra sur un graphe à poids positifs ou nuls.',
    ],
    theoremesExigibles: [
      'Correction du BFS pour la distance en nombre d’arêtes et de Dijkstra sous hypothèse de poids ≥ 0.',
    ],
    horsProgramme: [
      'Flots maximums (Ford-Fulkerson) et couplage optimal (hors tronc commun ITC).',
    ],
  },
  {
    id: 'mpsi-info-glouton-dp-sql',
    matiere: 'informatique',
    niveau: 'mpsi',
    titre: 'Gloutons, programmation dynamique et bases de données SQL',
    keywords: ['glouton', 'programmation', 'dynamique', 'memoisation', 'sac', 'dos', 'monnaie', 'sql', 'base', 'donnees', 'select', 'where', 'join', 'group', 'by', 'having', 'cle', 'primaire', 'etrangere', 'relationnel'],
    capacites: [
      'Identifier quand un algorithme glouton échoue (contre-exemple) ou réussit (preuve d’optimalité).',
      'Transformer une récurrence exponentielle en programmation dynamique (mémoïsation ou remplissage bottom-up).',
      'Écrire des requêtes SQL relationnelles (SELECT, DISTINCT, WHERE, JOIN ON, GROUP BY, HAVING, ORDER BY, agrégats COUNT/SUM/AVG/MAX).',
    ],
    theoremesExigibles: [
      'Différence entre sous-problèmes indépendants (diviser pour régner) et chevauchants (programmation dynamique).',
    ],
    horsProgramme: [
      'Formes normales avancées (BCNF/4NF), optimisation physique de plans d’exécution SQL et transactions concurrentes.',
    ],
  },
];

export { PCSI_PROGRAMME, MP_PROGRAMME, PSI_PROGRAMME };

export const PROGRAMMES_BY_NIVEAU: Record<ProgramNiveau, ProgramEntry[]> = {
  mpsi: MPSI_PROGRAMME,
  pcsi: PCSI_PROGRAMME,
  mp: MP_PROGRAMME,
  psi: PSI_PROGRAMME,
};

export const ALL_PROGRAMMES: ProgramEntry[] = [
  ...MPSI_PROGRAMME,
  ...PCSI_PROGRAMME,
  ...MP_PROGRAMME,
  ...PSI_PROGRAMME,
];

export function getProgrammeForNiveau(niveau: string): ProgramEntry[] {
  const key = niveau.trim().toLowerCase();
  if (!isProgramNiveau(key)) return [];
  return PROGRAMMES_BY_NIVEAU[key];
}

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Sélectionne automatiquement les chapitres officiels BO (MPSI, PCSI, MP, PSI) pertinents pour un sujet/chapitre donné. */
export function matchProgramEntries(matiere: string, niveau: string, query: string, limit = 3): ProgramEntry[] {
  const prog = getProgrammeForNiveau(niveau);
  if (!prog.length) return [];
  const pool = prog.filter((p) => p.matiere === matiere);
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
    .map((e) => {
      const lbl = getProgrammeLabel(e.niveau);
      return [
        `### Programme officiel ${lbl} — ${e.titre}`,
        `Capacités attendues :\n- ${e.capacites.join('\n- ')}`,
        `Théorèmes / démonstrations exigibles :\n- ${e.theoremesExigibles.join('\n- ')}`,
        `Bornes strictes (HORS PROGRAMME ${lbl}) :\n- ${e.horsProgramme.join('\n- ')}`,
      ].join('\n');
    })
    .join('\n\n');
}
