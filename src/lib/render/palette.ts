import { contrastRatio } from '../../theme/contrast';

/** Couleurs de la charte des fiches : titres, sous-titres/pièges, logo + options dégradé, fond et texte. */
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
  { id: 'sequentia', label: 'Séquentia (rouge)', palette: { titre: '#DD0033', sousTitre: '#B10029', logo: '#CB8593' } },
  { id: 'ocean', label: 'Océan', palette: { titre: '#0A66C2', sousTitre: '#084A8F', logo: '#7FA8D1' } },
  { id: 'foret', label: 'Forêt', palette: { titre: '#1F8A4C', sousTitre: '#16663A', logo: '#7DB896' } },
  { id: 'violet', label: 'Violet', palette: { titre: '#7B3FE4', sousTitre: '#5B2BB0', logo: '#A68BD6' } },
  { id: 'orange', label: 'Orange', palette: { titre: '#D9480F', sousTitre: '#A63A0B', logo: '#E0A178' } },
  { id: 'encre', label: 'Encre (noir et gris)', palette: { titre: '#1A1A1A', sousTitre: '#000000', logo: '#8A8A8A' } },
];

export const GRADIENT_PRESETS: { id: string; label: string; palette: FichePalette }[] = [
  {
    id: 'grad-rubis',
    label: 'Rubis → Corail',
    palette: { titre: '#DD0033', titreFin: '#D9480F', sousTitre: '#9E0024', sousTitreFin: '#C2410C', logo: '#CB8593', gradient: true, angle: 135 },
  },
  {
    id: 'grad-polaire',
    label: 'Saphir → Cyan',
    palette: { titre: '#0A66C2', titreFin: '#0E7490', sousTitre: '#084A8F', sousTitreFin: '#155E75', logo: '#7FA8D1', gradient: true, angle: 135 },
  },
  {
    id: 'grad-emeraude',
    label: 'Émeraude → Menthe',
    palette: { titre: '#1F8A4C', titreFin: '#0F766E', sousTitre: '#16663A', sousTitreFin: '#115E59', logo: '#7DB896', gradient: true, angle: 135 },
  },
  {
    id: 'grad-amethyste',
    label: 'Améthyste → Magenta',
    palette: { titre: '#6D28D9', titreFin: '#BE185D', sousTitre: '#4C1D95', sousTitreFin: '#9D174D', logo: '#A68BD6', gradient: true, angle: 135 },
  },
  {
    id: 'grad-ambre',
    label: 'Ambre → Carmin',
    palette: { titre: '#B45309', titreFin: '#DC2626', sousTitre: '#92400E', sousTitreFin: '#991B1B', logo: '#D99B66', gradient: true, angle: 135 },
  },
  {
    id: 'grad-ardoise',
    label: 'Ardoise → Cobalt',
    palette: { titre: '#1E293B', titreFin: '#1D4ED8', sousTitre: '#0F172A', sousTitreFin: '#1E40AF', logo: '#7B8CA3', gradient: true, angle: 135 },
  },
];

export const ALL_PALETTE_PRESETS = [...PRESETS, ...GRADIENT_PRESETS];
export const DEFAULT_PALETTE: FichePalette = PRESETS[0].palette;
export const DEFAULT_COULEURS: FicheCouleurs = { preset: 'sequentia', custom: DEFAULT_PALETTE };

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
  const preset = ALL_PALETTE_PRESETS.find((p) => p.id === c?.preset);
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
    ['Les sous-titres et les pièges', p.sousTitre],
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
