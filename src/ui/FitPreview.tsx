import { useEffect, useRef, useState, type RefObject } from 'react';

/** Échelle d'affichage : la page entière tient dans la largeur disponible (jamais agrandie, jamais sous 20 %). */
export function fitScale(available: number, natural: number): number {
  if (!(natural > 0) || !(available > 0)) return 1;
  return Math.min(1, Math.max(0.2, available / natural));
}

const KEY = 'sequentia.fit';
const lire = () => { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } };

/**
 * Aperçu des fiches mis à l'échelle de l'écran : plus de coin de page à faire défiler sur iPad.
 * L'échelle ne touche que l'affichage : les exports PNG et PDF sont refaits à taille réelle hors écran.
 * `innerRef` désigne l'élément dans lequel `renderFiche` dessine les pages.
 */
export default function FitPreview({ innerRef }: { innerRef: RefObject<HTMLDivElement> }) {
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(lire);
  const [dim, setDim] = useState({ k: 1, h: 0 });

  useEffect(() => {
    const b = box.current, inner = innerRef.current;
    if (!b || !inner) return;
    const measure = () => {
      const k = fit ? fitScale(b.clientWidth, inner.scrollWidth) : 1;
      setDim((d) => (d.k === k && d.h === inner.scrollHeight ? d : { k, h: inner.scrollHeight }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') { window.addEventListener('resize', measure); return () => window.removeEventListener('resize', measure); }
    const ro = new ResizeObserver(measure);
    ro.observe(b); ro.observe(inner);
    return () => ro.disconnect();
  }, [fit, innerRef]);

  const toggle = (v: boolean) => { setFit(v); try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* stockage indisponible */ } };
  return (
    <div className="previewbox">
      <div className="fit-toolbar">
        <button className="btn ghost" aria-pressed={fit} onClick={() => toggle(true)}>Ajuster à l’écran</button>
        <button className="btn ghost" aria-pressed={!fit} onClick={() => toggle(false)}>100 %</button>
        {fit && <small className="muted">{Math.round(dim.k * 100)} %</small>}
      </div>
      <div ref={box} className="fit-box" style={fit ? { height: Math.ceil(dim.h * dim.k), overflow: 'hidden' } : { overflow: 'auto' }}>
        <div ref={innerRef} className="fit-inner print-area export-root" style={{ transform: fit ? `scale(${dim.k})` : undefined, transformOrigin: 'top left', width: 'max-content' }} />
      </div>
    </div>
  );
}
