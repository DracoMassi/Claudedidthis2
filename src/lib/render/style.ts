import type { Settings } from '../storage/settings';
import { DEFAULT_PALETTE, resolvePalette, type FichePalette } from './palette';
import { DEFAULT_POLICES, DEFAULT_TAILLES, resolveTypo, type FichePolices, type FicheTailles } from './typo';

/** Tout ce qui change l'aspect d'une fiche sans changer son contenu. */
export type FicheStyle = { palette: FichePalette; polices: FichePolices; tailles: FicheTailles };
export const DEFAULT_STYLE: FicheStyle = { palette: DEFAULT_PALETTE, polices: DEFAULT_POLICES, tailles: DEFAULT_TAILLES };

export const styleFromSettings = (s: Pick<Settings, 'ficheCouleurs' | 'fichePolices' | 'ficheTailles'>): FicheStyle => ({
  palette: resolvePalette(s.ficheCouleurs),
  ...resolveTypo(s.fichePolices, s.ficheTailles),
});
