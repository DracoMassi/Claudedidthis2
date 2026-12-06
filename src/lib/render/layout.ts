import type { FicheCouleurs } from './palette';
import { DEFAULT_COULEURS } from './palette';
import { DEFAULT_POLICES, DEFAULT_TAILLES, DEFAULT_TYPO_EXTRA, type FichePolices, type FicheTailles, type FicheTypoExtra } from './typo';

export type BlockStyleMode = 'epure' | 'filet' | 'carte' | 'contour';
export type LogoMode = 'texte' | 'image' | 'aucun';

export type FicheLayout = {
  colonnes: 1 | 2;
  margeY: number;
  margeX: number;
  espaceBlocs: number;
  espaceTitreBloc: number;
  espaceParagraphes: number;
  tailleFormule: number;
  masquerLegendeFormule: boolean;
  styleBloc: BlockStyleMode;
  rayonBloc: number;
  alignTitre: 'center' | 'left';
  logoMode: LogoMode;
  logoTexte: string;
  logoImageDataUrl: string;
  logoTaille: number;
  piedGauche: string;
  afficherPagination: boolean;
};

export const DEFAULT_LAYOUT: FicheLayout = {
  colonnes: 1,
  margeY: 64,
  margeX: 72,
  espaceBlocs: 22,
  espaceTitreBloc: 6,
  espaceParagraphes: 6,
  tailleFormule: 100,
  masquerLegendeFormule: true,
  styleBloc: 'epure',
  rayonBloc: 14,
  alignTitre: 'center',
  logoMode: 'texte',
  logoTexte: 'sequentia',
  logoImageDataUrl: '',
  logoTaille: 44,
  piedGauche: 'Séquentia',
  afficherPagination: true,
};

const clamp = (v: unknown, min: number, max: number, def: number): number => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

const isSafeLogoDataUrl = (u: string): boolean =>
  /^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(u.trim()) ||
  /^<svg[\s>]/i.test(u.trim());

export function resolveLayout(l?: Partial<FicheLayout>): FicheLayout {
  const styleBloc: BlockStyleMode =
    l?.styleBloc === 'filet' || l?.styleBloc === 'carte' || l?.styleBloc === 'contour' ? l.styleBloc : 'epure';
  const logoMode: LogoMode =
    l?.logoMode === 'image' || l?.logoMode === 'aucun' ? l.logoMode : 'texte';
  const rawImg = typeof l?.logoImageDataUrl === 'string' ? l.logoImageDataUrl.trim() : '';
  return {
    colonnes: l?.colonnes === 2 ? 2 : 1,
    margeY: clamp(l?.margeY, 20, 110, DEFAULT_LAYOUT.margeY),
    margeX: clamp(l?.margeX, 20, 110, DEFAULT_LAYOUT.margeX),
    espaceBlocs: clamp(l?.espaceBlocs, 6, 48, DEFAULT_LAYOUT.espaceBlocs),
    espaceTitreBloc: clamp(l?.espaceTitreBloc, 2, 24, DEFAULT_LAYOUT.espaceTitreBloc),
    espaceParagraphes: clamp(l?.espaceParagraphes, 2, 20, DEFAULT_LAYOUT.espaceParagraphes),
    tailleFormule: clamp(l?.tailleFormule, 70, 145, DEFAULT_LAYOUT.tailleFormule),
    masquerLegendeFormule: l?.masquerLegendeFormule !== false,
    styleBloc,
    rayonBloc: clamp(l?.rayonBloc, 0, 28, DEFAULT_LAYOUT.rayonBloc),
    alignTitre: l?.alignTitre === 'left' ? 'left' : 'center',
    logoMode,
    logoTexte: typeof l?.logoTexte === 'string' ? l.logoTexte.slice(0, 40) : DEFAULT_LAYOUT.logoTexte,
    logoImageDataUrl: isSafeLogoDataUrl(rawImg) ? rawImg : '',
    logoTaille: clamp(l?.logoTaille, 20, 96, DEFAULT_LAYOUT.logoTaille),
    piedGauche: typeof l?.piedGauche === 'string' ? l.piedGauche.slice(0, 60) : DEFAULT_LAYOUT.piedGauche,
    afficherPagination: l?.afficherPagination !== false,
  };
}

export function layoutVars(l: FicheLayout): Record<string, string> {
  return {
    '--f-pad-y': `${l.margeY}px`,
    '--f-pad-x': `${l.margeX}px`,
    '--f-gap': `${l.espaceBlocs}px`,
    '--f-bloc-titre-gap': `${l.espaceTitreBloc}px`,
    '--f-p-gap': `${l.espaceParagraphes}px`,
    '--f-k-formule': String(l.tailleFormule / 100),
    '--f-bloc-radius': `${l.rayonBloc}px`,
    '--f-logo-size': `${l.logoTaille}px`,
    '--f-titre-align': l.alignTitre,
  };
}

export function applyLayout(root: HTMLElement, l: FicheLayout): void {
  for (const [k, v] of Object.entries(layoutVars(l))) root.style.setProperty(k, v);
  root.setAttribute('data-fiche-cols', String(l.colonnes));
  root.setAttribute('data-fiche-bloc', l.styleBloc);
  root.setAttribute('data-fiche-hide-fl', l.masquerLegendeFormule ? '1' : '0');
}

export type SavedStyleProfile = {
  id: string;
  name: string;
  couleurs: FicheCouleurs;
  polices: FichePolices;
  tailles: FicheTailles;
  typoExtra: FicheTypoExtra;
  layout: FicheLayout;
};

export const EXPERT_PROFILES: SavedStyleProfile[] = [
  {
    id: 'builtin-classique',
    name: 'Classique Séquentia',
    couleurs: DEFAULT_COULEURS,
    polices: DEFAULT_POLICES,
    tailles: DEFAULT_TAILLES,
    typoExtra: DEFAULT_TYPO_EXTRA,
    layout: DEFAULT_LAYOUT,
  },
  {
    id: 'builtin-prepa-dense',
    name: 'Prépa Dense · 2 colonnes',
    couleurs: { preset: 'grad-rubis', custom: DEFAULT_COULEURS.custom },
    polices: DEFAULT_POLICES,
    tailles: { global: 85, titre: 95, section: 90, corps: 95 },
    typoExtra: { ...DEFAULT_TYPO_EXTRA, interligne: 1.28, poidsCorps: 500 },
    layout: {
      ...DEFAULT_LAYOUT,
      colonnes: 2,
      margeY: 40,
      margeX: 46,
      espaceBlocs: 14,
      espaceTitreBloc: 4,
      espaceParagraphes: 4,
      styleBloc: 'filet',
      rayonBloc: 10,
      alignTitre: 'left',
    },
  },
  {
    id: 'builtin-saphir-cartes',
    name: 'Cartes Saphir · Dégradé',
    couleurs: { preset: 'grad-polaire', custom: DEFAULT_COULEURS.custom },
    polices: { titre: 'Avenir Next', section: 'Avenir Next', corps: 'Inter' },
    tailles: { global: 95, titre: 100, section: 95, corps: 95 },
    typoExtra: { ...DEFAULT_TYPO_EXTRA, poidsTitre: 700, interligne: 1.35 },
    layout: {
      ...DEFAULT_LAYOUT,
      colonnes: 2,
      margeY: 46,
      margeX: 52,
      espaceBlocs: 16,
      styleBloc: 'carte',
      rayonBloc: 16,
    },
  },
  {
    id: 'builtin-amethyste',
    name: 'Studio Améthyste',
    couleurs: { preset: 'grad-amethyste', custom: DEFAULT_COULEURS.custom },
    polices: { titre: 'Georgia', section: 'Melbourne', corps: 'Inter' },
    tailles: { global: 100, titre: 105, section: 100, corps: 100 },
    typoExtra: { ...DEFAULT_TYPO_EXTRA, titreItalique: true, poidsTitre: 700 },
    layout: {
      ...DEFAULT_LAYOUT,
      colonnes: 1,
      margeY: 54,
      margeX: 64,
      espaceBlocs: 18,
      styleBloc: 'filet',
    },
  },
  {
    id: 'builtin-encre',
    name: 'Encre Minimaliste (N&B)',
    couleurs: { preset: 'encre', custom: DEFAULT_COULEURS.custom },
    polices: { titre: 'Palatino', section: 'Helvetica Neue', corps: 'Inter' },
    tailles: { global: 90, titre: 95, section: 90, corps: 95 },
    typoExtra: { ...DEFAULT_TYPO_EXTRA, sectionMajuscules: true, espacementSection: 0.04, poidsCorps: 500 },
    layout: {
      ...DEFAULT_LAYOUT,
      colonnes: 2,
      margeY: 42,
      margeX: 48,
      espaceBlocs: 14,
      styleBloc: 'contour',
      rayonBloc: 8,
      alignTitre: 'left',
    },
  },
];

export function exportProfileJson(profile: SavedStyleProfile): string {
  return JSON.stringify({ sequentia_style: 1, ...profile }, null, 2);
}

export function parseProfileJson(raw: string): SavedStyleProfile | null {
  try {
    const o = JSON.parse(raw) as Partial<SavedStyleProfile> & { sequentia_style?: number };
    if (!o || typeof o !== 'object' || typeof o.name !== 'string' || !o.name.trim()) return null;
    if (!o.couleurs || !o.polices || !o.tailles || !o.layout) return null;
    return {
      id: typeof o.id === 'string' && o.id.trim() ? o.id : `custom-${Date.now().toString(36)}`,
      name: o.name.trim().slice(0, 50),
      couleurs: o.couleurs,
      polices: o.polices,
      tailles: o.tailles,
      typoExtra: { ...DEFAULT_TYPO_EXTRA, ...(o.typoExtra ?? {}) },
      layout: resolveLayout(o.layout),
    };
  } catch {
    return null;
  }
}
