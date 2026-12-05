"""Briques communes du rendu des figures : expressions sûres, empreinte, SVG propre et thémable.

Principe (comme tout le projet) : Gemini DÉCRIT la figure (données), ce code la DESSINE.
Rien de ce que contient une fiche n'est exécuté : les expressions passent par un analyseur à liste blanche,
les étiquettes par le parseur mathtext de matplotlib, et le texte envoyé à Graphviz est échappé.
"""
from __future__ import annotations

import ast
import json
import math
import re
import xml.etree.ElementTree as ET

import numpy as np

#: À augmenter quand le dessin change : invalide tous les rendus déjà enregistrés. Même valeur côté TypeScript
#: (src/lib/figures/rendu.ts) ; un test vérifie l'égalité.
RENDER_VERSION = 1

#: Couleurs « sentinelles » = couleurs de la charte Séquentia. Dans le SVG final elles deviennent var(--f-…, défaut),
#: donc la palette choisie sur l'appareil s'applique sans refaire le rendu.
ACCENT, ACCENT_DARK, ACCENT_SOFT = '#DD0033', '#B10029', '#CB8593'
INK, GREY, LIGHT, BLUE = '#1A1A1A', '#8A8A8A', '#D9D9D9', '#0A66C2'
THEME_VARS = {ACCENT.lower(): '--f-rouge', ACCENT_DARK.lower(): '--f-rouge-fonce', ACCENT_SOFT.lower(): '--f-rose'}

FIGURE_TYPES = ('graphe', 'circuit', 'sysml')
#: Champs qui ne changent pas le dessin (appliqués à l'affichage) : exclus de l'empreinte.
NOT_IN_HASH = ('rendu', 'legende', 'largeur')


class FigureError(Exception):
    """Problème de description (message en français, renvoyé tel quel au modèle pour correction)."""


# ───────────────────────── empreinte (identique en TypeScript) ─────────────────────────

def canon(v) -> str:
    """JSON canonique : clés triées, pas d'espaces, entiers sans « .0 » (mêmes sorties que le TypeScript)."""
    if isinstance(v, dict):
        return '{' + ','.join(json.dumps(k, ensure_ascii=False) + ':' + canon(v[k]) for k in sorted(v)) + '}'
    if isinstance(v, (list, tuple)):
        return '[' + ','.join(canon(i) for i in v) + ']'
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return json.dumps(v, ensure_ascii=False)


def cyrb53(s: str) -> int:
    """Hachage 53 bits (cyrb53) sur les unités UTF-16, comme `charCodeAt` en JavaScript."""
    m = 0xFFFFFFFF
    h1, h2 = 0xDEADBEEF, 0x41C6CE57
    b = s.encode('utf-16-le')
    for i in range(0, len(b), 2):
        ch = b[i] | (b[i + 1] << 8)
        h1 = ((h1 ^ ch) * 2654435761) & m
        h2 = ((h2 ^ ch) * 1597334677) & m
    h1 = (((h1 ^ (h1 >> 16)) * 2246822507) & m) ^ (((h2 ^ (h2 >> 13)) * 3266489909) & m)
    h2 = (((h2 ^ (h2 >> 16)) * 2246822507) & m) ^ (((h1 ^ (h1 >> 13)) * 3266489909) & m)
    return 4294967296 * (2097151 & h2) + (h1 & m)


def spec_hash(block: dict) -> str:
    """Empreinte de la DESCRIPTION d'un bloc (sans `rendu`, `legende`, `largeur`)."""
    spec = {k: v for k, v in block.items() if k not in NOT_IN_HASH}
    return format(cyrb53(canon({'v': RENDER_VERSION, 'b': spec})), 'x')


# ───────────────────────── expressions sûres (miroir de src/lib/graph/expr.ts) ─────────────────────────

class ExprError(FigureError):
    pass


_FUNCS = {
    'sin': np.sin, 'cos': np.cos, 'tan': np.tan, 'asin': np.arcsin, 'acos': np.arccos, 'atan': np.arctan,
    'sinh': np.sinh, 'cosh': np.cosh, 'tanh': np.tanh, 'exp': np.exp, 'ln': np.log, 'log': np.log10,
    'sqrt': np.sqrt, 'abs': np.abs,
}
_CONSTS = {'pi': math.pi, 'e': math.e}
MAX_EXPR = 80


def compile_expr(src):
    """`2*x^2-1`, `sin(x)/x`… → fonction vectorisée. Analyse par liste blanche, jamais d'`eval`. `log` = décimal, `ln` = népérien."""
    if not isinstance(src, str) or not src.strip():
        raise ExprError('expression vide')
    if len(src) > MAX_EXPR:
        raise ExprError(f'expression trop longue ({MAX_EXPR} caractères au plus)')
    if not re.fullmatch(r'[0-9A-Za-z_+\-*/^(),.\s]+', src):
        raise ExprError(f'caractère inattendu dans « {src} »')
    try:
        tree = ast.parse(src.replace('^', '**').strip(), mode='eval')
    except SyntaxError:
        raise ExprError(f'expression invalide « {src} » (multiplication explicite : 2*x, jamais 2x)') from None

    def ev(n, x):
        if isinstance(n, ast.Expression):
            return ev(n.body, x)
        if isinstance(n, ast.Constant) and isinstance(n.value, (int, float)) and not isinstance(n.value, bool):
            return np.float64(n.value)
        if isinstance(n, ast.Name):
            if n.id == 'x':
                return x
            if n.id in _CONSTS:
                return np.float64(_CONSTS[n.id])
            raise ExprError(f'« {n.id} » inconnu dans « {src} » (variable : x ; constantes : pi, e)')
        if isinstance(n, ast.UnaryOp) and isinstance(n.op, (ast.USub, ast.UAdd)):
            v = ev(n.operand, x)
            return -v if isinstance(n.op, ast.USub) else v
        if isinstance(n, ast.BinOp) and isinstance(n.op, (ast.Add, ast.Sub, ast.Mult, ast.Div, ast.Pow)):
            a, b = ev(n.left, x), ev(n.right, x)
            if isinstance(n.op, ast.Add):
                return a + b
            if isinstance(n.op, ast.Sub):
                return a - b
            if isinstance(n.op, ast.Mult):
                return a * b
            if isinstance(n.op, ast.Div):
                return a / b
            return np.power(a, b)
        if isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and not n.keywords and len(n.args) == 1:
            if n.func.id not in _FUNCS:
                raise ExprError(f'fonction « {n.func.id} » inconnue dans « {src} »')
            return _FUNCS[n.func.id](ev(n.args[0], x))
        raise ExprError(f'expression non prise en charge dans « {src} » (multiplication explicite : 2*x)')

    with np.errstate(all='ignore'):
        ev(tree, np.float64(0.5))  # fait échouer tout de suite une expression invalide

    def f(x):
        with np.errstate(all='ignore'):
            return np.broadcast_to(np.asarray(ev(tree, np.asarray(x, dtype=float)), dtype=float), np.shape(x)).copy()
    return f


# ───────────────────────── étiquettes (mathtext) ─────────────────────────

_MATH_HINT = re.compile(r'[\\_^]|^[A-Za-zα-ωΑ-Ω]$|^[A-Za-zα-ωΑ-Ω]\(.{1,8}\)$|^[A-Za-zα-ωΑ-Ω]\'+$')


def fmt_label(s) -> str:
    """Texte → texte matplotlib : « R_1 », « u_C », « e(t) » deviennent des maths ; « Entrée » reste du texte."""
    s = str(s).strip()
    if '$' in s or not s:
        return s
    return f'${s}$' if _MATH_HINT.search(s) else s


def check_label(s, where: str) -> None:
    """Refuse une étiquette que mathtext ne sait pas lire (message utile pour la correction)."""
    from matplotlib.mathtext import MathTextParser
    t = fmt_label(s)
    if '$' not in t:
        return
    try:
        MathTextParser('path').parse(t, dpi=72)
    except Exception as e:  # noqa: BLE001 : mathtext lève ValueError ou ParseFatalException
        raise FigureError(f'{where} : étiquette « {s} » illisible ({str(e).splitlines()[0][:80]}) ; écris du LaTeX simple, sans commande exotique') from None


# ───────────────────────── SVG propre, thémable, sans collision d'identifiants ─────────────────────────

_SVG, _XLINK = 'http://www.w3.org/2000/svg', 'http://www.w3.org/1999/xlink'
ET.register_namespace('', _SVG)
ET.register_namespace('xlink', _XLINK)
_COLOR_ATTRS = ('fill', 'stroke', 'stop-color')
_STYLE_COLOR = re.compile(r'(fill|stroke|stop-color)\s*:\s*(#[0-9a-fA-F]{6})\b')
_URL = re.compile(r'url\(#([^)]+)\)')


def _var(hex_color: str) -> str | None:
    v = THEME_VARS.get(hex_color.lower())
    return f'var({v}, {hex_color.lower()})' if v else None


def finalize_svg(svg: str, key: str) -> tuple[str, float]:
    """Prépare un SVG produit par matplotlib ou Graphviz pour être collé dans une page :
    prologue, métadonnées et titres retirés ; taille fluide (viewBox + 100 %) ; identifiants préfixés (plusieurs figures
    sur la même page) ; couleurs de la charte remplacées par les variables CSS de la palette.
    Renvoie (svg, largeur naturelle en points) : l'appli affiche la figure à sa taille naturelle, sauf `largeur` demandée."""
    svg = re.sub(r'<\?xml[^>]*\?>', '', svg)
    svg = re.sub(r'<!DOCTYPE[^>]*>', '', svg, flags=re.S)
    root = ET.fromstring(svg.strip())
    pre = f'f{key}-'
    drop = {f'{{{_SVG}}}metadata', f'{{{_SVG}}}title', f'{{{_SVG}}}style', 'metadata', 'title', 'style'}
    for parent in list(root.iter()):
        for child in list(parent):
            if child.tag in drop:
                parent.remove(child)
    for parent in list(root.iter()):  # fond blanc plein de la figure (schemdraw) : on le retire, la page fournit le fond
        for g in list(parent):
            if g.get('id', '').endswith('patch_1') and 'fill: #ffffff' in ' '.join(p.get('style', '') for p in g.iter()):
                parent.remove(g)
    for el in root.iter():
        for a, v in list(el.attrib.items()):
            if a == 'id':
                el.set(a, pre + v)
            elif a in ('href', f'{{{_XLINK}}}href') and v.startswith('#'):
                el.set(a, '#' + pre + v[1:])
            elif _URL.search(v):
                el.set(a, _URL.sub(lambda m: f'url(#{pre}{m.group(1)})', v))
            if a in _COLOR_ATTRS and _var(v):
                css = el.attrib.pop(a)
                style = el.get('style', '')
                el.set('style', f'{style};{a}:{_var(css)}'.lstrip(';'))
        st = el.get('style')
        if st:
            st = _URL.sub(lambda m: f'url(#{pre}{m.group(1)})', st)
            st = _STYLE_COLOR.sub(lambda m: f'{m.group(1)}: {_var(m.group(2)) or m.group(2)}', st)
            el.set('style', st)
    vb = root.get('viewBox')
    if not vb:
        w, h = (float(re.sub(r'[a-z]+', '', root.get(k, '0')) or 0) for k in ('width', 'height'))
        root.set('viewBox', f'0 0 {w:g} {h:g}')
        vb = root.get('viewBox')
    natural = float(vb.replace(',', ' ').split()[2])
    root.attrib.pop('height', None)
    root.set('width', '100%')
    root.set('preserveAspectRatio', 'xMidYMid meet')
    root.set('role', 'img')
    return ET.tostring(root, encoding='unicode'), natural
