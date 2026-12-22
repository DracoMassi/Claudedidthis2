import type { ButtonHTMLAttributes, PointerEvent, ReactNode } from 'react';

export type Fx = 'magnetic' | 'shine' | 'spotlight';

export const fxClass = (fx?: Fx): string => (fx ? `fx-btn fx-${fx}` : 'fx-btn');

const supportsFinePointer = (): boolean => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return (
    window.matchMedia('(pointer: fine)').matches &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
};

const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));

const resetPointerVars = (el: HTMLElement) => {
  el.dataset.pointer = '0';
  el.style.setProperty('--tx', '0px');
  el.style.setProperty('--ty', '0px');
};

const updatePointerVars = (el: HTMLElement, clientX: number, clientY: number, magnetic: boolean) => {
  if (!supportsFinePointer()) return;
  const rect = el.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  el.dataset.pointer = '1';
  el.style.setProperty('--mx', `${x.toFixed(1)}px`);
  el.style.setProperty('--my', `${y.toFixed(1)}px`);
  if (magnetic) {
    const nx = (x / rect.width) * 2 - 1;
    const ny = (y / rect.height) * 2 - 1;
    el.style.setProperty('--tx', `${clamp(nx * 5, -5, 5).toFixed(2)}px`);
    el.style.setProperty('--ty', `${clamp(ny * 3.5, -3.5, 3.5).toFixed(2)}px`);
  }
};

export function precisionPointerHandlers<T extends HTMLElement>(
  fx?: Fx,
  disabled?: boolean,
  ext?: {
    onPointerEnter?: (e: PointerEvent<T>) => void;
    onPointerMove?: (e: PointerEvent<T>) => void;
    onPointerLeave?: (e: PointerEvent<T>) => void;
    onPointerCancel?: (e: PointerEvent<T>) => void;
  },
) {
  const magnetic = fx === 'magnetic';
  return {
    onPointerEnter: (e: PointerEvent<T>) => {
      if (!disabled) updatePointerVars(e.currentTarget, e.clientX, e.clientY, magnetic);
      ext?.onPointerEnter?.(e);
    },
    onPointerMove: (e: PointerEvent<T>) => {
      if (!disabled) updatePointerVars(e.currentTarget, e.clientX, e.clientY, magnetic);
      ext?.onPointerMove?.(e);
    },
    onPointerLeave: (e: PointerEvent<T>) => {
      resetPointerVars(e.currentTarget);
      ext?.onPointerLeave?.(e);
    },
    onPointerCancel: (e: PointerEvent<T>) => {
      resetPointerVars(e.currentTarget);
      ext?.onPointerCancel?.(e);
    },
  };
}

export function FxButton({
  fx,
  className = '',
  disabled,
  onPointerEnter,
  onPointerMove,
  onPointerLeave,
  onPointerCancel,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { fx?: Fx }) {
  const handlers = precisionPointerHandlers<HTMLButtonElement>(fx, disabled, {
    onPointerEnter,
    onPointerMove,
    onPointerLeave,
    onPointerCancel,
  });
  return (
    <button
      {...rest}
      {...handlers}
      disabled={disabled}
      data-fx={fx ?? 'precision'}
      className={`${fxClass(fx)} ${className}`.trim()}
    >
      {children}
    </button>
  );
}

export function Magnetic({ children, disabled }: { children: ReactNode; disabled?: boolean }) {
  const handlers = precisionPointerHandlers<HTMLSpanElement>('magnetic', disabled);
  return (
    <span
      {...handlers}
      className="fx-magnetic-wrap"
      data-disabled={disabled ? '1' : '0'}
    >
      {children}
    </span>
  );
}
