/** Polices et tailles des fiches. Variables CSS dédiées (`--f-*`) posées sur la racine de la fiche : l'interface de l'appli ne change pas. */
export type FichePolices = { titre: string; section: string; corps: string };
/** Pourcentages (70 à 150) : échelle globale, puis un réglage par rôle. */
export type FicheTailles = { global: number; titre: number; section: number; corps: number };

export const DEFAULT_POLICES: FichePolices = { titre: 'Andaluz', section: 'Melbourne', corps: 'Inter' };
export const DEFAULT_TAILLES: FicheTailles = { global: 100, titre: 100, section: 100, corps: 100 };
export const TAILLE_PRESETS = [
  { id: 'compact', label: 'Compact', global: 90 },
  { id: 'normal', label: 'Normal', global: 100 },
  { id: 'confort', label: 'Confort', global: 115 },
] as const;
/** Polices présentes sur les appareils Apple, proposées en plus de celles du dépôt. */
export const POLICES_SYSTEME = ['Georgia', 'Palatino', 'Helvetica Neue', 'Avenir Next', 'Times New Roman', 'Arial'];

const GENERIC: Record<keyof FichePolices, string> = {
  titre: 'Georgia, serif', section: '"Helvetica Neue", Arial, sans-serif', corps: 'Inter, "Helvetica Neue", Arial, sans-serif',
};

/** Pourcentage borné entre 70 et 150 ; toute valeur invalide donne 100. */
export const pct = (v: unknown): number => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(150, Math.max(70, n)) : 100;
};

/** `"Nom", repli` ; les caractères qui pourraient sortir de la déclaration CSS sont retirés. */
export function fontStack(role: keyof FichePolices, name: string | undefined): string {
  const n = String(name ?? '').replace(/["'\\;{}<>]/g, '').trim();
  return n ? `"${n}", ${GENERIC[role]}` : GENERIC[role];
}

export function resolveTypo(p?: Partial<FichePolices>, t?: Partial<FicheTailles>): { polices: FichePolices; tailles: FicheTailles } {
  return {
    polices: { titre: p?.titre || DEFAULT_POLICES.titre, section: p?.section || DEFAULT_POLICES.section, corps: p?.corps || DEFAULT_POLICES.corps },
    tailles: { global: pct(t?.global ?? 100), titre: pct(t?.titre ?? 100), section: pct(t?.section ?? 100), corps: pct(t?.corps ?? 100) },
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

export function applyTypo(root: HTMLElement, polices: FichePolices, tailles: FicheTailles): void {
  for (const [k, v] of Object.entries(typoVars(polices, tailles))) root.style.setProperty(k, v);
}

/** Familles de polices réellement chargées depuis le dépôt (proposées dans Réglages). */
let available: string[] = [];
export const getAvailableFonts = (): string[] => available;
export function setAvailableFonts(list: string[]): void {
  available = [...new Set(list)];
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('sequentia-fonts-changed'));
}
