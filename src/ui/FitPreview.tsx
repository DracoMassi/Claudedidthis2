import { useEffect, useRef, useState, type RefObject } from 'react';

/** Échelle d'affichage : la page entière tient dans la largeur disponible (jamais agrandie, jamais sous `min`). */
export function fitScale(available: number, natural: number, min = 0.2): number {
  if (!(natural > 0) || !(available > 0)) return 1;
  return Math.min(1, Math.max(min, available / natural));
}

const KEY = 'sequentia.fit';
const lire = () => { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } };

/**
 * Aperçu des fiches mis à l'échelle de l'écran : plus de coin de page à faire défiler sur iPad.
 * L'échelle ne touche que l'affichage : les exports PNG et PDF sont refaits à taille réelle hors écran.
 * `innerRef` désigne l'élément dans lequel `renderFiche` dessine les pages.
 */
export default function FitPreview({
  innerRef,
  fitToViewportHeight = false,
}: {
  innerRef: RefObject<HTMLDivElement>;
  fitToViewportHeight?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(lire);
  const [dim, setDim] = useState({ k: 1, w: 0, h: 0 });

  useEffect(() => {
    const b = box.current, inner = innerRef.current;
    if (!b || !inner) return;
    const measure = () => {
      const w = inner.scrollWidth;
      const h = inner.scrollHeight;
      let k = fit ? fitScale(b.clientWidth, w, 0.12) : 1;
      if (fit && fitToViewportHeight && h > 0 && typeof window !== 'undefined' && window.innerHeight > 0) {
        const maxH = Math.max(320, window.innerHeight - 210);
        k = Math.min(k, Math.max(0.12, Math.min(1, maxH / h)));
      }
      setDim((d) => (d.k === k && d.w === w && d.h === h ? d : { k, w, h }));
    };
    measure();
    window.addEventListener('resize', measure);
    const mo = typeof MutationObserver !== 'undefined' ? new MutationObserver(measure) : null;
    mo?.observe(inner, { childList: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(b);
    ro?.observe(inner);
    return () => {
      window.removeEventListener('resize', measure);
      mo?.disconnect();
      ro?.disconnect();
    };
  }, [fit, fitToViewportHeight, innerRef]);

  const toggle = (v: boolean) => { setFit(v); try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* stockage indisponible */ } };
  const scaledW = dim.w > 0 ? Math.ceil(dim.w * dim.k) : undefined;
  const scaledH = dim.h > 0 ? Math.ceil(dim.h * dim.k) : undefined;

  return (
    <div className="previewbox">
      <div className="fit-toolbar">
        <button type="button" className="btn ghost" aria-pressed={fit} onClick={() => toggle(true)}>Ajuster à l’écran</button>
        <button type="button" className="btn ghost" aria-pressed={!fit} onClick={() => toggle(false)}>100 %</button>
        {fit && <small className="muted">{Math.round(dim.k * 100)} %</small>}
      </div>
      <div ref={box} className="fit-box" data-fit={fit ? '1' : '0'} style={fit ? { height: scaledH, overflow: 'hidden' } : { overflow: 'auto' }}>
        <div style={fit && scaledW ? { width: scaledW, height: scaledH, marginInline: 'auto', overflow: 'hidden' } : undefined}>
          <div ref={innerRef} className="fit-inner print-area export-root" style={{ transform: fit ? `scale(${dim.k})` : undefined, transformOrigin: 'top left', width: 'max-content' }} />
        </div>
      </div>
    </div>
  );
}
