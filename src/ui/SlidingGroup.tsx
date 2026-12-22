import { useRef, useState } from 'react';
import { useSlidingIndicator } from './useSlidingIndicator';

export type SlidingGroupItem = {
  value: string;
  label: string;
};

/**
 * Groupe segmenté `role="group"` / `aria-pressed` avec pastille rouge glissante.
 */
export default function SlidingGroup({
  ariaLabel,
  value,
  options,
  onChange,
  className = '',
}: {
  ariaLabel: string;
  value: string;
  options: readonly SlidingGroupItem[];
  onChange: (value: string) => void;
  className?: string;
}) {
  const [hoverVal, setHoverVal] = useState<string | null>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Partial<Record<string, HTMLButtonElement | null>>>({});

  const targetVal = hoverVal ?? value;
  const { pill } = useSlidingIndicator(groupRef, btnRefs, targetVal, [options.length, value]);

  return (
    <div
      ref={groupRef}
      className={`segmented segmented-sliding ${className}`.trim()}
      data-ui="segmented-group"
      role="group"
      aria-label={ariaLabel}
      data-measured={pill.ready ? '1' : '0'}
      onMouseLeave={() => setHoverVal(null)}
      onPointerLeave={() => setHoverVal(null)}
    >
      <span
        className="seg-indicator"
        data-animate={pill.animate ? '1' : '0'}
        aria-hidden="true"
        style={pill.ready ? {
          transform: `translate3d(${pill.x}px, ${pill.y}px, 0)`,
          width: `${pill.w}px`,
          height: `${pill.h}px`,
        } : undefined}
      />
      {options.map((opt) => {
        const active = opt.value === value;
        const hasPill = opt.value === targetVal;
        return (
          <button
            key={opt.value || '__all__'}
            ref={(el) => { btnRefs.current[opt.value] = el; }}
            type="button"
            aria-pressed={active}
            data-pill={hasPill ? '1' : '0'}
            onMouseEnter={() => setHoverVal(opt.value)}
            onFocus={() => setHoverVal(opt.value)}
            onBlur={() => setHoverVal((prev) => (prev === opt.value ? null : prev))}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
