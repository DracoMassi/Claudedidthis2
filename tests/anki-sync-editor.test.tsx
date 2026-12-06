import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cardsFromFiche, exportAnkiTsv } from '../src/lib/anki/cards';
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
import { validateFiche } from '../src/lib/schema/validate';
import { CorpusStore, STARTER_FICHE, seedStarterExample } from '../src/lib/storage/corpus';
import { openDb } from '../src/lib/storage/db';
import { getSettings, saveSettings } from '../src/lib/storage/settings';
import type { Fiche } from '../src/lib/types';
import AnkiDeck from '../src/ui/AnkiDeck';
import Review from '../src/ui/Review';
import ThemeSettings from '../src/ui/ThemeSettings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Anki SM-2 & extraction de flashcards', () => {
  it('valide STARTER_FICHE selon le schéma et extrait toutes les cartes attendues (dont QCM)', () => {
    expect(validateFiche(STARTER_FICHE)).toEqual([]);
    const starterCards = cardsFromFiche('corpus/json/maths/tvi.json', STARTER_FICHE);
    expect(starterCards).toHaveLength(3);
    expect(starterCards.some((c) => c.kind === 'Théorème')).toBe(true);
    expect(starterCards.some((c) => c.kind === 'Méthode')).toBe(true);
    expect(starterCards.some((c) => c.kind === 'Piège')).toBe(true);

    const ficheWithQcm: Fiche = {
      ...STARTER_FICHE,
      pages: [
        {
          blocks: [
            createBlockTemplate('definition'),
            createBlockTemplate('qcm'),
          ],
        },
      ],
    };
    const qcmCards = cardsFromFiche('corpus/json/maths/qcm.json', ficheWithQcm);
    expect(qcmCards.some((c) => c.kind === 'Définition')).toBe(true);
    expect(qcmCards.some((c) => c.kind === 'QCM' && c.qcm?.choix.length === 3)).toBe(true);

    const tsv = exportAnkiTsv(starterCards);
    expect(tsv).toContain('#separator:tab');
    expect(tsv).toContain('#tags column:3');
    expect(tsv).toContain('\\(');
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

    const ins = insertBlockAt(dup, 0, createBlockTemplate('piege'));
    expect(ins[0].blocks).toHaveLength(4);
    expect(ins[0].blocks[3].type).toBe('piege');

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

describe('UI : AnkiDeck, Édition directe Review & ThemeSettings (logo + style réversible)', () => {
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

  it('AnkiDeck révèle une carte et enregistre la note SM-2 dans IndexedDB', async () => {
    const db = await openDb();
    const corpus = new CorpusStore(db, null);
    await seedStarterExample(corpus);

    await act(async () => { root.render(<AnkiDeck repo={null} db={db} />); });
    await act(async () => { await new Promise((r) => setTimeout(r, 40)); });

    expect(host.textContent).toContain('à réviser');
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

  it('ThemeSettings permet de basculer vers Classique (statique) et de personnaliser le logo', async () => {
    await act(async () => { root.render(<ThemeSettings />); });
    expect(getSettings().uiStyle).toBe('studio');

    await act(async () => { buttonByText('Classique (statique)')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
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
