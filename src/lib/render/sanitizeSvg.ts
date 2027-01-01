const BAD_TAGS = new Set([
  'script',
  'foreignobject',
  'iframe',
  'object',
  'embed',
  'link',
  'style',
  'audio',
  'video',
  'animate',
  'animatemotion',
  'animatetransform',
  'set',
  'mpath',
  'discard',
  'base',
  'meta',
]);

const URL_ATTRS = new Set(['href', 'xlink:href', 'src', 'action', 'formaction', 'poster', 'data']);
const RASTER_DATA_URL_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=]+$/i;
const SAFE_FRAGMENT_RE = /^#[a-zA-Z_][\w:.-]*$/;

function normalizeUriCheck(value: string): string {
  // Retire les caractères de contrôle et espaces ASCII qui contournent les regex naïves (ex. "java\tscript:")
  return value.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
}

function isDangerousCssStyle(value: string): boolean {
  const normalized = value
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\\([0-9a-f]{1,6}\s?|.)/gi, '$1')
    .replace(/[\u0000-\u0020]+/g, '')
    .toLowerCase();
  return /url\s*\(|expression\s*\(|@import|behavior\s*:|-moz-binding|javascript:|vbscript:|data:/i.test(normalized);
}

const SAFE_SVG_STYLE_PROPS = new Set([
  'fill',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-opacity',
  'opacity',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'text-anchor',
  'dominant-baseline',
  'marker-end',
  'marker-start',
  'marker-mid',
]);
const SAFE_FRAGMENT_URL_RE = /^url\(\s*['"]?(#[a-zA-Z_][\w:.-]*)['"]?\s*\)$/i;
const SUB_MAP: Record<string, string> = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉', '+': '₊', '-': '₋', i: 'ᵢ', j: 'ⱼ', n: 'ₙ', k: 'ₖ', x: 'ₓ', y: 'ᵧ', K: 'ₖ', D: 'ᴅ', L: 'ʟ' };
const SUP_MAP: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', n: 'ⁿ' };

function isSafeSvgPropValue(prop: string, val: string): boolean {
  const v = val.trim();
  if (!v) return false;
  if (/expression\s*\(|@import|behavior\s*:|-moz-binding|javascript:|vbscript:|data:/i.test(v)) return false;
  if (/url\s*\(/i.test(v)) {
    return (
      (prop === 'marker-end' || prop === 'marker-start' || prop === 'marker-mid' || prop === 'fill' || prop === 'stroke') &&
      SAFE_FRAGMENT_URL_RE.test(v)
    );
  }
  return true;
}

/** Convertit les règles CSS simples (`.cls` ou balise `text`) issues de `<style>` en attributs SVG sûrs. */
function inlineSimpleSvgStyles(root: Element): void {
  const styles = [...root.getElementsByTagName('style')];
  if (!styles.length) return;
  for (const styleEl of styles) {
    const css = (styleEl.textContent ?? '').replace(/\/\*[\s\S]*?\*\//g, '');
    const ruleRe = /([^{}]+)\{([^{}]+)\}/g;
    let m: RegExpExecArray | null;
    while ((m = ruleRe.exec(css)) !== null) {
      const selectors = m[1].split(',').map((s) => s.trim()).filter((s) => /^(?:\.[a-zA-Z_][\w-]*|[a-zA-Z][a-zA-Z0-9-]*)$/.test(s));
      if (!selectors.length) continue;
      const decls: [string, string][] = [];
      for (const raw of m[2].split(';')) {
        const idx = raw.indexOf(':');
        if (idx <= 0) continue;
        const prop = raw.slice(0, idx).trim().toLowerCase();
        const val = raw.slice(idx + 1).trim();
        if (SAFE_SVG_STYLE_PROPS.has(prop) && isSafeSvgPropValue(prop, val)) {
          decls.push([prop, val]);
        }
      }
      if (!decls.length) continue;
      for (const sel of selectors) {
        let targets: Element[] = [];
        try {
          targets = [...root.querySelectorAll(sel)];
        } catch {
          continue;
        }
        for (const t of targets) {
          for (const [prop, val] of decls) {
            if (!t.hasAttribute(prop)) t.setAttribute(prop, val);
          }
        }
      }
    }
  }
}

const LATEX_COMMAND_MAP: [RegExp, string][] = [
  [/\\(?:d|t)?frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '$1/$2'],
  [/\\(?:text|mathrm|textbf|textit|mathsf|operatorname)\s*\{([^{}]*)\}/g, '$1'],
  [/\\vec\s*\{([A-Za-zµμδΔαβγθλωΩ]+)\}/g, '$1\u20D7'],
  [/\\(?:simeq|approx)\b/g, '≈'],
  [/\\sim\b/g, '∼'],
  [/\\(?:implies|Rightarrow)\b/g, '⇒'],
  [/\\(?:iff|Leftrightarrow)\b/g, '⇔'],
  [/\\(?:to|rightarrow)\b/g, '→'],
  [/\\leftarrow\b/g, '←'],
  [/\\cdot\b/g, '·'],
  [/\\times\b/g, '×'],
  [/\\pm\b/g, '±'],
  [/\\(?:leq|le)\b/g, '≤'],
  [/\\(?:geq|ge)\b/g, '≥'],
  [/\\(?:neq|ne)\b/g, '≠'],
  [/\\infty\b/g, '∞'],
  [/\\partial\b/g, '∂'],
  [/\\nabla\b/g, '∇'],
  [/\\(?:varnothing|emptyset)\b/g, '∅'],
  [/\\degree\b|\\?\^\\circ\b/g, '°'],
  [/\\delta\b/g, 'δ'],
  [/\\Delta\b/g, 'Δ'],
  [/\\mu\b/g, 'μ'],
  [/\\alpha\b/g, 'α'],
  [/\\beta\b/g, 'β'],
  [/\\gamma\b/g, 'γ'],
  [/\\theta\b/g, 'θ'],
  [/\\lambda\b/g, 'λ'],
  [/\\omega\b/g, 'ω'],
  [/\\Omega\b/g, 'Ω'],
  [/\\pi\b/g, 'π'],
  [/\\varphi\b|\\phi\b/g, 'φ'],
  [/\\sigma\b/g, 'σ'],
  [/\\rho\b/g, 'ρ'],
  [/\\varepsilon\b|\\epsilon\b/g, 'ε'],
  [/\\tau\b/g, 'τ'],
  [/\\nu\b/g, 'ν'],
  [/\\xi\b/g, 'ξ'],
  [/\\eta\b/g, 'η'],
  [/\\zeta\b/g, 'ζ'],
  [/\\kappa\b/g, 'κ'],
  [/\\psi\b/g, 'ψ'],
  [/\\Psi\b/g, 'Ψ'],
  [/\\Phi\b/g, 'Φ'],
  [/\\Sigma\b/g, 'Σ'],
  [/\\Lambda\b/g, 'Λ'],
  [/\\Theta\b/g, 'Θ'],
  [/\\Gamma\b/g, 'Γ'],
  [/\\(arcsin|arccos|arctan|sinh|cosh|tanh|sin|cos|tan|cot|ln|log|exp|lim|max|min|sup|inf|det|deg)\b/g, '$1'],
  [/\\sum\b/g, '∑'],
  [/\\prod\b/g, '∏'],
  [/\\int\b/g, '∫'],
  [/\\sqrt\s*\{([^{}]+)\}/g, '√($1)'],
  [/\\equiv\b/g, '≡'],
  [/\\propto\b/g, '∝'],
  [/\\perp\b/g, '⊥'],
  [/\\parallel\b/g, '∥'],
  [/\\notin\b/g, '∉'],
  [/\\in\b/g, '∈'],
  [/\\subset\b/g, '⊂'],
  [/\\forall\b/g, '∀'],
  [/\\exists\b/g, '∃'],
  [/\\quad|\\,|\\;|\\!/g, ' '],
];

const TEXT_STROKE_ATTRS = new Set(['stroke', 'stroke-width', 'stroke-linejoin', 'stroke-linecap', 'stroke-opacity', 'paint-order']);
const TEXT_STROKE_STYLE_RE = /(?:^|;)\s*(?:stroke|stroke-width|stroke-linejoin|stroke-linecap|stroke-opacity|paint-order)\s*:[^;]*/gi;

function convertLatexFragmentToUnicode(raw: string): string {
  // Dé-échappe d'abord les doubles antislashs (ex. "\\sin \\theta" -> "\sin \theta")
  let out = raw.replace(/\\\\([A-Za-z]+)/g, '\\$1');
  for (let pass = 0; pass < 2; pass++) {
    for (const [re, rep] of LATEX_COMMAND_MAP) {
      out = out.replace(re, rep as string);
    }
  }
  out = out
    .replace(/_\{([0-9+\-ijnkxyKDL]+)\}/g, (_m, g: string) => [...g].map((c) => SUB_MAP[c] ?? c).join(''))
    .replace(/_([0-9ijnkxyK+\-])/g, (_m, c: string) => SUB_MAP[c] ?? c)
    .replace(/\^\{([0-9+\-n]+)\}/g, (_m, g: string) => [...g].map((c) => SUP_MAP[c] ?? c).join(''))
    .replace(/\^([0-9n+\-])/g, (_m, c: string) => SUP_MAP[c] ?? c)
    .replace(/\s{2,}/g, ' ')
    .trim();
  return out;
}

/** Convertit les formules LaTeX brutes (`$E_K = -\dfrac{k}{r^6}$`, `\sin \theta/2 \approx \lambda/a`, `$a$`) présentes dans `<text>`/`<tspan>` SVG en Unicode lisible. */
function normalizeSvgLatexLabels(root: Element): void {
  const textEls = [...root.querySelectorAll('text, tspan')];
  for (const el of textEls) {
    for (const node of [...el.childNodes]) {
      if (node.nodeType !== 3 || !node.nodeValue) continue;
      let val = node.nodeValue;
      if (!val.includes('$') && !val.includes('\\')) continue;
      val = val.replace(/\$([^$]{1,120})\$/g, (_full, expr: string) => convertLatexFragmentToUnicode(expr));
      if (val.includes('\\')) val = convertLatexFragmentToUnicode(val);
      node.nodeValue = val;
    }
  }
}

/** Retire les contours/halos (`stroke`, `paint-order`) sur `<text>`/`<tspan>` qui dégradent la lisibilité et créent des pâtés noirs en mode sombre. */
function stripSvgTextStrokes(root: Element): void {
  const textEls = [...root.querySelectorAll('text, tspan')];
  for (const el of textEls) {
    for (const attr of [...el.attributes]) {
      if (TEXT_STROKE_ATTRS.has(attr.name.toLowerCase().trim())) {
        el.removeAttribute(attr.name);
      }
    }
    const style = el.getAttribute('style');
    if (style && /stroke|paint-order/i.test(style)) {
      const cleaned = style
        .replace(TEXT_STROKE_STYLE_RE, '')
        .replace(/^\s*;\s*|;\s*$/g, '')
        .replace(/;\s*;+/g, '; ')
        .trim();
      if (cleaned) el.setAttribute('style', cleaned);
      else el.removeAttribute('style');
    }
  }
}

const HTML_ENTITY_TO_UNICODE: Record<string, string> = {
  nbsp: ' ',
  sim: '∼',
  approx: '≈',
  asymp: '≈',
  equiv: '≡',
  ne: '≠',
  le: '≤',
  ge: '≥',
  plusmn: '±',
  times: '×',
  divide: '÷',
  minus: '−',
  middot: '·',
  deg: '°',
  infin: '∞',
  part: '∂',
  nabla: '∇',
  prop: '∝',
  perp: '⊥',
  radic: '√',
  sum: '∑',
  prod: '∏',
  int: '∫',
  larr: '←',
  rarr: '→',
  uarr: '↑',
  darr: '↓',
  harr: '↔',
  lArr: '⇐',
  rArr: '⇒',
  hArr: '⇔',
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  zeta: 'ζ',
  eta: 'η',
  theta: 'θ',
  kappa: 'κ',
  lambda: 'λ',
  mu: 'μ',
  nu: 'ν',
  xi: 'ξ',
  pi: 'π',
  rho: 'ρ',
  sigma: 'σ',
  tau: 'τ',
  phi: 'φ',
  psi: 'ψ',
  omega: 'ω',
  Gamma: 'Γ',
  Delta: 'Δ',
  Theta: 'Θ',
  Lambda: 'Λ',
  Sigma: 'Σ',
  Phi: 'Φ',
  Psi: 'Ψ',
  Omega: 'Ω',
  eacute: 'é',
  egrave: 'è',
  ecirc: 'ê',
  euml: 'ë',
  agrave: 'à',
  acirc: 'â',
  ccedil: 'ç',
  ocirc: 'ô',
  icirc: 'î',
  iuml: 'ï',
  ucirc: 'û',
  ugrave: 'ù',
  Eacute: 'É',
  Egrave: 'È',
  Agrave: 'À',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
  ndash: '–',
  mdash: '—',
  laquo: '«',
  raquo: '»',
};

function shortHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36).slice(0, 7);
}

/**
 * Préfixe de façon déterministe tous les attributs `id` et références `url(#...)` / `href="#..."`
 * d'un SVG pour éviter les collisions entre plusieurs schémas affichés dans la même page HTML
 * (ex. plusieurs `<marker id="arrow">` où la première pointe rouge écrase les suivantes).
 * Idempotent : un `id` déjà préfixé `seq-` n'est pas re-préfixé.
 */
function namespaceSvgIds(root: Element, seed: string): void {
  const withIds = [...root.querySelectorAll('[id]')];
  if (!withIds.length) return;
  const prefix = `seq-${shortHash(seed)}-`;
  const idMap = new Map<string, string>();
  const used = new Set<string>();

  for (const el of withIds) {
    const oldId = (el.getAttribute('id') ?? '').trim();
    if (!oldId || oldId.startsWith('seq-')) continue;
    let nextId = idMap.get(oldId);
    if (!nextId) {
      nextId = `${prefix}${oldId}`;
      idMap.set(oldId, nextId);
      used.add(nextId);
      el.setAttribute('id', nextId);
    } else {
      // Doublon d'id dans le même SVG : suffixe pour conserver un DOM valide
      let n = 2;
      while (used.has(`${nextId}-${n}`)) n++;
      const dedupId = `${nextId}-${n}`;
      used.add(dedupId);
      el.setAttribute('id', dedupId);
    }
  }

  if (!idMap.size) return;

  const rewriteUrlRefs = (value: string): string =>
    value.replace(/url\(\s*(['"]?)#([a-zA-Z_][\w:.-]*)\1\s*\)/g, (full, q: string, id: string) => {
      const mapped = idMap.get(id);
      return mapped ? `url(${q}#${mapped}${q})` : full;
    });

  const walkRefs = (el: Element) => {
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase().trim();
      if (n === 'id') continue;
      const val = a.value;
      if (val.includes('url(')) {
        const next = rewriteUrlRefs(val);
        if (next !== val) el.setAttribute(a.name, next);
      } else if ((n === 'href' || n.endsWith(':href')) && val.trim().startsWith('#')) {
        const mapped = idMap.get(val.trim().slice(1));
        if (mapped) el.setAttribute(a.name, `#${mapped}`);
      }
    }
    for (const child of el.children) walkRefs(child);
  };
  walkRefs(root);
}

/** Répare les erreurs XML fréquentes dans les SVG générés par IA (xmlns manquant, entités HTML, `&` nu, `<` nu dans `<text>`). */
function repairSvgMarkup(raw: string): string {
  let s = raw.trim();
  if (!s) return s;
  // Ajoute xmlns si absent sur la balise <svg>
  s = s.replace(/<svg\b([^>]*)>/i, (full, attrs: string) =>
    /\bxmlns\s*=/i.test(attrs) ? full : `<svg xmlns="http://www.w3.org/2000/svg"${attrs}>`,
  );
  // Décode les entités HTML nommées fréquentes (&sim;, &nbsp;, &lambda;, &eacute;...) invalides en XML strict
  s = s.replace(/&([A-Za-z]+);/g, (full, name: string) => HTML_ENTITY_TO_UNICODE[name] ?? full);
  // Échappe les esperluettes nues qui ne font pas partie d'une entité XML valide
  s = s.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g, '&amp;');
  // Échappe les `<` mathématiques (ex. `a < b` ou `a<b`) à l'intérieur des balises <text>/<tspan>
  s = s.replace(/(<(?:text|tspan)\b[^>]*>)([\s\S]*?)(<\/(?:text|tspan)>)/gi, (_m, open: string, body: string, close: string) =>
    `${open}${body.replace(/<(?!\/?(?:tspan|textPath|a|title|desc)\b)/gi, '&lt;')}${close}`,
  );
  return s;
}

export function sanitizeSvg(svg: string): string {
  try {
    const repaired = repairSvgMarkup(svg);
    if (!repaired) return '';
    let doc = new DOMParser().parseFromString(repaired, 'image/svg+xml');
    let root: Element | null = doc.documentElement;
    if (!root || root.localName.toLowerCase() !== 'svg' || doc.getElementsByTagName('parsererror').length > 0) {
      // Filet de sécurité : le parseur HTML5 récupère proprement les balises mal fermées avant le même filtrage strict
      const htmlDoc = new DOMParser().parseFromString(repaired, 'text/html');
      root = htmlDoc.querySelector('svg');
      if (!root) return '';
    }
    inlineSimpleSvgStyles(root);
    normalizeSvgLatexLabels(root);
    stripSvgTextStrokes(root);
    const walk = (el: Element) => {
      for (const child of [...el.children]) {
        if (BAD_TAGS.has(child.localName.toLowerCase())) child.remove();
        else walk(child);
      }
      const tag = el.localName.toLowerCase();
      for (const a of [...el.attributes]) {
        const n = a.name.toLowerCase().trim();
        if (n.startsWith('on')) {
          el.removeAttribute(a.name);
          continue;
        }
        if (n === 'style' && isDangerousCssStyle(a.value)) {
          el.removeAttribute(a.name);
          continue;
        }
        if (URL_ATTRS.has(n) || n.endsWith(':href')) {
          const compact = normalizeUriCheck(a.value);
          const trimmed = a.value.trim();
          const allowFragment = SAFE_FRAGMENT_RE.test(trimmed);
          const allowRaster = (tag === 'image' || tag === 'feimage') && RASTER_DATA_URL_RE.test(compact);
          if (!allowFragment && !allowRaster) {
            el.removeAttribute(a.name);
          }
        }
      }
    };
    walk(root);
    namespaceSvgIds(root, repaired);
    return new XMLSerializer().serializeToString(root);
  } catch {
    return '';
  }
}
