import { describe, expect, it } from 'vitest';
import { compile, ExprError } from '../src/lib/graph/expr';
import { clipSegment, curvePaths, fmt, graphProblems, graphToSvg, niceStep, type Graphe } from '../src/lib/graph/plot';
import { buildPrompt } from '../src/lib/generate/context';
import { renderFiche } from '../src/lib/render/renderFiche';
import { PRESETS } from '../src/lib/render/palette';
import { lintLatex } from '../src/lib/schema/lint';
import { validateFiche } from '../src/lib/schema/validate';
import type { Fiche } from '../src/lib/types';

const graphe: Graphe = {
  type: 'graphe', legende: 'Courbe de f(x) = x² − 1 et sa tangente en 1',
  axes: { x: { min: -3, max: 3, label: 'x' }, y: { min: -2, max: 8, label: 'y' } },
  courbes: [{ expr: 'x^2-1', label: 'f' }, { expr: '2*x-2', label: 'tangente', style: 'tirets' }],
  points: [{ x: 1, y: 0, label: 'A', marque: 'croix' }],
};
const fiche = (b: unknown): Fiche => ({ schema_version: '1.2', meta: { titre: 'T', matiere: 'maths', niveau: 'mpsi', chapitre: 'C', statut: 'a_verifier' }, pages: [{ blocks: [b as never] }] });

describe('graphes (le code dessine, Gemini décrit)', () => {
  it('expressions : priorités, fonctions, constantes ; multiplication explicite exigée ; rien d’exécutable', () => {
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
    expect(curvePaths((x) => 1 / x, -3, 3, -5, 5, map)).toHaveLength(2); // une branche de chaque côté de x = 0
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
    expect(svg).toContain('#0A66C2'); // 1re courbe : couleur « titre » de la palette Océan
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
});
