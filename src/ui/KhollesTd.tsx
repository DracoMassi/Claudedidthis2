import { useEffect, useRef, useState } from 'react';
import { MATIERE_OPTIONS } from '../lib/classification';
import {
  buildKholleSheetWithGemini,
  buildTdSheetWithGemini,
  fusePolyAndNotesWithGemini,
  isValidRssUrl,
  parseRssXml,
  S2I_ACHARD_MPSI_BASE_URL,
  S2I_ACHARD_MPSI_RESOURCES,
  type InlineBinaryFile,
  type RssItem,
} from '../lib/cours/kholle';
import { extractCoursTitle, renderMarkdownPreview, setAllSpoilersOpen } from '../lib/cours/preview';
import { saveCours } from '../lib/cours/save';
import { exportCoursPdf, printCours } from '../lib/export/coursPdf';
import { RequestBudget } from '../lib/gemini/budget';
import { resolveModelsForTask, type GeminiTaskId } from '../lib/gemini/router';
import type { GithubRepo } from '../lib/github/repo';
import { slugify } from '../lib/slug';
import type { Db } from '../lib/storage/db';
import { getSettings, saveSettings } from '../lib/storage/settings';
import AnnotationPdfBar from './AnnotationPdfBar';
import { SelectField, TextArea, TextField } from './Field';
import { useCorpus } from './hooks';
import { Notice, Section } from './kit';
import { messageFor } from './messages';

type SubMode = 'kholle' | 'td' | 'fusion' | 'veille';

async function readFiles(list: FileList | null): Promise<InlineBinaryFile[]> {
  if (!list) return [];
  const out: InlineBinaryFile[] = [];
  for (const f of [...list]) {
    out.push({
      name: f.name,
      mime: f.type || 'application/pdf',
      data: new Uint8Array(await f.arrayBuffer()),
    });
  }
  return out;
}

export default function KhollesTd({
  repo,
  db,
  initialPath,
  initialSeed,
  onGoLibrary,
}: {
  repo: GithubRepo | null;
  db: Db | null;
  initialPath?: string | null;
  initialSeed?: { title: string; matiere: string; markdown: string } | null;
  onGoLibrary?: () => void;
}) {
  const corpus = useCorpus(db, repo);
  const [mode, setMode] = useState<SubMode>('kholle');
  const [matiere, setMatiere] = useState('maths');
  const [titre, setTitre] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  // Programme de khôlle
  const [kholleText, setKholleText] = useState('');
  const [kholleFiles, setKholleFiles] = useState<InlineBinaryFile[]>([]);

  // TD double import
  const [enonceText, setEnonceText] = useState('');
  const [corrigeText, setCorrigeText] = useState('');
  const [enonceFiles, setEnonceFiles] = useState<InlineBinaryFile[]>([]);
  const [corrigeFiles, setCorrigeFiles] = useState<InlineBinaryFile[]>([]);

  // Fusion poly + notes
  const [polyText, setPolyText] = useState('');
  const [notesText, setNotesText] = useState('');
  const [polyFiles, setPolyFiles] = useState<InlineBinaryFile[]>([]);
  const [notesFiles, setNotesFiles] = useState<InlineBinaryFile[]>([]);

  // Veille Cahier de Prépa (RSS) & S2I Achard
  const [rssUrl, setRssUrl] = useState(() => getSettings().cahierPrepaRssUrl ?? '');
  const [rssXml, setRssXml] = useState('');
  const [rssItems, setRssItems] = useState<RssItem[]>([]);
  const [rssFilter, setRssFilter] = useState<'all' | 'kholle' | 'td' | 'cours'>('all');

  // Document interactif résultant
  const [resultMd, setResultMd] = useState('');
  const [maskMode, setMaskMode] = useState(true);
  const [maskCount, setMaskCount] = useState(0);
  const previewRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!initialSeed) return;
    setMatiere(initialSeed.matiere || 'maths');
    setTitre(initialSeed.title || 'Khôlle & TD');
    setResultMd(initialSeed.markdown || '');
    setMaskMode(true);
  }, [initialSeed]);

  useEffect(() => {
    if (!initialPath || !corpus) return;
    let alive = true;
    void corpus
      .readFile(initialPath)
      .then((f) => {
        if (!alive) return;
        const content = f.content;
        setResultMd(content);
        setTitre(extractCoursTitle(content, initialPath.split('/').pop() ?? 'Document'));
        setMaskMode(true);
      })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [initialPath, corpus]);

  useEffect(() => {
    if (!resultMd || !previewRef.current) return;
    const r = renderMarkdownPreview(previewRef.current, resultMd, {
      matiere,
      maskMode,
    });
    setMaskCount(r.maskableCount);
  }, [resultMd, matiere, maskMode]);

  const makeCfg = (task: GeminiTaskId) => {
    const s = getSettings();
    if (!s.geminiKey.trim()) {
      setMsg('Ajoute d’abord ta clé Gemini dans Réglages.');
      return null;
    }
    const budget = new RequestBudget({ perMinute: s.maxPerMinute, perDay: s.maxPerDay }, undefined, 'sequentia.budget');
    const r = resolveModelsForTask(task, s);
    return {
      key: s.geminiKey,
      models: r.models,
      budget,
      task: r.task,
      taskLabel: r.taskLabel,
      reason: r.reason,
      onEvent: (e: { message: string }) => setMsg(`${r.taskLabel} · ${e.message}`),
    };
  };

  const runKholle = async () => {
    const cfg = makeCfg('td_kholle');
    if (!cfg) return;
    if (!kholleText.trim() && kholleFiles.length === 0) {
      setMsg('Colle un programme de khôlle ou ajoute un PDF/photo.');
      return;
    }
    setBusy(true);
    setMsg('Construction du programme de khôlle interactif…');
    try {
      const md = await buildKholleSheetWithGemini({
        cfg,
        matiere,
        titre: titre.trim() || 'Programme de khôlle',
        textInput: kholleText,
        files: kholleFiles,
      });
      setResultMd(md);
      setMaskMode(true);
      setMsg('Programme de khôlle prêt : touche les démonstrations pour les révéler.');
    } catch (e) {
      setMsg(messageFor(e));
    } finally {
      setBusy(false);
    }
  };

  const runTd = async () => {
    const cfg = makeCfg('td_kholle');
    if (!cfg) return;
    if (!enonceText.trim() && enonceFiles.length === 0) {
      setMsg('Ajoute au moins la feuille d’énoncés du TD.');
      return;
    }
    setBusy(true);
    setMsg('Appariement de la feuille de TD et du corrigé…');
    try {
      const md = await buildTdSheetWithGemini({
        cfg,
        matiere,
        titre: titre.trim() || 'Feuille de TD',
        enonceText,
        corrigeText,
        enonceFiles,
        corrigeFiles,
      });
      setResultMd(md);
      setMaskMode(true);
      setMsg('TD interactif prêt : chaque corrigé est masqué jusqu’au tapotement.');
    } catch (e) {
      setMsg(messageFor(e));
    } finally {
      setBusy(false);
    }
  };

  const runFusion = async () => {
    const cfg = makeCfg('fusion');
    if (!cfg) return;
    if ((!polyText.trim() && polyFiles.length === 0) || (!notesText.trim() && notesFiles.length === 0)) {
      setMsg('Fournis le polycopié officiel et tes notes manuscrites pour les fusionner.');
      return;
    }
    setBusy(true);
    setMsg('Fusion du polycopié officiel et des notes manuscrites…');
    try {
      const md = await fusePolyAndNotesWithGemini({
        cfg,
        matiere,
        titre: titre.trim() || 'Cours fusionné',
        polyText,
        notesText,
        polyFiles,
        notesFiles,
      });
      setResultMd(md);
      setMaskMode(true);
      setMsg('Fusion terminée avec le plan officiel conservé.');
    } catch (e) {
      setMsg(messageFor(e));
    } finally {
      setBusy(false);
    }
  };

  const saveResult = async () => {
    if (!corpus || !resultMd.trim()) return;
    setBusy(true);
    try {
      const chapter = titre.trim() || extractCoursTitle(resultMd, 'Khôlle & TD');
      await saveCours(
        corpus,
        { matiere, niveau: 'mpsi', chapitre: chapter, source: 'kholles-td', statut: 'verifie' },
        resultMd,
        { force: true },
      );
      setMsg('Document enregistré dans ta Bibliothèque.');
    } catch (e) {
      setMsg(messageFor(e));
    } finally {
      setBusy(false);
    }
  };

  const exportPdf = async () => {
    if (!resultMd.trim()) return;
    setBusy(true);
    try {
      const docTitle = titre.trim() || extractCoursTitle(resultMd, 'Khôlle & TD');
      const res = await exportCoursPdf({ title: docTitle, matiere, md: resultMd });
      if (!res.bytes) {
        setMsg(res.report.problems.join(' ; ') || 'Export PDF impossible.');
        return;
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([new Uint8Array(res.bytes)], { type: 'application/pdf' }));
      a.download = `${slugify(docTitle) || 'kholle-td'}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      setMsg(getSettings().coursPdfMaskMode ? 'PDF Entraînement vierge exporté.' : 'PDF Corrigé complet exporté.');
    } catch {
      setMsg('Export PDF échoué. Utilise Imprimer.');
    } finally {
      setBusy(false);
    }
  };

  const saveAndTryRss = async () => {
    const clean = rssUrl.trim();
    if (!clean) {
      setMsg('Colle d’abord l’URL de ton flux RSS Cahier de Prépa.');
      return;
    }
    if (!isValidRssUrl(clean)) {
      setMsg('URL invalide (doit commencer par https:// ou http://).');
      return;
    }
    saveSettings({ cahierPrepaRssUrl: clean });
    window.dispatchEvent(new Event('sequentia-settings-changed'));
    setMsg('Chargement du flux RSS…');
    try {
      const r = await fetch(clean);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const xml = await r.text();
      setRssXml(xml);
      const parsed = parseRssXml(xml);
      setRssItems(parsed);
      setMsg(`${parsed.length} élément${parsed.length > 1 ? 's' : ''} chargé${parsed.length > 1 ? 's' : ''} depuis le flux RSS.`);
    } catch {
      setMsg('Flux enregistré. Le navigateur bloque parfois la lecture directe (CORS) : ouvre le lien RSS, copie le XML et colle-le ci-dessous.');
    }
  };

  const parsePastedRss = () => {
    const parsed = parseRssXml(rssXml);
    setRssItems(parsed);
    setMsg(parsed.length ? `${parsed.length} élément${parsed.length > 1 ? 's' : ''} extrait${parsed.length > 1 ? 's' : ''}.` : 'Aucun élément RSS reconnu dans ce XML.');
  };

  const filteredRss = rssItems.filter((it) => rssFilter === 'all' || it.category === rssFilter);

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="card">
        <div className="segmented" role="tablist" aria-label="Outils Khôlles et TD">
          {([
            ['kholle', 'Programme de khôlle'],
            ['td', 'TD (Énoncé + Corrigé)'],
            ['fusion', 'Fusion Poly + Notes'],
            ['veille', 'Cahier de Prépa & S2I'],
          ] as [SubMode, string][]).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={mode === id}
              aria-pressed={mode === id}
              onClick={() => setMode(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {mode !== 'veille' && (
          <div className="grid2" style={{ marginTop: 14 }}>
            <SelectField label="Matière" value={matiere} onChange={(e) => setMatiere(e.target.value)}>
              {MATIERE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </SelectField>
            <TextField
              label="Titre du document"
              placeholder={mode === 'kholle' ? 'Ex. Semaine 12 — Intégration' : mode === 'td' ? 'Ex. TD 8 — Polynômes' : 'Ex. Chapitre 6 — Espaces euclidiens'}
              value={titre}
              onChange={(e) => setTitre(e.target.value)}
            />
          </div>
        )}

        {mode === 'kholle' && (
          <Section
            title="Programme de khôlle interactif"
            hint="Colle le programme ou importe son PDF : Gemini structure le plan exact avec chaque démonstration et piège masquables au tapotement."
          >
            <TextArea
              label="Texte du programme de khôlle (optionnel si PDF joint)"
              rows={5}
              value={kholleText}
              onChange={(e) => setKholleText(e.target.value)}
              placeholder="Ex. I. Espaces vectoriels — Question de cours : caractérisation des sous-espaces vectoriels..."
            />
            <div className="toolbar" style={{ marginTop: 10 }}>
              <label className="expert-file-btn">
                Joindre PDF / photo
                <input
                  type="file"
                  accept="application/pdf,image/*"
                  multiple
                  onChange={(e) => { void readFiles(e.target.files).then(setKholleFiles); }}
                />
              </label>
              {kholleFiles.length > 0 && <span className="muted">{kholleFiles.length} fichier(s)</span>}
              <span className="sp" />
              <button type="button" className="btn" disabled={busy} onClick={() => void runKholle()}>
                {busy ? 'Génération…' : 'Générer le programme interactif'}
              </button>
            </div>
          </Section>
        )}

        {mode === 'td' && (
          <Section
            title="TD double import : Énoncé + Corrigé"
            hint="Importe ta feuille d’exercices et son corrigé. Chaque solution reste cachée jusqu’au tapotement (ou remplacée par un espace vierge en PDF Wellnote)."
          >
            <div className="grid2">
              <div>
                <TextArea label="Énoncé (texte optionnel)" rows={4} value={enonceText} onChange={(e) => setEnonceText(e.target.value)} />
                <label className="expert-file-btn" style={{ marginTop: 8 }}>
                  PDF / photo de l’énoncé
                  <input type="file" accept="application/pdf,image/*" multiple onChange={(e) => { void readFiles(e.target.files).then(setEnonceFiles); }} />
                </label>
                {enonceFiles.length > 0 && <span className="muted" style={{ marginLeft: 8 }}>{enonceFiles.length} fichier(s)</span>}
              </div>
              <div>
                <TextArea label="Corrigé (texte optionnel)" rows={4} value={corrigeText} onChange={(e) => setCorrigeText(e.target.value)} />
                <label className="expert-file-btn" style={{ marginTop: 8 }}>
                  PDF / photo du corrigé
                  <input type="file" accept="application/pdf,image/*" multiple onChange={(e) => { void readFiles(e.target.files).then(setCorrigeFiles); }} />
                </label>
                {corrigeFiles.length > 0 && <span className="muted" style={{ marginLeft: 8 }}>{corrigeFiles.length} fichier(s)</span>}
              </div>
            </div>
            <div className="toolbar" style={{ marginTop: 12 }}>
              <span className="sp" />
              <button type="button" className="btn" disabled={busy} onClick={() => void runTd()}>
                {busy ? 'Appariement…' : 'Associer TD & corrigés'}
              </button>
            </div>
          </Section>
        )}

        {mode === 'fusion' && (
          <Section
            title="Fusion Poly officiel + Notes manuscrites"
            hint="Conserve strictement la structure du polycopié officiel et y intègre tes remarques, astuces et annotations Wellnote."
          >
            <div className="grid2">
              <div>
                <TextArea label="Polycopié officiel (texte optionnel)" rows={4} value={polyText} onChange={(e) => setPolyText(e.target.value)} />
                <label className="expert-file-btn" style={{ marginTop: 8 }}>
                  PDF du polycopié
                  <input type="file" accept="application/pdf,image/*" multiple onChange={(e) => { void readFiles(e.target.files).then(setPolyFiles); }} />
                </label>
                {polyFiles.length > 0 && <span className="muted" style={{ marginLeft: 8 }}>{polyFiles.length} fichier(s)</span>}
              </div>
              <div>
                <TextArea label="Notes manuscrites / annotations (texte optionnel)" rows={4} value={notesText} onChange={(e) => setNotesText(e.target.value)} />
                <label className="expert-file-btn" style={{ marginTop: 8 }}>
                  Scan / PDF annoté
                  <input type="file" accept="application/pdf,image/*" multiple onChange={(e) => { void readFiles(e.target.files).then(setNotesFiles); }} />
                </label>
                {notesFiles.length > 0 && <span className="muted" style={{ marginLeft: 8 }}>{notesFiles.length} fichier(s)</span>}
              </div>
            </div>
            <div className="toolbar" style={{ marginTop: 12 }}>
              <span className="sp" />
              <button type="button" className="btn" disabled={busy} onClick={() => void runFusion()}>
                {busy ? 'Fusion…' : 'Fusionner dans l’ordre officiel'}
              </button>
            </div>
          </Section>
        )}

        {mode === 'veille' && (
          <div style={{ display: 'grid', gap: 16, marginTop: 12 }}>
            <Section
              title="Flux RSS Cahier de Prépa (privé, stocké localement)"
              hint="Ton URL RSS personnelle reste uniquement dans ce navigateur (jamais envoyée ni incluse dans le code)."
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end' }}>
                <div style={{ flex: '1 1 280px' }}>
                  <TextField
                    label="URL du flux RSS Cahier de Prépa"
                    type="url"
                    placeholder="https://cahier-de-prepa.fr/.../rss.xml"
                    value={rssUrl}
                    onChange={(e) => setRssUrl(e.target.value)}
                  />
                </div>
                <button type="button" className="btn" onClick={() => void saveAndTryRss()}>
                  Enregistrer &amp; charger
                </button>
                {rssUrl.trim() && isValidRssUrl(rssUrl) && (
                  <a className="btn ghost" href={rssUrl.trim()} target="_blank" rel="noopener noreferrer">
                    Ouvrir le flux
                  </a>
                )}
              </div>
              <TextArea
                label="Ou colle le XML du flux RSS (utile si le navigateur bloque CORS)"
                rows={4}
                value={rssXml}
                onChange={(e) => setRssXml(e.target.value)}
                placeholder="<rss><channel><item><title>Programme de colle...</title>...</item></channel></rss>"
              />
              <div className="toolbar" style={{ marginTop: 8 }}>
                <button type="button" className="btn ghost" onClick={parsePastedRss}>
                  Analyser le XML
                </button>
                <div className="segmented" role="group" aria-label="Filtrer le flux RSS">
                  {([
                    ['all', 'Tout'],
                    ['kholle', 'Khôlles'],
                    ['td', 'TD'],
                    ['cours', 'Cours'],
                  ] as const).map(([id, label]) => (
                    <button key={id} type="button" aria-pressed={rssFilter === id} onClick={() => setRssFilter(id)}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              {filteredRss.length > 0 && (
                <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
                  {filteredRss.map((item, idx) => (
                    <div
                      key={`${item.title}-${idx}`}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 12,
                        background: 'rgba(128,128,128,0.07)',
                        display: 'grid',
                        gap: 4,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                        <b>{item.title}</b>
                        <span className="muted" style={{ fontSize: 12 }}>{item.category.toUpperCase()}{item.pubDate ? ` · ${item.pubDate}` : ''}</span>
                      </div>
                      {item.description && <p className="muted" style={{ margin: 0, fontSize: 13 }}>{item.description}</p>}
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                        {item.link && (
                          <a className="btn ghost" style={{ padding: '4px 10px', fontSize: 12 }} href={item.link} target="_blank" rel="noopener noreferrer">
                            Ouvrir sur Cahier de Prépa
                          </a>
                        )}
                        <button
                          type="button"
                          className="btn ghost"
                          style={{ padding: '4px 10px', fontSize: 12 }}
                          onClick={() => {
                            setTitre(item.title);
                            if (item.category === 'td') {
                              setEnonceText(item.description || item.title);
                              setMode('td');
                            } else {
                              setKholleText(item.description || item.title);
                              setMode('kholle');
                            }
                          }}
                        >
                          Préparer dans Séquentia
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Section>

            <Section
              title="S2I — Franck Achard (MPSI uniquement)"
              hint="Accès rapide au contenu pédagogique MPSI de sciences industrielles pour l’ingénieur."
            >
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 10 }}>
                {S2I_ACHARD_MPSI_RESOURCES.map((res) => (
                  <div
                    key={res.title}
                    style={{
                      padding: 12,
                      borderRadius: 12,
                      background: 'rgba(128,128,128,0.07)',
                      display: 'grid',
                      gap: 6,
                    }}
                  >
                    <span className="muted" style={{ fontSize: 11.5, fontWeight: 600 }}>{res.theme}</span>
                    <b>{res.title}</b>
                    <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>{res.description}</p>
                    <a className="btn ghost" style={{ justifySelf: 'start', padding: '4px 10px', fontSize: 12 }} href={res.url} target="_blank" rel="noopener noreferrer">
                      Ouvrir MPSI
                    </a>
                  </div>
                ))}
              </div>
              <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>
                Source : <a href={S2I_ACHARD_MPSI_BASE_URL} target="_blank" rel="noopener noreferrer">{S2I_ACHARD_MPSI_BASE_URL}</a>
              </div>
            </Section>
          </div>
        )}

        {msg && <Notice kind="info">{msg}</Notice>}
      </div>

      {resultMd && (
        <div className="card">
          <div className="toolbar" style={{ flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn ghost"
              aria-pressed={maskMode}
              onClick={() => setMaskMode((v) => !v)}
            >
              {maskMode ? `Tapotement actif (${maskCount})` : 'Tout afficher'}
            </button>
            {maskMode && maskCount > 0 && (
              <>
                <button type="button" className="btn ghost" onClick={() => setAllSpoilersOpen(previewRef.current, false)}>
                  Tout masquer
                </button>
                <button type="button" className="btn ghost" onClick={() => setAllSpoilersOpen(previewRef.current, true)}>
                  Tout révéler
                </button>
              </>
            )}
            <span className="sp" />
            <button type="button" className="btn ghost" onClick={() => void exportPdf()}>
              Exporter PDF
            </button>
            <button type="button" className="btn ghost" onClick={() => printCours({ title: titre || 'Khôlle & TD', matiere, md: resultMd })}>
              Imprimer
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => void saveResult()}>
              Enregistrer en Bibliothèque
            </button>
            {onGoLibrary && (
              <button type="button" className="btn ghost" onClick={onGoLibrary}>
                Bibliothèque
              </button>
            )}
          </div>
          <AnnotationPdfBar />
          <div ref={previewRef} className="md-preview cours-reader-surface" />
        </div>
      )}
    </div>
  );
}
