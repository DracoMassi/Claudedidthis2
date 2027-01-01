import { PDFDocument } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { coursBrief } from '../src/lib/cours/brief';
import { buildCoursMd, checkMarkdown } from '../src/lib/cours/checks';
import { splitPdf, type Lot } from '../src/lib/cours/chunk';
import {
  extractCleanSvg,
  inferFigurePage,
  isSafeRasterDataUrl,
  parseFigureBlock,
  serializeFigureBlock,
  updateFigureInMarkdown,
} from '../src/lib/cours/figureBlocks';
import { descriptionToFigureSvg } from '../src/lib/cours/figureSvg';
import { existsSync, readFileSync } from 'node:fs';
import {
  applyFrenchMathTypography,
  deduplicateCoursMarkdown,
  detectDuplicateSections,
  findWideDisplayMath,
  nonEmptyPageMarkers,
  normalizeMathMacros,
  runPdfRecipeChecklist,
} from '../src/lib/cours/mathPdfKit';
import { coursJsonPath, coursToJson, jsonSections } from '../src/lib/cours/json';
import { extractCoursTitle, extractCoursToc, mergePdfScanPageBreaks, renderMarkdownPreview } from '../src/lib/cours/preview';
import { paginateCoursNodes, resolveCoursPdfTheme } from '../src/lib/export/coursPdf';
import { renderRich } from '../src/lib/render/rich';
import { ImportQueue } from '../src/lib/cours/queue';
import { captureCoursRenderSnapshot } from '../src/lib/cours/renderSnapshot';
import {
  auditAndRepairFinalCours,
  buildPdfLayoutPrompt,
  buildRepairPrompt,
  findIllisibleOffsets,
  optimizeCoursLayoutForPdf,
  pickIllisibleLots,
  proofreadScannedCoursWithGemini,
  quickCleanCoursMarkdown,
  repairCoursWithGemini,
  shouldAcceptRepairedMarkdown,
  splitCoursIntoChunks,
} from '../src/lib/cours/repair';
import { saveCours } from '../src/lib/cours/save';
import { normalizeSinglePageMarker, transcribeLot, transcriptionContextSignature, transcriptionPrompt, transcribeWithGemini } from '../src/lib/cours/transcribe';
import { checkPageMarkers, coverage, findEmptyPages, splitByPage, verifyLot } from '../src/lib/cours/verify';
import {
  buildWikipediaLinkPrompt,
  enrichCoursWikipediaWithGemini,
  isWikipediaFriendlyMatiere,
  splitTextWithWikipediaLinks,
} from '../src/lib/cours/wikipedia';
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

  it('le prompt cite la plage de pages et les règles de la spec §7.2 (y compris appui programme & manuels)', () => {
    const p = transcriptionPrompt(lot(1));
    expect(p).toContain('<!-- page N -->');
    expect(p).toContain('de 6 à 10');
    expect(p).toContain('[illisible]');
    expect(p).toContain('n’invente aucune hypothèse');
    expect(p).toContain('légende entre crochets');
    expect(p).toContain('$');

    const richPrompt = transcriptionPrompt(lot(1), {
      programme: 'BO MPSI : Filtre passe-bas',
      referenceLabels: ['Tout-en-un Physique (p. 12–16 / 80)'],
      referenceSnippets: ['### Tout-en-un\nGain en dB'],
      compareMode: true,
    });
    expect(richPrompt).toContain('PROGRAMME OFFICIEL & BORNES HORS-PROGRAMME');
    expect(richPrompt).toContain('Tout-en-un Physique');
    expect(richPrompt).toContain('MODE COMPARAISON CRITIQUE ACTIF');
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

  it('nettoie les résidus, localise les [illisible], sélectionne les lots source et répare via Gemini', async () => {
    const dirty = 'de 12 à 12\n<!-- page 7 -->\n2\\text{ème} ordre et $\\text{val}$ puis [illisible]\n\n\nfin';
    const cleaned = quickCleanCoursMarkdown(dirty, 'Filtrage');
    expect(cleaned).toContain('# Filtrage');
    expect(cleaned).not.toContain('de 12 à 12');
    expect(cleaned).toContain('2ème ordre');
    expect(cleaned).toContain('$\\text{val}$');

    const mdWithPages = '<!-- page 2 -->\nok\n<!-- page 7 -->\ntexte [illisible] fin\n<!-- page 12 -->\n[lot non transcrit : pages 11 à 15]';
    const hits = findIllisibleOffsets(mdWithPages);
    expect(hits).toHaveLength(2);
    expect(hits[0].page).toBe(7);
    expect(hits[1].page).toBe(12);

    const matchedLots = pickIllisibleLots(mdWithPages, [lot(0), lot(1), lot(2)], 2);
    expect(matchedLots.map((l) => l.index)).toEqual([1, 2]);

    const prompt = buildRepairPrompt({
      md: mdWithPages,
      problems: [{ code: 'lint', message: '1 passage [illisible] à relire' }],
      programme: 'BO MPSI Électrocinétique',
      referenceLabels: ['Manuel MPSI (p. 1–4)'],
      compareMode: true,
      userInstruction: 'Déchiffrer les symboles',
    });
    expect(prompt).toContain('BO MPSI Électrocinétique');
    expect(prompt).toContain('Déchiffrer les symboles');

    let sent: any;
    const fetchMock = vi.fn(async (_u: string, init?: RequestInit) => {
      sent = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '```markdown\n# Filtrage\nTexte réparé.\n```' }] } }] }),
        { status: 200 },
      );
    });
    const repaired = await repairCoursWithGemini({
      cfg: { key: 'K', models: ['gemini-2.5-flash'], fetchImpl: fetchMock as unknown as typeof fetch },
      md: mdWithPages,
      sourceLots: [lot(1)],
      referenceFiles: [{ mime: 'application/pdf', data: new Uint8Array([9, 8, 7]) }],
      programme: 'BO MPSI',
    });
    expect(repaired).toBe('# Filtrage\nTexte réparé.');
    expect(sent.contents[0].parts).toHaveLength(3);
    expect(sent.contents[0].parts[0].inlineData.mimeType).toBe('application/pdf');
    expect(sent.contents[0].parts[1].inlineData.data).toBe(btoa(String.fromCharCode(9, 8, 7)));
  });

  it('capture le rendu final (PNG + KaTeX) et auto-corrige avant affichage via auditAndRepairFinalCours', async () => {
    const raw = '<!-- page 1 -->\n## Intro\nFormule cassée $\\inconnue$ et [illisible]\n<!-- page 2 -->\nSuite du cours.';
    const snap = await captureCoursRenderSnapshot(raw, {
      title: 'Optique',
      matiere: 'physique',
      capturePngs: async (pages) => pages.map(() => new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' })),
    });
    expect(snap.pageCount).toBeGreaterThanOrEqual(1);
    expect(snap.problems.some((p) => p.code === 'katex')).toBe(true);
    expect(snap.renderedImages).toHaveLength(snap.pageCount);
    expect(snap.renderedImages[0].mime).toBe('image/png');

    // Refuse une réponse tronquée ou qui oublie une page
    expect(shouldAcceptRepairedMarkdown(raw, '<!-- page 1 -->\nCourt.')).toBe(false);
    expect(
      shouldAcceptRepairedMarkdown(
        raw,
        '# Optique\n<!-- page 1 -->\n## Intro\nFormule $x^2$ et mot clarifié\n<!-- page 2 -->\nSuite du cours.',
      ),
    ).toBe(true);

    let sentAudit: any;
    const fetchAudit = vi.fn(async (_u: string, init?: RequestInit) => {
      sentAudit = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    text: '# Optique\n<!-- page 1 -->\n## Intro\nFormule $x^2$ corrigée et indice $n$\n<!-- page 2 -->\nSuite du cours.',
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      );
    });

    const res = await auditAndRepairFinalCours({
      cfg: { key: 'K', models: ['gemini-2.5-flash'], fetchImpl: fetchAudit as unknown as typeof fetch },
      md: raw,
      title: 'Optique',
      matiere: 'physique',
      lots: [lot(0)],
      captureSnapshot: async () => snap,
    });
    expect(res.aiCorrected).toBe(true);
    expect(res.changed).toBe(true);
    expect(res.problemsAfter).toEqual([]);
    expect(res.md).toContain('$x^2$ corrigée');

    // Gemini a reçu à la fois la copie PNG du rendu final, le lot source et les diagnostics KaTeX
    const parts = sentAudit.contents[0].parts;
    expect(parts[0].inlineData.mimeType).toBe('image/png');
    expect(parts[1].inlineData.mimeType).toBe('application/pdf');
    expect(parts[2].text).toContain('COPIE DU RENDU FINAL JOINTE');
    expect(parts[2].text).toContain('PROBLÈMES DÉTECTÉS AUTOMATIQUEMENT SUR LE RENDU FINAL');

    // ImportQueue enregistre la version auto-corrigée tout en conservant finalBeforeMd pour annulation
    const db = await openDb();
    const q = new ImportQueue(db, async () => '');
    await q.enqueue('audit-1', [lot(0)]);
    await q.saveFinalResult('audit-1', res.md, { beforeMd: raw, note: 'Auto-corrigé' });
    expect(await q.markdown('audit-1')).toBe(res.md);
    expect(await q.finalAuditInfo('audit-1')).toEqual({
      audited: true,
      beforeMd: raw,
      note: 'Auto-corrigé',
    });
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

    const p4 = checkMarkdown('# T\nPrix 5 \\$ et 10 \\$.\n`echo $HOME $PATH`\n```bash\n# commentaire\necho $PATH [illisible]\n```\n');
    expect(p4).toEqual([]);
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
    expect(root.querySelector('.page-marker')).toBeNull();
    expect(root.textContent).not.toContain('statut');
    const explicit = document.createElement('div');
    renderMarkdownPreview(explicit, '<!-- page 2 -->\ntexte', { hidePageMarkers: false });
    expect(explicit.querySelector('.page-marker')?.textContent).toBe('Page 2');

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

  it('dessine les schémas/graphes SVG dans le cours, nettoie les résidus de lots et accepte \\j, \\jj, \\Arg, \\Arctan', () => {
    const md = [
      '# OS9 Filtrage linéaire',
      'de 15 à 15',
      '## de 23 à 23',
      '[de 25 à 25]',
      '## 1. Régime sinusoïdal',
      'Impédance $Z_C = \\frac{1}{\\jj C\\omega}$, phase $\\varphi = \\Arg(\\underline{H}) = -\\Arctan(\\omega/\\omega_c)$ et 2\\text{ème} cas.',
      '',
      '[Figure : circuit RC passe-bas avec u_e et u_s]',
      '',
      '[Schéma : diagramme de Bode en gain et phase passe-bas 1er ordre]',
      '',
      '[Figure : spectre harmonique d’un signal créneau]',
      '',
      '```circuit',
      '{ "legende": "RLC passe-bande", "composants": [{ "type": "L", "position": "serie", "label": "L" }, { "type": "R", "position": "parallele", "label": "R" }] }',
      '```',
      '',
      '```graphe',
      '{ "legende": "Parabole", "axes": { "x": { "min": -2, "max": 2 }, "y": { "min": 0, "max": 4 } }, "courbes": [{ "expr": "x^2", "label": "x²" }] }',
      '```',
    ].join('\n');

    const { root, katexErrors } = rend(md);
    expect(katexErrors).toEqual([]);
    expect(root.textContent).not.toContain('de 15 à 15');
    expect(root.textContent).not.toContain('de 23 à 23');
    expect(root.textContent).not.toContain('de 25 à 25');
    expect(root.textContent).not.toContain('\\text{ème}');
    expect(root.textContent).toContain('2ème cas');

    const figs = root.querySelectorAll('figure.md-figure');
    expect(figs).toHaveLength(5);
    figs.forEach((f) => {
      expect(f.querySelector('.md-figure-canvas svg')).not.toBeNull();
    });

    const toc = extractCoursToc(md);
    expect(toc).toEqual([
      { id: 'md-sec-0', level: 1, title: 'OS9 Filtrage linéaire' },
      { id: 'md-sec-1', level: 2, title: '1. Régime sinusoïdal' },
    ]);
    expect(root.querySelector('#md-sec-1')?.textContent).toBe('1. Régime sinusoïdal');

    const ill = rend('# Test\nFormule [illisible] puis [lot non transcrit : pages 4 à 6].');
    const marks = ill.root.querySelectorAll('mark.md-illisible');
    expect(marks).toHaveLength(2);
    expect(marks[0].textContent).toBe('[illisible]');
    expect(marks[1].textContent).toContain('lot non transcrit');
  });

  it('génère un vrai schéma SVG pour le crible d’Ératosthène (1 à 50 et borne dynamique)', () => {
    const svg50 = descriptionToFigureSvg("crible d'Ératosthène avec les nombres de 1 à 50");
    expect(svg50).not.toContain('SCHÉMA DU COURS');
    expect(svg50).toContain('Crible d’Ératosthène (1 à 50)');
    expect(svg50).toContain('Premiers (15)');
    expect(svg50).toContain('>47</text>');

    const svg30 = descriptionToFigureSvg('Crible de 1 à 30 : crible d’Ératosthène');
    expect(svg30).toContain('Crible d’Ératosthène (1 à 30)');
    expect(svg30).toContain('Premiers (10)');

    const svgDollar = descriptionToFigureSvg("crible d'Ératosthène avec les nombres de $1$ à $50$");
    expect(svgDollar).not.toContain('SCHÉMA DU COURS');
    expect(svgDollar).toContain('Crible d’Ératosthène (1 à 50)');

    const demoPreview = rend('> **Démonstration.** Par récurrence.\n\n[Figure : crible d’Ératosthène avec les nombres de $1$ à $50$]');
    expect(demoPreview.root.querySelector('blockquote')?.dataset.callout).toBe('demonstration');
    expect(demoPreview.root.querySelector('figcaption')?.textContent).toBe('Figure : crible d’Ératosthène avec les nombres de 1 à 50');
  });

  it('gère les blocs :::figure (mon schéma ↔ SVG généré), la génération SVG à la demande et l’export PDF propre', async () => {
    // 1. Prompt de transcription demande désormais du ```svg pour les schémas structurés
    const p = transcriptionPrompt(lot(0));
    expect(p).toContain('```svg');
    expect(p).toContain('viewBox="0 0 W H"');

    // 2. Sécurité URL raster et roundtrip :::figure
    const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    expect(isSafeRasterDataUrl(tinyPng)).toBe(true);
    expect(isSafeRasterDataUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeRasterDataUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);

    const sampleSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 240" width="100%" role="img" aria-label="Diagramme de Venn"><rect x="1" y="1" width="678" height="238" rx="12" fill="#FFFFFF"/><circle cx="280" cy="120" r="70" fill="none" stroke="#DD0033"/></svg>';
    const rawMd = '# Ensembles\n\n<!-- page 3 -->\nTexte avant.\n\n[Figure : diagramme de Venn A et B]\n\nTexte après.';
    expect(inferFigurePage(rawMd, 'diagramme de Venn A et B', 1)).toBe(3);

    // 3. Remplacement d'un [Figure : ...] par un bloc :::figure avec SVG généré puis ajout de l'original
    const withSvg = updateFigureInMarkdown(
      rawMd,
      { rawKind: 'placeholder', caption: 'Figure : diagramme de Venn A et B', desc: 'diagramme de Venn A et B' },
      (old) => ({ ...old, active: 'svg', svg: sampleSvg }),
    );
    expect(withSvg.updated).toBe(true);
    expect(withSvg.md).toContain(':::figure');
    expect(withSvg.md).toContain('active: svg');

    const withBoth = updateFigureInMarkdown(
      withSvg.md,
      { rawKind: 'block', blockIndex: 0, desc: 'diagramme de Venn A et B' },
      (old) => ({ ...old, active: 'original', original: tinyPng }),
    );
    expect(withBoth.updated).toBe(true);
    expect(withBoth.md).toContain('active: original');
    expect(withBoth.md).toContain(tinyPng);

    // checkMarkdown ignore le contenu de :::figure (pas de faux positifs KaTeX / lint)
    expect(checkMarkdown(withBoth.md)).toEqual([]);

    // 4. Parse / serialize roundtrip
    const inner = withBoth.md.split(':::figure')[1].split(':::')[0].trim().split('\n');
    const parsed = parseFigureBlock(inner);
    expect(parsed.active).toBe('original');
    expect(parsed.original).toBe(tinyPng);
    expect(parsed.svg).toContain('viewBox="0 0 680 240"');
    expect(serializeFigureBlock(parsed)).toContain('active: original');

    // 5. Rendu interactif avec bascule Mon schéma ↔ Schéma généré
    const onAction = vi.fn();
    const root = document.createElement('div');
    renderMarkdownPreview(root, withBoth.md, { onFigureAction: onAction, hasSource: true });
    const fig = root.querySelector<HTMLElement>('figure[data-figure-kind="block"]');
    expect(fig?.dataset.figureActive).toBe('original');
    expect(fig?.querySelector('img.md-figure-img')).not.toBeNull();
    const btns = [...root.querySelectorAll<HTMLButtonElement>('.md-figure-toggle button')];
    expect(btns.map((b) => b.textContent)).toEqual(['Mon schéma', 'Schéma généré']);
    btns[1].click();
    expect(fig?.dataset.figureActive).toBe('svg');
    expect(fig?.querySelector('svg')).not.toBeNull();
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ kind: 'switch', choice: 'svg', blockIndex: 0 }));

    // 6. Export PDF (hidePageMarkers: true) masque les boutons d'action et garde le choix utilisateur
    const pdfRoot = document.createElement('div');
    renderMarkdownPreview(pdfRoot, withBoth.md, { hidePageMarkers: true });
    expect(pdfRoot.querySelector('.md-figure-actions')).toBeNull();
    expect(pdfRoot.querySelector('img.md-figure-img')).not.toBeNull();

    // 7. extractCleanSvg extrait et nettoie le SVG
    expect(extractCleanSvg(`\`\`\`svg\n${sampleSvg.replace('<svg ', '<svg onclick="alert(1)" ')}\n\`\`\``)).not.toContain('onclick');
    expect(extractCleanSvg(`\`\`\`svg\n${sampleSvg}\n\`\`\``)).toContain('viewBox="0 0 680 240"');
  });

  it('applique le kit typographique CPGE (macros, micro-typo, doublons, équations larges et checklist PDF)', () => {
    const raw = [
      '# Arithmétique',
      'Soit $x \\in \\mathbb{R}$, $n \\in \\mathbb{N}^*$, $\\operatorname{Card}(E) = \\varepsilon$.',
      'Crible ($276$ av. J.-C. - $194$ av. J.-C.) : nombres de $1$ à $50$ !',
      'Budget : $4000\\text{€}$.',
      '## III. Nombres premiers',
      '$$\\forall n \\ge 2, \\exists k \\in \\mathbb{N}^*, \\exists(a_1,\\dots,a_k) \\in (\\mathbb{N}^*)^k, \\exists!(p_1 < \\dots < p_k),\\; n = \\prod_{i=1}^k p_i^{a_i}$$',
      '## III. Nombres premiers',
      '```tex',
      '\\mathbb{R}',
      '```',
      '## III. Nombres premiers',
    ].join('\n');

    expect(normalizeMathMacros(raw)).toContain('$x \\in \\R$');
    expect(normalizeMathMacros(raw)).toContain('\\card(E) = \\eps');
    expect(normalizeMathMacros(raw)).toContain('```tex\n\\mathbb{R}\n```');

    const typo = applyFrenchMathTypography(raw);
    expect(typo).toContain('276 av. J.-C.');
    expect(typo).toContain('de 1 à 50\u00A0!');
    expect(typo).toContain('4000 €');

    const dups = detectDuplicateSections(raw);
    expect(dups).toHaveLength(1);
    expect(dups[0]).toMatchObject({ title: 'III. Nombres premiers', count: 3 });

    const wide = findWideDisplayMath(raw);
    expect(wide).toHaveLength(1);
    expect(findWideDisplayMath('$$\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}$$')).toEqual([]);

    const report = runPdfRecipeChecklist(raw);
    expect(report.duplicates).toHaveLength(1);
    expect(report.wideMath).toHaveLength(1);
    expect(checkMarkdown(raw).some((p) => p.message.includes('Section dupliquée (3×)'))).toBe(true);

    const layoutPrompt = buildPdfLayoutPrompt({ md: raw, title: 'Arithmétique', matiere: 'maths' });
    expect(layoutPrompt).toContain('MÉTHODE EN 4 PASSES VERROUILLÉE');
    expect(layoutPrompt).toContain('PASSE 2');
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

  it('optimizeCoursLayoutForPdf envoie les captures A4 à Gemini, garde les marqueurs de page et saveCours déplace oldPath', async () => {
    const prompt = buildPdfLayoutPrompt({
      md: '# Filtres\n<!-- page 1 -->\nLong paragraphe dense.',
      title: 'Filtres',
      matiere: 'physique',
      pageCount: 2,
      hasRenderedImages: true,
    });
    expect(prompt).toContain('MISE EN PAGE');
    expect(prompt).toContain('ENCADRÉS PÉDAGOGIQUES STANDARDISÉS');
    expect(prompt).toContain('2 pages actuelles');

    const seen: any[] = [];
    const fetchMock = vi.fn(async (_u: string, init?: RequestInit) => {
      seen.push(JSON.parse(String(init?.body)));
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    text: '# Filtres\n<!-- page 1 -->\n\n## 1. Fonction de transfert\n\n> **Définition.** Filtre passe-bas du 1er ordre.\n\n$$\nH(\\jj\\omega) = \\frac{1}{1 + \\jj \\omega / \\omega_c}\n$$',
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      );
    });

    const captureSnapshot = vi
      .fn()
      .mockResolvedValueOnce({
        problems: [],
        pageCount: 2,
        renderedImages: [{ mime: 'image/png', data: new Uint8Array([10, 20, 30]), page: 1 }],
      })
      .mockResolvedValueOnce({
        problems: [],
        pageCount: 1,
        renderedImages: [],
      });

    const result = await optimizeCoursLayoutForPdf({
      cfg: { key: 'K', models: ['gemini-2.5-flash'], fetchImpl: fetchMock as unknown as typeof fetch },
      md: '<!-- page 1 -->\nUn long bloc compact sur les filtres.',
      title: 'Filtres',
      matiere: 'physique',
      captureSnapshot,
    });

    expect(result.aiOptimized).toBe(true);
    expect(result.pagesBefore).toBe(2);
    expect(result.pagesAfter).toBe(1);
    expect(result.md).toContain('> **Définition.**');
    expect(seen[0].contents[0].parts[0].inlineData.mimeType).toBe('image/png');
    expect(seen[0].contents[0].parts[1].text).toContain('MISE EN PAGE');

    const { CorpusStore } = await import('../src/lib/storage/corpus');
    const corpus = new CorpusStore(await openDb(), null);
    const p1 = await saveCours(corpus, { matiere: 'maths', niveau: 'mpsi', chapitre: 'Filtres', source: 'poly', statut: 'verifie' }, '# Filtres\nTexte');
    const r1 = await corpus.readFile(p1);
    const p2 = await saveCours(
      corpus,
      { matiere: 'physique', niveau: 'pcsi', chapitre: 'Filtres', source: 'poly', statut: 'verifie' },
      '# Filtres\nTexte',
      { baseSha: r1.sha, oldPath: p1 },
    );
    expect(p2).toBe('corpus/cours/physique/filtres.md');
    await expect(corpus.readFile(p1)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('lie automatiquement les références philo/histoire à Wikipédia (1re occurrence, hors titres/formules) et enrichit via Gemini', async () => {
    expect(isWikipediaFriendlyMatiere('philosophie')).toBe(true);
    expect(isWikipediaFriendlyMatiere('histoire')).toBe(true);
    expect(isWikipediaFriendlyMatiere('lettres')).toBe(true);
    expect(isWikipediaFriendlyMatiere('maths')).toBe(false);
    expect(isWikipediaFriendlyMatiere('physique')).toBe(false);

    const seen = new Set<string>();
    const segs = splitTextWithWikipediaLinks(
      "Emmanuel Kant formule l'impératif catégorique. Kant s'oppose à Hegel mais Kant reste central.",
      seen,
    );
    const wikiLinks = segs.filter((s) => s.kind === 'wiki');
    expect(wikiLinks.map((w) => [w.label, w.url])).toEqual([
      ['Emmanuel Kant', 'https://fr.wikipedia.org/wiki/Emmanuel_Kant'],
      ['impératif catégorique', 'https://fr.wikipedia.org/wiki/Imp%C3%A9ratif_cat%C3%A9gorique'],
      ['Hegel', 'https://fr.wikipedia.org/wiki/Georg_Wilhelm_Friedrich_Hegel'],
    ]);

    const philoMd = [
      '# Emmanuel Kant et la morale',
      'Pour Emmanuel Kant, la Révolution française éclaire la Guerre froide des idées. Kant écrit aussi $x + Kant$.',
      'Déjà lié : [Platon](https://fr.wikipedia.org/wiki/Platon) et encore Platon.',
    ].join('\n');

    const rootPhilo = document.createElement('div');
    const rPhilo = renderMarkdownPreview(rootPhilo, philoMd, { matiere: 'philosophie' });
    expect(rPhilo.katexErrors).toEqual([]);
    // Les titres # et formules $...$ ne sont pas transformés en liens
    expect(rootPhilo.querySelector('h1 a')).toBeNull();
    expect(rootPhilo.querySelector('.katex a')).toBeNull();
    // 1re occurrence liée, 2e occurrence de Kant / Platon non dupliquée
    const anchors = [...rootPhilo.querySelectorAll<HTMLAnchorElement>('a.wiki-link')];
    expect(anchors.map((a) => a.href)).toEqual([
      'https://fr.wikipedia.org/wiki/Emmanuel_Kant',
      'https://fr.wikipedia.org/wiki/R%C3%A9volution_fran%C3%A7aise',
      'https://fr.wikipedia.org/wiki/Guerre_froide',
      'https://fr.wikipedia.org/wiki/Platon',
    ]);
    expect(rPhilo.wikiLinkCount).toBe(4);

    // En maths par défaut, pas d'auto-liens (sauf activation explicite wikipediaLinks: true)
    const rootMaths = document.createElement('div');
    const rMaths = renderMarkdownPreview(rootMaths, 'Blaise Pascal et Descartes en géométrie.', { matiere: 'maths' });
    expect(rMaths.wikiLinkCount).toBe(0);
    expect(rootMaths.querySelectorAll('a.wiki-link')).toHaveLength(0);

    const rootMathsForced = document.createElement('div');
    const rMathsForced = renderMarkdownPreview(rootMathsForced, 'Blaise Pascal et Descartes.', { matiere: 'maths', wikipediaLinks: true });
    expect(rMathsForced.wikiLinkCount).toBe(2);

    // Enrichissement Gemini ciblant des auteurs/œuvres de niche + garde shouldAcceptRepairedMarkdown
    const prompt = buildWikipediaLinkPrompt({
      md: '# Morale\nChez Lévinas, autrui prime.',
      title: 'Morale',
      matiere: 'philosophie',
    });
    expect(prompt).toContain('https://fr.wikipedia.org/wiki/');
    expect(prompt).toContain('PREMIÈRE occurrence');

    const baseMd = '# Éthique et altérité\n<!-- page 1 -->\nChez Vladimir Jankélévitch, le presque-rien éclaire la morale contemporaine.';
    const fetchMock = vi.fn(async () => new Response(
      JSON.stringify({
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [
                {
                  text: '# Éthique et altérité\n<!-- page 1 -->\nChez [Vladimir Jankélévitch](https://fr.wikipedia.org/wiki/Vladimir_Jank%C3%A9l%C3%A9vitch), le presque-rien éclaire la morale contemporaine.',
                },
              ],
            },
          },
        ],
      }),
      { status: 200 },
    ));
    const enriched = await enrichCoursWikipediaWithGemini({
      cfg: { key: 'K', models: ['gemini-2.5-flash'], fetchImpl: fetchMock as unknown as typeof fetch },
      md: baseMd,
      title: 'Altérité',
      matiere: 'philosophie',
    });
    expect(enriched.changed).toBe(true);
    expect(enriched.linkedCount).toBe(1);
    expect(enriched.md).toContain('https://fr.wikipedia.org/wiki/Vladimir_Jank%C3%A9l%C3%A9vitch');
  });

  it('exige phrases compréhensibles, majuscules et correction des [illisible] lors de la relecture de scan', async () => {
    const tPrompt = transcriptionPrompt(lot(0));
    expect(tPrompt).toContain('majuscules');
    expect(tPrompt).toContain('Corrige uniquement l’orthographe, la casse');

    const rPrompt = buildRepairPrompt({ md: 'texte sans majuscule [illisible].' });
    expect(rPrompt).toContain('RELECTURE PHRASE PAR PHRASE');
    expect(rPrompt).toContain('majuscules');

    const fetchProof = vi.fn(async () => new Response(
      JSON.stringify({
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [
                {
                  text: '# Révolution française\nLa Déclaration des droits de l’homme pose les principes d’égalité devant la loi.',
                },
              ],
            },
          },
        ],
      }),
      { status: 200 },
    ));

    const res = await proofreadScannedCoursWithGemini({
      cfg: { key: 'K', models: ['gemini-2.5-flash'], fetchImpl: fetchProof as unknown as typeof fetch },
      md: 'la declaration des droits de l’homme pose [illisible] d’égalité devant la loi.',
      title: 'Révolution française',
      matiere: 'histoire',
      captureSnapshot: async () => ({ problems: [], pageCount: 1, renderedImages: [] }),
    });
    expect(res.changed).toBe(true);
    expect(res.remainingIllisibles).toBe(0);
    expect(res.md).toContain('La Déclaration des droits de l’homme');
  });

  it('masque les repères Page N en PDF en recollant les phrases coupées, accepte € dans KaTeX et rend les notes en marge/schémas', () => {
    const splitScan = [
      '---',
      'matiere: anglais',
      'niveau: cpge',
      'chapitre: A Room of One’s Own — Virginia Woolf',
      '---',
      '# A Room of One’s Own',
      '',
      '<!-- page 1 -->',
      'Pour écrire, une femme doit disposer d’environ $\\approx 4000\\text{€ par mois}$ ainsi',
      '<!-- page 2 -->',
      'que d’une chambre à soi.',
      '',
      '<!-- page 3 -->',
      '[Note en marge : Citation de Woolf, 1929]',
      '',
      '[Schéma généalogique]',
    ].join('\n');

    expect(extractCoursTitle(splitScan, 'virginia-woolf')).toBe('A Room of One’s Own — Virginia Woolf');

    const merged = mergePdfScanPageBreaks(splitScan);
    expect(merged).not.toContain('<!-- page');
    expect(merged).toContain('ainsi que d’une chambre à soi.');

    const katexErrs: string[] = [];
    renderRich('Budget : $\\approx 4000\\text{€}$ et à l’été.', katexErrs);
    expect(katexErrs).toEqual([]);
    expect(checkMarkdown(splitScan).some((p) => p.code === 'katex')).toBe(false);

    // En édition/aperçu normal, Page N reste visible ; en mode PDF (hidePageMarkers: true), Page N disparaît et la phrase est recollée
    const rootEditor = document.createElement('div');
    renderMarkdownPreview(rootEditor, splitScan, { matiere: 'anglais', hidePageMarkers: false });
    expect(rootEditor.querySelectorAll('.page-marker').length).toBeGreaterThanOrEqual(2);
    expect(rootEditor.querySelector('.md-margin-note')?.textContent).toContain('Citation de Woolf, 1929');
    expect(rootEditor.querySelector('.md-figure svg')).not.toBeNull();

    const rootPdf = document.createElement('div');
    const resPdf = renderMarkdownPreview(rootPdf, splitScan, { matiere: 'anglais', hidePageMarkers: true, wikipediaLinks: false });
    expect(resPdf.katexErrors).toEqual([]);
    expect(rootPdf.querySelectorAll('.page-marker')).toHaveLength(0);
    expect(rootPdf.textContent).toContain('ainsi que d’une chambre à soi.');
  });

  it('choisit la typographie PDF et les prompts selon la matière, et découpe un long paragraphe sans page quasi vide', () => {
    expect(resolveCoursPdfTheme('philosophie', 'auto')).toBe('serif');
    expect(resolveCoursPdfTheme('anglais', 'auto')).toBe('serif');
    expect(resolveCoursPdfTheme('maths', 'auto')).toBe('sans');
    expect(resolveCoursPdfTheme('physique', 'auto')).toBe('sans');
    expect(resolveCoursPdfTheme('philosophie', 'hybride')).toBe('hybride');
    expect(resolveCoursPdfTheme('maths', 'serif')).toBe('serif');

    const humPrompt = buildPdfLayoutPrompt({
      md: '# Virginia Woolf\nTexte.',
      title: 'Virginia Woolf',
      matiere: 'anglais',
      niveau: 'cpge',
      pageCount: 6,
      hasRenderedImages: false,
    });
    expect(humPrompt).toContain('lettres & sciences humaines');
    expect(humPrompt).toContain('4000\\text{€}');
    expect(humPrompt).not.toContain('prépa MPSI');

    const stemPrompt = buildPdfLayoutPrompt({
      md: '# Optique\nTexte.',
      title: 'Optique',
      matiere: 'physique',
      niveau: 'mpsi',
      pageCount: 3,
      hasRenderedImages: false,
    });
    expect(stemPrompt).toContain('polycopiés scientifiques A4');
    expect(stemPrompt).toContain('ENCADRÉS PÉDAGOGIQUES');

    // Pagination avec découpage de long paragraphe dans jsdom (hauteurs mesurées via getBoundingClientRect)
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('cours-pdf-flow')) {
        const total = [...this.children].reduce((sum, ch) => sum + ch.getBoundingClientRect().height, 0);
        return { height: total, width: 674, top: 0, left: 0, bottom: total, right: 674, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
      }
      if (/^H[1-4]$/.test(this.tagName)) {
        return { height: 44, width: 674, top: 0, left: 0, bottom: 44, right: 674, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
      }
      if (this.tagName === 'P') {
        const words = (this.textContent ?? '').trim().split(/\s+/).filter(Boolean).length;
        const h = Math.max(28, words * 7);
        return { height: h, width: 674, top: 0, left: 0, bottom: h, right: 674, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
      }
      return { height: 0, width: 0, top: 0, left: 0, bottom: 0, right: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    });

    try {
      const stage = document.createElement('div');
      const h2 = document.createElement('h2');
      h2.textContent = '1. Contexte historique';

      const longP = document.createElement('p');
      const sentences = Array.from({ length: 24 }, (_, idx) => `Phrase numéro ${idx + 1} sur la liberté financière et littéraire.`);
      longP.textContent = sentences.join(' ');

      const p2 = document.createElement('p');
      p2.textContent = 'Paragraphe final autonome.';

      const shells = paginateCoursNodes([h2, longP, p2], stage, {
        title: 'A Room of One’s Own',
        matiere: 'anglais',
        theme: 'serif',
      });

      expect(shells.length).toBeGreaterThanOrEqual(2);
      expect(shells[0].flow.querySelector('h2')?.textContent).toBe('1. Contexte historique');
      expect(shells[0].flow.querySelector('p')?.textContent).toContain('Phrase numéro 1');
      expect(shells[1].flow.querySelector('p')?.classList.contains('is-split-tail')).toBe(true);
      expect(shells.at(-1)?.flow.textContent).toContain('Paragraphe final autonome.');
    } finally {
      rectSpy.mockRestore();
    }
  });

  it('découpe proprement les longs cours hors code/$$, rejette MAX_TOKENS et répare sans perte', async () => {
    // 1. splitCoursIntoChunks ne coupe ni un bloc ``` ni un bloc $$...$$
    const longBody = 'Paragraphe détaillé sur la convergence des suites adjacentes. '.repeat(80);
    const mdMath = [
      '# Suites',
      '<!-- page 1 -->',
      '## 1. Définitions',
      longBody,
      '$$',
      'u_n = \\sum_{k=1}^n \\frac{1}{k^2}\n' + longBody.slice(0, 600),
      '$$',
      '<!-- page 2 -->',
      '## 2. Applications',
      longBody,
    ].join('\n\n');
    const chunks = splitCoursIntoChunks(mdMath, 5200);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    for (const c of chunks) {
      expect((c.match(/\$\$/g) ?? []).length % 2).toBe(0);
    }
    expect(chunks.join('\n')).toContain('## 2. Applications');

    // 2. shouldAcceptRepairedMarkdown rejette une perte >22% sur un cours long (sections distinctes) ou la disparition des titres
    const multiSection = Array.from(
      { length: 6 },
      (_, i) =>
        `## Section ${i + 1}\n` +
        `Théorème ${i + 1} sur les suites, séries et espaces vectoriels de dimension ${i + 2}. `.repeat(6),
    ).join('\n\n');
    expect(shouldAcceptRepairedMarkdown(multiSection, multiSection.slice(0, Math.floor(multiSection.length * 0.6)))).toBe(false);

    // 3. finishReason MAX_TOKENS lève TruncatedError en réparation, layout PDF et Wikipédia
    const maxTokensFetch = vi.fn(async () => new Response(
      JSON.stringify({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '# Suites\nCoupé...' }] } }] }),
      { status: 200 },
    ));
    const cfgMax = { key: 'K', models: ['gemini-2.5-flash'], fetchImpl: maxTokensFetch as unknown as typeof fetch };
    await expect(repairCoursWithGemini({ cfg: cfgMax, md: '# Suites\nTexte court.' })).rejects.toBeInstanceOf(TruncatedError);
    await expect(
      optimizeCoursLayoutForPdf({
        cfg: cfgMax,
        md: '# Suites\nTexte court.',
        captureSnapshot: async () => ({ problems: [], pageCount: 1, renderedImages: [] }),
      }),
    ).rejects.toBeInstanceOf(TruncatedError);
    await expect(enrichCoursWikipediaWithGemini({ cfg: cfgMax, md: '# Kant\nCritique de la raison pure.' })).rejects.toBeInstanceOf(TruncatedError);

    // 4. Un cours > 9500 chars est réparé tronçon par tronçon sans perdre les sections
    const veryLong = [
      '<!-- page 1 -->\n## Partie 1\n' + 'Démonstration détaillée sur les séries entières. '.repeat(130),
      '<!-- page 2 -->\n## Partie 2\n' + 'Critère de d’Alembert et rayon de convergence. '.repeat(130),
    ].join('\n\n');
    let chunkCalls = 0;
    const chunkFetch = vi.fn(async (_u: string, init?: RequestInit) => {
      chunkCalls++;
      const body = JSON.parse(String(init?.body));
      const promptText: string = body.contents[0].parts.at(-1).text;
      const slice = promptText.split('=== COURS À RÉPARER ===\n')[1].split('\n\nRéponds uniquement')[0];
      return new Response(
        JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: slice.replace('détaillée', 'rigoureuse') }] } }] }),
        { status: 200 },
      );
    });
    const repairedLong = await repairCoursWithGemini({
      cfg: { key: 'K', models: ['gemini-2.5-flash'], fetchImpl: chunkFetch as unknown as typeof fetch },
      md: veryLong,
    });
    expect(chunkCalls).toBeGreaterThanOrEqual(2);
    expect(repairedLong).toContain('## Partie 1');
    expect(repairedLong).toContain('## Partie 2');
    expect(repairedLong).toContain('rigoureuse');
  });

  it('déduplique proprement les répétitions de scan (dont arithmetique_54e646f7.md) et autorise la déduplication en réparation Gemini', async () => {
    const prompt = buildRepairPrompt({ md: '## III. Nombres premiers\nTexte.' });
    expect(prompt).toContain('NE COMPLÈTE PAS');
    expect(prompt).toContain('supprime le doublon');

    const emptyPagesMd = '<!-- page 1 -->\nContenu\n<!-- page 6 -->\n<!-- page 7 -->\n<!-- page 8 -->\n<!-- page 2 -->\nSuite';
    expect(nonEmptyPageMarkers(emptyPagesMd)).toEqual([1, 2]);
    const cleanedEmpty = deduplicateCoursMarkdown(emptyPagesMd);
    expect(cleanedEmpty.removedEmptyPages).toBe(3);
    expect(cleanedEmpty.md).not.toContain('<!-- page 6 -->');
    expect(cleanedEmpty.md).toContain('<!-- page 1 -->');
    expect(cleanedEmpty.md).toContain('<!-- page 2 -->');

    // Test réel sur le fichier attaché s'il est présent dans le workspace
    const samplePath = 'public/assets/aistudio/arithmetique_54e646f7.md';
    if (existsSync(samplePath)) {
      const raw = readFileSync(samplePath, 'utf8');
      const res = deduplicateCoursMarkdown(raw);
      expect(res.changed).toBe(true);
      expect(res.removedSections).toBeGreaterThanOrEqual(1);
      expect(res.removedBlocks).toBeGreaterThanOrEqual(10);
      expect(res.removedEmptyPages).toBeGreaterThanOrEqual(5);
      // Aucun titre répété ne subsiste
      expect(detectDuplicateSections(res.md)).toEqual([]);
      // Les pages vides 6..10 ont disparu
      for (const p of [6, 7, 8, 9, 10]) {
        expect(res.md).not.toContain(`<!-- page ${p} -->`);
      }
      // Tous les contenus uniques majeurs et tableaux de divisions sont préservés
      expect(res.md).toContain('## I. Divisibilité');
      expect(res.md).toContain('## II. Congruences modulo un entier naturel non nul $n$');
      expect(res.md.match(/^## III\. Nombres premiers$/gm)).toHaveLength(1);
      expect(res.md).toContain('décomposition en facteurs premiers');
      expect(res.md).toContain('840 & 2');
      expect(res.md).toContain('419 & 7');
      expect(res.md).toContain('419 & 13');
      expect(res.md).toContain('419 & 17');
      expect(res.md).toContain('419 & 19');
      expect(res.md).toContain('Remarque (BO).');
      expect(res.md).toContain('## 2. Propriétés du PGCD');
      expect(res.md).toContain('Théorème de Bachet-Bézout');
      expect(res.md).toContain('Théorème de Gauss');
      expect(res.md).toContain('Valuations $p$-adiques');
      expect(res.md).toContain('Petit théorème de Fermat');
      // La figure Crible d'Ératosthène n'est plus répétée 3×
      expect(res.md.match(/\[Figure : crible d'Ératosthène/gi)).toHaveLength(1);
      // Idempotence : une 2e passe ne retire rien de plus
      expect(deduplicateCoursMarkdown(res.md).changed).toBe(false);
      // shouldAcceptRepairedMarkdown accepte la version dédupliquée même si >22% plus courte !
      expect(shouldAcceptRepairedMarkdown(raw, res.md)).toBe(true);
      // Mais rejette toujours une vraie troncature des chapitres uniques
      expect(shouldAcceptRepairedMarkdown(raw, res.md.slice(0, Math.floor(res.md.length * 0.4)))).toBe(false);

      // repairCoursWithGemini déduplique AVANT le découpage : Gemini ne reçoit donc pas les 3 copies dupliquées
      const seenChunks: string[] = [];
      const mockFetch = vi.fn(async (_u: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body));
        const text: string = body.contents[0].parts.at(-1).text;
        const slice = text.split('=== COURS À RÉPARER ===\n')[1].split('\n\nRéponds uniquement')[0];
        seenChunks.push(slice);
        return new Response(
          JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: slice }] } }] }),
          { status: 200 },
        );
      });
      const repaired = await repairCoursWithGemini({
        cfg: { key: 'K', models: ['gemini-3.5-flash-lite'], fetchImpl: mockFetch as unknown as typeof fetch },
        md: raw,
      });
      const joinedSent = seenChunks.join('\n');
      expect(joinedSent.match(/^## III\. Nombres premiers$/gm)).toHaveLength(1);
      expect(detectDuplicateSections(repaired)).toEqual([]);
    }
  });

  it('empêche le saut/décalage des pages 6–10 : mapping explicite, détection de pages vides, reprise page par page et plafond 8 Mo', async () => {
    // 1. Prompt explicite pour les lots extraits (ex. pages 6 à 10) et pour les pages isolées
    const pMulti = transcriptionPrompt(lot(1));
    expect(pMulti).toContain('page 1 du fichier = <!-- page 6 -->');
    expect(pMulti).toContain('page 5 du fichier = <!-- page 10 -->');
    expect(pMulti).toContain('ne recommence JAMAIS à <!-- page 1 -->');

    const pSingle = transcriptionPrompt({ index: 1, fromPage: 7, toPage: 7, data: new Uint8Array([1]) });
    expect(pSingle).toContain('UNIQUEMENT la page 7');

    // 2. Normalisation déterministe d'un marqueur de page unique (corrige <!-- page 1 --> renvoyé à la place de 7)
    expect(normalizeSinglePageMarker('<!-- page 1 -->\n## IV. Divisibilité', 7)).toBe('<!-- page 7 -->\n## IV. Divisibilité');
    expect(await transcribeLot({ index: 1, fromPage: 8, toPage: 8, data: new Uint8Array([1]) }, { llm: async () => '<!-- page 3 -->\nPreuve.' })).toBe('<!-- page 8 -->\nPreuve.');

    // 3. findEmptyPages & verifyLot détectent les pages vides même sans couche texte (scan)
    const emptyLotMd = '<!-- page 6 -->\n<!-- page 7 -->\n<!-- page 8 -->\nContenu réel suffisant pour la page 8.';
    expect(findEmptyPages(emptyLotMd, { fromPage: 6, toPage: 8 })).toEqual([6, 7]);
    const chkEmpty = await verifyLot({ index: 1, fromPage: 6, toPage: 8, data: new Uint8Array([1]) }, emptyLotMd, { extractText: async () => null });
    expect(chkEmpty.state).toBe('suspect');
    expect(chkEmpty.empty).toEqual([6, 7]);

    // 4. Reprise automatique page par page sur pages vides (ne relance que les pages vides)
    const pdf3 = await splitPdf(await pdfDe(3), 3);
    const shiftedLot: Lot = { ...pdf3[0], index: 1, fromPage: 6, toPage: 8 };
    const seenRanges: [number, number][] = [];
    const q1 = new ImportQueue(
      await openDb(),
      async (l) => {
        seenRanges.push([l.fromPage, l.toPage]);
        if (l.fromPage === 6 && l.toPage === 8) {
          return '<!-- page 6 -->\n<!-- page 7 -->\n<!-- page 8 -->\nTexte valide et complet pour la page huit.';
        }
        return `<!-- page 1 -->\nContenu retranscrit pour la page ${l.fromPage}.`;
      },
      (l, md) => verifyLot(l, md, { extractText: async () => null }),
    );
    await q1.enqueue('recover-empty', [shiftedLot]);
    expect(await q1.run('recover-empty')).toBe('done');
    expect(seenRanges).toEqual([[6, 8], [6, 6], [7, 7]]);
    const out1 = await q1.markdown('recover-empty');
    expect(out1).toContain('<!-- page 6 -->\nContenu retranscrit pour la page 6.');
    expect(out1).toContain('<!-- page 7 -->\nContenu retranscrit pour la page 7.');
    expect(out1).toContain('<!-- page 8 -->\nTexte valide et complet pour la page huit.');
    expect((await q1.lotInfos('recover-empty'))[0]).toMatchObject({ state: 'ok', split: true });

    // 5. Reprise complète si numérotation décalée (ex. Gemini repart à <!-- page 1 -->) + isolation d'une page en échec
    const seenShifted: [number, number][] = [];
    const q2 = new ImportQueue(
      await openDb(),
      async (l) => {
        seenShifted.push([l.fromPage, l.toPage]);
        if (l.fromPage === 6 && l.toPage === 8) {
          return '<!-- page 1 -->\nTexte décalé\n<!-- page 2 -->\nSuite décalée';
        }
        if (l.fromPage === 7 && l.toPage === 7) throw new BlockedError('SAFETY');
        return `<!-- page 1 -->\nTexte récupéré pour la page ${l.fromPage}.`;
      },
      (l, md) => verifyLot(l, md, { extractText: async () => null }),
    );
    await q2.enqueue('recover-shifted', [shiftedLot]);
    expect(await q2.run('recover-shifted')).toBe('done');
    expect(seenShifted).toEqual([[6, 8], [6, 6], [7, 7], [8, 8]]);
    const out2 = await q2.markdown('recover-shifted');
    expect(out2).toContain('<!-- page 6 -->\nTexte récupéré pour la page 6.');
    expect(out2).toContain('[page 7 non transcrite]');
    expect(out2).toContain('<!-- page 8 -->\nTexte récupéré pour la page 8.');
    expect((await q2.lotInfos('recover-shifted'))[0]).toMatchObject({ state: 'suspect', split: true });

    // 6. Signature de cache v2 (invalide d'anciens lots potentiellement empoisonnés)
    expect(await transcriptionContextSignature()).toContain('"v":2');

    // 7. Plafonnement en octets sur le vrai PDF Polynômes (si présent dans le workspace)
    const polyPath = 'public/assets/aistudio/Polyno_mes_a502517e.pdf';
    if (existsSync(polyPath)) {
      const buf = readFileSync(polyPath);
      const ab = Uint8Array.from(buf).buffer;
      const capped = await splitPdf(ab, 5, { maxLotBytes: 8 * 1024 * 1024 });
      expect(capped.length).toBeGreaterThan(4);
      expect(capped[0].fromPage).toBe(1);
      expect(capped.at(-1)?.toPage).toBe(18);
      for (const l of capped) {
        expect(l.data.byteLength).toBeLessThanOrEqual(8 * 1024 * 1024);
      }
    }
  });
});

describe('Pipeline schémas universel (nettoyage polycopié & QA géométrique)', () => {
  it('blanchit un fond papier grisé tout en préservant l’encre sombre et colorée', async () => {
    const { cleanScanPixels } = await import('../src/lib/cours/figureQuality');
    // 4 pixels de fond grisé (210, 210, 208), 1 pixel noir (20, 20, 20), 1 pixel rouge (210, 20, 40)
    const src = new Uint8ClampedArray([
      210, 210, 208, 255,
      208, 209, 207, 255,
      212, 211, 209, 255,
      211, 210, 208, 255,
      20, 20, 20, 255,
      210, 20, 40, 255,
    ]);
    const raw = cleanScanPixels(src, 6, 1, 'raw');
    expect(Array.from(raw.slice(0, 3))).toEqual([210, 210, 208]);

    const color = cleanScanPixels(src, 6, 1, 'color');
    expect(color[0]).toBe(255);
    expect(color[1]).toBe(255);
    expect(color[2]).toBe(255);
    // L'encre noire reste sombre
    expect(color[16]).toBeLessThan(60);
    // L'encre rouge reste dominante sur le rouge
    expect(color[20]).toBeGreaterThan(color[21] + 100);

    const mono = cleanScanPixels(src, 6, 1, 'mono');
    expect(mono[0]).toBe(255);
    expect(mono[16]).toBe(mono[17]);
    expect(mono[16]).toBeLessThan(60);
  });

  it('analyse viewBox, primitives, auto-élargissement et sécurité SVG (<defs>, <marker>, <pattern>, <radialGradient>)', async () => {
    const { parseViewBox, countSvgPrimitives, expandSvgViewBox, inspectSvgGeometry } = await import('../src/lib/cours/figureQuality');
    const { sanitizeSvg } = await import('../src/lib/render/sanitizeSvg');

    const richSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 320" width="100%" role="img" aria-label="Liaison pivot">
      <defs>
        <marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#1E293B"/></marker>
        <pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M0,8 L8,0" stroke="#94A3B8" stroke-width="1"/></pattern>
        <radialGradient id="sphere" cx="35%" cy="35%" r="65%"><stop offset="0%" stop-color="#ffffff"/><stop offset="100%" stop-color="#0A66C2"/></radialGradient>
      </defs>
      <rect x="0" y="0" width="680" height="320" fill="#FFFFFF" rx="12"/>
      <rect x="80" y="200" width="120" height="40" fill="url(#hatch)" stroke="#1E293B"/>
      <line x1="100" y1="150" x2="400" y2="150" stroke="#1E293B" stroke-width="2" marker-end="url(#arr)"/>
      <circle cx="300" cy="150" r="24" fill="url(#sphere)"/>
      <text x="410" y="150">x</text>
      <script>alert(1)</script>
    </svg>`;

    const sanitized = sanitizeSvg(richSvg);
    expect(sanitized).not.toContain('<script');
    expect(sanitized).toContain('<marker');
    expect(sanitized).toContain('<pattern');
    expect(sanitized).toContain('<radialGradient');

    expect(parseViewBox(sanitized)).toEqual({ x: 0, y: 0, w: 680, h: 320 });
    expect(countSvgPrimitives(sanitized)).toEqual({ primitiveCount: 4, textCount: 1 });
    expect(inspectSvgGeometry(sanitized).sparse).toBe(false);

    const expanded = expandSvgViewBox(sanitized, { x: -10, y: 0, w: 710, h: 340 });
    expect(parseViewBox(expanded)).toEqual({ x: -10, y: 0, w: 710, h: 340 });

    const sparseReport = inspectSvgGeometry('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><line x1="0" y1="0" x2="10" y2="10"/></svg>');
    expect(sparseReport.sparse).toBe(true);
    expect(sparseReport.ok).toBe(false);
  });

  it('retrouve l’extrait original (Mon schéma) d’un bloc :::figure par index et le décode', async () => {
    const { findFigureOriginalInMarkdown } = await import('../src/lib/cours/figureBlocks');
    const { parseDataUrlBytes } = await import('../src/lib/cours/figureQuality');
    const tinyPng = 'data:image/png;base64,iVBORw0KGgo=';
    const md = [
      ':::figure',
      'active: svg',
      'caption: Première figure',
      ':::',
      '',
      ':::figure',
      'active: original',
      'caption: Liaison pivot SI',
      `original: ${tinyPng}`,
      ':::',
    ].join('\n');

    expect(findFigureOriginalInMarkdown(md, 0)).toBeUndefined();
    const found = findFigureOriginalInMarkdown(md, 1);
    expect(found).toBe(tinyPng);
    const decoded = parseDataUrlBytes(found);
    expect(decoded?.mime).toBe('image/png');
    expect(decoded?.data.byteLength).toBeGreaterThan(0);
    expect(parseDataUrlBytes('javascript:alert(1)')).toBeNull();
  });

  it('aère les longues démonstrations et exemples en paragraphes courts sans couper dans les formules', async () => {
    const { splitDenseCalloutParagraph } = await import('../src/lib/cours/preview');
    const denseProof =
      "**Démonstration.** Par la propriété précédente, il suffit de montrer qu'un polynôme $P$ de $\\mathbb{C}[X]$ irréductible est de degré 1. Comme $P$ n'est pas constant, $d = \\deg(P)$ est dans $\\mathbb{N}^*$. Par l'absurde, supposons que $d \\ge 2$. Par le théorème de d'Alembert-Gauss, il existe $x_0 \\in \\mathbb{C}$ tel que $P(x_0) = 0$. Ainsi $D = X - x_0$ est un diviseur unitaire de $P$ distinct de $1$ et de $P/c(P)$. Ceci contredit l'hypothèse d'irréductibilité !";

    const res = splitDenseCalloutParagraph(denseProof, 'demonstration');
    expect(res.label).toBe('**Démonstration.**');
    expect(res.paragraphs.length).toBeGreaterThanOrEqual(2);
    expect(res.paragraphs.join(' ')).toContain('$D = X - x_0$');
    // Un bloc court reste intact
    const shortProof = '**Démonstration.** Immédiat par définition.';
    expect(splitDenseCalloutParagraph(shortProof, 'demonstration')).toEqual({
      label: null,
      paragraphs: [shortProof],
    });
  });

  it('applique pdf-cours-doc, data-annotation et data-paper dès la création de chaque page PDF (avant pagination)', async () => {
    const { makeCoursPdfPageShell } = await import('../src/lib/export/coursPdf');
    const shell = makeCoursPdfPageShell({
      title: 'Arithmétique des polynômes',
      matiere: 'maths',
      pageIndex: 1,
      theme: 'sans',
      ecoInk: true,
      annotationMode: 'espaces',
      paper: 'quadrille',
    });
    expect(shell.body.classList.contains('pdf-cours-doc')).toBe(true);
    expect(shell.body.dataset.annotation).toBe('espaces');
    expect(shell.body.dataset.paper).toBe('quadrille');
    expect(shell.page.dataset.ecoInk).toBe('1');
  });

  it('détecte les consignes adressées à Claude/Gemini/IA et les injecte dans les prompts de transcription et de réparation', async () => {
    const { INLINE_AI_DIRECTIVE_RULE, checkMarkdown, detectInlineAiDirectives } = await import('../src/lib/cours/checks');
    const { transcriptionContextSignature, transcriptionPrompt } = await import('../src/lib/cours/transcribe');
    const { buildRepairPrompt } = await import('../src/lib/cours/repair');

    const md = [
      '# Arithmétique des polynômes',
      '',
      'Démonstration : 1, 2, 3 triviales si Gémini lit ça écrit les toi-même.',
      '« Claude » fait ça proprement pour le cas $n=2$.',
      'Gemini complète cette preuve.',
      '[IA : rédige la correction]',
      'Texte normal : si le polynôme $P$ est unitaire, alors Claude et Gemini étudient le théorème.',
      'Formule ignorée : $\\text{Gemini, fais ça}$.',
      '```txt',
      'Claude, fais le schéma ici',
      '```',
    ].join('\n');

    const hits = detectInlineAiDirectives(md);
    expect(hits.map((h) => h.line)).toEqual([3, 4, 5, 6]);

    const probs = checkMarkdown(md);
    expect(probs.filter((p) => p.code === 'lint' && p.message.includes('Consigne IA restée recopiée'))).toHaveLength(4);

    const tPrompt = transcriptionPrompt({ index: 0, fromPage: 1, toPage: 1, data: new Uint8Array([1]) });
    expect(tPrompt).toContain(INLINE_AI_DIRECTIVE_RULE);

    const rPrompt = buildRepairPrompt({ md, matiere: 'maths', niveau: 'mpsi' });
    expect(rPrompt).toContain(INLINE_AI_DIRECTIVE_RULE);
    expect(rPrompt).toContain('CONSIGNES IA TROUVÉES DANS LE TEXTE À EXÉCUTER PUIS SUPPRIMER');
    expect(rPrompt).toContain('Ligne 3');
    expect(rPrompt).toContain('Ligne 4');

    const sig = await transcriptionContextSignature();
    expect(sig).toContain('"v":2');
    expect(sig).toContain('"aiDir":1');
  });

  it('fusionne les abréviations et applique les tombstones de suppression multi-appareils', async () => {
    const {
      mergeAbbreviationLists,
      applyTombstonesToCorpus,
      applyTombstonesToDrafts,
    } = await import('../src/lib/firebase/sync');

    const localAbbr = [
      { abbr: 'cqfd', expansion: 'ce qu’il fallait démontrer', source: 'user' as const, updatedAt: 100 },
      { abbr: 'evn', expansion: 'espace vectoriel normé', source: 'user' as const, updatedAt: 300 },
      { abbr: 'old', expansion: 'ancien terme', source: 'user' as const, updatedAt: 50 },
    ];
    const remoteAbbr = [
      { ownerId: 'u1', abbr: 'cqfd', expansion: 'CQFD développé', source: 'gemini' as const, deleted: false, clientUpdatedAt: 200 },
      { ownerId: 'u1', abbr: 'old', expansion: '', source: 'user' as const, deleted: true, clientUpdatedAt: 120 },
      { ownerId: 'u1', abbr: 'th.', expansion: 'théorème', source: 'gemini' as const, deleted: false, clientUpdatedAt: 150 },
    ];

    const res = mergeAbbreviationLists(localAbbr, remoteAbbr);
    expect(res.changedLocal).toBe(true);
    expect(res.merged.map((e) => `${e.abbr}:${e.expansion}`)).toEqual([
      'cqfd:CQFD développé',
      'evn:espace vectoriel normé',
      'th.:théorème',
    ]);
    expect(res.toPush.map((e) => e.abbr)).toEqual(['evn']);

    const localCorpus = {
      'corpus/cours/maths/a.md': { content: '# A', sha: '1', updatedAt: 100 },
      'corpus/cours/maths/b.md': { content: '# B', sha: '2', updatedAt: 500 },
    };
    const tombRes = applyTombstonesToCorpus(localCorpus, [
      { ownerId: 'u1', targetKind: 'item', targetKey: 'corpus/cours/maths/a.md', clientDeletedAt: 200 },
      { ownerId: 'u1', targetKind: 'item', targetKey: 'corpus/cours/maths/b.md', clientDeletedAt: 300 },
    ]);
    expect(tombRes.removedPaths).toEqual(['corpus/cours/maths/a.md']);
    expect(Object.keys(tombRes.cleaned)).toEqual(['corpus/cours/maths/b.md']);

    const draftRes = applyTombstonesToDrafts(
      [
        { id: 'd1', fiche: null, problems: [], updatedAt: 100 },
        { id: 'd2', fiche: null, problems: [], updatedAt: 400 },
      ],
      [
        { ownerId: 'u1', targetKind: 'draft', targetKey: 'd1', clientDeletedAt: 150 },
        { ownerId: 'u1', targetKind: 'draft', targetKey: 'd2', clientDeletedAt: 200 },
      ],
    );
    expect(draftRes.removedIds).toEqual(['d1']);
    expect(draftRes.kept.map((d) => d.id)).toEqual(['d2']);
  });

  it('calcule un diff Avant / Après propre dans CoursAuditDiff', async () => {
    const { computeSimpleLineDiff } = await import('../src/ui/CoursAuditDiff');
    const same = computeSimpleLineDiff('# Titre\nLigne 1', '# Titre\nLigne 1');
    expect(same.changed).toBe(false);

    const diff = computeSimpleLineDiff(
      '# Titre\nAncienne ligne\nFin',
      '# Titre\nNouvelle ligne 1\nNouvelle ligne 2\nFin',
    );
    expect(diff.changed).toBe(true);
    expect(diff.removed).toBe(1);
    expect(diff.added).toBe(2);
    expect(diff.lines.some((l) => l.kind === 'del' && l.text === 'Ancienne ligne')).toBe(true);
    expect(diff.lines.some((l) => l.kind === 'add' && l.text === 'Nouvelle ligne 2')).toBe(true);
  });

  it('rend les blocs graphe même avec accolade sur la ligne d’ouverture, tag json ou pôle en x = 0', async () => {
    const md = [
      '```graphe {',
      '  "legende": "Énergie d’interaction potentielle en fonction de la distance interatomique",',
      '  "axes": {',
      '    "x": { "min": 0, "max": 4, "label": "Distance A et B" },',
      '    "y": { "min": -2, "max": 2, "label": "Énergie d’interaction" }',
      '  },',
      '  "courbes": [{',
      '    "expr": "1 / (x^2) - 2 / x",',
      '    "label": "Énergie potentielle",',
      '  }]',
      '}',
      '```',
      '',
      '```json',
      '{ "legende": "Parabole", "axes": { "x": { "min": -2, "max": 2 }, "y": { "min": 0, "max": 4 } }, "courbes": [{ "expr": "x^2" }] }',
      '```',
      '',
      '```graphe { "legende": "Inline", "axes": { "x": { "min": -1, "max": 1 }, "y": { "min": -1, "max": 1 } }, "courbes": [{ "expr": "x" }] }```',
      'Texte après le graphe inline.',
      '',
      '```json',
      '{ "foo": "bar", "count": 42 }',
      '```',
    ].join('\n');

    const { renderMarkdownPreview } = await import('../src/lib/cours/preview');
    const root = document.createElement('div');
    renderMarkdownPreview(root, md);
    const figs = root.querySelectorAll('figure.md-figure');
    expect(figs).toHaveLength(3);
    figs.forEach((f) => {
      const svg = f.querySelector('.md-figure-canvas svg');
      expect(svg).not.toBeNull();
      expect(svg?.querySelector('path')).not.toBeNull();
    });
    expect(root.textContent).toContain('Texte après le graphe inline.');
    // Le JSON ordinaire reste affiché en bloc de code brut
    const pres = root.querySelectorAll('pre');
    expect(pres).toHaveLength(1);
    expect(pres[0].textContent).toContain('"foo": "bar"');
  });

  it('fusionne plusieurs PDF en un seul cours continu et documente les schémas/JSON/QA dans les consignes Gemini', async () => {
    const { PDFDocument } = await import('pdf-lib');
    const { mergePdfs, splitPdf } = await import('../src/lib/cours/chunk');
    const { SVG_SCHEMA_PROMPT_RULE } = await import('../src/lib/cours/figureBlocks');
    const { SVG_XML_SAFETY_RULES, MATH_SVG_STYLE_RULES } = await import('../src/lib/cours/mathPdfKit');
    const { transcriptionPrompt } = await import('../src/lib/cours/transcribe');

    const makePdf = async (pages: number) => {
      const doc = await PDFDocument.create();
      for (let i = 0; i < pages; i++) doc.addPage([200, 200]);
      const bytes = await doc.save();
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    };

    const merged = await mergePdfs([await makePdf(2), await makePdf(3)]);
    const lots = await splitPdf(merged, 4);
    expect(lots).toHaveLength(2);
    expect(lots[0].fromPage).toBe(1);
    expect(lots[0].toPage).toBe(4);
    expect(lots[1].fromPage).toBe(5);
    expect(lots[1].toPage).toBe(5);

    expect(SVG_SCHEMA_PROMPT_RULE).toContain('interrupteur_ouvert');
    expect(SVG_SCHEMA_PROMPT_RULE).toContain('multiplication `*` explicite');
    expect(SVG_SCHEMA_PROMPT_RULE).toContain('légende entre crochets');
    expect(SVG_XML_SAFETY_RULES).toContain('&nbsp;');
    expect(MATH_SVG_STYLE_RULES).toContain('Palette fonctionnelle étendue');

    const prompt = transcriptionPrompt(lots[0], { detectAbbreviations: false });
    expect(prompt).toContain('1. PAGES & FIDÉLITÉ');
    expect(prompt).toContain('2. CONSIGNES ADRESSÉES À L’IA');
    expect(prompt).toContain('3. STRUCTURE & LATEX');
    expect(prompt).toContain('4. SCHÉMAS & JSON STRICT');
    expect(prompt).toContain('Ne reformule JAMAIS');
  });

  it('rend les <svg> nus, inline les <style> simples, convertit $S_1$ dans <text> et rend les <table> HTML sans code brut', () => {
    const md = [
      '# Cinématique',
      '',
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 380 120" width="100%" role="img" aria-label="Vecteur">',
      '  <style>',
      '    .s1 { fill: #E0F2FE; stroke: #0284C7; stroke-width: 1.5; }',
      '    .axe0 { stroke: #DC2626; stroke-width: 2; marker-end: url(#arrow0); }',
      '  </style>',
      '  <defs><marker id="arrow0" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 10 5 L 0 9 z" fill="#DC2626"/></marker></defs>',
      '  <rect x="10" y="10" width="80" height="30" class="s1"/>',
      '  <line x1="100" y1="25" x2="200" y2="25" class="axe0"/>',
      '  <text x="50" y="30">$S_1$</text>',
      '</svg>',
      '',
      '<table>',
      '<tr><td><strong>Exemple 1</strong></td><td><strong>Exemple 2</strong></td></tr>',
      '</table>',
    ].join('\n');

    const root = document.createElement('div');
    renderMarkdownPreview(root, md, { wikipediaLinks: false });

    const svg = root.querySelector('figure.md-figure svg');
    expect(svg).not.toBeNull();
    expect(svg?.querySelector('style')).toBeNull();
    expect(svg?.querySelector('rect')?.getAttribute('fill')).toBe('#E0F2FE');
    expect(svg?.querySelector('rect')?.getAttribute('stroke')).toBe('#0284C7');
    const markerId = svg?.querySelector('marker')?.getAttribute('id');
    expect(markerId).toMatch(/^seq-[a-z0-9]+-arrow0$/);
    expect(svg?.querySelector('line')?.getAttribute('marker-end')).toBe(`url(#${markerId})`);
    expect(svg?.querySelector('text')?.textContent).toBe('S₁');
    expect(root.textContent).not.toContain('<svg');
    expect(root.textContent).not.toContain('<table>');
    expect(root.querySelectorAll('table td')).toHaveLength(2);
    expect(root.querySelector('table td strong')?.textContent).toBe('Exemple 1');
  });
});



