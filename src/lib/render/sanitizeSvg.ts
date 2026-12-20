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

export function sanitizeSvg(svg: string): string {
  try {
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const root = doc.documentElement;
    if (!root || root.localName.toLowerCase() !== 'svg' || doc.getElementsByTagName('parsererror').length > 0) return '';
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
    return new XMLSerializer().serializeToString(root);
  } catch {
    return '';
  }
}
