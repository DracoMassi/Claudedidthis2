import { useMemo, useRef, useState } from 'react';
import {
  COMPRESSION_PRESETS,
  DEFAULT_SCAN_QUAD,
  buildScanPdf,
  enhanceScanImage,
  estimateScanPdfBytes,
  formatScanSize,
  isFullQuad,
  prepareCropPreview,
  type ScanCompressionPreset,
  type ScanFilter,
  type ScanQuad,
} from '../lib/scan/enhance';
import AsyncButton from './AsyncButton';
import { Notice } from './kit';

type ScanPage = {
  id: string;
  raw: Blob;
  previewUrl: string;
  enhancedBlob: Blob;
  rotation: number;
  filter: ScanFilter;
  quad: ScanQuad;
};

type CropSession = {
  pageId: string;
  previewUrl: string;
  quad: ScanQuad;
  detectedQuad: ScanQuad;
  rotation: number;
};

type Props = {
  title?: string;
  onCompleteFiles: (files: File[]) => void | Promise<void>;
  onCompleteText?: (text: string) => void;
  onClose: () => void;
};

const FILTERS: { id: ScanFilter; label: string }[] = [
  { id: 'net', label: 'Texte net N&B' },
  { id: 'tableau', label: 'Tableau blanc' },
  { id: 'couleur', label: 'Couleur claire' },
  { id: 'original', label: 'Original' },
];

const COMPRESSION_KEYS: ScanCompressionPreset[] = ['hq', 'balanced', 'compact'];
const CORNER_LABELS = ['Haut gauche', 'Haut droit', 'Bas droit', 'Bas gauche'];

function rotateQuad90(quad: ScanQuad): ScanQuad {
  const rotPt = (p: { x: number; y: number }) => ({ x: 1 - p.y, y: p.x });
  return [rotPt(quad[3]), rotPt(quad[0]), rotPt(quad[1]), rotPt(quad[2])];
}

export default function DocumentScanner({
  title = 'Scanner un document (iPhone / iPad)',
  onCompleteFiles,
  onCompleteText,
  onClose,
}: Props) {
  const [pages, setPages] = useState<ScanPage[]>([]);
  const [globalFilter, setGlobalFilter] = useState<ScanFilter>('net');
  const [compression, setCompression] = useState<ScanCompressionPreset>('balanced');
  const [cropSession, setCropSession] = useState<CropSession | null>(null);
  const [dragHandle, setDragHandle] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [liveText, setLiveText] = useState('');
  const [showLiveText, setShowLiveText] = useState(false);
  const liveTextRef = useRef<HTMLTextAreaElement>(null);
  const cropStageRef = useRef<HTMLDivElement>(null);

  const estimatedBytes = useMemo(
    () => estimateScanPdfBytes(pages.map((p) => ({ blob: p.enhancedBlob }))),
    [pages],
  );
  const needsCompact = estimatedBytes > 12 * 1024 * 1024 && compression !== 'compact';

  const addRawImages = async (fileList: FileList | null) => {
    if (!fileList?.length) return;
    setErr('');
    const arr = [...fileList];
    const directPdfs = arr.filter((f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'));
    const images = arr.filter(
      (f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name),
    );

    if (directPdfs.length === 0 && images.length === 0) {
      setErr('Format non pris en charge pour le scanner : utilise une photo, une image ou un scan PDF.');
      return;
    }

    if (directPdfs.length > 0 && images.length === 0) {
      await onCompleteFiles(directPdfs);
      onClose();
      return;
    }

    setBusy(true);
    try {
      const added: ScanPage[] = [];
      for (const img of images) {
        const res = await enhanceScanImage(img, {
          filter: globalFilter,
          rotation: 0,
          quad: DEFAULT_SCAN_QUAD,
          compression,
        });
        added.push({
          id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
          raw: img,
          previewUrl: res.dataUrl,
          enhancedBlob: res.blob,
          rotation: 0,
          filter: globalFilter,
          quad: DEFAULT_SCAN_QUAD,
        });
      }
      if (added.length) setPages((prev) => [...prev, ...added]);
      if (directPdfs.length > 0) await onCompleteFiles(directPdfs);
    } catch (e) {
      setErr((e as Error).message || 'Impossible de traiter la page scannée.');
    } finally {
      setBusy(false);
    }
  };

  const reprocessPage = async (
    id: string,
    nextRotation: number,
    nextFilter: ScanFilter,
    nextQuad: ScanQuad,
  ) => {
    const target = pages.find((p) => p.id === id);
    if (!target) return;
    setBusy(true);
    try {
      const res = await enhanceScanImage(target.raw, {
        filter: nextFilter,
        rotation: nextRotation,
        quad: nextQuad,
        compression,
      });
      setPages((prev) =>
        prev.map((p) =>
          p.id === id
            ? {
                ...p,
                rotation: nextRotation,
                filter: nextFilter,
                quad: nextQuad,
                previewUrl: res.dataUrl,
                enhancedBlob: res.blob,
              }
            : p,
        ),
      );
    } catch {
      setErr('Impossible de retravailler cette page.');
    } finally {
      setBusy(false);
    }
  };

  const applyAllSettings = async (nextFilter: ScanFilter, nextCompression: ScanCompressionPreset) => {
    setGlobalFilter(nextFilter);
    setCompression(nextCompression);
    if (!pages.length) return;
    setBusy(true);
    try {
      const next: ScanPage[] = [];
      for (const p of pages) {
        const res = await enhanceScanImage(p.raw, {
          filter: nextFilter,
          rotation: p.rotation,
          quad: p.quad,
          compression: nextCompression,
        });
        next.push({
          ...p,
          filter: nextFilter,
          previewUrl: res.dataUrl,
          enhancedBlob: res.blob,
        });
      }
      setPages(next);
    } catch {
      setErr('Impossible de réencoder les pages scannées.');
    } finally {
      setBusy(false);
    }
  };

  const openCropper = async (page: ScanPage) => {
    setBusy(true);
    setErr('');
    try {
      const prep = await prepareCropPreview(page.raw, page.rotation);
      setCropSession({
        pageId: page.id,
        previewUrl: prep.dataUrl,
        quad: isFullQuad(page.quad) ? prep.detectedQuad : page.quad,
        detectedQuad: prep.detectedQuad,
        rotation: page.rotation,
      });
    } catch {
      setErr('Impossible d’ouvrir le recadrage sur cette page.');
    } finally {
      setBusy(false);
    }
  };

  const updateHandleFromPointer = (clientX: number, clientY: number, handleIdx: number) => {
    if (!cropStageRef.current || !cropSession) return;
    const rect = cropStageRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    setCropSession((prev) => {
      if (!prev) return prev;
      const nextQuad = prev.quad.map((pt, i) => (i === handleIdx ? { x, y } : pt)) as ScanQuad;
      return { ...prev, quad: nextQuad };
    });
  };

  const applyCrop = async () => {
    if (!cropSession) return;
    const target = pages.find((p) => p.id === cropSession.pageId);
    if (!target) {
      setCropSession(null);
      return;
    }
    await reprocessPage(target.id, cropSession.rotation, target.filter, cropSession.quad);
    setCropSession(null);
  };

  const movePage = (idx: number, delta: number) => {
    const target = idx + delta;
    if (target < 0 || target >= pages.length) return;
    setPages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const finishAsPdf = async (): Promise<boolean> => {
    if (!pages.length) return false;
    setErr('');
    try {
      const pdfBytes = await buildScanPdf(pages.map((p) => ({ blob: p.enhancedBlob })));
      const file = new File(
        [new Uint8Array(pdfBytes)],
        `scan-${new Date().toISOString().slice(0, 10)}.pdf`,
        { type: 'application/pdf' },
      );
      await onCompleteFiles([file]);
      onClose();
      return true;
    } catch (e) {
      setErr((e as Error).message || 'Impossible de générer le PDF du scan.');
      return false;
    }
  };

  const downloadPdf = async (): Promise<boolean> => {
    if (!pages.length) return false;
    setErr('');
    try {
      const pdfBytes = await buildScanPdf(pages.map((p) => ({ blob: p.enhancedBlob })));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' }));
      a.download = `scan-sequentia-${new Date().toISOString().slice(0, 10)}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      return true;
    } catch {
      setErr('Impossible de télécharger le PDF scanné.');
      return false;
    }
  };

  return (
    <div className="drive-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="scan-modal-title">
      <div className="card drive-modal scan-modal">
        <div className="drive-panel-head">
          <div>
            <h2 id="scan-modal-title" className="h2" style={{ margin: '0 0 4px' }}>{title}</h2>
            <p className="muted" style={{ margin: 0, fontSize: 14 }}>
              Enchaîne plusieurs pages, redresse les 4 coins en perspective et ajuste le poids du PDF.
            </p>
          </div>
          <button type="button" className="btn ghost" onClick={onClose}>Fermer</button>
        </div>

        <div className="drop-row" style={{ marginTop: 14 }}>
          <label className="drop" style={{ marginBottom: 0 }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" />
            </svg>
            <div>
              <b>Caméra multi-pages</b>
              <span>Prendre une page et en ajouter d’autres</span>
            </div>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => { void addRawImages(e.target.files); e.target.value = ''; }}
            />
          </label>

          <label className="drop" style={{ marginBottom: 0 }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 7V5a2 2 0 0 1 2-2h3M15 3h3a2 2 0 0 1 2 2v2M20 15v3a2 2 0 0 1-2 2h-3M9 21H6a2 2 0 0 1-2-2v-3" />
              <line x1="7" y1="12" x2="17" y2="12" />
            </svg>
            <div>
              <b>Scan PDF / Fichiers iOS</b>
              <span>PDF scanné (Fichiers / Notes) ou photos</span>
            </div>
            <input
              type="file"
              multiple
              accept="application/pdf,image/*"
              onChange={(e) => { void addRawImages(e.target.files); e.target.value = ''; }}
            />
          </label>
        </div>

        {onCompleteText && (
          <div style={{ marginTop: 10 }}>
            <button
              type="button"
              className="btn ghost expert-mini-btn"
              onClick={() => {
                setShowLiveText((v) => !v);
                setTimeout(() => liveTextRef.current?.focus(), 60);
              }}
            >
              {showLiveText ? 'Masquer Scanner du texte (Live Text iOS)' : 'Scanner du texte en direct (Live Text iPhone)'}
            </button>
            {showLiveText && (
              <div style={{ marginTop: 8 }}>
                <p className="muted" style={{ fontSize: 13, margin: '0 0 6px' }}>
                  Sur iPhone / iPad : touche le cadre ci-dessous puis choisis <strong>Scanner du texte</strong> (icône appareil photo dans la barre du clavier iOS).
                </p>
                <textarea
                  ref={liveTextRef}
                  rows={4}
                  value={liveText}
                  placeholder="Touche ici puis « Scanner du texte » sur iOS…"
                  onChange={(e) => setLiveText(e.target.value)}
                  style={{ width: '100%', padding: 12 }}
                />
                <div className="toolbar" style={{ marginTop: 8, marginBottom: 0 }}>
                  <button
                    type="button"
                    className="btn"
                    disabled={!liveText.trim()}
                    onClick={() => { onCompleteText(liveText.trim()); onClose(); }}
                  >
                    Utiliser ce texte scanné
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="scan-controls-grid">
          <div>
            <span className="muted" style={{ display: 'block', fontSize: 13, marginBottom: 6 }}>
              Traitement du document :
            </span>
            <div className="segmented" role="group" aria-label="Filtre du scanner" style={{ flexWrap: 'wrap' }}>
              {FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={globalFilter === f.id}
                  disabled={busy}
                  onClick={() => void applyAllSettings(f.id, compression)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="muted" style={{ display: 'block', fontSize: 13, marginBottom: 6 }}>
              Compression PDF ({COMPRESSION_PRESETS[compression].hint}) :
            </span>
            <div className="segmented" role="group" aria-label="Compression du PDF" style={{ flexWrap: 'wrap' }}>
              {COMPRESSION_KEYS.map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={compression === k}
                  disabled={busy}
                  onClick={() => void applyAllSettings(globalFilter, k)}
                >
                  {COMPRESSION_PRESETS[k].label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {cropSession && (
          <div className="scan-crop-panel" role="region" aria-label="Recadrage en perspective 4 coins">
            <div className="scan-crop-head">
              <div>
                <b>Recadrage perspective (4 coins)</b>
                <small className="muted" style={{ display: 'block' }}>
                  Déplace les 4 poignées sur les angles de ta feuille pour la redresser à plat.
                </small>
              </div>
              <div className="toolbar" style={{ margin: 0 }}>
                <button
                  type="button"
                  className="btn ghost expert-mini-btn"
                  onClick={() => setCropSession((prev) => (prev ? { ...prev, quad: prev.detectedQuad } : prev))}
                >
                  Auto-détecter
                </button>
                <button
                  type="button"
                  className="btn ghost expert-mini-btn"
                  onClick={() => setCropSession((prev) => (prev ? { ...prev, quad: DEFAULT_SCAN_QUAD } : prev))}
                >
                  Page entière
                </button>
              </div>
            </div>

            <div
              ref={cropStageRef}
              className="scan-crop-wrap"
              onPointerMove={(e) => {
                if (dragHandle !== null) updateHandleFromPointer(e.clientX, e.clientY, dragHandle);
              }}
              onPointerUp={() => setDragHandle(null)}
              onPointerCancel={() => setDragHandle(null)}
            >
              <img src={cropSession.previewUrl} alt="Aperçu pour recadrage" draggable={false} />
              <svg className="scan-crop-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <polygon
                  points={cropSession.quad.map((pt) => `${pt.x * 100},${pt.y * 100}`).join(' ')}
                  className="scan-crop-poly"
                />
              </svg>
              {dragHandle !== null && cropSession.quad[dragHandle] && (
                <div
                  className="scan-crop-loupe"
                  aria-hidden="true"
                  style={{
                    left: `${Math.min(82, Math.max(18, cropSession.quad[dragHandle].x * 100))}%`,
                    top: `${cropSession.quad[dragHandle].y > 0.28 ? cropSession.quad[dragHandle].y * 100 - 16 : cropSession.quad[dragHandle].y * 100 + 18}%`,
                    backgroundImage: `url("${cropSession.previewUrl}")`,
                    backgroundPosition: `${cropSession.quad[dragHandle].x * 100}% ${cropSession.quad[dragHandle].y * 100}%`,
                  }}
                >
                  <span className="scan-crop-loupe-cross" />
                </div>
              )}
              {cropSession.quad.map((pt, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`Coin ${CORNER_LABELS[idx]}`}
                  className="scan-crop-handle"
                  style={{ left: `${pt.x * 100}%`, top: `${pt.y * 100}%` }}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
                    setDragHandle(idx);
                  }}
                />
              ))}
            </div>

            <div className="toolbar" style={{ marginTop: 10, marginBottom: 0 }}>
              <button type="button" className="btn ghost" onClick={() => setCropSession(null)}>Annuler</button>
              <span className="sp" />
              <button type="button" className="btn" disabled={busy} onClick={() => void applyCrop()}>
                Appliquer le recadrage
              </button>
            </div>
          </div>
        )}

        {pages.length > 0 && (
          <div className="scan-pages-grid">
            {pages.map((p, idx) => (
              <div key={p.id} className="scan-page-card">
                <button
                  type="button"
                  className="scan-page-thumb"
                  disabled={busy}
                  aria-label={`Recadrer la page ${idx + 1}`}
                  onClick={() => void openCropper(p)}
                >
                  <img src={p.previewUrl} alt={`Page scannée ${idx + 1}`} />
                </button>
                <div className="scan-page-foot">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>Page {idx + 1}</span>
                    <small className="muted tabular">{formatScanSize(p.enhancedBlob.size)}</small>
                  </div>
                  <div className="scan-page-acts">
                    <button type="button" className="btn ghost expert-mini-btn" disabled={busy || idx === 0} onClick={() => movePage(idx, -1)} aria-label="Reculer la page">←</button>
                    <button type="button" className="btn ghost expert-mini-btn" disabled={busy || idx === pages.length - 1} onClick={() => movePage(idx, 1)} aria-label="Avancer la page">→</button>
                    <button type="button" className="btn ghost expert-mini-btn" disabled={busy} onClick={() => void openCropper(p)}>Recadrer</button>
                    <button
                      type="button"
                      className="btn ghost expert-mini-btn"
                      disabled={busy}
                      onClick={() => void reprocessPage(p.id, (p.rotation + 90) % 360, p.filter, rotateQuad90(p.quad))}
                    >
                      Pivoter
                    </button>
                    <button type="button" className="btn ghost expert-mini-btn" disabled={busy} onClick={() => setPages((prev) => prev.filter((x) => x.id !== p.id))}>Retirer</button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {needsCompact && (
          <Notice
            kind="info"
            action={(
              <button
                type="button"
                className="btn"
                onClick={() => void applyAllSettings(globalFilter, 'compact')}
              >
                Passer en Compact
              </button>
            )}
          >
            Le PDF estimé approche {formatScanSize(estimatedBytes)} : passe en mode Compact pour l’envoyer facilement à Gemini.
          </Notice>
        )}

        {err && <Notice kind="error">{err}</Notice>}

        <div className="toolbar" style={{ marginTop: 16, marginBottom: 0 }}>
          <span className="muted" style={{ fontSize: 13.5 }}>
            {pages.length === 0
              ? 'Aucune page en attente'
              : `${pages.length} page${pages.length > 1 ? 's' : ''} · ~${formatScanSize(estimatedBytes)}`}
          </span>
          <span className="sp" />
          {pages.length > 0 && (
            <>
              <AsyncButton className="btn ghost" successLabel="Téléchargé" disabled={busy} run={downloadPdf}>
                Télécharger PDF
              </AsyncButton>
              <AsyncButton className="btn" successLabel="PDF prêt" disabled={busy} run={finishAsPdf}>
                Utiliser ce scan ({pages.length} p.)
              </AsyncButton>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
