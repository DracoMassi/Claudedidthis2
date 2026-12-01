import { describe, expect, it, vi } from 'vitest';
import { coursBrief } from '../src/lib/cours/brief';
import { coursJsonPath, coursToJson, jsonSections } from '../src/lib/cours/json';
import { saveCours } from '../src/lib/cours/save';
import { pickCourseSections } from '../src/lib/generate/context';
import { buildIndex } from '../src/lib/library/index';
import { NotFoundError } from '../src/lib/errors';

const meta = { matiere: 'maths', niveau: 'mpsi', chapitre: 'Dérivation', source: 'cours.pdf', statut: 'a_verifier' as const };
const md = `intro libre\n\n# Dérivation\n<!-- page 1 -->\n## Définition\nSoit $f$ dérivable : $$f'(a)=\\lim_{h\\to0}\\frac{f(a+h)-f(a)}{h}$$\n<!-- page 2 -->\n## Théorème de Rolle\nSi $f(a)=f(b)$ alors il existe $c$ tel que $f'(c)=0$.\n## Théorème de Rolle\nRappel.\n## Vide\n`;

describe('cours en JSON (à côté du Markdown)', () => {
  it('sections, pages, formules ; enregistrement des deux versions ; index ; extraits pour la génération ; brief prérempli', async () => {
    const j = coursToJson(meta, md);
    expect(j.sections.map((s) => [s.niveau, s.titre])).toEqual([[1, 'Introduction'], [1, 'Dérivation'], [2, 'Définition'], [2, 'Théorème de Rolle'], [2, 'Théorème de Rolle']]);
    expect(j.sections.map((s) => s.id)).toEqual(['introduction', 'derivation', 'definition', 'theoreme-de-rolle', 'theoreme-de-rolle-2']); // « Vide » sans texte : omise ; identifiants uniques
    expect(j.sections[2]).toMatchObject({ pages: [1, 2], formules: expect.arrayContaining(["f'(a)=\\lim_{h\\to0}\\frac{f(a+h)-f(a)}{h}", 'f']) });
    expect(j.sections[3].pages).toEqual([2]);
    expect(j.sections[2].texte).not.toContain('<!-- page');
    expect(jsonSections(j).map((s) => s.titre)).toEqual(['Définition', 'Théorème de Rolle', 'Théorème de Rolle']);

    const writeFile = vi.fn(async () => undefined);
    const repo = { writeFile, readFile: vi.fn(async () => { throw new NotFoundError(); }) } as never;
    await saveCours(repo, meta, '# Dérivation\n## Définition\nTexte.');
    expect(writeFile.mock.calls.map((c) => (c as unknown as [string])[0])).toEqual(['corpus/cours/maths/derivation.md', coursJsonPath(meta)]);
    expect(JSON.parse((writeFile.mock.calls[1] as unknown as [string, string])[1]).sections[1].titre).toBe('Définition');
    writeFile.mockImplementationOnce(async () => undefined).mockRejectedValueOnce(new Error('échec JSON'));
    await expect(saveCours(repo, meta, '# D')).resolves.toBe('corpus/cours/maths/derivation.md'); // le JSON est un plus : son échec ne bloque pas

    const items = buildIndex([{ path: 'corpus/cours/maths/derivation.md', type: 'blob', sha: 'a' }, { path: 'corpus/cours-json/maths/derivation.json', type: 'blob', sha: 'b' }, { path: 'corpus/cours/maths/limites.md', type: 'blob', sha: 'c' }] as never);
    expect(items.find((i) => i.slug === 'derivation')?.json).toBe('corpus/cours-json/maths/derivation.json');
    expect(items.find((i) => i.slug === 'limites')?.json).toBeUndefined();
    const brief = { id: 'b', matiere: 'maths', niveau: 'mpsi', chapitre: 'Dérivation', sujet: 'Théorème de Rolle' };
    expect(pickCourseSections([{ sections: jsonSections(j), statut: 'verifie' }], brief, 1)[0]).toContain('Rolle');
    expect(coursBrief('---\nmatiere: maths\nniveau: "mpsi"\nchapitre: "Dérivation"\n---\n# x', { matiere: 'maths', slug: 'derivation' })).toMatchObject({ matiere: 'maths', niveau: 'mpsi', chapitre: 'Dérivation', sujet: 'Dérivation', id: 'derivation' });
    expect(coursBrief('# sans en-tête', { matiere: 'physique', slug: 'optique-geometrique' })).toMatchObject({ matiere: 'physique', chapitre: 'optique geometrique' });
  });
});
