import type { Mode, ThemeId, Tokens } from '../../theme/themes';
import { DEFAULT_LAYOUT, type FicheLayout, type SavedStyleProfile } from '../render/layout';
import { DEFAULT_COULEURS, type FicheCouleurs } from '../render/palette';
import {
  DEFAULT_POLICES,
  DEFAULT_TAILLES,
  DEFAULT_TYPO_EXTRA,
  type FichePolices,
  type FicheTailles,
  type FicheTypoExtra,
} from '../render/typo';

import type { GeminiRoutingMode, GeminiTaskId, GlossaryEntry } from '../gemini/router';

export type UiStyle = 'studio' | 'classique';
export type UiBg = 'aurore' | 'quadrille' | 'points' | 'papier';
export type CoursPdfStyle = 'auto' | 'serif' | 'sans' | 'hybride';
export type CoursPdfAnnotationMode = 'standard' | 'cornell' | 'espaces' | 'double';
export type CoursPdfPaper = 'blanc' | 'pointille' | 'quadrille';
export type AppLogoConfig = {
  mode: 'texte' | 'monogramme' | 'image';
  texte: string;
  style: 'italique' | 'editorial' | 'majuscule';
  monogramme: 'sigma' | 'etoile' | 'cahier' | 'infini';
  imageDataUrl?: string;
  taille: number;
};

export const DEFAULT_APP_LOGO: AppLogoConfig = {
  mode: 'texte',
  texte: 'sequentia',
  style: 'italique',
  monogramme: 'sigma',
  taille: 24,
};

export type Settings = {
  geminiKey: string; githubToken: string; owner: string; repo: string; model: string; modelSecours: string; modeleActif: 'principal' | 'secours';
  maxPerMinute: number; maxPerDay: number; lotPages: number;
  theme: ThemeId; mode: Mode;
  themeOverrides: { light?: Partial<Tokens>; dark?: Partial<Tokens> };
  /** Style visuel de l'interface (studio vivant ou classique statique pour revenir en arrière en un clic). */
  uiStyle: UiStyle;
  /** Texture / fond d'écran de l'application. */
  uiBg: UiBg;
  /** Personnalisation du logo affiché dans l'en-tête de l'application. */
  appLogo: AppLogoConfig;
  /** Couleurs des fiches (titres, sous-titres, logo, dégradés), valables pour toutes les fiches sur cet appareil. */
  ficheCouleurs: FicheCouleurs;
  /** Polices et tailles des fiches (titres, sections, texte), valables pour toutes les fiches sur cet appareil. */
  fichePolices: FichePolices;
  ficheTailles: FicheTailles;
  /** Réglages typographiques avancés (graisses, interligne, interlettrage). */
  ficheTypoExtra: FicheTypoExtra;
  /** Espacements, marges, colonnes, style des blocs et logo personnalisé. */
  ficheLayout: FicheLayout;
  /** Profils de style sauvegardés par l'utilisateur. */
  ficheProfils: SavedStyleProfile[];
  /** Générer sur GitHub (arrière-plan) plutôt que sur cet appareil. */
  generationDistante: boolean;
  /** Afficher les réglages et fonctions GitHub avancés (dépôt, génération distante). */
  modeAvance: boolean;
  /** Horodatage (ms) de la dernière sauvegarde locale exportée. */
  lastBackupAt?: number;
  /** Typographie éditoriale des PDF de cours (auto selon matière, serif, sans-serif ou hybride). */
  coursPdfStyle?: CoursPdfStyle;
  /** Mode d'annotation Wellnote pour les exports PDF de cours. */
  coursPdfAnnotationMode?: CoursPdfAnnotationMode;
  /** Fond papier discret pour les zones d'annotation PDF. */
  coursPdfPaper?: CoursPdfPaper;
  /** Si vrai, les exports PDF masquent preuves et corrigés (« Entraînement vierge »). */
  coursPdfMaskMode?: boolean;
  /** Routage intelligent des modèles Gemini par tâche ('auto') ou manuel ('manuel'). */
  geminiRoutingMode?: GeminiRoutingMode;
  /** Modèles personnalisés par tâche en mode auto. */
  geminiTaskModels?: Partial<Record<GeminiTaskId, string>>;
  /** Lexique d'abréviations manuscrites enrichi avec Gemini. */
  abbreviations?: GlossaryEntry[];
  /** URL du flux RSS Cahier de Prépa (jamais codée en dur dans le dépôt). */
  cahierPrepaRssUrl?: string;
  /** Masquer le guide de démarrage rapide. */
  onboardingDismissed?: boolean;
};

const KEY = 'sequentia.settings';
const defaults = (): Settings => ({
  geminiKey: '', githubToken: '', owner: '', repo: '',
  model: 'gemini-helium',
  modelSecours: 'gemini-3.5-flash-lite',
  modeleActif: 'principal',
  maxPerMinute: 5, maxPerDay: 100, lotPages: 5,
  theme: 'd', mode: 'auto', themeOverrides: {},
  uiStyle: 'studio',
  uiBg: 'aurore',
  appLogo: DEFAULT_APP_LOGO,
  ficheCouleurs: DEFAULT_COULEURS,
  fichePolices: DEFAULT_POLICES,
  ficheTailles: DEFAULT_TAILLES,
  ficheTypoExtra: DEFAULT_TYPO_EXTRA,
  ficheLayout: DEFAULT_LAYOUT,
  ficheProfils: [],
  generationDistante: false,
  modeAvance: false,
  coursPdfStyle: 'auto',
  coursPdfAnnotationMode: 'standard',
  coursPdfPaper: 'blanc',
  coursPdfMaskMode: false,
  geminiRoutingMode: 'auto',
  geminiTaskModels: {},
  abbreviations: [],
  cahierPrepaRssUrl: '',
  onboardingDismissed: false,
});

let memory: string | null = null; // repli si localStorage est indisponible
const readRaw = (): string | null => { try { return localStorage.getItem(KEY); } catch { return memory; } };
const writeRaw = (v: string): void => { try { localStorage.setItem(KEY, v); } catch { memory = v; } };

export function getSettings(): Settings {
  try {
    const raw = readRaw();
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    const obj = parsed && typeof parsed === 'object' ? (parsed as Partial<Settings>) : {};
    const hasLegacyGithub = Boolean(obj.githubToken && obj.owner && obj.repo);
    return {
      ...defaults(),
      ...obj,
      modeAvance: obj.modeAvance ?? hasLegacyGithub,
    };
  } catch {
    return defaults();
  }
}

export function saveSettings(patch: Partial<Settings>): void {
  writeRaw(JSON.stringify({ ...getSettings(), ...patch }));
}

export function clearKeys(): void {
  saveSettings({ geminiKey: '', githubToken: '' });
}
