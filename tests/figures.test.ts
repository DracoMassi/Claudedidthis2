import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderFigures } from '../remote/figures';
import { canon, cyrb53, figuresARendre, largeurPct, renduValide, RENDER_VERSION, specHash, stripRendu } from '../src/lib/figures/rendu';
import { buildPrompt, CIRCUIT_EXEMPLE, SYSML_EXEMPLE } from '../src/lib/generate/context';
import { coverageProblems, withCoverage } from '../src/lib/generate/coverage';
import { generateFiche, type GenerateDeps } from '../src/lib/generate/loop';
import { renderFiche } from '../src/lib/render/renderFiche';
import schema from '../src/lib/schema/schema.json';
import { validateFiche } from '../src/lib/schema/validate';
import type { Block, Brief, Fiche } from '../src/lib/types';

const fiche = (...blocks: Block[]): Fiche => ({
  schema_version: '1.3', meta: { titre: 't', matiere: 'si', niveau: 'mpsi', chapitre: 'c', statut: 'a_verifier' }, pages: [{ blocks }],
});
const circuit = JSON.parse(CIRCUIT_EXEMPLE) as Block;
const sysml = JSON.parse(SYSML_EXEMPLE) as Block;
const graphe: Block = { type: 'graphe', legende: 'g', axes: { x: { min: -3, max: 3 }, y: { min: -2, max: 8 } }, courbes: [{ expr: 'x^2-1' }] };
const brief: Brief = { id: 'b', matiere: 'si', niveau: 'mpsi', chapitre: 'c', sujet: 's' };
const SVG = (m: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 5" width="100%"><title>x</title><circle id="${m}" r="1"/></svg>`;
const html = (f: Fiche) => { const root = document.createElement('div'); renderFiche(root, f); return root; };
const python = spawnSync(process.env.PYTHON ?? 'python3', ['-c', 'import matplotlib, schemdraw']).status === 0;

describe('empreinte : mêmes valeurs que Python (figures/tests/test_figures.py)', () => {
  it('cyrb53, canon et specHash', () => {
    expect(cyrb53('abc é 😀')).toBe(5831270850211704);
    expect(canon({ b: [1.0, 2.5, 'é'], a: true, c: null })).toBe('{"a":true,"b":[1,2.5,"é"],"c":null}');
    expect(specHash({ type: 'graphe', axes: { x: { min: -3, max: 3.0 } }, legende: 'a' })).toBe('5379c00b0d26e');
  });
  it('RENDER_VERSION identique à figures/common.py', () => {
    const py = readFileSync('figures/common.py', 'utf8').match(/^RENDER_VERSION = (\d+)/m)?.[1];
    expect(String(RENDER_VERSION)).toBe(py);
  });
  it('legende, largeur et rendu ne changent pas l\'empreinte ; le reste oui', () => {
    const h = specHash(graphe);
    expect(specHash({ ...graphe, legende: 'autre', largeur: 50, rendu: { hash: 'x', svg: '' } })).toBe(h);
    expect(specHash({ ...graphe, courbes: [{ expr: 'x' }] })).not.toBe(h);
  });
});

describe('rendu en cache', () => {
  it('renduValide : valide, périmé ou absent', () => {
    const ok = { ...graphe, rendu: { hash: specHash(graphe), svg: SVG('a') } };
    expect(renduValide(ok)).not.toBeNull();
    expect(renduValide({ ...ok, courbes: [{ expr: 'x' }] })).toBeNull(); // description modifiée : le dessin périmé n'est jamais montré
    expect(renduValide(graphe)).toBeNull();
  });
  it('figuresARendre liste les blocs sans dessin valide', () => {
    expect(figuresARendre(fiche(graphe, circuit)).map((x) => x.type)).toEqual(['graphe', 'circuit']);
  });
  it('stripRendu retire les dessins, en profondeur, sans toucher l\'original', () => {
    const f = fiche({ ...graphe, rendu: { hash: 'h', svg: 'S' } });
    expect(JSON.stringify(stripRendu(f))).not.toContain('"rendu"');
    expect(JSON.stringify(f)).toContain('"rendu"');
  });
  it('largeurPct : bornée à 30-100, sinon null', () => {
    expect([largeurPct({ type: 'graphe' }), largeurPct({ type: 'graphe', largeur: 10 }), largeurPct({ type: 'graphe', largeur: 70.4 }), largeurPct({ type: 'graphe', largeur: 500 })]).toEqual([null, 30, 70, 100]);
  });
});

describe('affichage', () => {
  it('un dessin valide remplace le tracé de secours, à sa taille naturelle (pt → px)', () => {
    const r = html(fiche({ ...graphe, rendu: { hash: specHash(graphe), svg: SVG('matplotlib'), w: 300 } }));
    expect(r.querySelector('#matplotlib')).not.toBeNull();
    expect((r.querySelector('.figure') as HTMLElement).style.maxWidth).toBe('400px');
  });
  it('largeur demandée : % de la page, prioritaire sur la taille naturelle', () => {
    const b = { ...circuit, largeur: 60 };
    const el = html(fiche({ ...b, rendu: { hash: specHash(b), svg: SVG('c'), w: 300 } })).querySelector('.figure') as HTMLElement;
    expect([el.style.width, el.style.maxWidth]).toEqual(['60%', '']);
  });
  it('dessin périmé : un graphe retombe sur le tracé de l\'appli, un circuit affiche « à rendre »', () => {
    const r = html(fiche({ ...graphe, rendu: { hash: 'périmé', svg: SVG('vieux') } }, circuit, sysml));
    expect(r.querySelector('#vieux')).toBeNull();
    expect(r.querySelectorAll('.figure svg').length).toBe(1); // le graphe, tracé par l'appli
    expect([...r.querySelectorAll('.figure-absente')].map((e) => e.textContent)).toEqual([expect.stringContaining('électrique'), expect.stringContaining('SysML')]);
  });
});

describe('schéma 1.3', () => {
  it('accepte circuit, sysml, largeur et rendu', () => {
    expect(validateFiche(fiche(circuit, sysml, { ...graphe, largeur: 80, rendu: { hash: 'h', svg: SVG('x') } }))).toEqual([]);
  });
  it('refuse un composant inconnu, un diagramme inconnu et une largeur hors bornes', () => {
    const bad = JSON.parse(CIRCUIT_EXEMPLE);
    bad.elements[1].comp = 'trucmuche';
    expect(validateFiche(fiche(bad)).length).toBeGreaterThan(0);
    expect(validateFiche(fiche({ ...sysml, diagramme: 'gantt' })).length).toBeGreaterThan(0);
    expect(validateFiche(fiche({ ...circuit, largeur: 5 })).length).toBeGreaterThan(0);
    expect(typeof (schema as { $defs: object }).$defs).toBe('object');
  });
});

describe('boucle de génération avec rendu des figures', () => {
  const deps = (replies: string[], figures: GenerateDeps['figures']): GenerateDeps & { sent: number } => {
    let i = 0;
    const d = {
      sent: 0, llm: async () => { d.sent++; return replies[i++]; }, validate: validateFiche, lint: () => [],
      render: () => ({ katexErrors: [], overflow: [] }), figures,
    };
    return d;
  };
  it('les erreurs de figure repartent au modèle ; la fiche finale porte les dessins', async () => {
    const bad = JSON.stringify(fiche(circuit)), good = JSON.stringify(fiche(sysml));
    let n = 0;
    const d = deps([bad, good], (f) => (++n === 1
      ? { problems: [{ code: 'lint', path: '/pages/0/blocks/0', message: 'circuit électrique : géométrie impossible' }], fiche: f }
      : { problems: [], fiche: { ...f, pages: [{ blocks: [{ ...f.pages[0].blocks[0], rendu: { hash: 'h', svg: SVG('z') } }] }] } }));
    const r = await generateFiche(brief, { system: 's', user: 'u' }, d);
    expect(r.ok).toBe(true);
    expect(r.tours).toBe(2);
    expect(JSON.stringify(r.fiche)).toContain('"rendu"');
  });
});

describe('mode exhaustif', () => {
  const sections = [
    '## Limite d\'une suite\nUne suite converge vers $\\ell$ si pour tout $\\varepsilon>0$ il existe $N$ tel que $|u_n-\\ell|<\\varepsilon$ pour $n\\geq N$.',
    '## Théorème de la limite monotone\nToute suite croissante majorée converge. La limite vaut $\\sup_n u_n$ et $u_n \\leq \\sup_n u_n$ pour tout entier.',
    '## Notes\ncourt',
  ];
  it('signale les sections absentes, pas celles présentes ni les trop courtes', () => {
    const f = fiche({ type: 'definition', titre: 'Limite d\'une suite', enonce: 'x' });
    const p = coverageProblems(f, sections);
    expect(p).toHaveLength(1);
    expect(p[0].message).toContain('limite monotone');
    expect(p[0].message).not.toContain('Limite d\'une suite');
    expect(p[0].message).not.toContain('Notes');
  });
  it('une section est couverte par ses formules même si le titre est reformulé', () => {
    const f = fiche({ type: 'theoreme', titre: 'Convergence', enonce: 'Si $u_n \\leq \\sup_n u_n$ alors la limite vaut $\\sup_n u_n$' }, { type: 'definition', titre: 'Limite d\'une suite', enonce: 'x' });
    expect(coverageProblems(f, sections)).toEqual([]);
  });
  it('withCoverage n\'agit que si le brief est exhaustif', () => {
    const base = { llm: async () => '', validate: () => [], lint: () => [], render: () => ({ katexErrors: [], overflow: [] }) } as GenerateDeps;
    const f = fiche({ type: 'definition', titre: 'x', enonce: 'y' });
    expect(withCoverage(base, brief, sections).lint(f)).toEqual([]);
    expect(withCoverage(base, { ...brief, exhaustif: true }, sections).lint(f)).toHaveLength(1);
  });
  it('le prompt change : règles exhaustives, schémas Python et exemples sans dessin', () => {
    const ex = fiche({ ...graphe, rendu: { hash: 'h', svg: 'GROS_SVG' } });
    const args = { charte: '', schema: {}, examples: [ex], sections: [], refs: undefined };
    const normal = buildPrompt({ ...args, brief });
    const exh = buildPrompt({ ...args, brief: { ...brief, exhaustif: true }, figures: true });
    expect(normal.system).not.toContain('MODE EXHAUSTIF');
    expect(normal.system).not.toContain('"circuit"');
    expect(exh.system).toContain('MODE EXHAUSTIF');
    expect(exh.system).toContain('"circuit"');
    expect(exh.system).toContain('"sysml"');
    expect(normal.user + exh.user).not.toContain('GROS_SVG');
    expect(buildPrompt({ ...args, brief: { ...brief, schemas: 'non' }, figures: true }).system).toContain("N'ajoute aucun bloc");
  });
});

describe.skipIf(!python)('rendu réel par Python (matplotlib, schemdraw, Graphviz)', () => {
  it('un circuit, un SysML et un graphe reviennent avec un dessin que le TypeScript reconnaît (même empreinte)', () => {
    const { fiche: out, problems } = renderFigures(fiche(circuit, sysml, graphe));
    expect(problems).toEqual([]);
    for (const b of out.pages[0].blocks) {
      expect(renduValide(b), b.type).not.toBeNull();
      expect((b.rendu as { svg: string }).svg.startsWith('<svg')).toBe(true);
    }
    expect(figuresARendre(out)).toEqual([]);
    expect(html(out).querySelectorAll('.figure svg').length).toBe(3);
  });
  it('une incohérence de géométrie est renvoyée comme problème, sans dessin', () => {
    const bad = JSON.parse(CIRCUIT_EXEMPLE);
    bad.elements[2].dir = 'haut'; // le condensateur remonte au lieu de descendre : la boucle ne se ferme plus
    const { fiche: out, problems } = renderFigures(fiche(bad));
    expect(problems).toHaveLength(1);
    expect(problems[0].path).toBe('/pages/0/blocks/0');
    expect(problems[0].message).toContain('se contredisent');
    expect(out.pages[0].blocks[0].rendu).toBeUndefined();
  });
  it('sans figure, Python n\'est même pas lancé', () => {
    const f = fiche({ type: 'definition', titre: 'x', enonce: 'y' });
    expect(renderFigures(f, { python: '/nexiste/pas' }).fiche).toBe(f);
  });
});
