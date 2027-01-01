import {
  defaultParamValues,
  fmt,
  getValidParams,
  graphProblems,
  graphToSvg,
  type Graphe,
} from '../graph/plot';
import { sanitizeSvg } from '../render/sanitizeSvg';
import {
  extractSvgLabel,
  isSafeRasterDataUrl,
  type FigureActionPayload,
  type FigureChoice,
  type ParsedFigureBlock,
} from './figureBlocks';
import { parseChronoBlock, chronoSpecToSvg } from './chronoSvg';
import {
  parseBodeBlock,
  bodeSpecToSvg,
  parseBlocBlock,
  blocSpecToSvg,
  parseLiaisonBlock,
  liaisonSpecToSvg,
} from './siSvg';
import { parseSmilesBlock, smilesSpecToSvg } from './smilesSvg';
import { annotateSvgDarkTone } from './svgDarkMode';

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const wrapSvg = (w: number, h: number, label: string, inner: string): string =>
  sanitizeSvg(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="${esc(label)}" font-family="Melbourne, 'IBM Plex Sans', 'Inter Variable', Inter, system-ui, -apple-system, sans-serif">${inner}</svg>`,
  );

// ─────────────────────────────────────────────────────────────────────────────
// Primitives schémas électriques (IEC / CPGE)
// ─────────────────────────────────────────────────────────────────────────────

function resistorH(x: number, y: number, label = 'R'): string {
  return [
    `<line x1="${x}" y1="${y}" x2="${x + 18}" y2="${y}" stroke="#1E293B" stroke-width="2.4"/>`,
    `<rect x="${x + 18}" y="${y - 9}" width="48" height="18" rx="2" fill="#FFFFFF" stroke="#1E293B" stroke-width="2.4"/>`,
    `<line x1="${x + 66}" y1="${y}" x2="${x + 84}" y2="${y}" stroke="#1E293B" stroke-width="2.4"/>`,
    `<text x="${x + 42}" y="${y - 16}" text-anchor="middle" font-size="16" font-weight="700" fill="#1E293B">${esc(label)}</text>`,
  ].join('');
}

function resistorV(x: number, y: number, label = 'R'): string {
  return [
    `<line x1="${x}" y1="${y}" x2="${x}" y2="${y + 18}" stroke="#1E293B" stroke-width="2.4"/>`,
    `<rect x="${x - 9}" y="${y + 18}" width="18" height="48" rx="2" fill="#FFFFFF" stroke="#1E293B" stroke-width="2.4"/>`,
    `<line x1="${x}" y1="${y + 66}" x2="${x}" y2="${y + 84}" stroke="#1E293B" stroke-width="2.4"/>`,
    `<text x="${x + 18}" y="${y + 47}" text-anchor="start" font-size="16" font-weight="700" fill="#1E293B">${esc(label)}</text>`,
  ].join('');
}

function capacitorH(x: number, y: number, label = 'C'): string {
  return [
    `<line x1="${x}" y1="${y}" x2="${x + 36}" y2="${y}" stroke="#1E293B" stroke-width="2.4"/>`,
    `<line x1="${x + 36}" y1="${y - 16}" x2="${x + 36}" y2="${y + 16}" stroke="#0A66C2" stroke-width="3"/>`,
    `<line x1="${x + 48}" y1="${y - 16}" x2="${x + 48}" y2="${y + 16}" stroke="#0A66C2" stroke-width="3"/>`,
    `<line x1="${x + 48}" y1="${y}" x2="${x + 84}" y2="${y}" stroke="#1E293B" stroke-width="2.4"/>`,
    `<text x="${x + 42}" y="${y - 22}" text-anchor="middle" font-size="16" font-weight="700" fill="#0A66C2">${esc(label)}</text>`,
  ].join('');
}

function capacitorV(x: number, y: number, label = 'C'): string {
  return [
    `<line x1="${x}" y1="${y}" x2="${x}" y2="${y + 36}" stroke="#1E293B" stroke-width="2.4"/>`,
    `<line x1="${x - 16}" y1="${y + 36}" x2="${x + 16}" y2="${y + 36}" stroke="#0A66C2" stroke-width="3"/>`,
    `<line x1="${x - 16}" y1="${y + 48}" x2="${x + 16}" y2="${y + 48}" stroke="#0A66C2" stroke-width="3"/>`,
    `<line x1="${x}" y1="${y + 48}" x2="${x}" y2="${y + 84}" stroke="#1E293B" stroke-width="2.4"/>`,
    `<text x="${x + 22}" y="${y + 47}" text-anchor="start" font-size="16" font-weight="700" fill="#0A66C2">${esc(label)}</text>`,
  ].join('');
}

function inductorH(x: number, y: number, label = 'L'): string {
  return [
    `<line x1="${x}" y1="${y}" x2="${x + 14}" y2="${y}" stroke="#1E293B" stroke-width="2.4"/>`,
    `<path d="M${x + 14},${y} a7,9 0 0,1 14,0 a7,9 0 0,1 14,0 a7,9 0 0,1 14,0 a7,9 0 0,1 14,0" fill="none" stroke="#7C011D" stroke-width="2.6"/>`,
    `<line x1="${x + 70}" y1="${y}" x2="${x + 84}" y2="${y}" stroke="#1E293B" stroke-width="2.4"/>`,
    `<text x="${x + 42}" y="${y - 16}" text-anchor="middle" font-size="16" font-weight="700" fill="#7C011D">${esc(label)}</text>`,
  ].join('');
}

function inductorV(x: number, y: number, label = 'L'): string {
  return [
    `<line x1="${x}" y1="${y}" x2="${x}" y2="${y + 14}" stroke="#1E293B" stroke-width="2.4"/>`,
    `<path d="M${x},${y + 14} a9,7 0 0,1 0,14 a9,7 0 0,1 0,14 a9,7 0 0,1 0,14 a9,7 0 0,1 0,14" fill="none" stroke="#7C011D" stroke-width="2.6"/>`,
    `<line x1="${x}" y1="${y + 70}" x2="${x}" y2="${y + 84}" stroke="#1E293B" stroke-width="2.4"/>`,
    `<text x="${x + 18}" y="${y + 47}" text-anchor="start" font-size="16" font-weight="700" fill="#7C011D">${esc(label)}</text>`,
  ].join('');
}

function switchH(x: number, y: number, closed: boolean, label = ''): string {
  const arm = closed
    ? `<line x1="${x + 22}" y1="${y}" x2="${x + 62}" y2="${y}" stroke="#16A34A" stroke-width="3"/>`
    : `<line x1="${x + 22}" y1="${y}" x2="${x + 58}" y2="${y - 18}" stroke="#DC2626" stroke-width="2.8"/>`;
  return [
    `<line x1="${x}" y1="${y}" x2="${x + 22}" y2="${y}" stroke="#1E293B" stroke-width="2.4"/>`,
    arm,
    `<circle cx="${x + 22}" cy="${y}" r="3.5" fill="#FFFFFF" stroke="#1E293B" stroke-width="2"/>`,
    `<circle cx="${x + 62}" cy="${y}" r="3.5" fill="#FFFFFF" stroke="#1E293B" stroke-width="2"/>`,
    `<line x1="${x + 62}" y1="${y}" x2="${x + 84}" y2="${y}" stroke="#1E293B" stroke-width="2.4"/>`,
    label ? `<text x="${x + 42}" y="${y - 22}" text-anchor="middle" font-size="13.5" font-weight="600" fill="#475569">${esc(label)}</text>` : '',
  ].join('');
}

function switchV(x: number, y: number, closed: boolean, label = ''): string {
  const arm = closed
    ? `<line x1="${x}" y1="${y + 22}" x2="${x}" y2="${y + 62}" stroke="#16A34A" stroke-width="3"/>`
    : `<line x1="${x}" y1="${y + 22}" x2="${x + 18}" y2="${y + 58}" stroke="#DC2626" stroke-width="2.8"/>`;
  return [
    `<line x1="${x}" y1="${y}" x2="${x}" y2="${y + 22}" stroke="#1E293B" stroke-width="2.4"/>`,
    arm,
    `<circle cx="${x}" cy="${y + 22}" r="3.5" fill="#FFFFFF" stroke="#1E293B" stroke-width="2"/>`,
    `<circle cx="${x}" cy="${y + 62}" r="3.5" fill="#FFFFFF" stroke="#1E293B" stroke-width="2"/>`,
    `<line x1="${x}" y1="${y + 62}" x2="${x}" y2="${y + 84}" stroke="#1E293B" stroke-width="2.4"/>`,
    label ? `<text x="${x + 24}" y="${y + 46}" text-anchor="start" font-size="13.5" font-weight="600" fill="#475569">${esc(label)}</text>` : '',
  ].join('');
}

function voltageArrowV(x: number, yTop: number, yBot: number, label: string, color = '#DD0033', side: 'left' | 'right' = 'left'): string {
  const xText = side === 'left' ? x - 12 : x + 12;
  const anchor = side === 'left' ? 'end' : 'start';
  return [
    `<line x1="${x}" y1="${yBot}" x2="${x}" y2="${yTop + 8}" stroke="${color}" stroke-width="2"/>`,
    `<polygon points="${x},${yTop} ${x - 4.5},${yTop + 10} ${x + 4.5},${yTop + 10}" fill="${color}"/>`,
    `<text x="${xText}" y="${(yTop + yBot) / 2 + 5}" text-anchor="${anchor}" font-size="16" font-weight="700" font-style="italic" fill="${color}">${esc(label)}</text>`,
  ].join('');
}

function currentArrowH(x: number, y: number, label = 'i'): string {
  return [
    `<polygon points="${x + 8},${y} ${x - 2},${y - 4.5} ${x - 2},${y + 4.5}" fill="#0A66C2"/>`,
    `<text x="${x + 3}" y="${y - 10}" text-anchor="middle" font-size="15" font-weight="700" font-style="italic" fill="#0A66C2">${esc(label)}</text>`,
  ].join('');
}

function groundSymbol(x: number, y: number): string {
  return [
    `<line x1="${x}" y1="${y}" x2="${x}" y2="${y + 10}" stroke="#1E293B" stroke-width="2.2"/>`,
    `<line x1="${x - 13}" y1="${y + 10}" x2="${x + 13}" y2="${y + 10}" stroke="#1E293B" stroke-width="2.2"/>`,
    `<line x1="${x - 8}" y1="${y + 15}" x2="${x + 8}" y2="${y + 15}" stroke="#1E293B" stroke-width="2"/>`,
    `<line x1="${x - 3}" y1="${y + 20}" x2="${x + 3}" y2="${y + 20}" stroke="#1E293B" stroke-width="1.8"/>`,
  ].join('');
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Diagramme de Bode (Gain en dB + Phase)
// ─────────────────────────────────────────────────────────────────────────────

type BodeKind = 'passe-bas' | 'passe-haut' | 'passe-bande' | 'coupe-bande' | 'ordre2-pb' | 'integrateur' | 'derivateur';

function detectBodeKind(d: string): BodeKind {
  if (/integrat/.test(d)) return 'integrateur';
  if (/derivat/.test(d)) return 'derivateur';
  if (/coupe.?bande|rejecteur/.test(d)) return 'coupe-bande';
  if (/passe.?bande/.test(d)) return 'passe-bande';
  if (/passe.?haut/.test(d)) return 'passe-haut';
  if (/ordre\s*2|second\s*ordre|reson|facteur de qualite|\bq\b/.test(d)) return 'ordre2-pb';
  return 'passe-bas';
}

export function bodeToSvg(desc: string, kindOverride?: BodeKind): string {
  const d = norm(desc);
  const kind = kindOverride ?? detectBodeKind(d);
  const onlyGain = /\bgain\b/.test(d) && !/\bphase\b/.test(d);
  const onlyPhase = /\bphase\b/.test(d) && !/\bgain\b/.test(d);
  const showGain = !onlyPhase;
  const showPhase = !onlyGain;

  const W = 720;
  const H = showGain && showPhase ? 390 : 220;
  const ML = 76;
  const MR = 36;
  const PW = W - ML - MR;
  const uMin = -2; // log10(w/wc) in [-2, 2]
  const uMax = 2;
  const sx = (u: number) => ML + ((u - uMin) / (uMax - uMin)) * PW;

  const gainVal = (u: number): number => {
    const x = Math.pow(10, u);
    if (kind === 'passe-bas') return -10 * Math.log10(1 + x * x);
    if (kind === 'passe-haut') return 20 * Math.log10(x) - 10 * Math.log10(1 + x * x);
    if (kind === 'ordre2-pb') {
      const Q = 2.4;
      const re = 1 - x * x;
      const im = x / Q;
      return -10 * Math.log10(re * re + im * im);
    }
    if (kind === 'passe-bande') {
      const Q = 1.6;
      const delta = Q * (x - 1 / x);
      return -10 * Math.log10(1 + delta * delta);
    }
    if (kind === 'coupe-bande') {
      const Q = 2;
      const num = Math.abs(1 - x * x);
      const den = Math.hypot(1 - x * x, x / Q);
      return 20 * Math.log10(Math.max(0.04, num / den));
    }
    if (kind === 'integrateur') return -20 * u;
    return 20 * u;
  };

  const phaseDeg = (u: number): number => {
    const x = Math.pow(10, u);
    if (kind === 'passe-bas') return (-Math.atan(x) * 180) / Math.PI;
    if (kind === 'passe-haut') return 90 - (Math.atan(x) * 180) / Math.PI;
    if (kind === 'ordre2-pb') {
      const Q = 2.4;
      let deg = (-Math.atan2(x / Q, 1 - x * x) * 180) / Math.PI;
      if (deg > 0) deg -= 180;
      return deg;
    }
    if (kind === 'passe-bande') {
      const Q = 1.6;
      return (-Math.atan(Q * (x - 1 / x)) * 180) / Math.PI;
    }
    if (kind === 'coupe-bande') {
      return x < 1 ? (-Math.atan(0.4 * x) * 180) / Math.PI : (Math.atan(0.4 / x) * 180) / Math.PI;
    }
    if (kind === 'integrateur') return -90;
    return 90;
  };

  const out: string[] = [];
  const subLabel =
    kind === 'passe-bas'
      ? 'Passe-bas (1er ordre)'
      : kind === 'passe-haut'
        ? 'Passe-haut (1er ordre)'
        : kind === 'ordre2-pb'
          ? 'Passe-bas (2nd ordre, Q > 1/√2)'
          : kind === 'passe-bande'
            ? 'Passe-bande'
            : kind === 'coupe-bande'
              ? 'Coupe-bande'
              : kind === 'integrateur'
                ? 'Intégrateur (−20 dB/déc)'
                : 'Dérivateur (+20 dB/déc)';
  out.push(`<text x="${ML}" y="22" font-size="14" font-weight="700" fill="#7C011D">Diagramme de Bode · ${esc(subLabel)}</text>`);

  const drawXGrid = (top: number, bot: number, showLabels: boolean) => {
    for (const u of [-2, -1, 0, 1, 2]) {
      const x = sx(u);
      const isCut = u === 0;
      out.push(
        `<line x1="${x}" y1="${top}" x2="${x}" y2="${bot}" stroke="${isCut ? '#DD0033' : '#E2E8F0'}" stroke-width="${isCut ? 1.4 : 1}" ${isCut ? 'stroke-dasharray="5 4"' : ''}/>`,
      );
      if (showLabels) {
        const txt = u === 0 ? 'ωc' : u === -1 ? '0,1·ωc' : u === -2 ? '0,01·ωc' : u === 1 ? '10·ωc' : '100·ωc';
        out.push(`<text x="${x}" y="${bot + 16}" text-anchor="middle" font-size="12" font-weight="${isCut ? '700' : '500'}" fill="${isCut ? '#DD0033' : '#475569'}">${txt}</text>`);
      }
    }
  };

  if (showGain) {
    const gt = 36;
    const gh = 138;
    const gb = gt + gh;
    const dbMin = -45;
    const dbMax = 15;
    const sy = (db: number) => gt + ((dbMax - Math.max(dbMin, Math.min(dbMax, db))) / (dbMax - dbMin)) * gh;

    out.push(`<rect x="${ML}" y="${gt}" width="${PW}" height="${gh}" fill="#FAFAFC" stroke="#CBD5E1" stroke-width="1"/>`);
    drawXGrid(gt, gb, !showPhase);
    for (const db of [0, -20, -40]) {
      const y = sy(db);
      out.push(`<line x1="${ML}" y1="${y}" x2="${ML + PW}" y2="${y}" stroke="${db === 0 ? '#94A3B8' : '#E2E8F0'}" stroke-width="${db === 0 ? 1.3 : 1}"/>`);
      out.push(`<text x="${ML - 8}" y="${y + 4}" text-anchor="end" font-size="12" fill="#475569">${db} dB</text>`);
    }
    out.push(`<text x="18" y="${gt + gh / 2}" text-anchor="middle" font-size="13" font-weight="700" fill="#1E293B" transform="rotate(-90 18 ${gt + gh / 2})">G (dB)</text>`);

    // Asymptotes
    const asymPts: [number, number][] =
      kind === 'passe-bas'
        ? [[-2, 0], [0, 0], [2, -40]]
        : kind === 'passe-haut'
          ? [[-2, -40], [0, 0], [2, 0]]
          : kind === 'ordre2-pb'
            ? [[-2, 0], [0, 0], [1.12, -45]]
            : kind === 'passe-bande'
              ? [[-2, -40], [0, 0], [2, -40]]
              : [];
    if (asymPts.length >= 2) {
      out.push(
        `<polyline points="${asymPts.map(([u, db]) => `${sx(u).toFixed(1)},${sy(db).toFixed(1)}`).join(' ')}" fill="none" stroke="#64748B" stroke-width="2" stroke-dasharray="7 5"/>`,
      );
    }

    // Courbe réelle
    const pts: string[] = [];
    for (let i = 0; i <= 160; i++) {
      const u = uMin + ((uMax - uMin) * i) / 160;
      const g = gainVal(u);
      if (g >= dbMin - 4 && g <= dbMax + 4) pts.push(`${sx(u).toFixed(1)},${sy(g).toFixed(1)}`);
    }
    out.push(`<polyline points="${pts.join(' ')}" fill="none" stroke="#DD0033" stroke-width="3" stroke-linejoin="round"/>`);

    // Marqueur -3 dB pour 1er ordre
    if (kind === 'passe-bas' || kind === 'passe-haut') {
      out.push(`<circle cx="${sx(0)}" cy="${sy(-3).toFixed(1)}" r="4" fill="#DD0033"/>`);
      out.push(`<text x="${sx(0) + 8}" y="${sy(-3) + 14}" font-size="11.5" font-weight="700" fill="#DD0033">−3 dB</text>`);
    }
  }

  if (showPhase) {
    const pt = showGain ? 204 : 42;
    const ph = 136;
    const pb = pt + ph;
    const pMin = kind === 'ordre2-pb' ? -190 : -110;
    const pMax = kind === 'passe-haut' || kind === 'passe-bande' || kind === 'derivateur' ? 110 : 20;
    const sy = (deg: number) => pt + ((pMax - deg) / (pMax - pMin)) * ph;

    out.push(`<rect x="${ML}" y="${pt}" width="${PW}" height="${ph}" fill="#FAFAFC" stroke="#CBD5E1" stroke-width="1"/>`);
    drawXGrid(pt, pb, true);
    const phaseTicks = kind === 'ordre2-pb' ? [0, -90, -180] : pMax > 50 ? [90, 0, -90] : [0, -45, -90];
    for (const deg of phaseTicks) {
      if (deg < pMin || deg > pMax) continue;
      const y = sy(deg);
      out.push(`<line x1="${ML}" y1="${y}" x2="${ML + PW}" y2="${y}" stroke="${deg === 0 ? '#94A3B8' : '#E2E8F0'}" stroke-width="1"/>`);
      const rad = deg === 0 ? '0' : deg === 90 ? '+π/2' : deg === -90 ? '−π/2' : deg === -180 ? '−π' : deg === -45 ? '−π/4' : `${deg}°`;
      out.push(`<text x="${ML - 8}" y="${y + 4}" text-anchor="end" font-size="12" fill="#475569">${rad}</text>`);
    }
    out.push(`<text x="18" y="${pt + ph / 2}" text-anchor="middle" font-size="13" font-weight="700" fill="#1E293B" transform="rotate(-90 18 ${pt + ph / 2})">φ (rad)</text>`);

    const pts: string[] = [];
    for (let i = 0; i <= 160; i++) {
      const u = uMin + ((uMax - uMin) * i) / 160;
      pts.push(`${sx(u).toFixed(1)},${sy(phaseDeg(u)).toFixed(1)}`);
    }
    out.push(`<polyline points="${pts.join(' ')}" fill="none" stroke="#0A66C2" stroke-width="3" stroke-linejoin="round"/>`);
    out.push(`<text x="${ML + PW}" y="${pb + 32}" text-anchor="end" font-size="12.5" font-style="italic" fill="#334155">log(ω / ωc)</text>`);
  }

  return wrapSvg(W, H, `Diagramme de Bode : ${desc}`, out.join(''));
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Circuits & schémas blocs
// ─────────────────────────────────────────────────────────────────────────────

export type CircuitPart = {
  type: 'R' | 'C' | 'L' | 'interrupteur_ouvert' | 'interrupteur_ferme' | 'fil' | 'bloc';
  position: 'serie' | 'parallele';
  label?: string;
};

export type CircuitSpec = {
  type?: 'circuit' | 'schema';
  legende?: string;
  entree?: string;
  sortie?: string;
  composants?: CircuitPart[];
};

function renderQuadripole(
  seriesEls: string[],
  shuntEls: string[],
  o: { entree?: string; sortie?: string; courant?: string; title?: string; note?: string },
): string {
  const W = 680;
  const H = o.note ? 250 : 224;
  const yTop = 66;
  const yBot = 178;
  const xIn = 96;
  const xNode = 390;
  const xOut = 560;
  const out: string[] = [];

  if (o.title) {
    out.push(`<text x="24" y="24" font-size="14" font-weight="700" fill="#7C011D">${esc(o.title)}</text>`);
  }

  // Bornes et fil de masse
  out.push(`<line x1="${xIn}" y1="${yBot}" x2="${xOut}" y2="${yBot}" stroke="#1E293B" stroke-width="2.4"/>`);
  out.push(`<circle cx="${xIn}" cy="${yTop}" r="4" fill="#FFFFFF" stroke="#1E293B" stroke-width="2.2"/>`);
  out.push(`<circle cx="${xIn}" cy="${yBot}" r="4" fill="#FFFFFF" stroke="#1E293B" stroke-width="2.2"/>`);
  out.push(`<circle cx="${xOut}" cy="${yTop}" r="4" fill="#FFFFFF" stroke="#1E293B" stroke-width="2.2"/>`);
  out.push(`<circle cx="${xOut}" cy="${yBot}" r="4" fill="#FFFFFF" stroke="#1E293B" stroke-width="2.2"/>`);
  out.push(groundSymbol(xNode, yBot));

  // Branche série entre xIn et xNode
  if (seriesEls.length === 0) {
    out.push(`<line x1="${xIn}" y1="${yTop}" x2="${xNode}" y2="${yTop}" stroke="#1E293B" stroke-width="2.4"/>`);
  } else if (seriesEls.length === 1) {
    out.push(`<line x1="${xIn}" y1="${yTop}" x2="${xIn + 100}" y2="${yTop}" stroke="#1E293B" stroke-width="2.4"/>`);
    out.push(seriesEls[0]);
    out.push(`<line x1="${xIn + 184}" y1="${yTop}" x2="${xNode}" y2="${yTop}" stroke="#1E293B" stroke-width="2.4"/>`);
  } else {
    out.push(`<line x1="${xIn}" y1="${yTop}" x2="${xIn + 36}" y2="${yTop}" stroke="#1E293B" stroke-width="2.4"/>`);
    out.push(seriesEls[0]);
    out.push(`<line x1="${xIn + 120}" y1="${yTop}" x2="${xIn + 150}" y2="${yTop}" stroke="#1E293B" stroke-width="2.4"/>`);
    out.push(seriesEls[1]);
    out.push(`<line x1="${xIn + 234}" y1="${yTop}" x2="${xNode}" y2="${yTop}" stroke="#1E293B" stroke-width="2.4"/>`);
  }

  // Fil vers la sortie + noeud de jonction
  out.push(`<line x1="${xNode}" y1="${yTop}" x2="${xOut}" y2="${yTop}" stroke="#1E293B" stroke-width="2.4"/>`);
  out.push(`<circle cx="${xNode}" cy="${yTop}" r="4.2" fill="#1E293B"/>`);
  out.push(`<circle cx="${xNode}" cy="${yBot}" r="4.2" fill="#1E293B"/>`);

  // Branche parallèle
  if (shuntEls.length > 0) {
    out.push(`<line x1="${xNode}" y1="${yTop}" x2="${xNode}" y2="${yTop + 14}" stroke="#1E293B" stroke-width="2.4"/>`);
    out.push(shuntEls[0]);
    out.push(`<line x1="${xNode}" y1="${yTop + 98}" x2="${xNode}" y2="${yBot}" stroke="#1E293B" stroke-width="2.4"/>`);
  }

  // Flèches de tension entrée / sortie et courant
  out.push(voltageArrowV(xIn - 22, yTop + 6, yBot - 6, o.entree ?? 'uₑ(t)', '#DD0033', 'left'));
  out.push(voltageArrowV(xOut + 22, yTop + 6, yBot - 6, o.sortie ?? 'uₛ(t)', '#0A66C2', 'right'));
  if (o.courant) out.push(currentArrowH(xIn + 18, yTop, o.courant));
  if (o.note) out.push(`<text x="${W / 2}" y="${H - 12}" text-anchor="middle" font-size="13.5" font-weight="600" fill="#475569">${esc(o.note)}</text>`);

  return wrapSvg(W, H, o.title ?? 'Schéma électrique', out.join(''));
}

export function circuitSpecToSvg(spec: CircuitSpec): string {
  const parts = spec.composants ?? [];
  const series = parts.filter((p) => p.position !== 'parallele');
  const shunt = parts.filter((p) => p.position === 'parallele');

  const drawH = (p: CircuitPart, x: number, y: number): string => {
    const lbl = p.label ?? '';
    if (p.type === 'R') return resistorH(x, y, lbl || 'R');
    if (p.type === 'C') return capacitorH(x, y, lbl || 'C');
    if (p.type === 'L') return inductorH(x, y, lbl || 'L');
    if (p.type === 'interrupteur_ouvert') return switchH(x, y, false, lbl);
    if (p.type === 'interrupteur_ferme') return switchH(x, y, true, lbl);
    if (p.type === 'bloc') {
      return [
        `<rect x="${x + 6}" y="${y - 18}" width="72" height="36" rx="8" fill="#FFFFFF" stroke="#0A66C2" stroke-width="2.2"/>`,
        `<text x="${x + 42}" y="${y + 5}" text-anchor="middle" font-size="14" font-weight="700" fill="#0A66C2">${esc(lbl || 'H')}</text>`,
      ].join('');
    }
    return `<line x1="${x}" y1="${y}" x2="${x + 84}" y2="${y}" stroke="#1E293B" stroke-width="2.4"/>`;
  };

  const drawV = (p: CircuitPart, x: number, y: number): string => {
    const lbl = p.label ?? '';
    if (p.type === 'R') return resistorV(x, y, lbl || 'R');
    if (p.type === 'C') return capacitorV(x, y, lbl || 'C');
    if (p.type === 'L') return inductorV(x, y, lbl || 'L');
    if (p.type === 'interrupteur_ouvert') return switchV(x, y, false, lbl);
    if (p.type === 'interrupteur_ferme') return switchV(x, y, true, lbl);
    return `<line x1="${x}" y1="${y}" x2="${x}" y2="${y + 84}" stroke="#1E293B" stroke-width="2.4"/>`;
  };

  const xIn = 96;
  const yTop = 66;
  const xNode = 390;
  const seriesSvgs =
    series.length <= 1
      ? series.map((p) => drawH(p, xIn + 100, yTop))
      : [drawH(series[0], xIn + 36, yTop), drawH(series[1], xIn + 150, yTop)];
  const shuntSvgs = shunt.slice(0, 1).map((p) => drawV(p, xNode, yTop + 14));

  return renderQuadripole(seriesSvgs, shuntSvgs, {
    entree: spec.entree ?? 'uₑ(t)',
    sortie: spec.sortie ?? 'uₛ(t)',
    courant: 'i',
    title: spec.legende,
  });
}

function circuitTextToSvg(desc: string): string {
  const d = norm(desc);
  const xIn = 96;
  const yTop = 66;
  const xNode = 390;

  // Cascade de deux filtres / suiveur AOP
  if (/cascade|suiveur|etage|h1.*h2|mise en cascade/.test(d)) {
    const hasSuiveur = /suiveur|aop|amplificateur/.test(d);
    const W = 700;
    const H = 190;
    const els: string[] = [
      `<text x="24" y="26" font-size="14" font-weight="700" fill="#7C011D">${hasSuiveur ? 'Mise en cascade avec étage suiveur (AOP idéal)' : 'Mise en cascade de deux filtres'}</text>`,
      `<text x="48" y="95" font-size="16" font-weight="700" font-style="italic" fill="#DD0033">Uₑ</text>`,
      `<line x1="76" y1="90" x2="128" y2="90" stroke="#1E293B" stroke-width="2.4"/>`,
      `<polygon points="128,90 118,85 118,95" fill="#1E293B"/>`,
      `<rect x="130" y="60" width="124" height="60" rx="10" fill="#FFFFFF" stroke="#1E293B" stroke-width="2.4"/>`,
      `<text x="192" y="96" text-anchor="middle" font-size="18" font-weight="700" fill="#1E293B">H₁(jω)</text>`,
      `<line x1="254" y1="90" x2="${hasSuiveur ? 310 : 410}" y2="90" stroke="#1E293B" stroke-width="2.4"/>`,
    ];
    if (hasSuiveur) {
      els.push(
        `<polygon points="312,58 312,122 372,90" fill="#F8FAFC" stroke="#0A66C2" stroke-width="2.5"/>`,
        `<text x="322" y="82" font-size="14" font-weight="700" fill="#0A66C2">+</text>`,
        `<text x="322" y="106" font-size="14" font-weight="700" fill="#0A66C2">−</text>`,
        `<polyline points="372,90 388,90 388,136 294,136 294,102 312,102" fill="none" stroke="#0A66C2" stroke-width="2"/>`,
        `<line x1="372" y1="90" x2="418" y2="90" stroke="#1E293B" stroke-width="2.4"/>`,
      );
    }
    els.push(
      `<polygon points="418,90 408,85 408,95" fill="#1E293B"/>`,
      `<rect x="420" y="60" width="124" height="60" rx="10" fill="#FFFFFF" stroke="#1E293B" stroke-width="2.4"/>`,
      `<text x="482" y="96" text-anchor="middle" font-size="18" font-weight="700" fill="#1E293B">H₂(jω)</text>`,
      `<line x1="544" y1="90" x2="604" y2="90" stroke="#1E293B" stroke-width="2.4"/>`,
      `<polygon points="604,90 594,85 594,95" fill="#0A66C2"/>`,
      `<text x="616" y="95" font-size="16" font-weight="700" font-style="italic" fill="#0A66C2">Uₛ</text>`,
      `<text x="350" y="168" text-anchor="middle" font-size="13.5" font-weight="600" fill="#475569">${hasSuiveur ? 'Impédance d’entrée infinie : H(jω) = H₁(jω) · H₂(jω)' : 'Attention au courant de sortie si aucune adaptation d’impédance'}</text>`,
    );
    return wrapSvg(W, H, `Schéma : ${desc}`, els.join(''));
  }

  // IRNF BF / HF (interrupteurs ouverts / fermés)
  if (/irnf|basse frequence|\bbf\b|haute frequence|\bhf\b|interrupteur/.test(d)) {
    const isHf = /\bhf\b|haute frequence/.test(d);
    const isPasseHaut = /passe.?haut|cr\b/.test(d);
    const isOpenSerie = /ouvert/.test(d) ? true : isHf ? false : isPasseHaut;
    const isOpenShunt = isPasseHaut ? false : isHf ? false : true;
    const serieSvg = isOpenSerie
      ? switchH(xIn + 100, yTop, false, isPasseHaut ? 'C (ouvert en BF)' : 'Interrupteur ouvert')
      : switchH(xIn + 100, yTop, true, 'Fil (C passant en HF)');
    const shuntSvg = isPasseHaut
      ? resistorV(xNode, yTop + 14, 'R')
      : switchV(xNode, yTop + 14, !isOpenShunt, isHf ? 'Fil (HF)' : 'C (ouvert en BF)');
    return renderQuadripole([serieSvg], [shuntSvg], {
      entree: 'uₑ',
      sortie: isHf && !isPasseHaut ? 'uₛ → 0' : isPasseHaut && !isHf ? 'uₛ → 0' : 'uₛ ≈ uₑ',
      title: isHf ? 'Comportement asymptotique Haute Fréquence (HF)' : 'Comportement asymptotique Basse Fréquence (BF)',
    });
  }

  // RLC
  if (/\brlc\b/.test(d)) {
    if (/passe.?bande/.test(d)) {
      return renderQuadripole([inductorH(xIn + 36, yTop, 'L'), capacitorH(xIn + 150, yTop, 'C')], [resistorV(xNode, yTop + 14, 'R')], {
        entree: 'uₑ(t)',
        sortie: 'uₛ(t)',
        courant: 'i',
        title: 'Filtre RLC série passe-bande',
      });
    }
    if (/passe.?haut/.test(d)) {
      return renderQuadripole([resistorH(xIn + 36, yTop, 'R'), capacitorH(xIn + 150, yTop, 'C')], [inductorV(xNode, yTop + 14, 'L')], {
        entree: 'uₑ(t)',
        sortie: 'uₛ(t)',
        courant: 'i',
        title: 'Filtre RLC passe-haut',
      });
    }
    return renderQuadripole([resistorH(xIn + 36, yTop, 'R'), inductorH(xIn + 150, yTop, 'L')], [capacitorV(xNode, yTop + 14, 'C')], {
      entree: 'uₑ(t)',
      sortie: 'uₛ(t) = u_C',
      courant: 'i',
      title: 'Filtre RLC série passe-bas (2nd ordre)',
    });
  }

  // RL
  if (/\brl\b/.test(d)) {
    if (/passe.?haut/.test(d)) {
      return renderQuadripole([resistorH(xIn + 100, yTop, 'R')], [inductorV(xNode, yTop + 14, 'L')], {
        entree: 'uₑ(t)',
        sortie: 'uₛ(t)',
        courant: 'i',
        title: 'Filtre RL passe-haut',
      });
    }
    return renderQuadripole([inductorH(xIn + 100, yTop, 'L')], [resistorV(xNode, yTop + 14, 'R')], {
      entree: 'uₑ(t)',
      sortie: 'uₛ(t)',
      courant: 'i',
      title: 'Filtre RL passe-bas',
    });
  }

  // CR / RC passe-haut
  if (/passe.?haut|\bcr\b/.test(d)) {
    return renderQuadripole([capacitorH(xIn + 100, yTop, 'C')], [resistorV(xNode, yTop + 14, 'R')], {
      entree: 'uₑ(t)',
      sortie: 'uₛ(t)',
      courant: 'i',
      title: 'Filtre RC passe-haut (1er ordre)',
    });
  }

  // Pont diviseur d'impédances
  if (/pont diviseur|diviseur|impedance|z1|z2/.test(d)) {
    return renderQuadripole([resistorH(xIn + 100, yTop, 'Z₁')], [resistorV(xNode, yTop + 14, 'Z₂')], {
      entree: 'Uₑ',
      sortie: 'Uₛ',
      courant: 'I',
      title: 'Pont diviseur de tension en régime sinusoïdal',
    });
  }

  // Quadripôle générique ou RC passe-bas par défaut si filtre/RC mentionné
  if (/\brc\b|passe.?bas|condensateur/.test(d)) {
    return renderQuadripole([resistorH(xIn + 100, yTop, 'R')], [capacitorV(xNode, yTop + 14, 'C')], {
      entree: 'uₑ(t)',
      sortie: 'uₛ(t)',
      courant: 'i',
      title: 'Filtre RC passe-bas (1er ordre)',
    });
  }

  // Quadripôle boîte noire
  const W = 640;
  const H = 190;
  const q = [
    `<text x="24" y="24" font-size="14" font-weight="700" fill="#7C011D">Quadripôle linéaire · Fonction de transfert</text>`,
    `<line x1="90" y1="74" x2="210" y2="74" stroke="#1E293B" stroke-width="2.4"/>`,
    `<line x1="90" y1="144" x2="210" y2="144" stroke="#1E293B" stroke-width="2.4"/>`,
    `<rect x="210" y="54" width="220" height="110" rx="12" fill="#FAFAFC" stroke="#1E293B" stroke-width="2.6"/>`,
    `<text x="320" y="106" text-anchor="middle" font-size="20" font-weight="700" fill="#1E293B">Filtre linéaire</text>`,
    `<text x="320" y="132" text-anchor="middle" font-size="15" font-weight="600" fill="#0A66C2">H(jω) = Uₛ / Uₑ</text>`,
    `<line x1="430" y1="74" x2="550" y2="74" stroke="#1E293B" stroke-width="2.4"/>`,
    `<line x1="430" y1="144" x2="550" y2="144" stroke="#1E293B" stroke-width="2.4"/>`,
    `<circle cx="90" cy="74" r="4" fill="#FFFFFF" stroke="#1E293B" stroke-width="2"/>`,
    `<circle cx="90" cy="144" r="4" fill="#FFFFFF" stroke="#1E293B" stroke-width="2"/>`,
    `<circle cx="550" cy="74" r="4" fill="#FFFFFF" stroke="#1E293B" stroke-width="2"/>`,
    `<circle cx="550" cy="144" r="4" fill="#FFFFFF" stroke="#1E293B" stroke-width="2"/>`,
    voltageArrowV(68, 78, 140, 'e(t)', '#DD0033', 'left'),
    voltageArrowV(572, 78, 140, 's(t)', '#0A66C2', 'right'),
    currentArrowH(142, 74, 'iₑ'),
  ];
  return wrapSvg(W, H, `Schéma : ${desc}`, q.join(''));
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Spectres fréquentiels (Fourier / raies / moyenneur)
// ─────────────────────────────────────────────────────────────────────────────

function spectrumToSvg(desc: string): string {
  const d = norm(desc);
  const W = 700;
  const H = 250;
  const ML = 64;
  const MR = 36;
  const MT = 38;
  const MB = 48;
  const PW = W - ML - MR;
  const PH = H - MT - MB;
  const y0 = MT + PH;

  const isMoyenneur = /moyenneur|sinc|porte/.test(d);
  const hasFilter = /filtr|passe.?bas|coupe/.test(d) || isMoyenneur;

  const out: string[] = [
    `<text x="${ML}" y="22" font-size="14" font-weight="700" fill="#7C011D">${isMoyenneur ? 'Spectre et gabarit d’un filtre moyenneur / passe-bas' : 'Spectre fréquentiel (analyse harmonique)'}</text>`,
    `<line x1="${ML}" y1="${y0}" x2="${ML + PW}" y2="${y0}" stroke="#1E293B" stroke-width="2.2"/>`,
    `<line x1="${ML}" y1="${MT}" x2="${ML}" y2="${y0}" stroke="#1E293B" stroke-width="2.2"/>`,
    `<text x="${ML + PW}" y="${y0 + 26}" text-anchor="end" font-size="13" font-style="italic" fill="#1E293B">f</text>`,
    `<text x="${ML - 10}" y="${MT + 10}" text-anchor="end" font-size="13" font-weight="700" fill="#1E293B">Amplitude</text>`,
  ];

  // Raies harmoniques f0, 2f0, 3f0, 5f0...
  const harmonics = [
    { f: 0.08, a: 0.35, label: '0' },
    { f: 0.22, a: 0.92, label: 'f₀' },
    { f: 0.38, a: 0.36, label: '2f₀' },
    { f: 0.54, a: 0.48, label: '3f₀' },
    { f: 0.70, a: 0.22, label: '4f₀' },
    { f: 0.86, a: 0.28, label: '5f₀' },
  ];
  for (const h of harmonics) {
    const x = ML + h.f * PW;
    const y = y0 - h.a * (PH - 16);
    const attenuated = hasFilter && h.f > 0.35;
    const col = attenuated ? '#94A3B8' : '#0A66C2';
    out.push(`<line x1="${x}" y1="${y0}" x2="${x}" y2="${y}" stroke="${col}" stroke-width="${attenuated ? 2.4 : 3.4}"/>`);
    out.push(`<circle cx="${x}" cy="${y}" r="4" fill="${col}"/>`);
    out.push(`<text x="${x}" y="${y0 + 18}" text-anchor="middle" font-size="12.5" font-weight="600" fill="#334155">${h.label}</text>`);
  }

  if (hasFilter) {
    const envPts: string[] = [];
    for (let i = 0; i <= 120; i++) {
      const t = i / 120;
      const g = isMoyenneur
        ? t === 0
          ? 1
          : Math.abs(Math.sin(t * Math.PI * 2.6) / (t * Math.PI * 2.6))
        : 1 / Math.sqrt(1 + Math.pow(t / 0.32, 4));
      const x = ML + t * PW;
      const y = y0 - g * (PH - 12);
      envPts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    out.push(`<polyline points="${envPts.join(' ')}" fill="none" stroke="#DD0033" stroke-width="2.5" stroke-dasharray="6 4"/>`);
    out.push(`<text x="${ML + 190}" y="${MT + 18}" font-size="12.5" font-weight="700" fill="#DD0033">|H(f)| · gabarit du filtre</text>`);
  }

  return wrapSvg(W, H, `Spectre : ${desc}`, out.join(''));
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Signaux temporels & chronogrammes
// ─────────────────────────────────────────────────────────────────────────────

function waveformToSvg(desc: string): string {
  const d = norm(desc);
  const W = 700;
  const H = 240;
  const ML = 56;
  const MR = 32;
  const MT = 40;
  const MB = 38;
  const PW = W - ML - MR;
  const PH = H - MT - MB;
  const yc = MT + PH / 2;

  const isSquare = /creneau|carre|rectangul/.test(d);
  const isTriangle = /triangl/.test(d);
  const isStep = /echelon|indiciel/.test(d);

  const out: string[] = [
    `<text x="${ML}" y="22" font-size="14" font-weight="700" fill="#7C011D">${isSquare ? 'Signal créneau et réponse filtrée' : isTriangle ? 'Signal triangulaire' : isStep ? 'Réponse indicielle' : 'Signaux temporels e(t) et s(t)'}</text>`,
    `<line x1="${ML}" y1="${yc}" x2="${ML + PW}" y2="${yc}" stroke="#94A3B8" stroke-width="1.5"/>`,
    `<line x1="${ML}" y1="${MT}" x2="${ML}" y2="${MT + PH}" stroke="#1E293B" stroke-width="2.2"/>`,
    `<text x="${ML + PW}" y="${yc + 18}" text-anchor="end" font-size="13" font-style="italic" fill="#1E293B">t</text>`,
  ];

  const amp = PH * 0.38;
  const inPts: string[] = [];
  const outPts: string[] = [];

  for (let i = 0; i <= 200; i++) {
    const t = (i / 200) * 3; // 3 périodes
    const x = ML + (i / 200) * PW;
    let vin = 0;
    let vout = 0;
    const frac = t - Math.floor(t);
    if (isSquare) {
      vin = frac < 0.5 ? 1 : -1;
      vout = frac < 0.5 ? 1 - 1.6 * Math.exp(-frac * 6) : -1 + 1.6 * Math.exp(-(frac - 0.5) * 6);
    } else if (isTriangle) {
      vin = frac < 0.5 ? -1 + 4 * frac : 3 - 4 * frac;
      vout = 0.72 * Math.sin(2 * Math.PI * t - 0.25);
    } else if (isStep) {
      vin = t < 0.35 ? 0 : 1;
      vout = t < 0.35 ? 0 : 1 - Math.exp(-(t - 0.35) * 3.5);
    } else {
      vin = Math.sin(2 * Math.PI * t);
      vout = 0.58 * Math.sin(2 * Math.PI * t - 0.9);
    }
    inPts.push(`${x.toFixed(1)},${(yc - vin * amp).toFixed(1)}`);
    outPts.push(`${x.toFixed(1)},${(yc - vout * amp).toFixed(1)}`);
  }

  out.push(`<polyline points="${inPts.join(' ')}" fill="none" stroke="#94A3B8" stroke-width="2.2" stroke-dasharray="6 4"/>`);
  out.push(`<polyline points="${outPts.join(' ')}" fill="none" stroke="#DD0033" stroke-width="3" stroke-linejoin="round"/>`);
  out.push(`<text x="${ML + 14}" y="${MT + 12}" font-size="12.5" font-weight="700" fill="#64748B">— — Entrée e(t)</text>`);
  out.push(`<text x="${ML + 150}" y="${MT + 12}" font-size="12.5" font-weight="700" fill="#DD0033">─── Sortie s(t)</text>`);

  return wrapSvg(W, H, `Chronogramme : ${desc}`, out.join(''));
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. Courbes mathématiques & Fallback lisible
// ─────────────────────────────────────────────────────────────────────────────

function mathCurveFromDesc(desc: string): string | null {
  const d = norm(desc);
  let expr = '';
  let xmin = -3;
  let xmax = 3;
  let ymin = -2;
  let ymax = 4;
  let label = 'y = f(x)';

  if (/\bexp\b|exponentiell/.test(d)) {
    expr = 'exp(x)';
    xmin = -2.5;
    xmax = 2;
    ymin = -0.5;
    ymax = 6;
    label = 'exp(x)';
  } else if (/\bln\b|logarithm/.test(d)) {
    expr = 'ln(x)';
    xmin = 0.1;
    xmax = 5;
    ymin = -2.5;
    ymax = 2.5;
    label = 'ln(x)';
  } else if (/\bsin\b|sinus/.test(d)) {
    expr = 'sin(x)';
    xmin = -6.3;
    xmax = 6.3;
    ymin = -1.5;
    ymax = 1.5;
    label = 'sin(x)';
  } else if (/\bcos\b|cosinus/.test(d)) {
    expr = 'cos(x)';
    xmin = -6.3;
    xmax = 6.3;
    ymin = -1.5;
    ymax = 1.5;
    label = 'cos(x)';
  } else if (/\bparabole\b|x\^2|x²/.test(d)) {
    expr = 'x^2';
    xmin = -2.5;
    xmax = 2.5;
    ymin = -0.5;
    ymax = 6;
    label = 'x²';
  } else if (/\barctan\b/.test(d)) {
    expr = 'arctan(x)';
    xmin = -5;
    xmax = 5;
    ymin = -2;
    ymax = 2;
    label = 'arctan(x)';
  }

  if (!expr) return null;
  const g: Graphe = {
    type: 'graphe',
    legende: desc,
    axes: { x: { min: xmin, max: xmax, label: 'x' }, y: { min: ymin, max: ymax, label: 'y' }, grille: true },
    courbes: [{ expr, label, style: 'plein' }],
  };
  return sanitizeSvg(graphToSvg(g));
}

function sieveOfEratosthenesToSvg(desc: string): string {
  const d = norm(desc).replace(/\$/g, '');
  const rangeMatch =
    d.match(/\bde\s+\d+\s*(?:a|-|–|au)\s*(\d+)\b/) ??
    d.match(/\b1\s*[-–]\s*(\d+)\b/) ??
    d.match(/(?:jusqu'?\s*a|limite|inferieurs?\s+a|moins\s+de)\s*(\d+)\b/) ??
    d.match(/\b(\d{2,3})\b/);
  const rawN = rangeMatch ? Number.parseInt(rangeMatch[1], 10) : 50;
  const n = Number.isFinite(rawN) ? Math.min(120, Math.max(10, rawN)) : 50;

  const smallestFactor = new Int32Array(n + 1);
  for (let p = 2; p * p <= n; p++) {
    if (smallestFactor[p] === 0) {
      for (let m = p * p; m <= n; m += p) {
        if (smallestFactor[m] === 0) smallestFactor[m] = p;
      }
    }
  }

  let primeCount = 0;
  for (let k = 2; k <= n; k++) {
    if (smallestFactor[k] === 0) primeCount++;
  }
  const maxFactor = Math.floor(Math.sqrt(n));
  const sievePrimes: number[] = [];
  for (let p = 2; p <= maxFactor; p++) {
    if (smallestFactor[p] === 0) sievePrimes.push(p);
  }

  const factorColor = (f: number): string => {
    if (f === 2) return '#3B82F6';
    if (f === 3) return '#D97706';
    if (f === 5) return '#059669';
    return '#64748B';
  };

  const cols = 10;
  const rows = Math.ceil(n / cols);
  const cellW = 54;
  const cellH = 44;
  const gap = 6;
  const gridW = cols * cellW + (cols - 1) * gap;
  const W = 680;
  const padX = Math.round((W - gridW) / 2);
  const headerH = 66;
  const gridH = rows * cellH + (rows - 1) * gap;
  const legendY = headerH + gridH + 18;
  const H = legendY + 46;

  const cells: string[] = [];
  for (let k = 1; k <= n; k++) {
    const idx = k - 1;
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = padX + col * (cellW + gap);
    const y = headerH + row * (cellH + gap);
    const cx = x + cellW / 2;
    const cy = y + cellH / 2;

    if (k === 1) {
      cells.push(
        `<rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" rx="8" fill="#F1F5F9" stroke="#94A3B8" stroke-width="1.2" stroke-dasharray="4 3"/>`,
        `<line x1="${x + 10}" y1="${y + cellH - 9}" x2="${x + cellW - 10}" y2="${y + 9}" stroke="#94A3B8" stroke-width="1.4" stroke-linecap="round"/>`,
        `<text x="${cx}" y="${cy + 5.5}" text-anchor="middle" font-size="15" font-weight="600" fill="#64748B">1</text>`,
      );
    } else if (smallestFactor[k] === 0) {
      cells.push(
        `<rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" rx="8" fill="#FFF1F2" stroke="#FECDD3" stroke-width="1"/>`,
        `<circle cx="${cx}" cy="${cy}" r="16.5" fill="#DD0033"/>`,
        `<text x="${cx}" y="${cy + 5.5}" text-anchor="middle" font-size="14.5" font-weight="700" fill="#FFFFFF">${k}</text>`,
      );
    } else {
      const f = smallestFactor[k];
      const sc = factorColor(f);
      cells.push(
        `<rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" rx="8" fill="#F8FAFC" stroke="#E2E8F0" stroke-width="1"/>`,
        `<text x="${cx}" y="${cy + 5.5}" text-anchor="middle" font-size="14.5" font-weight="500" fill="#94A3B8">${k}</text>`,
        `<line x1="${x + 11}" y1="${y + cellH - 10}" x2="${x + cellW - 11}" y2="${y + 10}" stroke="${sc}" stroke-width="1.8" stroke-opacity="0.65" stroke-linecap="round"/>`,
      );
    }
  }

  const subtitle =
    sievePrimes.length > 0
      ? `${primeCount} nombres premiers — multiples barrés pour p ≤ ⌊√${n}⌋ (${sievePrimes.join(', ')})`
      : `${primeCount} nombres premiers`;

  const factorChips: string[] = [];
  let fx = padX + 188;
  const shownFactors = sievePrimes.filter((p) => p <= 5);
  const hasHigher = sievePrimes.some((p) => p >= 7);
  for (const p of shownFactors) {
    const col = factorColor(p);
    factorChips.push(
      `<line x1="${fx}" y1="${legendY + 28}" x2="${fx + 14}" y2="${legendY + 18}" stroke="${col}" stroke-width="2" stroke-linecap="round"/>`,
      `<text x="${fx + 19}" y="${legendY + 27}" font-size="11.5" font-weight="600" fill="#475569">×${p}</text>`,
    );
    fx += 48;
  }
  if (hasHigher) {
    factorChips.push(
      `<line x1="${fx}" y1="${legendY + 28}" x2="${fx + 14}" y2="${legendY + 18}" stroke="#64748B" stroke-width="2" stroke-linecap="round"/>`,
      `<text x="${fx + 19}" y="${legendY + 27}" font-size="11.5" font-weight="600" fill="#475569">×7+</text>`,
    );
  }

  const inner = [
    `<rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="12" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="1"/>`,
    `<text x="${W / 2}" y="28" text-anchor="middle" font-size="16" font-weight="700" fill="#0F172A">Crible d’Ératosthène (1 à ${n})</text>`,
    `<text x="${W / 2}" y="48" text-anchor="middle" font-size="12.5" font-weight="500" fill="#475569">${esc(subtitle)}</text>`,
    ...cells,
    `<line x1="${padX}" y1="${legendY - 4}" x2="${W - padX}" y2="${legendY - 4}" stroke="#E2E8F0" stroke-width="1"/>`,
    `<circle cx="${padX + 10}" cy="${legendY + 23}" r="7.5" fill="#DD0033"/>`,
    `<text x="${padX + 24}" y="${legendY + 27}" font-size="11.5" font-weight="600" fill="#1E293B">Premiers (${primeCount})</text>`,
    `<rect x="${padX + 120}" y="${legendY + 15}" width="16" height="16" rx="4" fill="#F1F5F9" stroke="#94A3B8" stroke-width="1" stroke-dasharray="3 2"/>`,
    `<line x1="${padX + 123}" y1="${legendY + 28}" x2="${padX + 133}" y2="${legendY + 18}" stroke="#94A3B8" stroke-width="1.2"/>`,
    `<text x="${padX + 142}" y="${legendY + 27}" font-size="11.5" font-weight="600" fill="#475569">1 (exclu)</text>`,
    ...factorChips,
  ].join('');

  return wrapSvg(W, H, `Crible d’Ératosthène de 1 à ${n}`, inner);
}

function fallbackDiagramSvg(desc: string): string {
  const W = 680;
  const H = 148;
  const short = desc.length > 96 ? `${desc.slice(0, 93)}…` : desc;
  const inner = [
    `<rect x="14" y="14" width="${W - 28}" height="${H - 28}" rx="12" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.5" stroke-dasharray="6 4"/>`,
    `<g transform="translate(34, 42)" stroke="#DD0033" stroke-width="2.4" fill="none">`,
    `<rect x="0" y="0" width="64" height="64" rx="10" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="1.5"/>`,
    `<polyline points="10,48 24,30 38,38 54,16" stroke="#DD0033" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`,
    `<circle cx="24" cy="30" r="3" fill="#DD0033" stroke="none"/>`,
    `<circle cx="38" cy="38" r="3" fill="#0A66C2" stroke="none"/>`,
    `</g>`,
    `<text x="118" y="64" font-size="13" font-weight="700" letter-spacing="0.04em" fill="#7C011D">SCHÉMA DU COURS</text>`,
    `<text x="118" y="90" font-size="14.5" font-weight="500" fill="#1E293B">${esc(short)}</text>`,
  ].join('');
  return wrapSvg(W, H, `Schéma : ${desc}`, inner).replace(
    '<svg ',
    '<svg data-figure-fallback="1" ',
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Points d'entrée publics pour preview.ts
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Synthétise un schéma SVG propre à partir d'une légende `[Figure : ...]`,
 * `[Schéma : ...]`, `[Graphe : ...]` ou `[Circuit : ...]`.
 */
export function descriptionToFigureSvg(description: string): string {
  const d = norm(description);
  if (/bode|asymptot|gain.*db|db.*dec|diagramme de phase|phase.*omega/.test(d)) {
    return bodeToSvg(description);
  }
  if (/spectre|fourier|harmonique|raie|peigne|moyenneur/.test(d)) {
    return spectrumToSvg(description);
  }
  if (/creneau|carre|triangul|chronogramme|echelon|indiciel|signal temporel|oscillogram/.test(d)) {
    return waveformToSvg(description);
  }
  if (
    /circuit|filtre|\brc\b|\brl\b|\brlc\b|\bcr\b|irnf|interrupteur|pont diviseur|suiveur|aop|cascade|quadripole|bobine|condensateur|resistance|impedance/.test(
      d,
    )
  ) {
    return circuitTextToSvg(description);
  }
  if (/crible|eratosth|nombres?\s+premiers?\s+de\s+1/.test(d)) {
    return sieveOfEratosthenesToSvg(description);
  }
  const mathSvg = mathCurveFromDesc(description);
  if (mathSvg) return mathSvg;
  return fallbackDiagramSvg(description);
}

export type FigureRenderContext = {
  interactive?: boolean;
  interactiveGraphs?: boolean;
  onFigureAction?: (action: FigureActionPayload) => void;
  hasSource?: boolean;
  generatingKey?: string | null;
};

function parseLenientJson(raw: string): Record<string, unknown> | null {
  const normalized = raw
    .trim()
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/,\s*([}\]])/g, '$1');
  if (!normalized) return null;

  const candidates = [normalized];
  if (!normalized.startsWith('{') && normalized.endsWith('}') && /^"[^"]+"\s*:/.test(normalized)) {
    candidates.push(`{\n${normalized}`);
  }
  const firstBrace = normalized.indexOf('{');
  const lastBrace = normalized.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(normalized.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Essaie la variante suivante
    }
  }
  return null;
}

function hasValidGraphAxes(parsed: Record<string, unknown>): boolean {
  const axes = parsed.axes as { x?: { min?: unknown; max?: unknown }; y?: { min?: unknown; max?: unknown } } | undefined;
  const xMin = Number(axes?.x?.min);
  const xMax = Number(axes?.x?.max);
  const yMin = Number(axes?.y?.min);
  const yMax = Number(axes?.y?.max);
  return Number.isFinite(xMin) && Number.isFinite(xMax) && Number.isFinite(yMin) && Number.isFinite(yMax) && xMin < xMax && yMin < yMax;
}

function hasGraphContent(parsed: Record<string, unknown>): boolean {
  return (
    (Array.isArray(parsed.courbes) && parsed.courbes.length > 0) ||
    (Array.isArray(parsed.points) && parsed.points.length > 0) ||
    (Array.isArray(parsed.droites) && parsed.droites.length > 0) ||
    (Array.isArray(parsed.zones) && parsed.zones.length > 0)
  );
}

/**
 * Rend un bloc de code spécialisé (`graphe`, `circuit`, `schema`, `svg`) en élément `<figure class="md-figure">`,
 * ou `null` si le bloc n'est pas un schéma / contient du JSON invalide à afficher en code brut.
 */
export function renderCodeFigure(langRaw: string, rawCode: string, ctx?: FigureRenderContext): HTMLElement | null {
  const lang = norm(langRaw).split(/\s+/)[0] ?? '';
  const code = rawCode.trim();
  if (!code) return null;

  if (lang === 'svg' || (!lang && /<\/svg>\s*$/i.test(code) && /<(?:line|rect|circle|ellipse|path|polygon|polyline|g|text)\b/i.test(code))) {
    const normalized = /^<svg\b/i.test(code)
      ? code
      : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 260">${code.replace(/<\/svg>\s*$/i, '')}</svg>`;
    const clean = sanitizeSvg(normalized);
    if (!clean) return null;
    const caption = extractSvgLabel(clean) || 'Illustration vectorielle';
    return buildFigureEl(clean, caption, {
      rawKind: 'svg',
      desc: caption,
      ctx,
    });
  }

  if (lang === 'chrono' || lang === 'chronogramme' || lang === 'wavedrom') {
    const spec = parseChronoBlock(code);
    if (spec) {
      const svg = chronoSpecToSvg(spec);
      if (svg) return buildFigureEl(svg, spec.legende ?? 'Chronogramme logique');
    }
    return null;
  }

  if (lang === 'chimie' || lang === 'smiles' || lang === 'molecule' || lang === 'mol') {
    const spec = parseSmilesBlock(code);
    if (spec) {
      const rendered = smilesSpecToSvg(spec);
      if (rendered) return buildFigureEl(rendered.svg, rendered.caption);
    }
    return null;
  }

  if (lang === 'bode') {
    const spec = parseBodeBlock(code);
    if (spec) {
      const svg = bodeSpecToSvg(spec);
      if (svg) return buildFigureEl(svg, spec.legende ?? 'Diagramme de Bode');
    }
    return null;
  }

  if (lang === 'bloc' || lang === 'schema-bloc' || lang === 'asservissement') {
    const spec = parseBlocBlock(code);
    if (spec) {
      const svg = blocSpecToSvg(spec);
      if (svg) return buildFigureEl(svg, spec.legende ?? 'Schéma-bloc');
    }
    return null;
  }

  if (lang === 'liaison' || lang === 'liaisons' || lang === 'cinematique') {
    const spec = parseLiaisonBlock(code);
    if (spec) {
      const svg = liaisonSpecToSvg(spec);
      if (svg) return buildFigureEl(svg, spec.legende ?? 'Liaisons mécaniques');
    }
    return null;
  }

  const isExplicitGraph = lang === 'graphe' || lang === 'graph';
  const isMaybeJson = lang === 'json' || lang === '';
  if (isExplicitGraph || isMaybeJson) {
    const parsed = parseLenientJson(code);
    if (parsed && (isExplicitGraph || (parsed.type === 'graphe') || (hasValidGraphAxes(parsed) && hasGraphContent(parsed)))) {
      const g: Graphe = {
        ...(parsed as Partial<Graphe>),
        type: 'graphe',
        axes: {
          ...((parsed.axes as Graphe['axes']) ?? ({} as Graphe['axes'])),
          x: {
            ...((parsed.axes as Graphe['axes'])?.x),
            min: Number((parsed.axes as Graphe['axes'])?.x?.min),
            max: Number((parsed.axes as Graphe['axes'])?.x?.max),
          },
          y: {
            ...((parsed.axes as Graphe['axes'])?.y),
            min: Number((parsed.axes as Graphe['axes'])?.y?.min),
            max: Number((parsed.axes as Graphe['axes'])?.y?.max),
          },
        },
      };
      if (graphProblems(g).length === 0 || hasValidGraphAxes(g as unknown as Record<string, unknown>)) {
        const svg = sanitizeSvg(graphToSvg(g));
        if (svg) {
          const cap = typeof parsed.legende === 'string' ? parsed.legende : 'Graphe';
          const allowInteractiveGraph = (ctx?.interactiveGraphs ?? ctx?.interactive) !== false;
          if (allowInteractiveGraph && getValidParams(g).length > 0) {
            return buildInteractiveGraphFigureEl(svg, cap, g);
          }
          return buildFigureEl(svg, cap);
        }
      }
    }
    if (isExplicitGraph) return null;
  }

  if (lang === 'circuit' || lang === 'schema' || isMaybeJson) {
    const parsed = parseLenientJson(code);
    if (parsed && Array.isArray(parsed.composants)) {
      const spec = parsed as unknown as CircuitSpec;
      const svg = circuitSpecToSvg(spec);
      if (svg) return buildFigureEl(svg, spec.legende ?? 'Schéma');
    } else if (lang === 'circuit' || lang === 'schema') {
      // Si ce n'est pas du JSON, on interprète le texte du bloc comme description de schéma
      const svg = descriptionToFigureSvg(code);
      if (svg) {
        const cap = code.split('\n')[0] ?? 'Schéma';
        return buildFigureEl(svg, cap, { rawKind: 'placeholder', desc: cap, ctx });
      }
    }
  }

  return null;
}

function makeActionBtn(label: string, onClick: () => void, opts?: { primary?: boolean; pressed?: boolean; disabled?: boolean; title?: string }): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = opts?.primary ? 'md-figure-btn is-primary' : opts?.pressed ? 'md-figure-btn is-active' : 'md-figure-btn';
  btn.textContent = label;
  if (typeof opts?.pressed === 'boolean') btn.setAttribute('aria-pressed', String(opts.pressed));
  if (opts?.disabled) btn.disabled = true;
  if (opts?.title) btn.title = opts.title;
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onClick();
  });
  return btn;
}

const cleanFigureCaption = (caption: string): string =>
  caption.replace(/\$\s*(\d+)\s*\$/g, '$1').trim();

function computeDefaultParamStep(min: number, max: number): number {
  const raw = (max - min) / 100;
  if (!(raw > 0) || !Number.isFinite(raw)) return 0.1;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const r = raw / mag;
  const mult = r <= 1 ? 1 : r <= 2 ? 2 : r <= 5 ? 5 : 10;
  return Number((mult * mag).toPrecision(6));
}

function stepDecimals(step: number): number {
  const s = step.toString();
  if (s.includes('e-')) return Math.min(6, Number(s.split('e-')[1]) || 0);
  const dot = s.indexOf('.');
  return dot >= 0 ? Math.min(6, s.length - dot - 1) : 0;
}

/** Construit un bloc `<figure>` pour un graphe paramétré avec curseurs en direct et animation Play/Pause. */
function buildInteractiveGraphFigureEl(
  initialSvg: string,
  caption: string,
  graph: Graphe,
): HTMLElement {
  const params = getValidParams(graph);
  const initialValues = defaultParamValues(graph);
  const values: Record<string, number> = { ...initialValues };
  let activeParam = params[0]?.nom ?? '';
  let rafId = 0;
  let lastTs = 0;
  let direction = 1;
  let playing = false;

  const fig = document.createElement('figure');
  fig.className = 'md-figure md-figure-interactive';

  const canvas = document.createElement('div');
  canvas.className = 'md-figure-canvas';
  canvas.innerHTML = sanitizeSvg(initialSvg);
  fig.append(canvas);

  const niceCap = cleanFigureCaption(caption);
  if (niceCap) {
    const cap = document.createElement('figcaption');
    cap.className = 'md-figure-cap';
    cap.textContent = niceCap;
    fig.append(cap);
  }

  const bar = document.createElement('div');
  bar.className = 'md-graph-anim-bar';
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Paramètres interactifs du graphe');

  const head = document.createElement('div');
  head.className = 'md-graph-anim-head';

  const playBtn = document.createElement('button');
  playBtn.type = 'button';
  playBtn.className = 'md-figure-btn md-graph-anim-play';
  playBtn.textContent = '▶ Animer';
  playBtn.setAttribute('aria-pressed', 'false');
  playBtn.title = 'Faire varier automatiquement le paramètre sélectionné';

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'md-figure-btn md-graph-anim-reset';
  resetBtn.textContent = '↺ Réinitialiser';
  resetBtn.title = 'Revenir aux valeurs par défaut';

  head.append(playBtn);
  if (params.length > 1) {
    const hint = document.createElement('span');
    hint.className = 'md-graph-anim-hint';
    hint.textContent = 'Clique sur un paramètre pour l’animer';
    head.append(hint);
  }
  head.append(resetBtn);
  bar.append(head);

  const rowsWrap = document.createElement('div');
  rowsWrap.className = 'md-graph-anim-rows';

  const controls = new Map<
    string,
    {
      input: HTMLInputElement;
      output: HTMLOutputElement;
      pickBtn?: HTMLButtonElement;
      min: number;
      max: number;
      step: number;
      decimals: number;
    }
  >();

  const formatFor = (v: number, decimals: number) => fmt(Number(v.toFixed(decimals)));

  const redraw = () => {
    const clean = sanitizeSvg(graphToSvg(graph, undefined, values));
    if (clean) canvas.innerHTML = clean;
  };

  const syncPickButtons = () => {
    controls.forEach((ctrl, nom) => {
      if (!ctrl.pickBtn) return;
      const isSelected = nom === activeParam;
      ctrl.pickBtn.classList.toggle('is-selected', isSelected);
      ctrl.pickBtn.setAttribute('aria-pressed', String(isSelected));
    });
  };

  const stop = () => {
    playing = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    lastTs = 0;
    playBtn.textContent = '▶ Animer';
    playBtn.classList.remove('is-active');
    playBtn.setAttribute('aria-pressed', 'false');
  };

  const tick = (ts: number) => {
    if (!playing || !fig.isConnected) {
      stop();
      return;
    }
    const ctrl = controls.get(activeParam);
    if (!ctrl) {
      stop();
      return;
    }
    if (!lastTs) lastTs = ts;
    const dt = Math.min(50, Math.max(0, ts - lastTs));
    lastTs = ts;
    const range = ctrl.max - ctrl.min;
    const sweepMs = 4200;
    let next = (values[activeParam] ?? ctrl.min) + direction * (range * dt) / sweepMs;
    if (next >= ctrl.max) {
      next = ctrl.max;
      direction = -1;
    } else if (next <= ctrl.min) {
      next = ctrl.min;
      direction = 1;
    }
    values[activeParam] = next;
    ctrl.input.value = String(next);
    ctrl.output.textContent = formatFor(next, ctrl.decimals);
    redraw();
    rafId = requestAnimationFrame(tick);
  };

  const start = () => {
    if (!activeParam || !controls.has(activeParam)) return;
    playing = true;
    lastTs = 0;
    playBtn.textContent = '⏸ Pause';
    playBtn.classList.add('is-active');
    playBtn.setAttribute('aria-pressed', 'true');
    rafId = requestAnimationFrame(tick);
  };

  playBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (playing) stop();
    else start();
  });

  resetBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    stop();
    direction = 1;
    controls.forEach((ctrl, nom) => {
      const def = initialValues[nom] ?? ctrl.min;
      values[nom] = def;
      ctrl.input.value = String(def);
      ctrl.output.textContent = formatFor(def, ctrl.decimals);
    });
    redraw();
  });

  params.forEach((p, idx) => {
    const step = p.pas ?? computeDefaultParamStep(p.min, p.max);
    const decimals = stepDecimals(step);
    const initial = values[p.nom] ?? p.min;
    const displayLabel = p.label || p.nom;
    const inputId = `seq-gp-${idx}-${p.nom}`;

    const row = document.createElement('div');
    row.className = 'md-graph-param-row';

    let pickBtn: HTMLButtonElement | undefined;
    if (params.length > 1) {
      pickBtn = document.createElement('button');
      pickBtn.type = 'button';
      pickBtn.className = 'md-graph-param-pick';
      pickBtn.textContent = displayLabel;
      pickBtn.title = `Sélectionner ${displayLabel} pour l’animation`;
      pickBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        activeParam = p.nom;
        syncPickButtons();
      });
      row.append(pickBtn);
    } else {
      const label = document.createElement('label');
      label.className = 'md-graph-param-label';
      label.htmlFor = inputId;
      label.textContent = displayLabel;
      row.append(label);
    }

    const input = document.createElement('input');
    input.type = 'range';
    input.id = inputId;
    input.className = 'md-graph-param-slider';
    input.min = String(p.min);
    input.max = String(p.max);
    input.step = String(step);
    input.value = String(initial);
    input.setAttribute('aria-label', `Paramètre ${displayLabel}`);

    const output = document.createElement('output');
    output.className = 'md-graph-param-val';
    output.textContent = formatFor(initial, decimals);

    input.addEventListener('input', (e) => {
      e.stopPropagation();
      const v = Number(input.value);
      if (!Number.isFinite(v)) return;
      if (playing && activeParam === p.nom) stop();
      values[p.nom] = v;
      output.textContent = formatFor(v, decimals);
      redraw();
    });

    row.append(input, output);
    rowsWrap.append(row);
    controls.set(p.nom, { input, output, pickBtn, min: p.min, max: p.max, step, decimals });
  });

  syncPickButtons();
  bar.append(rowsWrap);
  fig.append(bar);
  return fig;
}

function setFigureBusyDom(fig: HTMLElement, busy: boolean, statusText?: string): void {
  fig.classList.toggle('is-busy', busy);
  fig.setAttribute('aria-busy', busy ? 'true' : 'false');

  const canvas = fig.querySelector<HTMLElement>('.md-figure-canvas');
  let overlay = canvas?.querySelector<HTMLElement>('.md-figure-busy-overlay') ?? null;
  if (busy && canvas) {
    fig.querySelector('.md-figure-inline-error')?.remove();
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.className = 'md-figure-busy-overlay';
      overlay.setAttribute('role', 'status');
      overlay.setAttribute('aria-live', 'polite');
      const spinner = document.createElement('span');
      spinner.className = 'md-figure-busy-spinner';
      spinner.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span');
      label.className = 'md-figure-busy-label';
      overlay.append(spinner, label);
      canvas.append(overlay);
    }
    const label = overlay.querySelector<HTMLElement>('.md-figure-busy-label');
    if (label) label.textContent = statusText || 'Régénération en cours…';
  } else {
    overlay?.remove();
  }

  fig.querySelectorAll<HTMLButtonElement>('.md-figure-actions button').forEach((btn) => {
    btn.disabled = busy;
    if (btn.dataset.figureRegen === '1') {
      if (busy) {
        if (!btn.dataset.idleLabel) btn.dataset.idleLabel = btn.textContent || '';
        btn.textContent = btn.dataset.busyLabel || 'Régénération…';
      } else if (btn.dataset.idleLabel) {
        btn.textContent = btn.dataset.idleLabel;
      }
    }
  });
}

/** Met à jour l'état visuel de régénération directement dans le DOM sans vider la prévisualisation ni remonter le scroll. */
export function syncFigureBusyState(container: HTMLElement | null, busyKey: string | null, statusText?: string): void {
  if (!container) return;
  container.querySelectorAll<HTMLElement>('figure[data-figure-busy-key]').forEach((fig) => {
    const match = Boolean(busyKey && fig.dataset.figureBusyKey === busyKey);
    setFigureBusyDom(fig, match, match ? statusText : undefined);
  });
}

/** Affiche un message d'erreur compact directement sous la figure concernée (ex. erreur de régénération). */
export function showFigureInlineError(container: HTMLElement | null, busyKey: string, errorText: string): void {
  if (!container || !errorText.trim()) return;
  container.querySelectorAll<HTMLElement>('figure[data-figure-busy-key]').forEach((fig) => {
    if (fig.dataset.figureBusyKey !== busyKey) return;
    let box = fig.querySelector<HTMLElement>('.md-figure-inline-error');
    if (!box) {
      box = document.createElement('div');
      box.className = 'md-figure-inline-error';
      box.setAttribute('role', 'alert');
      const text = document.createElement('span');
      text.className = 'md-figure-inline-error-text';
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'md-figure-inline-error-close';
      close.setAttribute('aria-label', 'Fermer le message');
      close.textContent = '×';
      close.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        box?.remove();
      });
      box.append(text, close);
      fig.append(box);
    }
    const textEl = box.querySelector<HTMLElement>('.md-figure-inline-error-text');
    if (textEl) textEl.textContent = errorText;
  });
}

const REJECTION_REASON_CHIPS = [
  'Perspective / géométrie',
  'Texte coupé / chevauché',
  'Couleurs incohérentes',
  'Scientifiquement faux',
  'LaTeX / artefact',
];

function appendFeedbackControls(
  fig: HTMLElement,
  bar: HTMLElement,
  opts: {
    svg: string;
    caption: string;
    desc: string;
    rawKind: 'placeholder' | 'block' | 'svg';
    blockIndex?: number;
    disabled: boolean;
    onFigureAction: (a: FigureActionPayload) => void;
  },
): void {
  const approveBtn = makeActionBtn(
    'Garder',
    () => {
      approveBtn.classList.add('is-approved');
      approveBtn.textContent = 'Validé ✓';
      fig.querySelector('.md-figure-feedback-panel')?.remove();
      opts.onFigureAction({
        kind: 'feedback',
        verdict: 'approved',
        svg: opts.svg,
        caption: opts.caption,
        desc: opts.desc,
        blockIndex: opts.blockIndex,
        rawKind: opts.rawKind,
      });
    },
    { disabled: opts.disabled, title: 'Enregistrer ce schéma comme bon exemple dans ta bibliothèque IA' },
  );
  approveBtn.classList.add('md-figure-approve-btn');

  const rejectBtn = makeActionBtn(
    'Refuser',
    () => {
      const existing = fig.querySelector('.md-figure-feedback-panel');
      if (existing) {
        existing.remove();
        rejectBtn.classList.remove('is-active');
        return;
      }
      rejectBtn.classList.add('is-active');
      const panel = document.createElement('div');
      panel.className = 'md-figure-feedback-panel';
      panel.setAttribute('role', 'region');
      panel.setAttribute('aria-label', 'Motif du refus');

      const chipsRow = document.createElement('div');
      chipsRow.className = 'md-figure-feedback-chips';
      const selected = new Set<string>();
      for (const reason of REJECTION_REASON_CHIPS) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'md-figure-feedback-chip';
        chip.textContent = reason;
        chip.setAttribute('aria-pressed', 'false');
        chip.addEventListener('click', () => {
          const on = !selected.has(reason);
          if (on) selected.add(reason);
          else selected.delete(reason);
          chip.classList.toggle('is-selected', on);
          chip.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        chipsRow.append(chip);
      }

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'md-figure-feedback-input';
      input.placeholder = 'Précision facultative (ex. atomes Cl⁻ mal placés)…';
      input.maxLength = 140;

      const sendFeedback = (regenerate: boolean) => {
        const parts = [...selected];
        const free = input.value.trim();
        if (free) parts.push(free);
        const reason = parts.join(' · ') || 'Refusé par l’étudiant';
        panel.remove();
        rejectBtn.classList.remove('is-active');
        approveBtn.classList.remove('is-approved');
        approveBtn.textContent = 'Garder';
        opts.onFigureAction({
          kind: 'feedback',
          verdict: 'rejected',
          reason,
          svg: opts.svg,
          regenerate,
          caption: opts.caption,
          desc: opts.desc,
          blockIndex: opts.blockIndex,
          rawKind: opts.rawKind,
        });
      };

      const footer = document.createElement('div');
      footer.className = 'md-figure-feedback-footer';
      const onlyBtn = makeActionBtn('Enregistrer le refus', () => sendFeedback(false));
      const regenBtn = makeActionBtn('Refuser et régénérer', () => sendFeedback(true), { primary: true });
      const cancelBtn = makeActionBtn('Annuler', () => {
        panel.remove();
        rejectBtn.classList.remove('is-active');
      });
      footer.append(cancelBtn, onlyBtn, regenBtn);

      panel.append(chipsRow, input, footer);
      fig.append(panel);
    },
    { disabled: opts.disabled, title: 'Expliquer ce qui ne va pas pour que l’IA apprenne à l’éviter' },
  );
  rejectBtn.classList.add('md-figure-reject-btn');

  bar.append(approveBtn, rejectBtn);
}

export function buildFigureEl(
  svgMarkup: string,
  caption: string,
  meta?: { rawKind?: 'placeholder' | 'svg'; desc?: string; ctx?: FigureRenderContext },
): HTMLElement {
  const fig = document.createElement('figure');
  fig.className = 'md-figure';
  const clean = sanitizeSvg(svgMarkup);
  const isFallback = /data-figure-fallback=["']1["']/.test(clean) || /SCHÉMA DU COURS/.test(clean);
  if (isFallback) fig.dataset.figureFallback = '1';

  const canvas = document.createElement('div');
  canvas.className = 'md-figure-canvas';
  canvas.innerHTML = clean;
  annotateSvgDarkTone(canvas);
  fig.append(canvas);

  const niceCap = cleanFigureCaption(caption);
  if (niceCap) {
    const cap = document.createElement('figcaption');
    cap.className = 'md-figure-cap';
    cap.textContent = niceCap;
    fig.append(cap);
  }

  const ctx = meta?.ctx;
  if (ctx?.interactive && ctx.onFigureAction) {
    const rawKind = meta?.rawKind ?? 'placeholder';
    const desc = (meta?.desc || caption || '').trim();
    const busyKey = `${rawKind}:${desc}`;
    fig.dataset.figureBusyKey = busyKey;
    const isBusy = Boolean(ctx.generatingKey && ctx.generatingKey === busyKey);
    const bar = document.createElement('div');
    bar.className = 'md-figure-actions';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Actions sur le schéma');

    if (isFallback) {
      const genBtn = makeActionBtn(
        'Générer le schéma',
        () => ctx.onFigureAction?.({ kind: 'generate', caption: caption.trim(), desc, rawKind }),
        { primary: true, disabled: isBusy, title: 'Générer un schéma vectoriel SVG propre via Gemini' },
      );
      genBtn.dataset.figureRegen = '1';
      genBtn.dataset.idleLabel = 'Générer le schéma';
      genBtn.dataset.busyLabel = 'Génération…';
      bar.append(
        genBtn,
        makeActionBtn(
          ctx.hasSource ? 'Découper l’original' : 'Importer mon schéma',
          () => ctx.onFigureAction?.({ kind: 'crop', caption: caption.trim(), desc, rawKind }),
          { disabled: isBusy, title: ctx.hasSource ? 'Découper directement le schéma dans la page source' : 'Importer une image de ton schéma' },
        ),
      );
      fig.append(bar);
    } else if (rawKind === 'svg') {
      const regenBtn = makeActionBtn(
        'Régénérer',
        () => ctx.onFigureAction?.({ kind: 'generate', caption: caption.trim(), desc, rawKind, previousSvg: clean }),
        { disabled: isBusy, title: 'Demander à Gemini une nouvelle version SVG de ce schéma' },
      );
      regenBtn.dataset.figureRegen = '1';
      regenBtn.dataset.idleLabel = 'Régénérer';
      regenBtn.dataset.busyLabel = 'Régénération…';
      bar.append(
        makeActionBtn(
          ctx.hasSource ? 'Ajouter mon schéma' : 'Importer mon schéma',
          () => ctx.onFigureAction?.({ kind: 'crop', caption: caption.trim(), desc, rawKind }),
          { disabled: isBusy, title: 'Ajouter ton schéma original pour pouvoir basculer entre les deux' },
        ),
        regenBtn,
      );
      appendFeedbackControls(fig, bar, {
        svg: clean,
        caption: caption.trim(),
        desc,
        rawKind,
        disabled: isBusy,
        onFigureAction: ctx.onFigureAction,
      });
      fig.append(bar);
    }

    if (isBusy) setFigureBusyDom(fig, true);
  }

  return fig;
}

/** Construit un élément `<figure>` supportant le choix entre le schéma original (scan/image) et le SVG généré. */
export function buildDualFigureEl(
  block: ParsedFigureBlock,
  blockIndex: number,
  ctx?: FigureRenderContext,
): HTMLElement {
  const fig = document.createElement('figure');
  fig.className = 'md-figure';
  fig.dataset.figureKind = 'block';
  fig.dataset.figureBlockIndex = String(blockIndex);
  fig.dataset.figureBusyKey = `block:${blockIndex}`;

  const safeOrig = isSafeRasterDataUrl(block.original) ? block.original : undefined;
  const fallbackDesc = block.caption || 'Schéma du cours';
  const cleanSvg = block.svg ? sanitizeSvg(block.svg) : '';
  const hasBoth = Boolean(safeOrig && cleanSvg);

  const canvas = document.createElement('div');
  canvas.className = 'md-figure-canvas';

  const paintChoice = (choice: FigureChoice) => {
    fig.dataset.figureActive = choice;
    canvas.innerHTML = '';
    if (choice === 'original' && safeOrig) {
      const img = document.createElement('img');
      img.src = safeOrig;
      img.alt = block.caption || 'Schéma original du cours';
      img.className = 'md-figure-img';
      canvas.append(img);
    } else if (cleanSvg) {
      canvas.innerHTML = cleanSvg;
      annotateSvgDarkTone(canvas);
    } else {
      canvas.innerHTML = sanitizeSvg(descriptionToFigureSvg(fallbackDesc));
      annotateSvgDarkTone(canvas);
    }
  };

  paintChoice(block.active);
  fig.append(canvas);

  const niceCap = cleanFigureCaption(block.caption);
  if (niceCap) {
    const cap = document.createElement('figcaption');
    cap.className = 'md-figure-cap';
    cap.textContent = niceCap;
    fig.append(cap);
  }

  const showControls = ctx?.interactive !== false;
  if (showControls && (hasBoth || ctx?.onFigureAction)) {
    const bar = document.createElement('div');
    bar.className = 'md-figure-actions';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Choix du schéma');

    if (hasBoth) {
      const toggle = document.createElement('div');
      toggle.className = 'md-figure-toggle';
      const origBtn = makeActionBtn(
        'Mon schéma',
        () => {
          paintChoice('original');
          origBtn.classList.add('is-active');
          origBtn.setAttribute('aria-pressed', 'true');
          genBtn.classList.remove('is-active');
          genBtn.setAttribute('aria-pressed', 'false');
          ctx?.onFigureAction?.({
            kind: 'switch',
            choice: 'original',
            caption: block.caption,
            desc: fallbackDesc,
            blockIndex,
            previousSvg: cleanSvg || undefined,
          });
        },
        { pressed: block.active === 'original', title: 'Afficher ton schéma original découpé' },
      );
      const genBtn = makeActionBtn(
        'Schéma généré',
        () => {
          paintChoice('svg');
          genBtn.classList.add('is-active');
          genBtn.setAttribute('aria-pressed', 'true');
          origBtn.classList.remove('is-active');
          origBtn.setAttribute('aria-pressed', 'false');
          ctx?.onFigureAction?.({
            kind: 'switch',
            choice: 'svg',
            caption: block.caption,
            desc: fallbackDesc,
            blockIndex,
          });
        },
        { pressed: block.active === 'svg', title: 'Afficher le schéma vectoriel généré' },
      );
      toggle.append(origBtn, genBtn);
      bar.append(toggle);
    }

    if (ctx?.onFigureAction) {
      const isBusy = ctx.generatingKey === `block:${blockIndex}`;
      const idleLabel = cleanSvg ? 'Régénérer SVG' : 'Générer en SVG';
      const regenBtn = makeActionBtn(
        idleLabel,
        () => ctx.onFigureAction?.({
          kind: 'generate',
          caption: block.caption,
          desc: fallbackDesc,
          blockIndex,
          rawKind: 'block',
          previousSvg: cleanSvg || undefined,
        }),
        { primary: !cleanSvg, disabled: isBusy },
      );
      regenBtn.dataset.figureRegen = '1';
      regenBtn.dataset.idleLabel = idleLabel;
      regenBtn.dataset.busyLabel = cleanSvg ? 'Régénération…' : 'Génération…';

      bar.append(
        regenBtn,
        makeActionBtn(
          safeOrig ? 'Recadrer' : ctx.hasSource ? 'Découper l’original' : 'Importer mon schéma',
          () => ctx.onFigureAction?.({ kind: 'crop', caption: block.caption, desc: fallbackDesc, blockIndex, rawKind: 'block' }),
          { disabled: isBusy },
        ),
      );
      if (cleanSvg) {
        appendFeedbackControls(fig, bar, {
          svg: cleanSvg,
          caption: block.caption,
          desc: fallbackDesc,
          rawKind: 'block',
          blockIndex,
          disabled: isBusy,
          onFigureAction: ctx.onFigureAction,
        });
      }
      fig.append(bar);
      if (isBusy) setFigureBusyDom(fig, true);
    } else {
      fig.append(bar);
    }
  }

  return fig;
}
