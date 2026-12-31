import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseCoursMd } from '../src/lib/cours/checks';
import { chronoSpecToSvg, parseChronoBlock } from '../src/lib/cours/chronoSvg';
import { getCodeLanguageLabel, highlightCodeInto, resolveCodeLanguage } from '../src/lib/cours/codeHighlight';
import { renderMarkdownPreview } from '../src/lib/cours/preview';
import { renderRich } from '../src/lib/render/rich';
import { CorpusStore, seedStarterExample } from '../src/lib/storage/corpus';
import { openDb } from '../src/lib/storage/db';
import CommandPalette from '../src/ui/CommandPalette';
import { strokeToSvgPath } from '../src/ui/InkOverlay';
import ShortcutsModal from '../src/ui/ShortcutsModal';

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

describe('Palier 1 : KaTeX mhchem, highlight.js & CommandPalette plein texte', () => {
  it('rend \\ce et \\pu sans erreur grâce à katex/contrib/mhchem', () => {
    const errors: string[] = [];
    const frag = renderRich('Acide $\\ce{H2SO4}$, équilibre $\\ce{CH3COOH + C2H5OH <=> CH3COOC2H5 + H2O}$ et $g = \\pu{9.81 m.s-2}$.', errors);
    expect(errors).toEqual([]);
    const div = document.createElement('div');
    div.append(frag);
    expect(div.querySelectorAll('.katex').length).toBe(3);

    const parsed = parseCoursMd('# Chimie\n\n$\\ce{2 H2 + O2 -> 2 H2O}$', { matiere: 'chimie', chapitre: 'demo' });
    expect(parsed.body).toContain('\\ce{2 H2 + O2 -> 2 H2O}');
  });

  it('colore Python, OCaml, SQL et C de manière sûre (sans exécution HTML)', () => {
    expect(resolveCodeLanguage('py')).toBe('python');
    expect(resolveCodeLanguage('ml')).toBe('ocaml');
    expect(resolveCodeLanguage('sqlite')).toBe('sql');
    expect(getCodeLanguageLabel('python')).toBe('Python');

    const code = document.createElement('code');
    const lang = highlightCodeInto(code, 'python', 'def f(x):\n    return x * 2 # <script>alert(1)</script>');
    expect(lang).toBe('python');
    expect(code.querySelector('.hljs-keyword')).toBeTruthy();
    expect(code.querySelector('script')).toBeNull();

    const preview = document.createElement('div');
    renderMarkdownPreview(preview, '```ocaml\nlet rec fact n = if n <= 1 then 1 else n * fact (n - 1)\n```');
    const pre = preview.querySelector('pre[data-lang="ocaml"]');
    expect(pre).toBeTruthy();
    expect(pre?.getAttribute('data-lang-label')).toBe('OCaml');
    expect(pre?.querySelector('.hljs-keyword')).toBeTruthy();
  });

  it('CommandPalette (⌘K) retrouve un terme dans le contenu complet via minisearch', async () => {
    const db = await openDb();
    const corpus = new CorpusStore(db);
    await seedStarterExample(corpus);

    const container = mount(
      <CommandPalette
        open
        onClose={vi.fn()}
        onNavigate={vi.fn()}
        onOpenDoc={vi.fn()}
        onOpenRss={vi.fn()}
        onRefreshRss={vi.fn()}
        corpus={corpus}
        db={db}
        navOrder={['Générer', 'Flashcards', 'Bibliothèque', 'Khôlles & TD', 'Cours', 'Réglages']}
      />,
    );

    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    const input = container.querySelector<HTMLInputElement>('input.cmdk-input')!;
    expect(input).toBeTruthy();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(input, 'intermediaires');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(container.querySelector('.cmdk-item-snippet mark')).toBeTruthy();
  });
});

describe('Palier 2 : Chronogrammes SVG, raccourcis (?) & annotations Ink', () => {
  it('parse et rend un bloc ```chrono WaveDrom en SVG autonome', () => {
    const spec = parseChronoBlock(JSON.stringify({
      legende: 'Bascule D',
      signal: [
        { name: 'clk', wave: 'P.....' },
        { name: 'D', wave: '0.1..0' },
        { name: 'Bus', wave: '=..=..', data: ['A0', 'B1'] },
      ],
    }));
    expect(spec?.signal.length).toBe(3);
    const svg = chronoSpecToSvg(spec!);
    expect(svg).toContain('class="seq-chrono"');
    expect(svg).toContain('Bascule D');
    expect(svg).toContain('A0');
    expect(svg).toContain('B1');

    const preview = document.createElement('div');
    renderMarkdownPreview(preview, '```chrono\n{"legende":"Horloge","signal":[{"name":"clk","wave":"p..."},{"name":"Q","wave":"01.0"}]}\n```');
    expect(preview.querySelector('svg.seq-chrono')).toBeTruthy();
    expect(preview.textContent).toContain('Horloge');
  });

  it('ShortcutsModal s’ouvre, liste les raccourcis clés et se ferme sur Escape', () => {
    const onClose = vi.fn();
    mount(<ShortcutsModal open onClose={onClose} />);
    const dialog = document.body.querySelector('[role="dialog"][aria-label="Raccourcis clavier"]');
    expect(dialog).toBeTruthy();
    expect(dialog?.textContent).toContain('⌘ / Ctrl');
    expect(dialog?.textContent).toContain('Aller directement dans la barre de recherche');
    expect(dialog?.textContent).not.toContain('Mosaïque et Graphe');

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('strokeToSvgPath génère un chemin vectoriel lissé via perfect-freehand', () => {
    const d = strokeToSvgPath({
      id: 's1',
      tool: 'pen',
      color: '#DD0033',
      size: 4,
      points: [
        [10, 10, 0.5],
        [30, 18, 0.6],
        [52, 24, 0.7],
      ],
    });
    expect(d.startsWith('M ')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
  });
});
