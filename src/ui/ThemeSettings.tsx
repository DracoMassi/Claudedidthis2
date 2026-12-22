import { useState } from 'react';
import { sanitizeSvg } from '../lib/render/sanitizeSvg';
import { DEFAULT_APP_LOGO, getSettings, saveSettings, type AppLogoConfig, type UiDensity, type UiMeasure, type UiStyle } from '../lib/storage/settings';
import { THEMES, contrastWarnings, effectiveTokens, resolveMode, type Mode, type ThemeId, type TokenName } from '../theme/themes';
import { TextField } from './Field';
import { Notice, Section } from './kit';
import SlidingGroup from './SlidingGroup';

const COULEURS: { label: string; tokens: TokenName[] }[] = [
  { label: 'Fond', tokens: ['--page-bg'] },
  { label: 'Cartes', tokens: ['--card'] },
  { label: 'Accent', tokens: ['--accent', '--accent-text'] },
  { label: 'Texte', tokens: ['--text'] },
  { label: 'Logo', tokens: ['--logo'] },
];
const NOMS_FR: Record<string, string> = {
  '--text': 'texte', '--accent-text': 'titres rouges', '--accent': 'bouton', '--accent-dark': 'texte des pastilles', '--ok-text': 'pastille validée',
};
const LOGO_MONOGRAMS = [
  { value: 'sigma', label: 'Sigma Σ' },
  { value: 'etoile', label: 'Étoile' },
  { value: 'cahier', label: 'Cahier' },
  { value: 'infini', label: 'Infini ∞' },
] as const;
const LOGO_SIZES = [
  { value: '20', label: 'Discret' },
  { value: '24', label: 'Standard' },
  { value: '30', label: 'Présent' },
  { value: '36', label: 'Grand' },
] as const;
const UI_STYLE_OPTIONS = [
  { value: 'studio', label: 'Studio éditorial' },
  { value: 'classique', label: 'Classique' },
] as const;
const UI_DENSITY_OPTIONS = [
  { value: 'compact', label: 'Compacte' },
  { value: 'confort', label: 'Aérée' },
] as const;
const UI_MEASURE_OPTIONS = [
  { value: 'full', label: 'Pleine largeur' },
  { value: 'prose', label: 'Centrée (68 ch)' },
] as const;
const MODE_OPTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'clair', label: 'Clair' },
  { value: 'sombre', label: 'Sombre' },
] as const;
const LOGO_MODE_OPTIONS = [
  { value: 'texte', label: 'Texte' },
  { value: 'monogramme', label: 'Emblème + texte' },
  { value: 'image', label: 'Image / SVG' },
] as const;
const LOGO_STYLE_OPTIONS = [
  { value: 'italique', label: 'Italique' },
  { value: 'editorial', label: 'Éditorial' },
  { value: 'majuscule', label: 'Majuscule' },
] as const;
const notify = () => window.dispatchEvent(new Event('sequentia-settings-changed'));

async function fileToLogoDataUrl(file: File): Promise<string> {
  if (file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')) {
    const clean = sanitizeSvg(await file.text());
    if (!clean) throw new Error('Ce fichier SVG n’est pas valide.');
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(clean)}`;
  }
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Impossible de lire ce fichier image.'));
    reader.readAsDataURL(file);
  });
  // Réduit les images bitmap lourdes à 160 px max de hauteur pour garder localStorage léger.
  if (typeof Image === 'undefined') return rawUrl;
  return await new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxH = 160;
      if (!img.height || img.height <= maxH) { resolve(rawUrl); return; }
      const scale = maxH / img.height;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = maxH;
      const ctx = canvas.getContext('2d');
      if (!ctx) { resolve(rawUrl); return; }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => resolve(rawUrl);
    img.src = rawUrl;
  });
}

export default function ThemeSettings() {
  const [s, setS] = useState(getSettings());
  const [logoErr, setLogoErr] = useState('');
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  const resolved = resolveMode(s.mode, prefersDark);
  const sel = { theme: s.theme as ThemeId, mode: s.mode as Mode, overrides: s.themeOverrides };
  const tokens = effectiveTokens(sel, resolved);
  const warnings = contrastWarnings(tokens);

  const update = (patch: Parameters<typeof saveSettings>[0]) => {
    saveSettings(patch);
    setS(getSettings());
    notify();
  };
  const updateLogo = (patch: Partial<AppLogoConfig>) => {
    update({ appLogo: { ...s.appLogo, ...patch } });
  };
  const setColor = (names: TokenName[], value: string) => {
    const key = resolved === 'light' ? 'light' : 'dark';
    const cur = { ...(s.themeOverrides[key] ?? {}) };
    for (const n of names) cur[n] = value;
    update({ themeOverrides: { ...s.themeOverrides, [key]: cur } });
  };
  const onUploadLogo = async (file: File | undefined) => {
    if (!file) return;
    setLogoErr('');
    try {
      const imageDataUrl = await fileToLogoDataUrl(file);
      updateLogo({ mode: 'image', imageDataUrl });
    } catch (e) {
      setLogoErr((e as Error).message || 'Image refusée.');
    }
  };

  return (
    <div className="card">
      <Section title="Apparence & ambiance" hint="Passe du style Studio (surfaces nettes et relief discret) au style Classique d’origine.">
        <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>Style visuel (réversible en un clic)</h3>
        <SlidingGroup
          ariaLabel="Style visuel de l’interface"
          value={s.uiStyle}
          options={UI_STYLE_OPTIONS}
          onChange={(v) => update({ uiStyle: v as UiStyle })}
        />

        <h3 style={{ margin: '20px 0 8px', fontSize: 14 }}>Densité</h3>
        <SlidingGroup
          ariaLabel="Densité de l’interface"
          value={s.uiDensity}
          options={UI_DENSITY_OPTIONS}
          onChange={(v) => update({ uiDensity: v as UiDensity })}
        />

        <h3 style={{ margin: '20px 0 8px', fontSize: 14 }}>Largeur de lecture</h3>
        <SlidingGroup
          ariaLabel="Largeur de lecture des textes"
          value={s.uiMeasure}
          options={UI_MEASURE_OPTIONS}
          onChange={(v) => update({ uiMeasure: v as UiMeasure })}
        />

        <h3 style={{ margin: '24px 0 8px', fontSize: 15 }}>Palette de l’application</h3>
        <div className="swatches" role="group" aria-label="Thème">
          {(Object.keys(THEMES) as ThemeId[]).map((id) => (
            <button key={id} type="button" className="swatch" aria-pressed={s.theme === id} onClick={() => update({ theme: id })}>
              <i style={{ backgroundColor: THEMES[id].light['--page-bg'], ...(THEMES[id].light['--grid-line'] !== 'transparent' ? { backgroundImage: `linear-gradient(to right, ${THEMES[id].light['--grid-line']} 1px, transparent 1px), linear-gradient(to bottom, ${THEMES[id].light['--grid-line']} 1px, transparent 1px)`, backgroundSize: '9px 9px' } : {}), ['--sw-accent' as string]: THEMES[id].light['--accent'] }} />
              {THEMES[id].label}
            </button>
          ))}
        </div>

        <h3 style={{ margin: '24px 0 8px', fontSize: 15 }}>Mode</h3>
        <SlidingGroup
          ariaLabel="Mode"
          value={s.mode}
          options={MODE_OPTIONS}
          onChange={(v) => update({ mode: v as Mode })}
        />

        <h3 style={{ margin: '24px 0 8px', fontSize: 15 }}>Couleurs <span className="muted" style={{ fontWeight: 400 }}>({resolved === 'light' ? 'mode clair' : 'mode sombre'})</span></h3>
        <div className="colors">
          {COULEURS.map((c) => (
            <label key={c.label}>
              {c.label}
              <input type="color" value={tokens[c.tokens[0]].startsWith('#') ? tokens[c.tokens[0]] : '#ffffff'}
                onChange={(e) => setColor(c.tokens, e.target.value.toUpperCase())} />
            </label>
          ))}
        </div>
        {warnings.length > 0 && <Notice kind="error">Contraste faible sur : {warnings.map((w) => NOMS_FR[w] ?? w).join(', ')}. Le texte pourrait être difficile à lire.</Notice>}

        <h3 style={{ margin: '28px 0 8px', fontSize: 15 }}>Logo à l’écran</h3>
        <div className="expert-subcard">
          <SlidingGroup
            ariaLabel="Format du logo"
            value={s.appLogo.mode}
            options={LOGO_MODE_OPTIONS}
            onChange={(v) => updateLogo({ mode: v as AppLogoConfig['mode'] })}
          />

          <div className="grid2" style={{ marginTop: 12 }}>
            <TextField
              label="Nom affiché en haut de l’écran"
              value={s.appLogo.texte}
              onChange={(e) => updateLogo({ texte: e.target.value })}
            />
            <div>
              <span className="muted" style={{ display: 'block', fontSize: 13, marginBottom: 6 }}>Style typographique</span>
              <SlidingGroup
                ariaLabel="Style typographique du logo"
                value={s.appLogo.style}
                options={LOGO_STYLE_OPTIONS}
                onChange={(v) => updateLogo({ style: v as AppLogoConfig['style'] })}
              />
            </div>
          </div>

          {s.appLogo.mode === 'monogramme' && (
            <div style={{ marginTop: 12 }}>
              <span className="muted" style={{ display: 'block', fontSize: 13, marginBottom: 6 }}>Emblème</span>
              <SlidingGroup
                ariaLabel="Emblème du logo"
                value={s.appLogo.monogramme}
                options={LOGO_MONOGRAMS}
                onChange={(v) => updateLogo({ monogramme: v as AppLogoConfig['monogramme'] })}
              />
            </div>
          )}

          {s.appLogo.mode === 'image' && (
            <div className="toolbar" style={{ marginTop: 12, marginBottom: 0 }}>
              <label className="expert-file-btn">
                Importer une image ou un SVG
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  onChange={(e) => { void onUploadLogo(e.target.files?.[0]); e.target.value = ''; }}
                />
              </label>
              {s.appLogo.imageDataUrl && (
                <button type="button" className="btn ghost" onClick={() => updateLogo({ imageDataUrl: undefined, mode: 'texte' })}>
                  Retirer l’image
                </button>
              )}
            </div>
          )}
          {logoErr && <Notice kind="error">{logoErr}</Notice>}

          <div className="toolbar" style={{ marginTop: 14, marginBottom: 0 }}>
            <span className="muted" style={{ fontSize: 13 }}>Taille :</span>
            <SlidingGroup
              ariaLabel="Taille du logo"
              value={String(s.appLogo.taille)}
              options={LOGO_SIZES}
              onChange={(v) => updateLogo({ taille: Number(v) })}
            />
            <span className="sp" />
            <button type="button" className="btn ghost" onClick={() => update({ appLogo: DEFAULT_APP_LOGO })}>
              Réinitialiser le logo
            </button>
          </div>
        </div>

        <div className="toolbar" style={{ marginTop: 20, marginBottom: 0 }}>
          <button type="button" onClick={() => update({ themeOverrides: {}, uiStyle: 'studio', uiBg: 'aurore' })}>Réinitialiser le thème</button>
        </div>
      </Section>
    </div>
  );
}
