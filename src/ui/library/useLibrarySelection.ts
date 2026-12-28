import { useCallback, useEffect, useMemo, useState } from 'react';
import type { LibraryItem } from '../../lib/library/index';
import type { CorpusStore } from '../../lib/storage/corpus';
import { deleteLibraryItemWithSidecar, downloadLibraryItems } from './libraryUtils';

type Params = {
  corpus: CorpusStore | null;
  items: LibraryItem[];
  shown: LibraryItem[];
  activePath: string | null;
  closeSelection: () => void;
  reloadIndex: () => void;
  onItemDeleted?: (deletedPath: string) => void;
  setMsg: (m: string) => void;
  setDriveOk: (m: string) => void;
  formatError: (e: unknown) => string;
};

/** Gère la sélection multiple (mode, raccourci Échap, téléchargement et suppression par lot) dans Bibliothèque. */
export function useLibrarySelection({
  corpus,
  items,
  shown,
  activePath,
  closeSelection,
  reloadIndex,
  onItemDeleted,
  setMsg,
  setDriveOk,
  formatError,
}: Params) {
  const [selectMode, setSelectMode] = useState(false);
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  const selectedSet = useMemo(() => new Set(selectedPaths), [selectedPaths]);
  const selectedItems = useMemo(() => items.filter((i) => selectedSet.has(i.path)), [items, selectedSet]);
  const allShownSelected = shown.length > 0 && shown.every((i) => selectedSet.has(i.path));

  useEffect(() => {
    setSelectedPaths((prev) => {
      const valid = new Set(items.map((i) => i.path));
      const next = prev.filter((p) => valid.has(p));
      return next.length === prev.length ? prev : next;
    });
  }, [items]);

  const exitSelectMode = useCallback(() => {
    setConfirmBulkDelete(false);
    setSelectMode(false);
    setSelectedPaths([]);
  }, []);

  useEffect(() => {
    if (!selectMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') exitSelectMode();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectMode, exitSelectMode]);

  const toggleSelectPath = useCallback((path: string) => {
    setConfirmBulkDelete(false);
    setSelectedPaths((prev) => (prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path]));
  }, []);

  const toggleSelectAllShown = useCallback(() => {
    setConfirmBulkDelete(false);
    if (allShownSelected) {
      const shownSet = new Set(shown.map((i) => i.path));
      setSelectedPaths((prev) => prev.filter((p) => !shownSet.has(p)));
    } else {
      const next = new Set(selectedPaths);
      for (const i of shown) next.add(i.path);
      setSelectedPaths([...next]);
    }
  }, [allShownSelected, selectedPaths, shown]);

  const bulkDownloadSelected = useCallback(async () => {
    if (!corpus || selectedItems.length === 0) return;
    setBulkBusy(true);
    setMsg('');
    setDriveOk('');
    try {
      const count = await downloadLibraryItems(corpus, selectedItems);
      setDriveOk(`${count} fichier${count > 1 ? 's' : ''} téléchargé${count > 1 ? 's' : ''}.`);
    } catch (e) {
      setMsg(formatError(e));
    } finally {
      setBulkBusy(false);
    }
  }, [corpus, formatError, selectedItems, setDriveOk, setMsg]);

  const bulkDeleteSelected = useCallback(async () => {
    if (!corpus || selectedItems.length === 0) return;
    setBulkBusy(true);
    setMsg('');
    setDriveOk('');
    try {
      let deleted = 0;
      const toDelete = [...selectedItems];
      for (const item of toDelete) {
        await deleteLibraryItemWithSidecar(corpus, item);
        if (activePath === item.path) closeSelection();
        onItemDeleted?.(item.path);
        deleted += 1;
      }
      exitSelectMode();
      setDriveOk(`${deleted} document${deleted > 1 ? 's' : ''} supprimé${deleted > 1 ? 's' : ''}.`);
      reloadIndex();
    } catch (e) {
      setMsg(formatError(e));
    } finally {
      setBulkBusy(false);
    }
  }, [activePath, closeSelection, corpus, exitSelectMode, formatError, onItemDeleted, reloadIndex, selectedItems, setDriveOk, setMsg]);

  return {
    selectMode,
    setSelectMode,
    selectedPaths,
    selectedSet,
    selectedItems,
    allShownSelected,
    confirmBulkDelete,
    setConfirmBulkDelete,
    bulkBusy,
    toggleSelectPath,
    toggleSelectAllShown,
    exitSelectMode,
    bulkDownloadSelected,
    bulkDeleteSelected,
  };
}
