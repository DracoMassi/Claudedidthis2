export type ClassificationOption = { value: string; label: string };

export const MATIERE_OPTIONS: ClassificationOption[] = [
  { value: 'maths', label: 'Mathématiques' },
  { value: 'physique', label: 'Physique' },
  { value: 'chimie', label: 'Chimie' },
  { value: 'si', label: "Sciences de l'ingénieur" },
  { value: 'informatique', label: 'Informatique' },
  { value: 'philosophie', label: 'Philosophie' },
  { value: 'histoire', label: 'Histoire' },
  { value: 'anglais', label: 'Anglais' },
  { value: 'autre', label: 'Autre' },
];

export const NIVEAU_OPTIONS: ClassificationOption[] = [
  { value: 'mpsi', label: 'MPSI' },
  { value: 'pcsi', label: 'PCSI' },
  { value: 'ptsi', label: 'PTSI' },
  { value: 'mp', label: 'MP' },
  { value: 'psi', label: 'PSI' },
  { value: 'bcpst', label: 'BCPST' },
  { value: 'terminale', label: 'Terminale' },
  { value: 'l1', label: 'Licence 1' },
  { value: 'l2', label: 'Licence 2' },
  { value: 'autre', label: 'Autre' },
];

const LAST_MATIERE_KEY = 'sequentia.lastMatiere';
const LAST_NIVEAU_KEY = 'sequentia.lastNiveau';

export const DEFAULT_CLASSIFICATION = { matiere: 'maths', niveau: 'mpsi' } as const;

export function loadLastClassification(): { matiere: string; niveau: string } {
  try {
    const matiere = localStorage.getItem(LAST_MATIERE_KEY)?.trim() || DEFAULT_CLASSIFICATION.matiere;
    const niveau = localStorage.getItem(LAST_NIVEAU_KEY)?.trim() || DEFAULT_CLASSIFICATION.niveau;
    return { matiere, niveau };
  } catch {
    return { ...DEFAULT_CLASSIFICATION };
  }
}

export function saveLastClassification(patch: { matiere?: string; niveau?: string }): void {
  try {
    if (patch.matiere?.trim()) localStorage.setItem(LAST_MATIERE_KEY, patch.matiere.trim());
    if (patch.niveau?.trim()) localStorage.setItem(LAST_NIVEAU_KEY, patch.niveau.trim());
  } catch {
    /* ignore */
  }
}

/** Aligne le niveau par défaut des onglets (Cours, Générer, Khôlles & TD) sur la filière choisie dans Réglages / Accueil. */
export function syncNiveauFromFiliere(filiere: string): boolean {
  const key = filiere.trim().toLowerCase();
  if (!key || !NIVEAU_OPTIONS.some((o) => o.value === key)) return false;
  saveLastClassification({ niveau: key });
  return true;
}

export function withCurrentOption(options: ClassificationOption[], current?: string): ClassificationOption[] {
  const value = current?.trim();
  if (!value || options.some((o) => o.value === value)) return options;
  return [...options, { value, label: value }];
}
