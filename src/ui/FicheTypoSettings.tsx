import { useEffect, useState, type CSSProperties } from 'react';
import { getMissingSignatureFonts, isFontFamilyLoaded } from '../lib/render/fontsReady';
import {
  DEFAULT_POLICES,
  DEFAULT_TAILLES,
  DEFAULT_TYPO_EXTRA,
  POLICES_INTEGREES,
  POLICES_SYSTEME,
  TAILLE_PRESETS,
  pct,
  resolveTypo,
  resolveTypoExtra,
  typoExtraVars,
  typoVars,
  type FichePolices,
  type FicheTailles,
  type FicheTypoExtra,
} from '../lib/render/typo';
import { listAndDownloadDriveFonts } from '../lib/drive/client';
import { importCustomFonts, listCustomFonts, listRemoteFonts, removeCustomFont, type CustomFontInfo } from '../lib/storage/fontsDb';
import { getSettings, saveSettings } from '../lib/storage/settings';
import { SelectField } from './Field';
import { useDb } from './hooks';
import { Notice, Section } from './kit';
import { useDriveAuth } from './useDriveAuth';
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
  const [extra, setExtra] = useState(() => resolveTypoExtra(getSettings().ficheTypoExtra));
  const [customFonts, setCustomFonts] = useState<CustomFontInfo[]>([]);
  const [remoteFonts, setRemoteFonts] = useState<CustomFontInfo[]>([]);
  const [fontMsg, setFontMsg] = useState('');
  const [syncingDrive, setSyncingDrive] = useState(false);
  const [, setFontTick] = useState(0);
  const chargees = useAvailableFonts();
  const db = useDb();
  const drive = useDriveAuth();

  useEffect(() => {
    if (!db) return;
    void listCustomFonts(db).then(setCustomFonts);
    void listRemoteFonts(db).then(setRemoteFonts);
  }, [db, chargees]);

  useEffect(() => {
    const bump = () => setFontTick((n) => n + 1);
    window.addEventListener('sequentia-fonts-changed', bump);
    const fontSet = typeof document !== 'undefined' ? document.fonts : undefined;
    fontSet?.addEventListener?.('loadingdone', bump);
    return () => {
      window.removeEventListener('sequentia-fonts-changed', bump);
      fontSet?.removeEventListener?.('loadingdone', bump);
    };
  }, []);

  const update = (n: { polices: FichePolices; tailles: FicheTailles }, nextExtra: FicheTypoExtra = extra) => {
    saveSettings({ fichePolices: n.polices, ficheTailles: n.tailles, ficheTypoExtra: nextExtra });
    setCur(n);
    setExtra(nextExtra);
    window.dispatchEvent(new Event('sequentia-settings-changed'));
  };

  const updateExtra = (patch: Partial<FicheTypoExtra>) => {
    update(cur, resolveTypoExtra({ ...extra, ...patch }));
  };

  const onImportFonts = async (files: FileList | null) => {
    if (!files?.length || !db) return;
    setFontMsg('');
    const res = await importCustomFonts(db, files);
    setCustomFonts(await listCustomFonts(db));
    if (res.errors.length) setFontMsg(res.errors.join(' '));
    else if (res.added.length) setFontMsg(`${res.added.length} police${res.added.length > 1 ? 's' : ''} ajoutée${res.added.length > 1 ? 's' : ''} : ${res.added.map((f) => f.family).join(', ')}`);
  };

  const onSyncFromDrive = async () => {
    if (!db) return;
    setSyncingDrive(true);
    setFontMsg('');
    try {
      const token = drive.token ?? (await drive.signIn());
      if (!token) {
        setFontMsg(drive.error || 'Connexion Google Drive annulée.');
        return;
      }
      const files = await listAndDownloadDriveFonts(token);
      if (!files.length) {
        setFontMsg('Aucune police (.ttf, .otf, .woff, .woff2) trouvée dans le dossier Séquentia/fonts sur ton Google Drive.');
        return;
      }
      const res = await importCustomFonts(db, files);
      setCustomFonts(await listCustomFonts(db));
      if (res.errors.length) setFontMsg(res.errors.join(' '));
      else if (res.added.length) {
        setFontMsg(`${res.added.length} police${res.added.length > 1 ? 's' : ''} chargée${res.added.length > 1 ? 's' : ''} depuis Google Drive et enregistrée${res.added.length > 1 ? 's' : ''} hors ligne : ${res.added.map((f) => f.family).join(', ')}.`);
      }
    } catch {
      setFontMsg('Impossible de lire le dossier Séquentia/fonts sur Google Drive.');
    } finally {
      setSyncingDrive(false);
    }
  };

  const onDeleteFont = async (id: string) => {
    if (!db) return;
    await removeCustomFont(db, id);
    setCustomFonts(await listCustomFonts(db));
  };

  const cachedFamilies = new Set([
    ...chargees.map((x) => x.toLowerCase()),
    ...customFonts.map((f) => f.family.toLowerCase()),
    ...remoteFonts.map((f) => f.family.toLowerCase()),
  ]);
  const missingSignature = getMissingSignatureFonts().filter((f) => !cachedFamilies.has(f.toLowerCase()));
  const selectedMissing = [...new Set(Object.values(cur.polices))].filter(
    (f) => !isFontFamilyLoaded(f) && !cachedFamilies.has(f.toLowerCase()),
  );
  const missingList = [...new Set([...missingSignature, ...selectedMissing])];

  const options = (courante: string) => [
    ...new Set([
      ...Object.values(DEFAULT_POLICES),
      ...POLICES_INTEGREES,
      ...chargees,
      ...remoteFonts.map((f) => f.family),
      ...customFonts.map((f) => f.family),
      ...POLICES_SYSTEME,
      courante,
    ]),
  ];

  return (
    <div className="card">
      <Section title="Polices et tailles des fiches" hint="Importe tes propres polices (.ttf, .otf, .woff, .woff2) et règle précisément graisses, tailles et interlignes.">
        <div className="grid3">
          {ROLES.map((r) => (
            <SelectField key={r.key} label={r.label} value={cur.polices[r.key]} onChange={(e) => update({ ...cur, polices: { ...cur.polices, [r.key]: e.target.value } })}>
              {options(cur.polices[r.key]).map((f) => <option key={f} value={f}>{f}</option>)}
            </SelectField>
          ))}
        </div>

        <div className="expert-font-import">
          {missingList.length > 0 ? (
            <Notice
              kind="info"
              action={
                <button type="button" className="btn ghost" disabled={syncingDrive} onClick={() => void onSyncFromDrive()}>
                  {syncingDrive ? 'Chargement…' : 'Charger depuis Drive'}
                </button>
              }
            >
              Polices non encore chargées sur cet appareil : <b>{missingList.join(', ')}</b>. Dépose les fichiers (<code>Andaluz-Regular.otf</code>, <code>melbourne.ttf</code>, <code>melbournebold.ttf</code>) dans <code>Séquentia/fonts</code> sur ton Drive ou importe-les ci-dessous : elles seront conservées hors ligne.
            </Notice>
          ) : (
            <div className="expert-chip-list" style={{ marginBottom: 8 }}>
              <span className="chip" data-k="ok">Andaluz &amp; Melbourne actives</span>
              <button type="button" className="btn ghost expert-mini-btn" disabled={syncingDrive} onClick={() => void onSyncFromDrive()}>
                {syncingDrive ? 'Chargement…' : 'Actualiser depuis Drive'}
              </button>
            </div>
          )}

          <label className="drop" style={{ marginBottom: 8 }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 7V4h16v3" /><path d="M9 20h6" /><path d="M12 4v16" />
            </svg>
            <div>
              <b>Ajouter tes propres polices (Andaluz, Melbourne…)</b>
              <span>Fichiers .ttf, .otf, .woff ou .woff2 stockés localement sur cet appareil</span>
            </div>
            <input type="file" multiple accept=".ttf,.otf,.woff,.woff2" onChange={(e) => { void onImportFonts(e.target.files); e.target.value = ''; }} />
          </label>
          {(customFonts.length > 0 || remoteFonts.length > 0) && (
            <div className="expert-chip-list">
              {remoteFonts.map((f) => (
                <span key={f.id} className="chip" data-k="accent">
                  {f.family} ({f.weight === '700' ? 'Gras' : f.weight}) · En cache
                </span>
              ))}
              {customFonts.map((f) => (
                <span key={f.id} className="chip">
                  {f.family} ({f.weight === '700' ? 'Gras' : f.weight})
                  <button type="button" className="chip-x" aria-label={`Supprimer ${f.fileName}`} onClick={() => void onDeleteFont(f.id)}>×</button>
                </span>
              ))}
            </div>
          )}
          {fontMsg && <Notice kind={fontMsg.includes('impossible') || fontMsg.includes('trop') || fontMsg.includes('non pris') || fontMsg.includes('Impossible') || fontMsg.includes('Aucune') ? 'error' : 'ok'}>{fontMsg}</Notice>}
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

        <details className="adv">
          <summary>Typographie avancée (graisses, interligne, interlettrage)</summary>
          <div className="sliders">
            <label>
              <span>Graisse titres <b>{extra.poidsTitre}</b></span>
              <input type="range" min={300} max={900} step={100} value={extra.poidsTitre} onChange={(e) => updateExtra({ poidsTitre: Number(e.target.value) })} />
            </label>
            <label>
              <span>Graisse sections <b>{extra.poidsSection}</b></span>
              <input type="range" min={300} max={900} step={100} value={extra.poidsSection} onChange={(e) => updateExtra({ poidsSection: Number(e.target.value) })} />
            </label>
            <label>
              <span>Graisse texte <b>{extra.poidsCorps}</b></span>
              <input type="range" min={300} max={800} step={100} value={extra.poidsCorps} onChange={(e) => updateExtra({ poidsCorps: Number(e.target.value) })} />
            </label>
            <label>
              <span>Interligne <b>{extra.interligne.toFixed(2)}</b></span>
              <input type="range" min={1.1} max={1.8} step={0.05} value={extra.interligne} onChange={(e) => updateExtra({ interligne: Number(e.target.value) })} />
            </label>
            <label>
              <span>Espacement titres <b>{extra.espacementTitre.toFixed(2)} em</b></span>
              <input type="range" min={-0.05} max={0.15} step={0.01} value={extra.espacementTitre} onChange={(e) => updateExtra({ espacementTitre: Number(e.target.value) })} />
            </label>
            <label>
              <span>Espacement sections <b>{extra.espacementSection.toFixed(2)} em</b></span>
              <input type="range" min={-0.04} max={0.15} step={0.01} value={extra.espacementSection} onChange={(e) => updateExtra({ espacementSection: Number(e.target.value) })} />
            </label>
          </div>
          <div className="expert-inline-row" style={{ marginTop: 12 }}>
            <label className="check">
              <input type="checkbox" checked={extra.titreItalique} onChange={(e) => updateExtra({ titreItalique: e.target.checked })} />
              <span>Titre principal en italique</span>
            </label>
            <label className="check">
              <input type="checkbox" checked={extra.sectionMajuscules} onChange={(e) => updateExtra({ sectionMajuscules: e.target.checked })} />
              <span>Titres de sections en majuscules</span>
            </label>
          </div>
        </details>

        <div className="typo-preview" aria-hidden="true" style={{ ...typoVars(cur.polices, cur.tailles), ...typoExtraVars(extra) } as CSSProperties}>
          <span className="tp-titre">Théorème de Rolle</span>
          <span className="tp-section">Énoncé</span>
          <span className="tp-corps">Soit f continue sur [a, b], dérivable sur ]a, b[, avec f(a) = f(b).</span>
        </div>
        <div className="toolbar" style={{ marginTop: 16, marginBottom: 0 }}>
          <button onClick={() => update({ polices: DEFAULT_POLICES, tailles: DEFAULT_TAILLES }, DEFAULT_TYPO_EXTRA)}>Revenir aux réglages d’origine</button>
        </div>
      </Section>
    </div>
  );
}
