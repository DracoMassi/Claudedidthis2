import { describe, expect, it } from 'vitest';
import { compile, ExprError } from '../src/lib/graph/expr';
import { defaultParamValues, getValidParams, graphProblems, graphToSvg, type Graphe } from '../src/lib/graph/plot';
import { renderCodeFigure } from '../src/lib/cours/figureSvg';
import { renderMarkdownPreview } from '../src/lib/cours/preview';

const oscillator: Graphe = {
  type: 'graphe',
  legende: 'Oscillateur amorti',
  axes: { x: { min: 0, max: 10, label: 't' }, y: { min: -1.2, max: 1.2, label: 'u(t)' }, grille: true },
  parametres: [
    { nom: 'Q', label: 'Q', min: 0.3, max: 5, pas: 0.1, valeur: 1.2 },
    { nom: 'w', label: 'ω₀', min: 1, max: 4, pas: 0.1, valeur: 2 },
  ],
  courbes: [
    { expr: 'exp(-w*x/(2*Q))*cos(w*x)', label: 'u(t)', style: 'plein' },
  ],
};

describe('graphes interactifs & animation par paramètres', () => {
  it('compile accepte des paramètres vivants sans recompilation et protège x/constantes/fonctions', () => {
    const params: Record<string, number> = { a: 2, b: 1 };
    const f = compile('a*x + b', params);
    expect(f(3)).toBe(7);

    params.a = 5;
    params.b = -2;
    expect(f(3)).toBe(13);

    expect(() => compile('a*x + c', params)).toThrow(ExprError);
    expect(() => compile('sin(x)', { sin: 2 })).not.toThrow();
    expect(compile('sin(pi/2)', { sin: 2, pi: 0 })(0)).toBeCloseTo(1);
  });

  it('valide les paramètres dans graphProblems et calcule les valeurs par défaut bornées', () => {
    expect(graphProblems(oscillator)).toEqual([]);
    expect(defaultParamValues(oscillator)).toEqual({ Q: 1.2, w: 2 });
    expect(defaultParamValues({
      ...oscillator,
      parametres: [{ nom: 'a', min: 0, max: 4, valeur: 10 }, { nom: 'b', min: 2, max: 6 }],
    })).toEqual({ a: 4, b: 4 });

    const invalid = graphProblems({
      ...oscillator,
      parametres: [
        { nom: 'x', min: 0, max: 1 },
        { nom: 'a', min: 5, max: 2 },
        { nom: 'a', min: 0, max: 1 },
        { nom: 'b', min: 0, max: 1, pas: 0 },
      ],
    });
    expect(invalid.join(' | ')).toMatch(/nom réservé « x »/);
    expect(invalid.join(' | ')).toMatch(/« min » doit être inférieur/);
    expect(invalid.join(' | ')).toMatch(/nom en double « a »/);
    expect(invalid.join(' | ')).toMatch(/strictement positif/);
    expect(getValidParams({ ...oscillator, parametres: [{ nom: 'x', min: 0, max: 1 }, { nom: 'k', min: 0, max: 2 }] }))
      .toHaveLength(1);
  });

  it('graphToSvg produit des tracés distincts selon les valeurs des paramètres', () => {
    const svg1 = graphToSvg(oscillator, undefined, { Q: 0.5, w: 1.5 });
    const svg2 = graphToSvg(oscillator, undefined, { Q: 4.5, w: 3.5 });
    expect(svg1).not.toBe(svg2);
    expect(svg1).toContain('class="seq-graph"');
  });

  it('renderCodeFigure affiche curseurs + Animer/Pause + Réinitialiser, met à jour le SVG, et les masque en mode PDF', () => {
    const raw = JSON.stringify(oscillator);
    const fig = renderCodeFigure('graphe', raw, { interactiveGraphs: true });
    expect(fig).not.toBeNull();
    const bar = fig!.querySelector('.md-graph-anim-bar');
    expect(bar).not.toBeNull();

    const sliders = bar!.querySelectorAll<HTMLInputElement>('input[type="range"]');
    expect(sliders).toHaveLength(2);
    const outputs = bar!.querySelectorAll<HTMLOutputElement>('.md-graph-param-val');
    expect(outputs[0].textContent).toBe('1,2');
    expect(outputs[1].textContent).toBe('2');

    const svgBefore = fig!.querySelector('.md-figure-canvas svg')?.innerHTML;
    sliders[0].value = '4';
    sliders[0].dispatchEvent(new Event('input', { bubbles: true }));
    expect(outputs[0].textContent).toBe('4');
    const svgAfter = fig!.querySelector('.md-figure-canvas svg')?.innerHTML;
    expect(svgAfter).not.toBe(svgBefore);

    const resetBtn = bar!.querySelector<HTMLButtonElement>('.md-graph-anim-reset');
    resetBtn!.click();
    expect(outputs[0].textContent).toBe('1,2');
    expect(sliders[0].value).toBe('1.2');

    const playBtn = bar!.querySelector<HTMLButtonElement>('.md-graph-anim-play');
    expect(playBtn!.getAttribute('aria-pressed')).toBe('false');
    playBtn!.click();
    expect(playBtn!.getAttribute('aria-pressed')).toBe('true');
    expect(playBtn!.textContent).toContain('Pause');
    playBtn!.click();
    expect(playBtn!.getAttribute('aria-pressed')).toBe('false');

    // Mode non interactif (PDF / impression) : aucune barre de contrôle
    const pdfFig = renderCodeFigure('graphe', raw, { interactive: false, interactiveGraphs: false });
    expect(pdfFig).not.toBeNull();
    expect(pdfFig!.querySelector('.md-graph-anim-bar')).toBeNull();
  });

  it('renderMarkdownPreview active les curseurs dans le lecteur standard (Bibliothèque) et les coupe si interactiveFigures=false', () => {
    const md = `# Test\n\n\`\`\`graphe\n${JSON.stringify(oscillator)}\n\`\`\`\n`;
    const readerHost = document.createElement('div');
    renderMarkdownPreview(readerHost, md, { hidePageMarkers: true });
    expect(readerHost.querySelector('.md-graph-anim-bar')).not.toBeNull();

    const pdfHost = document.createElement('div');
    renderMarkdownPreview(pdfHost, md, { hidePageMarkers: true, interactiveFigures: false });
    expect(pdfHost.querySelector('.md-graph-anim-bar')).toBeNull();
    expect(pdfHost.querySelector('svg.seq-graph')).not.toBeNull();
  });

  it('le cours d’exemple (STARTER_COURS_MD) embarque un graphe animé valide du TVI', async () => {
    const { STARTER_COURS_MD } = await import('../src/lib/storage/corpus');
    const host = document.createElement('div');
    renderMarkdownPreview(host, STARTER_COURS_MD, { hidePageMarkers: true });
    expect(host.querySelector('.md-graph-anim-bar')).not.toBeNull();
    expect(host.querySelector('svg.seq-graph')).not.toBeNull();
    expect(host.textContent).not.toContain('Graphe invalide');
  });
});
