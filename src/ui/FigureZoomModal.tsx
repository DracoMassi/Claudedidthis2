import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { annotateSvgDarkTone } from '../lib/cours/svgDarkMode';

type ZoomTarget =
  | { kind: 'svg'; svgHtml: string; caption: string }
  | { kind: 'img'; src: string; alt: string; caption: string };

/**
 * Visionneuse plein écran tactile / desktop déclenchée au clic sur n'importe quel
 * schéma ou figure (`.md-figure-canvas`) dans un cours, une fiche ou une flashcard.
 */
export default function FigureZoomModal() {
  const [target, setTarget] = useState<ZoomTarget | null>(null);
  const [scale, setScale] = useState(1);
  const stageRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = e.target as HTMLElement | null;
      if (!el) return;
      // Ne jamais intercepter un clic sur un bouton, curseur ou lien interactif dans un graphe.
      if (el.closest('button, a, input, select, textarea, label, .md-graph-controls, .md-figure-actions')) return;

      const canvas = el.closest<HTMLElement>('.md-figure-canvas');
      if (!canvas) return;
      if (!canvas.closest('.cours-reader-surface, .fc-face-md, .md-preview, .cours-live-preview')) return;

      const fig = canvas.closest('figure');
      const caption = fig?.querySelector('figcaption')?.textContent?.trim() || '';
      const img = canvas.querySelector<HTMLImageElement>('img.md-figure-img, img');
      const svg = canvas.querySelector<SVGSVGElement>('svg');

      if (svg) {
        setScale(1);
        setTarget({ kind: 'svg', svgHtml: svg.outerHTML, caption });
      } else if (img && img.src) {
        setScale(1);
        setTarget({ kind: 'img', src: img.src, alt: img.alt || caption || 'Schéma', caption });
      }
    };

    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  useEffect(() => {
    if (!target || target.kind !== 'svg' || !contentRef.current) return;
    contentRef.current.innerHTML = target.svgHtml;
    const svg = contentRef.current.querySelector('svg');
    if (svg) {
      svg.removeAttribute('width');
      svg.removeAttribute('height');
      annotateSvgDarkTone(contentRef.current);
    }
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTarget(null);
      else if (e.key === '+' || e.key === '=') setScale((s) => Math.min(4, Math.round((s + 0.25) * 100) / 100));
      else if (e.key === '-') setScale((s) => Math.max(0.75, Math.round((s - 0.25) * 100) / 100));
      else if (e.key === '0') setScale(1);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [target]);

  if (!target) return null;

  const zoomPct = Math.round(scale * 100);
  const modal = (
    <div
      className="fig-zoom-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={target.caption || 'Aperçu agrandi du schéma'}
      onClick={(e) => {
        if (e.target === e.currentTarget) setTarget(null);
      }}
    >
      <div className="fig-zoom-panel">
        <div className="fig-zoom-head">
          <div className="fig-zoom-title">{target.caption || 'Schéma'}</div>
          <div className="fig-zoom-tools">
            <button
              type="button"
              className="btn ghost fig-zoom-btn"
              aria-label="Dézoomer"
              disabled={scale <= 0.75}
              onClick={() => setScale((s) => Math.max(0.75, Math.round((s - 0.25) * 100) / 100))}
            >
              −
            </button>
            <button
              type="button"
              className="btn ghost fig-zoom-btn fig-zoom-pct tabular"
              title="Réinitialiser à 100 %"
              onClick={() => setScale(1)}
            >
              {zoomPct} %
            </button>
            <button
              type="button"
              className="btn ghost fig-zoom-btn"
              aria-label="Zoomer"
              disabled={scale >= 4}
              onClick={() => setScale((s) => Math.min(4, Math.round((s + 0.25) * 100) / 100))}
            >
              +
            </button>
            <button
              type="button"
              className="btn fig-zoom-close"
              onClick={() => setTarget(null)}
            >
              Fermer
            </button>
          </div>
        </div>
        <div ref={stageRef} className="fig-zoom-stage">
          <div
            className="fig-zoom-inner"
            data-kind={target.kind}
            style={{ width: `${Math.round(scale * 100)}%` }}
          >
            {target.kind === 'svg' ? (
              <div ref={contentRef} className="fig-zoom-svg-host" />
            ) : (
              <img src={target.src} alt={target.alt} className="fig-zoom-img" />
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
