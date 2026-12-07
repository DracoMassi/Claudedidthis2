import { PDFDocument } from 'pdf-lib';

export type ScanFilter = 'net' | 'tableau' | 'couleur' | 'original';
export type ScanCompressionPreset = 'hq' | 'balanced' | 'compact';

export type NormalizedPoint = { x: number; y: number };
/** Ordre strict : Haut-Gauche, Haut-Droit, Bas-Droit, Bas-Gauche en coordonnées normalisées [0..1]. */
export type ScanQuad = [NormalizedPoint, NormalizedPoint, NormalizedPoint, NormalizedPoint];

export const DEFAULT_SCAN_QUAD: ScanQuad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

export const COMPRESSION_PRESETS: Record<
  ScanCompressionPreset,
  { label: string; maxSide: number; quality: number; hint: string }
> = {
  hq: {
    label: 'Haute netteté',
    maxSide: 2100,
    quality: 0.9,
    hint: 'Texte très fin, annotations denses',
  },
  balanced: {
    label: 'Équilibrée',
    maxSide: 1600,
    quality: 0.78,
    hint: 'Netteté optimale et PDF léger',
  },
  compact: {
    label: 'Compact (30+ p. / Gemini)',
    maxSide: 1200,
    quality: 0.62,
    hint: 'Gros polycopiés sous la limite de 18 Mo',
  },
};

export type EnhancedScan = {
  blob: Blob;
  dataUrl: string;
  width: number;
  height: number;
};

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function isFullQuad(quad?: ScanQuad): boolean {
  if (!quad) return true;
  const eps = 0.005;
  return (
    Math.abs(quad[0].x) < eps &&
    Math.abs(quad[0].y) < eps &&
    Math.abs(quad[1].x - 1) < eps &&
    Math.abs(quad[1].y) < eps &&
    Math.abs(quad[2].x - 1) < eps &&
    Math.abs(quad[2].y - 1) < eps &&
    Math.abs(quad[3].x) < eps &&
    Math.abs(quad[3].y - 1) < eps
  );
}

/**
 * Résout une homographie 3×3 (stockée sur 8 paramètres [a..h], i=1) envoyant les 4 coins
 * du rectangle destination (0,0)-(dstW,dstH) vers les 4 coins source `srcQuad`.
 */
export function solveHomography(srcQuad: ScanQuad, dstW: number, dstH: number): number[] {
  const dst: [number, number][] = [
    [0, 0],
    [dstW, 0],
    [dstW, dstH],
    [0, dstH],
  ];
  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const [x, y] = dst[i];
    const u = srcQuad[i].x;
    const v = srcQuad[i].y;
    A.push([x, y, 1, 0, 0, 0, -x * u, -y * u]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -x * v, -y * v]);
    b.push(v);
  }

  // Élimination de Gauss avec pivot partiel sur matrice 8×8
  const n = 8;
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(A[col][col]);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(A[r][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-10) {
      return [1, 0, 0, 0, 1, 0, 0, 0];
    }
    if (pivotRow !== col) {
      [A[col], A[pivotRow]] = [A[pivotRow], A[col]];
      [b[col], b[pivotRow]] = [b[pivotRow], b[col]];
    }
    const piv = A[col][col];
    for (let j = col; j < n; j++) A[col][j] /= piv;
    b[col] /= piv;

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = A[r][col];
      if (Math.abs(factor) < 1e-12) continue;
      for (let j = col; j < n; j++) A[r][j] -= factor * A[col][j];
      b[r] -= factor * b[col];
    }
  }
  return b;
}

/**
 * Redresse une perspective à partir d'un quadrilatère en pixels source (`quadPx`)
 * vers un buffer RGBA `dstW × dstH` par interpolation bilinéaire.
 */
export function warpPerspectivePixels(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  quadPx: ScanQuad,
  dstW: number,
  dstH: number,
): Uint8ClampedArray {
  const h = solveHomography(quadPx, dstW, dstH);
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  const maxX = srcW - 1;
  const maxY = srcH - 1;

  for (let dy = 0; dy < dstH; dy++) {
    for (let dx = 0; dx < dstW; dx++) {
      const denom = h[6] * dx + h[7] * dy + 1;
      const sx = (h[0] * dx + h[1] * dy + h[2]) / denom;
      const sy = (h[3] * dx + h[4] * dy + h[5]) / denom;

      const cx = sx < 0 ? 0 : sx > maxX ? maxX : sx;
      const cy = sy < 0 ? 0 : sy > maxY ? maxY : sy;
      const x0 = Math.floor(cx);
      const y0 = Math.floor(cy);
      const x1 = Math.min(maxX, x0 + 1);
      const y1 = Math.min(maxY, y0 + 1);
      const fx = cx - x0;
      const fy = cy - y0;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;
      const outIdx = (dy * dstW + dx) * 4;

      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      out[outIdx] = clampByte(src[i00] * w00 + src[i10] * w10 + src[i01] * w01 + src[i11] * w11);
      out[outIdx + 1] = clampByte(src[i00 + 1] * w00 + src[i10 + 1] * w10 + src[i01 + 1] * w01 + src[i11 + 1] * w11);
      out[outIdx + 2] = clampByte(src[i00 + 2] * w00 + src[i10 + 2] * w10 + src[i01 + 2] * w01 + src[i11 + 2] * w11);
      out[outIdx + 3] = 255;
    }
  }
  return out;
}

/**
 * Détecte heuristiquement les 4 coins d'une feuille claire sur un fond contrasté
 * à partir d'une carte de luminance réduite (`w × h`).
 */
export function detectCornersFromLuma(luma: Float32Array, w: number, h: number): ScanQuad {
  const fallback: ScanQuad = [
    { x: 0.05, y: 0.05 },
    { x: 0.95, y: 0.05 },
    { x: 0.95, y: 0.95 },
    { x: 0.05, y: 0.95 },
  ];
  if (w < 12 || h < 12) return fallback;

  // Estimation de la luminance centrale (supposée être la feuille) et du bord (fond de table)
  let centerSum = 0;
  let centerCount = 0;
  for (let y = Math.floor(h * 0.3); y < Math.floor(h * 0.7); y++) {
    for (let x = Math.floor(w * 0.3); x < Math.floor(w * 0.7); x++) {
      centerSum += luma[y * w + x];
      centerCount++;
    }
  }
  let borderSum = 0;
  let borderCount = 0;
  for (let x = 0; x < w; x++) {
    borderSum += luma[x] + luma[(h - 1) * w + x];
    borderCount += 2;
  }
  for (let y = 1; y < h - 1; y++) {
    borderSum += luma[y * w] + luma[y * w + (w - 1)];
    borderCount += 2;
  }
  const centerMean = centerSum / Math.max(1, centerCount);
  const borderMean = borderSum / Math.max(1, borderCount);

  if (centerMean - borderMean < 18) {
    return fallback;
  }

  const threshold = borderMean + (centerMean - borderMean) * 0.45;
  const targets: [number, number][] = [
    [0, 0],
    [w - 1, 0],
    [w - 1, h - 1],
    [0, h - 1],
  ];
  const bestDist = [Infinity, Infinity, Infinity, Infinity];
  const bestPt: NormalizedPoint[] = [...fallback];

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const val = luma[y * w + x];
      if (val < threshold) continue;
      // Vérifie que c'est bien proche d'un bord de la feuille (voisinage pas tout uniforme)
      const left = luma[y * w + (x - 1)];
      const right = luma[y * w + (x + 1)];
      const top = luma[(y - 1) * w + x];
      const bot = luma[(y + 1) * w + x];
      const isPageEdge = left < threshold || right < threshold || top < threshold || bot < threshold;
      if (!isPageEdge) continue;

      for (let k = 0; k < 4; k++) {
        const dx = x - targets[k][0];
        const dy = y - targets[k][1];
        const d2 = dx * dx + dy * dy;
        if (d2 < bestDist[k]) {
          bestDist[k] = d2;
          bestPt[k] = {
            x: clamp01(x / (w - 1)),
            y: clamp01(y / (h - 1)),
          };
        }
      }
    }
  }

  if (bestDist.some((d) => !Number.isFinite(d))) return fallback;
  return [bestPt[0], bestPt[1], bestPt[2], bestPt[3]];
}

async function drawRotatedImage(
  input: Blob,
  rotation: number,
  maxSide: number,
): Promise<{ canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }> {
  const rot = ((rotation % 360) + 360) % 360;
  const url = URL.createObjectURL(input);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image illisible pour le scan.'));
      el.src = url;
    });

    const srcW = img.naturalWidth || img.width || 1200;
    const srcH = img.naturalHeight || img.height || 1600;
    const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
    const drawW = Math.max(1, Math.round(srcW * scale));
    const drawH = Math.max(1, Math.round(srcH * scale));
    const swap = rot === 90 || rot === 270;

    const canvas = document.createElement('canvas');
    canvas.width = swap ? drawH : drawW;
    canvas.height = swap ? drawW : drawH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canevas indisponible.');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
    return { canvas, ctx };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Génère un aperçu brut (non recadré, pivoté) et détecte automatiquement les 4 coins du document. */
export async function prepareCropPreview(
  input: Blob,
  rotation = 0,
): Promise<{ dataUrl: string; detectedQuad: ScanQuad }> {
  const { canvas, ctx } = await drawRotatedImage(input, rotation, 720);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.8);

  // Downsample sur ~140px pour détecter rapidement les bords
  const smallSide = 140;
  const scale = Math.min(1, smallSide / Math.max(canvas.width, canvas.height));
  const sw = Math.max(16, Math.round(canvas.width * scale));
  const sh = Math.max(16, Math.round(canvas.height * scale));
  const smallCanvas = document.createElement('canvas');
  smallCanvas.width = sw;
  smallCanvas.height = sh;
  const sctx = smallCanvas.getContext('2d');
  if (!sctx) return { dataUrl, detectedQuad: DEFAULT_SCAN_QUAD };
  sctx.drawImage(canvas, 0, 0, sw, sh);
  const imgData = sctx.getImageData(0, 0, sw, sh).data;
  const luma = new Float32Array(sw * sh);
  for (let i = 0; i < sw * sh; i++) {
    const k = i * 4;
    luma[i] = 0.299 * imgData[k] + 0.587 * imgData[k + 1] + 0.114 * imgData[k + 2];
  }
  // Ignore la détection s'il n'y a pas d'ctx valide sur l'original
  void ctx;
  return { dataUrl, detectedQuad: detectCornersFromLuma(luma, sw, sh) };
}

/**
 * Applique rotation, redressement de perspective 4 coins (homographie), filtre d'amélioration
 * (« Scanner iPhone ») et compression intelligente.
 */
export async function enhanceScanImage(
  input: Blob,
  opts: {
    filter: ScanFilter;
    rotation?: number;
    quad?: ScanQuad;
    compression?: ScanCompressionPreset;
  },
): Promise<EnhancedScan> {
  const preset = COMPRESSION_PRESETS[opts.compression ?? 'hq'];
  const { canvas: srcCanvas, ctx: srcCtx } = await drawRotatedImage(input, opts.rotation ?? 0, preset.maxSide);

  let workCanvas = srcCanvas;
  let workCtx = srcCtx;

  if (opts.quad && !isFullQuad(opts.quad)) {
    const sw = srcCanvas.width;
    const sh = srcCanvas.height;
    const quadPx: ScanQuad = [
      { x: opts.quad[0].x * sw, y: opts.quad[0].y * sh },
      { x: opts.quad[1].x * sw, y: opts.quad[1].y * sh },
      { x: opts.quad[2].x * sw, y: opts.quad[2].y * sh },
      { x: opts.quad[3].x * sw, y: opts.quad[3].y * sh },
    ];
    const dist = (a: NormalizedPoint, b: NormalizedPoint) => Math.hypot(b.x - a.x, b.y - a.y);
    const estW = Math.round(Math.max(dist(quadPx[0], quadPx[1]), dist(quadPx[3], quadPx[2])));
    const estH = Math.round(Math.max(dist(quadPx[0], quadPx[3]), dist(quadPx[1], quadPx[2])));
    const scale = Math.min(1, preset.maxSide / Math.max(1, estW, estH));
    const dstW = Math.max(32, Math.round(estW * scale));
    const dstH = Math.max(32, Math.round(estH * scale));

    const srcPixels = srcCtx.getImageData(0, 0, sw, sh).data;
    const warped = warpPerspectivePixels(srcPixels, sw, sh, quadPx, dstW, dstH);

    const outCanvas = document.createElement('canvas');
    outCanvas.width = dstW;
    outCanvas.height = dstH;
    const outCtx = outCanvas.getContext('2d');
    if (outCtx) {
      const outData = outCtx.createImageData(dstW, dstH);
      outData.data.set(warped);
      outCtx.putImageData(outData, 0, 0);
      workCanvas = outCanvas;
      workCtx = outCtx;
    }
  }

  if (opts.filter !== 'original') {
    const imgData = workCtx.getImageData(0, 0, workCanvas.width, workCanvas.height);
    const d = imgData.data;

    // Échantillonnage rapide pour estimer le blanc du papier (88e centile) et les ombres (6e centile)
    const lumSample: number[] = [];
    const step = Math.max(4, Math.floor(d.length / (4 * 4000)) * 4);
    for (let i = 0; i + 2 < d.length; i += step) {
      lumSample.push(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    }
    lumSample.sort((a, b) => a - b);
    const lo = lumSample[Math.floor(lumSample.length * 0.06)] ?? 25;
    const hi = lumSample[Math.floor(lumSample.length * 0.88)] ?? 230;
    const span = Math.max(45, hi - lo);

    for (let i = 0; i + 2 < d.length; i += 4) {
      if (opts.filter === 'net') {
        const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        let norm = ((g - lo) / span) * 255;
        // Courbe en S douce qui blanchit le papier tout en gardant l'encre très nette
        norm = norm > 185 ? 255 : norm < 70 ? norm * 0.55 : ((norm - 70) / 115) * 215 + 35;
        const b = clampByte(norm);
        d[i] = b;
        d[i + 1] = b;
        d[i + 2] = b;
      } else if (opts.filter === 'tableau') {
        const factor = 255 / span;
        d[i] = clampByte((d[i] - lo) * factor * 1.08);
        d[i + 1] = clampByte((d[i + 1] - lo) * factor * 1.08);
        d[i + 2] = clampByte((d[i + 2] - lo) * factor * 1.08);
      } else {
        const factor = 250 / span;
        d[i] = clampByte((d[i] - lo * 0.7) * factor);
        d[i + 1] = clampByte((d[i + 1] - lo * 0.7) * factor);
        d[i + 2] = clampByte((d[i + 2] - lo * 0.7) * factor);
      }
    }
    workCtx.putImageData(imgData, 0, 0);
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    workCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Encodage du scan impossible.'))),
      'image/jpeg',
      preset.quality,
    );
  });
  const dataUrl = workCanvas.toDataURL('image/jpeg', Math.min(0.85, preset.quality));
  return { blob, dataUrl, width: workCanvas.width, height: workCanvas.height };
}

/** Estime le poids final du PDF assemblé à partir des images compressées. */
export function estimateScanPdfBytes(pages: { blob: Pick<Blob, 'size'> }[]): number {
  if (!pages.length) return 0;
  return pages.reduce((acc, p) => acc + p.blob.size, 1400 + pages.length * 420);
}

export function formatScanSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} Mo`;
}

/**
 * Assemble plusieurs pages scannées (JPEG ou PNG) en un seul document PDF A4 propre,
 * prêt pour la transcription de cours ou la génération de flashcards.
 */
export async function buildScanPdf(pages: { blob: Blob }[]): Promise<Uint8Array> {
  if (!pages.length) throw new Error('Aucune page scannée à assembler.');
  const doc = await PDFDocument.create();
  const A4_W = 595.28;
  const A4_H = 841.89;

  for (const p of pages) {
    const bytes = new Uint8Array(await p.blob.arrayBuffer());
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    const embedded = isPng ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
    const landscape = embedded.width > embedded.height;
    const pageW = landscape ? A4_H : A4_W;
    const pageH = landscape ? A4_W : A4_H;
    const margin = 18;
    const maxW = pageW - margin * 2;
    const maxH = pageH - margin * 2;
    const ratio = Math.min(maxW / embedded.width, maxH / embedded.height);
    const drawW = embedded.width * ratio;
    const drawH = embedded.height * ratio;
    const page = doc.addPage([pageW, pageH]);
    page.drawImage(embedded, {
      x: (pageW - drawW) / 2,
      y: (pageH - drawH) / 2,
      width: drawW,
      height: drawH,
    });
  }

  return doc.save();
}
