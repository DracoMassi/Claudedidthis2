"""Tests du rendu des figures : python3 -m unittest discover -s figures/tests -t ."""
import json
import re
import unittest

import numpy as np

from figures.circuits import Circuit
from figures.cli import process
from figures.common import ExprError, FigureError, canon, compile_expr, cyrb53, finalize_svg, spec_hash
from figures.plots import check_graphe
from figures.sysml import check_sysml

RC = {'type': 'circuit', 'elements': [
    {'id': 'e', 'comp': 'source_tension', 'a': 'M1', 'b': 'A', 'dir': 'haut', 'label': 'e(t)'},
    {'id': 'R', 'comp': 'resistance', 'a': 'A', 'b': 'B', 'dir': 'droite', 'label': 'R'},
    {'id': 'C', 'comp': 'condensateur', 'a': 'B', 'b': 'M2', 'dir': 'bas', 'label': 'C'},
    {'id': 'w', 'comp': 'fil', 'a': 'M2', 'b': 'M1', 'dir': 'gauche'}], 'masse': ['M1']}


def with_(b, **kw):
    return {**json.loads(json.dumps(b)), **kw}


class Expressions(unittest.TestCase):
    def test_valeurs(self):
        f = compile_expr('2*x^2-1')
        self.assertTrue(np.allclose(f(np.array([0.0, 2.0])), [-1, 7]))
        self.assertTrue(np.allclose(compile_expr('-x^2')(np.array([3.0])), [-9]))
        self.assertTrue(np.allclose(compile_expr('log(100)+ln(e)')(np.array([0.0])), [3]))

    def test_refus(self):
        for bad in ['2x', 'x(2)', '__import__(1)', 'x.real', 'y', 'a b', 'sin', '', 'x' * 90, 'x;1', 'lambda: 1', '"a"']:
            with self.assertRaises(ExprError, msg=bad):
                compile_expr(bad)

    def test_puissance_enorme_sans_blocage(self):
        self.assertTrue(np.isinf(compile_expr('10^999999')(np.array([1.0]))[0]))


class Empreinte(unittest.TestCase):
    # Ces valeurs sont recopiées dans tests/figures.test.ts : TypeScript et Python doivent donner les mêmes empreintes.
    def test_vecteurs(self):
        self.assertEqual(cyrb53('abc é 😀'), 5831270850211704)
        self.assertEqual(canon({'b': [1.0, 2.5, 'é'], 'a': True, 'c': None}), '{"a":true,"b":[1,2.5,"é"],"c":null}')
        self.assertEqual(spec_hash({'type': 'graphe', 'axes': {'x': {'min': -3, 'max': 3.0}}, 'legende': 'a'}), '5379c00b0d26e')

    def test_exclusions(self):
        b = {'type': 'graphe', 'axes': {'x': {'min': 0, 'max': 1}}}
        self.assertEqual(spec_hash(b), spec_hash({**b, 'legende': 'x', 'largeur': 50, 'rendu': {'hash': 'z', 'svg': ''}}))
        self.assertNotEqual(spec_hash(b), spec_hash({**b, 'axes': {'x': {'min': 0, 'max': 2}}}))


class Circuits(unittest.TestCase):
    def test_rc_ok_et_coordonnees(self):
        c = Circuit(RC)
        self.assertEqual(c.pos['A'][1] - c.pos['M1'][1], 3)
        self.assertEqual(c.pos['B'][0] - c.pos['A'][0], 3)
        self.assertEqual(c.pos['M2'][0], c.pos['B'][0])

    def _refuse(self, b, motif):
        with self.assertRaisesRegex(FigureError, motif):
            Circuit(b)

    def test_boucle_qui_ne_se_ferme_pas(self):
        b = with_(RC)
        b['elements'][2]['dir'] = 'haut'
        self._refuse(b, 'se contredisent')

    def test_noeud_en_l_air(self):
        b = with_(RC)
        b['elements'].pop()
        self._refuse(b, 'un seul élément')

    def test_borne_ouverte_declaree(self):
        b = with_(RC, bornes=['M1', 'M2'])
        b['elements'].pop()
        Circuit(b)  # accepté : M2 est une borne

    def test_morceaux_non_relies(self):
        b = with_(RC)
        b['elements'] += [{'id': 'r2', 'comp': 'resistance', 'a': 'P', 'b': 'Q', 'dir': 'droite'}, {'id': 'r3', 'comp': 'resistance', 'a': 'Q', 'b': 'P', 'dir': 'gauche'}]
        self._refuse(b, 'plusieurs morceaux')

    def test_masse_qui_pointe_vers_le_bas(self):
        self._refuse(with_(RC, masse=['A']), 'part vers le bas|masse')  # A est en haut : un élément arrive du haut ? non : e arrive du bas
        b = with_(RC, masse=['A'])
        b['elements'][0].update(a='A', b='M1', dir='bas')  # e va de A vers M1 en descendant : M1 sous A
        b['elements'][1].update(a='A')
        self._refuse(with_(b, masse=['A']), 'masse')

    def test_composants_inconnus_et_champs(self):
        b = with_(RC)
        b['elements'][1]['comp'] = 'trucmuche'
        self._refuse(b, 'inconnu')
        b = with_(RC)
        del b['elements'][1]['dir']
        self._refuse(b, 'dir')
        b = with_(RC)
        b['elements'][1]['id'] = 'e'
        self._refuse(b, 'en double')

    def test_croisement_sans_noeud(self):
        b = {'type': 'circuit', 'elements': [
            {'id': 'h1', 'comp': 'resistance', 'a': 'A', 'b': 'B', 'dir': 'droite'},
            {'id': 'v1', 'comp': 'fil', 'a': 'B', 'b': 'C', 'dir': 'bas'},
            {'id': 'h2', 'comp': 'fil', 'a': 'C', 'b': 'D', 'dir': 'gauche'},
            {'id': 'v2', 'comp': 'fil', 'a': 'D', 'b': 'A', 'dir': 'haut'}]}
        Circuit(b)  # rectangle simple : OK
        b2 = {'type': 'circuit', 'elements': [
            {'id': 'h', 'comp': 'resistance', 'a': 'A', 'b': 'B', 'dir': 'droite'},
            {'id': 'v', 'comp': 'resistance', 'a': 'C', 'b': 'D', 'dir': 'bas'},
            {'id': 'p1', 'comp': 'fil', 'a': 'B', 'b': 'C', 'dir': 'gauche'},
            {'id': 'p2', 'comp': 'fil', 'a': 'D', 'b': 'A', 'dir': 'gauche'}]}
        with self.assertRaises(FigureError):
            Circuit(b2)

    def test_ampli_op_valide(self):
        b = {'type': 'circuit', 'elements': [
            {'id': 'AO', 'comp': 'ampli_op', 'inv': 'I', 'noninv': 'P', 'sortie': 'S'},
            {'id': 'wi', 'comp': 'fil', 'a': 'I', 'b': 'J', 'dir': 'haut'},
            {'id': 'Rf', 'comp': 'resistance', 'a': 'J', 'b': 'K', 'dir': 'droite'},
            {'id': 'ws', 'comp': 'fil', 'a': 'S', 'b': 'K', 'dir': 'haut'},
            {'id': 'wp', 'comp': 'fil', 'a': 'P', 'b': 'M', 'dir': 'bas'},
            {'id': 'Ri', 'comp': 'resistance', 'a': 'E', 'b': 'I', 'dir': 'droite'},
            {'id': 'we', 'comp': 'fil', 'a': 'E', 'b': 'M2', 'dir': 'bas'},
            {'id': 'wm', 'comp': 'fil', 'a': 'M2', 'b': 'M', 'dir': 'droite'}], 'masse': ['M']}
        c = Circuit(b)
        self.assertGreater(c.pos['I'][1], c.pos['P'][1])  # « − » en haut
        self.assertGreaterEqual(c.pos['S'][0] - c.pos['I'][0], 2.165 - 1e-6)


def el(i, c, a=None, b=None, d=None, **k):
    return {'id': i, 'comp': c, **({'a': a} if a else {}), **({'b': b} if b else {}), **({'dir': d} if d else {}), **k}


class Orientation(unittest.TestCase):
    def test_chaque_composant_atteint_les_extremites_demandees(self):
        # Régression : schemdraw ignore `.to()` pour les sources, appareils de mesure et lampe (toujours dessinés vers le haut).
        import schemdraw
        import schemdraw.elements as elm
        from figures.circuits import COMPOSANTS, _two_terminal
        cibles = {'droite': (3.7, 0), 'gauche': (-3.7, 0), 'haut': (0, 3.7), 'bas': (0, -3.7)}
        for comp in COMPOSANTS:
            for d, t in cibles.items():
                e = schemdraw.Drawing(show=False).add(_two_terminal(elm, {'comp': comp, 'dir': d}, (0, 0), t))
                fin = e.absanchors['end']
                self.assertTrue(abs(fin[0] - t[0]) < 1e-6 and abs(fin[1] - t[1]) < 1e-6, (comp, d))


class MontagesClassiques(unittest.TestCase):
    def rendre(self, b):
        f, pb, n = process({'pages': [{'blocks': [b]}]})
        self.assertEqual((pb, n), ([], 1))

    def test_pont_de_wheatstone_avec_source_exterieure(self):
        W = lambda i, a, b, d: el(i, 'fil', a, b, d)
        b = {'type': 'circuit', 'elements': [
            W('a1', 'TL', 'A', 'droite'), W('a2', 'A', 'TR', 'droite'),
            el('R1', 'resistance', 'TL', 'B', 'bas', label='R_1'), el('R3', 'resistance', 'B', 'BL', 'bas', label='R_3'),
            el('R2', 'resistance', 'TR', 'C', 'bas', label='R_2'), el('R4', 'resistance', 'C', 'BR', 'bas', label='R_4'),
            el('G', 'amperemetre', 'B', 'C', 'droite'), W('b1', 'BL', 'D', 'droite'), W('b2', 'D', 'BR', 'droite'),
            W('u', 'A', 'U1', 'haut'), W('l', 'U1', 'ST', 'gauche'), el('E', 'source_tension', 'SB', 'ST', 'haut', label='E'),
            W('d', 'SB', 'X', 'bas'), W('x', 'X', 'Y', 'droite'), W('y', 'Y', 'D', 'haut')],
            'masse': ['X'], 'placement': [{'noeud': 'ST', 'relation': 'gauche_de', 'de': 'TL'}]}
        self.rendre(b)
        sans = json.loads(json.dumps(b))
        del sans['placement']
        with self.assertRaisesRegex(FigureError, 'placement'):  # sans indication, la place de la source est indéterminée
            Circuit(sans)

    def test_non_inverseur_exige_retourne(self):
        W = lambda i, a, b, d: el(i, 'fil', a, b, d)
        b = {'type': 'circuit', 'elements': [
            el('Ve', 'source_tension', 'M1', 'E', 'haut', label='e'), W('we', 'E', 'P', 'droite'),
            el('AO', 'ampli_op', inv='I', noninv='P', sortie='S', retourne=True),
            W('wi', 'I', 'J', 'bas'), el('Rf', 'resistance', 'J', 'K', 'droite', label='R_2'), W('ws', 'S', 'K', 'bas'),
            W('wl', 'I', 'IL', 'gauche'), el('R1', 'resistance', 'IL', 'M2', 'bas', label='R_1'), W('wm', 'M2', 'M1', 'gauche')],
            'masse': ['M1'], 'bornes': ['S'], 'etiquettes': {'S': 's'}}
        self.rendre(b)
        b['elements'][2].pop('retourne')  # « + » en bas : la résistance de masse croise le fil de la source
        with self.assertRaisesRegex(FigureError, 'croisent'):
            Circuit(b)

    def test_placement_invalide(self):
        b = with_(RC, placement=[{'noeud': 'Z', 'relation': 'gauche_de', 'de': 'A'}])
        with self.assertRaisesRegex(FigureError, 'nœud existant'):
            Circuit(b)
        b = with_(RC, placement=[{'noeud': 'A', 'relation': 'devant', 'de': 'B'}])
        with self.assertRaisesRegex(FigureError, 'relation'):
            Circuit(b)


class Sysml(unittest.TestCase):
    def test_refus(self):
        base = {'type': 'sysml', 'diagramme': 'bdd', 'noeuds': [{'id': 'a', 'genre': 'bloc', 'nom': 'A'}, {'id': 'b', 'genre': 'bloc', 'nom': 'B'}],
                'liens': [{'de': 'a', 'vers': 'b', 'genre': 'composition'}]}
        check_sysml(base)
        for mod, motif in [
            (lambda b: b['liens'][0].update(vers='zz'), 'id'),
            (lambda b: b['liens'][0].update(genre='transition'), 'genre'),
            (lambda b: b['noeuds'][0].update(genre='etat'), 'genre'),
            (lambda b: b['noeuds'][1].update(id='a'), 'double'),
            (lambda b: b.update(diagramme='gantt'), 'diagramme'),
            (lambda b: b['liens'][0].update(vers='a'), 'lui-même'),
            (lambda b: b.update(noeuds=b['noeuds'] * 8), 'trop chargé'),
        ]:
            b = json.loads(json.dumps(base))
            mod(b)
            with self.assertRaisesRegex(FigureError, motif):
                check_sysml(b)

    def test_sequence(self):
        s = {'diagramme': 'sequence', 'participants': [{'id': 'u', 'nom': 'U'}, {'id': 'c', 'nom': 'C'}], 'messages': [{'de': 'u', 'vers': 'c', 'texte': 'go'}]}
        check_sysml(s)
        s['messages'][0]['vers'] = 'x'
        with self.assertRaises(FigureError):
            check_sysml(s)


class Graphe(unittest.TestCase):
    def test_validation(self):
        ok = {'axes': {'x': {'min': -1, 'max': 1}, 'y': {'min': -1, 'max': 1}}, 'courbes': [{'expr': 'x^2'}]}
        check_graphe(ok)
        for mod, motif in [
            (lambda b: b['axes']['x'].update(min=2), 'min'),
            (lambda b: b['courbes'][0].update(expr='2x'), 'multiplication'),
            (lambda b: b['courbes'][0].update(expr='x+10'), 'hors de la fenêtre'),
            (lambda b: b['courbes'][0].update(expr='sqrt(-1-x^2)'), 'aucune valeur'),
            (lambda b: b.update(courbes=[]), 'vide'),
            (lambda b: b['axes']['x'].update(pas=0.001), 'pas'),
        ]:
            b = json.loads(json.dumps(ok))
            mod(b)
            with self.assertRaisesRegex(FigureError, motif):
                check_graphe(b)


class Pipeline(unittest.TestCase):
    def fiche(self, *blocks):
        return {'schema_version': '1.3', 'meta': {}, 'pages': [{'blocks': list(blocks)}]}

    def test_rendu_cache_et_svg_sur(self):
        rc = with_(RC, fleches=[{'type': 'tension', 'element': 'C', 'label': 'u_C'}])
        f, pb, n = process(self.fiche(rc))
        self.assertEqual((pb, n), ([], 1))
        ru = f['pages'][0]['blocks'][0]['rendu']
        self.assertEqual(ru['hash'], spec_hash(rc))
        svg = ru['svg']
        self.assertTrue(svg.startswith('<svg'))
        self.assertIsNone(re.search(r'<script|onload|foreignObject|<style', svg))
        self.assertTrue('var(--f-rouge' in svg)  # flèches aux couleurs de la palette
        self.assertTrue(f'id="f{ru["hash"]}-' in svg)
        self.assertFalse('fill: #ffffff' in svg)  # pas de fond blanc plein
        _, _, n2 = process(f)
        self.assertEqual(n2, 0)  # déjà à jour : pas refait
        f['pages'][0]['blocks'][0]['elements'][1]['label'] = 'R_1'
        _, _, n3 = process(f)
        self.assertEqual(n3, 1)  # description modifiée : refait

    def test_erreur_retire_le_rendu_perime(self):
        f, _, _ = process(self.fiche(json.loads(json.dumps(RC))))
        f['pages'][0]['blocks'][0]['elements'][2]['dir'] = 'haut'
        f, pb, n = process(f)
        self.assertEqual(n, 0)
        self.assertNotIn('rendu', f['pages'][0]['blocks'][0])
        self.assertEqual(pb[0]['path'], '/pages/0/blocks/0')

    def test_champ_de_mauvais_type_ne_plante_pas(self):
        b = {'type': 'sysml', 'diagramme': 'bdd', 'noeuds': 'oops'}
        _, pb, _ = process(self.fiche(b))
        self.assertEqual(len(pb), 1)

    def test_finalize_ids_distincts(self):
        s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 5"><defs><clipPath id="c"><rect width="1" height="1"/></clipPath></defs><g clip-path="url(#c)" style="fill: #dd0033"/></svg>'
        a, wa = finalize_svg(s, 'aaa')
        b, _ = finalize_svg(s, 'bbb')
        self.assertIn('id="faaa-c"', a)
        self.assertIn('url(#faaa-c)', a)
        self.assertNotEqual(a, b)
        self.assertEqual(wa, 10)
        self.assertIn('var(--f-rouge, #dd0033)', a)


if __name__ == '__main__':
    unittest.main()
