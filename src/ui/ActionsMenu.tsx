import { useEffect, useRef, useState, type ReactNode } from 'react';

export type ActionsMenuProps = {
  label?: string;
  buttonClassName?: string;
  align?: 'left' | 'right';
  children: (close: () => void) => ReactNode;
};

/** Menu déroulant accessible (fermeture au clic extérieur et Échap) partagé entre Bibliothèque et Cours. */
export default function ActionsMenu({
  label = 'Plus d’actions ▾',
  buttonClassName = 'btn ghost',
  align = 'right',
  children,
}: ActionsMenuProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="lib-actions-wrap" ref={wrapRef}>
      <button
        type="button"
        className={buttonClassName}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {label}
      </button>
      {open && (
        <div
          className={`lib-actions-menu${align === 'left' ? ' is-left' : ''}`}
          role="menu"
          aria-label="Autres actions"
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}
