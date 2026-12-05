"""Schémas électriques : Gemini décrit une NETLIST orientée (nœuds, composants, direction), jamais des coordonnées.

Pourquoi c'est cohérent :
- un solveur de contraintes (chaque `dir` impose un alignement et un sens) calcule les coordonnées de tous les nœuds ;
- toute incohérence (boucle qui ne se referme pas, composants superposés, croisement sans nœud, nœud posé sur un
  composant, borne en l'air, masse qui pointe vers le bas…) est détectée AVANT le dessin et renvoyée au modèle ;
- le dessin lui-même (schemdraw/matplotlib) est déterministe : mêmes symboles, mêmes proportions à chaque fois.

Un « nœud » est un POINT du schéma. Deux points de même potentiel se relient par un composant `fil`.
"""
from __future__ import annotations

import io
import math
from collections import defaultdict

from matplotlib import rc_context

from .common import ACCENT, ACCENT_DARK, FigureError, check_label, fmt_label

DIRS = {'droite': (1, 0), 'gauche': (-1, 0), 'haut': (0, 1), 'bas': (0, -1)}
MAX_ELEMENTS = 26
RELATIONS = ('gauche_de', 'droite_de', 'au_dessus_de', 'au_dessous_de', 'aligne_h', 'aligne_v')
#: Largeur / demi-hauteur de l'ampli-op de schemdraw (mesurées) : l'entrée est à gauche, la sortie à droite.
OP_W, OP_HALF = 2.165, 0.625
MIN_LEN = 3.0
MIN_WIRE = 1.0
SEP = 2.0  # écart minimal d'une contrainte « placement » : laisse la place d'une étiquette

# comp → (nom de classe schemdraw, demi-épaisseur du corps, doc pour le prompt)
COMPOSANTS = {
    'resistance': ('ResistorIEC', 0.3), 'condensateur': ('Capacitor', 0.4), 'bobine': ('Inductor2', 0.3),
    'source_tension': ('SourceV', 0.55), 'source_courant': ('SourceI', 0.55), 'source_alternative': ('SourceSin', 0.55),
    'diode': ('Diode', 0.3), 'diode_zener': ('Zener', 0.3), 'led': ('LED', 0.4), 'interrupteur': ('Switch', 0.3),
    'voltmetre': ('MeterV', 0.55), 'amperemetre': ('MeterA', 0.55), 'lampe': ('Lamp', 0.55), 'moteur': ('Motor', 0.55),
    'fil': ('Line', 0.0),
}
TENSION = {'source_tension', 'source_alternative'}
AMPLI = 'ampli_op'


def _need(e: dict, k: str, where: str) -> str:
    v = e.get(k)
    if not isinstance(v, str) or not v.strip():
        raise FigureError(f'{where} : champ « {k} » manquant')
    return v.strip()


class Circuit:
    """Description validée d'un circuit + coordonnées des nœuds."""

    def __init__(self, b: dict):
        els = b.get('elements')
        if not isinstance(els, list) or len(els) < 2:
            raise FigureError('circuit : au moins deux éléments sont nécessaires')
        if len(els) > MAX_ELEMENTS:
            raise FigureError(f'circuit : {MAX_ELEMENTS} éléments au plus (découpe en deux schémas)')
        self.b = b
        self.els: list[dict] = []
        self.byid: dict[str, dict] = {}
        for i, e in enumerate(els, 1):
            if not isinstance(e, dict):
                raise FigureError(f'élément {i} : objet attendu')
            eid = _need(e, 'id', f'élément {i}')
            if eid in self.byid:
                raise FigureError(f'élément « {eid} » : identifiant en double')
            where = f'élément « {eid} »'
            comp = _need(e, 'comp', where)
            if comp == AMPLI:
                for k in ('inv', 'noninv', 'sortie'):
                    _need(e, k, where)
                if len({e['inv'], e['noninv'], e['sortie']}) < 3:
                    raise FigureError(f'{where} : « inv », « noninv » et « sortie » doivent être trois nœuds différents')
            elif comp in COMPOSANTS:
                a, bb = _need(e, 'a', where), _need(e, 'b', where)
                if a == bb:
                    raise FigureError(f'{where} : « a » et « b » doivent être deux nœuds différents')
                if e.get('dir') not in DIRS:
                    raise FigureError(f'{where} : « dir » doit valoir droite, gauche, haut ou bas (direction de a vers b)')
            else:
                raise FigureError(f'{where} : composant « {comp} » inconnu (voir la liste des composants)')
            for k in ('label', 'valeur'):
                if e.get(k) not in (None, ''):
                    check_label(e[k], where)
            self.byid[eid] = e
            self.els.append(e)
        self.nodes = list(dict.fromkeys(n for e in self.els for n in self._ends(e)))
        self._check_topology()
        self._check_extras()
        self.pos = self._layout()
        self._check_geometry()

    # ── topologie ──
    @staticmethod
    def _ends(e: dict) -> list[str]:
        return [e['inv'], e['noninv'], e['sortie']] if e['comp'] == AMPLI else [e['a'], e['b']]

    def _check_topology(self) -> None:
        deg: dict[str, int] = defaultdict(int)
        for e in self.els:
            for n in self._ends(e):
                deg[n] += 1
        bornes = set(self.b.get('bornes') or [])
        for n, d in deg.items():
            if d < 2 and n not in bornes:
                raise FigureError(f'nœud « {n} » relié à un seul élément : un circuit est une boucle fermée '
                                  f'(relie-le, ou déclare-le dans « bornes » si c\'est une borne ouverte)')
        parent = {n: n for n in self.nodes}

        def find(n):
            while parent[n] != n:
                parent[n] = parent[parent[n]]
                n = parent[n]
            return n
        for e in self.els:
            ends = self._ends(e)
            for n in ends[1:]:
                parent[find(n)] = find(ends[0])
        if len({find(n) for n in self.nodes}) > 1:
            raise FigureError('circuit en plusieurs morceaux non reliés : tous les nœuds doivent former un seul schéma')
        self.deg = deg

    def _check_extras(self) -> None:
        for champ in ('masse', 'bornes'):
            v = self.b.get(champ)
            if v is not None and not (isinstance(v, list) and all(isinstance(n, str) for n in v)):
                raise FigureError(f'« {champ} » : liste de noms de nœuds attendue')
            for n in v or []:
                if n not in self.nodes:
                    raise FigureError(f'« {champ} » : le nœud « {n} » n\'existe dans aucun élément')
        et = self.b.get('etiquettes')
        if et is not None:
            if not isinstance(et, dict):
                raise FigureError('« etiquettes » : objet {nœud: texte} attendu')
            for n, t in et.items():
                if n not in self.nodes:
                    raise FigureError(f'« etiquettes » : le nœud « {n} » n\'existe dans aucun élément')
                check_label(t, f'étiquette du nœud « {n} »')
        for i, p in enumerate(self.b.get('placement') or [], 1):
            where = f'placement {i}'
            if not isinstance(p, dict) or p.get('relation') not in RELATIONS:
                raise FigureError(f'{where} : « relation » doit valoir {", ".join(RELATIONS)}')
            for k in ('noeud', 'de'):
                if p.get(k) not in self.nodes:
                    raise FigureError(f'{where} : « {k} » doit être un nœud existant')
            if p['noeud'] == p['de']:
                raise FigureError(f'{where} : un nœud ne se place pas par rapport à lui-même')
        for i, f in enumerate(self.b.get('fleches') or [], 1):
            where = f'flèche {i}'
            if f.get('type') not in ('tension', 'courant'):
                raise FigureError(f'{where} : « type » doit valoir tension ou courant')
            e = self.byid.get(f.get('element'))
            if e is None or e['comp'] == AMPLI:
                raise FigureError(f'{where} : « element » doit être l\'id d\'un composant à deux bornes')
            if f.get('sens', 'a' if f['type'] == 'tension' else 'b') not in ('a', 'b'):
                raise FigureError(f'{where} : « sens » vaut a ou b (borne vers laquelle pointe la flèche)')
            if f.get('label'):
                check_label(f['label'], where)

    # ── solveur de contraintes ──
    def _constraints(self):
        cx, cy = [], []

        def rigid(c, u, v, d, eid):  # pos[v] - pos[u] = d
            c.append((u, v, d, eid))
            c.append((v, u, -d, eid))
        for e in self.els:
            eid = e['id']
            if e['comp'] == AMPLI:
                sgn = -1 if e.get('retourne') else 1  # défaut : « − » (inv) en haut
                rigid(cx, e['inv'], e['noninv'], 0, eid)
                rigid(cy, e['noninv'], e['inv'], sgn * 2 * OP_HALF, eid)
                cx.append((e['inv'], e['sortie'], OP_W, eid))  # la sortie peut être prolongée par un fil
                rigid(cy, e['noninv'], e['sortie'], OP_HALF, eid)
                continue
            a, b, d = e['a'], e['b'], e['dir']
            L = MIN_WIRE if e['comp'] == 'fil' else MIN_LEN
            if d in ('droite', 'gauche'):
                rigid(cy, a, b, 0, eid)
                cx.append((a, b, L, eid) if d == 'droite' else (b, a, L, eid))
            else:
                rigid(cx, a, b, 0, eid)
                cy.append((a, b, L, eid) if d == 'haut' else (b, a, L, eid))
        for p in self.b.get('placement') or []:  # contraintes de mise en page seulement (aucun lien électrique)
            n, rel, de = p['noeud'], p['relation'], p['de']
            if rel == 'gauche_de':
                cx.append((n, de, SEP, 'placement'))
            elif rel == 'droite_de':
                cx.append((de, n, SEP, 'placement'))
            elif rel == 'au_dessus_de':
                cy.append((de, n, SEP, 'placement'))
            elif rel == 'au_dessous_de':
                cy.append((n, de, SEP, 'placement'))
            elif rel == 'aligne_h':
                rigid(cy, n, de, 0, 'placement')
            else:  # aligne_v
                rigid(cx, n, de, 0, 'placement')
        return cx, cy

    def _solve(self, cons, axis: str) -> dict[str, float]:
        pos = {n: 0.0 for n in self.nodes}
        pred: dict[str, tuple[str, str, float]] = {}
        last = None
        for _ in range(len(self.nodes) + 2):
            last = None
            for u, v, w, eid in cons:
                if pos[u] + w > pos[v] + 1e-9:
                    pos[v] = pos[u] + w
                    pred[v] = (u, eid, w)
                    last = v
            if last is None:
                lo = min(pos.values())
                return {n: p - lo for n, p in pos.items()}
        # cycle positif : on le retrouve pour dire quels éléments se contredisent
        n = last
        for _ in range(len(self.nodes) + 1):
            n = pred[n][0]
        cyc, seen, cur = [], set(), n
        while cur not in seen:
            seen.add(cur)
            u, eid, _w = pred[cur]
            if eid not in cyc:
                cyc.append(eid)
            cur = u
        noms = ', '.join('« placement »' if i == 'placement' else f'« {i} » ({self.byid[i].get("dir", "ampli_op")})' for i in cyc)
        axe = 'horizontalement' if axis == 'x' else 'verticalement'
        raise FigureError(f'géométrie impossible {axe} : les éléments {noms} se contredisent '
                          f'(une boucle de composants doit se refermer : autant de « droite » que de « gauche », '
                          f'autant de « haut » que de « bas »). Corrige leurs « dir » ou leurs nœuds')

    def _layout(self) -> dict[str, tuple[float, float]]:
        cx, cy = self._constraints()
        px, py = self._solve(cx, 'x'), self._solve(cy, 'y')
        return {n: (px[n], py[n]) for n in self.nodes}

    # ── contrôles géométriques ──
    def _segments(self):
        out = []
        for e in self.els:
            if e['comp'] != AMPLI:
                out.append((e['id'], e['a'], e['b'], self.pos[e['a']], self.pos[e['b']]))
        return out

    def _check_geometry(self) -> None:
        eps = 1e-6
        byxy: dict[tuple[float, float], str] = {}
        for n, (x, y) in self.pos.items():
            k = (round(x, 4), round(y, 4))
            if k in byxy:
                raise FigureError(f'les nœuds « {byxy[k]} » et « {n} » tombent au même endroit : leur position relative n\'est pas déterminée. '
                                  f'Ajoute une entrée « placement », ex. {{"noeud":"{n}","relation":"gauche_de","de":"{byxy[k]}"}} '
                                  f'(relations : {", ".join(RELATIONS)}), ou précise les « dir » des composants')
            byxy[k] = n
        segs = self._segments()
        for e in self.els:
            if e['comp'] != AMPLI and any(n in (self.b.get('masse') or []) for n in (e['a'], e['b'])):
                pass
        for n in self.b.get('masse') or []:
            x, y = self.pos[n]
            for sid, a, b, pa, pb in segs:
                other = pb if a == n else pa if b == n else None
                if other is not None and other[1] < y - eps and abs(other[0] - x) < eps:
                    raise FigureError(f'masse « {n} » : l\'élément « {sid} » part vers le bas, là où se dessine le symbole de masse ; '
                                      f'place la masse en bas du circuit (les éléments arrivent de gauche, de droite ou du haut)')
        for i, (ida, a1, b1, p1, q1) in enumerate(segs):
            for idb, a2, b2, p2, q2 in segs[i + 1:]:
                h1, h2 = abs(p1[1] - q1[1]) < eps, abs(p2[1] - q2[1]) < eps
                shared = {a1, b1} & {a2, b2}
                if h1 == h2:  # parallèles
                    same = abs((p1[1] if h1 else p1[0]) - (p2[1] if h2 else p2[0])) < eps
                    if not same:
                        continue
                    i0, i1 = (0, 1) if h1 else (1, 0)
                    lo1, hi1 = sorted((p1[i0], q1[i0]))
                    lo2, hi2 = sorted((p2[i0], q2[i0]))
                    if min(hi1, hi2) - max(lo1, lo2) > eps:
                        raise FigureError(f'les éléments « {ida} » et « {idb} » se superposent sur le schéma : '
                                          f'donne-leur des « dir » ou des positions différentes')
                else:  # perpendiculaires : croisement au milieu des deux sans nœud commun
                    (hp, hq), (vp, vq) = ((p1, q1), (p2, q2)) if h1 else ((p2, q2), (p1, q1))
                    x, y = vp[0], hp[1]
                    if (min(hp[0], hq[0]) + eps < x < max(hp[0], hq[0]) - eps and min(vp[1], vq[1]) + eps < y < max(vp[1], vq[1]) - eps):
                        raise FigureError(f'les éléments « {ida} » et « {idb} » se croisent sans nœud commun : '
                                          f'réorganise le schéma pour éviter le croisement')
        for n, (x, y) in self.pos.items():
            for sid, a, b, p, q in segs:
                if n in (a, b):
                    continue
                if min(p[0], q[0]) - eps <= x <= max(p[0], q[0]) + eps and min(p[1], q[1]) - eps <= y <= max(p[1], q[1]) + eps \
                        and (abs(p[0] - q[0]) < eps or abs(p[1] - q[1]) < eps):
                    raise FigureError(f'le nœud « {n} » est posé sur l\'élément « {sid} » sans lui être relié : '
                                      f'fais partir « {sid} » par un fil latéral (ex. un « fil » vers la gauche, puis le composant vers le bas) ou déplace « {n} » avec « placement »')


# ───────────────────────── dessin ─────────────────────────

def _free_side(c: Circuit, n: str):
    """Direction libre autour d'un nœud (pour poser son étiquette) : droite, haut, gauche, bas dans cet ordre."""
    used = set()
    x, y = c.pos[n]
    for e in c.els:
        if e['comp'] == AMPLI:
            continue
        o = c.pos[e['b']] if e['a'] == n else c.pos[e['a']] if e['b'] == n else None
        if o:
            used.add((int(math.copysign(1, o[0] - x)) if abs(o[0] - x) > 1e-6 else 0, int(math.copysign(1, o[1] - y)) if abs(o[1] - y) > 1e-6 else 0))
    for d in ((1, 0), (0, 1), (-1, 0), (0, -1)):
        if d not in used:
            return d
    return (1, 0)


def _two_terminal(elm, e: dict, pa, pb):
    """Élément à deux bornes de a vers b. Orientation EXPLICITE (.right(), .down()…) : pour les sources, les appareils de mesure
    et la lampe, schemdraw ignore `.to()` et les dessine toujours vers le haut (mauvaise place, mauvaise polarité)."""
    el = getattr(elm, COMPOSANTS[e['comp']][0])().at(pa)
    el = getattr(el, {'droite': 'right', 'gauche': 'left', 'haut': 'up', 'bas': 'down'}[e['dir']])()
    return el.length(max(abs(pb[0] - pa[0]), abs(pb[1] - pa[1])))


def render_circuit(b: dict, key: str) -> str:
    import schemdraw
    import schemdraw.elements as elm
    c = Circuit(b)
    with rc_context({'svg.fonttype': 'path', 'svg.hashsalt': key, 'mathtext.fontset': 'cm', 'font.family': 'DejaVu Sans'}):
        d = schemdraw.Drawing(show=False)
        d.config(unit=3, fontsize=13, lw=2)

        def text(xy, s, side, color='black', bold=False):
            ha, va = {(0, 1): ('center', 'bottom'), (0, -1): ('center', 'top'), (1, 0): ('left', 'center'), (-1, 0): ('right', 'center')}[side]
            lbl = elm.Label().at(xy)
            d.add(lbl.label(fmt_label(s), halign=ha, valign=va, color=color, fontsize=13))

        for e in c.els:
            if e['comp'] == AMPLI:
                x, y = c.pos[e['inv']][0], (c.pos[e['inv']][1] + c.pos[e['noninv']][1]) / 2
                op = elm.Opamp().right().at((x, y))
                if e.get('retourne'):
                    op = op.flip()
                d.add(op)
                xs = c.pos[e['sortie']][0]
                if xs - (x + OP_W) > 1e-6:
                    d.add(elm.Line().at((x + OP_W, y)).to((xs, y)))
                continue
            d.add(_two_terminal(elm, e, c.pos[e['a']], c.pos[e['b']]))
        for e in c.els:
            if e['comp'] in (AMPLI, 'fil') or not (e.get('label') or e.get('valeur')):
                continue
            (ax, ay), (bx, by) = c.pos[e['a']], c.pos[e['b']]
            half = COMPOSANTS[e['comp']][1]
            horiz = e['dir'] in ('droite', 'gauche')
            side = (0, 1) if horiz else (1, 0)
            nom = (e.get('label') or '').strip()
            val = (e.get('valeur') or '').strip()
            if nom and val:
                a, v = fmt_label(nom).strip('$'), fmt_label(val).strip('$')
                s = f'${a} = {v}$' if ('$' in fmt_label(nom) or '$' in fmt_label(val)) else f'{nom} = {val}'
            else:
                s = nom or val
            off = half + 0.2
            text(((ax + bx) / 2 + side[0] * off, (ay + by) / 2 + side[1] * off), s, side)
        for n in c.nodes:
            if c.deg[n] >= 3:
                d.add(elm.Dot().at(c.pos[n]))
        for n in c.b.get('bornes') or []:
            d.add(elm.Dot(open=True).at(c.pos[n]))
        for n in c.b.get('masse') or []:
            d.add(elm.Ground().at(c.pos[n]))
        for n, t in (c.b.get('etiquettes') or {}).items():
            sd = _free_side(c, n)
            x, y = c.pos[n]
            text((x + sd[0] * 0.25, y + sd[1] * 0.25), t, sd)
        for f in c.b.get('fleches') or []:
            e = c.byid[f['element']]
            (ax, ay), (bx, by) = c.pos[e['a']], c.pos[e['b']]
            ln = math.hypot(bx - ax, by - ay)
            ux, uy = (bx - ax) / ln, (by - ay) / ln
            horiz = e['dir'] in ('droite', 'gauche')
            side = (0, -1) if horiz else (-1, 0)  # côté opposé à celui du nom du composant
            sens = f.get('sens', 'a' if f['type'] == 'tension' else 'b')
            if f['type'] == 'tension':
                off = COMPOSANTS[e['comp']][1] + 0.6
                m = 0.3
                p0 = (ax + ux * m + side[0] * off, ay + uy * m + side[1] * off)
                p1 = (bx - ux * m + side[0] * off, by - uy * m + side[1] * off)
                tail, tip = (p1, p0) if sens == 'a' else (p0, p1)
                d.add(elm.Arrow().at(tail).to(tip).color(ACCENT))
                if f.get('label'):
                    text(((p0[0] + p1[0]) / 2 + side[0] * 0.15, (p0[1] + p1[1]) / 2 + side[1] * 0.15), f['label'], side, color=ACCENT)
            else:
                # flèche de courant posée sur le fil, près de la borne d'où le courant part
                near = (ax, ay) if sens == 'b' else (bx, by)
                sg = 1 if sens == 'b' else -1
                cx, cy = near[0] + sg * ux * 0.55, near[1] + sg * uy * 0.55
                tail = (cx - sg * ux * 0.3, cy - sg * uy * 0.3)
                tip = (cx + sg * ux * 0.3, cy + sg * uy * 0.3)
                d.add(elm.Arrow().at(tail).to(tip).color(ACCENT_DARK))
                if f.get('label'):
                    text((cx + side[0] * 0.25, cy + side[1] * 0.25), f['label'], side, color=ACCENT_DARK)
        buf = d.get_imagedata('svg')
    return buf.decode('utf-8') if isinstance(buf, bytes) else buf
