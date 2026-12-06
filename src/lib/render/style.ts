import type { Settings } from '../storage/settings';
import { DEFAULT_LAYOUT, resolveLayout, type FicheLayout } from './layout';
import { DEFAULT_PALETTE, resolvePalette, type FichePalette } from './palette';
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

/** Tout ce qui change l'aspect d'une fiche sans changer son contenu. */
export type FicheStyle = {
  palette: FichePalette;
  polices: FichePolices;
  tailles: FicheTailles;
  typoExtra?: FicheTypoExtra;
  layout?: FicheLayout;
};

export const DEFAULT_STYLE: FicheStyle = {
  palette: DEFAULT_PALETTE,
  polices: DEFAULT_POLICES,
  tailles: DEFAULT_TAILLES,
  typoExtra: DEFAULT_TYPO_EXTRA,
  layout: DEFAULT_LAYOUT,
};

export const styleFromSettings = (
  s: Pick<Settings, 'ficheCouleurs' | 'fichePolices' | 'ficheTailles'> &
    Partial<Pick<Settings, 'ficheTypoExtra' | 'ficheLayout'>>,
): FicheStyle => ({
  palette: resolvePalette(s.ficheCouleurs),
  ...resolveTypo(s.fichePolices, s.ficheTailles),
  typoExtra: resolveTypoExtra(s.ficheTypoExtra),
  layout: resolveLayout(s.ficheLayout),
});
