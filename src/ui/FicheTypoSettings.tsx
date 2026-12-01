import { useState, type CSSProperties } from 'react';
import { DEFAULT_POLICES, DEFAULT_TAILLES, POLICES_SYSTEME, TAILLE_PRESETS, pct, resolveTypo, typoVars, type FichePolices, type FicheTailles } from '../lib/render/typo';
import { getSettings, saveSettings } from '../lib/storage/settings';
import { SelectField } from './Field';
import { Section } from './kit';
import { useAvailableFonts } from './useFicheStyle';

const ROLES: { key: keyof FichePolices; label: string }[] = [
  { key: 'titre', label: 'Police des titres' },
  { key: 'section', label: 'Police des sections' },
  { key: 'corps', label: 'Police du texte' },
];
const CURSEURS: { key: keyof FicheTailles; label: string }[] = [
  { key: 'global', label: 'Tout' }, { key: 'titre', label: 'Titres' }, { key: 'section', label: 'Sections' }, { key: 'corps', label: 'Texte' },
];

export default function FicheTypoSettings() {
  const [cur, setCur] = useState(() => resolveTypo(getSettings().fichePolices, getSettings().ficheTailles));
  const chargees = useAvailableFonts();
  const update = (n: { polices: FichePolices; tailles: FicheTailles }) => {
    saveSettings({ fichePolices: n.polices, ficheTailles: n.tailles });
    setCur(n);
    window.dispatchEvent(new Event('sequentia-settings-changed'));
  };
  const options = (courante: string) => [...new Set([...Object.values(DEFAULT_POLICES), ...chargees, ...POLICES_SYSTEME, courante])];
  return (
    <div className="card">
      <Section title="Polices et tailles des fiches" hint="Elles s’appliquent à l’aperçu, à l’impression et aux exports PDF et PNG de toutes tes fiches, sur cet appareil. Les polices déposées dans le dossier fonts/ de ton dépôt apparaissent ici. Le contrôle de débordement tient compte de ces réglages.">
        <div className="grid3">
          {ROLES.map((r) => (
            <SelectField key={r.key} label={r.label} value={cur.polices[r.key]} onChange={(e) => update({ ...cur, polices: { ...cur.polices, [r.key]: e.target.value } })}>
              {options(cur.polices[r.key]).map((f) => <option key={f} value={f}>{f}</option>)}
            </SelectField>
          ))}
        </div>
        <div className="swatches" role="group" aria-label="Taille du texte" style={{ marginTop: 16 }}>
          {TAILLE_PRESETS.map((p) => (
            <button key={p.id} className="swatch" aria-pressed={cur.tailles.global === p.global && cur.tailles.titre === 100 && cur.tailles.section === 100 && cur.tailles.corps === 100}
              onClick={() => update({ ...cur, tailles: { ...DEFAULT_TAILLES, global: p.global } })}>{p.label} ({p.global} %)</button>
          ))}
        </div>
        <div className="sliders">
          {CURSEURS.map((c) => (
            <label key={c.key}>
              <span>{c.label} <b>{cur.tailles[c.key]} %</b></span>
              <input type="range" min={70} max={150} step={5} value={cur.tailles[c.key]} onChange={(e) => update({ ...cur, tailles: { ...cur.tailles, [c.key]: pct(e.target.value) } })} />
            </label>
          ))}
        </div>
        <div className="typo-preview" aria-hidden="true" style={typoVars(cur.polices, cur.tailles) as CSSProperties}>
          <span className="tp-titre">Théorème de Rolle</span>
          <span className="tp-section">Énoncé</span>
          <span className="tp-corps">Soit f continue sur [a, b], dérivable sur ]a, b[, avec f(a) = f(b).</span>
        </div>
        <div className="toolbar" style={{ marginTop: 16, marginBottom: 0 }}>
          <button onClick={() => update({ polices: DEFAULT_POLICES, tailles: DEFAULT_TAILLES })}>Revenir aux réglages d’origine</button>
        </div>
      </Section>
    </div>
  );
}
