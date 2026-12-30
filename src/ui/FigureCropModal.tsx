import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import type { Lot } from '../lib/cours/chunk';
import { cleanScanCanvas, encodeCanvasRaster, type ScanCleanupMode } from '../lib/cours/figureQuality';

type CropRect = { x: number; y: number; w: number; h: number };

const CLEANUP_MODES: { value: ScanCleanupMode; label: string }[] = [
  { value: 'raw', label: 'Brut' },
  { value: 'color', label: 'Fond blanc' },
  { value: 'mono', label: 'N&B net' },
];

function encodeCanvasCompact(src: HTMLCanvasElement, mode: ScanCleanupMode): string {
  const prepared = mode === 'raw' ? src : cleanScanCanvas(src, mode);
  return encodeCanvasRaster(prepared, 1000).dataUrl;
}

async function drawSourcePageToCanvas(canvas: HTMLCanvasElement, lot: Lot, pageInLot: number): Promise<void> {
  if (lot.mime?.startsWith('image/')) {
    const url = URL.createObjectURL(new Blob([lot.data.slice()], { type: lot.mime }));
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image illisible'));
        el.src = url;
      });
      const scale = img.naturalWidth > 1600 ? 1600 / img.naturalWidth : 1;
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
    } finally {
      URL.revokeObjectURL(url);
    }
    return;
  }

  const { loadPdfJs } = await import('../lib/pdfjs');
  const pdfjs = await loadPdfJs();
  const loadingTask = pdfjs.getDocument({ data: lot.data.slice() });
  const doc = await loadingTask.promise;
  try {
    const pdfPage = await doc.getPage(pageInLot);
    const viewport = pdfPage.getViewport({ scale: 1.8 });
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await pdfPage.render({ canvas, canvasContext: ctx, viewport }).promise;
  } finally {
    await loadingTask.destroy();
  }
}

export function FigureCropModal({
  open,
  title,
  lots,
  initialPage,
  onCrop,
  onClose,
}: {
  open: boolean;
  title: string;
  lots: Lot[];
  initialPage: number;
  onCrop: (dataUrl: string) => void;
  onClose: () => void;
}) {
  const totalPages = lots.length ? lots[lots.length - 1].toPage : 0;
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [rect, setRect] = useState<CropRect | null>(null);
  const [cleanupMode, setCleanupMode] = useState<ScanCleanupMode>('color');
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const clamped = totalPages > 0 ? Math.max(1, Math.min(totalPages, initialPage || 1)) : 1;
    setPage(clamped);
    setRect(null);
    setErr('');
  }, [open, initialPage, totalPages]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  const lotOf = lots.find((l) => page >= l.fromPage && page <= l.toPage);

  useEffect(() => {
    if (!open || !lotOf || !canvasRef.current) return;
    let cancelled = false;
    setLoading(true);
    setErr('');
    setRect(null);
    void drawSourcePageToCanvas(canvasRef.current, lotOf, page - lotOf.fromPage + 1)
      .catch(() => {
        if (!cancelled) setErr('Impossible de charger cette page source.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, lotOf, page]);

  if (!open) return null;

  const toLocalPoint = (e: ReactPointerEvent<HTMLDivElement>): { x: number; y: number } | null => {
    const stage = stageRef.current;
    if (!stage) return null;
    const r = stage.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    return {
      x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
      y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
    };
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const pt = toLocalPoint(e);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStart.current = pt;
    setRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const start = dragStart.current;
    if (!start) return;
    const pt = toLocalPoint(e);
    if (!pt) return;
    setRect({
      x: Math.min(start.x, pt.x),
      y: Math.min(start.y, pt.y),
      w: Math.abs(pt.x - start.x),
      h: Math.abs(pt.y - start.y),
    });
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragStart.current) return;
    dragStart.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    setRect((prev) => (prev && prev.w >= 0.03 && prev.h >= 0.03 ? prev : null));
  };

  const applyCrop = () => {
    const src = canvasRef.current;
    if (!src || !rect) return;
    const sx = Math.round(rect.x * src.width);
    const sy = Math.round(rect.y * src.height);
    const sw = Math.max(10, Math.round(rect.w * src.width));
    const sh = Math.max(10, Math.round(rect.h * src.height));
    const slice = document.createElement('canvas');
    slice.width = sw;
    slice.height = sh;
    const ctx = slice.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh);
    onCrop(encodeCanvasCompact(slice, cleanupMode));
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setErr('');
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image invalide'));
        el.src = url;
      });
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0);
      onCrop(encodeCanvasCompact(c, cleanupMode));
    } catch {
      setErr('Impossible de lire ce fichier image.');
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  const modal = (
    <div
      className="reader-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Conserver mon schéma original"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="reader-modal figure-crop-modal">
        <div className="reader-modal-head figure-crop-head">
          <div className="figure-crop-head-top">
            <div className="reader-modal-title">
              <b>Mon schéma original</b>
              <span className="reader-meta-text">{title || 'Figure du cours'}</span>
            </div>
            <button type="button" className="btn ghost figure-crop-close-btn" onClick={onClose}>
              Fermer
            </button>
          </div>
          <div className="figure-crop-head-tools">
            <label className="btn ghost figure-upload-btn">
              Importer une image
              <input
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={(e) => {
                  void handleFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        </div>

        <div className="figure-crop-body">
          {totalPages > 0 ? (
            <>
              <div className="figure-crop-controls">
                <div className="figure-crop-pager">
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={page <= 1}
                    aria-label="Page précédente"
                    onClick={() => setPage(page - 1)}
                  >
                    ‹ Préc.
                  </button>
                  <span className="muted tabular">Page {page} / {totalPages}</span>
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={page >= totalPages}
                    aria-label="Page suivante"
                    onClick={() => setPage(page + 1)}
                  >
                    Suiv. ›
                  </button>
                </div>
                <div className="figure-crop-quick-select">
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => setRect({ x: 0.08, y: 0.16, w: 0.84, h: 0.5 })}
                  >
                    Zone rapide
                  </button>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => setRect({ x: 0, y: 0, w: 1, h: 1 })}
                  >
                    Tout
                  </button>
                </div>
              </div>
              <div className="figure-crop-stage-wrap">
                <div
                  ref={stageRef}
                  className="figure-crop-stage"
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onPointerCancel={onPointerUp}
                >
                  <canvas ref={canvasRef} className="figure-crop-canvas" />
                  {rect && (
                    <div
                      className="figure-crop-box"
                      style={{
                        left: `${rect.x * 100}%`,
                        top: `${rect.y * 100}%`,
                        width: `${rect.w * 100}%`,
                        height: `${rect.h * 100}%`,
                      }}
                    />
                  )}
                  {loading && <div className="figure-crop-loading">Chargement de la page…</div>}
                </div>
              </div>
            </>
          ) : (
            <div className="figure-crop-empty">
              <p>
                Importe une photo ou une capture de ton schéma original pour pouvoir basculer entre <b>Mon schéma</b> et <b>Schéma généré</b>.
              </p>
              <label className="btn" style={{ display: 'inline-flex', alignItems: 'center', cursor: 'pointer' }}>
                Choisir une image
                <input
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    void handleFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          )}
          {err && <p style={{ color: 'var(--accent-text)', marginTop: 8 }}>{err}</p>}
        </div>

        <div className="figure-crop-foot">
          <div className="schema-lab-seg-group figure-crop-filters" role="group" aria-label="Nettoyage polycopié">
            {CLEANUP_MODES.map((m) => (
              <button
                key={m.value}
                type="button"
                className={`schema-lab-seg ${cleanupMode === m.value ? 'is-active' : ''}`}
                onClick={() => setCleanupMode(m.value)}
                title="Nettoie le fond papier et les ombres à l’enregistrement"
              >
                {m.label}
              </button>
            ))}
          </div>
          <div className="figure-crop-foot-actions">
            <button type="button" className="btn ghost" onClick={() => setRect(null)} disabled={!rect}>
              Effacer
            </button>
            <button type="button" className="btn ghost" onClick={onClose}>
              Annuler
            </button>
            {totalPages > 0 && (
              <button type="button" className="btn figure-crop-save-btn" disabled={!rect || loading} onClick={applyCrop}>
                Garder cet extrait
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
