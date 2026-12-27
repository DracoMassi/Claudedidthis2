import { DEFAULT_PALETTE, type FichePalette } from '../render/palette';
import { compile, ExprError, RESERVED_GRAPH_NAMES } from './expr';

export type Axe = { min: number; max: number; pas?: number; label?: string };
export type Courbe = { expr: string; domaine?: [number, number]; label?: string; style?: 'plein' | 'tirets' | 'pointilles' };
export type Point = { x: number; y: number; label?: string; marque?: 'rond' | 'croix' | 'carre' };
export type Droite = { x?: number; y?: number; label?: string; style?: 'plein' | 'tirets' | 'pointilles' };
export type Zone = { haut: string; bas: string; de: number; a: number; label?: string };
export type GrapheParametre = {
  nom: string;
  label?: string;
  min: number;
  max: number;
  pas?: number;
  valeur?: number;
};
export type Graphe = {
  type: 'graphe'; legende?: string;
  axes: { x: Axe; y: Axe; grille?: boolean };
  parametres?: GrapheParametre[];
  courbes?: Courbe[]; points?: Point[]; droites?: Droite[]; zones?: Zone[];
};

const PARAM_NAME_RE = /^[A-Za-z_][A-Za-z_0-9]*$/;
const MAX_PARAMS = 6;

/** Retourne les paramètres valides et dédupliqués d’un graphe (max 6). */
export function getValidParams(b: Graphe): GrapheParametre[] {
  if (!Array.isArray(b.parametres) || b.parametres.length === 0) return [];
  const seen = new Set<string>();
  const out: GrapheParametre[] = [];
  for (const raw of b.parametres) {
    if (!raw || typeof raw.nom !== 'string') continue;
    const nom = raw.nom.trim();
    if (!PARAM_NAME_RE.test(nom) || RESERVED_GRAPH_NAMES.has(nom) || seen.has(nom)) continue;
    const min = Number(raw.min);
    const max = Number(raw.max);
    if (!Number.isFinite(min) || !Number.isFinite(max) || !(min < max)) continue;
    const pasRaw = raw.pas !== undefined ? Number(raw.pas) : undefined;
    const pas = pasRaw !== undefined && Number.isFinite(pasRaw) && pasRaw > 0 ? pasRaw : undefined;
    const valRaw = raw.valeur !== undefined ? Number(raw.valeur) : undefined;
    const valeur = valRaw !== undefined && Number.isFinite(valRaw) ? Math.min(max, Math.max(min, valRaw)) : undefined;
    seen.add(nom);
    out.push({
      nom,
      ...(typeof raw.label === 'string' && raw.label.trim() ? { label: raw.label.trim() } : {}),
      min,
      max,
      ...(pas !== undefined ? { pas } : {}),
      ...(valeur !== undefined ? { valeur } : {}),
    });
    if (out.length >= MAX_PARAMS) break;
  }
  return out;
}

/** Valeurs par défaut des paramètres (clamped dans `[min, max]`, sinon milieu de l’intervalle). */
export function defaultParamValues(b: Graphe): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of getValidParams(b)) {
    const mid = Math.round(((p.min + p.max) / 2) * 1e6) / 1e6;
    out[p.nom] = p.valeur !== undefined ? Math.min(p.max, Math.max(p.min, p.valeur)) : mid;
  }
  return out;
}

const W = 1096, H = 650, MR = 40, MT = 58, MB = 84;
const NEUTRES = ['#1A1A1A', '#0A66C2', '#555555', '#8A8A8A'];
const SAMPLES = 800;

const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const n2 = (v: number) => (Math.round(v * 100) / 100).toString();
/** Nombre à la française (virgule, vrai signe moins). */
export const fmt = (v: number) => (Math.abs(v) < 1e-9 ? 0 : Math.round(v * 1e6) / 1e6).toString().replace('.', ',').replace('-', '−');

/** Pas de graduation « rond » (1, 2 ou 5 × 10ⁿ) donnant environ `cible` graduations. */
export function niceStep(range: number, cible = 8): number {
  const raw = range / cible;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const r = raw / mag;
  return (r <= 1 ? 1 : r <= 2 ? 2 : r <= 5 ? 5 : 10) * mag;
}

const dash = (s?: string) => (s === 'tirets' ? ' stroke-dasharray="14 9"' : s === 'pointilles' ? ' stroke-dasharray="2 9" stroke-linecap="round"' : '');
let gradSeq = 0;

/** 1re courbe : couleur (ou dégradé) des titres de la palette ; les suivantes : teintes bien distinctes (noir, bleu, gris). */
const couleur = (i: number, pal: FichePalette, gradId?: string) =>
  i === 0 ? (gradId ? `url(#${gradId})` : pal.titre) : NEUTRES[(i - 1) % NEUTRES.length];

/** Problèmes d'un bloc graphe (pour la validation et le tour de correction de Gemini). */
export function graphProblems(b: Graphe): string[] {
  const out: string[] = [];
  const { x, y } = b.axes ?? ({} as Graphe['axes']);
  if (!x || !y || !(x.min < x.max) || !(y.min < y.max)) return ['axes : « min » doit être inférieur à « max » pour x et pour y'];
  for (const [nom, a] of [['x', x], ['y', y]] as const) {
    if (a.pas !== undefined && (a.pas <= 0 || (a.max - a.min) / a.pas > 30)) out.push(`axe ${nom} : « pas » invalide (au plus 30 graduations)`);
  }
  const seenParams = new Set<string>();
  if (Array.isArray(b.parametres)) {
    if (b.parametres.length > MAX_PARAMS) out.push(`parametres : au plus ${MAX_PARAMS} paramètres interactifs`);
    b.parametres.forEach((p, i) => {
      const nom = typeof p?.nom === 'string' ? p.nom.trim() : '';
      if (!PARAM_NAME_RE.test(nom)) out.push(`paramètre ${i + 1} : nom invalide (lettres/chiffres/underscore)`);
      else if (RESERVED_GRAPH_NAMES.has(nom)) out.push(`paramètre ${i + 1} : nom réservé « ${nom} »`);
      else if (seenParams.has(nom)) out.push(`paramètre ${i + 1} : nom en double « ${nom} »`);
      else seenParams.add(nom);
      if (!(Number(p?.min) < Number(p?.max))) out.push(`paramètre ${i + 1} : « min » doit être inférieur à « max »`);
      if (p?.pas !== undefined && !(Number(p.pas) > 0)) out.push(`paramètre ${i + 1} : « pas » doit être strictement positif`);
    });
  }
  const paramEnv = defaultParamValues(b);
  const env = Object.keys(paramEnv).length > 0 ? paramEnv : undefined;
  if (!(b.courbes?.length || b.points?.length || b.droites?.length || b.zones?.length)) out.push('graphe vide : ajoute au moins une courbe, un point, une droite ou une zone');
  (b.courbes ?? []).forEach((c, i) => {
    try {
      const f = compile(c.expr, env);
      const [d0, d1] = c.domaine ?? [x.min, x.max];
      let finies = 0, visibles = 0;
      for (let k = 0; k <= 60; k++) {
        const v = f(d0 + ((d1 - d0) * k) / 60);
        if (Number.isFinite(v)) { finies++; if (v >= y.min && v <= y.max) visibles++; }
      }
      if (!finies) out.push(`courbe ${i + 1} : aucune valeur réelle sur le domaine`);
      else if (!visibles) out.push(`courbe ${i + 1} : entièrement hors de la fenêtre des axes (ajuste les bornes de y)`);
    } catch (e) { out.push(`courbe ${i + 1} : ${e instanceof ExprError ? e.message : 'expression invalide'}`); }
  });
  (b.zones ?? []).forEach((z, i) => {
    for (const k of ['haut', 'bas'] as const) {
      try { compile(z[k], env); } catch (e) { out.push(`zone ${i + 1} (${k}) : ${e instanceof ExprError ? e.message : 'expression invalide'}`); }
    }
  });
  (b.droites ?? []).forEach((d, i) => { if ((d.x === undefined) === (d.y === undefined)) out.push(`droite ${i + 1} : indique exactement « x » ou « y »`); });
  return out;
}

type Pt = { x: number; y: number };

/** Partie d'un segment située dans la fenêtre verticale [ymin, ymax] (null si aucune) ; `t0`/`t1` : positions de coupe. */
export function clipSegment(p0: Pt, p1: Pt, ymin: number, ymax: number): { a: Pt; b: Pt; t0: number; t1: number } | null {
  const dy = p1.y - p0.y;
  let t0 = 0, t1 = 1;
  if (dy === 0) {
    if (p0.y < ymin || p0.y > ymax) return null;
  } else {
    const ta = (ymin - p0.y) / dy, tb = (ymax - p0.y) / dy;
    t0 = Math.max(0, Math.min(ta, tb));
    t1 = Math.min(1, Math.max(ta, tb));
    if (t0 > t1) return null;
  }
  const at = (t: number): Pt => ({ x: p0.x + t * (p1.x - p0.x), y: p0.y + t * dy });
  return { a: at(t0), b: at(t1), t0, t1 };
}

/**
 * Chemins SVG d'une courbe : le tracé est coupé là où la fonction n'est pas définie, aux asymptotes (saut de signe
 * de plus de 70 % de la hauteur) et aux bords de la fenêtre.
 */
export function curvePaths(f: (x: number) => number, d0: number, d1: number, ymin: number, ymax: number, map: (p: Pt) => string): string[] {
  const hauteur = ymax - ymin;
  const out: string[] = [];
  let sub: string[] = [];
  const flush = () => { if (sub.length > 1) out.push(`M${sub.join('L')}`); sub = []; };
  let prev: Pt | null = null;
  let contigu = false;
  for (let k = 0; k <= SAMPLES; k++) {
    const x = d0 + ((d1 - d0) * k) / SAMPLES;
    const cur = { x, y: f(x) };
    if (!Number.isFinite(cur.y)) { flush(); prev = null; contigu = false; continue; }
    if (prev) {
      if (Math.abs(cur.y - prev.y) > 0.7 * hauteur && Math.sign(cur.y) !== Math.sign(prev.y)) { flush(); contigu = false; }
      else {
        const seg = clipSegment(prev, cur, ymin, ymax);
        if (!seg) { flush(); contigu = false; }
        else {
          if (!(contigu && seg.t0 === 0)) { flush(); sub = [map(seg.a)]; }
          sub.push(map(seg.b));
          contigu = seg.t1 === 1;
        }
      }
    }
    prev = cur;
  }
  flush();
  return out;
}

/** Dessine le graphe en SVG (1096 × 650, largeur utile d'une page). Rendu clair pour PDF/export et thème sémantique CSS à l'écran. */
export function graphToSvg(b: Graphe, pal: FichePalette = DEFAULT_PALETTE, paramValues?: Record<string, number>): string {
  const { x: ax, y: ay } = b.axes;
  const baseEnv = defaultParamValues(b);
  const hasParams = Object.keys(baseEnv).length > 0;
  const env = hasParams ? { ...baseEnv, ...(paramValues ?? {}) } : undefined;
  const pasX = ax.pas ?? niceStep(ax.max - ax.min), pasY = ay.pas ?? niceStep(ay.max - ay.min);
  const ticks = (a: Axe, pas: number) => { const o: number[] = []; for (let v = Math.ceil(a.min / pas - 1e-9) * pas; v <= a.max + 1e-9; v += pas) o.push(Math.abs(v) < 1e-9 ? 0 : v); return o; };
  const tx = ticks(ax, pasX), ty = ticks(ay, pasY);
  const maxYTickLen = ty.reduce((m, v) => Math.max(m, fmt(v).length), 2);
  const ML = Math.min(168, Math.max(88, maxYTickLen * 13 + 32));
  const PW = W - ML - MR, PH = H - MT - MB;
  const sx = (v: number) => ML + ((v - ax.min) / (ax.max - ax.min)) * PW;
  const sy = (v: number) => MT + PH - ((v - ay.min) / (ay.max - ay.min)) * PH;
  const clampY = (v: number) => Math.min(ay.max, Math.max(ay.min, v));
  const x0 = ax.min <= 0 && ax.max >= 0 ? sx(0) : ML, y0 = ay.min <= 0 && ay.max >= 0 ? sy(0) : MT + PH;
  const g: string[] = [];
  const gradId = pal.gradient ? `seq-g-${++gradSeq}` : undefined;
  if (gradId) {
    const fin = pal.titreFin ?? pal.sousTitre;
    g.push(`<defs><linearGradient id="${gradId}" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="${esc(pal.titre)}"/><stop offset="100%" stop-color="${esc(fin)}"/></linearGradient></defs>`);
  }
  if (b.axes.grille !== false) {
    for (const v of tx) g.push(`<line class="g-grid" x1="${n2(sx(v))}" y1="${MT}" x2="${n2(sx(v))}" y2="${MT + PH}" stroke="#E2E8F0" stroke-width="1"/>`);
    for (const v of ty) g.push(`<line class="g-grid" x1="${ML}" y1="${n2(sy(v))}" x2="${ML + PW}" y2="${n2(sy(v))}" stroke="#E2E8F0" stroke-width="1"/>`);
  }
  g.push(`<rect class="g-frame" x="${ML}" y="${MT}" width="${PW}" height="${PH}" rx="2" fill="none" stroke="#CBD5E1" stroke-width="1.2"/>`);
  // zones
  (b.zones ?? []).forEach((z, i) => {
    try {
      const h = compile(z.haut, env), l = compile(z.bas, env);
      const hi: string[] = [], lo: string[] = [];
      for (let k = 0; k <= 200; k++) {
        const x = z.de + ((z.a - z.de) * k) / 200;
        const yh = h(x), yl = l(x);
        if (!Number.isFinite(yh) || !Number.isFinite(yl)) continue;
        hi.push(`${n2(sx(x))},${n2(sy(clampY(yh)))}`); lo.unshift(`${n2(sx(x))},${n2(sy(clampY(yl)))}`);
      }
      if (hi.length > 1) {
        const zoneCls = i === 0 && !gradId ? 'g-zone g-zone-main' : `g-zone g-zone-sec g-zone-sec-${Math.max(0, (i - 1) % 4)}`;
        g.push(`<polygon class="${zoneCls}" points="${[...hi, ...lo].join(' ')}" fill="${couleur(i, pal, gradId)}" fill-opacity="0.16" stroke="none"/>`);
      }
    } catch { /* expression invalide : signalée par graphProblems */ }
  });
  // axes + petites flèches directionnelles + graduations
  g.push(`<line class="g-axis" x1="${ML}" y1="${n2(y0)}" x2="${ML + PW}" y2="${n2(y0)}" stroke="#1E293B" stroke-width="2"/>`);
  g.push(`<line class="g-axis" x1="${n2(x0)}" y1="${MT}" x2="${n2(x0)}" y2="${MT + PH}" stroke="#1E293B" stroke-width="2"/>`);
  g.push(`<polygon class="g-axis-arrow" points="${n2(ML + PW + 6)},${n2(y0)} ${n2(ML + PW - 7)},${n2(y0 - 5)} ${n2(ML + PW - 7)},${n2(y0 + 5)}" fill="#1E293B"/>`);
  g.push(`<polygon class="g-axis-arrow" points="${n2(x0)},${n2(MT - 6)} ${n2(x0 - 5)},${n2(MT + 7)} ${n2(x0 + 5)},${n2(MT + 7)}" fill="#1E293B"/>`);
  for (const v of tx) g.push(`<text class="g-tick" x="${n2(sx(v))}" y="${MT + PH + 30}" font-size="22" font-weight="500" text-anchor="middle" fill="#475569">${fmt(v)}</text>`);
  for (const v of ty) g.push(`<text class="g-tick" x="${ML - 14}" y="${n2(sy(v) + 7)}" font-size="22" font-weight="500" text-anchor="end" fill="#475569">${fmt(v)}</text>`);
  if (ax.label) g.push(`<text class="g-label" x="${ML + PW}" y="${H - 14}" font-size="24" font-style="italic" font-weight="500" text-anchor="end" fill="#0F172A">${esc(ax.label)}</text>`);
  // Aligné à gauche au-dessus du cadre pour éviter tout rognage même sur les titres longs (ex. « Énergie d'interaction »)
  if (ay.label) g.push(`<text class="g-label" x="${ML}" y="${MT - 22}" font-size="24" font-style="italic" font-weight="500" text-anchor="start" fill="#0F172A">${esc(ay.label)}</text>`);
  // droites
  (b.droites ?? []).forEach((d) => {
    const st = dash(d.style ?? 'tirets');
    if (d.x !== undefined && d.x >= ax.min && d.x <= ax.max) {
      g.push(`<line class="g-asym" x1="${n2(sx(d.x))}" y1="${MT}" x2="${n2(sx(d.x))}" y2="${MT + PH}" stroke="#64748B" stroke-width="2.2"${st}/>`);
      if (d.label) g.push(`<text class="g-asym-label" x="${n2(sx(d.x) + 10)}" y="${MT + 26}" font-size="22" font-weight="600" fill="#475569" paint-order="stroke" stroke="#FFFFFF" stroke-width="6" stroke-linejoin="round">${esc(d.label)}</text>`);
    }
    if (d.y !== undefined && d.y >= ay.min && d.y <= ay.max) {
      g.push(`<line class="g-asym" x1="${ML}" y1="${n2(sy(d.y))}" x2="${ML + PW}" y2="${n2(sy(d.y))}" stroke="#64748B" stroke-width="2.2"${st}/>`);
      if (d.label) g.push(`<text class="g-asym-label" x="${ML + 12}" y="${n2(sy(d.y) - 10)}" font-size="22" font-weight="600" fill="#475569" paint-order="stroke" stroke="#FFFFFF" stroke-width="6" stroke-linejoin="round">${esc(d.label)}</text>`);
    }
  });
  // courbes
  let dernierLabelY = -99;
  (b.courbes ?? []).forEach((c, i) => {
    try {
      const f = compile(c.expr, env);
      const [d0, d1] = c.domaine ?? [ax.min, ax.max];
      const col = couleur(i, pal, gradId);
      const labelCol = i === 0 ? pal.titre : col;
      const curveCls = i === 0 ? (gradId ? 'g-curve' : 'g-curve g-curve-main') : `g-curve g-curve-sec g-curve-sec-${(i - 1) % 4}`;
      const labelCls = i === 0 ? (gradId ? 'g-curve-label' : 'g-curve-label g-curve-label-main') : `g-curve-label g-curve-label-sec g-curve-label-sec-${(i - 1) % 4}`;
      for (const d of curvePaths(f, Math.max(d0, ax.min), Math.min(d1, ax.max), ay.min, ay.max, (q) => `${n2(sx(q.x))},${n2(sy(q.y))}`)) {
        g.push(`<path class="${curveCls}" d="${d}" fill="none" stroke="${col}" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"${dash(c.style)}/>`);
      }
      if (c.label) {
        const xe = Math.min(d1, ax.max);
        let ye = f(xe);
        if (!Number.isFinite(ye) || ye < ay.min || ye > ay.max) { const xm = (Math.max(d0, ax.min) + xe) / 2; ye = f(xm); }
        if (Number.isFinite(ye)) {
          let ly = Math.min(MT + PH - 16, Math.max(MT + 30, sy(clampY(ye)) - 16));
          if (Math.abs(ly - dernierLabelY) < 32) ly = Math.min(MT + PH - 16, dernierLabelY + 32);
          dernierLabelY = ly;
          g.push(`<text class="${labelCls}" x="${n2(ML + PW - 14)}" y="${n2(ly)}" font-size="24" font-weight="700" text-anchor="end" fill="${labelCol}" paint-order="stroke" stroke="#FFFFFF" stroke-width="7" stroke-linejoin="round">${esc(c.label)}</text>`);
        }
      }
    } catch { /* expression invalide : signalée par graphProblems */ }
  });
  // points
  (b.points ?? []).forEach((p) => {
    if (p.x < ax.min || p.x > ax.max || p.y < ay.min || p.y > ay.max) return;
    const cx = sx(p.x), cy = sy(p.y);
    if (p.marque === 'croix') g.push(`<path class="g-point-stroke" d="M${n2(cx - 8)},${n2(cy - 8)}L${n2(cx + 8)},${n2(cy + 8)}M${n2(cx - 8)},${n2(cy + 8)}L${n2(cx + 8)},${n2(cy - 8)}" stroke="#0F172A" stroke-width="3.5" stroke-linecap="round" fill="none"/>`);
    else if (p.marque === 'carre') g.push(`<rect class="g-point" x="${n2(cx - 7)}" y="${n2(cy - 7)}" width="14" height="14" rx="2" fill="#0F172A" stroke="#FFFFFF" stroke-width="2.5"/>`);
    else g.push(`<circle class="g-point" cx="${n2(cx)}" cy="${n2(cy)}" r="7.5" fill="#0F172A" stroke="#FFFFFF" stroke-width="2.5"/>`);
    if (p.label) g.push(`<text class="g-point-label" x="${n2(cx + 12)}" y="${n2(cy - 12)}" font-size="24" font-weight="700" fill="#0F172A" paint-order="stroke" stroke="#FFFFFF" stroke-width="6" stroke-linejoin="round">${esc(p.label)}</text>`);
  });
  const alt = b.legende ? ` aria-label="${esc(b.legende)}"` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" class="seq-graph" viewBox="0 0 ${W} ${H}" width="100%" role="img" font-family="Melbourne, 'IBM Plex Sans', 'Inter Variable', Inter, system-ui, -apple-system, sans-serif"${alt}>${g.join('')}</svg>`;
}
