import { sanitizeSvg } from '../render/sanitizeSvg';

export type ChronoSignal = {
  name?: string;
  wave: string;
  data?: string[] | string;
};

export type ChronoSpec = {
  legende?: string;
  signal: ChronoSignal[];
  hscale?: number;
};

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

/** Analyse un bloc ` ```chrono ` / ` ```chronogramme ` / ` ```wavedrom ` (JSON strict ou virgules finales tolérées). */
export function parseChronoBlock(rawCode: string): ChronoSpec | null {
  const code = rawCode.trim();
  if (!code.startsWith('{')) return null;
  try {
    const cleaned = code.replace(/,\s*([}\]])/g, '$1');
    const obj = JSON.parse(cleaned) as Record<string, unknown>;
    const rawSignals = obj.signal ?? obj.signaux;
    if (!Array.isArray(rawSignals) || rawSignals.length === 0) return null;
    const signal: ChronoSignal[] = [];
    for (const s of rawSignals) {
      if (!s || typeof s !== 'object') continue;
      const rec = s as Record<string, unknown>;
      if (typeof rec.wave !== 'string' || !rec.wave.trim()) continue;
      const data = Array.isArray(rec.data)
        ? rec.data.map(String)
        : typeof rec.data === 'string'
          ? rec.data.trim().split(/\s+/).filter(Boolean)
          : undefined;
      signal.push({
        name: typeof rec.name === 'string' ? rec.name.trim() : typeof rec.nom === 'string' ? rec.nom.trim() : '',
        wave: rec.wave.trim(),
        ...(data ? { data } : {}),
      });
    }
    if (signal.length === 0) return null;
    const legende = typeof obj.legende === 'string'
      ? obj.legende.trim()
      : typeof obj.title === 'string'
        ? obj.title.trim()
        : typeof (obj.head as Record<string, unknown> | undefined)?.text === 'string'
          ? String((obj.head as Record<string, unknown>).text).trim()
          : undefined;
    const hscaleRaw = Number(obj.hscale ?? (obj.config as Record<string, unknown> | undefined)?.hscale);
    const hscale = Number.isFinite(hscaleRaw) && hscaleRaw > 0.4 && hscaleRaw <= 4 ? hscaleRaw : 1;
    return { signal, ...(legende ? { legende } : {}), hscale };
  } catch {
    return null;
  }
}

const isDataChar = (ch: string) => ch === '=' || ch === '2' || ch === '3' || ch === '4' || ch === '5';

function resolveWaveChars(wave: string): string[] {
  const out: string[] = [];
  let prev = 'x';
  for (const ch of wave) {
    if (ch === '.') {
      out.push(prev === 'p' || prev === 'P' || prev === 'n' || prev === 'N' ? prev : prev);
    } else {
      out.push(ch);
      prev = ch;
    }
  }
  return out;
}

/**
 * Rend un chronogramme logique (format WaveDrom JSON simplifié) en SVG vectoriel autonome,
 * sans dépendance CommonJS externe et compatible mode sombre / impression PDF.
 */
export function chronoSpecToSvg(spec: ChronoSpec): string | null {
  if (!spec.signal.length) return null;
  const maxSteps = Math.max(1, ...spec.signal.map((s) => s.wave.length));
  const stepW = Math.round(44 * (spec.hscale ?? 1));
  const rowH = 38;
  const sigH = 22;
  const maxNameLen = Math.max(3, ...spec.signal.map((s) => (s.name ?? '').length));
  const labelW = Math.min(130, Math.max(66, maxNameLen * 8 + 20));
  const padTop = 18;
  const padRight = 18;
  const padBottom = 16;
  const totalW = labelW + maxSteps * stepW + padRight;
  const totalH = padTop + spec.signal.length * rowH + padBottom;

  const parts: string[] = [];
  const aria = esc(spec.legende || 'Chronogramme logique');
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" width="100%" class="seq-chrono" role="img" aria-label="${aria}">`,
  );

  // Grille verticale des fronts d'horloge / cycles
  for (let c = 0; c <= maxSteps; c++) {
    const x = labelW + c * stepW;
    parts.push(
      `<line class="ch-grid" x1="${x}" y1="${padTop - 6}" x2="${x}" y2="${totalH - padBottom + 4}" stroke="#CBD5E1" stroke-width="1" stroke-dasharray="3 3" />`,
    );
  }

  spec.signal.forEach((sig, rowIdx) => {
    const yTop = padTop + rowIdx * rowH + 6;
    const yBot = yTop + sigH;
    const yMid = (yTop + yBot) / 2;
    const chars = resolveWaveChars(sig.wave);
    const dataList = Array.isArray(sig.data) ? sig.data : [];
    let dataIdx = 0;

    if (sig.name) {
      parts.push(
        `<text class="ch-label" x="${labelW - 10}" y="${yMid + 4}" text-anchor="end" font-family="Inter, system-ui, sans-serif" font-size="12.5" font-weight="600" fill="#0F172A">${esc(sig.name)}</text>`,
      );
    }

    const wavePaths: string[] = [];
    let prevLevel: 'low' | 'high' | 'mid' | 'bus' | null = null;

    let i = 0;
    while (i < chars.length) {
      const rawCh = sig.wave[i];
      const ch = chars[i];
      const x0 = labelW + i * stepW;

      if (isDataChar(rawCh)) {
        let j = i + 1;
        while (j < sig.wave.length && sig.wave[j] === '.') j++;
        const x1 = labelW + j * stepW;
        const bev = Math.min(6, (x1 - x0) * 0.25);
        const fill = rawCh === '3' ? '#FEF3C7' : rawCh === '4' ? '#DBEAFE' : rawCh === '5' ? '#DCFCE7' : '#F1F5F9';
        const d = `M ${x0},${yMid} L ${x0 + bev},${yTop} L ${x1 - bev},${yTop} L ${x1},${yMid} L ${x1 - bev},${yBot} L ${x0 + bev},${yBot} Z`;
        parts.push(`<path class="ch-bus" d="${d}" fill="${fill}" stroke="#0F172A" stroke-width="1.6" stroke-linejoin="round" />`);
        const text = dataList[dataIdx++];
        if (text) {
          parts.push(
            `<text class="ch-data" x="${(x0 + x1) / 2}" y="${yMid + 4}" text-anchor="middle" font-family="JetBrains Mono, ui-monospace, monospace" font-size="10.5" font-weight="600" fill="#0F172A">${esc(text)}</text>`,
          );
        }
        prevLevel = 'bus';
        i = j;
        continue;
      }

      const x1 = x0 + stepW;
      const xMid = x0 + stepW / 2;

      if (ch === 'p' || ch === 'P') {
        if (prevLevel === 'high') wavePaths.push(`L ${x0},${yBot}`);
        else wavePaths.push(`M ${x0},${yBot}`);
        wavePaths.push(`L ${x0},${yTop} L ${xMid},${yTop} L ${xMid},${yBot} L ${x1},${yBot}`);
        if (ch === 'P') {
          parts.push(`<polygon class="ch-arrow" points="${x0 - 3.5},${yMid + 2} ${x0 + 3.5},${yMid + 2} ${x0},${yMid - 4}" fill="#DD0033" />`);
        }
        prevLevel = 'low';
      } else if (ch === 'n' || ch === 'N') {
        if (prevLevel === 'low') wavePaths.push(`L ${x0},${yTop}`);
        else wavePaths.push(`M ${x0},${yTop}`);
        wavePaths.push(`L ${x0},${yBot} L ${xMid},${yBot} L ${xMid},${yTop} L ${x1},${yTop}`);
        if (ch === 'N') {
          parts.push(`<polygon class="ch-arrow" points="${x0 - 3.5},${yMid - 2} ${x0 + 3.5},${yMid - 2} ${x0},${yMid + 4}" fill="#DD0033" />`);
        }
        prevLevel = 'high';
      } else if (ch === '1' || ch === 'h' || ch === 'H') {
        if (prevLevel === 'low') wavePaths.push(`L ${x0},${yTop} L ${x1},${yTop}`);
        else if (prevLevel === 'high') wavePaths.push(`L ${x1},${yTop}`);
        else wavePaths.push(`M ${x0},${yTop} L ${x1},${yTop}`);
        prevLevel = 'high';
      } else if (ch === '0' || ch === 'l' || ch === 'L') {
        if (prevLevel === 'high') wavePaths.push(`L ${x0},${yBot} L ${x1},${yBot}`);
        else if (prevLevel === 'low') wavePaths.push(`L ${x1},${yBot}`);
        else wavePaths.push(`M ${x0},${yBot} L ${x1},${yBot}`);
        prevLevel = 'low';
      } else if (ch === 'x' || ch === 'X') {
        parts.push(`<rect class="ch-undef" x="${x0}" y="${yTop}" width="${stepW}" height="${sigH}" fill="#E2E8F0" stroke="#64748B" stroke-width="1.2" />`);
        prevLevel = 'mid';
      } else {
        // Haute impédance 'z' ou inconnu : ligne médiane
        wavePaths.push(`${prevLevel === 'mid' ? 'L' : 'M'} ${x0},${yMid} L ${x1},${yMid}`);
        prevLevel = 'mid';
      }
      i++;
    }

    if (wavePaths.length > 0) {
      parts.push(
        `<path class="ch-wave" d="${wavePaths.join(' ')}" fill="none" stroke="#0F172A" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" />`,
      );
    }
  });

  parts.push('</svg>');
  return sanitizeSvg(parts.join(''));
}
