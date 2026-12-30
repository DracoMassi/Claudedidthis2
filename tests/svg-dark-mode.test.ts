// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { buildDualFigureEl, buildFigureEl } from '../src/lib/cours/figureSvg';
import { annotateSvgDarkTone, parseSvgColor } from '../src/lib/cours/svgDarkMode';

describe('svgDarkMode', () => {
  it('parse les formats de couleurs SVG courants', () => {
    expect(parseSvgColor('#000')).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    expect(parseSvgColor('#1f2937')).toEqual({ r: 31, g: 41, b: 55, a: 1 });
    expect(parseSvgColor('rgb(34, 34, 34)')).toEqual({ r: 34, g: 34, b: 34, a: 1 });
    expect(parseSvgColor('rgba(10, 20, 30, 0.5)')).toEqual({ r: 10, g: 20, b: 30, a: 0.5 });
    expect(parseSvgColor('black')).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    expect(parseSvgColor('white')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseSvgColor('none')).toBeNull();
    expect(parseSvgColor('url(#grad)')).toBeNull();
    expect(parseSvgColor('currentColor')).toBeNull();
  });

  it('annote les textes sans fill, les gris sombres, le style inline et les traits fins sans muter la source', () => {
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200">
        <rect x="0" y="0" width="400" height="200" fill="#ffffff" stroke="#e2e8f0" />
        <circle cx="100" cy="100" r="60" fill="none" stroke="#1f2937" stroke-dasharray="4 4" />
        <circle cx="100" cy="100" r="4" />
        <text x="100" y="88" text-anchor="middle">Noyau</text>
        <text x="200" y="60" fill="#2c3e50">Taille de l'atome : 10⁻¹⁰ m</text>
        <text x="200" y="90" style="fill: #18181b; font-size: 12px;">Taille noyau : 10⁻¹⁵ m</text>
        <text x="200" y="120" fill="#4b5563" stroke="#ffffff">Légende avec halo</text>
      </svg>
    `;
    const fig = buildFigureEl(svg, 'Schéma classique de l’atome');
    const root = fig.querySelector('svg')!;
    const rect = root.querySelector('rect')!;
    const [cloud, dot] = [...root.querySelectorAll('circle')];
    const [tNoyau, tAtome, tTaille, tHalo] = [...root.querySelectorAll('text')];

    expect(rect.getAttribute('data-seq-fill')).toBe('paper');
    expect(rect.getAttribute('data-seq-stroke')).toBe('hair');
    expect(rect.getAttribute('fill')).toBe('#ffffff');

    expect(cloud.getAttribute('data-seq-fill')).toBeNull();
    expect(cloud.getAttribute('data-seq-stroke')).toBe('ink');

    expect(dot.getAttribute('data-seq-fill')).toBe('ink');

    expect(tNoyau.getAttribute('data-seq-fill')).toBe('ink');
    expect(tNoyau.getAttribute('data-seq-text-halo')).toBeNull();

    expect(tAtome.getAttribute('data-seq-fill')).toBe('ink');
    expect(tAtome.getAttribute('fill')).toBe('#2c3e50');
    expect(tAtome.getAttribute('data-seq-text-halo')).toBeNull();

    expect(tTaille.getAttribute('data-seq-fill')).toBe('ink');
    expect(tTaille.getAttribute('style')).toContain('#18181b');

    expect(tHalo.getAttribute('data-seq-fill')).toBe('muted');
    expect(tHalo.getAttribute('stroke')).toBeNull();
    expect(tHalo.getAttribute('data-seq-stroke')).toBeNull();
    expect(tHalo.getAttribute('data-seq-text-halo')).toBeNull();
  });

  it('retire les contours textuels et convertit le LaTeX brut en Unicode dans les labels SVG', () => {
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 120">
        <text x="20" y="30" fill="#ffffff" stroke="#000000" stroke-width="3" paint-order="stroke">δ+</text>
        <text x="20" y="60">Ø \\simeq 200\\text{ nm} \\implies E_K(r) = -\\dfrac{k_K}{r^6}</text>
        <text x="20" y="90">$E_K(r) = -\\dfrac{k_K}{r^6}$</text>
      </svg>
    `;
    const fig = buildFigureEl(svg, 'Test nettoyage');
    const [tCharge, tLine, tFormula] = [...fig.querySelectorAll('text')];
    expect(tCharge.getAttribute('stroke')).toBeNull();
    expect(tCharge.getAttribute('stroke-width')).toBeNull();
    expect(tCharge.getAttribute('paint-order')).toBeNull();
    expect(tLine.textContent).toBe('Ø ≈ 200 nm ⇒ Eₖ(r) = -kₖ/r⁶');
    expect(tFormula.textContent).toBe('Eₖ(r) = -kₖ/r⁶');
  });

  it('préserve la teinte des couleurs chromatiques sombres et ignore seq-graph / seq-smiles / seq-chrono / clipPath', () => {
    const host = document.createElement('div');
    host.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <defs><clipPath id="c"><rect width="50" height="50" fill="#000" /></clipPath></defs>
        <path d="M0 0 L50 50" stroke="#1d4ed8" fill="none" />
        <text x="10" y="20" fill="#991b1b">Force</text>
        <text x="10" y="40" fill="#15803d">Réaction</text>
      </svg>
      <svg class="seq-graph" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><text>x</text></svg>
      <svg class="seq-smiles" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><text>O</text></svg>
      <svg class="seq-chrono" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><text>clk</text></svg>
    `;
    annotateSvgDarkTone(host);

    const [generic, graph, smiles, chrono] = [...host.querySelectorAll('svg')];
    expect(generic.querySelector('clipPath rect')?.getAttribute('data-seq-fill')).toBeNull();
    expect(generic.querySelector('path')?.getAttribute('data-seq-stroke')).toBe('tone-blue');
    const [tRed, tGreen] = [...generic.querySelectorAll('text')];
    expect(tRed.getAttribute('data-seq-fill')).toBe('tone-red');
    expect(tGreen.getAttribute('data-seq-fill')).toBe('tone-green');

    expect(graph.querySelector('text')?.getAttribute('data-seq-fill')).toBeNull();
    expect(smiles.querySelector('text')?.getAttribute('data-seq-fill')).toBeNull();
    expect(chrono.querySelector('text')?.getAttribute('data-seq-fill')).toBeNull();
  });

  it('annote aussi les SVG affichés dans buildDualFigureEl', () => {
    const fig = buildDualFigureEl(
      {
        active: 'svg',
        caption: 'Atome',
        svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><text x="60" y="40">Noyau</text></svg>',
      },
      0,
    );
    expect(fig.querySelector('text')?.getAttribute('data-seq-fill')).toBe('ink');
  });

  it('ne double-annote pas un texte héritant déjà d’un fill posé sur un groupe parent', () => {
    const host = document.createElement('div');
    host.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <g fill="#222222">
          <text x="10" y="20">Hérité</text>
          <text x="10" y="40" fill="#dc2626">Surchargé</text>
        </g>
      </svg>
    `;
    annotateSvgDarkTone(host);
    const g = host.querySelector('g')!;
    const [tInh, tOver] = [...host.querySelectorAll('text')];
    expect(g.getAttribute('data-seq-fill')).toBe('ink');
    expect(tInh.getAttribute('data-seq-fill')).toBeNull();
    expect(tOver.getAttribute('data-seq-fill')).toBe('tone-red');
  });
});
