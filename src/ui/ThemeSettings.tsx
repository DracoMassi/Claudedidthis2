import { useState } from 'react';
import { sanitizeSvg } from '../lib/render/sanitizeSvg';
import { DEFAULT_APP_LOGO, getSettings, saveSettings, type AppLogoConfig, type UiBg, type UiStyle } from '../lib/storage/settings';
import { THEMES, contrastWarnings, effectiveTokens, resolveMode, type Mode, type ThemeId, type TokenName } from '../theme/themes';
import { TextField } from './Field';
import { Notice, Section } from './kit';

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
const UI_BG_LABELS: { id: UiBg; label: string }[] = [
  { id: 'aurore', label: 'Aurore vivante' },
  { id: 'quadrille', label: 'Quadrillé fin' },
  { id: 'points', label: 'Papier pointillé' },
  { id: 'papier', label: 'Papier lisse' },
];
const LOGO_MONOGRAMS: { id: AppLogoConfig['monogramme']; label: string }[] = [
  { id: 'sigma', label: 'Sigma Σ' },
  { id: 'etoile', label: 'Étoile' },
  { id: 'cahier', label: 'Cahier' },
  { id: 'infini', label: 'Infini ∞' },
];
const LOGO_SIZES = [
  { px: 20, label: 'Discret' },
  { px: 24, label: 'Standard' },
  { px: 30, label: 'Présent' },
  { px: 36, label: 'Grand' },
];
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
      <Section title="Apparence & ambiance" hint="Passe instantanément du Studio vivant (relief et halo animé) au style Classique statique d’origine.">
        <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>Style visuel (réversible en un clic)</h3>
        <div className="segmented" role="group" aria-label="Style visuel de l’interface">
          {([
            ['studio', 'Studio vivant'],
            ['classique', 'Classique (statique)'],
          ] as [UiStyle, string][]).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={s.uiStyle === id} onClick={() => update({ uiStyle: id })}>
              {label}
            </button>
          ))}
        </div>

        <h3 style={{ margin: '20px 0 8px', fontSize: 15 }}>Fond de l’application</h3>
        <div className="segmented" role="group" aria-label="Fond de l’application" style={{ flexWrap: 'wrap' }}>
          {UI_BG_LABELS.map((bg) => (
            <button key={bg.id} type="button" aria-pressed={s.uiBg === bg.id} onClick={() => update({ uiBg: bg.id })}>
              {bg.label}
            </button>
          ))}
        </div>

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
        <div className="segmented" role="group" aria-label="Mode">
          {(['auto', 'clair', 'sombre'] as Mode[]).map((m) => (
            <button key={m} type="button" aria-pressed={s.mode === m} onClick={() => update({ mode: m })}>{m === 'auto' ? 'Auto' : m === 'clair' ? 'Clair' : 'Sombre'}</button>
          ))}
        </div>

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
          <div className="segmented" role="group" aria-label="Format du logo">
            {([
              ['texte', 'Texte'],
              ['monogramme', 'Emblème + texte'],
              ['image', 'Image / SVG'],
            ] as [AppLogoConfig['mode'], string][]).map(([m, label]) => (
              <button key={m} type="button" aria-pressed={s.appLogo.mode === m} onClick={() => updateLogo({ mode: m })}>
                {label}
              </button>
            ))}
          </div>

          <div className="grid2" style={{ marginTop: 12 }}>
            <TextField
              label="Nom affiché en haut de l’écran"
              value={s.appLogo.texte}
              onChange={(e) => updateLogo({ texte: e.target.value })}
            />
            <div>
              <span className="muted" style={{ display: 'block', fontSize: 13, marginBottom: 6 }}>Style typographique</span>
              <div className="segmented" role="group" aria-label="Style typographique du logo">
                {([
                  ['italique', 'Italique'],
                  ['editorial', 'Éditorial'],
                  ['majuscule', 'Majuscule'],
                ] as [AppLogoConfig['style'], string][]).map(([st, label]) => (
                  <button key={st} type="button" aria-pressed={s.appLogo.style === st} onClick={() => updateLogo({ style: st })}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {s.appLogo.mode === 'monogramme' && (
            <div style={{ marginTop: 12 }}>
              <span className="muted" style={{ display: 'block', fontSize: 13, marginBottom: 6 }}>Emblème</span>
              <div className="segmented" role="group" aria-label="Emblème du logo">
                {LOGO_MONOGRAMS.map((m) => (
                  <button key={m.id} type="button" aria-pressed={s.appLogo.monogramme === m.id} onClick={() => updateLogo({ monogramme: m.id })}>
                    {m.label}
                  </button>
                ))}
              </div>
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
            <div className="segmented" role="group" aria-label="Taille du logo">
              {LOGO_SIZES.map((sz) => (
                <button key={sz.px} type="button" aria-pressed={s.appLogo.taille === sz.px} onClick={() => updateLogo({ taille: sz.px })}>
                  {sz.label}
                </button>
              ))}
            </div>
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
