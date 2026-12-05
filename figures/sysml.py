"""Diagrammes SysML : Gemini décrit des NŒUDS et des LIENS (jamais des positions) ; Graphviz calcule la mise en page,
donc le résultat est toujours lisible et cohérent. Le diagramme de séquence, que Graphviz ne sait pas faire, est dessiné
avec matplotlib (une colonne par participant, une ligne par message, dans l'ordre).

Diagrammes : bdd (définition de blocs), ibd (blocs internes), exigences, cas_utilisation, etats, sequence.
"""
from __future__ import annotations

import html
import io
import subprocess
import textwrap

from matplotlib import rc_context
from matplotlib.backends.backend_svg import FigureCanvasSVG
from matplotlib.figure import Figure
from matplotlib.patches import FancyBboxPatch

from .common import ACCENT, ACCENT_DARK, INK, FigureError, check_label, fmt_label

DIAGRAMMES = ('bdd', 'ibd', 'exigences', 'cas_utilisation', 'etats', 'sequence')
MAX_NOEUDS, MAX_LIENS, MAX_PARTICIPANTS, MAX_MESSAGES = 14, 26, 6, 16
GENRES_NOEUD = {
    'bdd': {'bloc', 'acteur'}, 'ibd': {'partie'}, 'exigences': {'exigence', 'bloc', 'test'},
    'cas_utilisation': {'acteur', 'cas'}, 'etats': {'initial', 'final', 'etat'},
}
GENRES_LIEN = {
    'bdd': {'composition', 'agregation', 'association', 'generalisation', 'dependance'},
    'ibd': {'connecteur'}, 'exigences': {'contient', 'derive', 'satisfait', 'raffine', 'verifie'},
    'cas_utilisation': {'association', 'inclusion', 'extension', 'generalisation'}, 'etats': {'transition'},
}
STEREO_EXIGENCE = {'derive': 'deriveReqt', 'satisfait': 'satisfy', 'raffine': 'refine', 'verifie': 'verify'}
FONT = 'Helvetica'
HEADER_FILL = f'{ACCENT}1F'  # sentinelle + transparence : le SVG final garde la transparence et prend la couleur de la palette


class DotUnavailable(RuntimeError):
    """Graphviz absent ou en panne : problème d'installation, pas de description."""


def _s(v) -> str:
    return v.strip() if isinstance(v, str) else ''


def _nom(n: dict, i: int) -> str:
    nom = _s(n.get('nom'))
    if not nom:
        raise FigureError(f'nœud {i} : « nom » manquant')
    return nom


def check_sysml(b: dict) -> None:
    dg = b.get('diagramme')
    if dg not in DIAGRAMMES:
        raise FigureError(f'« diagramme » doit valoir {", ".join(DIAGRAMMES)}')
    if dg == 'sequence':
        return _check_sequence(b)
    noeuds, liens = b.get('noeuds'), b.get('liens') or []
    if not isinstance(noeuds, list) or not noeuds:
        raise FigureError('« noeuds » : au moins un nœud est nécessaire')
    if len(noeuds) > MAX_NOEUDS or len(liens) > MAX_LIENS:
        raise FigureError(f'diagramme trop chargé ({MAX_NOEUDS} nœuds et {MAX_LIENS} liens au plus) : découpe en deux diagrammes')
    ids: set[str] = set()
    for i, n in enumerate(noeuds, 1):
        nid = _s(n.get('id'))
        if not nid or nid in ids:
            raise FigureError(f'nœud {i} : « id » manquant ou en double')
        ids.add(nid)
        if n.get('genre') not in GENRES_NOEUD[dg]:
            raise FigureError(f'nœud « {nid} » : « genre » doit valoir {", ".join(sorted(GENRES_NOEUD[dg]))} dans un diagramme {dg}')
        if n['genre'] not in ('initial', 'final'):
            check_label(_nom(n, i), f'nœud « {nid} »')
        if n['genre'] == 'exigence' and not _s(n.get('texte')):
            raise FigureError(f'exigence « {nid} » : « texte » manquant')
        for comp in n.get('compartiments') or []:
            if not isinstance(comp, dict) or not isinstance(comp.get('lignes', []), list):
                raise FigureError(f'nœud « {nid} » : compartiments = [{{"titre": …, "lignes": […]}}]')
    for i, l in enumerate(liens, 1):
        if _s(l.get('de')) not in ids or _s(l.get('vers')) not in ids:
            raise FigureError(f'lien {i} : « de » et « vers » doivent être des « id » de nœuds existants')
        if l.get('genre') not in GENRES_LIEN[dg]:
            raise FigureError(f'lien {i} : « genre » doit valoir {", ".join(sorted(GENRES_LIEN[dg]))} dans un diagramme {dg}')
        if l['de'] == l['vers'] and dg != 'etats':
            raise FigureError(f'lien {i} : un lien ne peut pas relier un nœud à lui-même')
    if dg == 'etats' and not any(n['genre'] == 'etat' for n in noeuds):
        raise FigureError('diagramme d\'états : ajoute au moins un nœud de genre « etat »')


def _check_sequence(b: dict) -> None:
    ps, ms = b.get('participants'), b.get('messages')
    if not isinstance(ps, list) or not 2 <= len(ps) <= MAX_PARTICIPANTS:
        raise FigureError(f'séquence : entre 2 et {MAX_PARTICIPANTS} participants')
    if not isinstance(ms, list) or not 1 <= len(ms) <= MAX_MESSAGES:
        raise FigureError(f'séquence : entre 1 et {MAX_MESSAGES} messages, dans l\'ordre chronologique')
    ids = set()
    for i, p in enumerate(ps, 1):
        pid = _s(p.get('id'))
        if not pid or pid in ids or not _s(p.get('nom')):
            raise FigureError(f'participant {i} : « id » (unique) et « nom » obligatoires')
        ids.add(pid)
        check_label(p['nom'], f'participant « {pid} »')
    for i, m in enumerate(ms, 1):
        if _s(m.get('de')) not in ids or _s(m.get('vers')) not in ids:
            raise FigureError(f'message {i} : « de » et « vers » doivent être des « id » de participants')
        if m.get('genre', 'synchrone') not in ('synchrone', 'asynchrone', 'retour'):
            raise FigureError(f'message {i} : « genre » vaut synchrone, asynchrone ou retour')
        if not _s(m.get('texte')):
            raise FigureError(f'message {i} : « texte » manquant')
        check_label(m['texte'], f'message {i}')


# ───────────────────────── Graphviz ─────────────────────────

def _q(s: str) -> str:
    return '"' + str(s).replace('\\', '\\\\').replace('"', '\\"').replace('\n', '\\n') + '"'


def _h(s: str) -> str:
    return html.escape(str(s), quote=True)


def _wrap(s: str, w: int = 34) -> list[str]:
    return textwrap.wrap(s, w) or ['']


def _plain(s: str) -> str:
    """Graphviz n'a pas de mathtext : on retire les $…$ et on garde le texte (lisible en pratique)."""
    return str(s).replace('$', '')


def _table(n: dict, entete: list[str], compartiments: list[tuple[str, list[str]]], gras_sur: int = 0, arrondi: bool = False) -> str:
    rows = [f'<tr><td bgcolor="{HEADER_FILL}" cellpadding="6">' + '<br/>'.join(entete) + '</td></tr>']
    for titre, lignes in compartiments:
        if not lignes:
            continue
        cell = (f'<font point-size="9" color="#555555"><i>{_h(titre)}</i></font><br align="left"/>' if titre else '') \
            + ''.join(f'{_h(_plain(x))}<br align="left"/>' for x in lignes)
        rows.append(f'<hr/><tr><td align="left" balign="left" cellpadding="5">{cell}</td></tr>')
    style = ' style="rounded"' if arrondi else ''
    return f'<<table border="1" cellborder="0" cellspacing="0"{style} color="{INK}">{"".join(rows)}</table>>'


def build_dot(b: dict) -> str:
    dg = b['diagramme']
    noeuds, liens = b['noeuds'], b.get('liens') or []
    rankdir = {'bdd': 'TB', 'exigences': 'TB', 'ibd': 'LR', 'cas_utilisation': 'LR', 'etats': 'LR'}[dg]
    if b.get('orientation') in ('vertical', 'horizontal'):
        rankdir = 'TB' if b['orientation'] == 'vertical' else 'LR'
    ident = {n['id']: f'n{i}' for i, n in enumerate(noeuds)}
    out = [
        'digraph G {',
        f'  rankdir={rankdir}; bgcolor="transparent"; pad=0.12; nodesep=0.55; ranksep=0.7; splines=true;',
        f'  graph [fontname="{FONT}", fontsize=12]; node [fontname="{FONT}", fontsize=11, color="{INK}", penwidth=1.3];',
        f'  edge [fontname="{FONT}", fontsize=10, color="{INK}", penwidth=1.2, arrowsize=0.8];',
    ]
    inner: list[str] = []
    for i, n in enumerate(noeuds, 1):
        nid, g = ident[n['id']], n['genre']
        nom = _s(n.get('nom'))
        comps = [(_s(c.get('titre')), [_s(x) for x in c.get('lignes', []) if _s(x)]) for c in (n.get('compartiments') or [])]
        if dg == 'bdd' and g == 'bloc':
            st = _s(n.get('stereotype')) or 'block'
            inner.append(f'  {nid} [shape=plain, label={_table(n, [f"<font point-size=\"9\"><i>«{_h(st)}»</i></font>", f"<b>{_h(_plain(nom))}</b>"], comps)}];')
        elif g == 'acteur':
            inner.append(f'  {nid} [shape=plain, label={_table(n, [f"<font point-size=\"9\"><i>«actor»</i></font>", f"<b>{_h(_plain(nom))}</b>"], [])}];')
        elif g == 'partie':
            typ = _s(n.get('stereotype'))
            head = ([f'<font point-size="9"><i>«{_h(typ)}»</i></font>'] if typ else []) + [f'<b>{_h(_plain(nom))}</b>']
            inner.append(f'  {nid} [shape=plain, label={_table(n, head, comps)}];')
        elif g == 'exigence':
            ref = _s(n.get('ref'))
            texte = ''.join(f'{_h(_plain(x))}<br align="left"/>' for x in _wrap(_s(n.get('texte'))))
            rows = ['<tr><td bgcolor="' + HEADER_FILL + '" cellpadding="6"><font point-size="9"><i>«requirement»</i></font><br/>' + f'<b>{_h(_plain(nom))}</b></td></tr>',
                    f'<hr/><tr><td align="left" balign="left" cellpadding="5"><font color="#555555">id = {_h(ref or n["id"])}</font><br align="left"/>{texte}</td></tr>']
            inner.append(f'  {nid} [shape=plain, label=<<table border="1" cellborder="0" cellspacing="0" color="{INK}">{"".join(rows)}</table>>];')
        elif g == 'bloc':
            inner.append(f'  {nid} [shape=plain, label={_table(n, ["<font point-size=\"9\"><i>«block»</i></font>", f"<b>{_h(_plain(nom))}</b>"], comps)}];')
        elif g == 'test':
            inner.append(f'  {nid} [shape=plain, label={_table(n, ["<font point-size=\"9\"><i>«testCase»</i></font>", f"<b>{_h(_plain(nom))}</b>"], [])}];')
        elif g == 'cas':
            inner.append(f'  {nid} [shape=ellipse, style=filled, fillcolor="{HEADER_FILL}", label={_q(_plain(nom))}, margin="0.2,0.1"];')
        elif g == 'initial':
            inner.append(f'  {nid} [shape=circle, style=filled, fillcolor="{INK}", label="", width=0.22, fixedsize=true];')
        elif g == 'final':
            inner.append(f'  {nid} [shape=doublecircle, style=filled, fillcolor="{INK}", label="", width=0.2, fixedsize=true];')
        elif g == 'etat':
            lignes = [x for _t, ls in comps for x in ls]
            head = f'<b>{_h(_plain(nom))}</b>'
            rows = [f'<tr><td bgcolor="{HEADER_FILL}" cellpadding="6">{head}</td></tr>']
            if lignes:
                rows.append('<hr/><tr><td align="left" balign="left" cellpadding="5">' + ''.join(f'{_h(_plain(x))}<br align="left"/>' for x in lignes) + '</td></tr>')
            inner.append(f'  {nid} [shape=plain, label=<<table border="1" cellborder="0" cellspacing="0" style="rounded" color="{INK}">{"".join(rows)}</table>>];')
    cadre = _s(b.get('cadre'))
    if dg in ('ibd', 'cas_utilisation') and cadre:
        titre = f'«block» {_plain(cadre)}' if dg == 'ibd' else _plain(cadre)
        sub = [n for n in noeuds if dg == 'ibd' or n['genre'] == 'cas']
        out.append(f'  subgraph cluster_cadre {{ label={_q(titre)}; labeljust=l; style="rounded"; color="{INK}"; penwidth=1.3; fontsize=12; margin=14;')
        keep = {ident[n['id']] for n in sub}
        out += [x for x in inner if x.split()[0] in keep]
        out.append('  }')
        out += [x for x in inner if x.split()[0] not in keep]
    else:
        out += inner
    for l in liens:
        a, z = ident[l['de']], ident[l['vers']]
        g = l['genre']
        lab = _plain(_s(l.get('nom')))
        at = [f'label={_q(lab)}'] if lab else []
        if _s(l.get('mult_de')):
            at.append(f'taillabel={_q(l["mult_de"])}')
        if _s(l.get('mult_vers')):
            at.append(f'headlabel={_q(l["mult_vers"])}')
        if g == 'composition':
            out.append(f'  {a} -> {z} [{", ".join(at + ["dir=both", "arrowtail=diamond", "arrowhead=none", "arrowsize=1"])}];')
        elif g == 'agregation':
            out.append(f'  {a} -> {z} [{", ".join(at + ["dir=both", "arrowtail=odiamond", "arrowhead=none", "arrowsize=1"])}];')
        elif g == 'generalisation':  # de = spécifique, vers = général (le général est dessiné au-dessus)
            out.append(f'  {z} -> {a} [{", ".join(at + ["dir=back", "arrowtail=empty", "arrowsize=1"])}];')
        elif g == 'association':
            out.append(f'  {a} -> {z} [{", ".join(at + ["arrowhead=none"])}];')
        elif g == 'dependance':
            out.append(f'  {a} -> {z} [{", ".join(at + ["style=dashed", "arrowhead=vee"])}];')
        elif g == 'connecteur':
            fleche = 'arrowhead=normal' if l.get('fleche') else 'arrowhead=none'
            out.append(f'  {a} -> {z} [{", ".join(at + [fleche])}];')
        elif g == 'contient':
            out.append(f'  {a} -> {z} [{", ".join(at + ["dir=both", "arrowtail=odot", "arrowhead=none", "arrowsize=1.2"])}];')
        elif g in STEREO_EXIGENCE:  # la flèche part de l'élément qui satisfait/dérive/raffine/vérifie ; l'exigence reste en haut
            at = [f'label={_q("«" + STEREO_EXIGENCE[g] + "»")}'] + at[1:] if not lab else at
            out.append(f'  {z} -> {a} [{", ".join(at + ["dir=back", "style=dashed", "arrowtail=vee"])}];')
        elif g == 'inclusion':
            out.append(f'  {a} -> {z} [{", ".join(["label=" + _q("«include»")] + at[1:] if not lab else at)}, style=dashed, arrowhead=vee];')
        elif g == 'extension':
            out.append(f'  {a} -> {z} [{", ".join(["label=" + _q("«extend»")] + at[1:] if not lab else at)}, style=dashed, arrowhead=vee];')
        elif g == 'transition':
            out.append(f'  {a} -> {z} [{", ".join(at + ["arrowhead=vee"])}];')
    out.append('}')
    return '\n'.join(out)


def run_dot(dot: str) -> str:
    try:
        p = subprocess.run(['dot', '-Tsvg'], input=dot.encode('utf-8'), capture_output=True, timeout=30, check=False)
    except FileNotFoundError:
        raise DotUnavailable("Graphviz (commande « dot ») n'est pas installé : apt install graphviz") from None
    except subprocess.TimeoutExpired:
        raise FigureError('diagramme trop complexe pour être mis en page : simplifie-le') from None
    if p.returncode != 0:
        raise FigureError('le diagramme n\'a pas pu être mis en page : ' + p.stderr.decode('utf-8', 'replace').strip().splitlines()[-1][:160])
    return p.stdout.decode('utf-8')


# ───────────────────────── diagramme de séquence (matplotlib) ─────────────────────────

def render_sequence(b: dict, key: str) -> str:
    ps, ms = b['participants'], b['messages']
    n, k = len(ps), len(ms)
    col = {p['id']: i * 3.0 for i, p in enumerate(ps)}
    with rc_context({'svg.fonttype': 'path', 'svg.hashsalt': key, 'mathtext.fontset': 'cm', 'font.family': 'DejaVu Sans'}):
        fig = Figure(figsize=(max(4.2, 2.3 * n), 1.3 + 0.52 * k))
        FigureCanvasSVG(fig)
        ax = fig.add_axes([0, 0, 1, 1])
        ax.axis('off')
        bas = -(k + 1) * 1.0
        ax.set_xlim(-1.7, (n - 1) * 3.0 + 1.7)
        ax.set_ylim(bas - 0.3, 1.0)
        for p in ps:
            x = col[p['id']]
            ax.add_patch(FancyBboxPatch((x - 1.2, 0.05), 2.4, 0.7, boxstyle='round,pad=0.02,rounding_size=0.08', fc=ACCENT, ec='none', alpha=0.12, zorder=1))
            ax.add_patch(FancyBboxPatch((x - 1.2, 0.05), 2.4, 0.7, boxstyle='round,pad=0.02,rounding_size=0.08', fc='none', ec=INK, lw=1.3, zorder=2))
            ax.text(x, 0.4, fmt_label(p['nom']), ha='center', va='center', fontsize=11, fontweight='bold', zorder=3)
            ax.plot([x, x], [0.05, bas], color='#777777', lw=1.1, ls=(0, (5, 3)), zorder=0)
        for i, m in enumerate(ms, 1):
            y = -i * 1.0
            x1, x2 = col[m['de']], col[m['vers']]
            genre = m.get('genre', 'synchrone')
            ls = (0, (4, 3)) if genre == 'retour' else '-'
            style = '-|>' if genre == 'synchrone' else '->'
            if x1 == x2:  # message à soi-même : petite boucle
                ax.plot([x1, x1 + 0.9, x1 + 0.9], [y + 0.18, y + 0.18, y - 0.18], color=INK, lw=1.3, ls=ls, zorder=2)
                ax.annotate('', xy=(x1 + 0.02, y - 0.18), xytext=(x1 + 0.9, y - 0.18), arrowprops=dict(arrowstyle=style, color=INK, lw=1.3, ls=ls, shrinkA=0, shrinkB=0, mutation_scale=11))
                ax.text(x1 + 1.0, y, fmt_label(m['texte']), ha='left', va='center', fontsize=10)
            else:
                ax.annotate('', xy=(x2, y), xytext=(x1, y), arrowprops=dict(arrowstyle=style, color=INK, lw=1.3, ls=ls, shrinkA=0, shrinkB=0, mutation_scale=11), zorder=2)
                ax.text((x1 + x2) / 2, y + 0.12, fmt_label(m['texte']), ha='center', va='bottom', fontsize=10)
        buf = io.StringIO()
        fig.savefig(buf, format='svg', bbox_inches='tight', pad_inches=0.05, transparent=True)
    return buf.getvalue()


def render_sysml(b: dict, key: str) -> str:
    check_sysml(b)
    if b['diagramme'] == 'sequence':
        return render_sequence(b, key)
    return run_dot(build_dot(b))
