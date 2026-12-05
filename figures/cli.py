"""Ligne de commande : remplit le champ `rendu` des blocs graphe, circuit et sysml d'une fiche.

    python3 -m figures.cli render < fiche.json > resultat.json     (depuis la racine du dépôt de l'appli)
    python3 -m figures.cli render fiche.json --write                (réécrit le fichier, pour tes propres fiches)

Sortie (stdout, JSON) : {"fiche": {...}, "problems": [{"path": "/pages/0/blocks/2", "message": "…"}], "rendus": N}
- `problems` : erreurs de DESCRIPTION (à renvoyer au modèle pour correction) ; le bloc concerné n'a pas de `rendu`.
- Un rendu déjà à jour (même empreinte) n'est pas refait.
- Code de sortie 3 si l'environnement est en cause (Graphviz absent…) : ce n'est pas une erreur de description.
"""
from __future__ import annotations

import json
import sys

from .common import FIGURE_TYPES, FigureError, finalize_svg, spec_hash
from .sysml import DotUnavailable

MAX_SVG = 900_000
NOMS = {'graphe': 'graphe', 'circuit': 'circuit électrique', 'sysml': 'diagramme SysML'}


def build(blk: dict, key: str) -> tuple[str, float]:
    t = blk['type']
    if t == 'graphe':
        from .plots import check_graphe, render_graphe
        check_graphe(blk)
        raw = render_graphe(blk, key)
    elif t == 'circuit':
        from .circuits import render_circuit
        raw = render_circuit(blk, key)
    else:
        from .sysml import render_sysml
        raw = render_sysml(blk, key)
    return finalize_svg(raw, key)


def process(fiche: dict, force: bool = False) -> tuple[dict, list[dict], int]:
    problems: list[dict] = []
    rendus = 0
    for pi, page in enumerate(fiche.get('pages') or []):
        for bi, blk in enumerate(page.get('blocks') or []):
            if not isinstance(blk, dict) or blk.get('type') not in FIGURE_TYPES:
                continue
            path = f'/pages/{pi}/blocks/{bi}'
            key = spec_hash(blk)
            ru = blk.get('rendu')
            if not force and isinstance(ru, dict) and ru.get('hash') == key and isinstance(ru.get('svg'), str):
                continue
            blk.pop('rendu', None)
            try:
                svg, w = build(blk, key)
                if len(svg) > MAX_SVG:
                    raise FigureError('figure trop détaillée : simplifie-la')
            except FigureError as e:
                problems.append({'path': path, 'message': f'{NOMS[blk["type"]]} : {e}'})
                continue
            except (KeyError, TypeError, ValueError, AttributeError, IndexError) as e:
                problems.append({'path': path, 'message': f'{NOMS[blk["type"]]} : description invalide ({type(e).__name__} : {e}) ; respecte exactement le format décrit'})
                continue
            blk['rendu'] = {'hash': key, 'svg': svg, 'w': round(w, 1)}
            rendus += 1
    return fiche, problems, rendus


def main(argv: list[str]) -> int:
    args = [a for a in argv if not a.startswith('--')]
    if not args or args[0] != 'render':
        print(__doc__, file=sys.stderr)
        return 2
    path = args[1] if len(args) > 1 else None
    try:
        data = json.load(open(path, encoding='utf-8') if path else sys.stdin)
    except (OSError, ValueError) as e:
        print(f'JSON illisible : {e}', file=sys.stderr)
        return 2
    try:
        fiche, problems, n = process(data, force='--force' in argv)
    except DotUnavailable as e:
        print(str(e), file=sys.stderr)
        return 3
    if path and '--write' in argv:
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(fiche, f, ensure_ascii=False, indent=2)
            f.write('\n')
        out = {'problems': problems, 'rendus': n}
    else:
        out = {'fiche': fiche, 'problems': problems, 'rendus': n}
    json.dump(out, sys.stdout, ensure_ascii=False)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
