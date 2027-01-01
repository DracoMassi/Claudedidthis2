import { describe, expect, it } from 'vitest';
import { MARKDOWN_FORMAT_RULE, cleanColonContainers, unwrapMarkdownFence } from '../src/lib/cours/checks';
import { updateFigureInMarkdown } from '../src/lib/cours/figureBlocks';
import { renderMarkdownPreview } from '../src/lib/cours/preview';
import { quickCleanCoursMarkdown } from '../src/lib/cours/repair';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 260"><rect width="420" height="260"/></svg>';

// Capture du 2027-01-01 : fence nue jamais refermée, première ligne visible « ::: »,
// liste et formules rendues en texte brut dans un <pre>.
const CAPTURE_MD = [
  '# Cristallographie',
  '',
  '```',
  ':::',
  '',
  '* Nombre de sites de type O : $1 + 12 \\times \\frac{1}{4} = 4$',
  '',
  "* Nombre de plus proches voisins d'un site O : $6$",
  '',
  '$$a = 2r_O + 2R \\quad \\text{et} \\quad r_O = 0{,}414R$$',
].join('\n');

describe('fence nue non refermée et conteneurs :::', () => {
  it('déballe une fence nue jamais refermée commençant par ::: (capture)', () => {
    const out = unwrapMarkdownFence(CAPTURE_MD);
    expect(out).not.toContain('```');
    expect(out).not.toMatch(/^:::$/m);
    expect(out).toContain('* Nombre de sites de type O');
    expect(out).toContain('$$a = 2r_O + 2R');
  });

  it('rend la capture en liste + formules, pas en <pre> brut', () => {
    const host = document.createElement('div');
    renderMarkdownPreview(host, CAPTURE_MD, { interactiveFigures: false });
    expect(host.querySelector('pre')).toBeNull();
    expect(host.querySelectorAll('li').length).toBe(2);
    expect(host.querySelector('.katex')).not.toBeNull();
    expect(host.textContent).not.toContain(':::');
    expect(host.textContent).toContain('Nombre de sites de type O');
  });

  it('déballe les fences à 4 backticks et le langage mdx, fences internes préservées', () => {
    const inner = '```svg\n<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>\n```';
    const wrapped = `\`\`\`\`markdown\n# Titre\n\nFormule $x$.\n\n${inner}\n\`\`\`\``;
    expect(unwrapMarkdownFence(wrapped)).toBe(`# Titre\n\nFormule $x$.\n\n${inner}`);
    expect(unwrapMarkdownFence('```mdx\n# Titre\n\n$x$\n```')).toBe('# Titre\n\n$x$');
  });

  it('filet renderer : bloc au langage inconnu ressemblant à un cours rendu en Markdown, python reste en <pre>', () => {
    const host = document.createElement('div');
    renderMarkdownPreview(host, '```cours\n* Point : $x^2$\n* Autre : $y^2$\n```', { interactiveFigures: false });
    expect(host.querySelector('pre')).toBeNull();
    expect(host.querySelectorAll('li').length).toBe(2);

    const host2 = document.createElement('div');
    renderMarkdownPreview(host2, '```python\n# commentaire $x$\nprint(1)\n```', { interactiveFigures: false });
    expect(host2.querySelector('pre')).not.toBeNull();
  });

  it('conteneurs inconnus déballés, ::: orphelins retirés, spoiler conservé (quickClean répare le stocké)', () => {
    const md = '# Titre\n\n:::note\nContenu $x$ important.\n:::\n\n:::\n\nTexte $y$.\n\n:::spoiler Démonstration\nPreuve $z$.\n:::';
    const cleaned = quickCleanCoursMarkdown(md, 'Titre');
    expect(cleaned).not.toContain(':::note');
    expect(cleaned).toContain('Contenu $x$ important.');
    expect(cleaned).toContain(':::spoiler Démonstration');
    // Un seul ::: restant : la fermeture du spoiler.
    expect(cleaned.match(/^:::$/gm)?.length).toBe(1);
    expect(cleanColonContainers(':::info\nA\n::::')).toBe('A');
  });

  it(':::figure mal formé parsé : 4 deux-points, légende sur la même ligne', () => {
    const md = `# Titre\n\n::::figure Maille cubique et site octaédrique\nactive: svg\n\`\`\`svg\n${SVG}\n\`\`\`\n::::\n\nTexte $x$.`;
    const host = document.createElement('div');
    renderMarkdownPreview(host, md, { interactiveFigures: false });
    expect(host.querySelector('figure')).not.toBeNull();
    expect(host.textContent).toContain('Maille cubique et site octaédrique');
    expect(host.querySelector('pre')).toBeNull();

    const next = updateFigureInMarkdown(
      md,
      { rawKind: 'block', blockIndex: 0, desc: 'Maille cubique et site octaédrique' },
      (old) => ({ ...old, active: 'svg', svg: SVG }),
    );
    expect(next.updated).toBe(true);
    expect(next.md).toContain(':::figure');
    expect(next.md).toContain('caption: Maille cubique et site octaédrique');
  });

  it('placeholder à légende divergente remplacé (accents, ponctuation, inclusion partielle)', () => {
    const md = '# Cristallographie\n\n[Figure : maille cubique, site octaédrique au centre (anion)]\n\nTexte $x$.';
    const next = updateFigureInMarkdown(
      md,
      {
        rawKind: 'placeholder',
        caption: 'Maille cubique et site octaédrique',
        desc: 'Maille cubique et site octaédrique',
      },
      (old) => ({ ...old, active: 'svg', svg: SVG }),
    );
    expect(next.updated).toBe(true);
    expect(next.md).toContain(':::figure');
    expect(next.md).not.toContain('[Figure :');
  });

  it('repli sur le placeholder unique et recherche dans une section fencée', () => {
    const md = '# Titre\n\n[Figure : quelque chose de complètement différent]\n\nTexte.';
    const next = updateFigureInMarkdown(
      md,
      { rawKind: 'placeholder', caption: 'Autre légende', desc: 'Autre légende' },
      (old) => ({ ...old, active: 'svg', svg: SVG }),
    );
    expect(next.updated).toBe(true);
    expect(next.md).toContain(':::figure');

    const fenced = '```\n# Titre\n\n[Figure : maille cubique]\n\n* Point $x$';
    const next2 = updateFigureInMarkdown(
      fenced,
      { rawKind: 'placeholder', caption: 'Maille cubique et site octaédrique', desc: 'Maille cubique et site octaédrique' },
      (old) => ({ ...old, active: 'svg', svg: SVG }),
    );
    expect(next2.updated).toBe(true);
    expect(next2.md).not.toContain('```\n#');
    expect(next2.md).toContain(':::figure');
  });

  it('la consigne de format cadre les conteneurs ::: et la légende [Figure : …]', () => {
    expect(MARKDOWN_FORMAT_RULE).toContain('jamais de ::: seul');
    expect(MARKDOWN_FORMAT_RULE).toContain('[Figure : …] doit être reprise telle quelle');
  });
});
