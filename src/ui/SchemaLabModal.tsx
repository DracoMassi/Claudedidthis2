import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  cleanScanCanvas,
  encodeCanvasRaster,
  runUniversalFigurePipeline,
  type FigureQaMode,
  type PipelineDiscipline,
  type RasterBytes,
  type ScanCleanupMode,
  type UniversalFigurePipelineResult,
} from '../lib/cours/figureQuality';
import { RequestBudget } from '../lib/gemini/budget';
import type { RobustCfg } from '../lib/gemini/robust';
import { AVAILABLE_GEMINI_MODELS } from '../lib/gemini/router';
import { sanitizeSvg } from '../lib/render/sanitizeSvg';
import { getSettings } from '../lib/storage/settings';
import { messageFor } from './messages';

type LoadedSource = {
  name: string;
  canvas: HTMLCanvasElement;
  rawDataUrl: string;
};

const CLEANUP_OPTIONS: { value: ScanCleanupMode; label: string }[] = [
  { value: 'color', label: 'Fond blanc' },
  { value: 'mono', label: 'N&B net' },
  { value: 'raw', label: 'Brut' },
];

const QA_OPTIONS: { value: FigureQaMode; label: string }[] = [
  { value: 'auto', label: 'Auto si défaut' },
  { value: 'always', label: 'Toujours vérifier' },
  { value: 'off', label: '1 passe seule' },
];

const DISCIPLINE_OPTIONS: { value: PipelineDiscipline; label: string }[] = [
  { value: 'auto', label: 'Libre' },
  { value: 'si', label: 'SI / Méca' },
  { value: 'physique', label: 'Physique' },
  { value: 'chimie', label: 'Chimie' },
  { value: 'maths', label: 'Maths' },
];

function canvasFromImageUrl(url: string): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1400;
      const scale = Math.max(img.naturalWidth, img.naturalHeight) > maxDim
        ? maxDim / Math.max(img.naturalWidth, img.naturalHeight)
        : 1;
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * scale));
      c.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = c.getContext('2d');
      if (!ctx) return reject(new Error('Canvas indisponible'));
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      resolve(c);
    };
    img.onerror = () => reject(new Error('Image illisible'));
    img.src = url;
  });
}

function verdictLabel(r: UniversalFigurePipelineResult): string {
  if (r.visualQaVerdict === 'corrected') return 'Corrigé après contrôle visuel';
  if (r.visualQaVerdict === 'ok') return 'Validé tel quel par contrôle visuel';
  if (r.visualQaVerdict === 'kept_v1') return 'Version 1 conservée (contrôle sans gain)';
  if (r.autoExpanded) return 'Marges ajustées localement';
  return r.qaV1.ok ? 'Contrôle local réussi' : 'Contrôle visuel désactivé';
}

export function SchemaLabModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [source, setSource] = useState<LoadedSource | null>(null);
  const [cleanupMode, setCleanupMode] = useState<ScanCleanupMode>('color');
  const [cleanedRaster, setCleanedRaster] = useState<(RasterBytes & { dataUrl: string }) | null>(null);
  const [description, setDescription] = useState('');
  const [discipline, setDiscipline] = useState<PipelineDiscipline>('auto');
  const [qaMode, setQaMode] = useState<FigureQaMode>('auto');
  const [selectedModel, setSelectedModel] = useState<string>(() => {
    const s = getSettings();
    return s.model || 'gemini-3.5-flash-lite';
  });
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<UniversalFigurePipelineResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadImageFile = useCallback(async (file: File | undefined | null) => {
    if (!file || !file.type.startsWith('image/')) {
      setError('Dépose ou colle une image (PNG, JPEG, WebP).');
      return;
    }
    setError('');
    setResult(null);
    const url = URL.createObjectURL(file);
    try {
      const canvas = await canvasFromImageUrl(url);
      const raw = encodeCanvasRaster(canvas, 1100);
      setSource({ name: file.name || 'Capture collée', canvas, rawDataUrl: raw.dataUrl });
    } catch {
      setError('Impossible de charger cette image.');
    } finally {
      URL.revokeObjectURL(url);
    }
  }, []);

  // Recompute local cleaned preview immediately (0 API call)
  useEffect(() => {
    if (!source) {
      setCleanedRaster(null);
      return;
    }
    const cleaned = cleanScanCanvas(source.canvas, cleanupMode);
    setCleanedRaster(encodeCanvasRaster(cleaned, 1000));
  }, [source, cleanupMode]);

  // Escape & Ctrl+V paste listener while modal is open
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) {
            e.preventDefault();
            void loadImageFile(f);
            break;
          }
        }
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('paste', onPaste);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('paste', onPaste);
    };
  }, [open, onClose, loadImageFile]);

  if (!open) return null;

  const runTest = async () => {
    if (!cleanedRaster && !description.trim()) {
      setError('Colle ou importe une image, ou décris brièvement un schéma à tester.');
      return;
    }
    const s = getSettings();
    if (!s.geminiKey) {
      setError('Ajoute d’abord ta clé Gemini dans Réglages.');
      return;
    }
    setBusy(true);
    setError('');
    setStatus('Préparation…');
    setResult(null);
    setCopied(false);

    try {
      const budget = new RequestBudget({ perMinute: s.maxPerMinute, perDay: s.maxPerDay }, undefined, 'sequentia.budget');
      const fallbackList = [...new Set([selectedModel, s.modelSecours, 'gemini-3.5-flash-lite', 'gemini-helium'].filter(Boolean) as string[])];
      const cfg: RobustCfg = {
        key: s.geminiKey,
        models: fallbackList,
        budget,
        task: 'layout',
        taskLabel: 'Labo schéma',
        onEvent: (ev) => setStatus(ev.message),
      };
      const res = await runUniversalFigurePipeline({
        cfg,
        description: description.trim() || undefined,
        discipline,
        sourceImage: cleanedRaster ?? undefined,
        isCropped: Boolean(cleanedRaster),
        qaMode,
        onStatus: (m) => setStatus(m),
      });
      setResult(res);
      setStatus('');
    } catch (e) {
      setError(messageFor(e));
      setStatus('');
    } finally {
      setBusy(false);
    }
  };

  const copySvg = async () => {
    if (!result?.svg) return;
    try {
      await navigator.clipboard.writeText(result.svg);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Copie automatique refusée par le navigateur.');
    }
  };

  const downloadSvg = () => {
    if (!result?.svg) return;
    const blob = new Blob([result.svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'schema-sequentia.svg';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const modelOptions = (() => {
    const known: { id: string; label: string }[] = AVAILABLE_GEMINI_MODELS.map((m) => ({ id: m.id, label: m.label }));
    if (selectedModel && !known.some((k) => k.id === selectedModel)) {
      known.unshift({ id: selectedModel, label: selectedModel });
    }
    return known;
  })();

  const activeQa = result?.qaV2 && result.visualQaVerdict === 'corrected' ? result.qaV2 : result?.qaV1;

  const modal = (
    <div
      className="reader-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Labo schéma"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="reader-modal schema-lab-modal">
        <div className="reader-modal-head">
          <div className="reader-modal-title">
            <b>Labo schéma</b>
            <span className="reader-meta-text">Tester une figure seule sans importer un cours entier</span>
          </div>
          <button type="button" className="btn ghost" onClick={onClose}>
            Fermer
          </button>
        </div>

        <div className="schema-lab-body">
          {/* Zone d'entrée */}
          <div className="schema-lab-input-row">
            <div
              className={`schema-lab-drop ${dragOver ? 'is-over' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                void loadImageFile(e.dataTransfer.files?.[0]);
              }}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={(e) => {
                  void loadImageFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              {source ? (
                <div className="schema-lab-drop-filled">
                  <span className="schema-lab-drop-name">{source.name}</span>
                  <span className="muted" style={{ fontSize: 12.5 }}>Cliquer, déposer ou Ctrl+V pour remplacer</span>
                </div>
              ) : (
                <div className="schema-lab-drop-empty">
                  <b>Dépose une image ou appuie sur Ctrl+V</b>
                  <span className="muted" style={{ fontSize: 13 }}>
                    Liaison SI, maille cristalline, diffraction, optique, photo de cahier…
                  </span>
                </div>
              )}
            </div>

            <div className="schema-lab-controls">
              <label className="schema-lab-field">
                <span>Indication (facultatif)</span>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Ex. liaison pivot glissant d’axe x, maille CFC…"
                />
              </label>

              <div className="schema-lab-control-line">
                <div className="schema-lab-seg-group" role="group" aria-label="Nettoyage image">
                  {CLEANUP_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`schema-lab-seg ${cleanupMode === opt.value ? 'is-active' : ''}`}
                      onClick={() => setCleanupMode(opt.value)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="schema-lab-seg-group" role="group" aria-label="Discipline">
                  {DISCIPLINE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`schema-lab-seg ${discipline === opt.value ? 'is-active' : ''}`}
                      onClick={() => setDiscipline(opt.value)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="schema-lab-control-line">
                <div className="schema-lab-seg-group" role="group" aria-label="Contrôle qualité">
                  {QA_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`schema-lab-seg ${qaMode === opt.value ? 'is-active' : ''}`}
                      onClick={() => setQaMode(opt.value)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <select
                  className="settings-router-select"
                  aria-label="Modèle Gemini pour le test"
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                >
                  {modelOptions.map((m) => (
                    <option key={m.id} value={m.id}>{m.label}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {error && <p className="schema-lab-error">{error}</p>}

          {/* Résultats côte à côte */}
          {(source || result) && (
            <div className="schema-lab-grid">
              {source && (
                <figure className="schema-lab-panel">
                  <figcaption>Original</figcaption>
                  <div className="schema-lab-frame">
                    <img src={source.rawDataUrl} alt="Original" />
                  </div>
                </figure>
              )}

              {cleanedRaster && cleanupMode !== 'raw' && (
                <figure className="schema-lab-panel">
                  <figcaption>Nettoyé · {cleanupMode === 'mono' ? 'N&B' : 'Fond blanc'}</figcaption>
                  <div className="schema-lab-frame">
                    <img src={cleanedRaster.dataUrl} alt="Image nettoyée" />
                  </div>
                </figure>
              )}

              {result && (
                <figure className="schema-lab-panel">
                  <figcaption>
                    SVG v1
                    {result.autoExpanded && !result.v2Svg ? ' · marges ajustées' : ''}
                  </figcaption>
                  <div
                    className="schema-lab-frame schema-lab-svg"
                    dangerouslySetInnerHTML={{ __html: sanitizeSvg(result.v1Svg) }}
                  />
                </figure>
              )}

              {result?.v2Svg && (
                <figure className="schema-lab-panel">
                  <figcaption>
                    SVG v2{result.visualQaVerdict === 'corrected' ? ' · retenu' : ' · écarté'}
                  </figcaption>
                  <div
                    className="schema-lab-frame schema-lab-svg"
                    dangerouslySetInnerHTML={{ __html: sanitizeSvg(result.v2Svg) }}
                  />
                </figure>
              )}
            </div>
          )}

          {/* Diagnostic sobre (sans badges) */}
          {result && activeQa && (
            <div className="schema-lab-report">
              <div className="schema-lab-meta">
                <span>{verdictLabel(result)}</span>
                <span aria-hidden="true">·</span>
                <span>{result.callsUsed} appel{result.callsUsed > 1 ? 's' : ''}</span>
                <span aria-hidden="true">·</span>
                <span>{(result.elapsedMs / 1000).toFixed(1)} s</span>
                {result.modelUsed && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{result.modelUsed}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>{activeQa.primitiveCount} formes, {activeQa.textCount} textes</span>
                <span aria-hidden="true">·</span>
                <span>{activeQa.overlaps.length} chevauchement{activeQa.overlaps.length > 1 ? 's' : ''}</span>
                <span aria-hidden="true">·</span>
                <span>{activeQa.overflows.length} débordement{activeQa.overflows.length > 1 ? 's' : ''}</span>
              </div>
              {activeQa.issues.length > 0 && (
                <ul className="schema-lab-issues">
                  {activeQa.issues.map((issue, idx) => (
                    <li key={idx}>{issue}</li>
                  ))}
                </ul>
              )}
              {result.boardDataUrl && (
                <details className="schema-lab-board-details">
                  <summary>Voir la planche envoyée au contrôle visuel</summary>
                  <img src={result.boardDataUrl} alt="Planche côte à côte envoyée à Gemini" className="schema-lab-board-img" />
                </details>
              )}
            </div>
          )}
        </div>

        <div className="figure-crop-foot">
          {result?.svg && (
            <>
              <button type="button" className="btn ghost" onClick={() => void copySvg()}>
                {copied ? 'SVG copié' : 'Copier SVG'}
              </button>
              <button type="button" className="btn ghost" onClick={downloadSvg}>
                Télécharger SVG
              </button>
            </>
          )}
          {source && (
            <button
              type="button"
              className="btn ghost"
              disabled={busy}
              onClick={() => {
                setSource(null);
                setResult(null);
                setError('');
              }}
            >
              Effacer
            </button>
          )}
          <span className="sp" />
          {status && <span className="muted" style={{ fontSize: 13 }}>{status}</span>}
          <button type="button" className="btn" disabled={busy || (!cleanedRaster && !description.trim())} onClick={() => void runTest()}>
            {busy ? 'Génération…' : result ? 'Relancer le test' : 'Générer et vérifier'}
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
