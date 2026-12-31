import { describe, expect, it } from 'vitest';
import { renderMarkdownPreview } from '../src/lib/cours/preview';
import { parseSmilesBlock, smilesSpecToSvg } from '../src/lib/cours/smilesSvg';

describe('Schémas de chimie organique (smiles-drawer)', () => {
  it('parseSmilesBlock accepte JSON, texte brut et directives', () => {
    expect(parseSmilesBlock('{"legende":"Éthanol","smiles":"CCO"}')).toEqual({
      legende: 'Éthanol',
      smiles: 'CCO',
    });
    expect(parseSmilesBlock('CC(=O)O')).toEqual({ smiles: 'CC(=O)O' });
    expect(
      parseSmilesBlock('legende: Estérification\ndessus: H₂SO₄\ndessous: Δ\nCC(=O)O.CCO>>CC(=O)OCC.O'),
    ).toEqual({
      legende: 'Estérification',
      dessus: 'H₂SO₄',
      dessous: 'Δ',
      smiles: 'CC(=O)O.CCO>>CC(=O)OCC.O',
    });
    expect(parseSmilesBlock('   ')).toBeNull();
  });

  it('rend une molécule et deux réactions dans Markdown sans collision d’id arrowhead', () => {
    const el = document.createElement('div');
    const md = [
      '```chimie',
      '{ "legende": "Acide éthanoïque", "smiles": "CC(=O)O" }',
      '```',
      '',
      '```smiles',
      'CC(=O)O.CCO>>CC(=O)OCC.O',
      '```',
      '',
      '```chimie',
      '{ "legende": "Hydratation", "smiles": "C=C.O>>CCO", "dessus": "H⁺" }',
      '```',
    ].join('\n');
    renderMarkdownPreview(el, md);

    const mol = el.querySelector('svg.seq-smiles-mol');
    const rxns = el.querySelectorAll('svg.seq-smiles-rxn');
    expect(mol).toBeTruthy();
    expect(rxns.length).toBe(2);
    expect(el.textContent).toContain('C₂H₄O₂');

    const ids = [...el.querySelectorAll('svg.seq-smiles-rxn marker[id]')].map((m) => m.id);
    expect(ids.length).toBeGreaterThanOrEqual(2);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('smilesSpecToSvg renvoie null sur une chaîne vide', () => {
    expect(smilesSpecToSvg({ smiles: '' })).toBeNull();
  });
});
