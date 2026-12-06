import { useEffect, useState } from 'react';
import { EXPERT_PROFILES, type SavedStyleProfile } from '../lib/render/layout';
import { ALL_PALETTE_PRESETS } from '../lib/render/palette';
import { DEFAULT_TAILLES, TAILLE_PRESETS } from '../lib/render/typo';
import { getSettings, saveSettings } from '../lib/storage/settings';
import { SelectField } from './Field';

const notify = () => window.dispatchEvent(new Event('sequentia-settings-changed'));

/** Choix rapide des profils, couleurs et tailles à côté de l'aperçu ; le studio complet est dans Réglages. */
export default function PaletteQuick() {
  const [c, setC] = useState(() => {
    const s = getSettings();
    return { couleurs: s.ficheCouleurs, tailles: s.ficheTailles, profils: s.ficheProfils ?? [] };
  });
  useEffect(() => {
    const f = () => {
      const s = getSettings();
      setC({ couleurs: s.ficheCouleurs, tailles: s.ficheTailles, profils: s.ficheProfils ?? [] });
    };
    window.addEventListener('sequentia-settings-changed', f);
    return () => window.removeEventListener('sequentia-settings-changed', f);
  }, []);

  const allProfiles: SavedStyleProfile[] = [...c.profils, ...EXPERT_PROFILES];
  const t = c.tailles;
  const preset = TAILLE_PRESETS.find((p) => p.global === t.global && t.titre === 100 && t.section === 100 && t.corps === 100);

  return (
    <div className="modelrow grid3">
      <SelectField
        label="Profil de style"
        value=""
        onChange={(e) => {
          const prof = allProfiles.find((x) => x.id === e.target.value);
          if (!prof) return;
          saveSettings({
            ficheCouleurs: prof.couleurs,
            fichePolices: prof.polices,
            ficheTailles: prof.tailles,
            ficheTypoExtra: prof.typoExtra,
            ficheLayout: prof.layout,
          });
          notify();
        }}
      >
        <option value="">Appliquer un profil…</option>
        {allProfiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </SelectField>
      <SelectField label="Couleurs des fiches" value={c.couleurs.preset} onChange={(e) => { saveSettings({ ficheCouleurs: { ...getSettings().ficheCouleurs, preset: e.target.value } }); notify(); }}>
        {ALL_PALETTE_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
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
