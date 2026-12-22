import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { CaretRight, CheckCircle, getMatiereMeta, MatiereIcon } from './icons';

export type CustomSelectOption = {
  value: string;
  label: string;
};

type Props = {
  label: string;
  value: string;
  options: CustomSelectOption[];
  onChange: (value: string) => void;
  showMatiereIcon?: boolean;
  style?: CSSProperties;
};

/**
 * Menu déroulant en verre dépoli cohérent avec l'esthétique Séquentia :
 * remplace le <select> natif noir/bleu par une liste flottante translucide claire et lisible.
 */
export default function CustomSelect({
  label,
  value,
  options,
  onChange,
  showMatiereIcon = false,
  style,
}: Props) {
  const id = useId();
  const [phase, setPhase] = useState<'closed' | 'open' | 'closing'>('closed');
  const [activeIdx, setActiveIdx] = useState(() => Math.max(0, options.findIndex((o) => o.value === value)));
  const rootRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const open = phase === 'open';

  const selected = options.find((o) => o.value === value) ?? options[0];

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

  const openMenu = () => {
    clearCloseTimer();
    setActiveIdx(Math.max(0, options.findIndex((o) => o.value === value)));
    setPhase('open');
  };

  useEffect(() => {
    if (phase !== 'open') return;
    const onPointerDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) closeMenu();
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeMenu();
        btnRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [phase]);

  const toggle = () => {
    if (open) closeMenu();
    else openMenu();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) openMenu();
      else setActiveIdx((i) => (i + 1) % options.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) openMenu();
      else setActiveIdx((i) => (i - 1 + options.length) % options.length);
    } else if ((e.key === 'Enter' || e.key === ' ') && open) {
      e.preventDefault();
      const opt = options[activeIdx];
      if (opt) onChange(opt.value);
      closeMenu();
    }
  };

  return (
    <div className="cselect" data-ui="dropdown" ref={rootRef} style={style}>
      <button
        ref={btnRef}
        id={id}
        type="button"
        className="cselect-btn"
        data-open={open ? '1' : '0'}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label} : ${selected?.label ?? ''}`}
        onClick={toggle}
        onKeyDown={handleKeyDown}
      >
        <span className="cselect-meta">
          <span className="cselect-kicker">{label}</span>
          <span className="cselect-value">
            {showMatiereIcon && selected?.value && (
              <span className="cselect-ico" style={{ color: getMatiereMeta(selected.value).hue }}>
                <MatiereIcon value={selected.value} size={15} />
              </span>
            )}
            <span>{selected?.label ?? ''}</span>
          </span>
        </span>
        <CaretRight weight="fill" size={13} aria-hidden="true" className={open ? 'cselect-caret is-open' : 'cselect-caret'} />
      </button>

      {phase !== 'closed' && (
        <ul className="cselect-menu" data-state={phase} role="listbox" aria-labelledby={id}>
          {options.map((opt, idx) => {
            const isSel = opt.value === value;
            const isFocused = idx === activeIdx;
            const meta = showMatiereIcon && opt.value ? getMatiereMeta(opt.value) : null;
            return (
              <li
                key={opt.value || '__all__'}
                role="presentation"
                className="cselect-item"
                style={{ ['--stagger' as string]: `${Math.min(idx, 8) * 24}ms` }}
              >
                <button
                  type="button"
                  role="option"
                  aria-selected={isSel}
                  className="cselect-opt"
                  data-selected={isSel ? '1' : '0'}
                  data-focused={isFocused ? '1' : '0'}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => {
                    onChange(opt.value);
                    closeMenu();
                  }}
                >
                  {meta && (
                    <span className="cselect-ico" style={{ color: meta.hue }}>
                      <MatiereIcon value={opt.value} size={15} />
                    </span>
                  )}
                  <span className="cselect-opt-label">{opt.label}</span>
                  {isSel && <CheckCircle weight="fill" size={14} aria-hidden="true" className="cselect-check" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
