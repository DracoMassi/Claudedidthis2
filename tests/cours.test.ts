import { PDFDocument } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { coursBrief } from '../src/lib/cours/brief';
import { buildCoursMd, checkMarkdown } from '../src/lib/cours/checks';
import { splitPdf, type Lot } from '../src/lib/cours/chunk';
import { coursJsonPath, coursToJson, jsonSections } from '../src/lib/cours/json';
import { renderMarkdownPreview } from '../src/lib/cours/preview';
import { ImportQueue } from '../src/lib/cours/queue';
import { saveCours } from '../src/lib/cours/save';
import { transcribeLot, transcriptionPrompt, transcribeWithGemini } from '../src/lib/cours/transcribe';
import { checkPageMarkers, coverage, splitByPage, verifyLot } from '../src/lib/cours/verify';
import { BlockedError, ConflictError, NotFoundError, RateLimitError, ServerBusyError, TruncatedError } from '../src/lib/errors';
import { pickCourseSections } from '../src/lib/generate/context';
import { coursStatut, loadSources } from '../src/lib/generate/sources';
import { buildIndex } from '../src/lib/library/index';
import { openDb } from '../src/lib/storage/db';
import type { Brief } from '../src/lib/types';

async function pdfDe(pages: number): Promise<ArrayBuffer> {
  const d = await PDFDocument.create();
  for (let i = 0; i < pages; i++) d.addPage([200, 200]);
  const b = await d.save();
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}
const lot = (i: number, mime?: string): Lot => ({ index: i, fromPage: i * 5 + 1, toPage: i * 5 + 5, data: new Uint8Array([i, 1, 2]), ...(mime ? { mime } : {}) });

describe('splitPdf & transcription', () => {
  it('découpe 12 pages en 3 lots (1-5, 6-10, 11-12) lisibles', async () => {
    const lots = await splitPdf(await pdfDe(12), 5);
    expect(lots.map((l) => [l.fromPage, l.toPage])).toEqual([[1, 5], [6, 10], [11, 12]]);
    expect(lots.map((l) => l.index)).toEqual([0, 1, 2]);
    const tailles = await Promise.all(lots.map(async (l) => (await PDFDocument.load(l.data)).getPageCount()));
    expect(tailles).toEqual([5, 5, 2]);
  });

  it('le prompt cite la plage de pages et les règles de la spec §7.2', () => {
    const p = transcriptionPrompt(lot(1));
    expect(p).toContain('<!-- page N -->');
    expect(p).toContain('de 6 à 10');
    expect(p).toContain('[illisible]');
    expect(p).toContain("N'invente rien");
    expect(p).toContain('légende entre crochets');
    expect(p).toContain('$');
  });

  it('transcribeLot retire les balises de code et transcribeWithGemini envoie le PDF en base64', async () => {
    const llm = vi.fn(async () => '```markdown\n# Titre\n```');
    expect(await transcribeLot(lot(0), { llm })).toBe('# Titre');
    expect(llm).toHaveBeenCalledWith(expect.objectContaining({ index: 0 }));

    let body: any;
    const f = vi.fn(async (_u: string, init?: RequestInit) => {
      body = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '# ok' }] } }] }), { status: 200 });
    });
    const r = await transcribeWithGemini({ key: 'K', model: 'm', lot: lot(0), fetchImpl: f as unknown as typeof fetch });
    expect(r).toBe('# ok');
    const parts = body.contents[0].parts;
    expect(parts[0].inlineData.mimeType).toBe('application/pdf');
    expect(parts[0].inlineData.data).toBe(btoa(String.fromCharCode(0, 1, 2)));
    expect(parts[1].text).toContain('page');
    expect(body.generationConfig.responseMimeType).toBe('text/plain');
  });
});

describe('checkMarkdown & buildCoursMd', () => {
  it('signale formule invalide, absence de titre, [illisible] et page vide', () => {
    const p1 = checkMarkdown('# T\nvoici $\\commandeinconnue{x}$ ici');
    expect(p1.some((x) => x.code === 'katex' && x.message.includes('Undefined control sequence'))).toBe(true);

    const p2 = checkMarkdown('## Sans titre principal\ntexte [illisible] et [illisible]');
    expect(p2.some((x) => x.message.includes('titre'))).toBe(true);
    expect(p2.some((x) => x.message.startsWith('2 passages [illisible]'))).toBe(true);

    const p3 = checkMarkdown('# T\n<!-- page 1 -->\nun peu de texte ici\n<!-- page 2 -->\n\n<!-- page 3 -->\nsuite du cours');
    expect(p3.some((x) => x.message.includes('page 2') && x.message.includes('vide'))).toBe(true);
    expect(p3.some((x) => x.message.includes('page 1'))).toBe(false);
  });

  it('buildCoursMd produit le front matter de la spec §5.2, relisible par coursStatut', () => {
    const md = buildCoursMd({ matiere: 'maths', niveau: 'mpsi', chapitre: 'Continuité', source: 'cours.pdf (p. 1-12)', statut: 'a_verifier' }, '# Continuité\n## A');
    expect(md.startsWith('---\nmatiere: maths\nniveau: mpsi\nchapitre: Continuité\nsource: cours.pdf (p. 1-12)\nstatut: a_verifier\n---\n')).toBe(true);
    expect(md.endsWith('# Continuité\n## A\n')).toBe(true);
    expect(coursStatut(md)).toBe('a_verifier');
  });
});

describe('contrôle des lots importés (verify)', () => {
  const vLot = { index: 1, fromPage: 6, toPage: 8, data: new Uint8Array([1]) };
  const texte = 'Théorème fondamental intégrale continue dérivable primitive fonction intervalle borne';
  const md = (pages: number[], body = texte) => pages.map((p) => `<!-- page ${p} -->\n${body}`).join('\n\n');
  const pdf = async () => [texte, texte, texte];

  it('repères de page, couverture et verdict', async () => {
    expect(checkPageMarkers(md([6, 7, 8]), vLot)).toEqual({ missing: [], unexpected: [], duplicated: [], ordered: true });
    expect(checkPageMarkers(md([6, 8, 8, 3]), vLot)).toMatchObject({ missing: [7], unexpected: [3], duplicated: [8], ordered: false });

    expect(coverage('Intégrale continue primitive', 'integrale CONTINUE').ratio).toBeCloseTo(2 / 3);
    expect(coverage('a b 12', 'x').ratio).toBe(1);
    expect([...splitByPage(md([6, 7])).keys()]).toEqual([6, 7]);

    expect(await verifyLot(vLot, md([6, 7, 8]), { extractText: pdf })).toMatchObject({ state: 'ok', coverage: 1 });
    expect(await verifyLot(vLot, md([6, 8]), { extractText: pdf })).toMatchObject({ state: 'suspect', missing: [7] });
    const peu = await verifyLot(vLot, md([6, 7, 8], 'Trois mots seulement ici'), { extractText: pdf });
    expect(peu.state).toBe('suspect');
    expect(peu.coverage).toBeLessThan(0.7);
    const scan = await verifyLot(vLot, md([6, 7, 8]) + '\n[illisible] [illisible]', { extractText: async () => null });
    expect(scan.state).toBe('ok');
    expect(scan.coverage).toBeUndefined();
    expect(scan.notes.join(' ')).toMatch(/Pas de texte.*2 passages \[illisible\]/);
  });
});

describe('ImportQueue (reprise, suspect, découpe, échecs)', () => {
  const qLot = (i: number): Lot => ({ index: i, fromPage: i * 2 + 1, toPage: i * 2 + 2, data: new Uint8Array([i, 1, 2]), mime: 'image/png' });
  const pages = (l: Lot) => Array.from({ length: l.toPage - l.fromPage + 1 }, (_, k) => `<!-- page ${l.fromPage + k} -->\nTexte suffisamment long.`).join('\n\n');
  const verify = (l: Lot, md: string) => verifyLot(l, md, { extractText: async () => null });
  const states = async (q: ImportQueue) => (await q.lotInfos('c')).map((i) => i.state);

  it('reprise après quota : ne retraite que les lots restants', async () => {
    const db = await openDb();
    const appels: number[] = [];
    let casse = true;
    const q = new ImportQueue(db, async (l) => {
      appels.push(l.index);
      if (l.index === 2 && casse) throw new RateLimitError(10);
      return `# lot ${l.index}`;
    });
    await q.enqueue('cours-1', [lot(0), lot(1), lot(2), lot(3)]);
    expect(await q.run('cours-1')).toBe('paused');
    expect(await q.progress('cours-1')).toEqual({ done: 2, total: 4 });
    casse = false;
    expect(await q.run('cours-1')).toBe('done');
    expect(appels).toEqual([0, 1, 2, 2, 3]);
    expect(await q.progress('cours-1')).toEqual({ done: 4, total: 4 });
    expect(await q.markdown('cours-1')).toBe('# lot 0\n\n# lot 1\n\n# lot 2\n\n# lot 3');
  });

  it('marque suspect puis relance, gère pause réseau/quota et découpage sur TruncatedError', async () => {
    let bon = false;
    const q1 = new ImportQueue(await openDb(), async (l) => (l.index === 1 && !bon ? '<!-- page 3 -->\nTexte suffisamment long.' : pages(l)), verify);
    await q1.enqueue('c', [qLot(0), qLot(1), qLot(2)]);
    expect(await q1.run('c')).toBe('done');
    expect(await states(q1)).toEqual(['ok', 'suspect', 'ok']);
    bon = true;
    expect((await q1.rerun('c', 1)).state).toBe('ok');
    await expect(q1.rerun('c', 9)).rejects.toThrow('pas encore traité');

    for (const err of [new ServerBusyError(529), new RateLimitError(10)]) {
      const q = new ImportQueue(await openDb(), async (l) => { if (l.index === 1) throw err; return pages(l); }, verify);
      await q.enqueue('c', [qLot(0), qLot(1), qLot(2)]);
      expect(await q.run('c')).toBe('paused');
      expect(await states(q)).toEqual(['ok', 'pending', 'pending']);
    }

    const d = await PDFDocument.create();
    for (let i = 0; i < 3; i++) d.addPage([200, 200]);
    const u = await d.save();
    const [big] = await splitPdf(u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer, 3);
    const appels: [number, number][] = [];
    const q3 = new ImportQueue(await openDb(), async (l) => {
      appels.push([l.fromPage, l.toPage]);
      if (l.toPage > l.fromPage) throw new TruncatedError();
      return `<!-- page ${l.fromPage} -->\nTexte suffisamment long.`;
    }, verify);
    await q3.enqueue('c', [big]);
    expect(await q3.run('c')).toBe('done');
    expect(appels).toEqual([[1, 3], [1, 1], [2, 2], [3, 3]]);
    expect((await q3.lotInfos('c'))[0]).toMatchObject({ state: 'ok', split: true });
  });

  it('page refusée/tronquée sans bloquer la suite, et événements start/done', async () => {
    const q1 = new ImportQueue(await openDb(), async (l) => {
      if (l.index === 0) throw new TruncatedError();
      if (l.index === 1) throw new BlockedError('SAFETY');
      return pages(l);
    }, verify);
    await q1.enqueue('c', [{ ...qLot(0), toPage: 1 }, qLot(1), qLot(2)]);
    expect(await q1.run('c')).toBe('done');
    expect(await states(q1)).toEqual(['failed', 'failed', 'ok']);
    expect((await q1.lotInfos('c'))[1].notes?.join(' ')).toContain('SAFETY');
    expect(checkMarkdown(`# T\n${await q1.markdown('c')}`).some((p) => p.message.includes('non transcrit'))).toBe(true);

    const q2 = new ImportQueue(await openDb(), async (l) => `# lot ${l.index}`);
    await q2.enqueue('c', [qLot(0), qLot(1)]);
    const ev: string[] = [];
    await q2.run('c', (p) => ev.push(`${p.phase}${p.index + 1}/${p.total}`));
    expect(ev).toEqual(['start1/2', 'done1/2', 'start2/2', 'done2/2']);
    expect(await q2.markdown('c')).toBe('# lot 0\n\n# lot 1');
  });
});

describe('renderMarkdownPreview', () => {
  const rend = (md: string) => {
    const root = document.createElement('div');
    const r = renderMarkdownPreview(root, md);
    return { root, ...r };
  };

  it('rend titres, citations, listes, repères de page, formules, et bloque le HTML brut', () => {
    const { root, katexErrors } = rend('---\nstatut: a_verifier\n---\n# Titre\n## Sec\n> **Définition.** Soit $f$\n- a\n- b\n<!-- page 2 -->\ntexte $\\R$');
    expect(katexErrors).toEqual([]);
    expect(root.querySelector('h1')?.textContent).toBe('Titre');
    expect(root.querySelector('h2')?.textContent).toBe('Sec');
    expect(root.querySelector('blockquote .katex')).not.toBeNull();
    expect(root.querySelectorAll('ul li')).toHaveLength(2);
    expect(root.querySelector('.page-marker')?.textContent).toBe('Page 2');
    expect(root.textContent).not.toContain('statut');

    const bad = rend('# T\n<script>alert(1)</script> $\\inconnue$');
    expect(bad.root.querySelector('script')).toBeNull();
    expect(bad.root.textContent).toContain('<script>alert(1)</script>');
    expect(bad.katexErrors).toHaveLength(1);
  });

  it('rend gras, italique, code, liens sûrs, tableaux, listes numérotées, maths multilignes et encadrés pédagogiques', () => {
    const inline = rend('Texte **gras $a * b$**, *italique*, `code_id`, a_verifier, [doc](https://example.com) et [x](javascript:alert(1)).');
    expect(inline.katexErrors).toEqual([]);
    expect(inline.root.querySelector('strong')?.textContent).toContain('gras');
    expect(inline.root.querySelector('strong .katex')).not.toBeNull();
    expect(inline.root.querySelector('em')?.textContent).toBe('italique');
    expect(inline.root.querySelector('code')?.textContent).toBe('code_id');
    expect(inline.root.textContent).toContain('a_verifier');
    const links = inline.root.querySelectorAll('a');
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('href')).toBe('https://example.com');
    expect(inline.root.textContent).toContain('[x](javascript:alert(1))');

    const md = [
      '#### Sous-section', '', '1. Premier point', '2. Deuxième point', '',
      '| Fonction | Dérivée |', '| --- | --- |', '| $x^2$ | $2x$ |', '',
      '```python', 'x = 1 < 2', '```', '',
      '$$', '\\int_0^1 x\\,\\mathrm{d}x = \\frac{1}{2}', '$$', '', '---',
    ].join('\n');
    const rich = rend(md);
    expect(rich.katexErrors).toEqual([]);
    expect(rich.root.querySelector('h4')?.textContent).toBe('Sous-section');
    expect(rich.root.querySelectorAll('ol li')).toHaveLength(2);
    expect(rich.root.querySelectorAll('table thead th')).toHaveLength(2);
    expect(rich.root.querySelectorAll('table tbody td .katex')).toHaveLength(2);
    expect(rich.root.querySelector('pre code')?.textContent).toBe('x = 1 < 2');
    expect(rich.root.querySelector('.md-math-block .katex-display')).not.toBeNull();
    expect(rich.root.querySelector('hr')).not.toBeNull();

    const callouts = rend('> **Théorème (TVI).** Soit $f$ continue.\n> - Hypothèse $a < b$\n\n> **Piège.** Oublier la continuité.');
    const quotes = callouts.root.querySelectorAll('blockquote');
    expect(quotes).toHaveLength(2);
    expect(quotes[0].dataset.callout).toBe('theoreme');
    expect(quotes[0].querySelectorAll('li')).toHaveLength(1);
    expect(quotes[1].dataset.callout).toBe('piege');
  });
});

describe('saveCours, cours JSON & loadSources', () => {
  const meta = { matiere: 'maths', niveau: 'mpsi', chapitre: 'Dérivation', source: 'cours.pdf', statut: 'a_verifier' as const };

  it('saveCours écrit le cours, gère ConflictError et force', async () => {
    const mk = (impl = async () => ({ sha: 'n' })) => ({ writeFile: vi.fn(impl), readFile: vi.fn(async () => ({ content: '', sha: 'distant' })) });
    const repo = mk();
    const p = await saveCours(repo, { ...meta, chapitre: 'Continuité' }, '# Continuité');
    expect(p).toBe('corpus/cours/maths/continuite.md');
    const [path, content, opts] = repo.writeFile.mock.calls[0] as unknown as [string, string, { sha?: string }];
    expect(path).toBe(p);
    expect(content).toContain('statut: a_verifier');
    expect(opts.sha).toBeUndefined();

    const refus = mk(async () => { throw new ConflictError(); });
    await expect(saveCours(refus, meta, 'x')).rejects.toBeInstanceOf(ConflictError);
    const ok = mk();
    await saveCours(ok, meta, 'x', { force: true });
    expect((ok.writeFile.mock.calls[0] as unknown as [string, string, { sha?: string }])[2].sha).toBe('distant');
  });

  it('cours en JSON : sections, pages, formules, index, extraits et brief prérempli', async () => {
    const md = `intro libre\n\n# Dérivation\n<!-- page 1 -->\n## Définition\nSoit $f$ dérivable : $$f'(a)=\\lim_{h\\to0}\\frac{f(a+h)-f(a)}{h}$$\n<!-- page 2 -->\n## Théorème de Rolle\nSi $f(a)=f(b)$ alors il existe $c$ tel que $f'(c)=0$.\n## Théorème de Rolle\nRappel.\n## Vide\n`;
    const j = coursToJson(meta, md);
    expect(j.sections.map((s) => [s.niveau, s.titre])).toEqual([[1, 'Introduction'], [1, 'Dérivation'], [2, 'Définition'], [2, 'Théorème de Rolle'], [2, 'Théorème de Rolle']]);
    expect(j.sections.map((s) => s.id)).toEqual(['introduction', 'derivation', 'definition', 'theoreme-de-rolle', 'theoreme-de-rolle-2']);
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
    await expect(saveCours(repo, meta, '# D')).resolves.toBe('corpus/cours/maths/derivation.md');

    const items = buildIndex([
      { path: 'corpus/cours/maths/derivation.md', type: 'blob', sha: 'a' },
      { path: 'corpus/cours-json/maths/derivation.json', type: 'blob', sha: 'b' },
      { path: 'corpus/cours/maths/limites.md', type: 'blob', sha: 'c' },
    ] as never);
    expect(items.find((i) => i.slug === 'derivation')?.json).toBe('corpus/cours-json/maths/derivation.json');
    expect(items.find((i) => i.slug === 'limites')?.json).toBeUndefined();

    const brief = { id: 'b', matiere: 'maths', niveau: 'mpsi', chapitre: 'Dérivation', sujet: 'Théorème de Rolle' };
    expect(pickCourseSections([{ sections: jsonSections(j), statut: 'verifie' }], brief, 1)[0]).toContain('Rolle');
    expect(coursBrief('---\nmatiere: maths\nniveau: "mpsi"\nchapitre: "Dérivation"\n---\n# x', { matiere: 'maths', slug: 'derivation' })).toMatchObject({ matiere: 'maths', niveau: 'mpsi', chapitre: 'Dérivation', sujet: 'Dérivation', id: 'derivation' });
    expect(coursBrief('# sans en-tête', { matiere: 'physique', slug: 'optique-geometrique' })).toMatchObject({ matiere: 'physique', chapitre: 'optique geometrique' });
  });

  it('coursStatut et loadSources chargent la charte, les exemples et les extraits de cours', async () => {
    expect(coursStatut('---\nstatut: verifie\n---\n# x')).toBe('verifie');
    expect(coursStatut('---\nstatut: a_verifier\n---\n# x')).toBe('a_verifier');
    expect(coursStatut('# sans front matter')).toBe('a_verifier');

    const brief: Brief = { id: 'b', matiere: 'maths', niveau: 'mpsi', chapitre: 'Continuité', sujet: 'valeurs intermédiaires' };
    const fiche = (titre: string, matiere = 'maths') => JSON.stringify({ schema_version: '1.1', meta: { titre, matiere, niveau: 'mpsi', chapitre: 'C', statut: 'verifie' }, pages: [] });
    const files: Record<string, string> = {
      'charte.md': 'CHARTE',
      'corpus/json/maths/a.json': fiche('Valeurs intermédiaires'),
      'corpus/json/physique/b.json': fiche('Optique', 'physique'),
      'corpus/cours/maths/c.md': '---\nstatut: verifie\n---\n# C\n## TVI\nvaleurs intermédiaires validées',
    };
    const tree = Object.keys(files).map((path, i) => ({ path, type: 'blob' as const, sha: String(i) }));
    const repo = {
      listTree: vi.fn(async () => tree),
      readFile: vi.fn(async (p: string) => { if (!(p in files)) throw new NotFoundError(); return { content: files[p], sha: 's' }; }),
    };
    const s = await loadSources(repo, await openDb(), brief);
    expect(s.charte).toBe('CHARTE');
    expect(s.examples.map((f) => f.meta.titre)).toEqual(['Valeurs intermédiaires']);
    expect(s.sections[0]).toContain('validées');
  });
});
