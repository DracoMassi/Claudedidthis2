import { useEffect, useState } from 'react';
import { PRESETS } from '../lib/render/palette';
import { DEFAULT_TAILLES, TAILLE_PRESETS } from '../lib/render/typo';
import { getSettings, saveSettings } from '../lib/storage/settings';
import { SelectField } from './Field';

const notify = () => window.dispatchEvent(new Event('sequentia-settings-changed'));

/** Choix rapide des couleurs et de la taille du texte à côté de l'aperçu ; le détail (couleurs, polices, curseurs) est dans Réglages. */
export default function PaletteQuick() {
  const [c, setC] = useState(() => ({ couleurs: getSettings().ficheCouleurs, tailles: getSettings().ficheTailles }));
  useEffect(() => {
    const f = () => setC({ couleurs: getSettings().ficheCouleurs, tailles: getSettings().ficheTailles });
    window.addEventListener('sequentia-settings-changed', f);
    return () => window.removeEventListener('sequentia-settings-changed', f);
  }, []);
  const t = c.tailles;
  const preset = TAILLE_PRESETS.find((p) => p.global === t.global && t.titre === 100 && t.section === 100 && t.corps === 100);
  return (
    <div className="modelrow grid2">
      <SelectField label="Couleurs des fiches" value={c.couleurs.preset} onChange={(e) => { saveSettings({ ficheCouleurs: { ...getSettings().ficheCouleurs, preset: e.target.value } }); notify(); }}>
        {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        <option value="perso">Personnalisé (voir Réglages)</option>
      </SelectField>
      <SelectField label="Taille du texte" value={preset?.id ?? 'perso'} onChange={(e) => {
        const p = TAILLE_PRESETS.find((x) => x.id === e.target.value);
        if (p) { saveSettings({ ficheTailles: { ...DEFAULT_TAILLES, global: p.global } }); notify(); }
      }}>
        {TAILLE_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label} ({p.global} %)</option>)}
        {!preset && <option value="perso">Personnalisée (voir Réglages)</option>}
      </SelectField>
    </div>
  );
}
