import { describe, expect, it } from 'vitest';
import { MARKDOWN_FORMAT_RULE, checkMarkdown, hasWrappedMarkdownFence, unwrapMarkdownFence } from '../src/lib/cours/checks';
import { buildKhollePrompt } from '../src/lib/cours/kholle';
import { extractCoursToc, renderMarkdownPreview } from '../src/lib/cours/preview';
import { buildPdfLayoutPrompt, buildRepairPrompt, quickCleanCoursMarkdown } from '../src/lib/cours/repair';
import { transcriptionPrompt } from '../src/lib/cours/transcribe';
import { buildWikipediaLinkPrompt } from '../src/lib/cours/wikipedia';

const COURS = '# Cristallographie\n\n## 2) Chlorure de sodium\n\nIon $\\text{Cl}^-$ et compacité :\n\n$$\n\\begin{aligned}\nC &= \\frac{4\\pi}{3a^3} \\\\\n&= 0{,}74\n\\end{aligned}\n$$';

describe('déballage des fences englobantes de cours', () => {
  it('déballe une fence après le marqueur de page', () => {
    const md = `<!-- page 3 -->\n\`\`\`markdown\n${COURS}\n\`\`\``;
    expect(unwrapMarkdownFence(md)).toBe(`<!-- page 3 -->\n${COURS}`);
  });

  it('déballe une fence avec préambule « Voici… » et le retire', () => {
    const md = `Voici la transcription du cours :\n\n\`\`\`markdown\n${COURS}\n\`\`\``;
    expect(unwrapMarkdownFence(md)).toBe(COURS);
  });

  it('déballe les langages latex/tex/text et sans langage', () => {
    for (const lang of ['latex', 'tex', 'text', 'md', '']) {
      const md = `\`\`\`${lang}\n${COURS}\n\`\`\``;
      expect(unwrapMarkdownFence(md)).toBe(COURS);
    }
  });

  it('préserve les fences svg/circuit/code, y compris dans un cours déballé', () => {
    const svg = '```svg\n<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>\n```';
    expect(unwrapMarkdownFence(svg)).toBe(svg);
    const code = '```python\n# commentaire avec $x$\nprint(1)\n```';
    expect(unwrapMarkdownFence(code)).toBe(code);
    const wrapped = `\`\`\`markdown\n${COURS}\n\n${svg}\n\nSuite $y$.\n\`\`\``;
    expect(unwrapMarkdownFence(wrapped)).toBe(`${COURS}\n\n${svg}\n\nSuite $y$.`);
  });

  it('ne déballe pas un vrai bloc de code sans titre ni formule', () => {
    const md = '```markdown\njuste un exemple\nsans structure\n```';
    expect(unwrapMarkdownFence(md)).toBe(md);
    expect(hasWrappedMarkdownFence(md)).toBe(false);
  });

  it('checkMarkdown signale un cours fencé au lieu de le masquer', () => {
    const problems = checkMarkdown(`\`\`\`markdown\n${COURS}\n\`\`\``);
    expect(problems.some((p) => p.message.includes('enveloppé dans une balise de code'))).toBe(true);
    expect(checkMarkdown(COURS).some((p) => p.message.includes('enveloppé'))).toBe(false);
  });

  it('quickCleanCoursMarkdown répare un cours déjà stocké fencé', () => {
    const cleaned = quickCleanCoursMarkdown(`\`\`\`markdown\n${COURS}\n\`\`\``, 'Cristallographie');
    expect(cleaned).not.toContain('```markdown');
    expect(cleaned).toContain('## 2) Chlorure de sodium');
    expect(cleaned).toContain('$\\text{Cl}^-$');
  });

  it('le renderer rend un cours fencé comme Markdown, pas en <pre> brut', () => {
    const host = document.createElement('div');
    renderMarkdownPreview(host, `\`\`\`markdown\n${COURS}\n\`\`\``, { interactiveFigures: false });
    expect(host.querySelector('h1')?.textContent).toContain('Cristallographie');
    expect(host.querySelector('h2')?.textContent).toContain('Chlorure de sodium');
    expect(host.querySelector('pre')).toBeNull();
    expect(host.querySelector('.katex')).not.toBeNull();
    expect(host.textContent).not.toContain('## 2)');
  });

  it('rend et indexe un titre indenté', () => {
    const md = '# Titre\n\n   ## Partie indentée\n\nTexte $x$.';
    const host = document.createElement('div');
    renderMarkdownPreview(host, md, { interactiveFigures: false });
    expect(host.querySelector('h2')?.textContent).toContain('Partie indentée');
    expect(extractCoursToc(md).map((e) => e.title)).toEqual(['Titre', 'Partie indentée']);
  });

  it('la consigne de format strict est injectée dans tous les prompts de cours', () => {
    const prompts = [
      transcriptionPrompt({ index: 0, fromPage: 1, toPage: 1, data: new Uint8Array([1]) }),
      buildRepairPrompt({ md: COURS }),
      buildPdfLayoutPrompt({ md: COURS }),
      buildWikipediaLinkPrompt({ md: COURS }),
      buildKhollePrompt({ matiere: 'physique', titre: 'Optique', textInput: 'Questions' }),
    ];
    for (const p of prompts) {
      expect(p).toContain(MARKDOWN_FORMAT_RULE);
      expect(p).toContain('sans aucune balise de code englobante');
    }
  });
});
