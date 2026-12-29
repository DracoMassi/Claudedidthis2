import { describe, expect, it } from 'vitest';
import {
  buildLibrarySearchIndex,
  buildSearchSnippet,
  extractSearchableBody,
  searchLibraryIndex,
} from '../src/lib/library/fullTextSearch';
import type { LibraryItem } from '../src/lib/library/index';
import type { CorpusMap } from '../src/lib/storage/corpus';
import { computeSimpleLineDiff } from '../src/ui/CoursAuditDiff';

const items: LibraryItem[] = [
  {
    kind: 'cours',
    path: 'corpus/cours/maths/continuite-tvi.md',
    slug: 'continuite-tvi',
    matiere: 'maths',
    chapitre: 'Continuité et TVI',
    statut: 'verifie',
  },
  {
    kind: 'fiche',
    path: 'corpus/json/physique/oscillateur-rlc.json',
    slug: 'oscillateur-rlc',
    matiere: 'physique',
    titre: 'Oscillateur RLC',
    chapitre: 'Électrocinétique',
    statut: 'a_verifier',
  },
];

const corpusMap: CorpusMap = {
  'corpus/cours/maths/continuite-tvi.md': {
    sha: 's1',
    updatedAt: 1,
    content: `---\nmatiere: maths\n---\n\n# Continuité\n\n> **Théorème :** Démonstration par dichotomie de Bolzano-Weierstrass pour $f(x) = x^3 + x - 1$.\n\n\`\`\`graphe\n{"legende":"ignored_json_token"}\n\`\`\`\n`,
  },
  'corpus/json/physique/oscillateur-rlc.json': {
    sha: 's2',
    updatedAt: 1,
    content: JSON.stringify({
      schema_version: '1.2',
      meta: { titre: 'Oscillateur RLC', matiere: 'physique', chapitre: 'Électrocinétique' },
      pages: [
        {
          titre_page: 'Régime transitoire',
          blocks: [
            { type: 'definition', nom: 'Facteur de qualité', definition: 'Le facteur $Q$ mesure la résonance et l’amortissement critique.' },
          ],
        },
      ],
    }),
  },
};

describe('recherche plein texte Bibliothèque (MiniSearch)', () => {
  it('extrait le corps des cours Markdown (sans frontmatter ni JSON graphe) et des fiches JSON', () => {
    const mdBody = extractSearchableBody(items[0], corpusMap[items[0].path].content);
    expect(mdBody).toContain('Bolzano-Weierstrass');
    expect(mdBody).not.toContain('ignored_json_token');
    expect(mdBody).not.toContain('matiere: maths');

    const jsonBody = extractSearchableBody(items[1], corpusMap[items[1].path].content);
    expect(jsonBody).toContain('résonance');
    expect(jsonBody).not.toContain('schema_version');
  });

  it('trouve les documents sans accent, avec tolérance de frappe et expressions LaTeX, avec extrait surligné', () => {
    const index = buildLibrarySearchIndex(items, corpusMap);

    const byContent = searchLibraryIndex(index, 'dichotomie');
    expect(byContent.items.map((i) => i.slug)).toEqual(['continuite-tvi']);
    expect(byContent.snippets.get(items[0].path)?.some((p) => p.hit && p.text.toLowerCase() === 'dichotomie')).toBe(true);

    const noAccent = searchLibraryIndex(index, 'resonance');
    expect(noAccent.items.map((i) => i.slug)).toEqual(['oscillateur-rlc']);

    const fuzzy = searchLibraryIndex(index, 'dichotomi');
    expect(fuzzy.items.map((i) => i.slug)).toEqual(['continuite-tvi']);

    const latex = searchLibraryIndex(index, 'x^3 + x - 1');
    expect(latex.items.map((i) => i.slug)).toEqual(['continuite-tvi']);
  });

  it('buildSearchSnippet retourne des segments sûrs centrés sur le match', () => {
    const snippet = buildSearchSnippet(
      'Un long paragraphe d’introduction avant le théorème de Bolzano-Weierstrass et sa preuve complète.',
      'bolzano',
      60,
    );
    expect(snippet).not.toBeNull();
    expect(snippet!.some((p) => p.hit && p.text === 'Bolzano')).toBe(true);
    expect(buildSearchSnippet('aucun mot ici', 'introuvable')).toBeNull();
  });
});

describe('diff mot/symbole Avant / Après (jsdiff)', () => {
  it('repère précisément les tokens modifiés entre deux lignes et replie les longs passages identiques', () => {
    const before = [
      'Ligne 1 identique',
      'Ligne 2 identique',
      'Ligne 3 identique',
      'Ligne 4 identique',
      'Soit $f(x) = x^2 - 1$ sur $\\mathbb{R}$.',
      'Fin 1',
      'Fin 2',
      'Fin 3',
      'Fin 4',
    ].join('\n');
    const after = [
      'Ligne 1 identique',
      'Ligne 2 identique',
      'Ligne 3 identique',
      'Ligne 4 identique',
      'Soit $f(x) = x^3 + 1$ sur $\\mathbb{R}$.',
      'Fin 1',
      'Fin 2',
      'Fin 3',
      'Fin 4',
    ].join('\n');

    const diff = computeSimpleLineDiff(before, after);
    expect(diff.changed).toBe(true);
    expect(diff.added).toBe(1);
    expect(diff.removed).toBe(1);
    expect(diff.lines.some((l) => l.kind === 'sep')).toBe(true);

    const delLine = diff.lines.find((l) => l.kind === 'del');
    const addLine = diff.lines.find((l) => l.kind === 'add');
    expect(delLine?.tokens?.some((t) => t.kind === 'del')).toBe(true);
    expect(addLine?.tokens?.some((t) => t.kind === 'add')).toBe(true);
  });
});
