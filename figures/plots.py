"""Graphes de fonctions dessinés avec matplotlib (même description JSON que le tracé SVG de secours de l'appli)."""
from __future__ import annotations

import io
import math

import numpy as np
from matplotlib import rc_context
from matplotlib.backends.backend_svg import FigureCanvasSVG
from matplotlib.figure import Figure
from matplotlib.ticker import FuncFormatter

from .common import ACCENT, BLUE, GREY, INK, LIGHT, ExprError, FigureError, check_label, compile_expr, fmt_label

NEUTRES = [INK, BLUE, '#555555', GREY]
STYLES = {'plein': '-', 'tirets': (0, (5, 3)), 'pointilles': (0, (1, 3))}
MAX_TICKS = 30


def _num(v) -> float | None:
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) else None


def _fr(v: float, _pos=None) -> str:
    """Nombre à la française : virgule, vrai signe moins."""
    v = 0 if abs(v) < 1e-9 else round(v, 6)
    return f'{v:g}'.replace('.', ',').replace('-', '−')


def nice_step(rng: float, cible: int = 8) -> float:
    raw = rng / cible
    mag = 10 ** math.floor(math.log10(raw))
    r = raw / mag
    return (1 if r <= 1 else 2 if r <= 2 else 5 if r <= 5 else 10) * mag


def check_graphe(b: dict) -> None:
    """Lève FigureError au premier problème (message pour le modèle)."""
    ax = b.get('axes') or {}
    x, y = ax.get('x') or {}, ax.get('y') or {}
    for nom, a in (('x', x), ('y', y)):
        if _num(a.get('min')) is None or _num(a.get('max')) is None or not a['min'] < a['max']:
            raise FigureError('axes : « min » doit être inférieur à « max » pour x et pour y')
        pas = a.get('pas')
        if pas is not None and (_num(pas) is None or pas <= 0 or (a['max'] - a['min']) / pas > MAX_TICKS):
            raise FigureError(f'axe {nom} : « pas » invalide (au plus {MAX_TICKS} graduations)')
        if a.get('label'):
            check_label(a['label'], f'axe {nom}')
    if not any(b.get(k) for k in ('courbes', 'points', 'droites', 'zones')):
        raise FigureError('graphe vide : ajoute au moins une courbe, un point, une droite ou une zone')
    for i, c in enumerate(b.get('courbes') or [], 1):
        try:
            f = compile_expr(c.get('expr'))
        except ExprError as e:
            raise FigureError(f'courbe {i} : {e}') from None
        d0, d1 = c.get('domaine') or (x['min'], x['max'])
        v = f(np.linspace(d0, d1, 61))
        fin = np.isfinite(v)
        if not fin.any():
            raise FigureError(f'courbe {i} : aucune valeur réelle sur le domaine')
        if not ((v[fin] >= y['min']) & (v[fin] <= y['max'])).any():
            raise FigureError(f'courbe {i} : entièrement hors de la fenêtre des axes (ajuste les bornes de y)')
        if c.get('label'):
            check_label(c['label'], f'courbe {i}')
    for i, z in enumerate(b.get('zones') or [], 1):
        for k in ('haut', 'bas'):
            try:
                compile_expr(z.get(k))
            except ExprError as e:
                raise FigureError(f'zone {i} ({k}) : {e}') from None
    for i, d in enumerate(b.get('droites') or [], 1):
        if (d.get('x') is None) == (d.get('y') is None):
            raise FigureError(f'droite {i} : indique exactement « x » ou « y »')
    for coll, nom in (('points', 'point'), ('droites', 'droite')):
        for i, p in enumerate(b.get(coll) or [], 1):
            if p.get('label'):
                check_label(p['label'], f'{nom} {i}')


def _couleur(i: int) -> str:
    return ACCENT if i == 0 else NEUTRES[(i - 1) % len(NEUTRES)]


def _cut_asymptotes(x, y, hauteur):
    """Coupe le tracé aux discontinuités (saut de signe de plus de 70 % de la hauteur), comme le tracé de secours."""
    y = y.copy()
    y[~np.isfinite(y)] = np.nan
    with np.errstate(invalid='ignore'):
        saut = (np.abs(np.diff(y)) > 0.7 * hauteur) & (np.sign(y[1:]) != np.sign(y[:-1]))
    y[1:][saut] = np.nan
    return y


def render_graphe(b: dict, key: str) -> str:
    """SVG brut (matplotlib) d'un graphe décrit par `b` ; `key` sert de sel aux identifiants."""
    ax_x, ax_y = b['axes']['x'], b['axes']['y']
    xmin, xmax, ymin, ymax = ax_x['min'], ax_x['max'], ax_y['min'], ax_y['max']
    with rc_context({'svg.fonttype': 'path', 'svg.hashsalt': key, 'mathtext.fontset': 'cm', 'font.family': 'DejaVu Sans',
                     'axes.unicode_minus': True}):
        fig = Figure(figsize=(8.0, 4.7))
        FigureCanvasSVG(fig)
        ax = fig.add_subplot(111)
        ax.set_xlim(xmin, xmax)
        ax.set_ylim(ymin, ymax)
        for lim, pas, setter in ((ax_x, ax_x.get('pas') or nice_step(xmax - xmin), ax.set_xticks),
                                 (ax_y, ax_y.get('pas') or nice_step(ymax - ymin), ax.set_yticks)):
            t0 = math.ceil(lim['min'] / pas - 1e-9)
            setter(np.arange(t0, math.floor(lim['max'] / pas + 1e-9) + 1) * pas)
        ax.xaxis.set_major_formatter(FuncFormatter(_fr))
        ax.yaxis.set_major_formatter(FuncFormatter(_fr))
        ax.tick_params(labelsize=11, length=4, color=GREY, labelcolor='#333333')
        if b['axes'].get('grille') is not False:
            ax.grid(True, color=LIGHT, lw=0.8)
            ax.set_axisbelow(True)
        for s in ax.spines.values():
            s.set_color('#999999')
            s.set_linewidth(0.9)
        if xmin <= 0 <= xmax:
            ax.axvline(0, color='black', lw=1.8, zorder=2)
        if ymin <= 0 <= ymax:
            ax.axhline(0, color='black', lw=1.8, zorder=2)
        if ax_x.get('label'):
            ax.set_xlabel(fmt_label(ax_x['label']) if '$' in ax_x['label'] else f"${ax_x['label']}$" if len(ax_x['label']) <= 3 else ax_x['label'], loc='right', fontsize=13)
        if ax_y.get('label'):
            ax.set_ylabel(fmt_label(ax_y['label']) if '$' in ax_y['label'] else f"${ax_y['label']}$" if len(ax_y['label']) <= 3 else ax_y['label'], loc='top', rotation=0, fontsize=13, labelpad=-4)
        for i, z in enumerate(b.get('zones') or []):
            xs = np.linspace(z['de'], z['a'], 300)
            hi, lo = compile_expr(z['haut'])(xs), compile_expr(z['bas'])(xs)
            ok = np.isfinite(hi) & np.isfinite(lo)
            ax.fill_between(xs[ok], np.clip(lo[ok], ymin, ymax), np.clip(hi[ok], ymin, ymax), color=_couleur(i), alpha=0.18, lw=0, zorder=1)
            if z.get('label'):
                m = len(xs[ok]) // 2
                if m:
                    ax.text(xs[ok][m], (np.clip(lo[ok], ymin, ymax)[m] + np.clip(hi[ok], ymin, ymax)[m]) / 2, fmt_label(z['label']), ha='center', va='center', fontsize=12, color=_couleur(i))
        for d in b.get('droites') or []:
            ls = STYLES.get(d.get('style') or 'tirets', STYLES['tirets'])
            if d.get('x') is not None and xmin <= d['x'] <= xmax:
                ax.axvline(d['x'], color='#666666', lw=1.5, ls=ls, zorder=2)
                if d.get('label'):
                    ax.text(d['x'], ymax, ' ' + fmt_label(d['label']), ha='left', va='top', fontsize=12, color='#333333')
            if d.get('y') is not None and ymin <= d['y'] <= ymax:
                ax.axhline(d['y'], color='#666666', lw=1.5, ls=ls, zorder=2)
                if d.get('label'):
                    ax.text(xmin, d['y'], ' ' + fmt_label(d['label']), ha='left', va='bottom', fontsize=12, color='#333333')
        dernier = None
        for i, c in enumerate(b.get('courbes') or []):
            f = compile_expr(c['expr'])
            d0, d1 = c.get('domaine') or (xmin, xmax)
            d0, d1 = max(d0, xmin), min(d1, xmax)
            xs = np.linspace(d0, d1, 2400)
            ys = _cut_asymptotes(xs, f(xs), ymax - ymin)
            ax.plot(xs, ys, color=_couleur(i), lw=2.4, ls=STYLES.get(c.get('style') or 'plein', '-'), solid_capstyle='round', zorder=3)
            if c.get('label'):
                ye = f(np.array([d1]))[0]
                if not (np.isfinite(ye) and ymin <= ye <= ymax):
                    xm = (d0 + d1) / 2
                    ye = f(np.array([xm]))[0]
                if np.isfinite(ye):
                    ly = min(ymax - 0.04 * (ymax - ymin), max(ymin + 0.04 * (ymax - ymin), ye + 0.05 * (ymax - ymin)))
                    if dernier is not None and abs(ly - dernier) < 0.07 * (ymax - ymin):
                        ly = dernier + 0.07 * (ymax - ymin)
                    dernier = ly
                    ax.text(xmax - 0.01 * (xmax - xmin), ly, fmt_label(c['label']), ha='right', va='bottom', fontsize=13, fontweight='bold', color=_couleur(i), zorder=5)
        for p in b.get('points') or []:
            if not (xmin <= p['x'] <= xmax and ymin <= p['y'] <= ymax):
                continue
            marque = {'croix': 'x', 'carre': 's'}.get(p.get('marque'), 'o')
            ax.plot([p['x']], [p['y']], marker=marque, color='black', ms=7 if marque == 'o' else 8, mew=2 if marque == 'x' else 0.8, zorder=6, clip_on=True)
            if p.get('label'):
                ax.annotate(fmt_label(p['label']), (p['x'], p['y']), xytext=(6, 6), textcoords='offset points', fontsize=13, fontweight='bold', zorder=7)
        fig.subplots_adjust(left=0.1, right=0.98, top=0.95, bottom=0.12)
        buf = io.StringIO()
        fig.savefig(buf, format='svg', bbox_inches='tight', pad_inches=0.06, transparent=True)
    return buf.getvalue()
