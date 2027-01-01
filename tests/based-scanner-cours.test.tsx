import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadLastClassification, saveLastClassification } from '../src/lib/classification';
import { buildCoursMd, parseCoursMd } from '../src/lib/cours/checks';
import { ImportQueue } from '../src/lib/cours/queue';
import { buildBody } from '../src/lib/gemini/client';
import { buildPrompt } from '../src/lib/generate/context';
import { formatProgramContext, matchProgramEntries } from '../src/lib/generate/programmes';
import { EMPTY_REFS } from '../src/lib/generate/refs';
import {
  extractReferenceSlice,
  importReferenceFile,
  loadReferenceDocs,
  suggestReferenceRange,
} from '../src/lib/generate/referenceDocs';
import { getJob, resetJobs } from '../src/lib/jobs/store';
import { NotFoundError } from '../src/lib/errors';
import {
  applyScanFilterPixels,
  COMPRESSION_PRESETS,
  detectCornersFromLuma,
  estimateScanPdfBytes,
  formatScanSize,
  solveHomography,
  warpPerspectivePixels,
} from '../src/lib/scan/enhance';
import { loadIndex } from '../src/lib/library';
import { reclassifyFiche, validerFiche } from '../src/lib/relire/valider';
import { validateFiche } from '../src/lib/schema/validate';
import { createBackup, restoreBackup } from '../src/lib/storage/backup';
import { CorpusStore } from '../src/lib/storage/corpus';
import { openDb, type Db } from '../src/lib/storage/db';
import { saveSettings } from '../src/lib/storage/settings';
import { buildAppShareMessage, GEMINI_STUDIO_KEY_URL, importSharedDocuments } from '../src/lib/storage/share';
import type { Fiche } from '../src/lib/types';
import Cours from '../src/ui/Cours';
import Generate from '../src/ui/Generate';
import Library from '../src/ui/Library';
import Review from '../src/ui/Review';
import Settings from '../src/ui/Settings';
import { cancelAuto, startCoursRun } from '../src/ui/runCours';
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

    // Couverture SI (mécanique, statique, dynamique, SysML, chaînes, SED)
    expect(matchProgramEntries('si', 'mpsi', 'cinématique torseur varignon roulement sans glissement')[0]?.id).toBe('mpsi-si-cinematique');
    expect(matchProgramEntries('si', 'mpsi', 'statique PFS coulomb frottement hyperstatisme')[0]?.id).toBe('mpsi-si-statique');
    expect(matchProgramEntries('si', 'mpsi', 'dynamique matrice inertie huygens TEC')[0]?.id).toBe('mpsi-si-dynamique');
    expect(matchProgramEntries('si', 'mpsi', 'sysml exigences ibd bdd')[0]?.id).toBe('mpsi-si-ingenierie');
    expect(matchProgramEntries('si', 'mpsi', 'karnaugh stm diagramme etats')[0]?.id).toBe('mpsi-si-sed');

    // Couverture Informatique (ITC), Physique & Chimie
    expect(matchProgramEntries('informatique', 'mpsi', 'graphe bfs dfs dijkstra')[0]?.id).toBe('mpsi-info-graphes');
    expect(matchProgramEntries('informatique', 'mpsi', 'requete sql join group by')[0]?.id).toBe('mpsi-info-glouton-dp-sql');
    expect(matchProgramEntries('physique', 'mpsi', 'statique fluides archimede barometrique')[0]?.id).toBe('mpsi-phys-fluides');
    expect(matchProgramEntries('physique', 'mpsi', 'puits potentiel broglie heisenberg quantique')[0]?.id).toBe('mpsi-phys-quantique');
    expect(matchProgramEntries('physique', 'mpsi', 'solide rotation axe fixe tmc pendule pesant')[0]?.id).toBe('mpsi-phys-solide-rotation');
    expect(matchProgramEntries('chimie', 'mpsi', 'solubilite ks complexation precipitation')[0]?.id).toBe('mpsi-chimie-precipitation');
    expect(matchProgramEntries('chimie', 'mpsi', 'avancement quotient reaction constante equilibre')[0]?.id).toBe('mpsi-chimie-transformation');

    // Couverture PCSI, MP, PSI (et PTSI exclu)
    expect(matchProgramEntries('chimie', 'pcsi', 'chimie organique sn1 sn2 enantiomere rmn')[0]?.id).toBe('pcsi-chimie-organique');
    expect(matchProgramEntries('maths', 'mp', 'reduction diagonalisation cayley hamilton')[0]?.id).toBe('mp-maths-reduction');
    expect(matchProgramEntries('physique', 'mp', 'maxwell poynting oppm effet peau')[0]?.id).toBe('mp-phys-electromagnetisme-oem');
    expect(matchProgramEntries('physique', 'psi', 'bernoulli navier stokes poiseuille reynolds')[0]?.id).toBe('psi-phys-fluides');
    expect(matchProgramEntries('si', 'psi', 'rdm cohesion flexion contrainte hooke')[0]?.id).toBe('psi-si-dynamique-rdm');
    expect(matchProgramEntries('maths', 'ptsi', 'suites')).toEqual([]);
    expect(formatProgramContext(matchProgramEntries('physique', 'psi', 'bernoulli'))).toContain('HORS PROGRAMME PSI');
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

    // Feuille plein cadre contenant du texte noir interne : les coins restent près du cadre extérieur
    const fw = 24;
    const fh = 24;
    const fullPageLuma = new Float32Array(fw * fh).fill(240);
    for (let y = 7; y <= 16; y++) {
      for (let x = 6; x <= 17; x++) {
        if ((x + y) % 2 === 0) fullPageLuma[y * fw + x] = 20;
      }
    }
    const fullQuad = detectCornersFromLuma(fullPageLuma, fw, fh);
    expect(fullQuad[0].x).toBeLessThan(0.1);
    expect(fullQuad[0].y).toBeLessThan(0.1);
    expect(fullQuad[2].x).toBeGreaterThan(0.9);
    expect(fullQuad[2].y).toBeGreaterThan(0.9);

    // Ombre portée forte sur la moitié droite : applyScanFilterPixels('net') blanchit les deux moitiés tout en gardant l'encre noire
    const sw = 48;
    const sh = 32;
    const rgba = new Uint8ClampedArray(sw * sh * 4);
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        const shadowed = x >= sw / 2;
        const isInk = y >= 12 && y <= 19 && (x === 10 || x === 36);
        const v = isInk ? (shadowed ? 18 : 32) : (shadowed ? 110 : 230);
        const p = (y * sw + x) * 4;
        rgba[p] = v;
        rgba[p + 1] = v;
        rgba[p + 2] = v;
        rgba[p + 3] = 255;
      }
    }
    applyScanFilterPixels(rgba, sw, sh, 'net');
    const paperLit = rgba[(5 * sw + 10) * 4];
    const paperShadow = rgba[(5 * sw + 36) * 4];
    const inkLit = rgba[(16 * sw + 10) * 4];
    const inkShadow = rgba[(16 * sw + 36) * 4];
    expect(paperLit).toBeGreaterThan(240);
    expect(paperShadow).toBeGreaterThan(235);
    expect(inkLit).toBeLessThan(40);
    expect(inkShadow).toBeLessThan(40);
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

    const card = host.querySelector<HTMLButtonElement>('button.libcard[data-slug="topologie"]')!;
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

  it('insère + Schéma circuit / + Graphe en SVG dans Cours et active Mode lecture + Sommaire dans Library', async () => {
    const db = await openDb();
    await act(async () => {
      root.render(
        <Cours
          repo={null}
          db={db}
          initialEdit={{
            path: 'corpus/cours/physique/filtres.md',
            meta: { matiere: 'physique', niveau: 'mpsi', chapitre: 'Filtres', source: 'notes' },
            md: '# Filtres\n## Bode\nAnalyse fréquentielle.',
          }}
        />,
      );
    });

    const schemaBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('+ Schéma circuit'))!;
    expect(schemaBtn).toBeTruthy();
    await act(async () => {
      schemaBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(host.querySelector('.cours-live-preview figure.md-figure svg')).not.toBeNull();

    const corpus = new CorpusStore(db, null);
    await corpus.writeFile(
      'corpus/cours/physique/filtres.md',
      buildCoursMd(
        { matiere: 'physique', niveau: 'mpsi', chapitre: 'Filtres', source: 'poly.pdf', statut: 'verifie' },
        '# Filtres\n## Passe-bas RC\n[Figure : circuit RC passe-bas]\n## Bode\n[Figure : diagramme de Bode passe-bas]',
      ),
      { message: 'save' },
    );

    await act(async () => {
      root.render(<Library repo={null} db={db} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    const card = host.querySelector<HTMLButtonElement>('button.libcard[data-slug="filtres"]')!;
    await act(async () => {
      card.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(host.querySelector('.cours-toc')?.textContent).toContain('Sommaire (3 sections)');
    const plusBtn = host.querySelector<HTMLButtonElement>('button[aria-label="Agrandir la taille du texte"]')!;
    await act(async () => {
      plusBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(host.querySelector('.cours-reader-surface')?.getAttribute('data-font-step')).toBe('3');

    const modeLectureBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Mode lecture')!;
    await act(async () => {
      modeLectureBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(document.body.querySelector('.reader-modal-overlay')).not.toBeNull();
    expect(document.body.querySelectorAll('.reader-modal-body figure.md-figure svg')).toHaveLength(2);
  });

  it('propose Lecture seule, navigation page par page et Mode lecture dans Relire', async () => {
    const db = await openDb();
    const multiFiche: Fiche = {
      schema_version: '1.1',
      meta: { titre: 'Filtrage linéaire', matiere: 'physique', niveau: 'mpsi', chapitre: 'OS9', statut: 'a_verifier' },
      pages: [
        { titre_page: 'Page 1', blocks: [{ type: 'definition', terme: 'Filtre', enonce: 'Système linéaire.' }] },
        { titre_page: 'Page 2', blocks: [{ type: 'formule', latex: 'H(\\jj\\omega) = \\frac{1}{1+\\jj\\omega/\\omega_c}' }] },
      ],
    };

    await act(async () => {
      root.render(
        <Review
          repo={null}
          db={db}
          draft={{ id: 'd-1', title: 'Filtrage linéaire', createdAt: 1, updatedAt: 1, problems: [], fiche: multiFiche }}
          path={null}
        />,
      );
    });

    const lectureBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Lecture seule')!;
    await act(async () => {
      lectureBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(host.querySelector('.review')?.getAttribute('data-layout')).toBe('preview');

    const nextPageBtn = host.querySelector<HTMLButtonElement>('button[aria-label="Page suivante"]')!;
    await act(async () => {
      nextPageBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(host.textContent).toContain('Page 1 / 2');

    const readerBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Mode lecture')!;
    await act(async () => {
      readerBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(document.body.querySelector('.reader-modal-overlay')).not.toBeNull();
  });

  it('intègre Programme MPSI & manuels dans Cours, saute au prochain [illisible], répare avec Gemini et permet Annuler', async () => {
    localStorage.clear();
    saveSettings({
      geminiKey: 'K',
      model: 'gemini-2.5-flash',
      modelSecours: '',
      modeleActif: 'principal',
      maxPerMinute: 100,
      maxPerDay: 1000,
    });
    const db = await openDb();
    const sentBodies: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: RequestInit) => {
      sentBodies.push(String(init?.body ?? ''));
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: { parts: [{ text: '# Équations différentielles\nThéorème de Cauchy-Lipschitz résolu.' }] },
            },
          ],
        }),
        { status: 200 },
      );
    }));

    await act(async () => {
      root.render(
        <Cours
          repo={null}
          db={db}
          initialEdit={{
            path: 'corpus/cours/maths/equadiff.md',
            meta: { matiere: 'maths', niveau: 'mpsi', chapitre: 'Équations différentielles', source: 'poly.pdf' },
            md: '## Suite\nPassage [illisible] ici.',
          }}
        />,
      );
    });

    // Le panneau Programme & manuels est présent dans Cours
    expect(host.textContent).toContain('Inclure le programme officiel MPSI');
    expect(host.querySelector('.cours-live-preview mark.md-illisible')?.textContent).toBe('[illisible]');

    // Bouton Aller au prochain [illisible] sélectionne [illisible] dans l'éditeur
    const jumpBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Aller au prochain [illisible]'))!;
    expect(jumpBtn).toBeTruthy();
    await act(async () => {
      jumpBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const textarea = host.querySelector<HTMLTextAreaElement>('.cours-md-textarea')!;
    expect(textarea.value.slice(textarea.selectionStart, textarea.selectionEnd)).toBe('[illisible]');

    // Réparer / Enrichir avec Gemini remplace le contenu et active Annuler la réparation
    const repairBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Réparer / Enrichir avec Gemini')!;
    await act(async () => {
      repairBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(sentBodies[0]).toContain('PROGRAMME OFFICIEL MPSI');
    expect(textarea.value).toContain('Cauchy-Lipschitz résolu');

    const undoBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Annuler la réparation')!;
    expect(undoBtn).toBeTruthy();
    await act(async () => {
      undoBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(textarea.value).toContain('[illisible]');
    vi.unstubAllGlobals();
  });

  it('auto-corrige le rendu final après scan dans startCoursRun avant ouverture dans Relire', async () => {
    localStorage.clear();
    resetJobs();
    saveSettings({
      geminiKey: 'K',
      model: 'gemini-2.5-flash',
      modelSecours: '',
      modeleActif: 'principal',
      maxPerMinute: 100,
      maxPerDay: 1000,
    });
    const db = await openDb();
    const q = new ImportQueue(db, async () => '');
    await q.enqueue('scan-auto', [
      { index: 0, fromPage: 1, toPage: 1, data: new Uint8Array([1, 2, 3]), mime: 'image/png' },
    ]);
    await db.put('import-meta:scan-auto', {
      matiere: 'physique',
      niveau: 'mpsi',
      chapitre: 'Filtrage',
      source: 'scan.pdf',
    });

    const fetchBodies: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: RequestInit) => {
      const bodyStr = String(init?.body ?? '');
      fetchBodies.push(bodyStr);
      // 1er appel : transcription brute avec un [illisible] et une erreur KaTeX
      if (fetchBodies.length === 1) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'STOP',
                content: { parts: [{ text: '<!-- page 1 -->\nTexte avec [illisible] et $\\cmdcassée$.' }] },
              },
            ],
          }),
          { status: 200 },
        );
      }
      // 2e appel : audit/auto-correction automatique du rendu final avant affichage
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    text: '# Filtrage\n<!-- page 1 -->\nTexte avec fréquence de coupure et $H(\\jj\\omega)$.',
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      );
    }));

    expect(await startCoursRun(db, 'scan-auto', 'Filtrage')).toBe(true);
    expect(fetchBodies).toHaveLength(2);
    expect(fetchBodies[1]).toContain('PROBLÈMES DÉTECTÉS AUTOMATIQUEMENT SUR LE RENDU FINAL');
    expect(getJob('cours')).toMatchObject({ state: 'done', outcome: 'ok' });

    // Quand l'utilisateur ouvre Relire dans Cours, il voit directement la version auto-corrigée + le bouton Annuler
    await act(async () => {
      root.render(<Cours repo={null} db={db} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    const relireBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Relire')!;
    expect(relireBtn).toBeTruthy();
    await act(async () => {
      relireBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    const textarea = host.querySelector<HTMLTextAreaElement>('.cours-md-textarea')!;
    expect(textarea.value).toContain('fréquence de coupure');
    expect(textarea.value).not.toContain('[illisible]');
    expect([...host.querySelectorAll('button')].some((b) => b.textContent === 'Annuler la réparation')).toBe(true);

    cancelAuto();
    resetJobs();
    vi.unstubAllGlobals();
  });

  it('permet de reclasser une fiche plusieurs fois dans Relire et Bibliothèque, mémorise matière/niveau et optimise le PDF d’un cours', async () => {
    localStorage.clear();
    const db = await openDb();
    const corpus = new CorpusStore(db, null);

    // 1. Reclassement multiple sur fiche : maths/mpsi -> physique/pcsi -> informatique/mp
    const baseFiche: Fiche = {
      schema_version: '1.2',
      meta: { titre: 'Filtre passe-bas', matiere: 'maths', niveau: 'mpsi', chapitre: 'OS9', statut: 'a_verifier' },
      pages: [{ blocks: [{ type: 'definition', terme: 'Passe-bas', enonce: 'Atténue les hautes fréquences.' }] }],
    };
    expect(validateFiche({ ...baseFiche, meta: { ...baseFiche.meta, matiere: 'informatique', niveau: 'mp' } })).toEqual([]);

    const p1 = await validerFiche(corpus, baseFiche);
    expect(p1).toBe('corpus/json/maths/filtre-passe-bas.json');

    const r1 = await reclassifyFiche(corpus, p1, { matiere: 'physique', niveau: 'pcsi' });
    expect(r1.path).toBe('corpus/json/physique/filtre-passe-bas.json');
    expect(r1.fiche.meta).toMatchObject({ matiere: 'physique', niveau: 'pcsi', statut: 'verifie' });

    const r2 = await reclassifyFiche(corpus, r1.path, { matiere: 'informatique', niveau: 'mp', titre: 'Filtre numérique' });
    expect(r2.path).toBe('corpus/json/informatique/filtre-numerique.json');
    expect(r2.fiche.meta).toMatchObject({ matiere: 'informatique', niveau: 'mp', titre: 'Filtre numérique' });

    const idx = await loadIndex(corpus, db);
    expect(idx.filter((i) => i.kind === 'fiche')).toHaveLength(1);
    expect(idx[0].path).toBe('corpus/json/informatique/filtre-numerique.json');

    // 2. Relire expose la section Classification & métadonnées
    const onPathChange = vi.fn();
    await act(async () => {
      root.render(<Review repo={null} db={db} draft={null} path={r2.path} onPathChange={onPathChange} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(host.querySelector('.classification-fieldset')).not.toBeNull();
    const selectMatiere = [...host.querySelectorAll('select')].find((s) => s.value === 'informatique')!;
    expect(selectMatiere).toBeTruthy();

    // 3. Generate mémorise la dernière matière et niveau choisis
    saveLastClassification({ matiere: 'physique', niveau: 'pcsi' });
    expect(loadLastClassification()).toEqual({ matiere: 'physique', niveau: 'pcsi' });
    await act(async () => {
      root.render(
        <Generate
          repo={null}
          db={db}
          onOpenDraft={vi.fn()}
          refs={EMPTY_REFS}
          onRefsChange={vi.fn()}
          onGoLibrary={vi.fn()}
        />,
      );
    });
    expect([...host.querySelectorAll<HTMLButtonElement>('.segbar-btn[role="radio"]')].some((b) => b.textContent?.includes('Physique') && b.getAttribute('aria-checked') === 'true')).toBe(true);
    expect([...host.querySelectorAll<HTMLButtonElement>('.segbar-btn[role="radio"]')].some((b) => b.textContent?.trim() === 'PCSI' && b.getAttribute('aria-checked') === 'true')).toBe(true);

    // 4. Library : Reclasser une fiche + Optimiser mise en page PDF (IA) sur un cours + Annuler
    saveSettings({
      geminiKey: 'K',
      model: 'gemini-2.5-flash',
      modelSecours: '',
      modeleActif: 'principal',
      maxPerMinute: 100,
      maxPerDay: 1000,
    });
    await corpus.writeFile(
      'corpus/cours/maths/series.md',
      buildCoursMd(
        { matiere: 'maths', niveau: 'mpsi', chapitre: 'Séries', source: 'notes', statut: 'verifie' },
        '# Séries\n\nParagraphe compact à structurer pour le PDF.',
      ),
      { message: 'save cours' },
    );

    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({
        candidates: [
          {
            finishReason: 'STOP',
            content: { parts: [{ text: '# Séries\n\n## 1. Critères\n\n> **Théorème.** Série géométrique.' }] },
          },
        ],
      }),
      { status: 200 },
    )));

    await act(async () => {
      root.render(<Library repo={null} db={db} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    const coursCard = host.querySelector<HTMLButtonElement>('button.libcard[data-slug="series"]')!;
    await act(async () => {
      coursCard.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    // Barre principale épurée : <= 5 boutons visibles + menu Plus d’actions
    expect(host.querySelectorAll('.lib-primary-acts > button, .lib-primary-acts > .lib-actions-wrap > button').length).toBeLessThanOrEqual(5);

    const openMoreMenu = async () => {
      const moreBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Plus d’actions'))!;
      expect(moreBtn).toBeTruthy();
      await act(async () => {
        moreBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
    };

    await openMoreMenu();
    const optBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Optimiser mise en page PDF (IA)')!;
    expect(optBtn).toBeTruthy();
    await act(async () => {
      optBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(host.textContent).toContain('Mise en page PDF optimisée par Gemini');
    expect(host.querySelector('.cours-reader-surface')?.textContent).toContain('Série géométrique');

    const undoLayoutBtn = [...host.querySelectorAll('.lib-notice-acts button')].find((b) => b.textContent === 'Annuler')!;
    expect(undoLayoutBtn).toBeTruthy();
    await act(async () => {
      undoLayoutBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(host.querySelector('.cours-reader-surface')?.textContent).toContain('Paragraphe compact');

    // Relire & corriger le scan (IA) dans Library
    await openMoreMenu();
    const proofBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Relire & corriger le scan (IA)')!;
    expect(proofBtn).toBeTruthy();
    await act(async () => {
      proofBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(host.textContent).toContain('Scan relu et corrigé par Gemini');

    // Reclasser depuis Library (via Plus d’actions)
    await openMoreMenu();
    const reclassBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Reclasser')!;
    await act(async () => {
      reclassBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(host.querySelector('.reclass-panel')).not.toBeNull();
    vi.unstubAllGlobals();
  });

  it('active automatiquement les liens Wikipédia en philo/histoire dans Cours et Bibliothèque, avec bascule et IA, et isole Mode lecture en portal', async () => {
    localStorage.clear();
    saveSettings({
      geminiKey: 'K',
      model: 'gemini-2.5-flash',
      modelSecours: '',
      modeleActif: 'principal',
      maxPerMinute: 100,
      maxPerDay: 1000,
    });
    const db = await openDb();

    // 1. Dans Cours en philosophie : liens Wikipédia automatiques dans l'aperçu + bascule + IA
    await act(async () => {
      root.render(
        <Cours
          repo={null}
          db={db}
          initialEdit={{
            path: 'corpus/cours/philosophie/morale.md',
            meta: { matiere: 'philosophie', niveau: 'mpsi', chapitre: 'Morale', source: 'cours' },
            md: '# Morale\n\nEmmanuel Kant et Hannah Arendt analysent la banalité du mal et le contrat social.',
          }}
        />,
      );
    });

    const liveLinks = host.querySelectorAll<HTMLAnchorElement>('.cours-live-preview a.wiki-link');
    expect(liveLinks.length).toBeGreaterThanOrEqual(4);
    expect([...liveLinks].some((a) => a.href === 'https://fr.wikipedia.org/wiki/Emmanuel_Kant')).toBe(true);

    const wikiToggle = [...host.querySelectorAll('button')].find((b) =>
      (b.getAttribute('aria-label') || b.textContent || '').startsWith('Wikipédia ('),
    )!;
    expect(wikiToggle).toBeTruthy();
    await act(async () => {
      wikiToggle.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(wikiToggle.getAttribute('aria-label') || wikiToggle.textContent).toBe('Wikipédia : non');
    expect(host.querySelectorAll('.cours-live-preview a.wiki-link')).toHaveLength(0);

    await act(async () => {
      wikiToggle.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(host.querySelectorAll('.cours-live-preview a.wiki-link').length).toBeGreaterThanOrEqual(4);

    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [
                {
                  text: '# Morale\n\n[Emmanuel Kant](https://fr.wikipedia.org/wiki/Emmanuel_Kant) et [Hannah Arendt](https://fr.wikipedia.org/wiki/Hannah_Arendt) analysent la [banalité du mal](https://fr.wikipedia.org/wiki/Banalit%C3%A9_du_mal) et le [contrat social](https://fr.wikipedia.org/wiki/Contrat_social).',
                },
              ],
            },
          },
        ],
      }),
      { status: 200 },
    )));

    const moreToolsBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Plus d’outils'))!;
    await act(async () => {
      moreToolsBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const wikiAiBtn = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Lier à Wikipédia (IA)')!;
    await act(async () => {
      wikiAiBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(host.querySelector<HTMLTextAreaElement>('.cours-md-textarea')!.value).toContain('https://fr.wikipedia.org/wiki/Hannah_Arendt');

    // 2. Dans Library en histoire : liens Wikipédia automatiques + Mode lecture rendu en portal sur document.body
    const corpus = new CorpusStore(db, null);
    await corpus.writeFile(
      'corpus/cours/histoire/guerre-froide.md',
      buildCoursMd(
        { matiere: 'histoire', niveau: 'mpsi', chapitre: 'Guerre froide', source: 'cours', statut: 'verifie' },
        '# Guerre froide\n\nLa Guerre froide oppose les blocs après la Conférence de Yalta et le Plan Marshall.',
      ),
      { message: 'save histoire' },
    );

    await act(async () => {
      root.render(<Library repo={null} db={db} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    const histCard = host.querySelector<HTMLButtonElement>('button.libcard[data-slug="guerre-froide"]')!;
    await act(async () => {
      histCard.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    const readerLinks = host.querySelectorAll<HTMLAnchorElement>('.cours-reader-surface a.wiki-link');
    expect(readerLinks.length).toBeGreaterThanOrEqual(3);
    expect([...readerLinks].some((a) => a.href === 'https://fr.wikipedia.org/wiki/Plan_Marshall')).toBe(true);

    const libToggle = [...host.querySelectorAll('button')].find((b) =>
      (b.getAttribute('aria-label') || b.textContent || '').startsWith('Wikipédia ('),
    )!;
    await act(async () => {
      libToggle.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(libToggle.getAttribute('aria-label') || libToggle.textContent).toBe('Wikipédia : non');
    expect(host.querySelectorAll('.cours-reader-surface a.wiki-link')).toHaveLength(0);

    await act(async () => {
      libToggle.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const modeLectureBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Mode lecture')!;
    await act(async () => {
      modeLectureBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    // Portal sur document.body et verrouillage du scroll de la page derrière la modale
    expect(host.querySelector('.reader-modal-overlay')).toBeNull();
    const overlay = document.body.querySelector('.reader-modal-overlay')!;
    expect(overlay).not.toBeNull();
    expect(document.body.style.overflow).toBe('hidden');
    expect(overlay.querySelectorAll('.reader-modal-body a.wiki-link').length).toBeGreaterThanOrEqual(3);

    const closeBtn = overlay.querySelector<HTMLButtonElement>('.reader-close-btn')!;
    await act(async () => {
      closeBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(document.body.querySelector('.reader-modal-overlay')).toBeNull();
    expect(document.body.style.overflow).toBe('');
    vi.unstubAllGlobals();
  });

  it('permet de partager l’application à un ami, d’importer un cours .md ou une fiche .json sans écraser, et de régler la typo PDF', async () => {
    localStorage.clear();
    const db = await openDb();
    const corpus = new CorpusStore(db, null);

    // 1. Message d'invitation avec lien AI Studio & notice de clé personnelle
    const msg = buildAppShareMessage('https://exemple.fr/sequentia/');
    expect(msg).toContain('https://exemple.fr/sequentia/');
    expect(msg).toContain(GEMINI_STUDIO_KEY_URL);

    // 2. Import de cours .md et de fiche .json partagés sans écrasement en cas de doublon
    const mdCours = new File(
      ['---\nmatiere: anglais\nniveau: cpge\nchapitre: Virginia Woolf\n---\n# A Room of One’s Own\n\nEssai littéraire.'],
      'woolf.md',
      { type: 'text/markdown' },
    );
    const mdCoursDup = new File(
      ['---\nmatiere: anglais\nniveau: cpge\nchapitre: Virginia Woolf\n---\n# A Room of One’s Own\n\nDeuxième version.'],
      'woolf-2.md',
      { type: 'text/markdown' },
    );
    const sharedFiche: Fiche = {
      schema_version: '1.1',
      meta: { titre: 'Kant en bref', matiere: 'philosophie', niveau: 'cpge', chapitre: 'Morale', statut: 'verifie' },
      pages: [{ blocks: [{ type: 'definition', terme: 'Impératif', enonce: 'Loi morale.' }] }],
    };
    const jsonFiche = new File([JSON.stringify(sharedFiche)], 'kant.fiche.json', { type: 'application/json' });

    const imported = await importSharedDocuments(corpus, [mdCours, mdCoursDup, jsonFiche]);
    expect(imported).toEqual({ cours: 2, fiches: 1, drafts: 0, skipped: 0 });
    const tree = await corpus.listTree();
    expect(tree.filter((t) => t.path.startsWith('corpus/cours/anglais/'))).toHaveLength(2);
    expect(tree.some((t) => t.path === 'corpus/json/philosophie/kant-en-bref.json')).toBe(true);

    // 3. Settings expose la section Partage ami + choix Typographie PDF
    await act(async () => {
      root.render(<Settings db={db} />);
    });
    expect(host.textContent).toContain('Partager l’application à un ami');
    // La typo PDF vit dans le sous-onglet Apparence > PDF de cours
    const pdfTab = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'PDF de cours')!;
    await act(async () => {
      pdfTab.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(host.textContent).toContain('Mise en page des PDF de cours');
    const serifRadio = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.trim() === 'Serif',
    )!;
    expect(serifRadio).toBeTruthy();
    await act(async () => {
      serifRadio.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(serifRadio.getAttribute('aria-pressed')).toBe('true');

    // 4. Library expose Importer (.md, .json), Partager ce cours (.md) et Typo PDF dans Plus d'actions
    await act(async () => {
      root.render(<Library repo={null} db={db} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    const filtersBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith('Filtres'))!;
    await act(async () => {
      filtersBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect([...host.querySelectorAll('button')].some((b) => b.textContent === 'Importer (.md, .json)')).toBe(true);
    await act(async () => {
      filtersBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const woolfCard = host.querySelector<HTMLButtonElement>('button.libcard[data-slug="virginia-woolf"]')!;
    await act(async () => {
      woolfCard.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    const moreBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Plus d’actions'))!;
    await act(async () => {
      moreBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(host.textContent).toContain('Partager ce cours (.md)');
    expect(host.textContent).toContain('Copier en Markdown');
    expect(host.textContent).toContain('Typo PDF');
  });
});
