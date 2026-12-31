import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  buildCoursPdfPages,
  COURS_A4_H,
  COURS_A4_W,
  exportCoursPdf,
  printCours,
  resolveCoursPdfQualityScale,
} from '../lib/export/coursPdf';
import { withOffscreenPages } from '../lib/export/offscreen';
import { printPages } from '../lib/export/pdf';
import { exportVerifiedPdf, type PdfReport } from '../lib/export/pdfBuild';
import { FORMATS } from '../lib/render/formats';
import { fitFicheTitles, renderFiche } from '../lib/render/renderFiche';
import type { FicheStyle } from '../lib/render/style';
import { slugify } from '../lib/slug';
import {
  getSettings,
  saveSettings,
  type CoursPdfAnnotationMode,
  type CoursPdfPaper,
  type CoursPdfQuality,
  type CoursPdfStyle,
} from '../lib/storage/settings';
import type { Fiche } from '../lib/types';

export type PdfExportTarget =
  | { kind: 'cours'; title: string; matiere?: string; md: string }
  | { kind: 'fiche'; fiche: Fiche; style: FicheStyle };

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} Mo`;
  return `${Math.max(1, Math.round(bytes / 1024))} Ko`;
}

function triggerDownload(bytes: Uint8Array, filename: string): void {
  const blob = new Blob([bytes.slice()], { type: 'application/pdf' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 15_000);
}

/**
 * Fenêtre unifiée d'export PDF (Cours, Relire et Bibliothèque) :
 * - aperçu A4 réel paginé avant export
 * - choix de la qualité / poids (1,5× / 2× / 3×)
 * - mode impression éco-encre noir & blanc
 * - options Wellnote / typo pour les cours
 */
export default function PdfExportModal({
  target,
  onClose,
  onExported,
}: {
  target: PdfExportTarget | null;
  onClose: () => void;
  onExported?: (report: PdfReport) => void;
}) {
  const initial = getSettings();
  const [pdfStyle, setPdfStyle] = useState<CoursPdfStyle>(initial.coursPdfStyle ?? 'auto');
  const [annotationMode, setAnnotationMode] = useState<CoursPdfAnnotationMode>(initial.coursPdfAnnotationMode ?? 'standard');
  const [paper, setPaper] = useState<CoursPdfPaper>(initial.coursPdfPaper ?? 'blanc');
  const [maskForPrint, setMaskForPrint] = useState<boolean>(Boolean(initial.coursPdfMaskMode));
  const [quality, setQuality] = useState<CoursPdfQuality>(initial.coursPdfQuality ?? 'standard');
  const [ecoInk, setEcoInk] = useState<boolean>(Boolean(initial.coursPdfEcoInk));
  const [pageCount, setPageCount] = useState(0);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [zoomScale, setZoomScale] = useState(0.62);

  const stageRef = useRef<HTMLDivElement>(null);
  const pagesRef = useRef<HTMLDivElement>(null);

  // Sync fresh settings each time the modal opens
  useEffect(() => {
    if (!target) return;
    const s = getSettings();
    setPdfStyle(s.coursPdfStyle ?? 'auto');
    setAnnotationMode(s.coursPdfAnnotationMode ?? 'standard');
    setPaper(s.coursPdfPaper ?? 'blanc');
    setMaskForPrint(Boolean(s.coursPdfMaskMode));
    setQuality(s.coursPdfQuality ?? 'standard');
    setEcoInk(Boolean(s.coursPdfEcoInk));
    setStatus(null);
  }, [target]);

  // Escape & scroll lock
  useEffect(() => {
    if (!target) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !exportBusy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [target, exportBusy, onClose]);

  const persistPrefs = useCallback((patch: Partial<ReturnType<typeof getSettings>>) => {
    saveSettings(patch);
    window.dispatchEvent(new Event('sequentia-settings-changed'));
  }, []);

  // Recompute zoom to fit page width inside preview stage
  useEffect(() => {
    if (!target) return;
    const updateZoom = () => {
      const stageW = stageRef.current?.clientWidth ?? 640;
      const baseW = target.kind === 'fiche' ? FORMATS[target.fiche.meta.format ?? 'fiche'].width : COURS_A4_W;
      const next = Math.max(0.32, Math.min(0.95, (stageW - 44) / baseW));
      setZoomScale(Math.round(next * 100) / 100);
    };
    updateZoom();
    window.addEventListener('resize', updateZoom);
    return () => window.removeEventListener('resize', updateZoom);
  }, [target]);

  // Build live paginated A4 preview
  useEffect(() => {
    if (!target || !pagesRef.current) return;
    let alive = true;
    const container = pagesRef.current;
    setPreviewBusy(true);

    const run = async () => {
      try {
        if (target.kind === 'cours') {
          const { shells } = await buildCoursPdfPages(
            {
              title: target.title,
              matiere: target.matiere,
              md: target.md,
              pdfStyle,
              annotationMode,
              paper,
              maskForPrint,
              ecoInk,
            },
            container,
          );
          if (!alive) return;
          setPageCount(shells.length);
        } else {
          container.replaceChildren();
          renderFiche(container, target.fiche, target.style);
          fitFicheTitles(container);
          const pages = [...container.querySelectorAll<HTMLElement>('.fiche-page')];
          for (const p of pages) {
            if (ecoInk) p.dataset.ecoInk = '1';
            else delete p.dataset.ecoInk;
          }
          if (!alive) return;
          setPageCount(pages.length);
        }
      } catch {
        if (alive) setStatus({ kind: 'error', text: 'Impossible de préparer l’aperçu A4.' });
      } finally {
        if (alive) setPreviewBusy(false);
      }
    };

    void run();
    return () => {
      alive = false;
    };
  }, [target, pdfStyle, annotationMode, paper, maskForPrint, ecoInk]);

  if (!target) return null;

  const docTitle = target.kind === 'cours' ? target.title : target.fiche.meta.titre;
  const pageBaseW = target.kind === 'fiche' ? FORMATS[target.fiche.meta.format ?? 'fiche'].width : COURS_A4_W;
  const pageBaseH = target.kind === 'fiche' ? FORMATS[target.fiche.meta.format ?? 'fiche'].height : COURS_A4_H;

  const handleExportPdf = async () => {
    setExportBusy(true);
    setStatus({ kind: 'info', text: 'Création et vérification du PDF…' });
    try {
      const scale = resolveCoursPdfQualityScale(quality);
      if (target.kind === 'cours') {
        const res = await exportCoursPdf({
          title: target.title,
          matiere: target.matiere,
          md: target.md,
          pdfStyle,
          annotationMode,
          paper,
          maskForPrint,
          quality,
          ecoInk,
        });
        onExported?.(res.report);
        if (!res.bytes) {
          setStatus({ kind: 'error', text: res.report.problems.join(', ') || 'L’export PDF a échoué.' });
          return;
        }
        const suffix = `${maskForPrint ? '-vierge' : ''}${ecoInk ? '-eco' : ''}`;
        triggerDownload(res.bytes, `${slugify(target.title)}${suffix}.pdf`);
        setStatus({
          kind: 'ok',
          text: `PDF prêt (${res.report.pages} page${res.report.pages > 1 ? 's' : ''}, ${formatFileSize(res.report.bytes)}).`,
        });
      } else {
        const format = target.fiche.meta.format ?? 'fiche';
        const res = await withOffscreenPages(target.fiche, target.style, (pages) =>
          exportVerifiedPdf(pages, format, { scale, ecoInk }),
        );
        onExported?.(res.report);
        if (!res.bytes) {
          setStatus({ kind: 'error', text: res.report.problems.join(', ') || 'L’export PDF a échoué.' });
          return;
        }
        triggerDownload(res.bytes, `${slugify(target.fiche.meta.titre)}${ecoInk ? '-eco' : ''}.pdf`);
        setStatus({
          kind: 'ok',
          text: `PDF prêt (${res.report.pages} page${res.report.pages > 1 ? 's' : ''}, ${formatFileSize(res.report.bytes)}).`,
        });
      }
    } catch {
      setStatus({ kind: 'error', text: 'Impossible de générer le PDF sur cet appareil.' });
    } finally {
      setExportBusy(false);
    }
  };

  const handlePrint = () => {
    const note = () => setStatus({ kind: 'info', text: 'Boîte d’impression fermée.' });
    if (target.kind === 'cours') {
      printCours(
        {
          title: target.title,
          matiere: target.matiere,
          md: target.md,
          pdfStyle,
          annotationMode,
          paper,
          maskForPrint,
          ecoInk,
        },
        note,
      );
    } else {
      const rootPages = [...(pagesRef.current?.querySelectorAll<HTMLElement>('.fiche-page') ?? [])];
      if (ecoInk) for (const p of rootPages) p.dataset.ecoInk = '1';
      printPages(target.fiche.meta.format ?? 'fiche', note);
    }
  };

  const modal = (
    <div
      className="pdf-export-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`Exporter en PDF : ${docTitle}`}
      onClick={(e) => {
        if (e.target === e.currentTarget && !exportBusy) onClose();
      }}
    >
      <div className="pdf-export-modal">
        <div className="pdf-export-head">
          <div className="pdf-export-head-title">
            <b>Exporter en PDF — {docTitle}</b>
            <small>
              {previewBusy
                ? 'Mise en page A4…'
                : `${pageCount} page${pageCount > 1 ? 's' : ''} ${target.kind === 'fiche' ? 'de fiche' : 'A4'}, aperçu fidèle`}
            </small>
          </div>
          <button type="button" className="btn ghost" disabled={exportBusy} onClick={onClose}>
            Fermer
          </button>
        </div>

        <div className="pdf-export-body">
          <aside className="pdf-export-sidebar" aria-label="Options d’export PDF">
            <div className="pdf-export-group">
              <span className="pdf-export-label">Qualité &amp; poids</span>
              <div className="segmented" role="group" aria-label="Qualité PDF">
                {([
                  ['leger', 'Léger 1,5×'],
                  ['standard', 'Standard 2×'],
                  ['haute', 'Haute 3×'],
                ] as [CoursPdfQuality, string][]).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    aria-pressed={quality === val}
                    onClick={() => {
                      setQuality(val);
                      persistPrefs({ coursPdfQuality: val });
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <small className="muted" style={{ fontSize: 12 }}>
                {quality === 'leger'
                  ? 'Fichier compact pour partage rapide.'
                  : quality === 'haute'
                    ? 'Zoom ultra-net pour iPad & impression.'
                    : 'Équilibre idéal netteté / poids.'}
              </small>
            </div>

            <div className="pdf-export-group">
              <span className="pdf-export-label">Impression papier</span>
              <button
                type="button"
                className="pdf-eco-toggle"
                aria-pressed={ecoInk}
                onClick={() => {
                  const next = !ecoInk;
                  setEcoInk(next);
                  persistPrefs({ coursPdfEcoInk: next });
                }}
              >
                <span>
                  <b>Mode éco-encre (N&amp;B)</b>
                  <br />
                  <small className="muted">Fonds blancs, traits fins, noir &amp; blanc</small>
                </span>
                <span>{ecoInk ? 'Actif' : 'Non'}</span>
              </button>
            </div>

            {target.kind === 'cours' && (
              <>
                <div className="pdf-export-group">
                  <span className="pdf-export-label">Typographie</span>
                  <div className="segmented" role="group" aria-label="Typographie PDF">
                    {([
                      ['auto', 'Auto'],
                      ['serif', 'Serif'],
                      ['sans', 'Sans'],
                      ['hybride', 'Hybride'],
                    ] as [CoursPdfStyle, string][]).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        aria-pressed={pdfStyle === val}
                        onClick={() => {
                          setPdfStyle(val);
                          persistPrefs({ coursPdfStyle: val });
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pdf-export-group">
                  <span className="pdf-export-label">Mise en page Wellnote</span>
                  <div className="segmented" role="group" aria-label="Mise en page d’annotation">
                    {([
                      ['standard', 'Standard'],
                      ['cornell', 'Marge 35%'],
                      ['espaces', 'Espaces'],
                      ['double', 'Double'],
                    ] as [CoursPdfAnnotationMode, string][]).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        aria-pressed={annotationMode === val}
                        onClick={() => {
                          setAnnotationMode(val);
                          persistPrefs({ coursPdfAnnotationMode: val });
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pdf-export-group">
                  <span className="pdf-export-label">Fond papier des zones libres</span>
                  <div className="segmented" role="group" aria-label="Fond papier">
                    {([
                      ['blanc', 'Blanc'],
                      ['pointille', 'Pointillé'],
                      ['quadrille', 'Quadrillé'],
                    ] as [CoursPdfPaper, string][]).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        aria-pressed={paper === val}
                        onClick={() => {
                          setPaper(val);
                          persistPrefs({ coursPdfPaper: val });
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pdf-export-group">
                  <button
                    type="button"
                    className="pdf-eco-toggle"
                    aria-pressed={maskForPrint}
                    onClick={() => {
                      const next = !maskForPrint;
                      setMaskForPrint(next);
                      persistPrefs({ coursPdfMaskMode: next });
                    }}
                  >
                    <span>
                      <b>Entraînement vierge</b>
                      <br />
                      <small className="muted">Masque preuves &amp; corrigés à l’export</small>
                    </span>
                    <span>{maskForPrint ? 'Actif' : 'Non'}</span>
                  </button>
                </div>
              </>
            )}
          </aside>

          <div className="pdf-export-stage-wrap">
            <div className="pdf-export-pager">
              <span className="muted">
                Aperçu {ecoInk ? 'éco-encre N&B' : 'couleur'} — zoom {Math.round(zoomScale * 100)} %
              </span>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  className="btn ghost"
                  style={{ padding: '2px 8px', fontSize: 12 }}
                  onClick={() => setZoomScale((z) => Math.max(0.3, Math.round((z - 0.1) * 100) / 100))}
                >
                  −
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  style={{ padding: '2px 8px', fontSize: 12 }}
                  onClick={() => setZoomScale((z) => Math.min(1, Math.round((z + 0.1) * 100) / 100))}
                >
                  +
                </button>
              </div>
            </div>
            <div className="pdf-export-stage" ref={stageRef}>
              {(() => {
                const count = Math.max(1, pageCount);
                const rawHeight = count * pageBaseH + Math.max(0, count - 1) * 20;
                return (
                  <div
                    className="pdf-export-scale-frame"
                    style={{
                      width: Math.round(pageBaseW * zoomScale),
                      height: Math.round(rawHeight * zoomScale),
                      flex: '0 0 auto',
                    }}
                  >
                    <div
                      className="pdf-export-scale-inner"
                      style={{
                        transform: `scale(${zoomScale})`,
                        transformOrigin: 'top left',
                        width: pageBaseW,
                      }}
                    >
                      <div className="pdf-export-pages-list" ref={pagesRef} />
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>

        <div className="pdf-export-foot">
          <div style={{ minHeight: 20, fontSize: 13 }}>
            {status && (
              <span
                style={{
                  color:
                    status.kind === 'error'
                      ? 'var(--bad, #b91c1c)'
                      : status.kind === 'ok'
                        ? 'var(--ok-text, #166534)'
                        : 'var(--muted)',
                }}
              >
                {status.text}
              </span>
            )}
          </div>
          <div className="pdf-export-foot-acts">
            <button type="button" className="btn ghost" disabled={exportBusy} onClick={handlePrint}>
              Imprimer (vectoriel)
            </button>
            <button
              type="button"
              className="btn"
              disabled={exportBusy || previewBusy || pageCount === 0}
              onClick={() => void handleExportPdf()}
            >
              {exportBusy ? 'Génération…' : 'Exporter le PDF'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
