import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { withCurrentOption, type ClassificationOption } from '../lib/classification';
import { CaretRight, getMatiereMeta, MatiereIcon } from './icons';

type Props = {
  label?: string;
  value: string;
  options: ClassificationOption[];
  onChange: (value: string) => void;
  compact?: boolean;
  hideLabel?: boolean;
};

type Phase = 'closed' | 'open' | 'closing';

const EXIT_MS = 210;
const DEADZONE_PX = 12;

const prefersReducedMotion = (): boolean => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
};

/** Calcule l'angle le plus court entre deux angles en degrés pour éviter un tour complet parasite. */
function unwrapAngle(prevDeg: number, targetDeg: number): number {
  let delta = ((targetDeg - prevDeg + 540) % 360) - 180;
  if (delta < -180) delta += 360;
  return prevDeg + delta;
}

/** Normalise un angle écran (0° = droite, -90° = haut) vers l'index du secteur le plus proche. */
function sectorFromAngle(angleDeg: number, count: number): number {
  const stepDeg = 360 / count;
  const fromTop = ((angleDeg + 90) % 360 + 360) % 360;
  return Math.round(fromTop / stepDeg) % count;
}

/**
 * Sélecteur radial de matière à ouverture au clic, centré sur la page via portail body :
 * - Au repos : déclencheur compact affichant la matière active.
 * - Au clic : la roue apparaît au centre exact de l'écran (hors de toute carte/transformation parente).
 * - Souris : l'aiguille et le noyau suivent le curseur par rapport au centre réel de la roue ; le clic gauche suivant valide.
 * - Tablette / tactile : un simple tapotement sur la discipline la sélectionne immédiatement.
 */
export default function RadialMatiereSelector({
  label = 'Matière',
  value,
  options,
  onChange,
  compact = false,
  hideLabel = true,
}: Props) {
  const list = withCurrentOption(options, value);
  const count = Math.max(1, list.length);
  const stepDeg = 360 / count;
  const activeIdx = Math.max(0, list.findIndex((o) => o.value === value));
  const activeOpt = list[activeIdx] ?? list[0];
  const activeMeta = getMatiereMeta(activeOpt?.value ?? 'autre');

  const [phase, setPhase] = useState<Phase>('closed');
  const [previewIdx, setPreviewIdx] = useState<number>(activeIdx);
  const [needleDeg, setNeedleDeg] = useState<number>(-90 + activeIdx * stepDeg);
  const [isTracking, setIsTracking] = useState(false);
  const [hasAimed, setHasAimed] = useState(false);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const orbitRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const openedByKeyboardRef = useRef(false);
  const lastPointerTypeRef = useRef<string>('mouse');
  const needleRef = useRef(needleDeg);
  needleRef.current = needleDeg;
  const previewIdxRef = useRef(previewIdx);
  previewIdxRef.current = previewIdx;
  const hasAimedRef = useRef(hasAimed);
  hasAimedRef.current = hasAimed;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const orbitSize = compact ? 236 : 264;

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearCloseTimer(), [clearCloseTimer]);

  const getOrbitCenter = useCallback(() => {
    const rect = orbitRef.current?.getBoundingClientRect();
    if (rect && rect.width > 0 && rect.height > 0) {
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }
    const vw = typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : 1024;
    const vh = typeof window !== 'undefined' && window.innerHeight ? window.innerHeight : 768;
    return { x: vw / 2, y: vh / 2 };
  }, []);

  const aimFromCoords = useCallback(
    (clientX: number, clientY: number) => {
      const center = getOrbitCenter();
      const dx = clientX - center.x;
      const dy = clientY - center.y;
      const dist = Math.hypot(dx, dy);
      if (dist < DEADZONE_PX) return;
      const rawDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
      const idx = sectorFromAngle(rawDeg, count);
      const snappedDeg = -90 + idx * stepDeg;
      setIsTracking(true);
      setHasAimed(true);
      if (idx !== previewIdxRef.current) {
        setPreviewIdx(idx);
        const nextAngle = unwrapAngle(needleRef.current, snappedDeg);
        needleRef.current = nextAngle;
        setNeedleDeg(nextAngle);
      }
    },
    [count, getOrbitCenter, stepDeg],
  );

  const closeWheel = useCallback(
    (restoreFocus = false) => {
      if (phaseRef.current === 'closed' || phaseRef.current === 'closing') return;
      clearCloseTimer();
      setIsTracking(false);
      if (prefersReducedMotion()) {
        setPhase('closed');
        if (restoreFocus) triggerRef.current?.focus();
        return;
      }
      setPhase('closing');
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        setPhase('closed');
        if (restoreFocus) triggerRef.current?.focus();
      }, EXIT_MS);
    },
    [clearCloseTimer],
  );

  const commitIdx = useCallback(
    (idx: number, restoreFocus = false) => {
      const opt = list[idx];
      if (opt) onChange(opt.value);
      closeWheel(restoreFocus);
    },
    [list, onChange, closeWheel],
  );

  const openWheel = useCallback(
    (byKeyboard = false) => {
      clearCloseTimer();
      openedByKeyboardRef.current = byKeyboard;
      const idx = Math.max(0, list.findIndex((o) => o.value === value));
      const baseAngle = -90 + idx * stepDeg;
      setPreviewIdx(idx);
      setNeedleDeg(baseAngle);
      needleRef.current = baseAngle;
      setIsTracking(false);
      setHasAimed(false);
      setPhase('open');
    },
    [clearCloseTimer, list, stepDeg, value],
  );

  // Synchronise le noyau tant que la roue est fermée
  useEffect(() => {
    if (phase === 'closed') {
      setPreviewIdx(activeIdx);
      const target = -90 + activeIdx * stepDeg;
      setNeedleDeg(target);
      needleRef.current = target;
    }
  }, [activeIdx, phase, stepDeg]);

  // Verrouillage clavier global tant que la roue est ouverte
  useEffect(() => {
    if (phase !== 'open') return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeWheel(true);
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        const next = (previewIdxRef.current + 1) % count;
        setIsTracking(false);
        setHasAimed(true);
        setPreviewIdx(next);
        const target = unwrapAngle(needleRef.current, -90 + next * stepDeg);
        setNeedleDeg(target);
        needleRef.current = target;
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        const next = (previewIdxRef.current - 1 + count) % count;
        setIsTracking(false);
        setHasAimed(true);
        setPreviewIdx(next);
        const target = unwrapAngle(needleRef.current, -90 + next * stepDeg);
        setNeedleDeg(target);
        needleRef.current = target;
      } else if (e.key === 'Home') {
        e.preventDefault();
        setIsTracking(false);
        setHasAimed(true);
        setPreviewIdx(0);
        const target = unwrapAngle(needleRef.current, -90);
        setNeedleDeg(target);
        needleRef.current = target;
      } else if (e.key === 'End') {
        e.preventDefault();
        const last = count - 1;
        setIsTracking(false);
        setHasAimed(true);
        setPreviewIdx(last);
        const target = unwrapAngle(needleRef.current, -90 + last * stepDeg);
        setNeedleDeg(target);
        needleRef.current = target;
      } else if (e.key === 'Enter' || e.key === ' ') {
        if ((e.target as HTMLElement | null)?.classList?.contains('radial-node')) return;
        e.preventDefault();
        commitIdx(previewIdxRef.current, true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeWheel, commitIdx, count, phase, stepDeg]);

  const handleOverlayPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    lastPointerTypeRef.current = e.pointerType;
    if (phase !== 'open' || e.pointerType === 'touch') return;
    aimFromCoords(e.clientX, e.clientY);
  };

  const handleOverlayMouseMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (phase !== 'open' || lastPointerTypeRef.current === 'touch') return;
    aimFromCoords(e.clientX, e.clientY);
  };

  const handleOverlayClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (phase !== 'open' || e.button !== 0) return;
    if ((e.target as HTMLElement | null)?.closest('.radial-node')) return;
    if (lastPointerTypeRef.current !== 'touch' && hasAimedRef.current) {
      commitIdx(previewIdxRef.current, openedByKeyboardRef.current);
    } else {
      closeWheel(openedByKeyboardRef.current);
    }
  };

  const handleTriggerKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (phase === 'open') closeWheel(true);
      else openWheel(true);
    }
  };

  const handleTriggerClick = (e: ReactMouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (phase === 'open') {
      closeWheel(false);
    } else {
      openWheel(false);
    }
  };

  const previewOpt = list[previewIdx] ?? activeOpt;
  const previewMeta = getMatiereMeta(previewOpt?.value ?? 'autre');
  const radiusPct = 39;

  const overlay = phase !== 'closed' ? (
    <div
      className="radial-backdrop"
      data-state={phase}
      onPointerMove={handleOverlayPointerMove}
      onMouseMove={handleOverlayMouseMove}
      onClick={handleOverlayClick}
    >
      <div
        className="radial-popover"
        data-state={phase}
        role="dialog"
        aria-modal="true"
        aria-label={`Choisir ${label.toLowerCase()}`}
      >
        <div
          ref={orbitRef}
          className="radial-orbit"
          role="radiogroup"
          aria-label={label}
          data-tracking={isTracking ? '1' : '0'}
          style={{
            width: `${orbitSize}px`,
            height: `${orbitSize}px`,
            ['--active-hue' as string]: previewMeta.hue,
          }}
        >
          <span className="radial-ring-outer" aria-hidden="true" />
          <span
            className="radial-needle"
            aria-hidden="true"
            style={{ transform: `rotate(${needleDeg}deg)` }}
          />
          <div className="radial-core" aria-hidden="true">
            <span className="radial-core-icon" key={previewOpt.value}>
              <MatiereIcon value={previewOpt.value} size={compact ? 26 : 30} neon />
            </span>
            <span className="radial-core-label">{previewMeta.shortLabel}</span>
          </div>

          {list.map((opt, idx) => {
            const angleDeg = -90 + idx * stepDeg;
            const angleRad = (angleDeg * Math.PI) / 180;
            const left = 50 + Math.cos(angleRad) * radiusPct;
            const top = 50 + Math.sin(angleRad) * radiusPct;
            const isSelected = opt.value === value;
            const isPreview = idx === previewIdx;
            const meta = getMatiereMeta(opt.value);
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={isSelected}
                aria-label={opt.label}
                title={opt.label}
                className="radial-node"
                data-active={isPreview ? '1' : '0'}
                data-selected={isSelected ? '1' : '0'}
                style={{
                  left: `${left.toFixed(2)}%`,
                  top: `${top.toFixed(2)}%`,
                  ['--node-hue' as string]: meta.hue,
                  ['--stagger' as string]: `${idx * 22}ms`,
                }}
                onMouseEnter={() => {
                  if (lastPointerTypeRef.current === 'touch') return;
                  setIsTracking(false);
                  setHasAimed(true);
                  setPreviewIdx(idx);
                  const nextAngle = unwrapAngle(needleRef.current, angleDeg);
                  needleRef.current = nextAngle;
                  setNeedleDeg(nextAngle);
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  commitIdx(idx, openedByKeyboardRef.current);
                }}
              >
                <MatiereIcon value={opt.value} size={compact ? 18 : 20} neon={isPreview} />
              </button>
            );
          })}
        </div>

        <div className="radial-hud-caption" style={{ ['--active-hue' as string]: previewMeta.hue }}>
          <strong>{previewOpt.label}</strong>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <div className={compact ? 'radial-picker is-compact' : 'radial-picker'} data-ui="radial-picker">
      {!hideLabel && <span className="radial-picker-label">{label}</span>}
      <button
        ref={triggerRef}
        type="button"
        data-ui="radial-trigger"
        className="radial-trigger"
        data-open={phase === 'open' ? '1' : '0'}
        aria-haspopup="dialog"
        aria-expanded={phase === 'open'}
        aria-label={`${label} : ${activeOpt.label}`}
        style={{ ['--node-hue' as string]: activeMeta.hue }}
        onClick={handleTriggerClick}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className="radial-trigger-badge" aria-hidden="true">
          <MatiereIcon value={activeOpt.value} size={compact ? 18 : 20} neon />
        </span>
        <span className="radial-trigger-text">
          <strong>{activeOpt.label}</strong>
        </span>
        <CaretRight weight="fill" size={14} aria-hidden="true" className="radial-trigger-caret" />
      </button>

      {overlay && typeof document !== 'undefined' ? createPortal(overlay, document.body) : overlay}
    </div>
  );
}
