import { useEffect, useMemo, useState } from 'react';
import { styleFromSettings, type FicheStyle } from '../lib/render/style';
import { getAvailableFonts } from '../lib/render/typo';
import { getSettings } from '../lib/storage/settings';

const read = () => { const s = getSettings(); return JSON.stringify([s.ficheCouleurs, s.fichePolices, s.ficheTailles]); };

/** Couleurs, polices et tailles des fiches choisies dans les réglages, mises à jour dès qu'elles changent (aperçu, export). */
export function useFicheStyle(): FicheStyle {
  const [key, setKey] = useState(read);
  useEffect(() => {
    const f = () => setKey(read());
    window.addEventListener('sequentia-settings-changed', f);
    return () => window.removeEventListener('sequentia-settings-changed', f);
  }, []);
  return useMemo(() => styleFromSettings(getSettings()), [key]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Familles de polices chargées depuis le dépôt. */
export function useAvailableFonts(): string[] {
  const [list, setList] = useState(getAvailableFonts);
  useEffect(() => {
    const f = () => setList(getAvailableFonts());
    window.addEventListener('sequentia-fonts-changed', f);
    return () => window.removeEventListener('sequentia-fonts-changed', f);
  }, []);
  return list;
}
