import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CaretRight } from './icons';

export type ActionsMenuSection = {
  id: string;
  title: string;
  subtitle?: string;
  mobileOnly?: boolean;
  render: (close: () => void) => ReactNode;
};

export type ActionsMenuProps = {
  label?: string;
  buttonClassName?: string;
  align?: 'left' | 'right';
  /** Sections structurées : affichées à plat sur bureau, en sous-menus navigables sur téléphone. */
  sections?: ActionsMenuSection[];
  /** Actions rapides affichées en tête de menu (hors sous-menus sur téléphone). */
  quickActions?: (close: () => void) => ReactNode;
  children?: (close: () => void) => ReactNode;
};

function useIsMobileSheet(): boolean {
  const [mobile, setMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(max-width: 640px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 640px)');
    const onChange = (e: MediaQueryListEvent) => setMobile(e.matches);
    setMobile(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  return mobile;
}

/** Menu déroulant accessible : popover sur bureau, tiroir bas (bottom sheet) avec sous-menus sur téléphone. */
export default function ActionsMenu({
  label = 'Plus d’actions',
  buttonClassName = 'btn ghost',
  align = 'right',
  sections,
  quickActions,
  children,
}: ActionsMenuProps) {
  const [phase, setPhase] = useState<'closed' | 'open' | 'closing'>('closed');
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const isMobile = useIsMobileSheet();
  const open = phase === 'open';
  const cleanLabel = label.replace(/\s*[▾▸▼►]\s*$/, '');
  const visibleSections = (sections ?? []).filter((s) => !s.mobileOnly || isMobile);
  const useSubMenus = isMobile && visibleSections.length >= 2;
  const activeSection = useSubMenus && activeSectionId
    ? visibleSections.find((s) => s.id === activeSectionId) ?? null
    : null;

  const clearCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  useEffect(() => () => clearCloseTimer(), []);

  const closeMenu = () => {
    clearCloseTimer();
    setPhase((prev) => {
      if (prev === 'closed' || prev === 'closing') return prev;
      if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        setActiveSectionId(null);
        return 'closed';
      }
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        setActiveSectionId(null);
        setPhase('closed');
      }, 180);
      return 'closing';
    });
  };

  useEffect(() => {
    if (phase !== 'open') return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (wrapRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      closeMenu();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (useSubMenus && activeSectionId) setActiveSectionId(null);
        else closeMenu();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [phase, useSubMenus, activeSectionId]);

  useEffect(() => {
    if (!isMobile || phase === 'closed') return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isMobile, phase]);

  const renderFlatContent = () => (
    <>
      {quickActions && (
        <div className="lib-menu-group lib-menu-quick">
          {quickActions(closeMenu)}
        </div>
      )}
      {visibleSections.length > 0
        ? visibleSections.map((section) => (
            <div key={section.id} className="lib-menu-group">
              <span className="lib-menu-title">{section.title}</span>
              {section.render(closeMenu)}
            </div>
          ))
        : children?.(closeMenu)}
    </>
  );

  const renderMobileSheetBody = () => {
    if (!useSubMenus) return renderFlatContent();

    if (activeSection) {
      return (
        <div className="lib-menu-subview" key={activeSection.id}>
          <div className="lib-menu-group">
            {activeSection.render(closeMenu)}
          </div>
        </div>
      );
    }

    return (
      <div className="lib-menu-rootview">
        {quickActions && (
          <div className="lib-menu-group lib-menu-quick">
            {quickActions(closeMenu)}
          </div>
        )}
        <div className="lib-menu-subnav" role="group" aria-label="Catégories">
          {visibleSections.map((section) => (
            <button
              key={section.id}
              type="button"
              className="lib-menu-subitem"
              onClick={() => setActiveSectionId(section.id)}
            >
              <span className="lib-menu-subitem-text">
                <strong>{section.title}</strong>
                {section.subtitle && <span>{section.subtitle}</span>}
              </span>
              <CaretRight weight="bold" size={14} aria-hidden="true" className="lib-menu-subitem-caret" />
            </button>
          ))}
        </div>
        {children?.(closeMenu)}
      </div>
    );
  };

  const menuEl = phase !== 'closed' ? (
    isMobile ? (
      <div
        className="lib-actions-backdrop"
        data-state={phase}
        onClick={(e) => {
          if (e.target === e.currentTarget) closeMenu();
        }}
      >
        <div
          ref={menuRef}
          className="lib-actions-menu is-sheet"
          data-state={phase}
          data-submenu={activeSection ? activeSection.id : 'root'}
          role="menu"
          aria-label={activeSection ? activeSection.title : cleanLabel}
        >
          <div className="lib-sheet-grab" aria-hidden="true" />
          <div className="lib-sheet-head">
            <div className="lib-sheet-head-left">
              {activeSection ? (
                <button
                  type="button"
                  className="btn ghost expert-mini-btn lib-sheet-back"
                  onClick={() => setActiveSectionId(null)}
                >
                  ‹ Retour
                </button>
              ) : null}
              <b>{activeSection ? activeSection.title : cleanLabel}</b>
            </div>
            <button type="button" className="btn ghost expert-mini-btn" onClick={closeMenu}>
              Fermer
            </button>
          </div>
          <div className="lib-sheet-body">
            {renderMobileSheetBody()}
          </div>
        </div>
      </div>
    ) : (
      <div
        ref={menuRef}
        className={`lib-actions-menu${align === 'left' ? ' is-left' : ''}`}
        data-state={phase}
        role="menu"
        aria-label="Autres actions"
      >
        {renderFlatContent()}
      </div>
    )
  ) : null;

  return (
    <div className="lib-actions-wrap" data-ui="actions-menu" ref={wrapRef}>
      <button
        type="button"
        className={buttonClassName}
        data-open={open ? '1' : '0'}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (open) closeMenu();
          else {
            clearCloseTimer();
            setActiveSectionId(null);
            setPhase('open');
          }
        }}
      >
        <span>{cleanLabel}</span>
        <CaretRight
          weight="fill"
          size={11}
          aria-hidden="true"
          className={open ? 'menu-caret is-open' : 'menu-caret'}
        />
      </button>
      {menuEl && isMobile && typeof document !== 'undefined'
        ? createPortal(menuEl, document.body)
        : menuEl}
    </div>
  );
}
