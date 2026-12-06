import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const domToBlob = vi.fn(async () => new Blob([new Uint8Array(20000)], { type: 'image/png' }));
vi.mock('modern-screenshot', () => ({ domToBlob: (...a: unknown[]) => (domToBlob as (...x: unknown[]) => unknown)(...a) }));

import { AuthError } from '../src/lib/errors';
import { buildPdfFromPngs, isBlankPixels, pageSizePt, verifyPdf } from '../src/lib/export/pdfBuild';
import { MAX_PIXELS, exportPng, isLikelyBlank, pickScale } from '../src/lib/export/png';
import { loadFonts, parseFontFile } from '../src/lib/github/fonts';
import { FORMATS } from '../src/lib/render/formats';
import { DEFAULT_PALETTE, PRESETS, applyPalette, normalizeHex, paletteWarnings, resolvePalette } from '../src/lib/render/palette';
import { checkOverflow, renderFiche } from '../src/lib/render/renderFiche';
import { renderRich } from '../src/lib/render/rich';
import { sanitizeSvg } from '../src/lib/render/sanitizeSvg';
import { DEFAULT_STYLE } from '../src/lib/render/style';
import { fontStack, pct, resolveTypo, typoVars } from '../src/lib/render/typo';
import type { Fiche } from '../src/lib/types';
import { fitScale } from '../src/ui/FitPreview';

const v11: Fiche = JSON.parse(readFileSync('tests/fixtures/fiche-v11.json', 'utf8'));
const v10: Fiche = JSON.parse(readFileSync('tests/fixtures/fiche-v10.json', 'utf8'));
const simpleFiche: Fiche = { schema_version: '1.1', meta: { titre: 'T', matiere: 'maths', niveau: 'mpsi', chapitre: 'C', statut: 'verifie' }, pages: [{ blocks: [] }] };
const withBlocks = (blocks: Fiche['pages'][0]['blocks']): Fiche => ({ ...v10, pages: [{ blocks }] });
const render = (f: Fiche) => {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const r = renderFiche(root, f);
  return { root, ...r };
};

describe('renderRich, sanitizeSvg, renderFiche, checkOverflow & formats', () => {
  it('renderRich rend toutes les macros de la charte sans erreur KaTeX et signale une commande inconnue', () => {
    const errors: string[] = [];
    renderRich('$\\dd x$ $\\e^{x}$ $\\R$ $\\inte{1}{n}$ $\\abs{x}$ $\\card(E)$ $\\i$ $\\eps$', errors);
    expect(errors).toEqual([]);
    const bad: string[] = [];
    renderRich('$\\commandeinconnue{x}$', bad);
    expect(bad.join(' ')).toContain('Undefined control sequence');
  });

  it('sanitizeSvg retire script, foreignObject et attributs on*', () => {
    const out = sanitizeSvg(
      "<svg xmlns='http://www.w3.org/2000/svg' onload='x()'><script>alert(1)</script><foreignObject><div/></foreignObject><circle cx='5' cy='5' r='4' onclick='y()'/></svg>",
    );
    expect(out).not.toMatch(/script|foreignObject|onload|onclick/i);
    expect(out).toContain('circle');
  });

  it('renderFiche rend v1.0/v1.1, remonte les erreurs KaTeX, pose les dimensions et gère checkOverflow', () => {
    const { root, katexErrors } = render(v10);
    expect(katexErrors).toEqual([]);
    expect(root.hasAttribute('data-fiche')).toBe(true);
    const page = root.querySelector('.fiche-page') as HTMLElement;
    expect(page.style.width).toBe(`${FORMATS.fiche.width}px`);
    expect(page.style.height).toBe(`${FORMATS.fiche.height}px`);
    Object.defineProperty(page, 'scrollHeight', { value: 2000 });
    Object.defineProperty(page, 'clientHeight', { value: 1754 });
    expect(checkOverflow(root)).toEqual([1]);

    const r11 = render(v11);
    expect(r11.root.textContent).toContain('Linéarité');
    expect(r11.root.textContent).toContain('Positivité');
    expect(r11.root.querySelector('svg circle')).not.toBeNull();

    const err = render(withBlocks([{ type: 'definition', terme: 'X', enonce: 'Cassé $\\commandeinconnue{x}$' }]));
    expect(err.katexErrors).toHaveLength(1);
  });

  it("FORMATS et isolation CSS de [data-fiche] dans theme.css", () => {
    expect(FORMATS.fiche).toEqual({ width: 1240, height: 1754 });
    expect(FORMATS.post).toEqual({ width: 1080, height: 1350 });
    const css = readFileSync('src/theme/theme.css', 'utf8');
    const bloc = css.match(/\[data-fiche\][^{]*\{[^}]*\}/g)?.join('\n') ?? '';
    expect(bloc.length).toBeGreaterThan(0);
    for (const v of ['--page-bg', '--card', '--text', '--accent', '--grid-line']) expect(bloc).not.toContain(`var(${v}`);
  });
});

describe('couleurs des fiches', () => {
  it('normalise, résout, vérifie le contraste et pose les variables CSS sur la racine', () => {
    expect(normalizeHex('abc')).toBe('#AABBCC');
    expect(normalizeHex(' #0a66c2 ')).toBe('#0A66C2');
    expect(normalizeHex('rouge')).toBeNull();
    expect(resolvePalette(undefined)).toEqual(DEFAULT_PALETTE);
    expect(resolvePalette({ preset: 'ocean' })).toEqual(PRESETS[1].palette);
    expect(resolvePalette({ preset: 'perso', custom: { titre: '#123', sousTitre: 'nul', logo: '#ABCDEF' } })).toEqual({
      titre: '#112233', sousTitre: DEFAULT_PALETTE.sousTitre, logo: '#ABCDEF',
    });
    expect(PRESETS.every((p) => paletteWarnings(p.palette).length === 0)).toBe(true);
    expect(paletteWarnings({ titre: '#FFFF99', sousTitre: '#000000', logo: '#FFFFFF' })).toHaveLength(1);

    const root = document.createElement('div');
    renderFiche(root, simpleFiche, PRESETS[1].palette);
    expect(root.style.getPropertyValue('--f-rouge')).toBe('#0A66C2');
    expect(root.style.getPropertyValue('--f-rouge-fonce')).toBe('#084A8F');
    renderFiche(root, simpleFiche);
    expect(root.style.getPropertyValue('--f-rouge')).toBe(DEFAULT_PALETTE.titre);
    applyPalette(root, PRESETS[2].palette);
    expect(root.style.getPropertyValue('--f-rose')).toBe('#7DB896');
  });
});

describe('polices, tailles et aperçu à l’échelle', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('tailles bornées, polices assainies, variables posées sur la racine de la fiche, CSS paramétré', () => {
    expect([pct(40), pct(500), pct('abc'), pct(115.4)]).toEqual([70, 150, 100, 115]);
    expect(fontStack('corps', 'Ma "police"; color:red')).toBe('"Ma police color:red", Inter, "Helvetica Neue", Arial, sans-serif');
    expect(fontStack('titre', '')).toBe('Georgia, serif');
    const { polices, tailles } = resolveTypo({ titre: 'Georgia' }, { global: 115, titre: 90 });
    expect(typoVars(polices, tailles)).toMatchObject({ '--f-font-titre': '"Georgia", Georgia, serif', '--f-font-section': expect.stringContaining('Melbourne'), '--f-k': '1.15', '--f-k-titre': '0.9', '--f-k-corps': '1' });
    const root = document.createElement('div');
    renderFiche(root, simpleFiche, { ...DEFAULT_STYLE, polices, tailles });
    expect(root.style.getPropertyValue('--f-k')).toBe('1.15');
    expect(root.style.getPropertyValue('--f-font-titre')).toContain('Georgia');
    const css = readFileSync('src/theme/theme.css', 'utf8');
    expect(css).toMatch(/\[data-fiche\] \.fiche-titre[^\n]*calc\(76px \* var\(--f-k, 1\) \* var\(--f-k-titre, 1\)\)/);
    expect(css).toContain('var(--f-font-titre, var(--font-titre))');
  });

  it('polices du dépôt : parseFontFile, listTree et fallback sans jeton', async () => {
    expect(parseFontFile('fonts/melbournebold.ttf')).toMatchObject({ family: 'Melbourne', weight: '700', style: 'normal' });
    expect(parseFontFile('fonts/Andaluz-Regular.otf')).toMatchObject({ family: 'Andaluz', weight: '400' });
    expect(parseFontFile('fonts/Lora-BoldItalic.woff2')).toMatchObject({ family: 'Lora', weight: '700', style: 'italic' });
    expect(parseFontFile('fonts/Source_Sans-Light.ttf')).toMatchObject({ family: 'Source Sans', weight: '300' });

    const ajoutees: string[] = [];
    class FakeFace { family: string; constructor(f: string) { this.family = f; } async load() { return this; } }
    vi.stubGlobal('FontFace', FakeFace);
    Object.defineProperty(document, 'fonts', { configurable: true, value: { add: (f: FakeFace) => ajoutees.push(f.family) } });

    const readBinary = vi.fn(async () => new ArrayBuffer(4));
    const tree = [{ path: 'fonts/Lora-Regular.ttf', type: 'blob', sha: 'a' }, { path: 'fonts/Lora-Bold.ttf', type: 'blob', sha: 'b' }, { path: 'fonts/notes.txt', type: 'blob', sha: 'c' }, { path: 'corpus/x.json', type: 'blob', sha: 'd' }];
    expect(await loadFonts({ readBinary, listTree: async () => tree } as never)).toEqual({ loaded: ['Lora'], fallback: false });
    expect(readBinary).toHaveBeenCalledTimes(2);
    expect(ajoutees).toEqual(['Lora', 'Lora']);
    expect((await loadFonts({ readBinary, listTree: async () => { throw new Error('x'); } } as never)).loaded).toEqual(['Andaluz', 'Melbourne']);

    ajoutees.length = 0;
    const okRepo = { readBinary: vi.fn(async () => new ArrayBuffer(8)) };
    const r = await loadFonts(okRepo);
    expect(r.loaded.sort()).toEqual(['Andaluz', 'Melbourne']);
    expect(r.fallback).toBe(false);
    expect(ajoutees).toHaveLength(3);
    expect(okRepo.readBinary.mock.calls.map((c) => c[0])).toEqual(['fonts/Andaluz-Regular.otf', 'fonts/melbourne.ttf', 'fonts/melbournebold.ttf']);

    ajoutees.length = 0;
    await expect(loadFonts({ readBinary: vi.fn(async () => { throw new AuthError(); }) })).resolves.toEqual({ loaded: [], fallback: true });
    expect(ajoutees).toHaveLength(0);
  });

  it('fitScale : la page entière tient dans la largeur, jamais agrandie, jamais sous 20 %', () => {
    expect(fitScale(620, 1240)).toBe(0.5);
    expect(fitScale(2000, 1240)).toBe(1);
    expect(fitScale(100, 1240)).toBe(0.2);
    expect(fitScale(0, 1240)).toBe(1);
    expect(fitScale(800, 0)).toBe(1);
  });
});

describe('export PDF et PNG', () => {
  const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
  const rgba = (n: number, f: (i: number) => [number, number, number]) => Uint8ClampedArray.from({ length: n * 4 }, (_, k) => [...f(Math.floor(k / 4)), 255][k % 4]);

  beforeEach(() => domToBlob.mockClear());

  it('vérification des pages blanches et fabrication/relecture de PDF A4', async () => {
    expect(isBlankPixels(rgba(1000, () => [255, 255, 255]))).toBe(true);
    expect(isBlankPixels([])).toBe(true);
    expect(isBlankPixels(rgba(1000, (i) => (i % 50 === 0 ? [0, 0, 0] : [255, 255, 255])))).toBe(false);

    const bytes = await buildPdfFromPngs([PNG, PNG, PNG], 'fiche');
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(3);
    expect(doc.getPage(0).getSize()).toEqual(pageSizePt('fiche'));
    expect((await verifyPdf(bytes, 3)).pages).toBe(3);

    expect((await verifyPdf(await buildPdfFromPngs([PNG], 'post'), 2)).problems.join(' ')).toContain('1 page au lieu de 2');
    expect((await verifyPdf(new Uint8Array([1, 2, 3, 4, 5, 6]), 1)).problems).toEqual(expect.arrayContaining(['En-tête PDF absent', 'Le PDF ne se relit pas']));
  });

  it('pickScale, exportPng et isLikelyBlank', async () => {
    expect(pickScale(1240, 1754)).toBe(2);
    expect(2 * 1240 * 2 * 1754).toBeLessThan(MAX_PIXELS);
    const s = pickScale(3000, 4000);
    expect(s).toBeLessThan(2);
    expect(3000 * s * (4000 * s)).toBeLessThanOrEqual(MAX_PIXELS);

    const a = document.createElement('div');
    const b = document.createElement('div');
    const blobs = await exportPng([a, b]);
    expect(blobs).toHaveLength(2);
    expect(domToBlob).toHaveBeenCalledTimes(2);
    expect(domToBlob.mock.calls[0][0]).toBe(a);
    expect(domToBlob.mock.calls[0][1]).toMatchObject({ scale: 2 });

    expect(isLikelyBlank(new Blob([new Uint8Array(500)]))).toBe(true);
    expect(isLikelyBlank(new Blob([new Uint8Array(20000)]))).toBe(false);
  });
});
