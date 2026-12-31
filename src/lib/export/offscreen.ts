import { ensureFontsReady } from '../render/fontsReady';
import { fitFicheTitles, renderFiche } from '../render/renderFiche';
import type { FicheStyle } from '../render/style';
import type { Fiche } from '../types';

/**
 * Dessine la fiche hors écran, à taille réelle (1240 × 1754 pour A4), le temps d'un export. L'aperçu à l'écran peut ainsi
 * être mis à l'échelle sans effet sur les PNG et les PDF.
 */
export async function withOffscreenPages<T>(fiche: Fiche, style: FicheStyle, fn: (pages: HTMLElement[]) => Promise<T>): Promise<T> {
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-99999px;top:0;width:max-content';
  const root = document.createElement('div');
  host.appendChild(root);
  document.body.appendChild(host);
  try {
    renderFiche(root, fiche, style);
    await ensureFontsReady();
    fitFicheTitles(root);
    return await fn([...root.querySelectorAll<HTMLElement>('.fiche-page')]);
  } finally {
    host.remove();
  }
}
