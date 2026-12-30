import { sanitizeSvg } from '../render/sanitizeSvg';

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

const normKey = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s_-]+/g, '');

const hashStr = (s: string) => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36).slice(0, 6);
};

const FONT = `"IBM Plex Sans", Inter, system-ui, -apple-system, sans-serif`;

function parseLenientObj(rawCode: string): Record<string, unknown> | null {
  const code = rawCode.trim();
  if (!code.startsWith('{')) return null;
  try {
    const cleaned = code.replace(/,\s*([}\]])/g, '$1');
    const parsed = JSON.parse(cleaned);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function fmtNum(n: number, maxDec = 1): string {
  if (!Number.isFinite(n)) return '0';
  const rounded = Math.abs(n) < 1e-9 ? 0 : n;
  if (Math.abs(rounded - Math.round(rounded)) < 1e-6) return String(Math.round(rounded));
  return rounded.toFixed(maxDec).replace(/\.?0+$/, '').replace('.', ',');
}

function fmtFreq(w: number): string {
  if (!Number.isFinite(w) || w <= 0) return '0';
  const exp = Math.log10(w);
  if (Math.abs(exp - Math.round(exp)) < 0.03) {
    const e = Math.round(exp);
    const sup = String(e)
      .replace('-', '⁻')
      .replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)]);
    return e === 0 ? '1' : e === 1 ? '10' : `10${sup}`;
  }
  if (w >= 100) return String(Math.round(w));
  if (w >= 10) return fmtNum(w, 1);
  if (w >= 1) return fmtNum(w, 2);
  return w.toPrecision(2).replace('.', ',');
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. DIAGRAMME DE BODE (```bode)
// ─────────────────────────────────────────────────────────────────────────────

export type BodeOrdre1 = { tau: number; num?: boolean; label?: string };
export type BodeOrdre2 = { wn: number; xi: number; num?: boolean; label?: string };

export type BodeSpec = {
  legende?: string;
  K: number;
  alpha: number;
  ordre1: BodeOrdre1[];
  ordre2: BodeOrdre2[];
  retard?: number;
  wMin?: number;
  wMax?: number;
  asymptotes: boolean;
  marges: boolean;
  phaseMin?: number;
  phaseMax?: number;
};

export type BodePoint = { gainDb: number; phaseDeg: number };

export type BodeMargins = {
  w0dB?: number;
  phiAt0dB?: number;
  margePhaseDeg?: number;
  w180?: number;
  gainAt180dB?: number;
  margeGainDb?: number;
};

export function parseBodeBlock(rawCode: string): BodeSpec | null {
  const obj = parseLenientObj(rawCode);
  if (!obj) return null;

  const kRaw = obj.K ?? obj.k ?? obj.gain ?? 1;
  const K = Number(kRaw);
  if (!Number.isFinite(K) || K === 0) return null;

  const alphaRaw = Number(obj.alpha ?? obj.classe ?? obj.integrateurs ?? 0);
  const alpha = Number.isFinite(alphaRaw) ? Math.max(-4, Math.min(4, Math.round(alphaRaw))) : 0;

  const ordre1: BodeOrdre1[] = [];
  if (Array.isArray(obj.ordre1)) {
    for (const item of obj.ordre1) {
      if (typeof item === 'number' && Number.isFinite(item) && item !== 0) {
        ordre1.push({ tau: item });
      } else if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        const tau = Number(rec.tau ?? rec.T ?? (rec.wc ? 1 / Number(rec.wc) : NaN) ?? (rec.w0 ? 1 / Number(rec.w0) : NaN));
        if (!Number.isFinite(tau) || tau === 0) continue;
        ordre1.push({
          tau,
          num: rec.num === true || rec.numerateur === true || rec.type === 'zero' || rec.type === 'num',
          ...(typeof rec.label === 'string' && rec.label.trim() ? { label: rec.label.trim() } : {}),
        });
      }
    }
  }

  const ordre2: BodeOrdre2[] = [];
  if (Array.isArray(obj.ordre2)) {
    for (const item of obj.ordre2) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const wn = Number(rec.wn ?? rec.w0 ?? rec.omega0);
      const xi = Number(rec.xi ?? rec.z ?? rec.m ?? rec.amortissement ?? (rec.Q ? 1 / (2 * Number(rec.Q)) : NaN));
      if (!Number.isFinite(wn) || wn <= 0 || !Number.isFinite(xi) || xi < 0) continue;
      ordre2.push({
        wn,
        xi,
        num: rec.num === true || rec.numerateur === true || rec.type === 'zero' || rec.type === 'num',
        ...(typeof rec.label === 'string' && rec.label.trim() ? { label: rec.label.trim() } : {}),
      });
    }
  }

  const retardRaw = Number(obj.retard ?? obj.delay ?? 0);
  const retard = Number.isFinite(retardRaw) && retardRaw > 0 ? retardRaw : undefined;

  const wMinRaw = Number(obj.wMin ?? obj.wmin ?? obj.min);
  const wMaxRaw = Number(obj.wMax ?? obj.wmax ?? obj.max);
  const wMin = Number.isFinite(wMinRaw) && wMinRaw > 0 ? wMinRaw : undefined;
  const wMax = Number.isFinite(wMaxRaw) && wMaxRaw > 0 && (!wMin || wMaxRaw > wMin) ? wMaxRaw : undefined;

  const phaseMinRaw = Number(obj.phaseMin);
  const phaseMaxRaw = Number(obj.phaseMax);
  const phaseMin = Number.isFinite(phaseMinRaw) ? phaseMinRaw : undefined;
  const phaseMax = Number.isFinite(phaseMaxRaw) && (!phaseMin || phaseMaxRaw > phaseMin) ? phaseMaxRaw : undefined;

  const legende =
    typeof obj.legende === 'string' && obj.legende.trim()
      ? obj.legende.trim()
      : typeof obj.titre === 'string' && obj.titre.trim()
        ? obj.titre.trim()
        : undefined;

  return {
    K,
    alpha,
    ordre1,
    ordre2,
    ...(retard ? { retard } : {}),
    ...(wMin ? { wMin } : {}),
    ...(wMax ? { wMax } : {}),
    ...(phaseMin !== undefined ? { phaseMin } : {}),
    ...(phaseMax !== undefined ? { phaseMax } : {}),
    asymptotes: obj.asymptotes !== false,
    marges: obj.marges !== false,
    ...(legende ? { legende } : {}),
  };
}

/** Évalue le gain (dB) et la phase déroulée (°) d'une fonction de transfert à la pulsation `w` (rad/s). */
export function evalBode(spec: BodeSpec, w: number): BodePoint {
  const safeW = Math.max(w, 1e-12);
  let gainDb = 20 * Math.log10(Math.abs(spec.K)) - 20 * spec.alpha * Math.log10(safeW);
  let phaseDeg = (spec.K < 0 ? -180 : 0) - 90 * spec.alpha;

  for (const f of spec.ordre1) {
    const sign = f.num ? 1 : -1;
    const x = safeW * f.tau;
    const mag = Math.hypot(1, x);
    const phi = (Math.atan2(x, 1) * 180) / Math.PI;
    gainDb += sign * 20 * Math.log10(mag);
    phaseDeg += sign * phi;
  }

  for (const f of spec.ordre2) {
    const sign = f.num ? 1 : -1;
    const u = safeW / f.wn;
    const re = 1 - u * u;
    const im = 2 * f.xi * u;
    const mag = Math.max(1e-6, Math.hypot(re, im));
    const phi = (Math.atan2(im, re) * 180) / Math.PI; // dans [0, 180] car im >= 0
    gainDb += sign * 20 * Math.log10(mag);
    phaseDeg += sign * phi;
  }

  if (spec.retard) {
    phaseDeg -= (safeW * spec.retard * 180) / Math.PI;
  }

  return { gainDb, phaseDeg };
}

function evalBodeAsymptote(spec: BodeSpec, w: number): BodePoint {
  const safeW = Math.max(w, 1e-12);
  let gainDb = 20 * Math.log10(Math.abs(spec.K)) - 20 * spec.alpha * Math.log10(safeW);
  let phaseDeg = (spec.K < 0 ? -180 : 0) - 90 * spec.alpha;

  for (const f of spec.ordre1) {
    const sign = f.num ? 1 : -1;
    const wc = 1 / Math.abs(f.tau);
    if (safeW >= wc) {
      gainDb += sign * 20 * Math.log10(safeW / wc);
      phaseDeg += sign * (f.tau >= 0 ? 90 : -90);
    }
  }

  for (const f of spec.ordre2) {
    const sign = f.num ? 1 : -1;
    if (safeW >= f.wn) {
      gainDb += sign * 40 * Math.log10(safeW / f.wn);
      phaseDeg += sign * 180;
    }
  }

  return { gainDb, phaseDeg };
}

function autoBodeWRange(spec: BodeSpec): [number, number] {
  if (spec.wMin && spec.wMax) {
    return [
      Math.pow(10, Math.floor(Math.log10(spec.wMin))),
      Math.pow(10, Math.ceil(Math.log10(spec.wMax))),
    ];
  }
  const corners: number[] = [];
  for (const f of spec.ordre1) corners.push(1 / Math.abs(f.tau));
  for (const f of spec.ordre2) corners.push(f.wn);
  if (spec.retard) corners.push(1 / spec.retard);

  if (corners.length === 0) {
    const w0 = spec.alpha !== 0 ? Math.pow(Math.abs(spec.K), 1 / Math.abs(spec.alpha)) : 1;
    const d = Math.round(Math.log10(Math.max(1e-4, w0)));
    return [Math.pow(10, d - 2), Math.pow(10, d + 2)];
  }
  const minC = Math.min(...corners);
  const maxC = Math.max(...corners);
  let eMin = Math.floor(Math.log10(minC)) - 1;
  let eMax = Math.ceil(Math.log10(maxC)) + 1;
  if (eMax - eMin < 3) {
    eMin -= 1;
    eMax += 1;
  }
  if (eMax - eMin > 7) {
    eMax = eMin + 7;
  }
  return [
    spec.wMin ? Math.pow(10, Math.floor(Math.log10(spec.wMin))) : Math.pow(10, eMin),
    spec.wMax ? Math.pow(10, Math.ceil(Math.log10(spec.wMax))) : Math.pow(10, eMax),
  ];
}

/** Calcule les pulsations de coupure et marges de stabilité (phase à 0 dB, gain à -180°). */
export function computeBodeMargins(spec: BodeSpec, wMin: number, wMax: number): BodeMargins {
  const N = 600;
  const logMin = Math.log10(wMin);
  const logMax = Math.log10(wMax);
  const margins: BodeMargins = {};

  let prevW = wMin;
  let prev = evalBode(spec, prevW);

  for (let i = 1; i <= N; i++) {
    const logW = logMin + ((logMax - logMin) * i) / N;
    const w = Math.pow(10, logW);
    const cur = evalBode(spec, w);

    if (
      margins.w0dB === undefined &&
      ((prev.gainDb > 0 && cur.gainDb <= 0) || (prev.gainDb < 0 && cur.gainDb >= 0))
    ) {
      const t = prev.gainDb / (prev.gainDb - cur.gainDb);
      const wCross = Math.pow(10, Math.log10(prevW) + t * (logW - Math.log10(prevW)));
      const pCross = evalBode(spec, wCross).phaseDeg;
      margins.w0dB = wCross;
      margins.phiAt0dB = pCross;
      margins.margePhaseDeg = 180 + pCross;
    }

    if (
      margins.w180 === undefined &&
      ((prev.phaseDeg > -180 && cur.phaseDeg <= -180) || (prev.phaseDeg < -180 && cur.phaseDeg >= -180))
    ) {
      const t = (prev.phaseDeg + 180) / (prev.phaseDeg - cur.phaseDeg);
      const wCross = Math.pow(10, Math.log10(prevW) + t * (logW - Math.log10(prevW)));
      const gCross = evalBode(spec, wCross).gainDb;
      margins.w180 = wCross;
      margins.gainAt180dB = gCross;
      margins.margeGainDb = -gCross;
    }

    prevW = w;
    prev = cur;
  }

  return margins;
}

export function bodeSpecToSvg(spec: BodeSpec): string | null {
  const [wMin, wMax] = autoBodeWRange(spec);
  if (!(wMax > wMin)) return null;

  const logMin = Math.log10(wMin);
  const logMax = Math.log10(wMax);
  const decMin = Math.round(logMin);
  const decMax = Math.round(logMax);

  const N = 260;
  const samples: { w: number; logW: number; g: number; p: number; ag: number; ap: number }[] = [];
  for (let i = 0; i <= N; i++) {
    const logW = logMin + ((logMax - logMin) * i) / N;
    const w = Math.pow(10, logW);
    const pt = evalBode(spec, w);
    const asy = evalBodeAsymptote(spec, w);
    samples.push({ w, logW, g: pt.gainDb, p: pt.phaseDeg, ag: asy.gainDb, ap: asy.phaseDeg });
  }

  // Bornes de gain (arrondies par pas de 20 dB)
  const allGains = samples.map((s) => s.g).filter((v) => Number.isFinite(v) && Math.abs(v) < 200);
  const rawGMin = allGains.length ? Math.min(...allGains, -20) : -40;
  const rawGMax = allGains.length ? Math.max(...allGains, 20) : 20;
  let gStep = rawGMax - rawGMin > 120 ? 40 : 20;
  const gMin = Math.floor((rawGMin - 5) / gStep) * gStep;
  const gMax = Math.ceil((rawGMax + 5) / gStep) * gStep;
  if (gMax - gMin < 40) gStep = 10;

  // Bornes de phase (arrondies par pas de 45° ou 90°)
  const allPhases = samples.map((s) => s.p).filter((v) => Number.isFinite(v) && Math.abs(v) < 720);
  const rawPMin = spec.phaseMin ?? (allPhases.length ? Math.min(...allPhases) : -180);
  const rawPMax = spec.phaseMax ?? (allPhases.length ? Math.max(...allPhases) : 0);
  const pSpan = Math.max(45, rawPMax - rawPMin);
  const pStep = pSpan > 220 ? 90 : 45;
  const pMin = spec.phaseMin !== undefined ? spec.phaseMin : Math.floor((rawPMin - 8) / pStep) * pStep;
  const pMax = spec.phaseMax !== undefined ? spec.phaseMax : Math.ceil((rawPMax + 8) / pStep) * pStep;

  const W = 640;
  const H = 432;
  const padL = 62;
  const padR = 26;
  const plotW = W - padL - padR;

  const gTop = 44;
  const gH = 152;
  const gBot = gTop + gH;

  const pTop = 232;
  const pH = 148;
  const pBot = pTop + pH;

  const xOf = (logW: number) => padL + ((logW - logMin) / (logMax - logMin)) * plotW;
  const yG = (g: number) => gTop + ((gMax - g) / Math.max(1, gMax - gMin)) * gH;
  const yP = (p: number) => pTop + ((pMax - p) / Math.max(1, pMax - pMin)) * pH;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

  const uid = hashStr(JSON.stringify(spec));
  const aria = esc(spec.legende || 'Diagramme de Bode');
  const parts: string[] = [];

  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" class="seq-bode" role="img" aria-label="${aria}" font-family='${FONT}'>`,
    `<defs>`,
    `<clipPath id="bode-g-${uid}"><rect x="${padL}" y="${gTop}" width="${plotW}" height="${gH}" /></clipPath>`,
    `<clipPath id="bode-p-${uid}"><rect x="${padL}" y="${pTop}" width="${plotW}" height="${pH}" /></clipPath>`,
    `</defs>`,
  );

  // Légende compacte en haut
  parts.push(
    `<g class="sb-legend" font-size="11.5" font-weight="500">`,
    `<line x1="${padL}" y1="18" x2="${padL + 20}" y2="18" stroke="#DD0033" stroke-width="2.4" class="sb-curve" />`,
    `<text x="${padL + 26}" y="22" fill="#0F172A" class="sb-text">Courbe réelle</text>`,
  );
  if (spec.asymptotes) {
    parts.push(
      `<line x1="${padL + 118}" y1="18" x2="${padL + 138}" y2="18" stroke="#64748B" stroke-width="1.6" stroke-dasharray="5 3" class="sb-asym" />`,
      `<text x="${padL + 144}" y="22" fill="#475569" class="sb-muted">Asymptotes</text>`,
    );
  }
  const margins = spec.marges ? computeBodeMargins(spec, wMin, wMax) : {};
  const marginChips: string[] = [];
  if (margins.margePhaseDeg !== undefined) marginChips.push(`Mφ = ${fmtNum(margins.margePhaseDeg, 0)}°`);
  if (margins.margeGainDb !== undefined && Number.isFinite(margins.margeGainDb)) {
    marginChips.push(`MG = ${fmtNum(margins.margeGainDb, 1)} dB`);
  }
  if (marginChips.length > 0) {
    parts.push(
      `<text x="${W - padR}" y="22" text-anchor="end" fill="#0A66C2" font-weight="600" class="sb-margin-txt">${esc(marginChips.join('  ·  '))}</text>`,
    );
  }
  parts.push(`</g>`);

  // Titres des deux graphes
  parts.push(
    `<text x="${padL}" y="${gTop - 7}" font-size="12" font-weight="600" fill="#0F172A" class="sb-text">Gain G (dB)</text>`,
    `<text x="${padL}" y="${pTop - 7}" font-size="12" font-weight="600" fill="#0F172A" class="sb-text">Phase φ (°)</text>`,
  );

  // Grille logarithmique verticale (décades + sous-graduations)
  for (let d = decMin; d <= decMax; d++) {
    const x = xOf(d);
    if (x >= padL - 1 && x <= padL + plotW + 1) {
      parts.push(
        `<line class="sb-grid" x1="${x.toFixed(1)}" y1="${gTop}" x2="${x.toFixed(1)}" y2="${gBot}" stroke="#CBD5E1" stroke-width="1" />`,
        `<line class="sb-grid" x1="${x.toFixed(1)}" y1="${pTop}" x2="${x.toFixed(1)}" y2="${pBot}" stroke="#CBD5E1" stroke-width="1" />`,
        `<text class="sb-tick" x="${x.toFixed(1)}" y="${pBot + 17}" text-anchor="middle" font-size="11" fill="#475569">${esc(fmtFreq(Math.pow(10, d)))}</text>`,
      );
    }
    if (d < decMax) {
      for (const m of [2, 3, 4, 5, 6, 7, 8, 9]) {
        const xm = xOf(d + Math.log10(m));
        if (xm > padL && xm < padL + plotW) {
          parts.push(
            `<line class="sb-subgrid" x1="${xm.toFixed(1)}" y1="${gTop}" x2="${xm.toFixed(1)}" y2="${gBot}" stroke="#E2E8F0" stroke-width="0.7" />`,
            `<line class="sb-subgrid" x1="${xm.toFixed(1)}" y1="${pTop}" x2="${xm.toFixed(1)}" y2="${pBot}" stroke="#E2E8F0" stroke-width="0.7" />`,
          );
        }
      }
    }
  }

  // Grille horizontale Gain
  for (let g = gMin; g <= gMax; g += gStep) {
    const y = yG(g);
    const isZero = g === 0;
    parts.push(
      `<line class="${isZero ? 'sb-axis' : 'sb-grid'}" x1="${padL}" y1="${y.toFixed(1)}" x2="${padL + plotW}" y2="${y.toFixed(1)}" stroke="${isZero ? '#334155' : '#CBD5E1'}" stroke-width="${isZero ? '1.3' : '0.9'}" />`,
      `<text class="sb-tick" x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="${isZero ? '#0F172A' : '#475569'}" font-weight="${isZero ? '600' : '400'}">${g}</text>`,
    );
  }

  // Grille horizontale Phase
  for (let p = pMin; p <= pMax; p += pStep) {
    const y = yP(p);
    const isCrit = p === -180;
    parts.push(
      `<line class="${isCrit ? 'sb-crit' : 'sb-grid'}" x1="${padL}" y1="${y.toFixed(1)}" x2="${padL + plotW}" y2="${y.toFixed(1)}" stroke="${isCrit ? '#0A66C2' : '#CBD5E1'}" stroke-width="${isCrit ? '1.2' : '0.9'}" ${isCrit ? 'stroke-dasharray="5 3"' : ''} />`,
      `<text class="sb-tick" x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="${isCrit ? '#0A66C2' : '#475569'}" font-weight="${isCrit ? '600' : '400'}">${p}°</text>`,
    );
  }

  // Cadres des deux tracés
  parts.push(
    `<rect class="sb-frame" x="${padL}" y="${gTop}" width="${plotW}" height="${gH}" fill="none" stroke="#64748B" stroke-width="1.2" />`,
    `<rect class="sb-frame" x="${padL}" y="${pTop}" width="${plotW}" height="${pH}" fill="none" stroke="#64748B" stroke-width="1.2" />`,
  );

  // Asymptotes
  if (spec.asymptotes) {
    const gAsy = samples
      .map((s, i) => `${i === 0 ? 'M' : 'L'} ${xOf(s.logW).toFixed(1)},${clamp(yG(s.ag), gTop - 20, gBot + 20).toFixed(1)}`)
      .join(' ');
    const pAsy = samples
      .map((s, i) => `${i === 0 ? 'M' : 'L'} ${xOf(s.logW).toFixed(1)},${clamp(yP(s.ap), pTop - 20, pBot + 20).toFixed(1)}`)
      .join(' ');
    parts.push(
      `<g clip-path="url(#bode-g-${uid})"><path class="sb-asym" d="${gAsy}" fill="none" stroke="#64748B" stroke-width="1.5" stroke-dasharray="6 4" /></g>`,
      `<g clip-path="url(#bode-p-${uid})"><path class="sb-asym" d="${pAsy}" fill="none" stroke="#64748B" stroke-width="1.5" stroke-dasharray="6 4" /></g>`,
    );
  }

  // Courbes réelles
  const gPath = samples
    .map((s, i) => `${i === 0 ? 'M' : 'L'} ${xOf(s.logW).toFixed(1)},${clamp(yG(s.g), gTop - 40, gBot + 40).toFixed(1)}`)
    .join(' ');
  const pPath = samples
    .map((s, i) => `${i === 0 ? 'M' : 'L'} ${xOf(s.logW).toFixed(1)},${clamp(yP(s.p), pTop - 40, pBot + 40).toFixed(1)}`)
    .join(' ');
  parts.push(
    `<g clip-path="url(#bode-g-${uid})"><path class="sb-curve" d="${gPath}" fill="none" stroke="#DD0033" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" /></g>`,
    `<g clip-path="url(#bode-p-${uid})"><path class="sb-curve" d="${pPath}" fill="none" stroke="#DD0033" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" /></g>`,
  );

  // Marges visuelles (ω₀dB → Mφ, ω₋₁₈₀° → MG)
  if (spec.marges && margins.w0dB !== undefined && margins.phiAt0dB !== undefined) {
    const x0 = xOf(Math.log10(margins.w0dB));
    const yG0 = yG(0);
    const yPhi = yP(margins.phiAt0dB);
    const y180 = yP(-180);
    parts.push(
      `<line class="sb-margin" x1="${x0.toFixed(1)}" y1="${yG0.toFixed(1)}" x2="${x0.toFixed(1)}" y2="${pBot}" stroke="#0A66C2" stroke-width="1.2" stroke-dasharray="4 3" />`,
      `<circle class="sb-margin-dot" cx="${x0.toFixed(1)}" cy="${yG0.toFixed(1)}" r="3.6" fill="#0A66C2" />`,
    );
    if (yPhi >= pTop && yPhi <= pBot) {
      parts.push(`<circle class="sb-margin-dot" cx="${x0.toFixed(1)}" cy="${yPhi.toFixed(1)}" r="3.6" fill="#0A66C2" />`);
      if (y180 >= pTop && y180 <= pBot && Math.abs(y180 - yPhi) > 6) {
        parts.push(
          `<line class="sb-margin-bar" x1="${x0.toFixed(1)}" y1="${yPhi.toFixed(1)}" x2="${x0.toFixed(1)}" y2="${y180.toFixed(1)}" stroke="#0A66C2" stroke-width="2.8" />`,
          `<text class="sb-margin-txt" x="${(x0 + (x0 > padL + plotW - 76 ? -7 : 7)).toFixed(1)}" y="${((yPhi + y180) / 2 + 4).toFixed(1)}" text-anchor="${x0 > padL + plotW - 76 ? 'end' : 'start'}" font-size="11" font-weight="600" fill="#0A66C2">Mφ=${fmtNum(margins.margePhaseDeg ?? 0, 0)}°</text>`,
        );
      }
    }
    parts.push(
      `<text class="sb-margin-txt" x="${x0.toFixed(1)}" y="${(gTop + 13).toFixed(1)}" text-anchor="${x0 > padL + plotW - 58 ? 'end' : 'middle'}" font-size="10.5" font-weight="600" fill="#0A66C2">ω₀dB=${esc(fmtFreq(margins.w0dB))}</text>`,
    );
  }

  if (spec.marges && margins.w180 !== undefined && margins.gainAt180dB !== undefined) {
    const x1 = xOf(Math.log10(margins.w180));
    const yG1 = yG(margins.gainAt180dB);
    const yG0 = yG(0);
    const y180 = yP(-180);
    if (y180 >= pTop && y180 <= pBot) {
      parts.push(
        `<line class="sb-margin-g" x1="${x1.toFixed(1)}" y1="${gTop}" x2="${x1.toFixed(1)}" y2="${y180.toFixed(1)}" stroke="#059669" stroke-width="1.1" stroke-dasharray="3 3" />`,
        `<circle class="sb-margin-g-dot" cx="${x1.toFixed(1)}" cy="${y180.toFixed(1)}" r="3.4" fill="#059669" />`,
      );
      if (yG1 >= gTop && yG1 <= gBot && Math.abs(yG0 - yG1) > 6) {
        parts.push(
          `<line class="sb-margin-g-bar" x1="${x1.toFixed(1)}" y1="${yG1.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${yG0.toFixed(1)}" stroke="#059669" stroke-width="2.6" />`,
          `<text class="sb-margin-g-txt" x="${(x1 + (x1 > padL + plotW - 68 ? -7 : 7)).toFixed(1)}" y="${((yG1 + yG0) / 2 + 4).toFixed(1)}" text-anchor="${x1 > padL + plotW - 68 ? 'end' : 'start'}" font-size="10.5" font-weight="600" fill="#059669">MG=${fmtNum(margins.margeGainDb ?? 0, 1)} dB</text>`,
        );
      }
    }
  }

  // Libellé d'axe des abscisses
  parts.push(
    `<text class="sb-text" x="${padL + plotW / 2}" y="${H - 12}" text-anchor="middle" font-size="12" font-weight="600" fill="#0F172A">Pulsation ω (rad/s) — échelle logarithmique</text>`,
  );

  parts.push('</svg>');
  return sanitizeSvg(parts.join(''));
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. SCHÉMA-BLOC D'ASSERVISSEMENT (```bloc)
// ─────────────────────────────────────────────────────────────────────────────

export type BlocItem = { nom?: string; tf: string };

export type BlocSpec = {
  legende?: string;
  entree: string;
  sortie: string;
  erreur?: string;
  comparateur: '+' | '-';
  boucle: boolean;
  directe: BlocItem[];
  retour: BlocItem[]; // vide = retour unitaire si boucle === true
  perturbation?: { nom: string; position: number };
};

function normalizeBlocItem(raw: unknown): BlocItem | null {
  if (typeof raw === 'string' && raw.trim()) {
    return { tf: raw.trim() };
  }
  if (raw && typeof raw === 'object') {
    const rec = raw as Record<string, unknown>;
    const tf = String(rec.tf ?? rec.fonction ?? rec.h ?? rec.valeur ?? rec.label ?? rec.nom ?? '').trim();
    if (!tf) return null;
    const nomRaw = rec.nom ?? rec.titre ?? rec.name;
    const nom = typeof nomRaw === 'string' && nomRaw.trim() && nomRaw.trim() !== tf ? nomRaw.trim() : undefined;
    return { tf, ...(nom ? { nom } : {}) };
  }
  return null;
}

export function parseBlocBlock(rawCode: string): BlocSpec | null {
  const obj = parseLenientObj(rawCode);
  if (!obj) return null;

  const rawDirect = obj.directe ?? obj.chaine_directe ?? obj.blocs ?? obj.forward;
  const directe: BlocItem[] = [];
  if (Array.isArray(rawDirect)) {
    for (const r of rawDirect) {
      const it = normalizeBlocItem(r);
      if (it) directe.push(it);
    }
  } else if (rawDirect) {
    const it = normalizeBlocItem(rawDirect);
    if (it) directe.push(it);
  }
  if (directe.length === 0) return null;

  const rawRetour = obj.retour ?? obj.feedback ?? obj.chaine_retour;
  let boucle = obj.boucle !== false;
  const retour: BlocItem[] = [];
  if (rawRetour === false || rawRetour === null || rawRetour === 'aucun' || rawRetour === 'ouverte') {
    boucle = false;
  } else if (rawRetour === undefined || rawRetour === 'unitaire' || rawRetour === '1' || rawRetour === true) {
    // boucle fermée à retour unitaire si non désactivée explicitement
    boucle = rawRetour !== undefined ? true : obj.boucle !== false;
  } else if (Array.isArray(rawRetour)) {
    boucle = true;
    for (const r of rawRetour) {
      const it = normalizeBlocItem(r);
      if (it) retour.push(it);
    }
  } else {
    const it = normalizeBlocItem(rawRetour);
    if (it) {
      boucle = true;
      retour.push(it);
    }
  }

  let perturbation: BlocSpec['perturbation'];
  if (obj.perturbation) {
    if (typeof obj.perturbation === 'string' && obj.perturbation.trim()) {
      perturbation = { nom: obj.perturbation.trim(), position: Math.max(0, directe.length - 1) };
    } else if (typeof obj.perturbation === 'object') {
      const pr = obj.perturbation as Record<string, unknown>;
      const nom = typeof pr.nom === 'string' && pr.nom.trim() ? pr.nom.trim() : typeof pr.label === 'string' && pr.label.trim() ? pr.label.trim() : 'P(p)';
      const posRaw = Number(pr.position ?? pr.avant ?? directe.length - 1);
      const position = Number.isFinite(posRaw) ? Math.max(0, Math.min(directe.length - 1, Math.round(posRaw))) : Math.max(0, directe.length - 1);
      perturbation = { nom, position };
    }
  }

  const entree = typeof obj.entree === 'string' && obj.entree.trim() ? obj.entree.trim() : 'E(p)';
  const sortie = typeof obj.sortie === 'string' && obj.sortie.trim() ? obj.sortie.trim() : 'S(p)';
  const erreur = typeof obj.erreur === 'string' && obj.erreur.trim() ? obj.erreur.trim() : undefined;
  const comparateur: '+' | '-' = String(obj.comparateur ?? '-').trim() === '+' ? '+' : '-';
  const legende =
    typeof obj.legende === 'string' && obj.legende.trim()
      ? obj.legende.trim()
      : typeof obj.titre === 'string' && obj.titre.trim()
        ? obj.titre.trim()
        : undefined;

  return {
    entree,
    sortie,
    ...(erreur ? { erreur } : {}),
    comparateur,
    boucle,
    directe,
    retour,
    ...(perturbation ? { perturbation } : {}),
    ...(legende ? { legende } : {}),
  };
}

function splitTopLevelFraction(expr: string): { num: string; den: string } | null {
  const s = expr.trim();
  let depth = 0;
  let slashIdx = -1;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    else if (ch === '/' && depth === 0) {
      if (slashIdx !== -1) return null; // plusieurs fractions : garder en ligne
      slashIdx = i;
    }
  }
  if (slashIdx <= 0 || slashIdx >= s.length - 1) return null;
  const stripParens = (t: string) => {
    const tr = t.trim();
    if (!tr.startsWith('(') || !tr.endsWith(')')) return tr;
    let d = 0;
    for (let i = 0; i < tr.length; i++) {
      if (tr[i] === '(') d++;
      else if (tr[i] === ')') d--;
      if (d === 0 && i < tr.length - 1) return tr;
    }
    return tr.slice(1, -1).trim();
  };
  const num = stripParens(s.slice(0, slashIdx));
  const den = stripParens(s.slice(slashIdx + 1));
  if (!num || !den) return null;
  return { num, den };
}

function measureBlockWidth(item: BlocItem): number {
  const frac = splitTopLevelFraction(item.tf);
  const longest = frac ? Math.max(frac.num.length, frac.den.length) : item.tf.length;
  return Math.max(76, Math.min(200, Math.round(longest * 7.8 + 26)));
}

function renderBlockSvg(item: BlocItem, x: number, cy: number, w: number, h: number): string {
  const y = cy - h / 2;
  const frac = splitTopLevelFraction(item.tf);
  const out: string[] = [];

  if (item.nom) {
    out.push(
      `<text class="sbk-name" x="${x + w / 2}" y="${y - 8}" text-anchor="middle" font-size="11" font-weight="600" fill="#475569">${esc(item.nom)}</text>`,
    );
  }
  out.push(
    `<rect class="sbk-box" x="${x}" y="${y}" width="${w}" height="${h}" rx="5" fill="#F8FAFC" stroke="#0F172A" stroke-width="1.8" />`,
  );
  if (frac) {
    const barW = Math.min(w - 18, Math.max(28, Math.max(frac.num.length, frac.den.length) * 7.2 + 6));
    const cx = x + w / 2;
    out.push(
      `<text class="sbk-tf" x="${cx}" y="${cy - 6}" text-anchor="middle" font-size="12.5" font-weight="600" fill="#0F172A">${esc(frac.num)}</text>`,
      `<line class="sbk-frac" x1="${cx - barW / 2}" y1="${cy}" x2="${cx + barW / 2}" y2="${cy}" stroke="#0F172A" stroke-width="1.3" />`,
      `<text class="sbk-tf" x="${cx}" y="${cy + 16}" text-anchor="middle" font-size="12.5" font-weight="600" fill="#0F172A">${esc(frac.den)}</text>`,
    );
  } else {
    out.push(
      `<text class="sbk-tf" x="${x + w / 2}" y="${cy + 4.5}" text-anchor="middle" font-size="13" font-weight="600" fill="#0F172A">${esc(item.tf)}</text>`,
    );
  }
  return out.join('');
}

export function blocSpecToSvg(spec: BlocSpec): string | null {
  if (!spec.directe.length) return null;

  const uid = hashStr(JSON.stringify(spec));
  const markerId = `sbk-arr-${uid}`;
  const blockH = 54;
  const rSum = 16;
  const gap = 34;

  const widths = spec.directe.map(measureBlockWidth);
  const hasFeedback = spec.boucle;
  const pert = spec.perturbation;

  const padL = 22;
  const entreeLen = 58;
  const padR = 22;
  const sortieLen = 56;

  // Position horizontale de la chaîne directe
  let cursor = padL + entreeLen;
  const sumX = hasFeedback ? cursor + rSum : -1;
  if (hasFeedback) cursor = sumX + rSum + (spec.erreur ? 46 : gap);

  const blockXs: number[] = [];
  let pertSumX = -1;
  spec.directe.forEach((_b, i) => {
    if (pert && pert.position === i) {
      pertSumX = cursor + rSum;
      cursor = pertSumX + rSum + gap;
    }
    blockXs.push(cursor);
    cursor += widths[i] + (i < spec.directe.length - 1 ? gap : 0);
  });

  const takeoffX = cursor + (hasFeedback ? 28 : 0);
  const sortieEndX = takeoffX + sortieLen;
  const totalW = Math.max(360, sortieEndX + padR);

  const hasNamesAbove = spec.directe.some((b) => b.nom);
  const yMain = pert ? 92 : hasNamesAbove ? 66 : 50;
  const yFeedback = yMain + 82;
  const totalH = hasFeedback ? yFeedback + (spec.retour.length ? 46 : 26) : yMain + 52;

  const aria = esc(spec.legende || 'Schéma-bloc d’asservissement');
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" width="100%" class="seq-bloc" role="img" aria-label="${aria}" font-family='${FONT}'>`,
    `<defs>`,
    `<marker id="${markerId}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">`,
    `<path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="#0F172A" class="sbk-arrow-head" />`,
    `</marker>`,
    `</defs>`,
  ];

  // Entrée
  const xEntreeEnd = hasFeedback ? sumX - rSum : blockXs[0];
  parts.push(
    `<line class="sbk-wire" x1="${padL}" y1="${yMain}" x2="${xEntreeEnd}" y2="${yMain}" stroke="#0F172A" stroke-width="1.8" marker-end="url(#${markerId})" />`,
    `<text class="sbk-io" x="${padL + 4}" y="${yMain - 9}" font-size="12.5" font-weight="600" fill="#0A66C2">${esc(spec.entree)}</text>`,
  );

  // Comparateur principal
  if (hasFeedback) {
    parts.push(
      `<circle class="sbk-sum" cx="${sumX}" cy="${yMain}" r="${rSum}" fill="#FFFFFF" stroke="#0F172A" stroke-width="1.8" />`,
      `<text class="sbk-sign" x="${sumX - 24}" y="${yMain - 7}" font-size="13" font-weight="700" fill="#0F172A">+</text>`,
      `<text class="sbk-sign" x="${sumX - 15}" y="${yMain + rSum + 15}" font-size="14" font-weight="700" fill="#DD0033">${spec.comparateur === '-' ? '−' : '+'}</text>`,
    );
    const firstTarget = pert && pert.position === 0 ? pertSumX - rSum : blockXs[0];
    parts.push(
      `<line class="sbk-wire" x1="${sumX + rSum}" y1="${yMain}" x2="${firstTarget}" y2="${yMain}" stroke="#0F172A" stroke-width="1.8" marker-end="url(#${markerId})" />`,
    );
    if (spec.erreur) {
      parts.push(
        `<text class="sbk-err" x="${(sumX + rSum + firstTarget) / 2}" y="${yMain - 9}" text-anchor="middle" font-size="12" font-weight="600" fill="#475569">${esc(spec.erreur)}</text>`,
      );
    }
  }

  // Perturbation éventuelle
  if (pert && pertSumX > 0) {
    parts.push(
      `<circle class="sbk-sum" cx="${pertSumX}" cy="${yMain}" r="${rSum}" fill="#FFFFFF" stroke="#0F172A" stroke-width="1.8" />`,
      `<text class="sbk-sign" x="${pertSumX}" y="${yMain + 5}" text-anchor="middle" font-size="15" font-weight="700" fill="#0F172A">+</text>`,
      `<line class="sbk-wire" x1="${pertSumX}" y1="${yMain - 58}" x2="${pertSumX}" y2="${yMain - rSum}" stroke="#0F172A" stroke-width="1.8" marker-end="url(#${markerId})" />`,
      `<text class="sbk-pert" x="${pertSumX + 9}" y="${yMain - 44}" font-size="12" font-weight="600" fill="#DD0033">${esc(pert.nom)}</text>`,
      `<line class="sbk-wire" x1="${pertSumX + rSum}" y1="${yMain}" x2="${blockXs[pert.position]}" y2="${yMain}" stroke="#0F172A" stroke-width="1.8" marker-end="url(#${markerId})" />`,
    );
  }

  // Blocs de la chaîne directe + liaisons
  spec.directe.forEach((b, i) => {
    parts.push(renderBlockSvg(b, blockXs[i], yMain, widths[i], blockH));
    if (i < spec.directe.length - 1) {
      const x1 = blockXs[i] + widths[i];
      const x2 = pert && pert.position === i + 1 ? pertSumX - rSum : blockXs[i + 1];
      parts.push(
        `<line class="sbk-wire" x1="${x1}" y1="${yMain}" x2="${x2}" y2="${yMain}" stroke="#0F172A" stroke-width="1.8" marker-end="url(#${markerId})" />`,
      );
    }
  });

  // Sortie
  const lastEnd = blockXs[spec.directe.length - 1] + widths[spec.directe.length - 1];
  parts.push(
    `<line class="sbk-wire" x1="${lastEnd}" y1="${yMain}" x2="${sortieEndX}" y2="${yMain}" stroke="#0F172A" stroke-width="1.8" marker-end="url(#${markerId})" />`,
    `<text class="sbk-io" x="${sortieEndX - 4}" y="${yMain - 9}" text-anchor="end" font-size="12.5" font-weight="600" fill="#0A66C2">${esc(spec.sortie)}</text>`,
  );

  // Chaîne de retour
  if (hasFeedback) {
    parts.push(
      `<circle class="sbk-dot" cx="${takeoffX}" cy="${yMain}" r="3.6" fill="#0F172A" />`,
      `<line class="sbk-wire" x1="${takeoffX}" y1="${yMain}" x2="${takeoffX}" y2="${yFeedback}" stroke="#0F172A" stroke-width="1.8" />`,
    );
    if (spec.retour.length === 0) {
      parts.push(
        `<line class="sbk-wire" x1="${takeoffX}" y1="${yFeedback}" x2="${sumX}" y2="${yFeedback}" stroke="#0F172A" stroke-width="1.8" />`,
      );
    } else {
      const rWidths = spec.retour.map(measureBlockWidth);
      const rTotal = rWidths.reduce((a, b) => a + b, 0) + gap * (spec.retour.length - 1);
      const midSpan = (sumX + takeoffX) / 2;
      let rCursor = midSpan + rTotal / 2;
      let prevX = takeoffX;

      spec.retour.forEach((rb, i) => {
        const bw = rWidths[i];
        const bx = rCursor - bw;
        parts.push(
          `<line class="sbk-wire" x1="${prevX}" y1="${yFeedback}" x2="${bx + bw}" y2="${yFeedback}" stroke="#0F172A" stroke-width="1.8" marker-end="url(#${markerId})" />`,
          renderBlockSvg(rb, bx, yFeedback, bw, blockH),
        );
        prevX = bx;
        rCursor = bx - gap;
      });
      parts.push(
        `<line class="sbk-wire" x1="${prevX}" y1="${yFeedback}" x2="${sumX}" y2="${yFeedback}" stroke="#0F172A" stroke-width="1.8" />`,
      );
    }
    parts.push(
      `<line class="sbk-wire" x1="${sumX}" y1="${yFeedback}" x2="${sumX}" y2="${yMain + rSum}" stroke="#0F172A" stroke-width="1.8" marker-end="url(#${markerId})" />`,
    );
  }

  parts.push('</svg>');
  return sanitizeSvg(parts.join(''));
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. LIAISONS MÉCANIQUES NORMALISÉES CPGE / NF (```liaison)
// ─────────────────────────────────────────────────────────────────────────────

export type LiaisonType =
  | 'encastrement'
  | 'pivot'
  | 'glissiere'
  | 'pivot_glissant'
  | 'helicoidale'
  | 'rotule'
  | 'appui_plan'
  | 'lineaire_annulaire'
  | 'lineaire_rectiligne'
  | 'ponctuelle';

export type LiaisonItem = {
  type: LiaisonType;
  nom?: string;
  axe?: string;
  solide1?: string;
  solide2?: string;
  ddl?: boolean;
};

export type LiaisonSpec = {
  legende?: string;
  liaisons: LiaisonItem[];
};

const LIAISON_META: Record<LiaisonType, { label: string; ddl: string; dof: number }> = {
  encastrement: { label: 'Encastrement', ddl: '0 DDL (fixe)', dof: 0 },
  pivot: { label: 'Pivot', ddl: '1 DDL · R', dof: 1 },
  glissiere: { label: 'Glissière', ddl: '1 DDL · T', dof: 1 },
  pivot_glissant: { label: 'Pivot glissant', ddl: '2 DDL · T, R', dof: 2 },
  helicoidale: { label: 'Hélicoïdale', ddl: '1 DDL · T=p·R', dof: 1 },
  rotule: { label: 'Rotule', ddl: '3 DDL · 3R', dof: 3 },
  appui_plan: { label: 'Appui plan', ddl: '3 DDL · 2T, R', dof: 3 },
  lineaire_annulaire: { label: 'Linéaire annulaire', ddl: '4 DDL · T, 3R', dof: 4 },
  lineaire_rectiligne: { label: 'Linéaire rectiligne', ddl: '4 DDL · 2T, 2R', dof: 4 },
  ponctuelle: { label: 'Ponctuelle', ddl: '5 DDL · 2T, 3R', dof: 5 },
};

function resolveLiaisonType(raw: string): LiaisonType | null {
  const k = normKey(raw);
  if (k === 'encastrement' || k === 'encastre' || k === 'fixe') return 'encastrement';
  if (k === 'pivot' || k === 'rotoid' || k === 'rotoide') return 'pivot';
  if (k === 'glissiere' || k === 'prismatique') return 'glissiere';
  if (k === 'pivotglissant' || k === 'cylindrique' || k === 'pivotg') return 'pivot_glissant';
  if (k === 'helicoidale' || k === 'helice' || k === 'vis') return 'helicoidale';
  if (k === 'rotule' || k === 'spherique') return 'rotule';
  if (k === 'appuiplan' || k === 'plan' || k === 'plane') return 'appui_plan';
  if (k === 'lineaireannulaire' || k === 'spherecylindre' || k === 'annulaire') return 'lineaire_annulaire';
  if (k === 'lineairerectiligne' || k === 'cylindreplan' || k === 'rectiligne') return 'lineaire_rectiligne';
  if (k === 'ponctuelle' || k === 'sphereplan' || k === 'point') return 'ponctuelle';
  return null;
}

export function parseLiaisonBlock(rawCode: string): LiaisonSpec | null {
  const obj = parseLenientObj(rawCode);
  if (!obj) return null;

  const liaisons: LiaisonItem[] = [];
  if (Array.isArray(obj.liaisons)) {
    for (const raw of obj.liaisons) {
      if (typeof raw === 'string') {
        const t = resolveLiaisonType(raw);
        if (t) liaisons.push({ type: t, ddl: obj.ddl !== false });
      } else if (raw && typeof raw === 'object') {
        const rec = raw as Record<string, unknown>;
        const t = resolveLiaisonType(String(rec.type ?? rec.liaison ?? rec.nom ?? ''));
        if (!t) continue;
        liaisons.push({
          type: t,
          ...(typeof rec.nom === 'string' && rec.nom.trim() ? { nom: rec.nom.trim() } : {}),
          ...(typeof rec.axe === 'string' && rec.axe.trim() ? { axe: rec.axe.trim() } : {}),
          ...(typeof rec.solide1 === 'string' && rec.solide1.trim() ? { solide1: rec.solide1.trim() } : {}),
          ...(typeof rec.solide2 === 'string' && rec.solide2.trim() ? { solide2: rec.solide2.trim() } : {}),
          ddl: rec.ddl !== undefined ? rec.ddl !== false : obj.ddl !== false,
        });
      }
    }
  } else if (typeof obj.type === 'string') {
    const t = resolveLiaisonType(obj.type);
    if (t) {
      liaisons.push({
        type: t,
        ...(typeof obj.nom === 'string' && obj.nom.trim() ? { nom: obj.nom.trim() } : {}),
        ...(typeof obj.axe === 'string' && obj.axe.trim() ? { axe: obj.axe.trim() } : {}),
        ...(typeof obj.solide1 === 'string' && obj.solide1.trim() ? { solide1: obj.solide1.trim() } : {}),
        ...(typeof obj.solide2 === 'string' && obj.solide2.trim() ? { solide2: obj.solide2.trim() } : {}),
        ddl: obj.ddl !== false,
      });
    }
  }

  if (liaisons.length === 0) return null;
  const legende =
    typeof obj.legende === 'string' && obj.legende.trim()
      ? obj.legende.trim()
      : typeof obj.titre === 'string' && obj.titre.trim()
        ? obj.titre.trim()
        : undefined;

  return { liaisons, ...(legende ? { legende } : {}) };
}

function drawLiaisonGlyph(item: LiaisonItem, cx: number, cy: number): string {
  const s1 = '#0A66C2';
  const s2 = '#DD0033';
  const p: string[] = [];

  const lab1 = esc(item.solide1 || '1');
  const lab2 = esc(item.solide2 || '2');
  const axe = item.axe ? esc(item.axe) : '';

  switch (item.type) {
    case 'encastrement':
      // Deux solides soudés + petit triangle de liaison rigide
      p.push(
        `<line class="sl-s1" x1="${cx - 52}" y1="${cy}" x2="${cx + 52}" y2="${cy}" stroke="${s1}" stroke-width="2.6" />`,
        `<line class="sl-s2" x1="${cx - 8}" y1="${cy}" x2="${cx - 8}" y2="${cy - 32}" stroke="${s2}" stroke-width="2.6" />`,
        `<line class="sl-s2" x1="${cx - 8}" y1="${cy - 32}" x2="${cx + 30}" y2="${cy - 32}" stroke="${s2}" stroke-width="2.6" />`,
        `<polygon class="sl-s1-fill" points="${cx - 8},${cy} ${cx + 4},${cy} ${cx - 8},${cy - 12}" fill="${s1}" />`,
        `<text class="sl-t1" x="${cx - 46}" y="${cy + 16}" font-size="11" font-weight="700" fill="${s1}">${lab1}</text>`,
        `<text class="sl-t2" x="${cx + 34}" y="${cy - 28}" font-size="11" font-weight="700" fill="${s2}">${lab2}</text>`,
      );
      break;

    case 'pivot':
      // Cylindre rouge + arbre bleu + épaulements (arrêts en translation)
      p.push(
        `<line class="sl-axis" x1="${cx - 60}" y1="${cy}" x2="${cx + 60}" y2="${cy}" stroke="#64748B" stroke-width="1" stroke-dasharray="5 3" />`,
        `<line class="sl-s1" x1="${cx - 50}" y1="${cy}" x2="${cx + 50}" y2="${cy}" stroke="${s1}" stroke-width="2.6" />`,
        `<rect class="sl-s2-box" x="${cx - 24}" y="${cy - 14}" width="48" height="28" fill="none" stroke="${s2}" stroke-width="2.4" />`,
        `<line class="sl-s1" x1="${cx - 30}" y1="${cy - 20}" x2="${cx - 30}" y2="${cy + 20}" stroke="${s1}" stroke-width="2.4" />`,
        `<line class="sl-s1" x1="${cx + 30}" y1="${cy - 20}" x2="${cx + 30}" y2="${cy + 20}" stroke="${s1}" stroke-width="2.4" />`,
        `<line class="sl-s2" x1="${cx}" y1="${cy - 14}" x2="${cx}" y2="${cy - 30}" stroke="${s2}" stroke-width="2.4" />`,
        `<text class="sl-t1" x="${cx - 50}" y="${cy + 18}" font-size="11" font-weight="700" fill="${s1}">${lab1}</text>`,
        `<text class="sl-t2" x="${cx + 7}" y="${cy - 25}" font-size="11" font-weight="700" fill="${s2}">${lab2}</text>`,
      );
      break;

    case 'glissiere':
      // Pavé prismatique avec barre diagonale normalisée NF
      p.push(
        `<line class="sl-axis" x1="${cx - 60}" y1="${cy}" x2="${cx + 60}" y2="${cy}" stroke="#64748B" stroke-width="1" stroke-dasharray="5 3" />`,
        `<line class="sl-s1" x1="${cx - 52}" y1="${cy}" x2="${cx - 24}" y2="${cy}" stroke="${s1}" stroke-width="2.6" />`,
        `<line class="sl-s1" x1="${cx + 24}" y1="${cy}" x2="${cx + 52}" y2="${cy}" stroke="${s1}" stroke-width="2.6" />`,
        `<rect class="sl-s2-box" x="${cx - 24}" y="${cy - 15}" width="48" height="30" fill="none" stroke="${s2}" stroke-width="2.4" />`,
        `<line class="sl-s1" x1="${cx - 24}" y1="${cy + 15}" x2="${cx + 24}" y2="${cy - 15}" stroke="${s1}" stroke-width="2.2" />`,
        `<line class="sl-s2" x1="${cx}" y1="${cy - 15}" x2="${cx}" y2="${cy - 31}" stroke="${s2}" stroke-width="2.4" />`,
        `<text class="sl-t1" x="${cx - 50}" y="${cy + 18}" font-size="11" font-weight="700" fill="${s1}">${lab1}</text>`,
        `<text class="sl-t2" x="${cx + 7}" y="${cy - 26}" font-size="11" font-weight="700" fill="${s2}">${lab2}</text>`,
      );
      break;

    case 'pivot_glissant':
      // Cylindre ouvert sans épaulements (translation + rotation libres)
      p.push(
        `<line class="sl-axis" x1="${cx - 60}" y1="${cy}" x2="${cx + 60}" y2="${cy}" stroke="#64748B" stroke-width="1" stroke-dasharray="5 3" />`,
        `<line class="sl-s1" x1="${cx - 52}" y1="${cy}" x2="${cx + 52}" y2="${cy}" stroke="${s1}" stroke-width="2.6" />`,
        `<rect class="sl-s2-box" x="${cx - 24}" y="${cy - 14}" width="48" height="28" fill="none" stroke="${s2}" stroke-width="2.4" />`,
        `<line class="sl-s2" x1="${cx}" y1="${cy - 14}" x2="${cx}" y2="${cy - 30}" stroke="${s2}" stroke-width="2.4" />`,
        `<text class="sl-t1" x="${cx - 50}" y="${cy + 18}" font-size="11" font-weight="700" fill="${s1}">${lab1}</text>`,
        `<text class="sl-t2" x="${cx + 7}" y="${cy - 25}" font-size="11" font-weight="700" fill="${s2}">${lab2}</text>`,
      );
      break;

    case 'helicoidale':
      // Pivot glissant + filet hélicoïdal
      p.push(
        `<line class="sl-axis" x1="${cx - 60}" y1="${cy}" x2="${cx + 60}" y2="${cy}" stroke="#64748B" stroke-width="1" stroke-dasharray="5 3" />`,
        `<line class="sl-s1" x1="${cx - 52}" y1="${cy}" x2="${cx + 52}" y2="${cy}" stroke="${s1}" stroke-width="2.6" />`,
        `<rect class="sl-s2-box" x="${cx - 24}" y="${cy - 14}" width="48" height="28" fill="none" stroke="${s2}" stroke-width="2.4" />`,
        `<path class="sl-s1" d="M ${cx - 18},${cy + 12} Q ${cx - 10},${cy - 12} ${cx - 2},${cy + 12} Q ${cx + 6},${cy - 12} ${cx + 14},${cy + 12}" fill="none" stroke="${s1}" stroke-width="2" />`,
        `<line class="sl-s2" x1="${cx}" y1="${cy - 14}" x2="${cx}" y2="${cy - 30}" stroke="${s2}" stroke-width="2.4" />`,
        `<text class="sl-t1" x="${cx - 50}" y="${cy + 18}" font-size="11" font-weight="700" fill="${s1}">${lab1}</text>`,
        `<text class="sl-t2" x="${cx + 7}" y="${cy - 25}" font-size="11" font-weight="700" fill="${s2}">${lab2}</text>`,
      );
      break;

    case 'rotule':
      // Sphère bleue dans calotte sphérique rouge
      p.push(
        `<circle class="sl-s1-ring" cx="${cx}" cy="${cy}" r="14" fill="none" stroke="${s1}" stroke-width="2.5" />`,
        `<path class="sl-s2" d="M ${cx - 21},${cy - 6} A 22 22 0 1 0 ${cx + 21},${cy - 6}" fill="none" stroke="${s2}" stroke-width="2.6" />`,
        `<line class="sl-s1" x1="${cx}" y1="${cy - 14}" x2="${cx}" y2="${cy - 34}" stroke="${s1}" stroke-width="2.6" />`,
        `<line class="sl-s2" x1="${cx}" y1="${cy + 22}" x2="${cx}" y2="${cy + 36}" stroke="${s2}" stroke-width="2.6" />`,
        `<text class="sl-t1" x="${cx + 7}" y="${cy - 24}" font-size="11" font-weight="700" fill="${s1}">${lab1}</text>`,
        `<text class="sl-t2" x="${cx + 7}" y="${cy + 35}" font-size="11" font-weight="700" fill="${s2}">${lab2}</text>`,
      );
      break;

    case 'appui_plan':
      // Deux plans parallèles en contact
      p.push(
        `<line class="sl-s2" x1="${cx - 42}" y1="${cy + 5}" x2="${cx + 42}" y2="${cy + 5}" stroke="${s2}" stroke-width="2.8" />`,
        `<line class="sl-s1" x1="${cx - 32}" y1="${cy - 1}" x2="${cx + 32}" y2="${cy - 1}" stroke="${s1}" stroke-width="2.6" />`,
        `<line class="sl-s1" x1="${cx}" y1="${cy - 1}" x2="${cx}" y2="${cy - 32}" stroke="${s1}" stroke-width="2.6" />`,
        `<line class="sl-s2" x1="${cx}" y1="${cy + 5}" x2="${cx}" y2="${cy + 32}" stroke="${s2}" stroke-width="2.6" />`,
        `<text class="sl-t1" x="${cx + 8}" y="${cy - 22}" font-size="11" font-weight="700" fill="${s1}">${lab1}</text>`,
        `<text class="sl-t2" x="${cx + 8}" y="${cy + 28}" font-size="11" font-weight="700" fill="${s2}">${lab2}</text>`,
      );
      break;

    case 'lineaire_annulaire':
      // Sphère bleue à l'intérieur d'un cylindre rouge
      p.push(
        `<line class="sl-axis" x1="${cx - 60}" y1="${cy}" x2="${cx + 60}" y2="${cy}" stroke="#64748B" stroke-width="1" stroke-dasharray="5 3" />`,
        `<circle class="sl-s1-ring" cx="${cx}" cy="${cy}" r="14" fill="none" stroke="${s1}" stroke-width="2.4" />`,
        `<line class="sl-s1" x1="${cx}" y1="${cy - 14}" x2="${cx}" y2="${cy - 32}" stroke="${s1}" stroke-width="2.4" />`,
        `<line class="sl-s2" x1="${cx - 32}" y1="${cy - 16}" x2="${cx + 32}" y2="${cy - 16}" stroke="${s2}" stroke-width="2.6" />`,
        `<line class="sl-s2" x1="${cx - 32}" y1="${cy + 16}" x2="${cx + 32}" y2="${cy + 16}" stroke="${s2}" stroke-width="2.6" />`,
        `<line class="sl-s2" x1="${cx + 22}" y1="${cy + 16}" x2="${cx + 22}" y2="${cy + 33}" stroke="${s2}" stroke-width="2.4" />`,
        `<text class="sl-t1" x="${cx + 7}" y="${cy - 24}" font-size="11" font-weight="700" fill="${s1}">${lab1}</text>`,
        `<text class="sl-t2" x="${cx + 28}" y="${cy + 31}" font-size="11" font-weight="700" fill="${s2}">${lab2}</text>`,
      );
      break;

    case 'lineaire_rectiligne':
      // Arête de dièdre bleue posée sur plan rouge
      p.push(
        `<line class="sl-s2" x1="${cx - 44}" y1="${cy + 12}" x2="${cx + 44}" y2="${cy + 12}" stroke="${s2}" stroke-width="2.8" />`,
        `<polyline class="sl-s1" points="${cx - 24},${cy - 18} ${cx},${cy + 11} ${cx + 24},${cy - 18}" fill="none" stroke="${s1}" stroke-width="2.6" stroke-linejoin="round" />`,
        `<line class="sl-s1" x1="${cx - 24}" y1="${cy - 18}" x2="${cx + 24}" y2="${cy - 18}" stroke="${s1}" stroke-width="2.2" />`,
        `<line class="sl-s2" x1="${cx}" y1="${cy + 12}" x2="${cx}" y2="${cy + 32}" stroke="${s2}" stroke-width="2.6" />`,
        `<text class="sl-t1" x="${cx + 28}" y="${cy - 14}" font-size="11" font-weight="700" fill="${s1}">${lab1}</text>`,
        `<text class="sl-t2" x="${cx + 8}" y="${cy + 30}" font-size="11" font-weight="700" fill="${s2}">${lab2}</text>`,
      );
      break;

    case 'ponctuelle':
      // Sphère bleue tangente à un plan rouge
      p.push(
        `<line class="sl-s2" x1="${cx - 44}" y1="${cy + 12}" x2="${cx + 44}" y2="${cy + 12}" stroke="${s2}" stroke-width="2.8" />`,
        `<circle class="sl-s1-ring" cx="${cx}" cy="${cy - 5}" r="16" fill="none" stroke="${s1}" stroke-width="2.5" />`,
        `<line class="sl-s1" x1="${cx}" y1="${cy - 21}" x2="${cx}" y2="${cy - 36}" stroke="${s1}" stroke-width="2.5" />`,
        `<line class="sl-s2" x1="${cx}" y1="${cy + 12}" x2="${cx}" y2="${cy + 32}" stroke="${s2}" stroke-width="2.5" />`,
        `<text class="sl-t1" x="${cx + 8}" y="${cy - 26}" font-size="11" font-weight="700" fill="${s1}">${lab1}</text>`,
        `<text class="sl-t2" x="${cx + 8}" y="${cy + 30}" font-size="11" font-weight="700" fill="${s2}">${lab2}</text>`,
      );
      break;
  }

  if (axe) {
    p.push(
      `<text class="sl-axe-lbl" x="${cx + 58}" y="${cy + 4}" font-size="10.5" font-weight="600" fill="#64748B">${axe}</text>`,
    );
  }

  return p.join('');
}

export function liaisonSpecToSvg(spec: LiaisonSpec): string | null {
  if (!spec.liaisons.length) return null;

  const n = spec.liaisons.length;
  const cols = n === 1 ? 1 : n === 2 ? 2 : n === 4 ? 2 : Math.min(3, n);
  const rows = Math.ceil(n / cols);

  const cardW = n === 1 ? 260 : 196;
  const cardH = 158;
  const gapX = 14;
  const gapY = 14;
  const pad = 12;

  const totalW = pad * 2 + cols * cardW + (cols - 1) * gapX;
  const totalH = pad * 2 + rows * cardH + (rows - 1) * gapY;

  const aria = esc(spec.legende || 'Liaisons mécaniques normalisées');
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" width="100%" class="seq-liaison" role="img" aria-label="${aria}" font-family='${FONT}'>`,
  ];

  spec.liaisons.forEach((item, idx) => {
    const c = idx % cols;
    const r = Math.floor(idx / cols);
    const x = pad + c * (cardW + gapX);
    const y = pad + r * (cardH + gapY);
    const meta = LIAISON_META[item.type];
    const title = item.nom || meta.label;
    const cx = x + cardW / 2;
    const cy = y + 82;

    parts.push(
      `<rect class="sl-card" x="${x}" y="${y}" width="${cardW}" height="${cardH}" rx="10" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.2" />`,
      `<text class="sl-title" x="${cx}" y="${y + 24}" text-anchor="middle" font-size="13" font-weight="600" fill="#0F172A">${esc(title)}</text>`,
      drawLiaisonGlyph(item, cx, cy),
    );
    if (item.ddl !== false) {
      parts.push(
        `<text class="sl-ddl" x="${cx}" y="${y + cardH - 14}" text-anchor="middle" font-size="10.8" font-weight="500" fill="#475569">${esc(meta.ddl)}</text>`,
      );
    }
  });

  parts.push('</svg>');
  return sanitizeSvg(parts.join(''));
}
