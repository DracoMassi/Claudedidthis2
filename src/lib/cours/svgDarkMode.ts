/**
 * Adaptation non destructive des SVG intégrés (schémas IA, ` ```svg `, `:::figure`)
 * au mode sombre de Séquentia.
 *
 * Ne modifie jamais les attributs `fill`, `stroke` ou `style` d'origine : pose uniquement
 * des attributs `data-seq-*` exploités en CSS sous `:root[data-mode="dark"]`.
 * Le mode clair et les exports PDF/impression conservent ainsi exactement les couleurs source.
 */

type Rgb = { r: number; g: number; b: number; a: number };

type FillTone =
  | 'paper'
  | 'ink'
  | 'muted'
  | 'tone-blue'
  | 'tone-red'
  | 'tone-green'
  | 'tone-amber'
  | 'tone-violet'
  | 'tone-cyan';

type StrokeTone =
  | 'paper'
  | 'hair'
  | 'ink'
  | 'muted'
  | 'tone-blue'
  | 'tone-red'
  | 'tone-green'
  | 'tone-amber'
  | 'tone-violet'
  | 'tone-cyan';

const NAMED_COLORS: Record<string, string> = {
  black: '#000000',
  white: '#ffffff',
  gray: '#808080',
  grey: '#808080',
  dimgray: '#696969',
  dimgrey: '#696969',
  darkgray: '#a9a9a9',
  darkgrey: '#a9a9a9',
  lightgray: '#d3d3d3',
  lightgrey: '#d3d3d3',
  silver: '#c0c0c0',
  gainsboro: '#dcdcdc',
  whitesmoke: '#f5f5f5',
  ghostwhite: '#f8f8ff',
  snow: '#fffafa',
  ivory: '#fffff0',
  slategray: '#708090',
  slategrey: '#708090',
  darkslategray: '#2f4f4f',
  darkslategrey: '#2f4f4f',
  lightslategray: '#778899',
  lightslategrey: '#778899',
  charcoal: '#36454f',
  navy: '#000080',
  darkblue: '#00008b',
  mediumblue: '#0000cd',
  blue: '#0000ff',
  royalblue: '#4169e1',
  steelblue: '#4682b4',
  darkred: '#8b0000',
  firebrick: '#b22222',
  crimson: '#dc143c',
  red: '#ff0000',
  maroon: '#800000',
  darkgreen: '#006400',
  forestgreen: '#228b22',
  green: '#008000',
  seagreen: '#2e8b57',
  olive: '#808000',
  purple: '#800080',
  indigo: '#4b0082',
  darkviolet: '#9400d3',
  darkmagenta: '#8b008b',
  brown: '#a52a2a',
  saddlebrown: '#8b4513',
  sienna: '#a0522d',
  chocolate: '#d2691e',
  darkorange: '#ff8c00',
  orange: '#ffa500',
  gold: '#ffd700',
  teal: '#008080',
  darkcyan: '#008b8b',
  cyan: '#00ffff',
};

const SKIP_SUBTREE_TAGS = new Set(['clippath', 'mask', 'title', 'desc', 'metadata']);
const DEFAULT_BLACK_FILL_TAGS = new Set(['text', 'tspan', 'circle', 'ellipse', 'rect', 'polygon', 'path']);

function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance({ r, g, b }: Rgb): number {
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

function rgbChromaAndHue({ r, g, b }: Rgb): { chroma: number; hue: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const chroma = max - min;
  if (chroma === 0) return { chroma: 0, hue: 0 };
  let hue = 0;
  if (max === rn) hue = ((gn - bn) / chroma) % 6;
  else if (max === gn) hue = (bn - rn) / chroma + 2;
  else hue = (rn - gn) / chroma + 4;
  hue *= 60;
  if (hue < 0) hue += 360;
  return { chroma, hue };
}

function classifyHue(hue: number): 'red' | 'amber' | 'green' | 'cyan' | 'blue' | 'violet' {
  if (hue < 22 || hue >= 335) return 'red';
  if (hue < 68) return 'amber';
  if (hue < 165) return 'green';
  if (hue < 205) return 'cyan';
  if (hue < 262) return 'blue';
  return 'violet';
}

function parseColorChannel(raw: string): number | null {
  const s = raw.trim();
  if (s.endsWith('%')) {
    const p = Number(s.slice(0, -1));
    if (!Number.isFinite(p)) return null;
    return Math.max(0, Math.min(255, Math.round((p / 100) * 255)));
  }
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(255, Math.round(n)));
}

function parseAlpha(raw: string | undefined): number {
  if (!raw) return 1;
  const s = raw.trim();
  if (s.endsWith('%')) {
    const p = Number(s.slice(0, -1));
    return Number.isFinite(p) ? Math.max(0, Math.min(1, p / 100)) : 1;
  }
  const n = Number(s);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 1;
}

export function parseSvgColor(raw: string | null | undefined): Rgb | null {
  if (!raw) return null;
  const val = raw.trim().toLowerCase();
  if (!val || val === 'none' || val === 'transparent' || val === 'currentcolor' || val === 'inherit' || val.startsWith('url(')) {
    return null;
  }

  const hex = val.startsWith('#') ? val : NAMED_COLORS[val];
  if (hex) {
    const h = hex.slice(1);
    if (h.length === 3 || h.length === 4) {
      const r = parseInt(h[0] + h[0], 16);
      const g = parseInt(h[1] + h[1], 16);
      const b = parseInt(h[2] + h[2], 16);
      const a = h.length === 4 ? parseInt(h[3] + h[3], 16) / 255 : 1;
      if ([r, g, b].every(Number.isFinite)) return { r, g, b, a };
    } else if (h.length === 6 || h.length === 8) {
      const r = parseInt(h.slice(0, 2), 16);
      const g = parseInt(h.slice(2, 4), 16);
      const b = parseInt(h.slice(4, 6), 16);
      const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
      if ([r, g, b].every(Number.isFinite)) return { r, g, b, a };
    }
    return null;
  }

  const rgbMatch = val.match(/^rgba?\(\s*([^)]+)\s*\)$/);
  if (rgbMatch) {
    const body = rgbMatch[1].replace(/\s*\/\s*/, ',');
    const parts = body.includes(',') ? body.split(',') : body.trim().split(/\s+/);
    if (parts.length < 3) return null;
    const r = parseColorChannel(parts[0]);
    const g = parseColorChannel(parts[1]);
    const b = parseColorChannel(parts[2]);
    if (r === null || g === null || b === null) return null;
    const a = parseAlpha(parts[3]);
    return { r, g, b, a };
  }

  return null;
}

function readInlineStyleProp(el: Element, prop: string): string | null {
  const style = el.getAttribute('style');
  if (!style) return null;
  const re = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i');
  const m = style.match(re);
  return m ? m[1].trim() : null;
}

function getEffectivePaintValue(el: Element, prop: 'fill' | 'stroke'): string | null {
  const inline = readInlineStyleProp(el, prop);
  if (inline !== null) return inline;
  const attr = el.getAttribute(prop);
  return attr !== null ? attr.trim() : null;
}

function classifyFillTone(rgb: Rgb, isTextNode = false): FillTone | null {
  if (rgb.a < 0.08) return null;
  const lum = relativeLuminance(rgb);
  const { chroma, hue } = rgbChromaAndHue(rgb);

  if (!isTextNode && chroma < 0.12 && lum > 0.58) return 'paper';
  if (isTextNode && chroma < 0.12 && lum > 0.58) return null;
  if (chroma < 0.2 && lum < 0.075) return 'ink';
  if (chroma < 0.2 && lum >= 0.075 && lum < 0.5) return 'muted';
  if (chroma >= 0.2 && lum < 0.36) return `tone-${classifyHue(hue)}`;
  return null;
}

function classifyStrokeTone(rgb: Rgb): StrokeTone | null {
  if (rgb.a < 0.08) return null;
  const lum = relativeLuminance(rgb);
  const { chroma, hue } = rgbChromaAndHue(rgb);

  if (chroma < 0.09 && lum > 0.9) return 'paper';
  if (chroma < 0.1 && lum >= 0.55 && lum <= 0.9) return 'hair';
  if (chroma < 0.2 && lum < 0.075) return 'ink';
  if (chroma < 0.2 && lum >= 0.075 && lum < 0.55) return 'muted';
  if (chroma >= 0.2 && lum < 0.36) return `tone-${classifyHue(hue)}`;
  return null;
}

/**
 * Parcourt les `<svg>` génériques (hors `seq-graph`, `seq-smiles`, `seq-chrono`, `seq-bode`, `seq-bloc`, `seq-liaison`) dans `container`
 * et pose `data-seq-fill`, `data-seq-stroke` et `data-seq-text-halo` pour garantir la lisibilité
 * en mode sombre sans altérer les attributs de couleur d'origine.
 */
export function annotateSvgDarkTone(container: ParentNode): void {
  const svgs = container.querySelectorAll('svg');
  svgs.forEach((svg) => {
    if (
      svg.classList.contains('seq-graph') ||
      svg.classList.contains('seq-smiles') ||
      svg.classList.contains('seq-chrono') ||
      svg.classList.contains('seq-bode') ||
      svg.classList.contains('seq-bloc') ||
      svg.classList.contains('seq-liaison')
    ) {
      return;
    }

    const walk = (el: Element, hasAncestorFill: boolean) => {
      const tag = el.localName.toLowerCase();
      if (SKIP_SUBTREE_TAGS.has(tag)) return;

      const isTextNode = tag === 'text' || tag === 'tspan';
      const rawFill = getEffectivePaintValue(el, 'fill');
      let hasExplicitFillHere = false;

      if (rawFill !== null) {
        hasExplicitFillHere = true;
        const rgb = parseSvgColor(rawFill);
        if (rgb) {
          const tone = classifyFillTone(rgb, isTextNode);
          if (tone) el.setAttribute('data-seq-fill', tone);
        }
      } else if (!hasAncestorFill && DEFAULT_BLACK_FILL_TAGS.has(tag)) {
        // En SVG, l'absence de `fill` implique noir (#000) : invisible sur fond sombre.
        el.setAttribute('data-seq-fill', 'ink');
      }

      const rawStroke = getEffectivePaintValue(el, 'stroke');
      if (rawStroke !== null && !isTextNode) {
        const rgb = parseSvgColor(rawStroke);
        if (rgb) {
          const tone = classifyStrokeTone(rgb);
          if (tone) el.setAttribute('data-seq-stroke', tone);
        }
      }

      const nextHasAncestorFill = hasAncestorFill || hasExplicitFillHere;
      for (const child of el.children) {
        walk(child, nextHasAncestorFill);
      }
    };

    walk(svg, false);
    tightenSvgViewBox(svg);
  });
}

/**
 * Recadre automatiquement un `viewBox` excessivement vide sur les schémas générés
 * (sans jamais rogner les tracés ni modifier les SVG sans boîte mesurable).
 */
export function tightenSvgViewBox(svg: SVGSVGElement): void {
  const rawVb = svg.getAttribute('viewBox');
  if (!rawVb) return;
  const parts = rawVb.trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || !parts.every(Number.isFinite) || parts[2] <= 0 || parts[3] <= 0) return;
  const [vx, vy, vw, vh] = parts;
  if (typeof svg.getBBox !== 'function') return;

  let bb: DOMRect;
  try {
    bb = svg.getBBox();
  } catch {
    return;
  }
  if (!bb || !Number.isFinite(bb.width) || !Number.isFinite(bb.height) || bb.width < 20 || bb.height < 20) return;

  const pad = 28;
  const nextX = bb.x - pad;
  const nextY = bb.y - pad;
  const nextW = bb.width + pad * 2;
  const nextH = bb.height + pad * 2;

  // Ne recadre que s'il y a vraiment un excès d'espace vide (> 18% d'aire en trop) ou un léger débordement.
  const areaRatio = (nextW * nextH) / (vw * vh);
  const overflows = bb.x < vx || bb.y < vy || bb.x + bb.width > vx + vw || bb.y + bb.height > vy + vh;
  if (!overflows && areaRatio > 0.82) return;
  const maxScale = overflows ? 1.85 : 1.5;
  if (areaRatio < 0.08 || nextW > vw * maxScale || nextH > vh * maxScale) return;

  const f = (n: number) => Math.round(n * 10) / 10;
  svg.setAttribute('viewBox', `${f(nextX)} ${f(nextY)} ${f(nextW)} ${f(nextH)}`);
}

