import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildCoursMd, parseCoursMd } from '../src/lib/cours/checks';
import { buildBody } from '../src/lib/gemini/client';
import { buildPrompt } from '../src/lib/generate/context';
import { formatProgramContext, matchProgramEntries } from '../src/lib/generate/programmes';
import {
  extractReferenceSlice,
  importReferenceFile,
  loadReferenceDocs,
  suggestReferenceRange,
} from '../src/lib/generate/referenceDocs';
import { getJob, resetJobs } from '../src/lib/jobs/store';
import { NotFoundError } from '../src/lib/errors';
import {
  COMPRESSION_PRESETS,
  detectCornersFromLuma,
  estimateScanPdfBytes,
  formatScanSize,
  solveHomography,
  warpPerspectivePixels,
} from '../src/lib/scan/enhance';
import { createBackup, restoreBackup } from '../src/lib/storage/backup';
import { CorpusStore } from '../src/lib/storage/corpus';
import { openDb, type Db } from '../src/lib/storage/db';
import { saveSettings } from '../src/lib/storage/settings';
import Cours from '../src/ui/Cours';
import Library from '../src/ui/Library';
import { runGenerate } from '../src/ui/runGenerate';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Programme MPSI, manuels PDF & comparaison critique', () => {
  let db: Db;

  beforeEach(async () => {
    localStorage.clear();
    resetJobs();
    db = await openDb();
    saveSettings({
      geminiKey: 'K',
      model: 'gemini-2.5-flash',
      modelSecours: '',
      modeleActif: 'principal',
      maxPerMinute: 100,
      maxPerDay: 1000,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetJobs();
  });

  it('matchProgramEntries & formatProgramContext ciblent le BO MPSI et les bornes hors-programme', () => {
    const alg = matchProgramEntries('maths', 'mpsi', 'espaces vectoriels théorème du rang matrices');
    expect(alg.length).toBeGreaterThan(0);
    expect(alg[0].id).toBe('mpsi-maths-algebre-lineaire');
    expect(alg[0].horsProgramme.join(' ')).toContain('diagonalisation');

    const formatted = formatProgramContext(alg);
    expect(formatted).toContain('Capacités attendues');
    expect(formatted).toContain('Théorèmes / démonstrations exigibles');
    expect(formatted).toContain('HORS PROGRAMME MPSI');

    // Hors MPSI -> pas d'entrée BO MPSI automatique
    expect(matchProgramEntries('maths', 'terminale', 'suites')).toEqual([]);
  });

  it('importe un manuel PDF, suggère les pages, découpe la plage exacte et envoie inlineData à Gemini', async () => {
    const pdf = await PDFDocument.create();
    for (let i = 0; i < 12; i++) pdf.addPage([200, 200]);
    const pdfBytes = await pdf.save();
    const file = new File([new Uint8Array(pdfBytes)], 'tout-en-un-maths.pdf', { type: 'application/pdf' });

    const rec = await importReferenceFile(db, file, {
      category: 'manuel',
      matiere: 'maths',
      niveau: 'mpsi',
    });
    expect(rec.pageCount).toBe(12);
    expect((await loadReferenceDocs(db))).toHaveLength(1);

    // Simulation d'aperçus indexés pour vérifier suggestReferenceRange
    const withPreviews = {
      ...rec,
      pagePreviews: [
        { page: 2, text: 'Chapitre 1 : ensembles et logique' },
        { page: 7, text: 'Théorème de Rolle et accroissements finis, égalité des accroissements' },
      ],
    };
    const range = suggestReferenceRange(withPreviews, 'Théorème de Rolle accroissements finis', 5);
    expect(range).toEqual({ fromPage: 7, toPage: 11, matchedKeywords: 4 });

    const slice = await extractReferenceSlice(rec, 4, 7);
    expect(slice.label).toContain('p. 4–7 / 12');
    expect(slice.file?.mime).toBe('application/pdf');
    const subDoc = await PDFDocument.load(slice.file!.data);
    expect(subDoc.getPageCount()).toBe(4);

    // Vérifie buildPrompt + buildBody avec pièces jointes + comparaison critique
    const built = buildPrompt({
      charte: 'CHARTE',
      schema: {},
      examples: [],
      sections: ['## Rolle\nSi f est continue...'],
      brief: { id: 'rolle', matiere: 'maths', niveau: 'mpsi', chapitre: 'Dérivation', sujet: 'Rolle' },
      programme: formatProgramContext(matchProgramEntries('maths', 'mpsi', 'Rolle')),
      referenceLabels: [slice.label],
      compareMode: true,
    });
    expect(built.system).toContain('MODE COMPARAISON CRITIQUE');
    expect(built.user).toContain('PROGRAMME OFFICIEL & BORNES HORS-PROGRAMME');
    expect(built.user).toContain('tout-en-un-maths (p. 4–7 / 12)');

    const reqBody = buildBody(built.system, [{ role: 'user', text: built.user, files: [slice.file!] }]) as {
      contents: { parts: { text?: string; inlineData?: { mimeType: string; data: string } }[] }[];
    };
    expect(reqBody.contents[0].parts[0].inlineData?.mimeType).toBe('application/pdf');
    expect(reqBody.contents[0].parts[0].inlineData?.data.length).toBeGreaterThan(20);

    // Test bout-en-bout via runGenerate
    const sentBodies: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: RequestInit) => {
      sentBodies.push(String(init?.body ?? ''));
      return new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'pas du json' }] } }] }), { status: 200 });
    }));
    const repo = { listTree: vi.fn(async () => []), readFile: vi.fn(async () => { throw new NotFoundError(); }) } as never;
    const prog = matchProgramEntries('maths', 'mpsi', 'Rolle');
    await runGenerate({
      repo,
      db,
      brief: { id: 'rolle', matiere: 'maths', niveau: 'mpsi', chapitre: 'Dérivation', sujet: 'Rolle' },
      programEntries: prog,
      referenceSelections: [{ docId: rec.id, fromPage: 4, toPage: 6 }],
      compareMode: true,
    });
    expect(getJob('generate')?.state).toBe('done');
    expect(sentBodies[0]).toContain('inlineData');
    expect(sentBodies[0]).toContain('MODE COMPARAISON CRITIQUE');
  });

  it('sauvegarde les références texte légères sans embarquer les gros PDF binaires', async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([100, 100]);
    const pdfFile = new File([new Uint8Array(await pdf.save())], 'gros-manuel.pdf', { type: 'application/pdf' });
    const txtFile = new File(['# Programme officiel BO\nCapacités attendues.'], 'bo-custom.md', { type: 'text/markdown' });

    await importReferenceFile(db, pdfFile, { category: 'manuel', matiere: 'maths', niveau: 'mpsi' });
    await importReferenceFile(db, txtFile, { category: 'programme', matiere: 'maths', niveau: 'mpsi' });

    const bundle = await createBackup(db);
    expect(bundle.referenceDocs).toHaveLength(1);
    expect(bundle.referenceDocs?.[0].title).toBe('bo-custom');

    const db2 = await openDb();
    await restoreBackup(db2, JSON.stringify(bundle));
    const restored = await loadReferenceDocs(db2);
    expect(restored.map((d) => d.title)).toEqual(['bo-custom']);
  });
});

describe('Scanner : perspective 4 coins & compression PDF', () => {
  it('solveHomography et warpPerspectivePixels redressent une zone cible et détectent les bords', () => {
    // Image source 10×10 : carré blanc dans [2..7] × [2..7], bordure noire autour
    const w = 10;
    const h = 10;
    const src = new Uint8ClampedArray(w * h * 4);
    const luma = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const inside = x >= 2 && x <= 7 && y >= 2 && y <= 7;
        const v = inside ? 240 : 20;
        const idx = (y * w + x) * 4;
        src[idx] = v;
        src[idx + 1] = v;
        src[idx + 2] = v;
        src[idx + 3] = 255;
        luma[y * w + x] = v;
      }
    }

    const detected = detectCornersFromLuma(new Float32Array(12 * 12).map((_, idx) => {
      const x = idx % 12;
      const y = Math.floor(idx / 12);
      return x >= 2 && x <= 9 && y >= 2 && y <= 9 ? 235 : 25;
    }), 12, 12);
    expect(detected[0].x).toBeGreaterThan(0.1);
    expect(detected[0].y).toBeGreaterThan(0.1);
    expect(detected[2].x).toBeLessThan(0.9);
    expect(detected[2].y).toBeLessThan(0.9);

    const hParams = solveHomography(
      [{ x: 2, y: 2 }, { x: 7, y: 2 }, { x: 7, y: 7 }, { x: 2, y: 7 }],
      6,
      6,
    );
    expect(hParams).toHaveLength(8);

    const warped = warpPerspectivePixels(
      src,
      w,
      h,
      [{ x: 2, y: 2 }, { x: 7, y: 2 }, { x: 7, y: 7 }, { x: 2, y: 7 }],
      6,
      6,
    );
    // Le centre de l'image redressée doit être blanc (papier ~240)
    const mid = (3 * 6 + 3) * 4;
    expect(warped[mid]).toBeGreaterThan(220);

    expect(COMPRESSION_PRESETS.compact.maxSide).toBeLessThan(COMPRESSION_PRESETS.hq.maxSide);
    const est = estimateScanPdfBytes([{ blob: { size: 500_000 } }, { blob: { size: 700_000 } }]);
    expect(est).toBeGreaterThan(1_200_000);
    expect(formatScanSize(est)).toContain('Mo');
  });
});

describe('Éditeur Split-Screen Cours & modification depuis Bibliothèque', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    localStorage.clear();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('parseCoursMd sépare frontmatter et corps Markdown', () => {
    const raw = buildCoursMd(
      { matiere: 'maths', niveau: 'mpsi', chapitre: 'Suites : limites', source: 'poly.pdf', statut: 'verifie' },
      '# Suites : limites\n\nSoit $(u_n)$.',
    );
    const parsed = parseCoursMd(raw);
    expect(parsed.meta).toEqual({
      matiere: 'maths',
      niveau: 'mpsi',
      chapitre: 'Suites : limites',
      source: 'poly.pdf',
      statut: 'verifie',
    });
    expect(parsed.body.trim()).toBe('# Suites : limites\n\nSoit $(u_n)$.');
  });

  it('ouvre l’éditeur split-screen Cours avec inserts rapides et rendu KaTeX en direct', async () => {
    const db = await openDb();
    await act(async () => {
      root.render(
        <Cours
          repo={null}
          db={db}
          initialEdit={{
            path: 'corpus/cours/maths/rolle.md',
            sha: 'sha-1',
            meta: { matiere: 'maths', niveau: 'mpsi', chapitre: 'Rolle', source: 'notes' },
            md: '# Rolle\n\nSoit $f$ continue.',
          }}
        />,
      );
    });

    const textarea = host.querySelector<HTMLTextAreaElement>('.cours-md-textarea')!;
    expect(textarea).toBeTruthy();
    expect(textarea.value).toContain('Soit $f$ continue.');
    expect(host.querySelector('.cours-live-preview')?.textContent).toContain('Rolle');

    const thmBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('+ Théorème'))!;
    await act(async () => {
      thmBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(textarea.value).toContain('Théorème (Nom)');
  });

  it('affiche le bouton Modifier sur un cours dans Library et transmet le cours parsé', async () => {
    const db = await openDb();
    const corpus = new CorpusStore(db, null);
    await corpus.writeFile(
      'corpus/cours/maths/topologie.md',
      buildCoursMd(
        { matiere: 'maths', niveau: 'mpsi', chapitre: 'Topologie', source: 'scan.pdf', statut: 'verifie' },
        '# Topologie\n\nOuvert et fermé.',
      ),
      { message: 'save' },
    );

    const onEditCours = vi.fn();
    await act(async () => {
      root.render(<Library repo={null} db={db} onEditCours={onEditCours} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    const card = [...host.querySelectorAll('button.libcard')].find((b) => b.textContent?.includes('topologie'))!;
    await act(async () => {
      card.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    const editBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Modifier')!;
    expect(editBtn).toBeTruthy();
    await act(async () => {
      editBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onEditCours).toHaveBeenCalledTimes(1);
    expect(onEditCours.mock.calls[0][0]).toMatchObject({
      path: 'corpus/cours/maths/topologie.md',
      meta: { matiere: 'maths', niveau: 'mpsi', chapitre: 'Topologie', source: 'scan.pdf' },
    });
    expect(onEditCours.mock.calls[0][0].md).toContain('Ouvert et fermé.');
  });
});
