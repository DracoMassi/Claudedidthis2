import { describe, expect, it, vi } from 'vitest';
import { loadFonts, parseFontFile } from '../src/lib/github/fonts';
import { renderFiche } from '../src/lib/render/renderFiche';
import { DEFAULT_STYLE } from '../src/lib/render/style';
import { fontStack, pct, resolveTypo, typoVars } from '../src/lib/render/typo';
import type { Fiche } from '../src/lib/types';
import { fitScale } from '../src/ui/FitPreview';
import { readFileSync } from 'node:fs';

const fiche: Fiche = { schema_version: '1.1', meta: { titre: 'T', matiere: 'maths', niveau: 'mpsi', chapitre: 'C', statut: 'verifie' }, pages: [{ blocks: [] }] };

describe('polices, tailles et aperçu à l’échelle', () => {
  it('tailles bornées, polices assainies, variables posées sur la racine de la fiche, CSS paramétré', () => {
    expect([pct(40), pct(500), pct('abc'), pct(115.4)]).toEqual([70, 150, 100, 115]);
    expect(fontStack('corps', 'Ma "police"; color:red')).toBe('"Ma police color:red", Inter, "Helvetica Neue", Arial, sans-serif');
    expect(fontStack('titre', '')).toBe('Georgia, serif');
    const { polices, tailles } = resolveTypo({ titre: 'Georgia' }, { global: 115, titre: 90 });
    expect(typoVars(polices, tailles)).toMatchObject({ '--f-font-titre': '"Georgia", Georgia, serif', '--f-font-section': expect.stringContaining('Melbourne'), '--f-k': '1.15', '--f-k-titre': '0.9', '--f-k-corps': '1' });
    const root = document.createElement('div');
    renderFiche(root, fiche, { ...DEFAULT_STYLE, polices, tailles });
    expect(root.style.getPropertyValue('--f-k')).toBe('1.15');
    expect(root.style.getPropertyValue('--f-font-titre')).toContain('Georgia');
    const css = readFileSync('src/theme/theme.css', 'utf8');
    expect(css).toMatch(/\[data-fiche\] \.fiche-titre[^\n]*calc\(76px \* var\(--f-k, 1\) \* var\(--f-k-titre, 1\)\)/);
    expect(css).toContain('var(--f-font-titre, var(--font-titre))');
  });

  it('polices du dépôt : famille, graisse et style déduits du nom ; liste lue dans fonts/, repli sur les polices connues', async () => {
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
    readBinary.mockClear();
    expect((await loadFonts({ readBinary, listTree: async () => { throw new Error('x'); } } as never)).loaded).toEqual(['Andaluz', 'Melbourne']);
    vi.unstubAllGlobals();
  });

  it('aperçu : la page entière tient dans la largeur, jamais agrandie, jamais sous 20 %', () => {
    expect(fitScale(620, 1240)).toBe(0.5);
    expect(fitScale(2000, 1240)).toBe(1);
    expect(fitScale(100, 1240)).toBe(0.2);
    expect(fitScale(0, 1240)).toBe(1);
    expect(fitScale(800, 0)).toBe(1);
  });
});
