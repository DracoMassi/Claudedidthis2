import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CaretRight } from './icons';

export type ActionsMenuProps = {
  label?: string;
  buttonClassName?: string;
  align?: 'left' | 'right';
  children: (close: () => void) => ReactNode;
};

/** Menu déroulant accessible avec icône rotative et transitions fluides d'ouverture/fermeture. */
export default function ActionsMenu({
  label = 'Plus d’actions',
  buttonClassName = 'btn ghost',
  align = 'right',
  children,
}: ActionsMenuProps) {
  const [phase, setPhase] = useState<'closed' | 'open' | 'closing'>('closed');
  const wrapRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const open = phase === 'open';
  const cleanLabel = label.replace(/\s*[▾▸▼►]\s*$/, '');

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
        return 'closed';
      }
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        setPhase('closed');
      }, 180);
      return 'closing';
    });
  };

  useEffect(() => {
    if (phase !== 'open') return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        closeMenu();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMenu();
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [phase]);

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
      {phase !== 'closed' && (
        <div
          className={`lib-actions-menu${align === 'left' ? ' is-left' : ''}`}
          data-state={phase}
          role="menu"
          aria-label="Autres actions"
        >
          {children(closeMenu)}
        </div>
      )}
    </div>
  );
}
