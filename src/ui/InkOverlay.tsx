import getStroke from 'perfect-freehand';
import { useEffect, useRef, useState } from 'react';
import { ArrowCounterClockwise, PenNib, Trash } from './icons';

export type InkTool = 'pen' | 'highlighter' | 'eraser';

export type InkStroke = {
  id: string;
  tool: Exclude<InkTool, 'eraser'>;
  color: string;
  size: number;
  points: [number, number, number][];
};

const STORAGE_PREFIX = 'sequentia.ink.';

function loadStrokes(storageKey: string): InkStroke[] {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${storageKey}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as InkStroke[]) : [];
  } catch {
    return [];
  }
}

function saveStrokes(storageKey: string, strokes: InkStroke[]): void {
  try {
    if (strokes.length === 0) localStorage.removeItem(`${STORAGE_PREFIX}${storageKey}`);
    else localStorage.setItem(`${STORAGE_PREFIX}${storageKey}`, JSON.stringify(strokes));
  } catch {
    // Quota localStorage plein : on garde en mémoire pour la session
  }
}

/** Convertit un contour `perfect-freehand` en chemin SVG lissé (quadratique fermée). */
export function getSvgPathFromStroke(points: number[][]): string {
  if (!points.length) return '';
  const d = points.reduce<(string | number)[]>(
    (acc, [x0, y0], i, arr) => {
      const [x1, y1] = arr[(i + 1) % arr.length];
      acc.push(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
      return acc;
    },
    ['M', ...points[0], 'Q'],
  );
  d.push('Z');
  return d.join(' ');
}

export function strokeToSvgPath(stroke: InkStroke): string {
  const isHi = stroke.tool === 'highlighter';
  const outline = getStroke(stroke.points, {
    size: stroke.size,
    thinning: isHi ? 0.05 : 0.45,
    smoothing: 0.55,
    streamline: 0.5,
  });
  return getSvgPathFromStroke(outline);
}

const COLORS = ['#DD0033', '#2563EB', '#0F172A', '#EAB308'];

export function InkToolbar({
  tool,
  color,
  count,
  onTool,
  onColor,
  onUndo,
  onClear,
}: {
  tool: InkTool;
  color: string;
  count: number;
  onTool: (t: InkTool) => void;
  onColor: (c: string) => void;
  onUndo: () => void;
  onClear: () => void;
}) {
  return (
    <div className="ink-toolbar" role="toolbar" aria-label="Outils d’annotation manuscrite">
      <button
        type="button"
        className={`btn ghost expert-mini-btn${tool === 'pen' ? ' is-active' : ''}`}
        aria-pressed={tool === 'pen'}
        onClick={() => onTool('pen')}
      >
        <PenNib weight="fill" size={13} aria-hidden="true" />
        <span>Stylo</span>
      </button>
      <button
        type="button"
        className={`btn ghost expert-mini-btn${tool === 'highlighter' ? ' is-active' : ''}`}
        aria-pressed={tool === 'highlighter'}
        onClick={() => onTool('highlighter')}
      >
        Surligner
      </button>
      <button
        type="button"
        className={`btn ghost expert-mini-btn${tool === 'eraser' ? ' is-active' : ''}`}
        aria-pressed={tool === 'eraser'}
        onClick={() => onTool('eraser')}
      >
        Gomme
      </button>
      <span className="ink-colors" role="group" aria-label="Couleur de trait">
        {COLORS.map((c) => (
          <button
            key={c}
            type="button"
            className={`ink-color-dot${color === c ? ' is-active' : ''}`}
            style={{ background: c }}
            aria-label={`Couleur ${c}`}
            aria-pressed={color === c}
            onClick={() => onColor(c)}
          />
        ))}
      </span>
      <button type="button" className="btn ghost expert-mini-btn" disabled={count === 0} onClick={onUndo} aria-label="Annuler le dernier trait">
        <ArrowCounterClockwise weight="bold" size={13} aria-hidden="true" />
      </button>
      <button type="button" className="btn ghost expert-mini-btn" disabled={count === 0} onClick={onClear} aria-label="Effacer les annotations">
        <Trash weight="regular" size={13} aria-hidden="true" />
      </button>
    </div>
  );
}

export function useInkAnnotations(storageKey: string) {
  const [strokes, setStrokes] = useState<InkStroke[]>(() => loadStrokes(storageKey));
  const [tool, setTool] = useState<InkTool>('pen');
  const [color, setColor] = useState('#DD0033');

  useEffect(() => {
    setStrokes(loadStrokes(storageKey));
  }, [storageKey]);

  useEffect(() => {
    saveStrokes(storageKey, strokes);
  }, [storageKey, strokes]);

  return {
    strokes,
    setStrokes,
    tool,
    setTool,
    color,
    setColor,
    undo: () => setStrokes((prev) => prev.slice(0, -1)),
    clear: () => setStrokes([]),
  };
}

export function InkCanvasLayer({
  active,
  tool,
  color,
  strokes,
  setStrokes,
}: {
  active: boolean;
  tool: InkTool;
  color: string;
  strokes: InkStroke[];
  setStrokes: React.Dispatch<React.SetStateAction<InkStroke[]>>;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [draft, setDraft] = useState<InkStroke | null>(null);

  const toLocalPoint = (e: React.PointerEvent<SVGSVGElement>): [number, number, number] => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return [e.clientX, e.clientY, e.pressure || 0.5];
    return [e.clientX - rect.left, e.clientY - rect.top, e.pressure > 0 ? e.pressure : 0.5];
  };

  const eraseNear = (x: number, y: number) => {
    setStrokes((prev) =>
      prev.filter((s) => !s.points.some(([px, py]) => Math.hypot(px - x, py - y) < Math.max(18, s.size * 1.4))),
    );
  };

  return (
    <svg
      ref={svgRef}
      className={`ink-layer${active ? ' is-drawing' : ''}`}
      data-tool={tool}
      aria-hidden={!active}
      onPointerDown={(e) => {
        if (!active) return;
        e.preventDefault();
        (e.currentTarget as SVGSVGElement).setPointerCapture?.(e.pointerId);
        const pt = toLocalPoint(e);
        if (tool === 'eraser') {
          eraseNear(pt[0], pt[1]);
          return;
        }
        setDraft({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          tool,
          color: tool === 'highlighter' && color === '#0F172A' ? '#EAB308' : color,
          size: tool === 'highlighter' ? 18 : 4,
          points: [pt],
        });
      }}
      onPointerMove={(e) => {
        if (!active || e.buttons === 0) return;
        const pt = toLocalPoint(e);
        if (tool === 'eraser') {
          eraseNear(pt[0], pt[1]);
          return;
        }
        setDraft((prev) => (prev ? { ...prev, points: [...prev.points, pt] } : prev));
      }}
      onPointerUp={() => {
        if (draft) {
          setStrokes((prev) => [...prev, draft]);
          setDraft(null);
        }
      }}
      onPointerCancel={() => setDraft(null)}
    >
      {strokes.map((s) => (
        <path
          key={s.id}
          d={strokeToSvgPath(s)}
          fill={s.color}
          fillOpacity={s.tool === 'highlighter' ? 0.34 : 0.92}
        />
      ))}
      {draft && (
        <path
          d={strokeToSvgPath(draft)}
          fill={draft.color}
          fillOpacity={draft.tool === 'highlighter' ? 0.34 : 0.92}
        />
      )}
    </svg>
  );
}
