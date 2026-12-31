/** Polices et tailles des fiches. Variables CSS dédiées (`--f-*`) posées sur la racine de la fiche : l'interface de l'appli ne change pas. */
export type FichePolices = { titre: string; section: string; corps: string };
/** Pourcentages (70 à 150) : échelle globale, puis un réglage par rôle. */
export type FicheTailles = { global: number; titre: number; section: number; corps: number };
/** Réglages typographiques avancés (Mode Expert). */
export type FicheTypoExtra = {
  poidsTitre: number;
  poidsSection: number;
  poidsCorps: number;
  interligne: number;
  espacementTitre: number;
  espacementSection: number;
  titreItalique: boolean;
  sectionMajuscules: boolean;
};

export const DEFAULT_POLICES: FichePolices = { titre: 'Andaluz', section: 'Melbourne', corps: 'Melbourne' };
export const DEFAULT_TAILLES: FicheTailles = { global: 100, titre: 100, section: 100, corps: 100 };
export const DEFAULT_TYPO_EXTRA: FicheTypoExtra = {
  poidsTitre: 400,
  poidsSection: 700,
  poidsCorps: 400,
  interligne: 1.37,
  espacementTitre: 0,
  espacementSection: 0,
  titreItalique: false,
  sectionMajuscules: false,
};

export const TAILLE_PRESETS = [
  { id: 'compact', label: 'Compact', global: 90 },
  { id: 'normal', label: 'Normal', global: 100 },
  { id: 'confort', label: 'Confort', global: 115 },
] as const;

/** Polices embarquées hors ligne dans l'application (toujours disponibles sans réseau). */
export const POLICES_INTEGREES = ['Andaluz', 'Melbourne', 'IBM Plex Sans', 'Source Serif 4', 'Inter', 'JetBrains Mono'];

/** Polices présentes sur les appareils Apple/Windows/Web, proposées en plus de celles du dépôt et des polices importées. */
export const POLICES_SYSTEME = ['Georgia', 'Palatino', 'Helvetica Neue', 'Avenir Next', 'Times New Roman', 'Arial'];

const VARIABLE_ALIASES: Record<string, string> = {
  Inter: '"Inter", "Inter Variable", "IBM Plex Sans"',
  'Source Serif 4': '"Source Serif 4", "Source Serif 4 Variable"',
  'JetBrains Mono': '"JetBrains Mono", "JetBrains Mono Variable"',
  Andaluz: '"Andaluz", "Source Serif 4 Variable", "Source Serif 4"',
  Melbourne: '"Melbourne", "IBM Plex Sans", "Inter Variable"',
};

const GENERIC: Record<keyof FichePolices, string> = {
  titre: 'Georgia, serif',
  section: '"Helvetica Neue", Arial, sans-serif',
  corps: 'Inter, "Helvetica Neue", Arial, sans-serif',
};

/** Pourcentage borné entre 70 et 150 ; toute valeur invalide donne 100. */
export const pct = (v: unknown): number => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(150, Math.max(70, n)) : 100;
};

const clamp = (v: unknown, min: number, max: number, def: number, step = 1): number => {
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  const clamped = Math.min(max, Math.max(min, n));
  return Math.round(clamped / step) * step;
};

/** `"Nom", repli` ; les caractères qui pourraient sortir de la déclaration CSS sont retirés. */
export function fontStack(role: keyof FichePolices, name: string | undefined): string {
  const n = String(name ?? '').replace(/["'\\;{}<>]/g, '').trim();
  if (!n) return GENERIC[role];
  const primary = VARIABLE_ALIASES[n] ?? `"${n}"`;
  return `${primary}, ${GENERIC[role]}`;
}

export function resolveTypo(p?: Partial<FichePolices>, t?: Partial<FicheTailles>): { polices: FichePolices; tailles: FicheTailles } {
  const cleanName = (v: unknown, def: string): string => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 80) : def);
  return {
    polices: {
      titre: cleanName(p?.titre, DEFAULT_POLICES.titre),
      section: cleanName(p?.section, DEFAULT_POLICES.section),
      corps: cleanName(p?.corps, DEFAULT_POLICES.corps),
    },
    tailles: { global: pct(t?.global ?? 100), titre: pct(t?.titre ?? 100), section: pct(t?.section ?? 100), corps: pct(t?.corps ?? 100) },
  };
}

export function resolveTypoExtra(e?: Partial<FicheTypoExtra>): FicheTypoExtra {
  return {
    poidsTitre: clamp(e?.poidsTitre, 300, 900, DEFAULT_TYPO_EXTRA.poidsTitre, 100),
    poidsSection: clamp(e?.poidsSection, 300, 900, DEFAULT_TYPO_EXTRA.poidsSection, 100),
    poidsCorps: clamp(e?.poidsCorps, 300, 800, DEFAULT_TYPO_EXTRA.poidsCorps, 100),
    interligne: Number(clamp(e?.interligne, 1.1, 1.8, DEFAULT_TYPO_EXTRA.interligne, 0.05).toFixed(2)),
    espacementTitre: Number(clamp(e?.espacementTitre, -0.05, 0.15, DEFAULT_TYPO_EXTRA.espacementTitre, 0.01).toFixed(2)),
    espacementSection: Number(clamp(e?.espacementSection, -0.04, 0.15, DEFAULT_TYPO_EXTRA.espacementSection, 0.01).toFixed(2)),
    titreItalique: Boolean(e?.titreItalique),
    sectionMajuscules: Boolean(e?.sectionMajuscules),
  };
}

/** Variables CSS correspondantes (aussi utilisées pour les aperçus dans Réglages). */
export function typoVars(polices: FichePolices, tailles: FicheTailles): Record<string, string> {
  return {
    '--f-font-titre': fontStack('titre', polices.titre),
    '--f-font-section': fontStack('section', polices.section),
    '--f-font-corps': fontStack('corps', polices.corps),
    '--f-k': String(tailles.global / 100),
    '--f-k-titre': String(tailles.titre / 100),
    '--f-k-section': String(tailles.section / 100),
    '--f-k-corps': String(tailles.corps / 100),
  };
}

export function typoExtraVars(extra: FicheTypoExtra): Record<string, string> {
  return {
    '--f-w-titre': String(extra.poidsTitre),
    '--f-w-section': String(extra.poidsSection),
    '--f-w-corps': String(extra.poidsCorps),
    '--f-lh': String(extra.interligne),
    '--f-ls-titre': `${extra.espacementTitre}em`,
    '--f-ls-section': `${extra.espacementSection}em`,
    '--f-style-titre': extra.titreItalique ? 'italic' : 'normal',
    '--f-tt-section': extra.sectionMajuscules ? 'uppercase' : 'none',
  };
}

export function applyTypo(root: HTMLElement, polices: FichePolices, tailles: FicheTailles, extra?: Partial<FicheTypoExtra>): void {
  for (const [k, v] of Object.entries(typoVars(polices, tailles))) root.style.setProperty(k, v);
  if (extra) {
    for (const [k, v] of Object.entries(typoExtraVars(resolveTypoExtra(extra)))) root.style.setProperty(k, v);
  }
}

/** Familles de polices réellement chargées (dépôt GitHub + polices importées localement), proposées dans Réglages. */
let available: string[] = [];
export const getAvailableFonts = (): string[] => available;
export function setAvailableFonts(list: string[]): void {
  available = [...new Set(list)];
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('sequentia-fonts-changed'));
}
export function addAvailableFonts(list: string[]): void {
  if (!list.length) return;
  setAvailableFonts([...available, ...list]);
}
