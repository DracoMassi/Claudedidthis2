import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_LAYOUT,
  EXPERT_PROFILES,
  exportProfileJson,
  parseProfileJson,
  resolveLayout,
  type BlockStyleMode,
  type FicheLayout,
  type LogoMode,
  type SavedStyleProfile,
} from '../lib/render/layout';
import { renderFiche } from '../lib/render/renderFiche';
import { sanitizeSvg } from '../lib/render/sanitizeSvg';
import { getSettings, saveSettings } from '../lib/storage/settings';
import type { Fiche } from '../lib/types';
import { SelectField, TextField } from './Field';
import FitPreview from './FitPreview';
import { Notice, Section } from './kit';
import { useFicheStyle } from './useFicheStyle';

const SAMPLE_FICHE: Fiche = {
  schema_version: '1.2',
  meta: { titre: 'Cinétique chimique', matiere: 'chimie', niveau: 'mpsi', chapitre: 'Vitesses', statut: 'verifie', format: 'fiche' },
  pages: [
    {
      titre_page: 'Lois de vitesse et ordre',
      blocks: [
        { type: 'definition', terme: 'Vitesse de réaction', enonce: 'Pour $0 = \\sum \\nu_i X_i$, la vitesse volumique vaut $v = \\frac{1}{\\nu_i}\\frac{\\dd[X_i]}{\\dd t}$.' },
        {
          type: 'formulaire',
          titre: 'Ordre 1 — Relations clés',
          lignes: [
            { label: 'Loi cinétique', latex: '[A](t) = [A]_0 e^{-kt}' },
            { label: 'Temps de demi-réaction', latex: 't_{1/2} = \\frac{\\ln 2}{k}' },
          ],
        },
        { type: 'formule', latex: 'v = k \\prod_{i\\text{ réactifs}} [X_i]^{\\alpha_i}', legende: 'Légende masquée par défaut en mode Expert.' },
        {
          type: 'graphe',
          legende: 'Décroissance exponentielle (ordre 1) et temps de demi-réaction',
          axes: { x: { min: 0, max: 4, pas: 1, label: 't/τ' }, y: { min: 0, max: 1.1, pas: 0.5, label: '[A]/[A]₀' }, grille: true },
          courbes: [{ expr: 'exp(-x)', label: '[A]', style: 'plein' }],
          points: [{ x: 0.693, y: 0.5, label: 't₁/₂', marque: 'rond' }],
        },
      ],
    },
  ],
};

const BLOCK_STYLES: { id: BlockStyleMode; label: string }[] = [
  { id: 'epure', label: 'Épuré (sans cadre)' },
  { id: 'filet', label: 'Filet coloré' },
  { id: 'carte', label: 'Carte teintée' },
  { id: 'contour', label: 'Encadré fin' },
];

const notify = () => window.dispatchEvent(new Event('sequentia-settings-changed'));

export default function FicheExpertSettings() {
  const [layout, setLayout] = useState<FicheLayout>(() => resolveLayout(getSettings().ficheLayout));
  const [profils, setProfils] = useState<SavedStyleProfile[]>(() => getSettings().ficheProfils ?? []);
  const [profileName, setProfileName] = useState('');
  const [msg, setMsg] = useState('');
  const style = useFicheStyle();
  const previewRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onChange = () => {
      const s = getSettings();
      setLayout(resolveLayout(s.ficheLayout));
      setProfils(s.ficheProfils ?? []);
    };
    window.addEventListener('sequentia-settings-changed', onChange);
    return () => window.removeEventListener('sequentia-settings-changed', onChange);
  }, []);

  useEffect(() => {
    if (previewRef.current) renderFiche(previewRef.current, SAMPLE_FICHE, style);
  }, [style]);

  const updateLayout = (patch: Partial<FicheLayout>) => {
    const next = resolveLayout({ ...layout, ...patch });
    saveSettings({ ficheLayout: next });
    setLayout(next);
    notify();
  };

  const applyProfile = (p: SavedStyleProfile) => {
    saveSettings({
      ficheCouleurs: p.couleurs,
      fichePolices: p.polices,
      ficheTailles: p.tailles,
      ficheTypoExtra: p.typoExtra,
      ficheLayout: p.layout,
    });
    notify();
    setMsg(`Profil appliqué : ${p.name}`);
  };

  const saveCurrentProfile = () => {
    const name = profileName.trim();
    if (!name) return;
    const s = getSettings();
    const prof: SavedStyleProfile = {
      id: `user-${Date.now().toString(36)}`,
      name,
      couleurs: s.ficheCouleurs,
      polices: s.fichePolices,
      tailles: s.ficheTailles,
      typoExtra: s.ficheTypoExtra,
      layout: resolveLayout(s.ficheLayout),
    };
    const next = [prof, ...profils.filter((x) => x.name !== name)];
    saveSettings({ ficheProfils: next });
    setProfils(next);
    setProfileName('');
    notify();
    setMsg(`Profil « ${name} » enregistré.`);
  };

  const deleteProfile = (id: string) => {
    const next = profils.filter((x) => x.id !== id);
    saveSettings({ ficheProfils: next });
    setProfils(next);
    notify();
  };

  const exportCurrentProfile = () => {
    const s = getSettings();
    const prof: SavedStyleProfile = {
      id: 'export',
      name: profileName.trim() || 'Mon style Séquentia',
      couleurs: s.ficheCouleurs,
      polices: s.fichePolices,
      tailles: s.ficheTailles,
      typoExtra: s.ficheTypoExtra,
      layout: resolveLayout(s.ficheLayout),
    };
    const blob = new Blob([exportProfileJson(prof)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'sequentia-style.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 8000);
  };

  const importProfileFile = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    const parsed = parseProfileJson(await f.text());
    if (!parsed) {
      setMsg('Fichier de style invalide.');
      return;
    }
    const next = [parsed, ...profils.filter((x) => x.id !== parsed.id)];
    saveSettings({ ficheProfils: next });
    setProfils(next);
    applyProfile(parsed);
  };

  const onLogoFile = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    setMsg('');
    if (f.size > 600 * 1024) {
      setMsg('Logo trop lourd (600 Ko maximum).');
      return;
    }
    if (f.name.toLowerCase().endsWith('.svg') || f.type === 'image/svg+xml') {
      const clean = sanitizeSvg(await f.text());
      if (!clean) {
        setMsg('Fichier SVG invalide.');
        return;
      }
      updateLayout({ logoMode: 'image', logoImageDataUrl: clean });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') updateLayout({ logoMode: 'image', logoImageDataUrl: reader.result });
    };
    reader.readAsDataURL(f);
  };

  return (
    <div className="card">
      <Section title="Studio Expert · Mise en page, espacements et logo" hint="Contrôle total sur la géométrie des fiches : colonnes, marges, densité, blocs, formules et identité visuelle.">
        <div className="expert-studio-grid">
          <div className="expert-controls">
            <h3 className="expert-subhead">1. Profils complets</h3>
            <div className="expert-chip-list">
              {EXPERT_PROFILES.map((p) => (
                <button key={p.id} type="button" className="btn ghost expert-mini-btn" onClick={() => applyProfile(p)}>
                  {p.name}
                </button>
              ))}
              {profils.map((p) => (
                <span key={p.id} className="chip" data-k="accent">
                  <button type="button" className="chip-apply" onClick={() => applyProfile(p)}>{p.name}</button>
                  <button type="button" className="chip-x" aria-label={`Supprimer ${p.name}`} onClick={() => deleteProfile(p.id)}>×</button>
                </span>
              ))}
            </div>

            <div className="expert-save-row">
              <TextField label="Nom du nouveau profil" value={profileName} onChange={(e) => setProfileName(e.target.value)} fieldStyle={{ margin: 0, flex: '1 1 180px' }} />
              <button type="button" className="btn" disabled={!profileName.trim()} onClick={saveCurrentProfile}>Sauvegarder</button>
              <button type="button" className="btn ghost" onClick={exportCurrentProfile}>Exporter JSON</button>
              <label className="btn ghost expert-file-btn">
                Importer JSON
                <input type="file" accept=".json,application/json" onChange={(e) => { void importProfileFile(e.target.files); e.target.value = ''; }} />
              </label>
            </div>

            <h3 className="expert-subhead">2. Disposition et style des blocs</h3>
            <div className="grid3">
              <SelectField label="Colonnes" value={String(layout.colonnes)} onChange={(e) => updateLayout({ colonnes: e.target.value === '2' ? 2 : 1 })}>
                <option value="1">1 colonne (classique)</option>
                <option value="2">2 colonnes (dense intelligent)</option>
              </SelectField>
              <SelectField label="Style des blocs" value={layout.styleBloc} onChange={(e) => updateLayout({ styleBloc: e.target.value as BlockStyleMode })}>
                {BLOCK_STYLES.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
              </SelectField>
              <SelectField label="Titre de la fiche" value={layout.alignTitre} onChange={(e) => updateLayout({ alignTitre: e.target.value as 'center' | 'left' })}>
                <option value="center">Centré</option>
                <option value="left">Aligné à gauche</option>
              </SelectField>
            </div>

            <div className="expert-inline-row" style={{ marginTop: 8 }}>
              <label className="check">
                <input
                  type="checkbox"
                  checked={layout.masquerLegendeFormule}
                  onChange={(e) => updateLayout({ masquerLegendeFormule: e.target.checked })}
                />
                <span>Masquer le petit texte gris sous les grandes formules</span>
              </label>
            </div>

            <h3 className="expert-subhead">3. Espacements et marges (px / %)</h3>
            <div className="sliders">
              <label>
                <span>Marges haut/bas <b>{layout.margeY} px</b></span>
                <input type="range" min={20} max={110} step={2} value={layout.margeY} onChange={(e) => updateLayout({ margeY: Number(e.target.value) })} />
              </label>
              <label>
                <span>Marges gauche/droite <b>{layout.margeX} px</b></span>
                <input type="range" min={20} max={110} step={2} value={layout.margeX} onChange={(e) => updateLayout({ margeX: Number(e.target.value) })} />
              </label>
              <label>
                <span>Écart entre blocs <b>{layout.espaceBlocs} px</b></span>
                <input type="range" min={6} max={48} step={2} value={layout.espaceBlocs} onChange={(e) => updateLayout({ espaceBlocs: Number(e.target.value) })} />
              </label>
              <label>
                <span>Sous titre de bloc <b>{layout.espaceTitreBloc} px</b></span>
                <input type="range" min={2} max={24} step={1} value={layout.espaceTitreBloc} onChange={(e) => updateLayout({ espaceTitreBloc: Number(e.target.value) })} />
              </label>
              <label>
                <span>Entre paragraphes <b>{layout.espaceParagraphes} px</b></span>
                <input type="range" min={2} max={20} step={1} value={layout.espaceParagraphes} onChange={(e) => updateLayout({ espaceParagraphes: Number(e.target.value) })} />
              </label>
              <label>
                <span>Taille des formules <b>{layout.tailleFormule} %</b></span>
                <input type="range" min={70} max={145} step={5} value={layout.tailleFormule} onChange={(e) => updateLayout({ tailleFormule: Number(e.target.value) })} />
              </label>
              <label>
                <span>Arrondi des blocs <b>{layout.rayonBloc} px</b></span>
                <input type="range" min={0} max={28} step={2} value={layout.rayonBloc} onChange={(e) => updateLayout({ rayonBloc: Number(e.target.value) })} />
              </label>
            </div>

            <h3 className="expert-subhead">4. Logo et pied de page</h3>
            <div className="grid3">
              <SelectField label="Logo d’en-tête" value={layout.logoMode} onChange={(e) => updateLayout({ logoMode: e.target.value as LogoMode })}>
                <option value="texte">Texte personnalisé</option>
                <option value="image">Image / SVG importé</option>
                <option value="aucun">Masquer le logo</option>
              </SelectField>
              {layout.logoMode === 'texte' && (
                <TextField label="Texte du logo" value={layout.logoTexte} onChange={(e) => updateLayout({ logoTexte: e.target.value })} />
              )}
              <TextField label="Pied de page (gauche)" value={layout.piedGauche} onChange={(e) => updateLayout({ piedGauche: e.target.value })} />
            </div>

            {layout.logoMode === 'image' && (
              <div className="toolbar" style={{ marginTop: 8, marginBottom: 8 }}>
                <label className="btn ghost expert-file-btn">
                  Importer un logo (PNG, SVG, JPG)
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg" onChange={(e) => { void onLogoFile(e.target.files); e.target.value = ''; }} />
                </label>
                {layout.logoImageDataUrl && (
                  <button type="button" className="btn ghost" onClick={() => updateLayout({ logoImageDataUrl: '', logoMode: 'texte' })}>Retirer l’image</button>
                )}
              </div>
            )}

            <div className="sliders" style={{ marginTop: 8 }}>
              <label>
                <span>Taille du logo <b>{layout.logoTaille} px</b></span>
                <input type="range" min={20} max={96} step={2} value={layout.logoTaille} onChange={(e) => updateLayout({ logoTaille: Number(e.target.value) })} />
              </label>
            </div>
            <div className="expert-inline-row" style={{ marginTop: 8 }}>
              <label className="check">
                <input type="checkbox" checked={layout.afficherPagination} onChange={(e) => updateLayout({ afficherPagination: e.target.checked })} />
                <span>Afficher la numérotation des pages (1/1)</span>
              </label>
            </div>

            <div className="toolbar" style={{ marginTop: 14, marginBottom: 0 }}>
              <button type="button" className="btn ghost" onClick={() => updateLayout(DEFAULT_LAYOUT)}>Réinitialiser la mise en page</button>
            </div>
          </div>

          <div className="expert-live-pane">
            <p className="muted" style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 600 }}>Aperçu A4 en direct (identique au PDF)</p>
            <FitPreview innerRef={previewRef} fitToViewportHeight />
          </div>
        </div>
        {msg && <Notice kind={msg.includes('invalide') || msg.includes('lourd') ? 'error' : 'ok'}>{msg}</Notice>}
      </Section>
    </div>
  );
}
