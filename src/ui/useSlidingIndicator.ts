import { useCallback, useEffect, useLayoutEffect, useState, type RefObject } from 'react';

export type PillRect = {
  x: number;
  y: number;
  w: number;
  h: number;
  ready: boolean;
  animate: boolean;
};

const EMPTY_PILL: PillRect = { x: 0, y: 0, w: 0, h: 0, ready: false, animate: false };

/**
 * Mesure et anime une pastille glissante (transform: translate3d) derrière l'élément cible.
 * Fonctionne aussi bien en ligne simple qu'en flex-wrap (supporte x, y, width et height).
 */
export function useSlidingIndicator<K extends string | number>(
  containerRef: RefObject<HTMLElement | null>,
  itemRefs: RefObject<Partial<Record<K, HTMLElement | null>>>,
  targetKey: K | null,
  deps: readonly unknown[] = [],
) {
  const [pill, setPill] = useState<PillRect>(EMPTY_PILL);

  const measure = useCallback(() => {
    const container = containerRef.current;
    const el = targetKey === null ? null : itemRefs.current?.[targetKey];
    if (!container || !el) return;
    const cRect = container.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    const hasRect = eRect.width > 0 && cRect.width > 0;
    const offsetW = el.offsetWidth;
    const offsetH = el.offsetHeight;
    if (!hasRect && offsetW <= 0) return;

    const x = hasRect
      ? Math.round((eRect.left - cRect.left + container.scrollLeft - container.clientLeft) * 10) / 10
      : el.offsetLeft;
    const y = hasRect
      ? Math.round((eRect.top - cRect.top + container.scrollTop - container.clientTop) * 10) / 10
      : el.offsetTop;
    const w = hasRect ? Math.round(eRect.width * 10) / 10 : offsetW;
    const h = hasRect ? Math.round(eRect.height * 10) / 10 : offsetH;

    setPill((prev) => {
      if (prev.ready && prev.x === x && prev.y === y && prev.w === w && prev.h === h) return prev;
      return { x, y, w, h, ready: true, animate: prev.ready };
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [containerRef, itemRefs, targetKey]);

  useLayoutEffect(() => {
    measure();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measure, ...deps]);

  useEffect(() => {
    if (!pill.ready || pill.animate) return;
    const id = requestAnimationFrame(() => {
      setPill((prev) => (prev.ready ? { ...prev, animate: true } : prev));
    });
    return () => cancelAnimationFrame(id);
  }, [pill.ready, pill.animate]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const onResize = () => measure();
    window.addEventListener('resize', onResize);
    window.addEventListener('sequentia-fonts-changed', onResize);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(onResize);
      ro.observe(container);
    }
    const fontSet = typeof document !== 'undefined' ? document.fonts : undefined;
    fontSet?.addEventListener?.('loadingdone', onResize);
    void fontSet?.ready?.then(onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('sequentia-fonts-changed', onResize);
      fontSet?.removeEventListener?.('loadingdone', onResize);
      ro?.disconnect();
    };
  }, [containerRef, measure]);

  return { pill, measure };
}
