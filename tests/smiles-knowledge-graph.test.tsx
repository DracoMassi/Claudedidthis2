import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderMarkdownPreview } from '../src/lib/cours/preview';
import { parseSmilesBlock, smilesSpecToSvg } from '../src/lib/cours/smilesSvg';
import type { LibraryItem } from '../src/lib/library/index';
import { buildKnowledgeGraph } from '../src/lib/library/knowledgeGraph';
import type { CorpusMap } from '../src/lib/storage/corpus';
import LibraryGraphView from '../src/ui/library/LibraryGraphView';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  if (root) {
    act(() => root?.unmount());
    root = null;
  }
  host?.remove();
  host = null;
});

function mount(node: React.ReactElement): HTMLDivElement {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root?.render(node));
  return host;
}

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

describe('Graphe de liens entre chapitres & cours', () => {
  const items: LibraryItem[] = [
    { kind: 'cours', matiere: 'maths', slug: 'continuite-tvi', path: 'corpus/cours/maths/continuite-tvi.md', title: 'Continuité et TVI', statut: 'verifie' },
    { kind: 'fiche', matiere: 'maths', slug: 'fiche-tvi', path: 'corpus/json/maths/fiche-tvi.json', title: 'Fiche TVI', statut: 'verifie' },
    { kind: 'cours', matiere: 'physique', slug: 'oscillateurs-harmoniques', path: 'corpus/cours/physique/oscillateurs-harmoniques.md', title: 'Oscillateurs harmoniques', statut: 'verifie' },
    { kind: 'cours', matiere: 'chimie', slug: 'cinetique-chimique', path: 'corpus/cours/chimie/cinetique-chimique.md', title: 'Cinétique chimique', statut: 'a_verifier' },
  ];

  const corpusMap: CorpusMap = {
    'corpus/cours/maths/continuite-tvi.md': {
      content: '---\nchapitre: Continuité\n---\nLe théorème des valeurs intermédiaires s’applique sur un segment fermé borné. Voir aussi [[oscillateurs-harmoniques]].',
    },
    'corpus/json/maths/fiche-tvi.json': {
      content: JSON.stringify({ meta: { chapitre: 'Continuité', titre: 'Fiche TVI' }, blocs: [{ contenu: 'Continuité sur un segment, bijection monotone.' }] }),
    },
    'corpus/cours/physique/oscillateurs-harmoniques.md': {
      content: '---\nchapitre: Oscillateurs\n---\nÉquation différentielle linéaire harmonique amortie avec facteur de qualité et pulsation propre.',
    },
    'corpus/cours/chimie/cinetique-chimique.md': {
      content: '---\nchapitre: Cinétique\n---\nVitesse volumique de réaction et temps de demi-réaction pour un mécanisme élémentaire.',
    },
  };

  it('détecte les liens explicites [[slug]] et les liens de thème/chapitre', () => {
    const graph = buildKnowledgeGraph(items, corpusMap);
    expect(graph.nodes.length).toBe(4);
    expect(graph.edges.some((e) => e.kind === 'explicit')).toBe(true);
    expect(graph.edges.some((e) => e.kind === 'theme')).toBe(true);
    for (const n of graph.nodes) {
      expect(Number.isFinite(n.x)).toBe(true);
      expect(Number.isFinite(n.y)).toBe(true);
    }
  });

  it('permet de sélectionner un nœud dans LibraryGraphView et d’ouvrir le document', () => {
    const graph = buildKnowledgeGraph(items, corpusMap);
    const onOpen = vi.fn();
    const container = mount(<LibraryGraphView graph={graph} activePath={null} onOpenItem={onOpen} />);

    const nodeBtn = [...container.querySelectorAll('[role="button"]')].find((el) =>
      el.getAttribute('aria-label')?.includes('Continuité et TVI'),
    ) as SVGElement;
    expect(nodeBtn).toBeTruthy();

    act(() => {
      nodeBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.querySelector('.lib-graph-inspector')).toBeTruthy();

    const openBtn = [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Ouvrir')!;
    expect(openBtn).toBeTruthy();
    act(() => openBtn.click());
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen.mock.calls[0][0].path).toBe('corpus/cours/maths/continuite-tvi.md');

    const linkedBtn = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('Liés uniquement'))!;
    act(() => linkedBtn.click());
    const remainingLabels = [...container.querySelectorAll('.lib-graph-node')].map((n) => n.getAttribute('aria-label') ?? '');
    expect(remainingLabels.some((l) => l.includes('Cinétique chimique'))).toBe(false);
  });
});
