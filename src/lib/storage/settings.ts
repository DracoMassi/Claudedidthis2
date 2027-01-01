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
export type UiDensity = 'compact' | 'confort';
export type UiMeasure = 'full' | 'prose';
export type UiAlign = 'left' | 'center' | 'right';
export type UiDockSide = 'right' | 'left';
export type NavItemId = 'Générer' | 'Flashcards' | 'Bibliothèque' | 'Khôlles & TD' | 'Cours' | 'Réglages';
export const DEFAULT_NAV_ORDER: readonly NavItemId[] = ['Générer', 'Flashcards', 'Bibliothèque', 'Khôlles & TD', 'Cours', 'Réglages'];
export type UiLayoutConfig = {
  v?: number;
  navAlign: UiAlign;
  titleAlign: UiAlign;
  dockSide: UiDockSide;
  navInTopbar: boolean;
  dedupeNavQuick: boolean;
  showSectionHints: boolean;
  showPageLeads: boolean;
  navOrder: NavItemId[];
};
export const DEFAULT_UI_LAYOUT: UiLayoutConfig = {
  v: 3,
  navAlign: 'center',
  titleAlign: 'left',
  dockSide: 'right',
  navInTopbar: true,
  dedupeNavQuick: true,
  showSectionHints: false,
  showPageLeads: false,
  navOrder: [...DEFAULT_NAV_ORDER],
};
export type CoursPdfStyle = 'auto' | 'serif' | 'sans' | 'hybride';
export type CoursPdfAnnotationMode = 'standard' | 'cornell' | 'espaces' | 'double';
export type CoursPdfPaper = 'blanc' | 'pointille' | 'quadrille';
export type CoursPdfQuality = 'leger' | 'standard' | 'haute';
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
  /** Texture / fond d'écran de l'application (arcs architecturaux obsidienne par défaut). */
  uiBg: UiBg;
  /** Densité de l'interface (compacte par défaut, personnalisable). */
  uiDensity: UiDensity;
  /** Largeur de lecture du texte (pleine largeur ou 68 caractères). */
  uiMeasure: UiMeasure;
  /** Disposition personnalisable de l'interface (navigation, titres, sous-titres, capsule flottante). */
  uiLayout: UiLayoutConfig;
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
  /** Qualité de capture des exports PDF image (1,5× léger, 2× standard, 3× haute netteté). */
  coursPdfQuality?: CoursPdfQuality;
  /** Mode impression éco-encre (noir & blanc, fonds blancs, traits sobres). */
  coursPdfEcoInk?: boolean;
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
  /** Filière / niveau choisi par l'utilisateur (ex. MPSI, PCSI, MP…). */
  filiere?: string;
  /** URL optionnelle du relais Supabase Edge Function (vide = relais Séquentia par défaut). */
  supabaseRelayUrl?: string;
  /** Clé publique VAPID (non secrète) pour activer les notifications Web Push. */
  vapidPublicKey?: string;
  /** Envoyer les lots de cours via le relais d'arrière-plan Supabase (nécessite la connexion Google). */
  backgroundRelayEnabled?: boolean;
};

const KEY = 'sequentia.settings';
const defaults = (): Settings => ({
  geminiKey: '', githubToken: '', owner: '', repo: '',
  model: 'gemini-3.5-flash-lite',
  modelSecours: 'gemini-helium',
  modeleActif: 'principal',
  maxPerMinute: 5, maxPerDay: 100, lotPages: 5,
  theme: 'd', mode: 'sombre', themeOverrides: {},
  uiStyle: 'studio',
  uiBg: 'aurore',
  uiDensity: 'compact',
  uiMeasure: 'full',
  uiLayout: { ...DEFAULT_UI_LAYOUT, navOrder: [...DEFAULT_NAV_ORDER] },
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
  coursPdfQuality: 'standard',
  coursPdfEcoInk: false,
  geminiRoutingMode: 'auto',
  geminiTaskModels: {},
  abbreviations: [],
  cahierPrepaRssUrl: '',
  onboardingDismissed: false,
  filiere: 'MPSI',
  supabaseRelayUrl: '',
  vapidPublicKey: '',
  backgroundRelayEnabled: false,
});

function sanitizeNavOrder(raw: unknown): NavItemId[] {
  const valid = new Set<NavItemId>(DEFAULT_NAV_ORDER);
  const out: NavItemId[] = [];
  if (Array.isArray(raw)) {
    for (const rawItem of raw) {
      const item = rawItem === 'Relire' ? 'Flashcards' : rawItem;
      if (typeof item === 'string' && valid.has(item as NavItemId) && !out.includes(item as NavItemId)) {
        out.push(item as NavItemId);
      }
    }
  }
  for (const item of DEFAULT_NAV_ORDER) {
    if (!out.includes(item)) out.push(item);
  }
  return out;
}

function sanitizeAlign(raw: unknown, fallback: UiAlign): UiAlign {
  return raw === 'left' || raw === 'center' || raw === 'right' ? raw : fallback;
}

function sanitizeUiLayout(raw: unknown): UiLayoutConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Partial<UiLayoutConfig>) : {};
  const isV2 = obj.v === 2 || obj.v === 3 || obj.v === 4;
  const isV3 = obj.v === 3 || obj.v === 4;
  return {
    v: 4,
    navAlign: isV3 ? sanitizeAlign(obj.navAlign, DEFAULT_UI_LAYOUT.navAlign) : DEFAULT_UI_LAYOUT.navAlign,
    titleAlign: sanitizeAlign(obj.titleAlign, DEFAULT_UI_LAYOUT.titleAlign),
    dockSide: obj.dockSide === 'left' || obj.dockSide === 'right' ? obj.dockSide : DEFAULT_UI_LAYOUT.dockSide,
    navInTopbar: isV3 && typeof obj.navInTopbar === 'boolean' ? obj.navInTopbar : DEFAULT_UI_LAYOUT.navInTopbar,
    dedupeNavQuick: isV2 && typeof obj.dedupeNavQuick === 'boolean' ? obj.dedupeNavQuick : DEFAULT_UI_LAYOUT.dedupeNavQuick,
    showSectionHints: isV2 && typeof obj.showSectionHints === 'boolean' ? obj.showSectionHints : DEFAULT_UI_LAYOUT.showSectionHints,
    showPageLeads: isV2 && typeof obj.showPageLeads === 'boolean' ? obj.showPageLeads : DEFAULT_UI_LAYOUT.showPageLeads,
    navOrder: sanitizeNavOrder(obj.navOrder),
  };
}

let memory: string | null = null; // repli si localStorage est indisponible
const readRaw = (): string | null => { try { return localStorage.getItem(KEY); } catch { return memory; } };
const writeRaw = (v: string): void => { try { localStorage.setItem(KEY, v); } catch { memory = v; } };

export function getSettings(): Settings {
  try {
    const raw = readRaw();
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    const obj = parsed && typeof parsed === 'object' ? (parsed as Partial<Settings>) : {};
    const hasLegacyGithub = Boolean(obj.githubToken && obj.owner && obj.repo);
    const prevLayoutV = obj.uiLayout && typeof obj.uiLayout === 'object' ? (obj.uiLayout as { v?: number }).v : 0;
    const hasCustomColors = Boolean(
      (obj.themeOverrides?.dark && Object.keys(obj.themeOverrides.dark).length > 0) ||
      (obj.themeOverrides?.light && Object.keys(obj.themeOverrides.light).length > 0),
    );
    const migratedTheme = (prevLayoutV ?? 0) < 4 && obj.theme === 'ac' && !hasCustomColors ? 'd' : obj.theme;
    return {
      ...defaults(),
      ...obj,
      ...(migratedTheme ? { theme: migratedTheme } : {}),
      uiLayout: sanitizeUiLayout(obj.uiLayout),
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
