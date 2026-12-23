// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveCoursPdfQualityScale } from '../src/lib/export/coursPdf';
import {
  draftPathForId,
  isDraftSyncPath,
  MAX_SYNC_CONTENT_LEN,
  mergeDraftLists,
  type CloudCorpusItemDoc,
} from '../src/lib/firebase/sync';
import { openDb, runWithoutDraftSyncHooks, setDraftSyncHooks, type Draft } from '../src/lib/storage/db';
import { getSettings } from '../src/lib/storage/settings';
import { DEFAULT_PALETTE } from '../src/lib/render/palette';
import { DEFAULT_POLICES, DEFAULT_TAILLES } from '../src/lib/render/typo';
import PdfExportModal from '../src/ui/PdfExportModal';
import type { Fiche } from '../src/lib/types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Fenêtre unifiée d’export PDF, éco-encre & synchro des brouillons', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    localStorage.clear();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    setDraftSyncHooks({});
    await act(async () => {
      root.unmount();
    });
    host.remove();
    vi.restoreAllMocks();
  });

  it('resolveCoursPdfQualityScale renvoie 1.5, 2 et 3 selon la qualité choisie', () => {
    expect(resolveCoursPdfQualityScale('leger')).toBe(1.5);
    expect(resolveCoursPdfQualityScale('standard')).toBe(2);
    expect(resolveCoursPdfQualityScale('haute')).toBe(3);
    expect(resolveCoursPdfQualityScale(undefined)).toBe(2);
  });

  it('mergeDraftLists fusionne les brouillons en last-write-wins et ignore les entrées invalides ou trop lourdes', () => {
    const local: Draft[] = [
      { id: 'd-local', fiche: null, raw: 'recent', problems: [], updatedAt: 500 },
      { id: 'd-old', fiche: null, raw: 'vieux', problems: [], updatedAt: 100 },
      { id: 'd-big', fiche: null, raw: 'x'.repeat(MAX_SYNC_CONTENT_LEN + 20), problems: [], updatedAt: 900 },
    ];
    const remote: CloudCorpusItemDoc[] = [
      {
        ownerId: 'u1',
        path: draftPathForId('d-local'),
        kind: 'autre',
        content: JSON.stringify({ id: 'd-local', fiche: null, raw: 'distant-vieux', problems: [], updatedAt: 200 }),
        sha: 'r1',
        clientUpdatedAt: 200,
      },
      {
        ownerId: 'u1',
        path: draftPathForId('d-old'),
        kind: 'autre',
        content: JSON.stringify({ id: 'd-old', fiche: null, raw: 'distant-recent', problems: [], updatedAt: 400 }),
        sha: 'r2',
        clientUpdatedAt: 400,
      },
      {
        ownerId: 'u1',
        path: draftPathForId('d-new'),
        kind: 'autre',
        content: JSON.stringify({ id: 'd-new', fiche: null, raw: 'nouveau-ipad', problems: [], updatedAt: 300 }),
        sha: 'r3',
        clientUpdatedAt: 300,
      },
      {
        ownerId: 'u1',
        path: 'drafts/corrompu.json',
        kind: 'autre',
        content: '{pas-du-json',
        sha: 'r4',
        clientUpdatedAt: 999,
      },
      {
        ownerId: 'u1',
        path: 'corpus/cours/maths/suites.md',
        kind: 'cours',
        content: '# Suites',
        sha: 'c1',
        clientUpdatedAt: 999,
      },
    ];

    expect(isDraftSyncPath(draftPathForId('a/b c'))).toBe(true);
    expect(isDraftSyncPath('corpus/cours/maths/suites.md')).toBe(false);

    const res = mergeDraftLists(local, remote);
    expect(res.toPull.map((d) => [d.id, d.raw])).toEqual([
      ['d-old', 'distant-recent'],
      ['d-new', 'nouveau-ipad'],
    ]);
    expect(res.toPush.map((d) => d.id)).toEqual(['d-local']);
  });

  it('runWithoutDraftSyncHooks bloque les notifications d’écho lors d’un pull', async () => {
    const onSave = vi.fn();
    const onDelete = vi.fn();
    setDraftSyncHooks({ onSave, onDelete });

    const db = await openDb();
    await runWithoutDraftSyncHooks(async () => {
      await db.putDraft({ id: 'pulled', fiche: null, raw: 'ok', problems: [], updatedAt: 1 });
    });
    expect(onSave).not.toHaveBeenCalled();

    await db.putDraft({ id: 'local-edit', fiche: null, raw: 'edit', problems: [], updatedAt: 2 });
    expect(onSave).toHaveBeenCalledTimes(1);

    await db.deleteDraft('local-edit');
    expect(onDelete).toHaveBeenCalledWith('local-edit');
  });

  it('PdfExportModal affiche l’aperçu A4 paginé d’un cours, persiste la qualité et active le mode éco-encre', async () => {
    await act(async () => {
      root.render(
        <PdfExportModal
          target={{
            kind: 'cours',
            title: 'Séries numériques',
            matiere: 'maths',
            md: '# Séries numériques\n\nUne série converge si la suite des sommes partielles converge.',
          }}
          onClose={() => {}}
        />,
      );
    });

    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog).toBeTruthy();
    expect(dialog!.textContent).toContain('Séries numériques');
    expect(dialog!.textContent).toContain('Qualité & poids');
    expect(dialog!.textContent).toContain('Mode éco-encre (N&B)');
    expect(document.body.querySelectorAll('.cours-pdf-page').length).toBeGreaterThanOrEqual(1);

    const highBtn = [...dialog!.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes('Haute 3×'),
    )!;
    const ecoBtn = [...dialog!.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes('Mode éco-encre'),
    )!;

    await act(async () => {
      highBtn.click();
      ecoBtn.click();
    });

    expect(getSettings().coursPdfQuality).toBe('haute');
    expect(getSettings().coursPdfEcoInk).toBe(true);
    expect(document.body.querySelector('.cours-pdf-page')?.getAttribute('data-eco-ink')).toBe('1');
  });

  it('PdfExportModal affiche aussi l’aperçu d’une fiche et applique data-eco-ink="1"', async () => {
    const fiche: Fiche = {
      schema_version: '1.1',
      meta: { titre: 'Théorème de Rolle', matiere: 'maths', niveau: 'mpsi', chapitre: 'Dérivabilité', statut: 'verifie' },
      pages: [{ blocks: [{ type: 'theoreme', nom: 'Rolle', enonce: 'Soit $f$ continue sur $[a,b]$.' }] }],
    };

    await act(async () => {
      root.render(
        <PdfExportModal
          target={{
            kind: 'fiche',
            fiche,
            style: { palette: DEFAULT_PALETTE, polices: DEFAULT_POLICES, tailles: DEFAULT_TAILLES },
          }}
          onClose={() => {}}
        />,
      );
    });

    const dialog = document.body.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Théorème de Rolle');
    expect(document.body.querySelectorAll('.pdf-export-pages-list .fiche-page').length).toBe(1);

    const ecoBtn = [...dialog.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes('Mode éco-encre'),
    )!;
    await act(async () => {
      ecoBtn.click();
    });
    expect(document.body.querySelector('.pdf-export-pages-list .fiche-page')?.getAttribute('data-eco-ink')).toBe('1');
  });
});
