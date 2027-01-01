/**
 * Contrainte de longueur et ajustement automatique sur une seule ligne
 * du titre principal (`meta.titre`) des fiches Séquentia.
 */
export const MAX_FICHE_TITRE_CHARS = 38;

const TITLE_FORMULA_PATTERNS: [RegExp, string][] = [
  [/\$/, 'délimiteur $'],
  [/\\\(|\\\)|\\\[|\\\]/, 'délimiteur mathématique'],
  [/\\[a-zA-Z]{2,}/, 'commande LaTeX'],
  [/\^\{?[\w+\-]+\}?/, 'exposant (^)'],
  [/_\{?[\w+\-]+\}?/, 'indice (_)'],
];

/** Détecte si un titre principal contient une formule mathématique ou du LaTeX brut. */
export function titleHasFormula(titre: string): string | null {
  const clean = titre.trim();
  if (!clean) return null;
  for (const [re, label] of TITLE_FORMULA_PATTERNS) {
    if (re.test(clean)) return label;
  }
  return null;
}

const MIN_TITLE_SCALE = 0.42;
const SAFETY_RATIO = 0.985;

/** Estimation déterministe du facteur d'échelle avant mesure réelle des polices (SSR, jsdom, premier rendu). */
export function estimateTitleFitScale(titre: string, isUppercase = false): number {
  const clean = titre.trim();
  if (!clean) return 1;
  // Pondération légère : capitales et glyphes larges occupent davantage d'espace horizontal en Andaluz.
  let visualLen = 0;
  for (const ch of clean) {
    if (ch === ' ' || ch === '’' || ch === "'" || ch === 'i' || ch === 'l' || ch === '!' || ch === '.') {
      visualLen += 0.55;
    } else if (ch === 'm' || ch === 'w' || ch === 'M' || ch === 'W' || ch === 'œ' || ch === 'æ') {
      visualLen += 1.35;
    } else if (isUppercase || (ch >= 'A' && ch <= 'Z') || (ch >= 'À' && ch <= 'Þ')) {
      visualLen += 1.15;
    } else {
      visualLen += 0.95;
    }
  }
  const threshold = isUppercase ? 22 : 26;
  if (visualLen <= threshold) return 1;
  return Math.max(MIN_TITLE_SCALE, Math.min(1, Number((threshold / visualLen).toFixed(3))));
}

/**
 * Mesure la largeur réelle de chaque `.fiche-titre` dans sa page et ajuste
 * `--f-titre-fit` pour que le titre tienne exactement sur une seule ligne.
 */
export function fitFicheTitles(root: HTMLElement): void {
  const titles = root.querySelectorAll<HTMLElement>('.fiche-titre');
  for (const h1 of titles) {
    const page = h1.closest<HTMLElement>('.fiche-page');
    if (!page) continue;
    const isUpper = root.getAttribute('data-matiere') === 'philosophie';
    const fallback = estimateTitleFitScale(h1.textContent ?? '', isUpper);
    if (h1.clientWidth <= 0 || h1.scrollWidth <= 0) {
      h1.style.setProperty('--f-titre-fit', String(fallback));
      continue;
    }

    // Mesure à échelle 1 pour calculer le ratio exact.
    h1.style.setProperty('--f-titre-fit', '1');
    const available = h1.clientWidth;
    const natural = h1.scrollWidth;
    if (natural <= available) {
      continue;
    }

    let scale = Math.max(MIN_TITLE_SCALE, Math.min(1, (available / natural) * SAFETY_RATIO));
    h1.style.setProperty('--f-titre-fit', scale.toFixed(3));

    // Affine par petits pas en cas d'arrondi sous-pixel après changement de taille de police.
    for (let i = 0; i < 8 && h1.scrollWidth > available + 1 && scale > MIN_TITLE_SCALE; i++) {
      scale = Math.max(MIN_TITLE_SCALE, Number((scale - 0.025).toFixed(3)));
      h1.style.setProperty('--f-titre-fit', scale.toFixed(3));
    }
  }
}
