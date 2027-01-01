import { toBase64 } from '../bytes';
import { TruncatedError } from '../errors';
import { robustPost, type RobustCfg } from '../gemini/robust';
import { sanitizeSvg } from '../render/sanitizeSvg';
import { extractCleanSvg } from './figureBlocks';
import { MATH_SVG_STYLE_RULES } from './mathPdfKit';
import { buildSvgLibraryPromptHint } from './svgLibrary';

export type ScanCleanupMode = 'raw' | 'color' | 'mono';

export type RasterBytes = {
  mime: string;
  data: Uint8Array;
  dataUrl?: string;
};

export type ViewBoxRect = { x: number; y: number; w: number; h: number };

export type TextOverlap = { a: string; b: string };

export type SvgQaReport = {
  ok: boolean;
  viewBox: ViewBoxRect | null;
  primitiveCount: number;
  textCount: number;
  overflows: string[];
  overlaps: TextOverlap[];
  sparse: boolean;
  rawLatex?: string[];
  artifacts?: string[];
  duplicateIds?: string[];
  canAutoExpand: boolean;
  suggestedViewBox: ViewBoxRect | null;
  issues: string[];
};

export type FigureQaMode = 'auto' | 'always' | 'off';

export type PipelineDiscipline = 'auto' | 'si' | 'physique' | 'chimie' | 'maths';

export type UniversalFigurePipelineResult = {
  svg: string;
  v1Svg: string;
  v2Svg?: string;
  qaV1: SvgQaReport;
  qaV2?: SvgQaReport;
  autoExpanded: boolean;
  ranVisualQa: boolean;
  visualQaVerdict?: 'ok' | 'corrected' | 'kept_v1' | 'skipped';
  boardDataUrl?: string;
  callsUsed: number;
  elapsedMs: number;
  modelUsed?: string;
};

/**
 * Guide de dessin SVG universel (aucun scénario rigide) : conventions graphiques
 * réutilisables pour n'importe quel schéma CPGE (liaison SI, maille cristalline,
 * figure de diffraction, optique, bilan de forces, chimie, graphe libre, etc.).
 */
export const UNIVERSAL_SVG_DRAWING_GUIDE = [
  'Démarche de reconstruction conceptuelle (priorité absolue) :',
  '- Tu es un illustrateur de manuel scientifique (style TikZ / LaTeX propre), PAS un calque du coup de crayon.',
  '- Comprends d’abord le concept scientifique, la topologie et les relations (axes, parallélisme, orthogonalité, symétries, cercles concentriques, sens des vecteurs, connexions, polarités), puis redessine tout à partir de zéro en géométrie canonique parfaite.',
  '- Ignore les traits tremblés, lignes tordues, cercles ovales, proportions maladroites, ratures ou déséquilibres du croquis manuscrit : corrige-les spontanément comme le ferait un professeur refaisant le schéma au tableau proprement.',
  '- Conserve en revanche à 100 % l’exactitude sémantique : tous les noms, indices, symboles, unités, sens de flèches, angles cotés, signes et notations utiles.',
  'Conventions graphiques universelles (valables pour tout schéma scientifique ou technique) :',
  '- Structure en calques lisibles : `<defs>` (marqueurs/motifs/dégradés) → `<g id="fond">` → `<g id="geometrie">` → `<g id="annotations">`.',
  '- Réutilise `<defs>` dès que pertinent : `<marker>` pour des pointes de flèches nettes et alignées, `<pattern>` pour des hachures fines (bâti, coupe, mur, masse), `<radialGradient>` pour les volumes/sphères/atomes.',
  '- Hiérarchie des traits : contours principaux `2–2.5px` (`#1E293B`), axes/repères `1.2–1.5px`, arêtes cachées ou traits de construction en pointillés (`stroke-dasharray="5 4"`), cotes et lignes de rappel fines `0.9–1.2px`.',
  '- Annotations sans collision : place chaque `<text>` à au moins `12px` des traits et des autres labels ; utilise `text-anchor` cohérent (`start`, `middle`, `end`) et `dominant-baseline="middle"` ou `dy` propres ; INTERDIT de mettre `stroke` ou `paint-order` sur `<text>`/`<tspan>` (cela crée des contours noirs ou des pâtés en mode sombre).',
  '- Typographie stricte & zéro LaTeX/emoji/entité HTML dans le SVG : utilise uniquement `font-family="IBM Plex Sans, Inter, system-ui, sans-serif"`, aucun `$...$`, aucun `\\simeq`, `\\implies`, `\\dfrac`, `\\mathrm`, `\\text{}`, aucune entité HTML nommée (`&sim;`, `&nbsp;`, `&lambda;` — écris directement `≈`, `∼`, `⇒`, `λ`, `θ`, `k/r⁶`, `δ⁺`, `δ⁻`, `Na⁺`, `Cl⁻`, `a/2`, `200 nm`), aucun emoji ou smiley (`☺`, `&#9786;`), et n’intègre JAMAIS de légende « Figure : ... » ni de grand titre centré (la légende est déjà gérée sous le schéma).',
  '- Si le schéma contient des codes couleur signifiants (ex. solides cinématiques distincts en SI, espèces ioniques/atomiques distinctes en cristallographie, rayons incidents/réfléchis, forces), conserve des teintes sobres, cohérentes (1 espèce = 1 couleur constante et même rayon relatif) et contrastées.',
  '- Laisse une marge intérieure d’au moins `36px` sur les 4 bords du `viewBox` ; si une légende ou annotation se trouve à droite du dessin, élargis le `viewBox` d’au moins `140px` supplémentaires pour éviter tout texte rogné.',
  '- Identifiants `<defs>` propres : n’utilise que des `id` descriptifs et uniques, et supprime tout `<marker>`/`<gradient>` inutilisé.',
  MATH_SVG_STYLE_RULES,
].join('\n');

const DISCIPLINE_HINT: Record<PipelineDiscipline, string> = {
  auto: '',
  si: 'Contexte SI / Mécanique : soigne les symboles normalisés de liaisons (pivot, glissière, rotule, encastrement, hélicoïdale, appui plan…), le repère orthonormé, les classes d’équivalence (couleurs distinctes sobres) et les hachures de bâti.',
  physique: 'Contexte Physique & Cristallographie : soigne les vecteurs/flèches de champ ou de force, les rayons optiques/ondes avec sens de propagation et les angles cotés. Pour tout cube ou maille 3D en perspective cavalière : applique STRICTEMENT un vecteur de profondeur constant `(dx, -dy)` aux 4 arêtes fuyantes (ex. avant `x₀..x₀+L, y₀..y₀+L`, arrière exactement décalé de `(+dx, -dy)` — ne mélange JAMAIS deux décalages différents) ; calcule les centres de faces comme la moyenne exacte des 4 sommets de la face et les milieux d’arêtes comme la moyenne exacte de leurs 2 sommets ; garde une couleur et un rayon constants par espèce chimique (ex. Cl⁻ vs Na⁺/Cs⁺) sans points parasites.',
  chimie: 'Contexte Chimie : soigne les liaisons simples/doubles/stéréochimiques (coins pleins/hachurés), les charges, les doublets, la verrerie ou les axes de diagrammes (E-pH, dosage, prédominance).',
  maths: 'Contexte Mathématiques : soigne les axes gradués, les points marqués, les courbes lisses (`<path>` échantillonné proprement), les notations en italique et les labels écartés des traits.',
};

// ─────────────────────────────────────────────────────────────────────────────
// 1. Nettoyage « polycopié » côté client (0 appel IA)
// ─────────────────────────────────────────────────────────────────────────────

function clampByte(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

/**
 * Nettoie un tampon RGBA (estimation automatique du fond papier + contraste encre).
 * Pur et sans DOM : testable directement sous Node / Vitest.
 */
export function cleanScanPixels(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  mode: ScanCleanupMode,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  if (mode === 'raw' || width <= 0 || height <= 0) {
    out.set(src);
    return out;
  }

  // Échantillonnage rapide de luminance pour estimer le blanc papier réel (90e centile)
  const totalPixels = width * height;
  const step = Math.max(1, Math.floor(totalPixels / 8000));
  const hist = new Uint32Array(256);
  let samples = 0;
  for (let p = 0; p < totalPixels; p += step) {
    const i = p * 4;
    const lum = Math.min(255, Math.round(0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2]));
    hist[lum]++;
    samples++;
  }

  let acc = 0;
  let paperLum = 235;
  const target88 = samples * 0.88;
  for (let l = 0; l < 256; l++) {
    acc += hist[l];
    if (acc >= target88) {
      paperLum = l;
      break;
    }
  }
  const whitePoint = Math.max(145, Math.min(248, paperLum - 6));

  let blackPoint = 25;
  acc = 0;
  const target03 = samples * 0.03;
  for (let l = 0; l < 256; l++) {
    acc += hist[l];
    if (acc >= target03) {
      blackPoint = l;
      break;
    }
  }
  blackPoint = Math.max(0, Math.min(whitePoint - 60, blackPoint));
  const span = Math.max(60, whitePoint - blackPoint);

  for (let i = 0; i < src.length; i += 4) {
    const r = src[i];
    const g = src[i + 1];
    const b = src[i + 2];
    const a = src[i + 3];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const sat = maxC - minC;

    // Blanchiment doux des ombres/carreaux pâles (préserve les tracés colorés fins)
    const isNearWhite = lum >= whitePoint - 8 && sat < 26;
    if (isNearWhite) {
      out[i] = 255;
      out[i + 1] = 255;
      out[i + 2] = 255;
      out[i + 3] = 255;
      continue;
    }

    if (mode === 'mono') {
      const norm = Math.max(0, Math.min(1, (lum - blackPoint) / span));
      // Courbe en S douce pour renforcer l'encre et supprimer les halos gris
      const contrasted = norm > 0.78 ? 1 : norm < 0.22 ? 0 : (norm - 0.22) / (0.78 - 0.22);
      const v = clampByte(Math.pow(contrasted, 1.12) * 255);
      out[i] = v;
      out[i + 1] = v;
      out[i + 2] = v;
      out[i + 3] = a > 0 ? 255 : 255;
    } else {
      // Gain par canal basé sur le blanc papier + légère préservation de la saturation d'encre
      const gain = 255 / Math.max(150, whitePoint);
      let nr = Math.min(255, r * gain);
      let ng = Math.min(255, g * gain);
      let nb = Math.min(255, b * gain);

      // Si le pixel est presque gris et très clair (ombre ou quadrillage), on l'éclaircit fortement
      const nLum = 0.299 * nr + 0.587 * ng + 0.114 * nb;
      const nSat = Math.max(nr, ng, nb) - Math.min(nr, ng, nb);
      if (nLum > 205 && nSat < 24) {
        out[i] = 255;
        out[i + 1] = 255;
        out[i + 2] = 255;
        out[i + 3] = 255;
        continue;
      }

      // Étirement doux du contraste autour du point noir
      const remap = (c: number) => {
        const t = Math.max(0, Math.min(1, (c - blackPoint * 0.65) / Math.max(100, 255 - blackPoint * 0.65)));
        return clampByte(Math.pow(t, 1.08) * 255);
      };
      nr = remap(nr);
      ng = remap(ng);
      nb = remap(nb);
      out[i] = nr;
      out[i + 1] = ng;
      out[i + 2] = nb;
      out[i + 3] = 255;
    }
  }

  return out;
}

/** Applique le nettoyage « polycopié » à un canvas et renvoie un nouveau canvas. */
export function cleanScanCanvas(src: HTMLCanvasElement, mode: ScanCleanupMode): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = src.width;
  out.height = src.height;
  const ctx = out.getContext('2d');
  if (!ctx) return src;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(src, 0, 0);
  if (mode === 'raw') return out;
  const imgData = ctx.getImageData(0, 0, out.width, out.height);
  const cleaned = cleanScanPixels(imgData.data, out.width, out.height, mode);
  const next = new ImageData(new Uint8ClampedArray(cleaned), out.width, out.height);
  ctx.putImageData(next, 0, 0);
  return out;
}

/** Décode une `data:image/...;base64,...` en octets bruts prêts pour Gemini. */
export function parseDataUrlBytes(dataUrl: string | undefined | null): RasterBytes | null {
  if (!dataUrl) return null;
  const compact = dataUrl.trim().replace(/\s+/g, '');
  const m = compact.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([a-z0-9+/=]+)$/i);
  if (!m) return null;
  const mime = m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase();
  const bin = atob(m[2]);
  const data = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
  return { mime, data, dataUrl: compact };
}

/** Encode un canvas en WebP compact (ou JPEG en repli) <= `maxWidth`. */
export function encodeCanvasRaster(src: HTMLCanvasElement, maxWidth = 1000): RasterBytes & { dataUrl: string } {
  const scale = src.width > maxWidth ? maxWidth / src.width : 1;
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(src.width * scale));
  out.height = Math.max(1, Math.round(src.height * scale));
  const ctx = out.getContext('2d');
  if (!ctx) {
    const fallback = src.toDataURL('image/png');
    const parsed = parseDataUrlBytes(fallback)!;
    return { ...parsed, dataUrl: fallback };
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(src, 0, 0, out.width, out.height);
  let url = out.toDataURL('image/webp', 0.86);
  if (!url.startsWith('data:image/webp;base64,')) {
    url = out.toDataURL('image/jpeg', 0.88);
  }
  const parsed = parseDataUrlBytes(url)!;
  return { ...parsed, dataUrl: url };
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. QA géométrique déterministe en local (0 appel IA)
// ─────────────────────────────────────────────────────────────────────────────

export function parseViewBox(svgMarkup: string): ViewBoxRect | null {
  const m = svgMarkup.match(/\bviewBox\s*=\s*["']\s*([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)\s*["']/i);
  if (!m) return null;
  const [x, y, w, h] = m.slice(1, 5).map(Number);
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;
  return { x, y, w, h };
}

/** Compte rapidement les primitives vectorielles significatives (hors fond blanc éventuel). */
export function countSvgPrimitives(svgMarkup: string): { primitiveCount: number; textCount: number } {
  const withoutDefs = svgMarkup.replace(/<defs\b[\s\S]*?<\/defs>/gi, '');
  const primMatches = withoutDefs.match(/<(?:path|line|circle|ellipse|rect|polygon|polyline)\b/gi) ?? [];
  const textMatches = withoutDefs.match(/<text\b/gi) ?? [];
  return { primitiveCount: primMatches.length, textCount: textMatches.length };
}

/** Met à jour le `viewBox` d'un SVG de manière sûre et déterministe. */
export function expandSvgViewBox(svgMarkup: string, vb: ViewBoxRect): string {
  const fmt = (n: number) => Math.round(n * 10) / 10;
  const nextAttr = `viewBox="${fmt(vb.x)} ${fmt(vb.y)} ${fmt(vb.w)} ${fmt(vb.h)}"`;
  if (/\bviewBox\s*=\s*["'][^"']*["']/i.test(svgMarkup)) {
    return svgMarkup.replace(/\bviewBox\s*=\s*["'][^"']*["']/i, nextAttr);
  }
  return svgMarkup.replace(/<svg\b/i, `<svg ${nextAttr}`);
}

type Box = { x: number; y: number; w: number; h: number; label: string };

function boxesOverlap(a: Box, b: Box, tol = 3): boolean {
  const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return ox > tol && oy > tol;
}

/**
 * Inspecte un SVG : analyse structurelle (Node + navigateur) ET mesure réelle `getBBox()`
 * hors-écran dans le navigateur pour détecter débordements et chevauchements de labels.
 */
export function inspectSvgGeometry(svgMarkup: string): SvgQaReport {
  const clean = sanitizeSvg(svgMarkup);
  const vb = parseViewBox(clean);
  const { primitiveCount, textCount } = countSvgPrimitives(clean);
  const issues: string[] = [];
  const overflows: string[] = [];
  const overlaps: TextOverlap[] = [];

  if (!clean) {
    return {
      ok: false,
      viewBox: null,
      primitiveCount: 0,
      textCount: 0,
      overflows: [],
      overlaps: [],
      sparse: true,
      canAutoExpand: false,
      suggestedViewBox: null,
      issues: ['SVG invalide ou vidé par le filtre de sécurité.'],
    };
  }

  if (!vb) {
    issues.push('Attribut viewBox manquant ou invalide.');
  }

  const rawLatex: string[] = [];
  const artifacts: string[] = [];
  const duplicateIds: string[] = [];

  // Contrôle statique des défauts fréquents sur le markup brut (fonctionne sous Node et navigateur)
  const seenIds = new Set<string>();
  const idRe = /\bid\s*=\s*["']([^"']+)["']/gi;
  let idMatch: RegExpExecArray | null;
  while ((idMatch = idRe.exec(svgMarkup)) !== null) {
    const id = idMatch[1].trim();
    if (!id) continue;
    if (seenIds.has(id)) {
      if (!duplicateIds.includes(id)) duplicateIds.push(id);
    } else {
      seenIds.add(id);
    }
  }
  if (duplicateIds.length > 0) {
    issues.push(`Identifiants SVG dupliqués : ${duplicateIds.slice(0, 4).join(', ')}.`);
  }

  const textTagRe = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
  let tMatch: RegExpExecArray | null;
  while ((tMatch = textTagRe.exec(svgMarkup)) !== null) {
    const attrs = tMatch[1];
    const body = tMatch[2].replace(/<[^>]+>/g, '');
    const decoded = body
      .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
      .replace(/&#x([0-9a-fA-F]+);/g, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)));
    if (/\$[^$]{1,120}\$|\\(?:d?frac|mathrm|text|vec|sin|cos|tan|lambda|theta|alpha|beta|approx|simeq|implies)\b/.test(body)) {
      rawLatex.push(body.replace(/\s+/g, ' ').trim().slice(0, 36));
    }
    if (/[\u2600-\u26FF\u2700-\u270F\u2720-\u27BF\u{1F300}-\u{1FAFF}]/u.test(decoded)) {
      artifacts.push(decoded.replace(/\s+/g, ' ').trim().slice(0, 24));
    }
    // Estimation rapide de débordement aux bords du viewBox (utile en environnement Node sans getBBox)
    if (vb && (typeof document === 'undefined' || typeof SVGElement === 'undefined')) {
      const xM = attrs.match(/\bx\s*=\s*["'](-?[\d.]+)["']/i);
      const fsM = attrs.match(/\bfont-size\s*=\s*["']([\d.]+)/i);
      const anchorM = attrs.match(/\btext-anchor\s*=\s*["'](start|middle|end)["']/i);
      if (xM) {
        const x = Number(xM[1]);
        const fs = fsM ? Number(fsM[1]) : 13;
        const anchor = (anchorM?.[1] ?? 'start').toLowerCase();
        const plain = decoded.replace(/&[a-zA-Z]+;/g, 'x').replace(/\s+/g, ' ').trim();
        if (plain) {
          const estW = plain.length * fs * 0.56;
          const left = anchor === 'middle' ? x - estW / 2 : anchor === 'end' ? x - estW : x;
          const right = left + estW;
          if (left < vb.x - 1 || right > vb.x + vb.w + 2) {
            const sides: string[] = [];
            if (left < vb.x - 1) sides.push('gauche');
            if (right > vb.x + vb.w + 2) sides.push('droite');
            overflows.push(`« ${plain.slice(0, 28)} » risque de déborder (${sides.join(', ')})`);
          }
        }
      }
    }
  }

  if (rawLatex.length > 0) {
    issues.push(`LaTeX brut dans <text> : ${rawLatex.slice(0, 3).map((s) => `« ${s} »`).join(', ')}.`);
  }
  if (artifacts.length > 0) {
    issues.push(`Pictogramme / emoji parasite dans le schéma : ${artifacts.slice(0, 3).map((s) => `« ${s} »`).join(', ')}.`);
  }

  const sparse = primitiveCount < 4;
  if (sparse) {
    issues.push(`Schéma très pauvre (${primitiveCount} primitive${primitiveCount > 1 ? 's' : ''}).`);
  }

  let suggestedViewBox: ViewBoxRect | null = null;
  let canAutoExpand = false;

  // Mesure précise via DOM getBBox() si disponible (navigateur uniquement)
  if (vb && typeof document !== 'undefined' && typeof SVGElement !== 'undefined') {
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-10000px;top:0;width:680px;visibility:hidden;pointer-events:none;z-index:-1;';
    host.innerHTML = clean;
    const svgEl = host.querySelector('svg');
    if (svgEl) {
      svgEl.setAttribute('width', String(Math.max(320, Math.min(1000, vb.w))));
      svgEl.setAttribute('height', String(Math.max(180, Math.min(1000, vb.h))));
      document.body.appendChild(host);
      try {
        const textBoxes: Box[] = [];
        const pad = 16;
        let minX = vb.x;
        let minY = vb.y;
        let maxX = vb.x + vb.w;
        let maxY = vb.y + vb.h;
        let didOverflow = false;

        // Vérifie chaque texte
        const textNodes = svgEl.querySelectorAll('text');
        for (const t of textNodes) {
          const label = (t.textContent ?? '').replace(/\s+/g, ' ').trim();
          if (!label) continue;
          try {
            const b = (t as unknown as SVGGraphicsElement).getBBox();
            if (b.width <= 0 || b.height <= 0) continue;
            const box: Box = { x: b.x, y: b.y, w: b.width, h: b.height, label: label.slice(0, 28) };
            textBoxes.push(box);

            if (b.x < vb.x - 1 || b.y < vb.y - 1 || b.x + b.width > vb.x + vb.w + 1 || b.y + b.height > vb.y + vb.h + 1) {
              const sides: string[] = [];
              if (b.x < vb.x - 1) sides.push('gauche');
              if (b.x + b.width > vb.x + vb.w + 1) sides.push('droite');
              if (b.y < vb.y - 1) sides.push('haut');
              if (b.y + b.height > vb.y + vb.h + 1) sides.push('bas');
              overflows.push(`« ${box.label} » déborde (${sides.join(', ')})`);
              didOverflow = true;
              minX = Math.min(minX, b.x - pad);
              minY = Math.min(minY, b.y - pad);
              maxX = Math.max(maxX, b.x + b.width + pad);
              maxY = Math.max(maxY, b.y + b.height + pad);
            }
          } catch {
            /* élément masqué ou non mesurable */
          }
        }

        // Vérifie la boîte globale du dessin (hors fond pleine largeur)
        try {
          const rootBox = (svgEl as unknown as SVGGraphicsElement).getBBox();
          if (rootBox.width > 0 && rootBox.height > 0) {
            if (
              rootBox.x < vb.x - 4 ||
              rootBox.y < vb.y - 4 ||
              rootBox.x + rootBox.width > vb.x + vb.w + 4 ||
              rootBox.y + rootBox.height > vb.y + vb.h + 4
            ) {
              didOverflow = true;
              minX = Math.min(minX, rootBox.x - pad);
              minY = Math.min(minY, rootBox.y - pad);
              maxX = Math.max(maxX, rootBox.x + rootBox.width + pad);
              maxY = Math.max(maxY, rootBox.y + rootBox.height + pad);
              if (overflows.length === 0) {
                overflows.push('Des tracés dépassent légèrement du viewBox.');
              }
            }
          }
        } catch {
          /* ignore */
        }

        // Détecte les paires de labels qui se chevauchent
        for (let i = 0; i < textBoxes.length; i++) {
          for (let j = i + 1; j < textBoxes.length; j++) {
            if (boxesOverlap(textBoxes[i], textBoxes[j], 3)) {
              overlaps.push({ a: textBoxes[i].label, b: textBoxes[j].label });
            }
          }
        }

        if (didOverflow) {
          const nextW = maxX - minX;
          const nextH = maxY - minY;
          // Auto-élargissement si le débordement reste raisonnable (< +85% dans chaque axe)
          const reasonable = nextW <= vb.w * 1.85 && nextH <= vb.h * 1.85;
          if (reasonable) {
            suggestedViewBox = { x: minX, y: minY, w: nextW, h: nextH };
            canAutoExpand = true;
          }
        }
      } finally {
        host.remove();
      }
    }
  }

  for (const ov of overflows.slice(0, 5)) issues.push(ov);
  for (const col of overlaps.slice(0, 5)) {
    issues.push(`Chevauchement entre « ${col.a} » et « ${col.b} ».`);
  }

  const ok = issues.length === 0;
  return {
    ok,
    viewBox: vb,
    primitiveCount,
    textCount,
    overflows,
    overlaps,
    sparse,
    rawLatex,
    artifacts,
    duplicateIds,
    canAutoExpand,
    suggestedViewBox,
    issues,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Planche de comparaison côte à côte [Original | SVG rendu]
// ─────────────────────────────────────────────────────────────────────────────

function loadHtmlImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image illisible'));
    img.src = url;
  });
}

/**
 * Assemble en une seule image compacte `[Original | SVG rendu]` pour la passe QA visuelle.
 * Utiliser une seule image réduit le coût en tokens et rend la comparaison spatiale immédiate.
 */
export async function composeSideBySideBoard(
  originalBytes: RasterBytes | undefined,
  svgMarkup: string,
  panelMaxWidth = 540,
): Promise<(RasterBytes & { dataUrl: string }) | null> {
  if (typeof document === 'undefined') return null;
  const clean = sanitizeSvg(svgMarkup);
  if (!clean) return null;

  const svgBlob = new Blob([clean], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);
  const origUrl = originalBytes ? URL.createObjectURL(new Blob([originalBytes.data.slice()], { type: originalBytes.mime })) : null;

  try {
    const svgImg = await loadHtmlImage(svgUrl);
    const origImg = origUrl ? await loadHtmlImage(origUrl).catch(() => null) : null;

    const headerH = 28;
    const gap = 16;
    const pad = 12;

    const vb = parseViewBox(clean);
    const svgNatW = vb ? vb.w : Math.max(1, svgImg.naturalWidth || 680);
    const svgNatH = vb ? vb.h : Math.max(1, svgImg.naturalHeight || 360);
    const svgDrawW = panelMaxWidth;
    const svgDrawH = Math.max(140, Math.round((svgNatH / svgNatW) * svgDrawW));

    let origDrawW = 0;
    let origDrawH = 0;
    if (origImg && origImg.naturalWidth > 0) {
      origDrawW = panelMaxWidth;
      origDrawH = Math.max(140, Math.round((origImg.naturalHeight / origImg.naturalWidth) * origDrawW));
    }

    const contentH = Math.max(svgDrawH, origDrawH);
    const totalW = origImg ? pad * 2 + origDrawW + gap + svgDrawW : pad * 2 + svgDrawW;
    const totalH = pad * 2 + headerH + contentH;

    const canvas = document.createElement('canvas');
    canvas.width = totalW;
    canvas.height = totalH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(0, 0, totalW, totalH);

    ctx.font = '600 13px system-ui, -apple-system, sans-serif';
    ctx.textBaseline = 'middle';

    let svgX = pad;
    if (origImg) {
      ctx.fillStyle = '#0F172A';
      ctx.fillText('ORIGINAL', pad, pad + headerH / 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(pad, pad + headerH, origDrawW, contentH);
      const oy = pad + headerH + Math.round((contentH - origDrawH) / 2);
      ctx.drawImage(origImg, pad, oy, origDrawW, origDrawH);
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1;
      ctx.strokeRect(pad + 0.5, pad + headerH + 0.5, origDrawW - 1, contentH - 1);
      svgX = pad + origDrawW + gap;
    }

    ctx.fillStyle = '#DD0033';
    ctx.fillText('SVG RENDU', svgX, pad + headerH / 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(svgX, pad + headerH, svgDrawW, contentH);
    const sy = pad + headerH + Math.round((contentH - svgDrawH) / 2);
    ctx.drawImage(svgImg, svgX, sy, svgDrawW, svgDrawH);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1;
    ctx.strokeRect(svgX + 0.5, pad + headerH + 0.5, svgDrawW - 1, contentH - 1);

    return encodeCanvasRaster(canvas, origImg ? 1140 : 720);
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(svgUrl);
    if (origUrl) URL.revokeObjectURL(origUrl);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Pipeline universel (Passe 1 → QA locale → Auto-expand ou Passe 3 côte à côte)
// ─────────────────────────────────────────────────────────────────────────────

function buildGenerationPrompt(o: {
  description?: string;
  caption?: string;
  matiere?: string;
  discipline?: PipelineDiscipline;
  surroundingContext?: string;
  hasImage: boolean;
  isCropped?: boolean;
}): string {
  const lines: string[] = [];
  const label = o.description?.trim() || o.caption?.trim() || 'ce schéma scientifique';
  lines.push(
    o.hasImage
      ? o.isCropped
        ? `Identifie le concept scientifique représenté sur le croquis/schéma joint${o.matiere ? ` (${o.matiere})` : ''} et redessine-le en un schéma SVG vectoriel de qualité manuel scolaire — propre, symétrique et parfaitement équilibré (ne décalque PAS les traits maladroits ou tremblés du dessin original).`
        : `Identifie le concept scientifique du schéma « ${label} » sur la page source jointe${o.matiere ? ` (${o.matiere})` : ''} et redessine-le en un schéma SVG vectoriel de qualité manuel scolaire — propre, symétrique et lisible (interprète l’idée plutôt que de recopier les maladresses du tracé).`
      : `Génère un code SVG propre, lisible et de qualité manuel illustrant ce concept de cours${o.matiere ? ` (${o.matiere})` : ''} : « ${label} ».`,
  );
  if (o.caption && o.caption.trim() && o.caption.trim() !== o.description?.trim()) {
    lines.push(`Légende / note de l’étudiant : ${o.caption.trim()}`);
  } else if (o.description?.trim() && o.hasImage && o.isCropped) {
    lines.push(`Indication : ${o.description.trim()}`);
  }
  const discHint = o.discipline ? DISCIPLINE_HINT[o.discipline] : '';
  if (discHint) lines.push(discHint);
  if (o.surroundingContext?.trim()) {
    lines.push(`Extrait du cours autour du schéma :\n${o.surroundingContext.trim()}`);
  }
  const libraryHint = buildSvgLibraryPromptHint({
    description: o.description || o.caption,
    discipline: o.discipline || o.matiere,
  });
  if (libraryHint) {
    lines.push(libraryHint);
  }
  lines.push(
    [
      UNIVERSAL_SVG_DRAWING_GUIDE,
      'Format de réponse STRICT :',
      '1. Écris d’abord 2 à 3 lignes maximum : `Concept identifié / géométrie idéale / labels` (corrige les maladresses du croquis dès cette étape).',
      '2. Donne ensuite le bloc ```svg complet : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 W H" width="100%" role="img" aria-label="...">...</svg>` (`W` entre 420 et 680, `H` entre 240 et 560 selon le ratio idéal du schéma), sans aucun texte après la fermeture du bloc.',
    ].join('\n\n'),
  );
  return lines.join('\n\n');
}

function buildVisualQaPrompt(o: {
  svg: string;
  issues: string[];
  description?: string;
  discipline?: PipelineDiscipline;
}): string {
  const discHint = o.discipline ? DISCIPLINE_HINT[o.discipline] : '';
  const libraryHint = buildSvgLibraryPromptHint({
    description: o.description,
    discipline: o.discipline,
    maxApproved: 1,
    maxRejected: 4,
  });
  return [
    'Tu es un directeur artistique et relecteur scientifique exigeant pour manuels de prépa.',
    'L’image jointe montre côte à côte : à gauche le croquis/ORIGINAL (souvent mal dessiné à la main), à droite le SVG RENDU actuel (ou uniquement le SVG RENDU s’il n’y a pas d’original).',
    o.description?.trim() ? `Sujet du schéma : ${o.description.trim()}` : '',
    discHint,
    libraryHint,
    o.issues.length > 0
      ? `Défauts mesurés automatiquement côté navigateur :\n- ${o.issues.join('\n- ')}`
      : 'Aucun défaut géométrique automatique détecté : contrôle la clarté pédagogique et la qualité visuelle réelle.',
    'Checklist binaire obligatoire (évalue chaque point par OUI ou NON) :\n1. Tous les libellés sont-ils STRICTEMENT en français, SANS LaTeX brut (`$`, `\\simeq`, `\\implies`, `\\dfrac`, `\\mathrm`, `\\text{}`), SANS entité HTML nommée (`&sim;`, `&nbsp;`) et SANS emoji/smiley (`☺`) ?\n2. Aucun texte ne touche ni ne traverse un trait, un cadre ou un autre label, et aucun `<text>` n’a de contour (`stroke` / `paint-order`) ?\n3. Le schéma reflète-t-il fidèlement le CONCEPT scientifique (polarités δ⁺/δ⁻ cohérentes, positions exactes des atomes/sites interstitiels sur une maille 3D, 1 couleur constante par espèce, sans points parasites) ?\n4. Les proportions, alignements, perspective cavalière (vecteur `(dx, -dy)` identique sur les 4 arêtes fuyantes d’un cube) et sens des flèches sont-ils propres ?\n5. Le `viewBox` est-il bien ajusté autour du dessin avec une marge `≥ 36px` sur les 4 bords (pas de texte rogné à droite/gauche ni d’immense marge vide) ?',
    'Consigne stricte :',
    '- Si les 5 points sont **OUI** et qu’aucun défaut automatique n’est listé : réponds UNIQUEMENT par le mot `OK`.',
    '- Si **au moins un point est NON** : écris d’abord 1 à 3 lignes de diagnostic concret (traduction en français, espacement des labels, recadrage du viewBox ou géométrie), puis renvoie le bloc ```svg complet amélioré en préservant tous les `<defs>` et `id` existants (`marker`, `pattern`, `gradient`). Interdit : `&nbsp;`, `<script>`, `<style>`, `<foreignObject>`, `on*`, `url(...)` externes.',
    'SVG actuel à vérifier / corriger :',
    '```svg\n' + o.svg + '\n```',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function qaScore(r: SvgQaReport): number {
  if (!r.viewBox) return 1000;
  return (
    r.overlaps.length * 10 +
    r.overflows.length * 5 +
    (r.rawLatex?.length ?? 0) * 6 +
    (r.artifacts?.length ?? 0) * 8 +
    (r.duplicateIds?.length ?? 0) * 4 +
    (r.sparse ? 20 : 0)
  );
}

/**
 * Exécute la boucle universelle complète :
 * Passe 1 (SVG libre structuré) → Passe 2 (QA géométrique locale `getBBox` + auto-expand viewBox)
 * → Passe 3 optionnelle (planche côte à côte + 1 correction IA max, garde-fou anti-régression).
 */
export async function runUniversalFigurePipeline(o: {
  cfg: RobustCfg;
  description?: string;
  caption?: string;
  matiere?: string;
  discipline?: PipelineDiscipline;
  surroundingContext?: string;
  sourceImage?: RasterBytes;
  isCropped?: boolean;
  qaMode?: FigureQaMode;
  onStatus?: (msg: string) => void;
}): Promise<UniversalFigurePipelineResult> {
  const t0 = Date.now();
  const qaMode: FigureQaMode = o.qaMode ?? 'auto';
  let callsUsed = 0;
  let modelUsed: string | undefined;

  o.onStatus?.('Passe 1/3 · Génération du schéma vectoriel…');
  const genParts: unknown[] = [];
  if (o.sourceImage) {
    genParts.push({
      inlineData: {
        mimeType: o.sourceImage.mime,
        data: toBase64(o.sourceImage.data),
      },
    });
  }
  genParts.push({
    text: buildGenerationPrompt({
      description: o.description,
      caption: o.caption,
      matiere: o.matiere,
      discipline: o.discipline,
      surroundingContext: o.surroundingContext,
      hasImage: Boolean(o.sourceImage),
      isCropped: o.isCropped,
    }),
  });

  const r1 = await robustPost(o.cfg, {
    contents: [{ role: 'user', parts: genParts }],
    generationConfig: { temperature: 0.25, responseMimeType: 'text/plain' },
  });
  callsUsed++;
  modelUsed = o.cfg.models[0];
  if (r1.finishReason === 'MAX_TOKENS') throw new TruncatedError('Schéma SVG tronqué par Gemini.');
  const rawV1 = extractCleanSvg(r1.text);
  if (!rawV1) {
    throw new Error('Gemini n’a pas renvoyé de SVG valide (essaie de préciser la note ou garde « Mon schéma » nettoyé).');
  }

  // Passe 2 : QA géométrique déterministe en local (0 appel IA)
  o.onStatus?.('Passe 2/3 · Contrôle géométrique local…');
  let v1Svg = rawV1;
  let qaV1 = inspectSvgGeometry(v1Svg);
  let autoExpanded = false;

  const onlyOverflow = qaV1.overflows.length > 0 && qaV1.overlaps.length === 0 && !qaV1.sparse && qaV1.canAutoExpand && qaV1.suggestedViewBox;
  if (onlyOverflow && qaV1.suggestedViewBox) {
    const expanded = expandSvgViewBox(v1Svg, qaV1.suggestedViewBox);
    const expandedQa = inspectSvgGeometry(expanded);
    if (qaScore(expandedQa) < qaScore(qaV1)) {
      v1Svg = expanded;
      qaV1 = expandedQa;
      autoExpanded = true;
    }
  }

  // Passe 3 : QA visuelle côte à côte (déclenchée uniquement si besoin ou mode always)
  const shouldRunVisualQa = qaMode === 'always' || (qaMode === 'auto' && !qaV1.ok);
  if (!shouldRunVisualQa) {
    return {
      svg: v1Svg,
      v1Svg,
      qaV1,
      autoExpanded,
      ranVisualQa: false,
      visualQaVerdict: 'skipped',
      callsUsed,
      elapsedMs: Date.now() - t0,
      modelUsed,
    };
  }

  o.onStatus?.('Passe 3/3 · Vérification visuelle côte à côte…');
  const board = await composeSideBySideBoard(o.sourceImage, v1Svg);
  if (!board) {
    return {
      svg: v1Svg,
      v1Svg,
      qaV1,
      autoExpanded,
      ranVisualQa: false,
      visualQaVerdict: 'skipped',
      callsUsed,
      elapsedMs: Date.now() - t0,
      modelUsed,
    };
  }

  const qaParts: unknown[] = [
    {
      inlineData: {
        mimeType: board.mime,
        data: toBase64(board.data),
      },
    },
    {
      text: buildVisualQaPrompt({
        svg: v1Svg,
        issues: qaV1.issues,
        description: o.description || o.caption,
        discipline: o.discipline,
      }),
    },
  ];

  try {
    const r2 = await robustPost(o.cfg, {
      contents: [{ role: 'user', parts: qaParts }],
      generationConfig: { temperature: 0.1, responseMimeType: 'text/plain' },
    });
    callsUsed++;
    modelUsed = o.cfg.models[0] || modelUsed;
    const trimmed = r2.text.trim();
    if (/^`?OK`?\.?$/i.test(trimmed)) {
      return {
        svg: v1Svg,
        v1Svg,
        qaV1,
        autoExpanded,
        ranVisualQa: true,
        visualQaVerdict: 'ok',
        boardDataUrl: board.dataUrl,
        callsUsed,
        elapsedMs: Date.now() - t0,
        modelUsed,
      };
    }
    if (r2.finishReason === 'MAX_TOKENS') {
      return {
        svg: v1Svg,
        v1Svg,
        qaV1,
        autoExpanded,
        ranVisualQa: true,
        visualQaVerdict: 'kept_v1',
        boardDataUrl: board.dataUrl,
        callsUsed,
        elapsedMs: Date.now() - t0,
        modelUsed,
      };
    }
    let v2Svg = extractCleanSvg(trimmed);
    if (!v2Svg) {
      return {
        svg: v1Svg,
        v1Svg,
        qaV1,
        autoExpanded,
        ranVisualQa: true,
        visualQaVerdict: 'kept_v1',
        boardDataUrl: board.dataUrl,
        callsUsed,
        elapsedMs: Date.now() - t0,
        modelUsed,
      };
    }
    let qaV2 = inspectSvgGeometry(v2Svg);
    if (qaV2.overflows.length > 0 && qaV2.overlaps.length === 0 && qaV2.canAutoExpand && qaV2.suggestedViewBox) {
      const expanded2 = expandSvgViewBox(v2Svg, qaV2.suggestedViewBox);
      const eq2 = inspectSvgGeometry(expanded2);
      if (qaScore(eq2) <= qaScore(qaV2)) {
        v2Svg = expanded2;
        qaV2 = eq2;
      }
    }

    // Garde-fou anti-régression : ne garde pas une v2 cassée ou nettement plus dégradée
    if (qaScore(qaV2) > qaScore(qaV1) + 5 || (qaV2.sparse && !qaV1.sparse)) {
      return {
        svg: v1Svg,
        v1Svg,
        v2Svg,
        qaV1,
        qaV2,
        autoExpanded,
        ranVisualQa: true,
        visualQaVerdict: 'kept_v1',
        boardDataUrl: board.dataUrl,
        callsUsed,
        elapsedMs: Date.now() - t0,
        modelUsed,
      };
    }

    return {
      svg: v2Svg,
      v1Svg,
      v2Svg,
      qaV1,
      qaV2,
      autoExpanded,
      ranVisualQa: true,
      visualQaVerdict: 'corrected',
      boardDataUrl: board.dataUrl,
      callsUsed,
      elapsedMs: Date.now() - t0,
      modelUsed,
    };
  } catch {
    return {
      svg: v1Svg,
      v1Svg,
      qaV1,
      autoExpanded,
      ranVisualQa: true,
      visualQaVerdict: 'kept_v1',
      boardDataUrl: board.dataUrl,
      callsUsed,
      elapsedMs: Date.now() - t0,
      modelUsed,
    };
  }
}
