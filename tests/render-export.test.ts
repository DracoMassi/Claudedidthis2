import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const domToBlob = vi.fn(async () => new Blob([new Uint8Array(20000)], { type: 'image/png' }));
vi.mock('modern-screenshot', () => ({ domToBlob: (...a: unknown[]) => (domToBlob as (...x: unknown[]) => unknown)(...a) }));

import { AuthError } from '../src/lib/errors';
import { buildPdfFromPngs, isBlankPixels, pageSizePt, verifyPdf } from '../src/lib/export/pdfBuild';
import { MAX_PIXELS, exportPng, isLikelyBlank, pickScale } from '../src/lib/export/png';
import { FORMATS } from '../src/lib/render/formats';
import { parseProfileJson, resolveLayout, sanitizeLogoDataUrl } from '../src/lib/render/layout';
import { DEFAULT_PALETTE, PRESETS, applyPalette, normalizeHex, paletteWarnings, resolvePalette } from '../src/lib/render/palette';
import { checkOverflow, renderFiche } from '../src/lib/render/renderFiche';
import { renderRich } from '../src/lib/render/rich';
import { sanitizeSvg } from '../src/lib/render/sanitizeSvg';
import { DEFAULT_STYLE } from '../src/lib/render/style';
import { ensureFontsReady, preloadBundledFonts, trackFontLoad } from '../src/lib/render/fontsReady';
import { buildPrompt } from '../src/lib/generate/context';
import { generateFiche } from '../src/lib/generate/loop';
import { MAX_FICHE_TITRE_CHARS, estimateTitleFitScale } from '../src/lib/render/titleFit';
import { POLICES_INTEGREES, fontStack, pct, resolveTypo, typoVars } from '../src/lib/render/typo';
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
    const escapedErrs: string[] = [];
    const frag = renderRich('Prix : 5 \\$ ou 10 \\$, puis $x^2$.', escapedErrs);
    expect(escapedErrs).toEqual([]);
    expect(frag.textContent).toContain('Prix : 5 $ ou 10 $, puis');
    const bad: string[] = [];
    renderRich('$\\commandeinconnue{x}$', bad);
    expect(bad.join(' ')).toContain('Undefined control sequence');
  });

  it('sanitizeSvg retire script, foreignObject, SMIL animate, CSS url(), liens externes et attributs on* obfusqués', () => {
    const out = sanitizeSvg(
      "<svg xmlns='http://www.w3.org/2000/svg' onload='x()'><script>alert(1)</script><foreignObject><div/></foreignObject><animate attributeName='href' to='javascript:alert(1)'/><set attributeName='onmouseover' to='alert(1)'/><a href='java&#x09;script:alert(1)'><text>x</text></a><use href='https://evil.example/a.svg#x'/><use href='#local-def'/><image href='https://evil.example/track.png'/><circle cx='5' cy='5' r='4' style='fill:url(javascript:alert(1))' onclick='y()'/></svg>",
    );
    expect(out).not.toMatch(/script|foreignObject|animate|set\b|onload|onclick|javascript:|evil\.example|url\(/i);
    expect(out).toContain('#local-def');
    expect(out).toContain('circle');
  });

  it('sanitizeLogoDataUrl et parseProfileJson assainissent SVG, data URLs et couleurs importées', () => {
    const evilSvgB64 = btoa('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><circle cx="4" cy="4" r="2"/></svg>');
    const cleanedB64 = sanitizeLogoDataUrl(`data:image/svg+xml;base64,${evilSvgB64}`);
    expect(cleanedB64).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
    expect(decodeURIComponent(cleanedB64)).not.toContain('script');
    expect(decodeURIComponent(cleanedB64)).toContain('circle');

    const utf8Logo = sanitizeLogoDataUrl('data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3Crect%20width%3D%224%22%20height%3D%224%22%2F%3E%3C%2Fsvg%3E');
    expect(utf8Logo).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
    expect(resolveLayout({ logoImageDataUrl: utf8Logo }).logoImageDataUrl).toBe(utf8Logo);
    expect(sanitizeLogoDataUrl('javascript:alert(1)')).toBe('');

    const prof = parseProfileJson(
      JSON.stringify({
        name: 'Test',
        couleurs: { preset: 'perso', custom: { titre: 'red;position:fixed', sousTitre: '#123', logo: '#000' } },
        polices: { titre: 'Georgia', section: 'Arial', corps: 'Inter' },
        tailles: { global: 999, titre: 100, section: 100, corps: 100 },
        layout: { logoMode: 'image', logoImageDataUrl: 'javascript:alert(1)' },
      }),
    );
    expect(prof).not.toBeNull();
    expect(prof!.couleurs.custom.titre).toBe(DEFAULT_PALETTE.titre);
    expect(prof!.couleurs.custom.sousTitre).toBe('#112233');
    expect(prof!.tailles.global).toBe(150);
    expect(prof!.layout.logoImageDataUrl).toBe('');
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
    expect(PRESETS.filter((p) => p.id !== 'philo').every((p) => paletteWarnings(p.palette).length === 0)).toBe(true);
    expect(paletteWarnings({ titre: '#FFFF99', sousTitre: '#000000', logo: '#FFFFFF' })).toHaveLength(1);

    const root = document.createElement('div');
    renderFiche(root, simpleFiche, PRESETS[1].palette);
    expect(root.style.getPropertyValue('--f-rouge')).toBe('#0E63CC');
    expect(root.style.getPropertyValue('--f-rouge-fonce')).toBe('#0E63CC');
    renderFiche(root, simpleFiche);
    expect(root.style.getPropertyValue('--f-rouge')).toBe(DEFAULT_PALETTE.titre);
    applyPalette(root, PRESETS[2].palette);
    expect(root.style.getPropertyValue('--f-rose')).toBe('#3C6C5A');
  });
});

describe('polices, tailles et aperçu à l’échelle', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('tailles bornées, polices assainies, variables posées sur la racine de la fiche, CSS paramétré', () => {
    expect([pct(40), pct(500), pct('abc'), pct(115.4)]).toEqual([70, 150, 100, 115]);
    expect(fontStack('corps', 'Ma "police"; color:red')).toBe('"Ma police color:red", Inter, "Helvetica Neue", Arial, sans-serif');
    expect(fontStack('titre', '')).toBe('Georgia, serif');
    const { polices, tailles } = resolveTypo({ titre: 'Georgia' }, { global: 115, titre: 90 });
    expect(typoVars(polices, tailles)).toMatchObject({ '--f-font-titre': '"Georgia", Georgia, serif', '--f-font-section': expect.stringContaining('Melbourne'), '--f-font-corps': expect.stringContaining('Melbourne'), '--f-k': '1.15', '--f-k-titre': '0.9', '--f-k-corps': '1' });
    const root = document.createElement('div');
    renderFiche(root, simpleFiche, { ...DEFAULT_STYLE, polices, tailles });
    expect(root.style.getPropertyValue('--f-k')).toBe('1.15');
    expect(root.style.getPropertyValue('--f-font-titre')).toContain('Georgia');
    const css = readFileSync('src/theme/theme.css', 'utf8');
    expect(css).toMatch(/\[data-fiche\] \.fiche-titre[^\n]*calc\(74px \* var\(--f-k, 1\) \* var\(--f-k-titre, 1\) \* var\(--f-titre-fit, 1\)\)/);
    expect(css).toContain('white-space: nowrap');
    expect(css).toContain('var(--f-font-titre, var(--font-titre))');
  });

  it('rend les formules avec grandeurs/unités à droite, les blocs comparaison et les tableaux', () => {
    const fiche = {
      ...simpleFiche,
      pages: [
        {
          blocks: [
            {
              type: 'formule',
              latex: 'E = \\frac{U}{d}',
              grandeurs: [
                { symbole: '$E$', nom: 'champ électrique', unite: 'V·m⁻¹' },
                { symbole: '$U$', nom: 'tension', unite: 'V' },
                { symbole: '$d$', nom: 'distance', unite: 'm' },
              ],
            },
            {
              type: 'comparaison',
              titre: 'Charge et décharge',
              colonnes: [
                { titre: 'Charge', points: ['$u_C(t) = E(1 - e^{-t/\\tau})$'] },
                { titre: 'Décharge', points: ['$u_C(t) = E e^{-t/\\tau}$'] },
              ],
            },
            {
              type: 'tableau',
              titre: 'Primitives usuelles',
              entetes: ['Fonction', 'Primitive'],
              lignes: [['$x^n$', '$\\frac{x^{n+1}}{n+1}$']],
              legende: 'Sur tout intervalle adapté ($n \\neq -1$).',
            },
          ],
        },
      ],
    };
    const root = document.createElement('div');
    renderFiche(root, fiche);
    expect(root.querySelector('.formule-avec-grandeurs .formule-grandeurs')?.textContent).toContain('V·m⁻¹');
    expect(root.querySelectorAll('.comparaison-col')).toHaveLength(2);
    expect(root.querySelector('.tableau-ref thead')?.textContent).toContain('Primitive');
    expect(root.querySelector('.tableau-ref tbody')?.textContent).toContain('x');
    expect(root.querySelector('.bloc-tableau .legende')?.textContent).toContain('intervalle');
  });

  it('contraint la longueur du titre à la génération et réduit sa taille pour tenir sur une ligne', async () => {
    expect(estimateTitleFitScale('Suites')).toBe(1);
    expect(estimateTitleFitScale('Théorème des valeurs intermédiaires')).toBeLessThan(1);
    expect(estimateTitleFitScale('Liberté et responsabilité', true)).toBeLessThan(
      estimateTitleFitScale('Liberté et responsabilité', false),
    );

    const root = document.createElement('div');
    renderFiche(root, {
      ...simpleFiche,
      meta: { ...simpleFiche.meta, titre: 'Un titre volontairement très long pour tester le rétrécissement automatique' },
    });
    const fitVal = Number(root.querySelector<HTMLElement>('.fiche-titre')?.style.getPropertyValue('--f-titre-fit'));
    expect(fitVal).toBeGreaterThanOrEqual(0.42);
    expect(fitVal).toBeLessThan(0.75);

    const brief = { id: 'b', matiere: 'maths' as const, niveau: 'mpsi' as const, chapitre: 'C', sujet: 'S' };
    const p = buildPrompt({
      charte: 'C',
      schema: { properties: { meta: { properties: { titre: { type: 'string', maxLength: 80 } } } } },
      examples: [],
      sections: [],
      brief,
    });
    expect(p.system).toContain(`${MAX_FICHE_TITRE_CHARS} caractères MAXIMUM`);
    expect(p.system).toContain(`"maxLength":${MAX_FICHE_TITRE_CHARS}`);

    let call = 0;
    const tooLong = JSON.stringify({
      ...simpleFiche,
      meta: { ...simpleFiche.meta, titre: 'A'.repeat(MAX_FICHE_TITRE_CHARS + 12) },
    });
    const fixed = JSON.stringify({
      ...simpleFiche,
      meta: { ...simpleFiche.meta, titre: 'Continuité sur un segment' },
    });
    const llm = vi.fn(async () => (++call === 1 ? tooLong : fixed));
    const res = await generateFiche(brief, p, {
      llm,
      validate: () => [],
      lint: () => [],
      render: () => ({ katexErrors: [], overflow: [] }),
    });
    expect(res.ok).toBe(true);
    expect(res.tours).toBe(2);
    expect(llm.mock.calls[1][0].at(-1)?.text).toContain('titre trop long');
    expect(res.fiche?.meta.titre).toBe('Continuité sur un segment');
  });

  it('polices intégrées, alias Variable et ensureFontsReady attendent le chargement complet', async () => {
    expect(POLICES_INTEGREES).toEqual(['Andaluz', 'Melbourne', 'IBM Plex Sans', 'Source Serif 4', 'Inter', 'JetBrains Mono']);
    expect(fontStack('corps', 'Inter')).toContain('"Inter Variable"');
    expect(fontStack('titre', 'Source Serif 4')).toContain('"Source Serif 4 Variable"');
    expect(fontStack('corps', 'JetBrains Mono')).toContain('"JetBrains Mono Variable"');
    expect(fontStack('titre', 'Andaluz')).toContain('"Source Serif 4 Variable"');
    expect(fontStack('section', 'Melbourne')).toContain('"IBM Plex Sans"');

    const load = vi.fn(async () => []);
    Object.defineProperty(document, 'fonts', { configurable: true, value: { load, ready: Promise.resolve() } });
    preloadBundledFonts();
    expect(load).toHaveBeenCalled();

    let pendingResolved = false;
    trackFontLoad(new Promise<void>((resolve) => setTimeout(() => { pendingResolved = true; resolve(); }, 15)));
    await ensureFontsReady(500);
    expect(pendingResolved).toBe(true);
  });

  it('syncRemoteFontsNow charge les polices locales IndexedDB et les conserve dans les sauvegardes', async () => {
    localStorage.clear();
    const { openDb } = await import('../src/lib/storage/db');
    const { REMOTE_FONTS_KEY, loadCustomFonts, saveRemoteFontCache } = await import('../src/lib/storage/fontsDb');
    const { initFontLoader, resetFontSyncStateForTest } = await import('../src/lib/storage/fontSync');
    const { createBackup, restoreBackup } = await import('../src/lib/storage/backup');
    const { getAvailableFonts, setAvailableFonts } = await import('../src/lib/render/typo');

    resetFontSyncStateForTest();
    setAvailableFonts([]);
    const db = await openDb();
    const added: string[] = [];
    class FakeFace { family: string; status = 'loaded'; constructor(f: string) { this.family = f; } async load() { return this; } }
    vi.stubGlobal('FontFace', FakeFace);
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: {
        add: (f: FakeFace) => added.push(f.family),
        load: vi.fn(async () => []),
        ready: Promise.resolve(),
      },
    });

    // Préserve les polices déjà en cache lors d'une mise à jour partielle
    await saveRemoteFontCache(db, [{ path: 'fonts/Custom.ttf', family: 'Custom', weight: '400', style: 'normal', data: new ArrayBuffer(4) }]);
    await saveRemoteFontCache(db, [
      { path: 'fonts/Andaluz-Regular.otf', family: 'Andaluz', weight: '400', style: 'normal', data: new ArrayBuffer(4) },
      { path: 'fonts/melbourne.ttf', family: 'Melbourne', weight: '400', style: 'normal', data: new ArrayBuffer(4) },
    ]);
    const cached = (await db.get(REMOTE_FONTS_KEY)) as { family: string }[];
    expect(cached.map((c) => c.family).sort()).toEqual(['Andaluz', 'Custom', 'Melbourne']);

    const stop = initFontLoader(Promise.resolve(db));
    await ensureFontsReady(800);
    stop();

    expect(getAvailableFonts()).toEqual(expect.arrayContaining(['Andaluz', 'Melbourne']));
    expect(added).toEqual(expect.arrayContaining(['Andaluz', 'Melbourne']));

    // Vérifie que la sauvegarde emporte bien Andaluz & Melbourne vers un autre appareil
    const bundle = await createBackup(db);
    expect(bundle.remoteFonts?.some((f) => f.family === 'Andaluz')).toBe(true);
    expect(bundle.remoteFonts?.some((f) => f.family === 'Melbourne')).toBe(true);

    setAvailableFonts([]);
    const db2 = await openDb();
    const res = await restoreBackup(db2, JSON.stringify(bundle));
    expect(res.fonts).toBeGreaterThanOrEqual(2);
    expect(await loadCustomFonts(db2)).toEqual(expect.arrayContaining(['Andaluz', 'Melbourne']));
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
