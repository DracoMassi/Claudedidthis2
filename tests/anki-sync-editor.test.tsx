import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportAnkiTsv } from '../src/lib/anki/cards';
import {
  extractLocalCards,
  loadAnkiDecks,
} from '../src/lib/anki/decks';
import { generateAnkiCardsWithGemini } from '../src/lib/anki/generate';
import { ANKI_KV_KEY, formatNextInterval, loadAnkiStore, scheduleCard } from '../src/lib/anki/sm2';
import { DRIVE_BACKUP_NAME, restoreBackupFromDrive, syncBackupToDrive } from '../src/lib/drive/sync';
import {
  BLOCK_CATALOG,
  appendPage,
  createBlockTemplate,
  duplicateBlock,
  insertBlockAt,
  moveBlock,
  removeBlockAt,
  removePageAt,
} from '../src/lib/relire/blockTemplates';
import { buildScanPdf } from '../src/lib/scan/enhance';
import { validateFiche } from '../src/lib/schema/validate';
import { CorpusStore, STARTER_COURS_MD, STARTER_FICHE, seedStarterExample } from '../src/lib/storage/corpus';
import { openDb } from '../src/lib/storage/db';
import { getSettings, saveSettings } from '../src/lib/storage/settings';
import type { Fiche } from '../src/lib/types';
import AnkiDeck from '../src/ui/AnkiDeck';
import Cours from '../src/ui/Cours';
import Library from '../src/ui/Library';
import Review from '../src/ui/Review';
import ThemeSettings from '../src/ui/ThemeSettings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// PNG 1x1 valide minimal pour tester buildScanPdf
const TINY_PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2Z0AAAAASUVORK5CYII=';

describe('Anki SM-2, paquets à la demande & génération Gemini', () => {
  it('extrait et filtre hors ligne depuis une fiche ou un cours Markdown selon le nombre et le focus', () => {
    expect(validateFiche(STARTER_FICHE)).toEqual([]);
    const capped = extractLocalCards({
      deckId: 'd1',
      sourceTitle: 'TVI',
      matiere: 'maths',
      fiche: STARTER_FICHE,
      count: 2,
      focus: 'methodes_pieges',
    });
    expect(capped).toHaveLength(2);
    expect(capped.some((c) => c.kind === 'Méthode')).toBe(true);
    expect(capped.every((c) => c.kind !== 'Piège' && c.kind !== 'QCM')).toBe(true);

    const fromCours = extractLocalCards({
      deckId: 'd2',
      sourceTitle: 'Continuité',
      matiere: 'maths',
      markdown: STARTER_COURS_MD,
      count: 10,
      focus: 'mixte',
    });
    expect(fromCours.length).toBeGreaterThanOrEqual(2);
    expect(fromCours.some((c) => c.kind === 'Théorème' || c.kind === 'Méthode')).toBe(true);

    const tsv = exportAnkiTsv(capped);
    expect(tsv).toContain('#separator:tab');
    expect(tsv).toContain('#tags column:3');
  });

  it('génère des cartes Anki via Gemini à partir d’un fichier PDF/scan et de paramètres', async () => {
    localStorage.clear();
    saveSettings({ geminiKey: 'test-key' });
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      cards: [
                        {
                          kind: 'Définition',
                          frontTitle: 'Limite finie',
                          frontPrompt: 'Définir $\\lim_{x \\to a} f(x) = \\ell$.',
                          backLines: ['Pour tout $\\varepsilon > 0$, il existe $\\eta > 0$...'],
                        },
                        {
                          kind: 'QCM',
                          frontTitle: 'Continuité',
                          frontPrompt: 'Quelle condition suffit sur $[a,b]$ ?',
                          backLines: ['Réponse A'],
                          qcm: {
                            question: 'Quelle condition suffit sur $[a,b]$ ?',
                            choix: ['Continuité', 'Monotonie seule', 'Dérivabilité ailleurs'],
                            reponse: 0,
                            explication: 'Le TVI exige la continuité.',
                          },
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const cards = await generateAnkiCardsWithGemini({
      settings: getSettings(),
      deckId: 'deck-gem',
      title: 'Limites',
      matiere: 'maths',
      count: 2,
      focus: 'mixte',
      difficulty: 'approfondi',
      files: [{ name: 'scan.pdf', mime: 'application/pdf', data: new Uint8Array([37, 80, 68, 70]) }],
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(cards).toHaveLength(2);
    expect(cards[1].kind).toBe('QCM');
    expect(cards[1].qcm?.choix).toHaveLength(3);
  });

  it('calcule correctement les intervalles SM-2 et les libellés', () => {
    const t0 = 1_700_000_000_000;
    const s1 = scheduleCard(undefined, 3, t0);
    expect(s1.intervalDays).toBe(1);
    expect(s1.reps).toBe(1);

    const s2 = scheduleCard(s1, 3, t0 + 86_400_000);
    expect(s2.intervalDays).toBe(6);
    expect(s2.reps).toBe(2);

    const fail = scheduleCard(s2, 1, t0 + 2 * 86_400_000);
    expect(fail.reps).toBe(0);
    expect(fail.intervalDays).toBe(0);

    expect(formatNextInterval(undefined, 1)).toContain('10 min');
    expect(formatNextInterval(undefined, 4)).toContain('4 j');
  });
});

describe('Scanner multi-pages -> PDF A4', () => {
  it('assemble plusieurs pages scannées en un PDF multi-pages valide', async () => {
    const raw = Uint8Array.from(atob(TINY_PNG_B64), (c) => c.charCodeAt(0));
    const blob = new Blob([raw], { type: 'image/png' });
    const pdfBytes = await buildScanPdf([{ blob }, { blob }]);
    expect(new TextDecoder().decode(pdfBytes.slice(0, 5))).toBe('%PDF-');
    const doc = await PDFDocument.load(pdfBytes);
    expect(doc.getPageCount()).toBe(2);
  });
});

describe('Édition directe des blocs & pages (Relire)', () => {
  it('fournit un catalogue valide, réordonne, duplique, supprime et ajoute des pages', () => {
    for (const entry of BLOCK_CATALOG) {
      const fiche: Fiche = {
        schema_version: '1.1',
        meta: { titre: 'Test', matiere: 'maths', niveau: 'mpsi', chapitre: 'C', statut: 'a_verifier' },
        pages: [{ blocks: [createBlockTemplate(entry.type)] }],
      };
      expect(validateFiche(fiche), `Bloc ${entry.type}`).toEqual([]);
    }

    const p0: Fiche['pages'] = [
      { titre_page: 'P1', blocks: [createBlockTemplate('definition'), createBlockTemplate('formule')] },
    ];
    const moved = moveBlock(p0, 0, 0, 1);
    expect(moved[0].blocks.map((b) => b.type)).toEqual(['formule', 'definition']);

    const dup = duplicateBlock(moved, 0, 0);
    expect(dup[0].blocks).toHaveLength(3);
    expect(dup[0].blocks[1]).toEqual(dup[0].blocks[0]);

    const ins = insertBlockAt(dup, 0, createBlockTemplate('formulaire'));
    expect(ins[0].blocks).toHaveLength(4);
    expect(ins[0].blocks[3].type).toBe('formulaire');

    const rem = removeBlockAt(ins, 0, 3);
    expect(rem[0].blocks).toHaveLength(3);

    const pages = appendPage(rem);
    expect(pages).toHaveLength(2);
    expect(removePageAt(pages, 1)).toHaveLength(1);
    expect(removePageAt(rem, 0)).toHaveLength(1);
  });
});

describe('Synchronisation Google Drive (espace complet sans clés)', () => {
  it('sauvegarde et restaure fiches, progression Anki et réglages via Drive', async () => {
    localStorage.clear();
    saveSettings({
      geminiKey: 'SECRET-KEY-NEVER-SENT',
      appLogo: { mode: 'monogramme', texte: 'MonLab', style: 'editorial', monogramme: 'etoile', taille: 30 },
    });
    const db = await openDb();
    const corpus = new CorpusStore(db, null);
    await seedStarterExample(corpus);
    await db.put(ANKI_KV_KEY, { card1: { reps: 2, intervalDays: 6, ease: 2.5, dueAt: 123456, lastReviewedAt: 120000 } });

    let uploadedJson = '';
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('application%2Fvnd.google-apps.folder')) {
        return new Response(JSON.stringify({ files: [{ id: 'folder-1', name: 'Séquentia', mimeType: 'application/vnd.google-apps.folder' }] }), { status: 200 });
      }
      if (url.includes(encodeURIComponent(DRIVE_BACKUP_NAME)) || url.includes('sequentia-sauvegarde.json')) {
        if (!uploadedJson) return new Response(JSON.stringify({ files: [] }), { status: 200 });
        return new Response(JSON.stringify({ files: [{ id: 'file-1', name: DRIVE_BACKUP_NAME, mimeType: 'application/json' }] }), { status: 200 });
      }
      if (url.includes('/upload/drive/v3/files')) {
        const fd = init?.body as FormData;
        const file = fd.get('file') as Blob;
        uploadedJson = await file.text();
        return new Response(JSON.stringify({ id: 'file-1', name: DRIVE_BACKUP_NAME, mimeType: 'application/json' }), { status: 200 });
      }
      if (url.includes('/files/file-1?alt=media')) {
        return new Response(uploadedJson, { status: 200 });
      }
      return new Response('{}', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const up = await syncBackupToDrive('tok-1', db);
    expect(up.fiches).toBe(1);
    expect(up.cours).toBe(1);
    expect(uploadedJson).not.toContain('SECRET-KEY-NEVER-SENT');
    expect(uploadedJson).toContain('MonLab');

    localStorage.clear();
    const db2 = await openDb();
    const res = await restoreBackupFromDrive('tok-2', db2);
    expect(res.fiches).toBe(1);
    expect(res.cours).toBe(1);
    expect(getSettings().appLogo.texte).toBe('MonLab');
    expect((await loadAnkiStore(db2)).card1?.intervalDays).toBe(6);

    vi.unstubAllGlobals();
  });
});

describe('UI : Studio Réviser à la demande, Export PDF Cours, Scanner, Review & ThemeSettings', () => {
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

  const buttonByText = (t: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(t));

  it('AnkiDeck démarre sur le studio à la demande, crée un paquet paramétré et note en SM-2', async () => {
    const db = await openDb();
    const corpus = new CorpusStore(db, null);
    await seedStarterExample(corpus);

    await act(async () => {
      root.render(
        <AnkiDeck
          repo={null}
          db={db}
          initialTarget={{ path: 'corpus/json/maths/theoreme-des-valeurs-intermediaires.json', title: 'TVI' }}
        />,
      );
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 40)); });

    expect(host.textContent).toContain('Créer un paquet sur mesure');
    await act(async () => { buttonByText('Glisser un fichier / Scan')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(host.textContent).toContain('Scanner (iPhone / iPad)');
    await act(async () => { buttonByText('Cours ou fiche')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });

    // Règle le nombre à 5 (ou extraction locale rapide)
    await act(async () => { buttonByText('5')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    const extractBtn = buttonByText('Extraction rapide hors ligne');
    expect(extractBtn).toBeDefined();
    await act(async () => { extractBtn!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 40)); });

    const savedDecks = await loadAnkiDecks(db);
    expect(savedDecks).toHaveLength(1);
    expect(savedDecks[0].cards).toHaveLength(3);

    const revealBtn = buttonByText('Afficher la réponse');
    expect(revealBtn).toBeDefined();
    await act(async () => { revealBtn!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });

    const goodBtn = buttonByText('Bien');
    expect(goodBtn).toBeDefined();
    await act(async () => { goodBtn!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });

    const stored = await loadAnkiStore(db);
    expect(Object.keys(stored).length).toBe(1);
    expect(host.textContent).toContain('1 vues aujourd’hui');
  });

  it('Library affiche Exporter en PDF, Drive PDF, Imprimer et Réviser sur un cours ouvert', async () => {
    const db = await openDb();
    const corpus = new CorpusStore(db, null);
    await seedStarterExample(corpus);

    await act(async () => { root.render(<Library repo={null} db={db} onStudy={vi.fn()} />); });
    await act(async () => { await new Promise((r) => setTimeout(r, 40)); });

    const coursCard = host.querySelector<HTMLButtonElement>('button.libcard[data-slug="continuite-et-tvi-exemple"]')!;
    expect(coursCard).not.toBeNull();
    await act(async () => { coursCard.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 40)); });

    expect(buttonByText('Mode lecture')).toBeDefined();
    expect(buttonByText('Exporter en PDF')).toBeDefined();
    expect(buttonByText('Khôlles & TD')).toBeDefined();
    const moreBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Plus d’actions'));
    expect(moreBtn).toBeDefined();
    await act(async () => { moreBtn!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(buttonByText('Enregistrer sur Drive (PDF)')).toBeDefined();
    expect(buttonByText('Imprimer')).toBeDefined();
  });

  it('Cours propose le scanner iPhone/iPad et l’export PDF sur le cours rendu', async () => {
    const db = await openDb();
    await act(async () => { root.render(<Cours repo={null} db={db} onCreateAnki={vi.fn()} />); });
    expect(buttonByText('Scanner (iPhone / iPad)')).toBeDefined();

    const ta = host.querySelector<HTMLTextAreaElement>('textarea')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(ta, '# Chapitre test\n\n> **Définition.** Soit $x \\in \\mathbb{R}$.');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { buttonByText('Utiliser ce texte')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });

    expect(buttonByText('Exporter le rendu en PDF')).toBeDefined();
    expect(buttonByText('Créer des flashcards')).toBeDefined();
  });

  it('Review permet d’ajouter, dupliquer et supprimer un bloc visuellement', async () => {
    const db = await openDb();
    const draft = {
      id: 'd-test',
      brief: { id: 'b', matiere: 'maths', niveau: 'mpsi', chapitre: 'C', sujet: 'Test' },
      fiche: structuredClone(STARTER_FICHE),
      problems: [],
      updatedAt: Date.now(),
    };
    await db.putDraft(draft);

    await act(async () => { root.render(<Review repo={null} db={db} draft={draft} path={null} />); });
    const countLegends = () => host.querySelectorAll('fieldset legend').length;
    const initial = countLegends();

    await act(async () => { buttonByText('+ Ajouter ce bloc')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(countLegends()).toBe(initial + 1);

    await act(async () => { buttonByText('Dupliquer')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(countLegends()).toBe(initial + 2);

    await act(async () => { buttonByText('Supprimer')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(countLegends()).toBe(initial + 1);
  });

  it('ThemeSettings permet de basculer vers Classique et de personnaliser le logo', async () => {
    await act(async () => { root.render(<ThemeSettings />); });
    expect(getSettings().uiStyle).toBe('studio');

    await act(async () => { buttonByText('Classique')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(getSettings().uiStyle).toBe('classique');

    await act(async () => { buttonByText('Papier pointillé')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(getSettings().uiBg).toBe('points');

    await act(async () => { buttonByText('Emblème + texte')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(getSettings().appLogo.mode).toBe('monogramme');

    await act(async () => { buttonByText('Grand')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(getSettings().appLogo.taille).toBe(36);

    await act(async () => { buttonByText('Réinitialiser le logo')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(getSettings().appLogo.mode).toBe('texte');
    expect(getSettings().appLogo.taille).toBe(24);
  });
});
