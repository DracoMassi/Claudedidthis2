import type { Problem } from '../types';

const BLOCK_TYPE_LABELS: Record<string, string> = {
  definition: 'Définition',
  theoreme: 'Théorème',
  propriete: 'Propriété',
  methode: 'Méthode',
  formule: 'Formule',
  exemple: 'Exemple',
  remarque: 'Remarque',
  tableau: 'Tableau',
  graphe: 'Graphe',
  schema: 'Schéma',
  timeline: 'Frise',
  question_cours: 'Question de cours',
  contre_exemple: 'Contre-exemple',
  formulaire: 'Formulaire',
  algorithme: 'Algorithme',
  comparaison: 'Comparaison',
};

const FIELD_LABELS: Record<string, string> = {
  terme: 'Terme',
  nom: 'Nom',
  titre: 'Titre',
  enonce: 'Énoncé',
  conditions: 'Hypothèses / conditions',
  etapes: 'Étapes',
  latex: 'Formule LaTeX',
  variable: 'Variable / notation',
  explication: 'Explication',
  question: 'Question',
  reponse: 'Réponse',
  exemple: 'Exemple',
  propriete: 'Propriété visée',
  code: 'Code / pseudo-code',
  complexite: 'Complexité',
  erreur: 'Erreur fréquente',
  correction: 'Correction / bonne pratique',
  contenu: 'Contenu',
  legende: 'Légende',
  svg: 'Code SVG du schéma',
  colonnes: 'Colonnes du tableau / comparaison',
  entetes: 'En-têtes du tableau',
  lignes: 'Lignes du tableau / formulaire',
  grandeurs: 'Grandeurs & unités SI',
  symbole: 'Symbole',
  unite: 'Unité SI',
  evenements: 'Événements',
  axes: 'Axes du graphe',
  courbes: 'Courbes / fonctions',
  points: 'Points remarquables / liste',
};

export function labelForBlockType(type: string): string {
  return BLOCK_TYPE_LABELS[type] ?? type;
}

export function labelForField(key: string): string {
  if (FIELD_LABELS[key]) return FIELD_LABELS[key];
  const clean = key.replace(/_/g, ' ');
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

export type ParsedFicheProblemTarget = {
  pageIndex?: number;
  blockIndex?: number;
  field?: string;
  humanLocation: string;
};

/** Traduit un chemin JSON Schema (`/pages/0/blocks/2/enonce`) en repère lisible et cliquable. */
export function parseFicheProblemPath(path?: string): ParsedFicheProblemTarget | null {
  if (!path) return null;
  const pageMatch = path.match(/^\/pages\/(\d+)(?:\/blocks\/(\d+)(?:\/([^/]+))?)?/);
  if (pageMatch) {
    const pageIndex = Number(pageMatch[1]);
    const blockIndex = pageMatch[2] !== undefined ? Number(pageMatch[2]) : undefined;
    const field = pageMatch[3];
    const parts = [`Page ${pageIndex + 1}`];
    if (blockIndex !== undefined) parts.push(`Bloc ${blockIndex + 1}`);
    if (field) parts.push(labelForField(field));
    return { pageIndex, blockIndex, field, humanLocation: parts.join(' · ') };
  }
  if (path.startsWith('/meta')) {
    const field = path.split('/')[2];
    return { humanLocation: field ? `Métadonnées · ${labelForField(field)}` : 'Métadonnées' };
  }
  return { humanLocation: path };
}

export function formatProblemLabel(problem: Pick<Problem, 'code' | 'path' | 'message'>): string {
  const loc = parseFicheProblemPath(problem.path);
  return loc ? `${loc.humanLocation} : ${problem.message}` : problem.message;
}
