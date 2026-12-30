import { useEffect, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { CoursTocEntry } from '../lib/cours/preview';
import { Minus, Plus, WikipediaMark } from './icons';
import { InkCanvasLayer, InkToolbar, useInkAnnotations } from './InkOverlay';

export const COURS_FONT_SIZES = [13, 14, 15, 17, 19] as const;

export function useCoursFontStep(): [number, (next: number) => void] {
  const [step, setStep] = useState<number>(() => {
    try {
      const raw = localStorage.getItem('sequentia.cours.fontStep');
      if (raw === null || raw === '') return 2;
      const n = Number(raw);
      return Number.isInteger(n) && n >= 0 && n <= 4 ? n : 2;
    } catch {
      return 2;
    }
  });

  const update = (next: number) => {
    const clamped = Math.max(0, Math.min(4, next));
    setStep(clamped);
    try { localStorage.setItem('sequentia.cours.fontStep', String(clamped)); } catch { /* ignore */ }
  };

  return [step, update];
}

export function scrollToCoursHeading(container: HTMLDivElement | null, id: string): void {
  if (!container) return;
  const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id;
  const target = container.querySelector<HTMLElement>(`#${escaped}`);
  target?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
}

export function CoursFontStepper({
  fontStep,
  onFontStep,
}: {
  fontStep: number;
  onFontStep: (next: number) => void;
}) {
  return (
    <div className="reader-font-stepper" role="group" aria-label="Taille du texte">
      <button
        type="button"
        className="btn ghost reader-font-icon-btn"
        aria-label="Agrandir la taille du texte"
        title={`Agrandir (${COURS_FONT_SIZES[fontStep]} px)`}
        disabled={fontStep >= 4}
        onClick={() => onFontStep(fontStep + 1)}
      >
        <Plus weight="bold" size={14} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="btn ghost reader-font-icon-btn"
        aria-label="Réduire la taille du texte"
        title={`Réduire (${COURS_FONT_SIZES[fontStep]} px)`}
        disabled={fontStep <= 0}
        onClick={() => onFontStep(fontStep - 1)}
      >
        <Minus weight="bold" size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

export function CoursReaderControls({
  fontStep,
  onFontStep,
  wikiActive,
  wikiCount,
  onToggleWiki,
  onOpenModal,
  maskMode,
  maskCount,
  onToggleMask,
  onRevealAll,
  onHideAll,
  hideFontStepper = false,
  leftSlot,
}: {
  fontStep: number;
  onFontStep: (next: number) => void;
  wikiActive: boolean;
  wikiCount: number;
  onToggleWiki: () => void;
  onOpenModal?: () => void;
  maskMode?: boolean;
  maskCount?: number;
  onToggleMask?: () => void;
  onRevealAll?: () => void;
  onHideAll?: () => void;
  hideFontStepper?: boolean;
  leftSlot?: ReactNode;
}) {
  const wikiLabel = wikiActive ? `Wikipédia (${wikiCount})` : 'Wikipédia : non';
  return (
    <div className="cours-reader-bar" role="toolbar" aria-label="Confort de lecture du cours">
      <div className="reader-zoom-group">
        {leftSlot}
        {!hideFontStepper && (
          <CoursFontStepper fontStep={fontStep} onFontStep={onFontStep} />
        )}
      </div>
      <div className="reader-zoom-group">
        {onToggleMask && (
          <>
            <button
              type="button"
              className="btn ghost"
              aria-pressed={Boolean(maskMode)}
              onClick={onToggleMask}
              title="Masquer les démonstrations, preuves, corrigés et pièges pour les révéler au tapotement"
            >
              {maskMode
                ? `Tapotement (${maskCount ?? 0})`
                : 'Mode masque'}
            </button>
            {maskMode && (maskCount ?? 0) > 0 && onRevealAll && onHideAll && (
              <>
                <button type="button" className="btn ghost" onClick={onHideAll}>
                  Tout masquer
                </button>
                <button type="button" className="btn ghost" onClick={onRevealAll}>
                  Tout révéler
                </button>
              </>
            )}
          </>
        )}
        <button
          type="button"
          className={`btn ghost reader-wiki-btn${wikiActive ? ' is-active' : ''}`}
          aria-pressed={wikiActive}
          aria-label={wikiLabel}
          title={wikiLabel}
          onClick={onToggleWiki}
        >
          <WikipediaMark size={17} />
          {wikiActive && wikiCount > 0 && <span className="reader-wiki-count">{wikiCount}</span>}
        </button>
        {onOpenModal && (
          <button type="button" className="btn ghost" onClick={onOpenModal}>
            Mode lecture
          </button>
        )}
      </div>
    </div>
  );
}

export function CoursToc({
  entries,
  containerRef,
}: {
  entries: CoursTocEntry[];
  containerRef: RefObject<HTMLDivElement>;
}) {
  if (entries.length < 2) return null;
  return (
    <details className="cours-toc">
      <summary>Sommaire ({entries.length} sections)</summary>
      <div className="cours-toc-list">
        {entries.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className="cours-toc-link"
            data-level={entry.level}
            onClick={() => scrollToCoursHeading(containerRef.current, entry.id)}
          >
            {entry.title}
          </button>
        ))}
      </div>
    </details>
  );
}

export function CoursReaderModal({
  open,
  title,
  subtitle,
  toc,
  fontStep,
  onFontStep,
  wikiActive,
  wikiCount,
  onToggleWiki,
  maskMode,
  maskCount,
  onToggleMask,
  onRevealAll,
  onHideAll,
  previewRef,
  onClose,
  onEdit,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  toc: CoursTocEntry[];
  fontStep: number;
  onFontStep: (next: number) => void;
  wikiActive: boolean;
  wikiCount: number;
  onToggleWiki: () => void;
  maskMode?: boolean;
  maskCount?: number;
  onToggleMask?: () => void;
  onRevealAll?: () => void;
  onHideAll?: () => void;
  previewRef: RefObject<HTMLDivElement>;
  onClose: () => void;
  onEdit?: () => void;
}) {
  const [focusMode, setFocusMode] = useState(false);
  const [inkMode, setInkMode] = useState(false);
  const ink = useInkAnnotations(title || 'cours');

  useEffect(() => {
    if (!open) {
      setFocusMode(false);
      setInkMode(false);
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (focusMode) setFocusMode(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, focusMode, onClose]);

  if (!open) return null;

  const modal = (
    <div
      className={`reader-modal-overlay${focusMode ? ' is-focus' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={`Mode lecture : ${title}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`reader-modal${focusMode ? ' is-focus' : ''}`}>
        <div className="reader-modal-head">
          <div className="reader-modal-head-top">
            <div className="reader-modal-title">
              <b>{title}</b>
              {subtitle && !focusMode && <span className="reader-meta-text">{subtitle}</span>}
            </div>
            <div className="reader-modal-head-acts">
              {onEdit && (
                <button type="button" className="btn ghost reader-edit-btn" onClick={onEdit}>
                  Modifier
                </button>
              )}
              <button type="button" className="btn reader-close-btn" onClick={onClose}>Fermer</button>
            </div>
          </div>
          <div className="reader-modal-tools">
            {!focusMode && (
              <div className="reader-zoom-group">
                <CoursFontStepper fontStep={fontStep} onFontStep={onFontStep} />
                {onToggleMask && (
                  <>
                    <button
                      type="button"
                      className="btn ghost"
                      aria-pressed={Boolean(maskMode)}
                      onClick={onToggleMask}
                    >
                      {maskMode ? `Tapotement (${maskCount ?? 0})` : 'Mode masque'}
                    </button>
                    {maskMode && (maskCount ?? 0) > 0 && onRevealAll && onHideAll && (
                      <>
                        <button type="button" className="btn ghost" onClick={onHideAll}>Tout masquer</button>
                        <button type="button" className="btn ghost" onClick={onRevealAll}>Tout révéler</button>
                      </>
                    )}
                  </>
                )}
                <button
                  type="button"
                  className={`btn ghost reader-wiki-btn${wikiActive ? ' is-active' : ''}`}
                  aria-pressed={wikiActive}
                  aria-label={wikiActive ? `Wikipédia (${wikiCount})` : 'Wikipédia : non'}
                  title={wikiActive ? `Wikipédia (${wikiCount})` : 'Wikipédia : non'}
                  onClick={onToggleWiki}
                >
                  <WikipediaMark size={17} />
                  {wikiActive && wikiCount > 0 && <span className="reader-wiki-count">{wikiCount}</span>}
                </button>
              </div>
            )}
            <div className="reader-zoom-group">
              <button
                type="button"
                className={`btn ghost${inkMode ? ' is-active' : ''}`}
                aria-pressed={inkMode}
                onClick={() => setInkMode((v) => !v)}
              >
                {inkMode ? 'Fin d’annotation' : 'Annoter'}
              </button>
              <button
                type="button"
                className="btn ghost"
                aria-pressed={focusMode}
                onClick={() => setFocusMode((v) => !v)}
              >
                {focusMode ? 'Afficher outils' : 'Focus'}
              </button>
            </div>
          </div>
        </div>
        {inkMode && (
          <InkToolbar
            tool={ink.tool}
            color={ink.color}
            count={ink.strokes.length}
            onTool={ink.setTool}
            onColor={ink.setColor}
            onUndo={ink.undo}
            onClear={ink.clear}
          />
        )}
        <div className="reader-modal-body reader-cours-body">
          {!focusMode && <CoursToc entries={toc} containerRef={previewRef} />}
          <div className="reader-ink-wrap">
            <div ref={previewRef} className="md-preview cours-reader-surface" data-font-step={fontStep} />
            <InkCanvasLayer
              active={inkMode}
              tool={ink.tool}
              color={ink.color}
              strokes={ink.strokes}
              setStrokes={ink.setStrokes}
            />
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
