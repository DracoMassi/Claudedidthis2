import { useEffect, useMemo, useRef, useState } from 'react';
import { loadLastClassification, MATIERE_OPTIONS, NIVEAU_OPTIONS, saveLastClassification } from '../lib/classification';
import {
  buildKholleSheetWithGemini,
  buildTdSheetWithGemini,
  fetchRssPdfAsFile,
  findPairedRssItem,
  fusePolyAndNotesWithGemini,
  isCorrectionTitle,
  isValidRssUrl,
  loadCachedRssXml,
  matchRssItems,
  parseRssXml,
  saveCachedRssXml,
  type InlineBinaryFile,
  type RssItem,
} from '../lib/cours/kholle';
import { extractCoursTitle, renderMarkdownPreview, setAllSpoilersOpen } from '../lib/cours/preview';
import { saveCours } from '../lib/cours/save';
import { exportCoursPdf, printCours } from '../lib/export/coursPdf';
import { RequestBudget } from '../lib/gemini/budget';
import { formatProgramContext, getProgrammeLabel, isProgramNiveau, matchProgramEntries } from '../lib/generate/programmes';
import { resolveModelsForTask, type GeminiTaskId } from '../lib/gemini/router';
import { slugify } from '../lib/slug';
import type { Db } from '../lib/storage/db';
import { getSettings, saveSettings } from '../lib/storage/settings';
import AnnotationPdfBar from './AnnotationPdfBar';
import CdpRssInlinePicker from './CdpRssInlinePicker';
import { SelectField, TextArea, TextField } from './Field';
import RadialMatiereSelector from './RadialMatiereSelector';
import { useCorpus } from './hooks';
import { FileText, UploadSimple } from './icons';
import { Notice, Section, capitalizeFirst } from './kit';
import { messageFor } from './messages';
import SlidingGroup from './SlidingGroup';

type SubMode = 'kholle' | 'td' | 'fusion' | 'veille';

const MODE_OPTIONS = [
  { value: 'kholle', label: 'Khôlle' },
  { value: 'td', label: 'TD' },
  { value: 'fusion', label: 'Fusion Poly' },
  { value: 'veille', label: 'Veille & S2I' },
] as const;

const RSS_FILTER_OPTIONS = [
  { value: 'all', label: 'Tout' },
  { value: 'kholle', label: 'Khôlles' },
  { value: 'td', label: 'TD' },
  { value: 'cours', label: 'Cours' },
] as const;

function FileAttachZone({
  label,
  files,
  onFiles,
}: {
  label: string;
  files: InlineBinaryFile[];
  onFiles: (next: InlineBinaryFile[]) => void;
}) {
  const [dragging, setDragging] = useState(false);

  const append = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    void readFiles(list).then((added) => onFiles([...files, ...added]));
  };

  return (
    <div className="kholle-attach">
      <label
        className={`kholle-dropzone${dragging ? ' is-drag-over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!dragging) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          append(e.dataTransfer.files);
        }}
      >
        <UploadSimple size={15} weight="bold" aria-hidden="true" />
        <span>{label}</span>
        <input
          type="file"
          accept="application/pdf,image/*"
          multiple
          onChange={(e) => {
            append(e.target.files);
            e.target.value = '';
          }}
        />
      </label>
      {files.length > 0 && (
        <ul className="kholle-file-list" aria-label="Fichiers joints">
          {files.map((f, idx) => (
            <li key={`${f.name}-${idx}`} className="kholle-file-item">
              <FileText size={13} aria-hidden="true" />
              <span className="kholle-file-name" title={f.name}>{f.name}</span>
              <button
                type="button"
                className="kholle-file-remove"
                aria-label={`Retirer ${f.name}`}
                onClick={() => onFiles(files.filter((_, i) => i !== idx))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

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
  db,
  initialPath,
  initialSeed,
  onGoLibrary,
}: {
  db: Db | null;
  initialPath?: string | null;
  initialSeed?: { title: string; matiere: string; markdown: string } | null;
  onGoLibrary?: () => void;
}) {
  const corpus = useCorpus(db);
  const [mode, setMode] = useState<SubMode>('kholle');
  const [matiere, setMatiere] = useState(() => loadLastClassification().matiere || 'maths');
  const [niveau, setNiveau] = useState(() => loadLastClassification().niveau || 'mpsi');
  const [includeBo, setIncludeBo] = useState(true);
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

  // Veille Cahier de Prépa (RSS)
  const [rssUrl, setRssUrl] = useState(() => getSettings().cahierPrepaRssUrl ?? '');
  const [rssXml, setRssXml] = useState(() => loadCachedRssXml());
  const [rssItems, setRssItems] = useState<RssItem[]>(() => {
    const cached = loadCachedRssXml();
    return cached ? parseRssXml(cached) : [];
  });
  const [rssQuery, setRssQuery] = useState('');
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

  const activeQuery = `${titre} ${mode === 'kholle' ? kholleText : mode === 'td' ? enonceText : polyText}`.slice(0, 600);
  const matchedBoEntries = useMemo(
    () => (includeBo && isProgramNiveau(niveau) ? matchProgramEntries(matiere, niveau, activeQuery, 3) : []),
    [includeBo, niveau, matiere, activeQuery],
  );
  const boContext = useMemo(() => formatProgramContext(matchedBoEntries), [matchedBoEntries]);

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
        niveau,
        programme: boContext || undefined,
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
        niveau,
        programme: boContext || undefined,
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
        niveau,
        programme: boContext || undefined,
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
        { matiere, niveau, chapitre: chapter, source: 'kholles-td', statut: 'verifie' },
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
      saveCachedRssXml(xml);
      const parsed = parseRssXml(xml);
      setRssItems(parsed);
      setMsg(`${parsed.length} élément${parsed.length > 1 ? 's' : ''} chargé${parsed.length > 1 ? 's' : ''} depuis le flux RSS.`);
    } catch {
      setMsg('Flux enregistré. Le navigateur bloque parfois la lecture directe (CORS) : ouvre le lien RSS, copie le XML et colle-le ci-dessous.');
    }
  };

  const parsePastedRss = () => {
    saveCachedRssXml(rssXml);
    const parsed = parseRssXml(rssXml);
    setRssItems(parsed);
    setMsg(parsed.length ? `${parsed.length} élément${parsed.length > 1 ? 's' : ''} extrait${parsed.length > 1 ? 's' : ''} et mémorisé${parsed.length > 1 ? 's' : ''}.` : 'Aucun élément RSS reconnu dans ce XML.');
  };

  const pasteAndSearchRss = async () => {
    try {
      const clip = await navigator.clipboard?.readText?.();
      if (clip && clip.trim()) {
        setRssQuery(clip.trim());
        return;
      }
      setMsg('Presse-papiers vide : colle le nom du document dans la barre.');
    } catch {
      setMsg('Colle le nom avec Ctrl+V / Cmd+V dans la barre de recherche.');
    }
  };

  const useRssItem = async (item: RssItem, paired?: RssItem | null) => {
    setBusy(true);
    try {
      if (paired) {
        const enonceItem = isCorrectionTitle(item.title) ? paired : item;
        const corrigeItem = isCorrectionTitle(item.title) ? item : paired;
        setTitre(enonceItem.title);
        setMode('td');
        const [fEnonce, fCorrige] = await Promise.all([
          fetchRssPdfAsFile(enonceItem.link, enonceItem.title),
          fetchRssPdfAsFile(corrigeItem.link, corrigeItem.title),
        ]);
        if (fEnonce) setEnonceFiles([fEnonce]);
        else setEnonceText(enonceItem.description || enonceItem.title);
        if (fCorrige) setCorrigeFiles([fCorrige]);
        else setCorrigeText(corrigeItem.description || corrigeItem.title);
        setMsg(
          fEnonce && fCorrige
            ? 'Énoncé et corrigé importés directement depuis le flux RSS.'
            : 'Paire retrouvée. Si le navigateur bloque le PDF direct (CORS), ouvre les liens depuis l’onglet Veille.',
        );
        return;
      }

      setTitre(item.title);
      const pdf = await fetchRssPdfAsFile(item.link, item.title);
      if (mode === 'td' || item.category === 'td') {
        setMode('td');
        if (isCorrectionTitle(item.title)) {
          if (pdf) setCorrigeFiles([pdf]);
          else setCorrigeText(item.description || item.title);
        } else {
          if (pdf) setEnonceFiles([pdf]);
          else setEnonceText(item.description || item.title);
        }
      } else if (mode === 'fusion') {
        if (pdf) setPolyFiles([pdf]);
        else setPolyText(item.description || item.title);
      } else {
        setMode('kholle');
        if (pdf) setKholleFiles([pdf]);
        else setKholleText(item.description || item.title);
      }
      setMsg(
        pdf
          ? `PDF « ${pdf.name} » importé directement sans téléchargement.`
          : 'Document retrouvé dans le flux RSS (PDF bloqué par CORS : texte pré-rempli et lien conservé).',
      );
    } finally {
      setBusy(false);
    }
  };

  const useManyRssItems = async (items: RssItem[], cleanPrefix?: string) => {
    if (!items.length) return;
    setBusy(true);
    try {
      setTitre(cleanPrefix || items[0].title);
      const fetched = await Promise.all(
        items.map(async (it) => ({
          item: it,
          pdf: it.link ? await fetchRssPdfAsFile(it.link, it.title) : null,
        })),
      );
      const hasTd = mode === 'td' || items.some((it) => it.category === 'td' || isCorrectionTitle(it.title));
      let pdfCount = 0;
      let fallbackCount = 0;
      if (hasTd) {
        setMode('td');
        const addEnonce: InlineBinaryFile[] = [];
        const addCorrige: InlineBinaryFile[] = [];
        const txtEnonce: string[] = [];
        const txtCorrige: string[] = [];
        for (const { item, pdf } of fetched) {
          if (isCorrectionTitle(item.title)) {
            if (pdf) { addCorrige.push(pdf); pdfCount += 1; }
            else { txtCorrige.push(item.description || item.title); fallbackCount += 1; }
          } else {
            if (pdf) { addEnonce.push(pdf); pdfCount += 1; }
            else { txtEnonce.push(item.description || item.title); fallbackCount += 1; }
          }
        }
        if (addEnonce.length) setEnonceFiles((prev) => [...prev, ...addEnonce]);
        if (addCorrige.length) setCorrigeFiles((prev) => [...prev, ...addCorrige]);
        if (txtEnonce.length) setEnonceText((prev) => [prev, ...txtEnonce].filter(Boolean).join('\n\n'));
        if (txtCorrige.length) setCorrigeText((prev) => [prev, ...txtCorrige].filter(Boolean).join('\n\n'));
      } else if (mode === 'fusion') {
        const add: InlineBinaryFile[] = [];
        const txt: string[] = [];
        for (const { item, pdf } of fetched) {
          if (pdf) { add.push(pdf); pdfCount += 1; }
          else { txt.push(item.description || item.title); fallbackCount += 1; }
        }
        if (add.length) setPolyFiles((prev) => [...prev, ...add]);
        if (txt.length) setPolyText((prev) => [prev, ...txt].filter(Boolean).join('\n\n'));
      } else {
        setMode('kholle');
        const add: InlineBinaryFile[] = [];
        const txt: string[] = [];
        for (const { item, pdf } of fetched) {
          if (pdf) { add.push(pdf); pdfCount += 1; }
          else { txt.push(item.description || item.title); fallbackCount += 1; }
        }
        if (add.length) setKholleFiles((prev) => [...prev, ...add]);
        if (txt.length) setKholleText((prev) => [prev, ...txt].filter(Boolean).join('\n\n'));
      }
      setMsg(
        fallbackCount === 0
          ? `${pdfCount} PDF importé${pdfCount > 1 ? 's' : ''} directement depuis #cdp.`
          : `${pdfCount} PDF importé${pdfCount > 1 ? 's' : ''} (${fallbackCount} bloqué${fallbackCount > 1 ? 's' : ''} par CORS : descriptions ajoutées).`,
      );
    } finally {
      setBusy(false);
    }
  };

  const rssMatches = rssQuery.trim() ? matchRssItems(rssQuery, rssItems, 5) : [];
  const filteredRss = rssItems.filter((it) => rssFilter === 'all' || it.category === rssFilter);

  return (
    <div className="kholle-shell">
      <div className="card kholle-main-card">
        <div className="kholle-tabs-row">
          <SlidingGroup
            ariaLabel="Outils Khôlles et TD"
            value={mode}
            options={MODE_OPTIONS}
            onChange={(v) => setMode(v as SubMode)}
            className="kholle-mode-tabs"
          />
        </div>

        {mode !== 'veille' && (
          <div className="kholle-meta-block">
            <RadialMatiereSelector
              compact
              value={matiere}
              options={MATIERE_OPTIONS}
              onChange={(v) => {
                setMatiere(v);
                saveLastClassification({ matiere: v });
              }}
            />
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 8 }}>
              <SelectField
                label="Filière"
                value={niveau}
                onChange={(e) => {
                  const next = e.target.value;
                  setNiveau(next);
                  saveLastClassification({ niveau: next });
                }}
                fieldStyle={{ margin: 0, minWidth: 130, flex: '0 0 auto' }}
              >
                {NIVEAU_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </SelectField>
              {isProgramNiveau(niveau) && (
                <label className="check-row" style={{ flex: '1 1 220px' }}>
                  <input
                    type="checkbox"
                    checked={includeBo}
                    onChange={(e) => setIncludeBo(e.target.checked)}
                  />
                  <span>
                    <b>BO {getProgrammeLabel(niveau)}</b>
                    <small className="muted" style={{ display: 'block' }}>
                      {includeBo && matchedBoEntries.length > 0
                        ? `${matchedBoEntries.length} module${matchedBoEntries.length > 1 ? 's' : ''} : ${matchedBoEntries.map((e) => e.titre).join(' · ')}`
                        : 'Injecte automatiquement les exigibles et le hors-programme.'}
                    </small>
                  </span>
                </label>
              )}
            </div>
            <div className="kholle-title-field">
              <TextField
                label="Titre du document"
                placeholder={mode === 'kholle' ? 'Ex. Semaine 12 — Intégration ou #cdp' : mode === 'td' ? 'Ex. TD 8 — Polynômes ou #cdp' : 'Ex. Chapitre 6 — Espaces euclidiens ou #cdp'}
                hint="Astuce : tape #cdp suivi d’un mot-clé pour chercher un énoncé/corrigé dans ton flux RSS."
                value={titre}
                onChange={(e) => setTitre(e.target.value)}
                onBlur={() => {
                  if (/#cdp/i.test(titre)) return;
                  const next = capitalizeFirst(titre);
                  if (next !== titre) setTitre(next);
                }}
              />
              <CdpRssInlinePicker
                value={titre}
                busy={busy}
                onSelect={(item) => { void useRssItem(item); }}
                onSelectMany={(items, clean) => { void useManyRssItems(items, clean); }}
                onSelectPair={(item, pair) => { void useRssItem(item, pair); }}
                onDismiss={(clean) => setTitre(clean)}
              />
            </div>
            {rssItems.length > 0 && (
              <div className="rss-finder" data-ui="rss-finder">
                <div className="rss-finder-bar">
                  <input
                    type="search"
                    className="rss-finder-input"
                    placeholder="Colle un nom Cahier de Prépa (ex. T06 primitives…)"
                    aria-label="Retrouver un document dans le flux RSS"
                    value={rssQuery}
                    onChange={(e) => setRssQuery(e.target.value)}
                  />
                  <button type="button" className="btn ghost" onClick={() => void pasteAndSearchRss()}>
                    Coller
                  </button>
                </div>
                {rssQuery.trim() && rssMatches.length === 0 && (
                  <span className="muted" style={{ fontSize: 12.5 }}>Aucun document correspondant dans le flux RSS mémorisé.</span>
                )}
                {rssMatches.length > 0 && (
                  <div className="rss-match-list">
                    {rssMatches.map((m, idx) => {
                      const pair = findPairedRssItem(m.item, rssItems);
                      return (
                        <div key={`${m.item.title}-${idx}`} className="rss-match-row">
                          <div className="rss-match-info">
                            {m.code && <span className="rss-badge">{m.code}</span>}
                            <span className="rss-badge" data-corr={m.isCorrection ? '1' : '0'}>
                              {m.isCorrection ? 'Corrigé' : 'Énoncé'}
                            </span>
                            <span className="rss-match-title" title={m.item.title}>{m.item.title}</span>
                          </div>
                          <div className="rss-match-acts">
                            {pair && (
                              <button type="button" className="btn" disabled={busy} onClick={() => void useRssItem(m.item, pair)}>
                                Énoncé + Corrigé
                              </button>
                            )}
                            <button type="button" className="btn ghost" disabled={busy} onClick={() => void useRssItem(m.item)}>
                              Importer
                            </button>
                            {m.item.link && (
                              <a className="btn ghost" href={m.item.link} target="_blank" rel="noopener noreferrer">
                                Ouvrir
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div key={mode} className="kholle-mode-pane">
          {mode === 'kholle' && (
            <Section
              title="Programme de khôlle interactif"
              hint="Colle le programme ou importe son PDF : chaque démonstration et piège devient masquable au tapotement."
            >
              <div className="kholle-io-card">
                <TextArea
                  label="Texte du programme de khôlle (optionnel si PDF joint)"
                  rows={3}
                  value={kholleText}
                  onChange={(e) => setKholleText(e.target.value)}
                  placeholder="Ex. I. Espaces vectoriels — Question de cours : caractérisation des sous-espaces vectoriels..."
                />
                <FileAttachZone
                  label="Joindre ou déposer un PDF / photo"
                  files={kholleFiles}
                  onFiles={setKholleFiles}
                />
              </div>
              <div className="kholle-action-row">
                <button type="button" className="btn btn-lg" disabled={busy} onClick={() => void runKholle()}>
                  {busy ? 'Génération…' : 'Générer le programme interactif'}
                </button>
              </div>
            </Section>
          )}

          {mode === 'td' && (
            <Section
              title="TD double import : Énoncé + Corrigé"
              hint="Importe la feuille d’exercices et son corrigé. Chaque solution reste cachée jusqu’au tapotement (ou vierge en PDF Wellnote)."
            >
              <div className="kholle-dual-grid">
                <div className="kholle-io-card">
                  <div className="kholle-io-head">
                    <b>Énoncé</b>
                    <span className="muted">Requis</span>
                  </div>
                  <TextArea
                    label="Texte de l’énoncé (optionnel si PDF joint)"
                    rows={3}
                    value={enonceText}
                    onChange={(e) => setEnonceText(e.target.value)}
                  />
                  <FileAttachZone
                    label="PDF ou photo de l’énoncé"
                    files={enonceFiles}
                    onFiles={setEnonceFiles}
                  />
                </div>
                <div className="kholle-io-card">
                  <div className="kholle-io-head">
                    <b>Corrigé</b>
                    <span className="muted">Optionnel</span>
                  </div>
                  <TextArea
                    label="Texte du corrigé (optionnel si PDF joint)"
                    rows={3}
                    value={corrigeText}
                    onChange={(e) => setCorrigeText(e.target.value)}
                  />
                  <FileAttachZone
                    label="PDF ou photo du corrigé"
                    files={corrigeFiles}
                    onFiles={setCorrigeFiles}
                  />
                </div>
              </div>
              <div className="kholle-action-row">
                <button type="button" className="btn btn-lg" disabled={busy} onClick={() => void runTd()}>
                  {busy ? 'Appariement…' : 'Associer TD & corrigés'}
                </button>
              </div>
            </Section>
          )}

          {mode === 'fusion' && (
            <Section
              title="Fusion Poly officiel + Notes manuscrites"
              hint="Conserve la structure du polycopié officiel et y intègre tes remarques, astuces et annotations Wellnote."
            >
              <div className="kholle-dual-grid">
                <div className="kholle-io-card">
                  <div className="kholle-io-head">
                    <b>Polycopié officiel</b>
                    <span className="muted">Requis</span>
                  </div>
                  <TextArea
                    label="Texte du polycopié (optionnel si PDF joint)"
                    rows={3}
                    value={polyText}
                    onChange={(e) => setPolyText(e.target.value)}
                  />
                  <FileAttachZone
                    label="PDF ou photo du polycopié"
                    files={polyFiles}
                    onFiles={setPolyFiles}
                  />
                </div>
                <div className="kholle-io-card">
                  <div className="kholle-io-head">
                    <b>Notes manuscrites</b>
                    <span className="muted">Requis</span>
                  </div>
                  <TextArea
                    label="Notes ou annotations (optionnel si scan joint)"
                    rows={3}
                    value={notesText}
                    onChange={(e) => setNotesText(e.target.value)}
                  />
                  <FileAttachZone
                    label="Scan ou PDF annoté"
                    files={notesFiles}
                    onFiles={setNotesFiles}
                  />
                </div>
              </div>
              <div className="kholle-action-row">
                <button type="button" className="btn btn-lg" disabled={busy} onClick={() => void runFusion()}>
                  {busy ? 'Fusion…' : 'Fusionner dans l’ordre officiel'}
                </button>
              </div>
            </Section>
          )}

          {mode === 'veille' && (
            <div className="kholle-veille-stack">
              <Section
                title="Flux RSS Cahier de Prépa"
                hint="Ton URL RSS personnelle reste uniquement dans ce navigateur."
              >
                <div className="kholle-rss-form">
                  <div className="kholle-rss-url-wrap">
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
                  label="Ou colle le XML du flux RSS (utile si CORS bloque la lecture directe)"
                  rows={4}
                  value={rssXml}
                  onChange={(e) => setRssXml(e.target.value)}
                  placeholder="<rss><channel><item><title>Programme de colle...</title>...</item></channel></rss>"
                />
                <div className="toolbar kholle-rss-toolbar">
                  <button type="button" className="btn ghost" onClick={parsePastedRss}>
                    Analyser le XML
                  </button>
                  <SlidingGroup
                    ariaLabel="Filtrer le flux RSS"
                    value={rssFilter}
                    options={RSS_FILTER_OPTIONS}
                    onChange={(v) => setRssFilter(v as 'all' | 'kholle' | 'td' | 'cours')}
                  />
                </div>
                {rssItems.length > 0 && (
                  <div className="rss-finder-bar" style={{ marginTop: 10 }}>
                    <input
                      type="search"
                      className="rss-finder-input"
                      placeholder="Colle un nom Cahier de Prépa (ex. T06 primitives…)"
                      aria-label="Rechercher un document dans le flux RSS"
                      value={rssQuery}
                      onChange={(e) => setRssQuery(e.target.value)}
                    />
                    <button type="button" className="btn ghost" onClick={() => void pasteAndSearchRss()}>
                      Coller
                    </button>
                  </div>
                )}
                {(rssQuery.trim() ? rssMatches.map((m) => m.item) : filteredRss).length > 0 && (
                  <div className="kholle-rss-list">
                    {(rssQuery.trim() ? rssMatches.map((m) => m.item) : filteredRss).map((item, idx) => (
                      <article key={`${item.title}-${idx}`} className="kholle-rss-card">
                        <div className="kholle-rss-card-head">
                          <b>{item.title}</b>
                          <span className="kholle-rss-meta">
                            {item.category}
                            {item.pubDate ? ` · ${item.pubDate}` : ''}
                          </span>
                        </div>
                        {item.description && <p className="kholle-rss-desc">{item.description}</p>}
                        <div className="kholle-rss-acts">
                          {item.link && (
                            <a className="btn ghost expert-mini-btn" href={item.link} target="_blank" rel="noopener noreferrer">
                              Ouvrir sur Cahier de Prépa
                            </a>
                          )}
                          <button
                            type="button"
                            className="btn ghost expert-mini-btn"
                            onClick={() => {
                              setTitre(capitalizeFirst(item.title));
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
                      </article>
                    ))}
                  </div>
                )}
              </Section>
            </div>
          )}
        </div>

        {msg && <Notice kind="info">{msg}</Notice>}
      </div>

      {resultMd && (
        <div className="card kholle-result-card">
          <div className="toolbar kholle-result-bar">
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
