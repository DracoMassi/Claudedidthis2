import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
import { CorpusStore, STARTER_FICHE, seedStarterExample } from '../src/lib/storage/corpus';
import { openDb } from '../src/lib/storage/db';
import { getSettings, saveSettings } from '../src/lib/storage/settings';
import type { Fiche } from '../src/lib/types';
import Cours from '../src/ui/Cours';
import Library from '../src/ui/Library';
import Review from '../src/ui/Review';
import ThemeSettings from '../src/ui/ThemeSettings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// PNG 1x1 valide minimal pour tester buildScanPdf
const TINY_PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2Z0AAAAASUVORK5CYII=';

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
    await db.put('sequentia.anki.sm2', { card1: { reps: 2, intervalDays: 6, ease: 2.5, dueAt: 123456, lastReviewedAt: 120000 } });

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
    expect(((await db2.get('sequentia.anki.sm2')) as Record<string, { intervalDays?: number }> | undefined)?.card1?.intervalDays).toBe(6);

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

  it('Library revient à la mosaïque au reclic sur la carte ouverte, via ← Mosaïque et via Échap', async () => {
    const db = await openDb();
    const corpus = new CorpusStore(db, null);
    await seedStarterExample(corpus);

    await act(async () => { root.render(<Library db={db} />); });
    await act(async () => { await new Promise((r) => setTimeout(r, 40)); });

    const card = host.querySelector<HTMLButtonElement>('button.libcard[data-slug="continuite-et-tvi-exemple"]')!;
    expect(card).not.toBeNull();

    // 1. Reclic sur la carte déjà ouverte
    await act(async () => { card.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(host.querySelector('#lib-reader')).not.toBeNull();
    expect(card.getAttribute('aria-pressed')).toBe('true');

    await act(async () => { card.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(host.querySelector('#lib-reader')).toBeNull();
    expect(card.getAttribute('aria-pressed')).toBe('false');

    // 2. Bouton ← Mosaïque
    await act(async () => { card.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    const backBtn = buttonByText('← Mosaïque');
    expect(backBtn).toBeDefined();
    await act(async () => { backBtn!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(host.querySelector('#lib-reader')).toBeNull();

    // 3. Touche Échap
    await act(async () => { card.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(host.querySelector('#lib-reader')).not.toBeNull();
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(host.querySelector('#lib-reader')).toBeNull();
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

    await act(async () => { buttonByText('Ajouter un bloc')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('.notion-block-popover [role="menuitem"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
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

    await act(async () => { buttonByText('Emblème + texte')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(getSettings().appLogo.mode).toBe('monogramme');

    await act(async () => { buttonByText('Grand')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(getSettings().appLogo.taille).toBe(36);

    await act(async () => { buttonByText('Réinitialiser le logo')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(getSettings().appLogo.mode).toBe('texte');
    expect(getSettings().appLogo.taille).toBe(24);
  });
});
