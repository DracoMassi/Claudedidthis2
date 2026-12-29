import { useEffect, useMemo, useRef, useState } from 'react';
import type { LibraryItem } from '../../lib/library/index';
import type { KnowledgeEdge, KnowledgeGraph, KnowledgeNode } from '../../lib/library/knowledgeGraph';
import { ArrowCounterClockwise, ArrowRight, getMatiereMeta } from '../icons';

type Props = {
  graph: KnowledgeGraph;
  activePath: string | null;
  onOpenItem: (item: LibraryItem) => void;
};

type ViewTransform = { x: number; y: number; k: number };

const EDGE_LABELS: Record<KnowledgeEdge['kind'], string> = {
  explicit: 'Lien direct',
  notion: 'Notions communes',
  theme: 'Même thème',
};

function shortLabel(title: string, max = 22): string {
  const t = title.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1).trimEnd()}…`;
}

export default function LibraryGraphView({ graph, activePath, onOpenItem }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [positions, setPositions] = useState<Map<string, { x: number; y: number }>>(() => new Map());
  const [view, setView] = useState<ViewTransform>({ x: 0, y: 0, k: 1 });
  const [focusedId, setFocusedId] = useState<string | null>(activePath);
  const [onlyLinked, setOnlyLinked] = useState(false);

  const dragRef = useRef<
    | { mode: 'node'; id: string; startClientX: number; startClientY: number; startX: number; startY: number; moved: boolean }
    | { mode: 'pan'; startClientX: number; startClientY: number; startX: number; startY: number }
    | null
  >(null);

  useEffect(() => {
    setPositions(new Map(graph.nodes.map((n) => [n.id, { x: n.x, y: n.y }])));
  }, [graph]);

  useEffect(() => {
    if (activePath && graph.nodes.some((n) => n.id === activePath)) {
      setFocusedId(activePath);
    }
  }, [activePath, graph.nodes]);

  const nodeMap = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph.nodes]);

  const visibleNodes = useMemo(
    () => (onlyLinked ? graph.nodes.filter((n) => n.degree > 0) : graph.nodes),
    [graph.nodes, onlyLinked],
  );
  const visibleNodeIds = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes]);
  const visibleEdges = useMemo(
    () => graph.edges.filter((e) => visibleNodeIds.has(e.source) && visibleNodeIds.has(e.target)),
    [graph.edges, visibleNodeIds],
  );

  const neighbors = useMemo(() => {
    if (!focusedId) return new Set<string>();
    const s = new Set<string>([focusedId]);
    for (const e of visibleEdges) {
      if (e.source === focusedId) s.add(e.target);
      else if (e.target === focusedId) s.add(e.source);
    }
    return s;
  }, [focusedId, visibleEdges]);

  const focusedNode: KnowledgeNode | null = focusedId ? nodeMap.get(focusedId) ?? null : null;
  const focusedLinks = useMemo(() => {
    if (!focusedNode) return [];
    const list: { other: KnowledgeNode; edge: KnowledgeEdge }[] = [];
    for (const e of visibleEdges) {
      if (e.source === focusedNode.id) {
        const other = nodeMap.get(e.target);
        if (other) list.push({ other, edge: e });
      } else if (e.target === focusedNode.id) {
        const other = nodeMap.get(e.source);
        if (other) list.push({ other, edge: e });
      }
    }
    return list.sort((a, b) => b.edge.weight - a.edge.weight);
  }, [focusedNode, visibleEdges, nodeMap]);

  const presentMatieres = useMemo(
    () => [...new Set(visibleNodes.map((n) => n.matiere))],
    [visibleNodes],
  );

  const clientToSvgDelta = (dx: number, dy: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: dx, y: dy };
    const rect = svg.getBoundingClientRect();
    const scaleX = rect.width ? graph.width / rect.width : 1;
    const scaleY = rect.height ? graph.height / rect.height : 1;
    return { x: (dx * scaleX) / view.k, y: (dy * scaleY) / view.k };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.mode === 'pan') {
      const svg = svgRef.current;
      const rect = svg?.getBoundingClientRect();
      const scaleX = rect?.width ? graph.width / rect.width : 1;
      const scaleY = rect?.height ? graph.height / rect.height : 1;
      setView((prev) => ({
        ...prev,
        x: drag.startX + (e.clientX - drag.startClientX) * scaleX,
        y: drag.startY + (e.clientY - drag.startClientY) * scaleY,
      }));
      return;
    }
    const rawDx = e.clientX - drag.startClientX;
    const rawDy = e.clientY - drag.startClientY;
    if (Math.hypot(rawDx, rawDy) > 4) drag.moved = true;
    const delta = clientToSvgDelta(rawDx, rawDy);
    setPositions((prev) => {
      const next = new Map(prev);
      next.set(drag.id, { x: drag.startX + delta.x, y: drag.startY + delta.y });
      return next;
    });
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    setView((prev) => {
      const nextK = Math.max(0.45, Math.min(2.6, prev.k * factor));
      const cx = graph.width / 2;
      const cy = graph.height / 2;
      return {
        k: nextK,
        x: cx - ((cx - prev.x) * nextK) / prev.k,
        y: cy - ((cy - prev.y) * nextK) / prev.k,
      };
    });
  };

  const zoomBy = (factor: number) => {
    setView((prev) => {
      const nextK = Math.max(0.45, Math.min(2.6, prev.k * factor));
      const cx = graph.width / 2;
      const cy = graph.height / 2;
      return {
        k: nextK,
        x: cx - ((cx - prev.x) * nextK) / prev.k,
        y: cy - ((cy - prev.y) * nextK) / prev.k,
      };
    });
  };

  const resetView = () => {
    setView({ x: 0, y: 0, k: 1 });
    setPositions(new Map(graph.nodes.map((n) => [n.id, { x: n.x, y: n.y }])));
  };

  const edgeCount = visibleEdges.length;

  return (
    <div className="lib-graph-shell" data-ui="lib-graph">
      <div className="lib-graph-bar">
        <div className="lib-graph-stats muted tabular">
          <b>{visibleNodes.length}</b> doc{visibleNodes.length > 1 ? 's' : ''}
          <span aria-hidden="true"> · </span>
          <b>{edgeCount}</b> lien{edgeCount > 1 ? 's' : ''}
        </div>
        <div className="lib-graph-controls">
          <button
            type="button"
            className={onlyLinked ? 'btn ghost expert-mini-btn is-active' : 'btn ghost expert-mini-btn'}
            aria-pressed={onlyLinked}
            onClick={() => setOnlyLinked((v) => !v)}
          >
            Liés uniquement
          </button>
          <button type="button" className="btn ghost expert-mini-btn" aria-label="Dézoomer" onClick={() => zoomBy(1 / 1.2)}>
            −
          </button>
          <button type="button" className="btn ghost expert-mini-btn" aria-label="Zoomer" onClick={() => zoomBy(1.2)}>
            +
          </button>
          <button type="button" className="btn ghost expert-mini-btn" aria-label="Recentrer le graphe" onClick={resetView}>
            <ArrowCounterClockwise weight="bold" size={14} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="lib-graph-stage">
        {visibleNodes.length === 0 ? (
          <div className="lib-graph-empty muted">
            Aucun document relié pour ce filtre. Ajoute un second cours ou désactive « Liés uniquement ».
          </div>
        ) : (
          <svg
            ref={svgRef}
            className="lib-graph-svg"
            viewBox={`0 0 ${graph.width} ${graph.height}`}
            role="img"
            aria-label="Graphe des liens entre cours et fiches"
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            onWheel={handleWheel}
            onPointerDown={(e) => {
              if (e.target === e.currentTarget) {
                setFocusedId(null);
                dragRef.current = {
                  mode: 'pan',
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  startX: view.x,
                  startY: view.y,
                };
              }
            }}
          >
            <g transform={`translate(${view.x}, ${view.y}) scale(${view.k})`}>
              {visibleEdges.map((edge) => {
                const p1 = positions.get(edge.source) ?? nodeMap.get(edge.source);
                const p2 = positions.get(edge.target) ?? nodeMap.get(edge.target);
                if (!p1 || !p2) return null;
                const isConnected = focusedId !== null && (edge.source === focusedId || edge.target === focusedId);
                const dimmed = focusedId !== null && !isConnected;
                return (
                  <line
                    key={edge.id}
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    className={`lib-graph-edge is-${edge.kind}${isConnected ? ' is-hi' : ''}${dimmed ? ' is-dim' : ''}`}
                    strokeWidth={edge.kind === 'explicit' ? 2.4 : edge.kind === 'notion' ? 1.7 : 1.2}
                    strokeDasharray={edge.kind === 'theme' ? '5 4' : undefined}
                  />
                );
              })}

              {visibleNodes.map((node) => {
                const pos = positions.get(node.id) ?? { x: node.x, y: node.y };
                const meta = getMatiereMeta(node.matiere);
                const isFocused = focusedId === node.id;
                const isActive = activePath === node.id;
                const dimmed = focusedId !== null && !neighbors.has(node.id);
                const r = node.radius;
                return (
                  <g
                    key={node.id}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    className={`lib-graph-node${isFocused ? ' is-focused' : ''}${isActive ? ' is-active' : ''}${dimmed ? ' is-dim' : ''}`}
                    role="button"
                    tabIndex={0}
                    aria-label={`${node.title} (${node.matiere}, ${node.kind === 'cours' ? 'cours' : 'fiche'})`}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      (e.currentTarget as SVGGElement).setPointerCapture?.(e.pointerId);
                      dragRef.current = {
                        mode: 'node',
                        id: node.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        startX: pos.x,
                        startY: pos.y,
                        moved: false,
                      };
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setFocusedId(node.id);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      onOpenItem(node.item);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        if (isFocused) onOpenItem(node.item);
                        else setFocusedId(node.id);
                      }
                    }}
                  >
                    {(isFocused || isActive) && (
                      <circle r={r + 6} fill="none" stroke={meta.hue} strokeWidth={2} strokeOpacity={0.55} />
                    )}
                    {node.kind === 'cours' ? (
                      <circle
                        r={r}
                        fill={meta.hue}
                        fillOpacity={isFocused ? 0.96 : 0.85}
                        stroke="rgba(255,255,255,0.72)"
                        strokeWidth={1.6}
                      />
                    ) : (
                      <rect
                        x={-r * 0.82}
                        y={-r * 0.82}
                        width={r * 1.64}
                        height={r * 1.64}
                        rx={5}
                        transform="rotate(45)"
                        fill={meta.hue}
                        fillOpacity={isFocused ? 0.96 : 0.78}
                        stroke="rgba(255,255,255,0.72)"
                        strokeWidth={1.5}
                      />
                    )}
                    <text
                      y={r + 15}
                      textAnchor="middle"
                      className="lib-graph-label"
                    >
                      {shortLabel(node.title, 20)}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        )}

        {focusedNode && (
          <aside className="lib-graph-inspector" aria-label="Détails du document sélectionné">
            <div className="lib-graph-insp-head">
              <span
                className="lib-graph-dot"
                style={{ background: getMatiereMeta(focusedNode.matiere).hue }}
                aria-hidden="true"
              />
              <span className="lib-kicker">{focusedNode.matiere}</span>
              <span className="muted" style={{ fontSize: 11.5 }}>
                {focusedNode.kind === 'cours' ? 'Cours' : 'Fiche'}
              </span>
              <button
                type="button"
                className="btn ghost expert-mini-btn"
                style={{ marginLeft: 'auto', padding: '2px 7px' }}
                aria-label="Fermer l’aperçu du nœud"
                onClick={() => setFocusedId(null)}
              >
                ×
              </button>
            </div>
            <b className="lib-graph-insp-title">{focusedNode.title}</b>
            {focusedNode.chapitre && (
              <div className="muted" style={{ fontSize: 12 }}>{focusedNode.chapitre}</div>
            )}
            <button
              type="button"
              className="btn"
              style={{ width: '100%', marginTop: 8, justifyContent: 'center' }}
              onClick={() => onOpenItem(focusedNode.item)}
            >
              <span>Ouvrir</span>
              <ArrowRight weight="bold" size={14} aria-hidden="true" />
            </button>
            {focusedLinks.length > 0 ? (
              <ul className="lib-graph-links">
                {focusedLinks.slice(0, 5).map(({ other, edge }) => (
                  <li key={edge.id}>
                    <button
                      type="button"
                      className="lib-graph-link-btn"
                      onClick={() => setFocusedId(other.id)}
                    >
                      <span className="lib-graph-link-name">{other.title}</span>
                      <span className="lib-graph-link-why">
                        {EDGE_LABELS[edge.kind]}
                        {edge.terms.length > 0 && edge.kind === 'notion' ? ` : ${edge.terms.join(', ')}` : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted" style={{ fontSize: 12, margin: '8px 0 0' }}>
                Aucun lien détecté pour l’instant. Utilise <code className="lib-graph-code">[[slug]]</code> dans un cours pour créer un lien direct.
              </p>
            )}
          </aside>
        )}
      </div>

      <div className="lib-graph-legend">
        <span className="lib-graph-leg-item">
          <span className="lib-graph-swatch is-circle" aria-hidden="true" /> Cours
        </span>
        <span className="lib-graph-leg-item">
          <span className="lib-graph-swatch is-diamond" aria-hidden="true" /> Fiche
        </span>
        <span className="lib-graph-leg-item">
          <span className="lib-graph-line is-explicit" aria-hidden="true" /> Lien direct
        </span>
        <span className="lib-graph-leg-item">
          <span className="lib-graph-line is-notion" aria-hidden="true" /> Notions communes
        </span>
        <span className="lib-graph-leg-item">
          <span className="lib-graph-line is-theme" aria-hidden="true" /> Même thème
        </span>
        {presentMatieres.length > 0 && (
          <span className="lib-graph-matieres">
            {presentMatieres.map((m) => (
              <span key={m} className="lib-graph-leg-item">
                <span className="lib-graph-dot" style={{ background: getMatiereMeta(m).hue }} aria-hidden="true" />
                {getMatiereMeta(m).shortLabel}
              </span>
            ))}
          </span>
        )}
      </div>
    </div>
  );
}
