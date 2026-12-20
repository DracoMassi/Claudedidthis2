import { ALL_PALETTE_PRESETS, DEFAULT_COULEURS, resolvePalette, type FicheCouleurs } from './palette';
import { sanitizeSvg } from './sanitizeSvg';
import {
  DEFAULT_POLICES,
  DEFAULT_TAILLES,
  DEFAULT_TYPO_EXTRA,
  resolveTypo,
  resolveTypoExtra,
  type FichePolices,
  type FicheTailles,
  type FicheTypoExtra,
} from './typo';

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

/** Assainit un logo (image PNG/JPEG/WEBP/GIF en base64 ou SVG nettoyé) pour bloquer tout contenu actif. */
export function sanitizeLogoDataUrl(u: unknown): string {
  if (typeof u !== 'string') return '';
  const s = u.trim();
  if (!s || s.length > 1_200_000) return '';
  if (/^<svg[\s>]/i.test(s)) {
    return sanitizeSvg(s);
  }
  if (/^data:image\/svg\+xml;charset=utf-8,/i.test(s)) {
    try {
      const decoded = decodeURIComponent(s.slice(s.indexOf(',') + 1));
      const clean = sanitizeSvg(decoded);
      return clean ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(clean)}` : '';
    } catch {
      return '';
    }
  }
  if (/^data:image\/svg\+xml;base64,/i.test(s)) {
    try {
      const bin = atob(s.slice(s.indexOf(',') + 1).replace(/\s+/g, ''));
      const decoded = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
      const clean = sanitizeSvg(decoded);
      return clean ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(clean)}` : '';
    } catch {
      return '';
    }
  }
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(s)) {
    return s;
  }
  return '';
}

export function resolveLayout(l?: Partial<FicheLayout>): FicheLayout {
  const styleBloc: BlockStyleMode =
    l?.styleBloc === 'filet' || l?.styleBloc === 'carte' || l?.styleBloc === 'contour' ? l.styleBloc : 'epure';
  const logoMode: LogoMode =
    l?.logoMode === 'image' || l?.logoMode === 'aucun' ? l.logoMode : 'texte';
  const safeLogo = sanitizeLogoDataUrl(l?.logoImageDataUrl);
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
    logoImageDataUrl: safeLogo,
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

export function sanitizeCouleurs(raw: unknown): FicheCouleurs {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return DEFAULT_COULEURS;
  const c = raw as Partial<FicheCouleurs>;
  const presetMatch = typeof c.preset === 'string' && ALL_PALETTE_PRESETS.some((p) => p.id === c.preset);
  const preset = presetMatch ? String(c.preset) : 'perso';
  const custom = resolvePalette({ preset: 'perso', custom: c.custom });
  return { preset, custom };
}

export function parseProfileJson(raw: string): SavedStyleProfile | null {
  try {
    const o = JSON.parse(raw) as Partial<SavedStyleProfile> & { sequentia_style?: number };
    if (!o || typeof o !== 'object' || Array.isArray(o) || typeof o.name !== 'string' || !o.name.trim()) return null;
    if (!o.couleurs || !o.polices || !o.tailles || !o.layout) return null;
    const { polices, tailles } = resolveTypo(o.polices, o.tailles);
    const id =
      typeof o.id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(o.id.trim())
        ? o.id.trim()
        : `custom-${Date.now().toString(36)}`;
    return {
      id,
      name: o.name.trim().slice(0, 50),
      couleurs: sanitizeCouleurs(o.couleurs),
      polices,
      tailles,
      typoExtra: resolveTypoExtra(o.typoExtra),
      layout: resolveLayout(o.layout),
    };
  } catch {
    return null;
  }
}
