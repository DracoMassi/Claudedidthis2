import { useEffect, useMemo, useState } from 'react';
import { styleFromSettings, type FicheStyle } from '../lib/render/style';
import { getAvailableFonts } from '../lib/render/typo';
import { getSettings } from '../lib/storage/settings';

const read = () => {
  const s = getSettings();
  return JSON.stringify([s.ficheCouleurs, s.fichePolices, s.ficheTailles, s.ficheTypoExtra, s.ficheLayout]);
};

/** Couleurs, dégradés, polices, typographie avancée et mise en page des fiches (aperçu et exports). */
export function useFicheStyle(): FicheStyle {
  const [key, setKey] = useState(read);
  useEffect(() => {
    const f = () => setKey(read());
    window.addEventListener('sequentia-settings-changed', f);
    return () => window.removeEventListener('sequentia-settings-changed', f);
  }, []);
  return useMemo(() => styleFromSettings(getSettings()), [key]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Familles de polices chargées (dépôt GitHub + polices importées localement). */
export function useAvailableFonts(): string[] {
  const [list, setList] = useState(getAvailableFonts);
  useEffect(() => {
    const f = () => setList(getAvailableFonts());
    window.addEventListener('sequentia-fonts-changed', f);
    return () => window.removeEventListener('sequentia-fonts-changed', f);
  }, []);
  return list;
}
