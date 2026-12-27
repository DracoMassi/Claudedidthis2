import { beforeEach, describe, expect, it } from 'vitest';
import { loadLastClassification, syncNiveauFromFiliere } from '../src/lib/classification';
import { clearLotCache, inspectLotCache, setCachedLotMarkdown } from '../src/lib/cours/lotCache';
import { clearReferenceDocs, loadReferenceDocs, saveReferenceDocs } from '../src/lib/generate/referenceDocs';
import type { Db } from '../src/lib/storage/db';
import { clearRemoteFontCache, CUSTOM_FONTS_KEY, inspectFontStorage, REMOTE_FONTS_KEY } from '../src/lib/storage/fontsDb';

function makeMemoryDb(): Db {
  const store = new Map<string, unknown>();
  return {
    get: async (k: string) => store.get(k),
    put: async (k: string, v: unknown) => {
      if (v === undefined) store.delete(k);
      else store.set(k, v);
    },
    all: async () => [...store.entries()].map(([k, v]) => ({ key: k, value: v })),
    keys: async () => [...store.keys()],
    del: async (k: string) => {
      store.delete(k);
    },
  } as unknown as Db;
}

describe('Filière unifiée & diagnostic / purge sélective du cache (#14)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('syncNiveauFromFiliere aligne lastNiveau sur les filières supportées sans casser les valeurs inconnues', () => {
    expect(syncNiveauFromFiliere('PCSI')).toBe(true);
    expect(loadLastClassification().niveau).toBe('pcsi');

    expect(syncNiveauFromFiliere('MP')).toBe(true);
    expect(loadLastClassification().niveau).toBe('mp');

    expect(syncNiveauFromFiliere('PSI')).toBe(true);
    expect(loadLastClassification().niveau).toBe('psi');

    expect(syncNiveauFromFiliere('PC')).toBe(false);
    expect(loadLastClassification().niveau).toBe('psi');
  });

  it('inspecte et purge sélectivement le cache OCR, les références et les polices distantes', async () => {
    const db = makeMemoryDb();

    await setCachedLotMarkdown(db, 'lot-1', '# Cours\nContenu OCR.');
    await setCachedLotMarkdown(db, 'lot-2', '# Suite\nDeuxième lot.');
    const lotStats = await inspectLotCache(db);
    expect(lotStats.count).toBe(2);
    expect(lotStats.bytes).toBeGreaterThan(0);

    await clearLotCache(db);
    expect(await inspectLotCache(db)).toEqual({ count: 0, bytes: 0 });

    await saveReferenceDocs(db, [
      {
        id: 'r1',
        title: 'Tout-en-un',
        category: 'manuel',
        matiere: 'maths',
        niveau: 'mpsi',
        fileName: 'manuel.pdf',
        mime: 'application/pdf',
        pageCount: 10,
        sizeBytes: 1200,
        addedAt: Date.now(),
      },
    ]);
    expect(await loadReferenceDocs(db)).toHaveLength(1);
    await clearReferenceDocs(db);
    expect(await loadReferenceDocs(db)).toEqual([]);

    await db.put(CUSTOM_FONTS_KEY, [{ id: 'loc-1', fileName: 'local.woff2', family: 'LocalFont', weight: '400', style: 'normal', dataB64: 'AAAA' }]);
    await db.put(REMOTE_FONTS_KEY, [{ id: 'rem-1', fileName: 'drive.woff2', family: 'DriveFont', weight: '400', style: 'normal', dataB64: 'BBBBBBBB' }]);
    const beforeFonts = await inspectFontStorage(db);
    expect(beforeFonts.localCount).toBe(1);
    expect(beforeFonts.remoteCount).toBe(1);
    expect(beforeFonts.remoteBytes).toBeGreaterThan(0);

    await clearRemoteFontCache(db);
    const afterFonts = await inspectFontStorage(db);
    expect(afterFonts.localCount).toBe(1);
    expect(afterFonts.remoteCount).toBe(0);
  });
});
