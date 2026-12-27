import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildPrompt } from '../src/lib/generate/context';
import { compile, ExprError } from '../src/lib/graph/expr';
import { clipSegment, curvePaths, fmt, graphProblems, graphToSvg, niceStep, type Graphe } from '../src/lib/graph/plot';
import { PRESETS } from '../src/lib/render/palette';
import { renderFiche } from '../src/lib/render/renderFiche';
import { lintLatex } from '../src/lib/schema/lint';
import { validateFiche } from '../src/lib/schema/validate';
import type { Fiche } from '../src/lib/types';

const load = (n: string) => JSON.parse(readFileSync(`tests/fixtures/${n}`, 'utf8'));
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

describe('validateFiche', () => {
  it('accepte la fiche v1.1 et refuse $ dans formule.latex, figure sans svg, et bloc inconnu', () => {
    expect(validateFiche(load('fiche-v11.json'))).toEqual([]);

    const f1 = clone(load('fiche-v10.json'));
    f1.pages[0].blocks[4].latex = '$2^n$';
    const p1 = validateFiche(f1);
    expect(p1.length).toBeGreaterThan(0);
    expect(p1[0].code).toBe('schema');
    expect(p1.some((x) => x.path?.includes('latex'))).toBe(true);

    const f2 = clone(load('fiche-v11.json'));
    delete f2.pages[0].blocks[1].svg;
    expect(validateFiche(f2).some((x) => x.path?.includes('svg'))).toBe(true);

    const f3 = clone(load('fiche-v10.json'));
    f3.pages[0].blocks[0] = { type: 'inconnu' };
    expect(validateFiche(f3).length).toBeGreaterThan(0);

    const f12 = clone(load('fiche-v10.json'));
    f12.pages = Array.from({ length: 12 }, (_, idx) => ({
      titre_page: `Page ${idx + 1}`,
      blocks: clone(f12.pages[0].blocks),
    }));
    expect(validateFiche(f12)).toEqual([]);
  });
});

describe('lintLatex', () => {
  const base = (): Fiche => load('fiche-v10.json');
  const withText = (t: string): Fiche => {
    const f = base();
    (f.pages[0].blocks[0] as { enonce: string }).enonce = t;
    return f;
  };

  it('ne signale rien sur une fiche propre (aligned autorisé) mais signale align et \\[...\\]', () => {
    expect(lintLatex(base())).toEqual([]);
    expect(lintLatex(withText('$\\begin{aligned} a &= b \\end{aligned}$'))).toEqual([]);
    for (const motif of ['$\\begin{align} a \\end{align}$', '\\[ x \\]']) {
      const p = lintLatex(withText(motif));
      expect(p.length).toBeGreaterThan(0);
      expect(p[0].code).toBe('lint');
    }
  });

  it('refuse les blocs piege et qcm supprimés, et signale une figure SVG vide après sanitisation et une formule vide/$', () => {
    const fPiege = base();
    fPiege.pages[0].blocks.push({ type: 'piege', texte: 'Erreur', correction: 'Fix' });
    expect(validateFiche(fPiege).length).toBeGreaterThan(0);

    const fQcm = base();
    fQcm.pages[0].blocks.push({ type: 'qcm', question: 'Q ?', choix: ['A', 'B'], reponse: 0, explication: 'e' });
    expect(validateFiche(fQcm).length).toBeGreaterThan(0);

    const fFig = base();
    fFig.pages[0].blocks.push({ type: 'figure', legende: 'Test', svg: '<svg><script>alert(1)</script></svg>' });
    expect(lintLatex(fFig).some((p) => p.message.includes('Figure'))).toBe(true);

    const fForm = base();
    fForm.pages[0].blocks.push({ type: 'formule', latex: '   ' });
    expect(lintLatex(fForm).some((p) => p.message.includes('Formule'))).toBe(true);
  });
});

describe('graphes (le code dessine, Gemini décrit)', () => {
  const graphe: Graphe = {
    type: 'graphe', legende: 'Courbe de f(x) = x² − 1 et sa tangente en 1',
    axes: { x: { min: -3, max: 3, label: 'x' }, y: { min: -2, max: 8, label: 'y' } },
    courbes: [{ expr: 'x^2-1', label: 'f' }, { expr: '2*x-2', label: 'tangente', style: 'tirets' }],
    points: [{ x: 1, y: 0, label: 'A', marque: 'croix' }],
  };
  const fiche = (b: unknown): Fiche => ({ schema_version: '1.2', meta: { titre: 'T', matiere: 'maths', niveau: 'mpsi', chapitre: 'C', statut: 'a_verifier' }, pages: [{ blocks: [b as never] }] });

  it('expressions : priorités, fonctions, constantes ; multiplication explicite exigée', () => {
    const f = (s: string, x = 0) => compile(s)(x);
    expect(f('2+3*x^2', 2)).toBe(14);
    expect(f('-x^2', 3)).toBe(-9);
    expect(f('2^-1')).toBe(0.5);
    expect(f('sin(pi/2)')).toBeCloseTo(1);
    expect(f('exp(0)+ln(e)')).toBeCloseTo(2);
    for (const mauvais of ['2x', 'foo(x)', 'sin x', '(1+2', '1+', 'x; alert(1)', 'a+1', '']) expect(() => compile(mauvais), mauvais).toThrow(ExprError);
    expect(() => compile('x'.repeat(81))).toThrow('trop longue');
  });

  it('tracé : coupé aux asymptotes et aux bords, graduations rondes, nombres à la française', () => {
    expect(niceStep(6)).toBe(1);
    expect(niceStep(10)).toBe(2);
    expect(niceStep(37, 8)).toBe(5);
    expect(fmt(-1.5)).toBe('−1,5');
    expect(clipSegment({ x: 0, y: -10 }, { x: 1, y: 10 }, -5, 5)).toMatchObject({ t0: 0.25, t1: 0.75 });
    expect(clipSegment({ x: 0, y: 9 }, { x: 1, y: 8 }, -5, 5)).toBeNull();
    const map = (p: { x: number; y: number }) => `${p.x},${p.y}`;
    expect(curvePaths((x) => 1 / x, -3, 3, -5, 5, map)).toHaveLength(2);
    expect(curvePaths((x) => x * x, -1, 1, -5, 5, map)).toHaveLength(1);
    expect(curvePaths(() => 100, -1, 1, -5, 5, map)).toEqual([]);
    expect(curvePaths((x) => Math.tan(x), -4, 4, -5, 5, map).length).toBeGreaterThanOrEqual(2);
  });

  it('bloc graphe : validé, contrôlé, rendu en SVG aux couleurs de la palette, demandé dans le prompt', () => {
    expect(validateFiche(fiche(graphe))).toEqual([]);
    expect(validateFiche(fiche({ ...graphe, couleur: 'rouge' })).length).toBeGreaterThan(0);
    expect(validateFiche(fiche({ ...graphe, axes: { x: { min: 0 }, y: graphe.axes.y } })).length).toBeGreaterThan(0);
    expect(graphProblems(graphe)).toEqual([]);
    const pb = graphProblems({ ...graphe, courbes: [{ expr: '2x' }, { expr: 'x', domaine: [9, 10] }, { expr: 'ln(x)', domaine: [-3, -1] }] });
    expect(pb.join(' | ')).toMatch(/courbe 1.*multiplication manquante/);
    expect(pb.join(' | ')).toMatch(/courbe 2.*hors de la fenêtre/);
    expect(pb.join(' | ')).toMatch(/courbe 3.*aucune valeur réelle/);
    expect(graphProblems({ ...graphe, axes: { x: { min: 3, max: 3 }, y: graphe.axes.y } })[0]).toContain('« min » doit être inférieur');
    expect(lintLatex(fiche({ ...graphe, courbes: [{ expr: '2x' }] })).some((p) => p.message.startsWith('Graphe :'))).toBe(true);
    const svg = graphToSvg(graphe, PRESETS[1].palette);
    expect(svg).toContain('role="img"');
    expect(svg).toContain('aria-label="Courbe de f(x) = x² − 1');
    expect(svg).toContain('#0A66C2');
    expect(svg).not.toMatch(/<script|onload/i);
    expect(graphToSvg({ ...graphe, legende: '"><script>x</script>' })).not.toContain('<script');
    const root = document.createElement('div');
    renderFiche(root, fiche(graphe));
    expect(root.querySelector('.figure svg')).not.toBeNull();
    expect(root.textContent).toContain('tangente en 1');
    const base = { charte: 'C', schema: {}, examples: [], sections: [], brief: { id: 'b', matiere: 'maths', niveau: 'mpsi', chapitre: 'C', sujet: 'S' } };
    expect(buildPrompt(base).system).toContain('multiplication TOUJOURS explicite');
    expect(buildPrompt({ ...base, brief: { ...base.brief, schemas: 'non' as const } }).system).not.toContain('multiplication TOUJOURS explicite');
    expect(buildPrompt({ ...base, brief: { ...base.brief, schemas: 'oui' as const } }).system).toContain('Ajoute au moins un graphe');
  });

  it('graphe : un long label d’axe Y reste aligné à gauche dans le cadre sans rognage et porte la classe seq-graph', () => {
    const svg = graphToSvg({
      type: 'graphe',
      legende: 'Énergie potentielle',
      axes: {
        x: { min: 0, max: 4, label: 'Distance A et B' },
        y: { min: -2, max: 2, label: "Énergie d'interaction" },
        grille: true,
      },
      courbes: [{ expr: '1/x^2 - 2/x', domaine: [0.35, 4], label: 'Énergie potentielle' }],
    });
    expect(svg).toContain('class="seq-graph"');
    expect(svg).toContain('font-family="Melbourne');
    expect(svg).toMatch(/<text class="g-label" x="\d+" y="36"[^>]*text-anchor="start"[^>]*>Énergie d&#39;interaction<\/text>/);
    expect(svg).toContain('paint-order="stroke"');
  });
});
