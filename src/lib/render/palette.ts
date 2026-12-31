import { contrastRatio } from '../../theme/contrast';

/** Couleurs de la charte des fiches : titres, sous-titres/accents, logo + options dégradé, fond et texte. */
export type FichePalette = {
  titre: string;
  sousTitre: string;
  logo: string;
  gradient?: boolean;
  titreFin?: string;
  sousTitreFin?: string;
  angle?: number;
  fond?: string;
  texte?: string;
  quadrillage?: 'aucun' | 'leger' | 'moyen';
};

export type FicheCouleurs = { preset: string; custom: FichePalette };

export const PRESETS: { id: string; label: string; palette: FichePalette }[] = [
  {
    id: 'sequentia',
    label: 'Mathématiques (rouge)',
    palette: { titre: '#DD0033', sousTitre: '#DD0033', logo: '#CB8593' },
  },
  {
    id: 'physique',
    label: 'Physique (bleu)',
    palette: {
      titre: '#0E63CC',
      titreFin: '#203B8F',
      sousTitre: '#0E63CC',
      sousTitreFin: '#203B8F',
      logo: '#1C5EC0',
      gradient: true,
      angle: 90,
    },
  },
  {
    id: 'philo',
    label: 'Philosophie (vert)',
    palette: {
      titre: '#4F8E76',
      titreFin: '#62B093',
      sousTitre: '#4F8E76',
      sousTitreFin: '#62B093',
      logo: '#3C6C5A',
      gradient: true,
      angle: 180,
    },
  },
];

export const GRADIENT_PRESETS: { id: string; label: string; palette: FichePalette }[] = PRESETS.filter((p) => p.palette.gradient);

export const ALL_PALETTE_PRESETS = PRESETS;
export const DEFAULT_PALETTE: FichePalette = PRESETS[0].palette;
export const DEFAULT_COULEURS: FicheCouleurs = { preset: 'sequentia', custom: DEFAULT_PALETTE };

const LEGACY_PRESET_MAP: Record<string, string> = {
  ocean: 'physique',
  'grad-polaire': 'physique',
  foret: 'philo',
  'grad-emeraude': 'philo',
  violet: 'sequentia',
  orange: 'sequentia',
  encre: 'sequentia',
  'grad-rubis': 'sequentia',
  'grad-amethyste': 'sequentia',
  'grad-ambre': 'sequentia',
  'grad-ardoise': 'sequentia',
};

/** « #abc » ou « abcdef » deviennent « #AABBCC » ; null si ce n'est pas une couleur hexadécimale. */
export function normalizeHex(v: unknown): string | null {
  const m = typeof v === 'string' ? /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v.trim()) : null;
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  return `#${h.toUpperCase()}`;
}

const clampAngle = (v: unknown): number => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? ((n % 360) + 360) % 360 : 135;
};

/** Palette effective d'après le réglage ; toute valeur invalide retombe sur la charte Séquentia. */
export function resolvePalette(c?: Partial<FicheCouleurs>): FichePalette {
  const mappedId = c?.preset ? (LEGACY_PRESET_MAP[c.preset] ?? c.preset) : undefined;
  const preset = ALL_PALETTE_PRESETS.find((p) => p.id === mappedId);
  if (preset) return preset.palette;
  if (c?.preset === 'perso') {
    const x = c.custom as Partial<FichePalette> | undefined;
    const base: FichePalette = {
      titre: normalizeHex(x?.titre) ?? DEFAULT_PALETTE.titre,
      sousTitre: normalizeHex(x?.sousTitre) ?? DEFAULT_PALETTE.sousTitre,
      logo: normalizeHex(x?.logo) ?? DEFAULT_PALETTE.logo,
    };
    if (x?.gradient) {
      base.gradient = true;
      base.titreFin = normalizeHex(x.titreFin) ?? base.sousTitre;
      base.sousTitreFin = normalizeHex(x.sousTitreFin) ?? base.titre;
      base.angle = clampAngle(x.angle ?? 135);
    }
    const fond = normalizeHex(x?.fond);
    if (fond && fond !== '#FFFFFF') base.fond = fond;
    const texte = normalizeHex(x?.texte);
    if (texte && texte !== '#000000') base.texte = texte;
    if (x?.quadrillage === 'leger' || x?.quadrillage === 'moyen') base.quadrillage = x.quadrillage;
    return base;
  }
  return DEFAULT_PALETTE;
}

/** Variables CSS de palette (utilisables sur `[data-fiche]` et sur les aperçus de Réglages). */
export function paletteVars(p: FichePalette): Record<string, string> {
  const fond = normalizeHex(p.fond) ?? '#FFFFFF';
  const texte = normalizeHex(p.texte) ?? '#000000';
  const quadOp = p.quadrillage === 'moyen' ? '0.13' : p.quadrillage === 'leger' ? '0.06' : '0';
  const vars: Record<string, string> = {
    '--f-rouge': p.titre,
    '--f-rouge-fonce': p.sousTitre,
    '--f-rose': p.logo,
    '--f-fond': fond,
    '--f-texte': texte,
    '--f-quad-op': quadOp,
  };
  if (p.gradient) {
    const angle = clampAngle(p.angle ?? 135);
    const fin = normalizeHex(p.titreFin) ?? p.sousTitre;
    const sFin = normalizeHex(p.sousTitreFin) ?? p.titre;
    vars['--f-grad-titre'] = `linear-gradient(${angle}deg, ${p.titre}, ${fin})`;
    vars['--f-grad-section'] = `linear-gradient(${angle}deg, ${p.titre}, ${sFin})`;
    vars['--f-grad-accent'] = `linear-gradient(${angle}deg, ${p.titre}, ${fin})`;
  }
  return vars;
}

/** Pose les couleurs sur la racine d'une fiche ; elles descendent sur toutes les pages (aperçu, impression, export PNG et PDF). */
export function applyPalette(root: HTMLElement, p: FichePalette): void {
  const vars = paletteVars(p);
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  if (p.gradient) {
    root.setAttribute('data-fiche-gradient', '1');
  } else {
    root.removeAttribute('data-fiche-gradient');
    root.style.removeProperty('--f-grad-titre');
    root.style.removeProperty('--f-grad-section');
    root.style.removeProperty('--f-grad-accent');
  }
}

/** Avertit quand les titres ou le texte seraient peu lisibles sur le fond choisi (3:1 grands titres, 4.5:1 texte). */
export function paletteWarnings(p: FichePalette): string[] {
  const out: string[] = [];
  const fond = normalizeHex(p.fond) ?? '#FFFFFF';
  const texte = normalizeHex(p.texte) ?? '#000000';
  const checks: [string, string][] = [
    ['Les titres', p.titre],
    ['Les sous-titres et accents', p.sousTitre],
  ];
  if (p.gradient && p.titreFin) checks.push(['La fin du dégradé des titres', p.titreFin]);
  for (const [nom, hex] of checks) {
    const r = contrastRatio(hex, fond);
    if (r < 3) out.push(`${nom} seraient peu lisibles sur ce fond (contraste ${r.toFixed(1).replace('.', ',')}, 3 minimum). Choisis une couleur plus contrastée.`);
  }
  const rt = contrastRatio(texte, fond);
  if (rt < 4.5) out.push(`Le texte principal manquerait de contraste sur ce fond (${rt.toFixed(1).replace('.', ',')}, 4,5 minimum).`);
  return out;
}
