import { afterEach, describe, expect, it, vi } from 'vitest';
import { graphToSvg, type Graphe } from '../src/lib/graph/plot';
import {
  DEFAULT_LAYOUT,
  EXPERT_PROFILES,
  applyLayout,
  exportProfileJson,
  parseProfileJson,
  resolveLayout,
} from '../src/lib/render/layout';
import {
  GRADIENT_PRESETS,
  applyPalette,
  paletteVars,
  paletteWarnings,
  resolvePalette,
} from '../src/lib/render/palette';
import { renderFiche } from '../src/lib/render/renderFiche';
import { DEFAULT_STYLE } from '../src/lib/render/style';
import { DEFAULT_TYPO_EXTRA, resolveTypoExtra, typoExtraVars } from '../src/lib/render/typo';
import { openDb } from '../src/lib/storage/db';
import { importCustomFonts, listCustomFonts, loadCustomFonts, removeCustomFont } from '../src/lib/storage/fontsDb';
import type { Fiche } from '../src/lib/types';

const ficheAvecFormule: Fiche = {
  schema_version: '1.1',
  meta: { titre: 'Cinétique', matiere: 'chimie', niveau: 'mpsi', chapitre: 'C', statut: 'verifie' },
  pages: [
    {
      blocks: [
        { type: 'definition', terme: 'Vitesse', enonce: 'Définition simple.' },
        { type: 'formule', latex: 'v = k [A]^\\alpha', legende: 'Loi de vitesse phénoménologique' },
        { type: 'theoreme', nom: 'Ordre apparent', enonce: 'En excès de réactif.' },
      ],
    },
  ],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Mode Expert : dégradés, fonds et contraste', () => {
  it('résout les dégradés prédéfinis et personnalisés et pose les variables CSS', () => {
    const physique = resolvePalette({ preset: 'physique' });
    expect(physique.gradient).toBe(true);
    expect(physique.titreFin).toBe('#203B8F');
    expect(paletteWarnings(physique)).toEqual([]);
    expect(GRADIENT_PRESETS.filter((p) => p.id !== 'philo').every((p) => paletteWarnings(p.palette).length === 0)).toBe(true);

    const perso = resolvePalette({
      preset: 'perso',
      custom: {
        titre: '#123',
        sousTitre: '#456',
        logo: '#789',
        gradient: true,
        titreFin: '#0a0',
        angle: 405,
        fond: '#faf8f5',
        texte: '#18181b',
        quadrillage: 'moyen',
      },
    });
    expect(perso.angle).toBe(45);
    expect(perso.fond).toBe('#FAF8F5');
    expect(perso.quadrillage).toBe('moyen');

    const vars = paletteVars(perso);
    expect(vars['--f-grad-titre']).toBe('linear-gradient(45deg, #112233, #00AA00)');
    expect(vars['--f-fond']).toBe('#FAF8F5');
    expect(vars['--f-quad-op']).toBe('0.13');

    const root = document.createElement('div');
    applyPalette(root, perso);
    expect(root.getAttribute('data-fiche-gradient')).toBe('1');
    expect(root.style.getPropertyValue('--f-grad-titre')).toContain('linear-gradient');

    applyPalette(root, resolvePalette({ preset: 'sequentia' }));
    expect(root.hasAttribute('data-fiche-gradient')).toBe(false);
    expect(root.style.getPropertyValue('--f-grad-titre')).toBe('');
  });

  it('émet un dégradé SVG dans graphToSvg quand gradient est activé', () => {
    const graphe: Graphe = {
      type: 'graphe',
      axes: { x: { min: 0, max: 4 }, y: { min: 0, max: 16 } },
      courbes: [{ expr: 'x^2', label: 'f(x)' }],
      zones: [{ haut: 'x^2', bas: '0', de: 0, a: 2 }],
    };
    const svg = graphToSvg(graphe, resolvePalette({ preset: 'grad-polaire' }));
    expect(svg).toContain('<linearGradient id="seq-g-');
    expect(svg).toContain('stroke="url(#seq-g-');
    expect(svg).toContain('fill="url(#seq-g-');
  });
});

describe('Mode Expert : mise en page, formule sans légende, logo, colonnes et profils', () => {
  it('masque la légende sous les formules par défaut, puis la réaffiche si désactivé', () => {
    const root = document.createElement('div');
    renderFiche(root, ficheAvecFormule, DEFAULT_STYLE);
    expect(root.querySelector('.formule .legende')).toBeNull();
    expect(root.getAttribute('data-fiche-hide-fl')).toBe('1');

    renderFiche(root, ficheAvecFormule, {
      ...DEFAULT_STYLE,
      layout: { ...DEFAULT_LAYOUT, masquerLegendeFormule: false },
    });
    expect(root.querySelector('.formule .legende')?.textContent).toContain('Loi de vitesse');
    expect(root.getAttribute('data-fiche-hide-fl')).toBe('0');
  });

  it('gère les 2 colonnes (data-span), les styles de blocs, le logo personnalisé et le pied de page', () => {
    const root = document.createElement('div');
    const safeSvg = '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/><script>alert(1)</script></svg>';
    renderFiche(root, ficheAvecFormule, {
      ...DEFAULT_STYLE,
      layout: resolveLayout({
        colonnes: 2,
        styleBloc: 'carte',
        margeY: 40,
        margeX: 44,
        espaceBlocs: 14,
        logoMode: 'image',
        logoImageDataUrl: safeSvg,
        piedGauche: 'Prépa MPSI',
        afficherPagination: false,
      }),
    });

    expect(root.getAttribute('data-fiche-cols')).toBe('2');
    expect(root.getAttribute('data-fiche-bloc')).toBe('carte');
    expect(root.querySelector('.bloc-definition')?.getAttribute('data-span')).toBe('half');
    expect(root.querySelector('.bloc-formule')?.getAttribute('data-span')).toBe('full');
    expect(root.querySelector('.bloc-theoreme')?.getAttribute('data-span')).toBe('full');
    expect(root.querySelector('.fiche-logo-svg circle')).not.toBeNull();
    expect(root.querySelector('.fiche-logo-svg script')).toBeNull();

    const footSpans = [...root.querySelectorAll('.fiche-pied span')].map((s) => s.textContent);
    expect(footSpans).toEqual(['Prépa MPSI', '']);

    renderFiche(root, ficheAvecFormule, {
      ...DEFAULT_STYLE,
      layout: { ...DEFAULT_LAYOUT, logoMode: 'aucun' },
    });
    expect(root.querySelector('.fiche-logo-vide')).not.toBeNull();
  });

  it('exporte et réimporte proprement un profil de style JSON et rejette les données invalides', () => {
    const src = EXPERT_PROFILES[1];
    const json = exportProfileJson(src);
    const parsed = parseProfileJson(json);
    expect(parsed).not.toBeNull();
    expect(parsed?.name).toBe(src.name);
    expect(parsed?.layout.colonnes).toBe(2);
    expect(parseProfileJson('{invalide')).toBeNull();
    expect(parseProfileJson(JSON.stringify({ name: '' }))).toBeNull();
  });

  it('borne typoExtra et pose ses variables CSS', () => {
    const extra = resolveTypoExtra({
      poidsTitre: 999,
      interligne: 2.5,
      espacementTitre: 0.08,
      titreItalique: true,
      sectionMajuscules: true,
    });
    expect(extra.poidsTitre).toBe(900);
    expect(extra.interligne).toBe(1.8);
    expect(typoExtraVars(extra)).toMatchObject({
      '--f-w-titre': '900',
      '--f-lh': '1.8',
      '--f-style-titre': 'italic',
      '--f-tt-section': 'uppercase',
    });
    expect(DEFAULT_TYPO_EXTRA.interligne).toBe(1.37);

    const root = document.createElement('div');
    applyLayout(root, resolveLayout({ margeX: 500, tailleFormule: 20 }));
    expect(root.style.getPropertyValue('--f-pad-x')).toBe('110px');
    expect(root.style.getPropertyValue('--f-k-formule')).toBe('0.7');
  });
});

describe('Mode Expert : polices locales importées dans IndexedDB', () => {
  it('importe, charge et supprime une police locale (.ttf) et rejette un format invalide', async () => {
    const db = await openDb();
    const loadedFaces: string[] = [];
    class FakeFace {
      family: string;
      constructor(f: string) {
        this.family = f;
      }
      async load() {
        return this;
      }
    }
    vi.stubGlobal('FontFace', FakeFace);
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { add: (f: FakeFace) => loadedFaces.push(f.family) },
    });

    const badFile = new File([new Uint8Array([1, 2, 3])], 'notes.txt', { type: 'text/plain' });
    const goodFile = new File([new Uint8Array([0, 1, 0, 0, 10, 20])], 'Playfair-Bold.ttf', { type: 'font/ttf' });

    const res = await importCustomFonts(db, [badFile, goodFile]);
    expect(res.errors).toHaveLength(1);
    expect(res.added).toHaveLength(1);
    expect(res.added[0]).toMatchObject({ family: 'Playfair', weight: '700', style: 'normal' });
    expect(loadedFaces).toEqual(['Playfair']);

    expect(await listCustomFonts(db)).toHaveLength(1);
    loadedFaces.length = 0;
    expect(await loadCustomFonts(db)).toEqual(['Playfair']);
    expect(loadedFaces).toEqual(['Playfair']);

    await removeCustomFont(db, res.added[0].id);
    expect(await listCustomFonts(db)).toHaveLength(0);
  });
});
