import { describe, expect, it } from 'vitest';
import { checkMarkdown, parseCoursMd } from '../src/lib/cours/checks';
import { coursToJson } from '../src/lib/cours/json';
import {
  extractDocCode,
  isCorrectionTitle,
  normalizeDocKey,
  parseRssXml,
} from '../src/lib/cours/kholle';
import { extractCourseKeyItems } from '../src/lib/generate/coverage';
import { splitSections, splitSectionsWithIntro } from '../src/lib/generate/sections';
import { compile } from '../src/lib/graph/expr';
import { lintLatex } from '../src/lib/schema/lint';
import type { Fiche } from '../src/lib/types';

describe('Reconnaissance : parsing, RSS, expressions & lint', () => {
  it('checkMarkdown détecte un $ ou $$ orphelin et parseCoursMd retire le BOM UTF-8', () => {
    const res1 = checkMarkdown('# Titre\n\nFormule cassée $x + 1');
    expect(res1.some((p) => p.code === 'katex' && p.message.includes('non fermé'))).toBe(true);

    const res2 = checkMarkdown('# Titre\n\nBloc cassé\n$$\nx^2 + 1');
    expect(res2.some((p) => p.code === 'katex' && p.message.includes('non fermé'))).toBe(true);

    const ok = checkMarkdown('# Titre\n\nSoit $x \\in \\mathbb{R}$ et $$x^2 \\ge 0.$$');
    expect(ok).toEqual([]);

    const parsed = parseCoursMd('\uFEFF---\nmatiere: physique\nchapitre: Optique\n---\n# Optique\n');
    expect(parsed.meta.matiere).toBe('physique');
    expect(parsed.meta.chapitre).toBe('Optique');
    expect(parsed.body.trim()).toBe('# Optique');
  });

  it('ignore les titres Markdown (# et ##) à l’intérieur des blocs de code', () => {
    const md = [
      '```python',
      '# commentaire h1',
      '## commentaire h2',
      '```',
      '',
      '# Vrai titre',
      'Intro utile.',
      '## Vraie section',
      '```python',
      '## pas une section',
      '```',
      'Contenu.',
    ].join('\n');

    const json = coursToJson(
      { matiere: 'informatique', niveau: 'mpsi', chapitre: 'Test', source: 'notes', statut: 'verifie' },
      md,
    );
    expect(json.sections.map((s) => s.titre)).toEqual(['Introduction', 'Vrai titre', 'Vraie section']);

    const secs = splitSections(md);
    expect(secs.map((s) => s.titre)).toEqual(['Vraie section']);
    expect(secs[0].texte).toContain('## pas une section');

    const withIntro = splitSectionsWithIntro(md);
    expect(withIntro.map((s) => s.titre)).toEqual(['Introduction / Notions clés', 'Vraie section']);
    expect(withIntro[0].texte).toContain('# commentaire h1');
    expect(withIntro[0].texte).toContain('# Vrai titre');
  });

  it('classifie mieux les flux RSS et normalise les underscores / numéros de documents', () => {
    const xml = `<rss><channel>
      <item><title>Définition et protocole</title><description>Un poly de cours</description></item>
      <item><title>Programme de colles semaine 4</title><description>Révisions</description></item>
      <item><title>TD_03_corrections</title><description>Corrigé</description></item>
      <item><title>DS n° 07</title><description>Sujet</description></item>
      <item><title>Devoir maison d'optique</title><description>Sans code</description></item>
      <item><title>Polygone régulier</title><description>Géométrie</description></item>
      <item><title>Collecte d'informations</title><description>Annonce</description></item>
    </channel></rss>`;
    const items = parseRssXml(xml);
    expect(items.map((i) => i.category)).toEqual(['cours', 'kholle', 'td', 'td', 'autre', 'autre', 'autre']);

    expect(isCorrectionTitle('TD_03_corrections.pdf')).toBe(true);
    expect(isCorrectionTitle('DM2_corriges.pdf')).toBe(true);
    expect(extractDocCode('TD_n°03_optique.pdf')).toBe('TD3');
    expect(extractDocCode('DS-12.pdf')).toBe('DS12');
    expect(normalizeDocKey('TD_03_optique_corrections.pdf')).toBe('td 03 optique');
  });

  it('extrait proprement les noms de théorèmes et numéros hiérarchiques', () => {
    const items = extractCourseKeyItems(
      [
        '> **Théorème de Rolle.** Soit $f$ continue sur $[a,b]$.',
        '> **Théorème d’Alembert-Gauss.** Tout polynôme non constant...',
        '> **Définition 2.1 (Continuité).** Pour tout $\\varepsilon > 0$...',
        '> **Théorème des valeurs intermédiaires (TVI).** Soit $f$...',
      ].join('\n'),
    );
    expect(items.map((i) => i.label)).toEqual([
      'Rolle',
      'Alembert-Gauss',
      'Continuité',
      'valeurs intermédiaires',
    ]);
  });

  it('rejette les clés héritées de Object.prototype dans compile', () => {
    expect(() => compile('constructor(x)')).toThrow();
    expect(() => compile('toString')).toThrow();
    expect(() => compile('valueOf')).toThrow();
    expect(compile('sin(pi/2)')(0)).toBeCloseTo(1, 6);
  });

  it('lintLatex autorise \\\\[4pt] et signale \\[, \\( et \\\\\\[ sans lookbehind', () => {
    const makeFiche = (texte: string): Fiche => ({
      schema_version: '1.1',
      meta: { titre: 'T', matiere: 'maths', niveau: 'mpsi', chapitre: 'C', statut: 'verifie' },
      pages: [{ blocks: [{ type: 'formule', latex: texte }] }],
    });

    expect(lintLatex(makeFiche('a = b \\\\[4pt] c = d'))).toEqual([]);
    expect(lintLatex(makeFiche('\\[ x = 1 \\]')).some((p) => p.code === 'lint')).toBe(true);
    expect(lintLatex(makeFiche('\\( x = 1 \\)')).some((p) => p.code === 'lint')).toBe(true);
    expect(lintLatex(makeFiche('\\\\\\[ x = 1 \\]')).some((p) => p.code === 'lint')).toBe(true);
  });
});
