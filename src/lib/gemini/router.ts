/**
 * Routeur de modèles Gemini par tâche : associe chaque opération de Séquentia
 * au modèle le plus adapté (vitesse / OCR / rédaction exhaustive / preuves profondes),
 * tout en respectant le mode manuel (Principal / Secours).
 */
export type GeminiTaskId =
  | 'lite_meta'
  | 'ocr_scan'
  | 'abbreviations'
  | 'fusion'
  | 'layout'
  | 'fiche_stem'
  | 'td_kholle'
  | 'deep_proof';

export type GeminiRoutingMode = 'auto' | 'manuel';

export type GlossaryEntry = {
  abbr: string;
  expansion: string;
  context?: string;
  source?: 'user' | 'gemini';
  updatedAt?: number;
};

export type GeminiTaskSpec = {
  id: GeminiTaskId;
  label: string;
  shortLabel: string;
  recommendedModel: string;
  fallbackModel: string;
  reason: string;
  tier: 'leger' | 'equilibre' | 'puissant' | 'raisonnement';
};

export const GEMINI_TASKS: Record<GeminiTaskId, GeminiTaskSpec> = {
  lite_meta: {
    id: 'lite_meta',
    label: 'Tri, plan & flux RSS',
    shortLabel: 'Tri & RSS',
    recommendedModel: 'gemini-3.5-flash-lite',
    fallbackModel: 'gemini-helium',
    reason: 'Tâche légère et rapide : extraction de titres, plan et filtrage.',
    tier: 'leger',
  },
  ocr_scan: {
    id: 'ocr_scan',
    label: 'Scan & OCR manuscrit',
    shortLabel: 'OCR scan',
    recommendedModel: 'gemini-helium',
    fallbackModel: 'gemini-4-hydrogen',
    reason: 'Gratuit — bonne vision manuscrite/LaTeX à débit soutenu pour les lots de pages.',
    tier: 'equilibre',
  },
  abbreviations: {
    id: 'abbreviations',
    label: 'Abréviations & lexique',
    shortLabel: 'Abréviations',
    recommendedModel: 'gemini-helium',
    fallbackModel: 'gemini-3.5-flash-lite',
    reason: 'Gratuit — repère les abréviations ambiguës dans le contexte du cours.',
    tier: 'equilibre',
  },
  fusion: {
    id: 'fusion',
    label: 'Fusion poly + notes',
    shortLabel: 'Fusion',
    recommendedModel: 'gemini-helium',
    fallbackModel: 'gemini-4-hydrogen',
    reason: 'Gratuit — aligne la structure du poly officiel avec les ajouts manuscrits.',
    tier: 'equilibre',
  },
  layout: {
    id: 'layout',
    label: 'Audit & mise en page PDF',
    shortLabel: 'Audit PDF',
    recommendedModel: 'gemini-helium',
    fallbackModel: 'gemini-4-hydrogen',
    reason: 'Gratuit — contrôle la pagination A4, les formules KaTeX et le balisage Markdown.',
    tier: 'equilibre',
  },
  fiche_stem: {
    id: 'fiche_stem',
    label: 'Fiches multi-parties exhaustives',
    shortLabel: 'Fiches',
    recommendedModel: 'gemini-4-hydrogen',
    fallbackModel: 'gemini-helium',
    reason: 'Gratuit — meilleur modèle sans facturation pour rédiger des fiches denses et complètes.',
    tier: 'puissant',
  },
  td_kholle: {
    id: 'td_kholle',
    label: 'Programmes de khôlle & TD',
    shortLabel: 'Khôlle / TD',
    recommendedModel: 'gemini-4-hydrogen',
    fallbackModel: 'gemini-helium',
    reason: 'Gratuit — structure les questions de cours, preuves masquables et corrections d’exercices.',
    tier: 'puissant',
  },
  deep_proof: {
    id: 'deep_proof',
    label: 'Démonstrations & vérification profonde',
    shortLabel: 'Preuves',
    recommendedModel: 'gemini-4-hydrogen',
    fallbackModel: 'gemini-helium',
    reason: 'Gratuit — raisonnement avancé disponible sur le quota gratuit Google AI Studio.',
    tier: 'raisonnement',
  },
};

export const GEMINI_TASK_LIST: GeminiTaskSpec[] = Object.values(GEMINI_TASKS);

export const AVAILABLE_GEMINI_MODELS = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (gratuit, rapide)' },
  { id: 'gemini-helium', label: 'Gemini Helium (gratuit, équilibré, OCR & mise en page)' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (gratuit, raisonnement & fiches)' },
] as const;

export type TaskRoutingSettings = {
  model: string;
  modelSecours?: string;
  modeleActif?: 'principal' | 'secours';
  geminiRoutingMode?: GeminiRoutingMode;
  geminiTaskModels?: Partial<Record<GeminiTaskId, string>>;
};

export type ResolvedTaskModels = {
  task: GeminiTaskId;
  taskLabel: string;
  models: string[];
  primary: string;
  reason: string;
  mode: GeminiRoutingMode;
};

/** Calcule l'ordre des modèles à utiliser pour une tâche donnée selon le mode Auto ou Manuel. */
export function resolveModelsForTask(task: GeminiTaskId, s: TaskRoutingSettings): ResolvedTaskModels {
  const spec = GEMINI_TASKS[task];
  const mode: GeminiRoutingMode = s.geminiRoutingMode ?? 'auto';
  const main = s.model.trim();
  const alt = (s.modelSecours ?? '').trim();

  if (mode === 'manuel') {
    const manualList = (s.modeleActif === 'secours' && alt ? [alt, main] : [main, alt]).filter(Boolean);
    const list = manualList.length ? [...new Set(manualList)] : [spec.recommendedModel];
    return {
      task,
      taskLabel: spec.label,
      models: list,
      primary: list[0],
      reason: `Mode manuel : ${list[0]} choisi par l’utilisateur.`,
      mode,
    };
  }

  const override = s.geminiTaskModels?.[task]?.trim();
  const chosen = override || spec.recommendedModel;
  const list = [...new Set([chosen, alt, spec.fallbackModel, main].filter(Boolean))];
  return {
    task,
    taskLabel: spec.label,
    models: list,
    primary: list[0],
    reason: override
      ? `Modèle personnalisé pour « ${spec.shortLabel} ».`
      : spec.reason,
    mode,
  };
}
