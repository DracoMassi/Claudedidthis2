import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';

/** Échelle d'affichage : la page entière tient dans la largeur disponible (jamais agrandie, jamais sous `min`). */
export function fitScale(available: number, natural: number, min = 0.2): number {
  if (!(natural > 0) || !(available > 0)) return 1;
  return Math.min(1, Math.max(min, available / natural));
}

const KEY = 'sequentia.fit';
const lire = () => { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } };
const clampZoom = (z: number) => Math.round(Math.min(2, Math.max(0.25, z)) * 100) / 100;

/**
 * Aperçu des fiches adapté à l'écran : ajustement automatique, zoom pas à pas,
 * navigation page par page et mode lecture plein écran (fluide sur iPhone / iPad / bureau).
 */
export default function FitPreview({
  innerRef,
  fitToViewportHeight = false,
  title,
}: {
  innerRef: RefObject<HTMLDivElement>;
  fitToViewportHeight?: boolean;
  title?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const modalBox = useRef<HTMLDivElement>(null);
  const modalWrap = useRef<HTMLDivElement>(null);
  const modalStage = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(lire);
  const [manualZoom, setManualZoom] = useState(1);
  const [dim, setDim] = useState({ k: 1, w: 0, h: 0 });
  const [pageCount, setPageCount] = useState(0);
  const [activePage, setActivePage] = useState<'all' | number>('all');
  const [readerOpen, setReaderOpen] = useState(false);
  const [modalDim, setModalDim] = useState({ k: 1, w: 0, h: 0, avail: 0 });

  const applyPageFilter = useCallback((container: HTMLElement | null, filter: 'all' | number) => {
    if (!container) return 0;
    const pages = [...container.querySelectorAll<HTMLElement>('.fiche-page')];
    pages.forEach((p, idx) => {
      if (filter === 'all' || idx + 1 === filter) {
        p.removeAttribute('data-reader-hidden');
      } else {
        p.setAttribute('data-reader-hidden', '1');
      }
    });
    return pages.length;
  }, []);

  useEffect(() => {
    const b = box.current;
    const inner = innerRef.current;
    if (!b || !inner) return;
    const measure = () => {
      const count = applyPageFilter(inner, activePage);
      setPageCount(count);
      if (typeof activePage === 'number' && count > 0 && activePage > count) {
        setActivePage(count);
      }
      const w = inner.scrollWidth;
      const h = inner.scrollHeight;
      let k = fit ? fitScale(b.clientWidth, w, 0.12) : manualZoom;
      if (fit && fitToViewportHeight && h > 0 && typeof window !== 'undefined' && window.innerHeight > 0) {
        const maxH = Math.max(320, window.innerHeight - 210);
        k = Math.min(k, Math.max(0.12, Math.min(1, maxH / h)));
      }
      setDim((d) => (d.k === k && d.w === w && d.h === h ? d : { k, w, h }));
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('sequentia-fonts-changed', measure);
    const fontSet = typeof document !== 'undefined' ? document.fonts : undefined;
    fontSet?.addEventListener?.('loadingdone', measure);
    void fontSet?.ready?.then(measure);
    const mo = typeof MutationObserver !== 'undefined' ? new MutationObserver(measure) : null;
    mo?.observe(inner, { childList: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(b);
    ro?.observe(inner);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('sequentia-fonts-changed', measure);
      fontSet?.removeEventListener?.('loadingdone', measure);
      mo?.disconnect();
      ro?.disconnect();
    };
  }, [fit, manualZoom, fitToViewportHeight, innerRef, activePage, applyPageFilter]);

  // Verrouille le scroll de la page derrière la modale et gère Échap + flèches clavier
  useEffect(() => {
    if (!readerOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setReaderOpen(false);
      else if (e.key === 'ArrowLeft' && pageCount > 1) {
        setActivePage((p) => (p === 'all' ? 1 : Math.max(1, p - 1)));
      } else if (e.key === 'ArrowRight' && pageCount > 1) {
        setActivePage((p) => (p === 'all' ? 1 : Math.min(pageCount, p + 1)));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [readerOpen, pageCount]);

  // Synchronise un clone propre dans la modale plein écran sans perturber le DOM source
  useEffect(() => {
    if (!readerOpen) return;
    const src = innerRef.current;
    const wrap = modalWrap.current;
    const stage = modalStage.current;
    const viewport = modalBox.current;
    if (!src || !wrap || !stage || !viewport) return;

    const computeModalSize = () => {
      const natW = stage.scrollWidth || 1240;
      const natH = stage.scrollHeight || 1754;
      const cs = typeof getComputedStyle === 'function' ? getComputedStyle(viewport) : null;
      const padX = cs ? (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) : 32;
      const avail = Math.max(220, viewport.clientWidth - padX - 8);
      const nextScale = fit ? fitScale(avail, natW, 0.16) : manualZoom;
      setModalDim((d) =>
        d.k === nextScale && d.w === natW && d.h === natH && d.avail === avail
          ? d
          : { k: nextScale, w: natW, h: natH, avail },
      );
    };

    const syncClone = () => {
      stage.innerHTML = '';
      for (const attr of [...src.attributes]) {
        if (attr.name !== 'class' && attr.name !== 'style') {
          stage.setAttribute(attr.name, attr.value);
        }
      }
      // Hérite des variables --f-* de la fiche sur le conteneur parent
      for (const prop of [...src.style]) {
        if (prop.startsWith('--')) wrap.style.setProperty(prop, src.style.getPropertyValue(prop));
      }
      const clone = src.cloneNode(true) as HTMLElement;
      while (clone.firstChild) stage.appendChild(clone.firstChild);
      applyPageFilter(stage, activePage);
      computeModalSize();
      requestAnimationFrame(computeModalSize);
    };

    syncClone();
    window.addEventListener('resize', computeModalSize);
    window.addEventListener('sequentia-fonts-changed', syncClone);
    const fontSet = typeof document !== 'undefined' ? document.fonts : undefined;
    fontSet?.addEventListener?.('loadingdone', computeModalSize);
    void fontSet?.ready?.then(computeModalSize);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(computeModalSize) : null;
    ro?.observe(viewport);
    ro?.observe(stage);
    return () => {
      window.removeEventListener('resize', computeModalSize);
      window.removeEventListener('sequentia-fonts-changed', syncClone);
      fontSet?.removeEventListener?.('loadingdone', computeModalSize);
      ro?.disconnect();
    };
  }, [readerOpen, innerRef, activePage, fit, manualZoom, applyPageFilter]);

  const toggle = (v: boolean) => {
    setFit(v);
    if (v) setManualZoom(1);
    try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* stockage indisponible */ }
  };

  const stepZoom = (delta: number) => {
    const base = fit ? (readerOpen ? modalDim.k : dim.k) : manualZoom;
    setFit(false);
    setManualZoom(clampZoom(base + delta));
  };

  const scaledW = dim.w > 0 ? Math.ceil(dim.w * dim.k) : undefined;
  const scaledH = dim.h > 0 ? Math.ceil(dim.h * dim.k) : undefined;
  const modalScaledW = modalDim.w > 0 ? Math.ceil(modalDim.w * modalDim.k) : undefined;
  const modalScaledH = modalDim.h > 0 ? Math.ceil(modalDim.h * modalDim.k) : undefined;
  const modalCanCenter = !modalScaledW || !modalDim.avail || modalScaledW <= modalDim.avail;
  const currentZoomPct = Math.round((fit ? (readerOpen ? modalDim.k : dim.k) : manualZoom) * 100);
  const currentPageNum = typeof activePage === 'number' ? activePage : 1;

  const renderControls = (inModal = false) => (
    <div className="fit-toolbar" role="toolbar" aria-label="Contrôles de lecture de la fiche">
      <button type="button" className="btn ghost" aria-pressed={fit} onClick={() => toggle(true)}>
        Ajuster à l’écran
      </button>
      <button type="button" className="btn ghost" aria-pressed={!fit && manualZoom === 1} onClick={() => { setManualZoom(1); toggle(false); }}>
        100 %
      </button>
      <div className="reader-zoom-group">
        <button type="button" className="btn ghost" aria-label="Dézoomer" onClick={() => stepZoom(-0.15)}>−</button>
        <span className="reader-meta-text" aria-live="polite">{currentZoomPct} %</span>
        <button type="button" className="btn ghost" aria-label="Zoomer" onClick={() => stepZoom(0.15)}>+</button>
      </div>
      {pageCount > 1 && (
        <div className="reader-page-group">
          <button
            type="button"
            className="btn ghost"
            aria-pressed={activePage === 'all'}
            onClick={() => setActivePage('all')}
          >
            Toutes ({pageCount})
          </button>
          <button
            type="button"
            className="btn ghost"
            aria-label="Page précédente"
            disabled={activePage === 1}
            onClick={() => setActivePage((p) => (p === 'all' ? 1 : Math.max(1, p - 1)))}
          >
            ‹
          </button>
          <span className="reader-meta-text">
            {activePage === 'all' ? `${pageCount} pages` : `Page ${currentPageNum} / ${pageCount}`}
          </span>
          <button
            type="button"
            className="btn ghost"
            aria-label="Page suivante"
            disabled={activePage === pageCount}
            onClick={() => setActivePage((p) => (p === 'all' ? 1 : Math.min(pageCount, p + 1)))}
          >
            ›
          </button>
        </div>
      )}
      {!inModal && (
        <button type="button" className="btn ghost" onClick={() => setReaderOpen(true)}>
          Mode lecture
        </button>
      )}
    </div>
  );

  const modalNode = readerOpen ? (
    <div
      className="reader-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={title ? `Mode lecture : ${title}` : 'Mode lecture de la fiche'}
      onClick={(e) => {
        if (e.target === e.currentTarget) setReaderOpen(false);
      }}
    >
      <div className="reader-modal">
        <div className="reader-modal-head">
          <div className="reader-modal-title">
            <b>{title || 'Lecture de la fiche'}</b>
            <span className="reader-meta-text">{Math.round(modalDim.k * 100)} %</span>
          </div>
          {renderControls(true)}
          <button type="button" className="btn reader-close-btn" onClick={() => setReaderOpen(false)}>Fermer</button>
        </div>
        <div ref={modalBox} className="reader-modal-body">
          <div
            ref={modalWrap}
            className="reader-stage-wrap"
            style={
              modalScaledW && modalScaledH
                ? { width: modalScaledW, height: modalScaledH, marginInline: modalCanCenter ? 'auto' : 0 }
                : undefined
            }
          >
            <div
              ref={modalStage}
              className="fit-inner reader-fiche-stage"
              style={{ transform: `scale(${modalDim.k})`, transformOrigin: 'top left', width: 'max-content' }}
            />
          </div>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <div className="previewbox">
      {renderControls(false)}
      <div ref={box} className="fit-box" data-fit={fit ? '1' : '0'} style={fit ? { height: scaledH, overflow: 'hidden' } : { overflow: 'auto' }}>
        <div style={scaledW && scaledH ? { width: scaledW, height: scaledH, marginInline: 'auto', overflow: 'hidden' } : undefined}>
          <div
            ref={innerRef}
            className="fit-inner print-area export-root"
            style={{ transform: fit || manualZoom !== 1 ? `scale(${dim.k})` : undefined, transformOrigin: 'top left', width: 'max-content' }}
          />
        </div>
      </div>
      {modalNode && (typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode)}
    </div>
  );
}
