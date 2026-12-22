import { useState, type CSSProperties } from 'react';
import {
  DEFAULT_COULEURS,
  GRADIENT_PRESETS,
  PRESETS,
  paletteVars,
  paletteWarnings,
  resolvePalette,
  type FichePalette,
} from '../lib/render/palette';
import { getSettings, saveSettings } from '../lib/storage/settings';
import { SelectField } from './Field';
import { Notice, Section } from './kit';

const CHAMPS: { key: 'titre' | 'sousTitre' | 'logo'; label: string }[] = [
  { key: 'titre', label: 'Titres' },
  { key: 'sousTitre', label: 'Sous-titres et accents' },
  { key: 'logo', label: 'Logo' },
];

const bande = (p: FichePalette) =>
  p.gradient
    ? `linear-gradient(${p.angle ?? 135}deg, ${p.titre} 0%, ${p.titreFin ?? p.sousTitre} 72%, ${p.logo} 100%)`
    : `linear-gradient(90deg, ${p.titre} 0 34%, ${p.sousTitre} 34% 67%, ${p.logo} 67% 100%)`;

export default function FichePaletteSettings() {
  const [c, setC] = useState(() => getSettings().ficheCouleurs);
  const update = (next: typeof c) => {
    saveSettings({ ficheCouleurs: next });
    setC(next);
    window.dispatchEvent(new Event('sequentia-settings-changed'));
  };
  const palette = resolvePalette(c);
  const warnings = paletteWarnings(palette);
  const previewStyle = {
    ...paletteVars(palette),
    backgroundColor: palette.fond ?? '#FFFFFF',
    color: palette.texte ?? '#000000',
  } as CSSProperties;

  const setCustom = (patch: Partial<FichePalette>) => {
    update({ preset: 'perso', custom: { ...palette, ...patch } });
  };

  return (
    <div className="card">
      <Section title="Couleurs des fiches" hint="Palettes unies, dégradés linéaires, couleur de fond et texte. S’appliquent à l’aperçu, à l’impression et aux exports PDF/PNG.">
        <div className="swatches" role="group" aria-label="Palette des fiches">
          {PRESETS.map((p) => (
            <button key={p.id} className="swatch" aria-pressed={c.preset === p.id} onClick={() => update({ ...c, preset: p.id })}>
              <i style={{ background: bande(p.palette) }} />{p.label}
            </button>
          ))}
        </div>

        <p className="muted" style={{ margin: '16px 0 8px', fontSize: 14, fontWeight: 600 }}>Dégradés</p>
        <div className="swatches" role="group" aria-label="Dégradés des fiches">
          {GRADIENT_PRESETS.map((p) => (
            <button key={p.id} className="swatch" aria-pressed={c.preset === p.id} onClick={() => update({ ...c, preset: p.id })}>
              <i style={{ background: bande(p.palette) }} />{p.label}
            </button>
          ))}
          <button className="swatch" aria-pressed={c.preset === 'perso'} onClick={() => update({ ...c, preset: 'perso' })}>
            <i style={{ background: bande(resolvePalette({ preset: 'perso', custom: c.custom })) }} />Personnalisé
          </button>
        </div>

        {c.preset === 'perso' && (
          <div className="expert-subcard">
            <div className="colors">
              {CHAMPS.map((f) => (
                <label key={f.key}>
                  {f.label}
                  <input type="color" value={palette[f.key]} onChange={(e) => setCustom({ [f.key]: e.target.value.toUpperCase() })} />
                </label>
              ))}
              <label>
                Fond de page
                <input type="color" value={palette.fond ?? '#FFFFFF'} onChange={(e) => setCustom({ fond: e.target.value.toUpperCase() })} />
              </label>
              <label>
                Texte principal
                <input type="color" value={palette.texte ?? '#000000'} onChange={(e) => setCustom({ texte: e.target.value.toUpperCase() })} />
              </label>
            </div>

            <div className="expert-inline-row" style={{ marginTop: 14 }}>
              <label className="check">
                <input
                  type="checkbox"
                  checked={Boolean(palette.gradient)}
                  onChange={(e) => setCustom({
                    gradient: e.target.checked,
                    titreFin: palette.titreFin ?? palette.sousTitre,
                    sousTitreFin: palette.sousTitreFin ?? palette.titre,
                    angle: palette.angle ?? 135,
                  })}
                />
                <span>Activer le dégradé linéaire sur les titres, filets et graphes</span>
              </label>
            </div>

            {palette.gradient && (
              <div className="colors" style={{ marginTop: 12, alignItems: 'end' }}>
                <label>
                  Fin dégradé (titres)
                  <input type="color" value={palette.titreFin ?? palette.sousTitre} onChange={(e) => setCustom({ titreFin: e.target.value.toUpperCase() })} />
                </label>
                <label>
                  Fin dégradé (sections)
                  <input type="color" value={palette.sousTitreFin ?? palette.titre} onChange={(e) => setCustom({ sousTitreFin: e.target.value.toUpperCase() })} />
                </label>
                <label style={{ minWidth: 160 }}>
                  <span>Angle <b>{palette.angle ?? 135}°</b></span>
                  <input
                    type="range"
                    min={0}
                    max={360}
                    step={5}
                    value={palette.angle ?? 135}
                    onChange={(e) => setCustom({ angle: Number(e.target.value) })}
                  />
                </label>
              </div>
            )}

            <div style={{ maxWidth: 240, marginTop: 12 }}>
              <SelectField
                label="Quadrillage discret sur la fiche"
                value={palette.quadrillage ?? 'aucun'}
                onChange={(e) => setCustom({ quadrillage: e.target.value as 'aucun' | 'leger' | 'moyen' })}
                fieldStyle={{ margin: 0 }}
              >
                <option value="aucun">Aucun (papier uni)</option>
                <option value="leger">Léger</option>
                <option value="moyen">Moyen</option>
              </SelectField>
            </div>
          </div>
        )}

        <div
          className="palette-preview"
          data-fiche-gradient={palette.gradient ? '1' : undefined}
          aria-hidden="true"
          style={previewStyle}
        >
          <span className="pp-logo">sequentia</span>
          <span className="pp-titre">Thermodynamique</span>
          <span className="pp-sous">Loi des gaz parfaits &amp; premier principe</span>
          <span className="pp-accent">PV = nRT — P en Pa, V en m³, T en K</span>
        </div>
        {warnings.map((w) => <Notice key={w} kind="error">{w}</Notice>)}
        <div className="toolbar" style={{ marginTop: 16, marginBottom: 0 }}>
          <button onClick={() => update(DEFAULT_COULEURS)}>Revenir à la charte Séquentia</button>
        </div>
      </Section>
    </div>
  );
}
