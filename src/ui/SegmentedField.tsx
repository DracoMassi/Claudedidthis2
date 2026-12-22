import { useRef, useState, type ReactNode } from 'react';
import { CaretRight } from './icons';
import { useSlidingIndicator } from './useSlidingIndicator';

export type SegOption = {
  value: string;
  label: string;
  shortLabel?: string;
  icon?: ReactNode;
  title?: string;
};

/**
 * Barre segmentée fluide avec pastille rouge coulissante (suit le survol puis revient à la sélection).
 * Supporte `primaryCount` pour replier proprement les options secondaires (ex. niveaux hors CPGE).
 */
export default function SegmentedField({
  label,
  value,
  options,
  onChange,
  primaryCount,
  className = '',
  hideLabel = true,
}: {
  label: string;
  value: string;
  options: SegOption[];
  onChange: (value: string) => void;
  primaryCount?: number;
  className?: string;
  hideLabel?: boolean;
}) {
  const hasOverflow = typeof primaryCount === 'number' && options.length > primaryCount;
  const activeInOverflow = hasOverflow && options.findIndex((o) => o.value === value) >= primaryCount;
  const [expanded, setExpanded] = useState(activeInOverflow);
  const [overflowClosing, setOverflowClosing] = useState(false);
  const [hoverValue, setHoverValue] = useState<string | null>(null);
  const collapseTimerRef = useRef<number | null>(null);

  const showOverflow = !hasOverflow || expanded || activeInOverflow || overflowClosing;
  const visible = showOverflow ? options : options.slice(0, primaryCount);

  const groupRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Partial<Record<string, HTMLButtonElement | null>>>({});

  const visibleHover = hoverValue && visible.some((o) => o.value === hoverValue) ? hoverValue : null;
  const pillTarget = visibleHover ?? (visible.some((o) => o.value === value) ? value : null);
  const { pill } = useSlidingIndicator(groupRef, btnRefs, pillTarget, [expanded, overflowClosing, visible.length, value]);

  const toggleOverflow = () => {
    setHoverValue(null);
    if (collapseTimerRef.current !== null) {
      window.clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
    if (expanded) {
      setExpanded(false);
      if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        setOverflowClosing(false);
        return;
      }
      setOverflowClosing(true);
      collapseTimerRef.current = window.setTimeout(() => {
        collapseTimerRef.current = null;
        setOverflowClosing(false);
      }, 220);
    } else {
      setOverflowClosing(false);
      setExpanded(true);
    }
  };

  return (
    <div className={`segfield ${className}`.trim()} data-ui="segmented-bar">
      {!hideLabel && <span className="segfield-label">{label}</span>}
      <div
        ref={groupRef}
        className="segbar-control"
        role="radiogroup"
        aria-label={label}
        data-measured={pill.ready ? '1' : '0'}
        onMouseLeave={() => setHoverValue(null)}
        onPointerLeave={() => setHoverValue(null)}
      >
        <span
          className="segbar-indicator"
          data-animate={pill.animate ? '1' : '0'}
          aria-hidden="true"
          style={pill.ready ? {
            transform: `translate3d(${pill.x}px, ${pill.y}px, 0)`,
            width: `${pill.w}px`,
            height: `${pill.h}px`,
          } : undefined}
        />
        {visible.map((opt, idx) => {
          const active = opt.value === value;
          const hasPill = opt.value === pillTarget;
          const isOverflowItem = hasOverflow && idx >= primaryCount;
          return (
            <button
              key={opt.value}
              ref={(el) => { btnRefs.current[opt.value] = el; }}
              type="button"
              role="radio"
              aria-checked={active}
              title={opt.title ?? opt.label}
              className={isOverflowItem ? `segbar-btn is-extra${overflowClosing ? ' is-exiting' : ''}` : 'segbar-btn'}
              data-active={active ? '1' : '0'}
              data-pill={hasPill ? '1' : '0'}
              style={isOverflowItem ? { ['--extra-i' as string]: idx - primaryCount } : undefined}
              onMouseEnter={() => setHoverValue(opt.value)}
              onFocus={() => setHoverValue(opt.value)}
              onBlur={() => setHoverValue((prev) => (prev === opt.value ? null : prev))}
              onClick={() => onChange(opt.value)}
            >
              {opt.icon}
              <span>{opt.shortLabel ?? opt.label}</span>
            </button>
          );
        })}
        {hasOverflow && !activeInOverflow && (
          <button
            type="button"
            className="segbar-more"
            data-open={expanded ? '1' : '0'}
            aria-expanded={expanded}
            onMouseEnter={() => setHoverValue(null)}
            onClick={toggleOverflow}
            title={expanded ? 'Masquer les autres choix' : 'Afficher plus de choix'}
          >
            <span>{expanded ? 'Moins' : 'Plus'}</span>
            <CaretRight
              weight="fill"
              size={12}
              aria-hidden="true"
              className={expanded ? 'segbar-more-ico is-open' : 'segbar-more-ico'}
            />
          </button>
        )}
      </div>
    </div>
  );
}
