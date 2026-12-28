import { filterItems, itemDisplayTitle, type LibraryItem } from '../../lib/library/index';
import type { CorpusStore } from '../../lib/storage/corpus';
import type { Statut } from '../../lib/types';

export type LibrarySortBy = 'titre' | 'matiere' | 'type' | 'statut';

/** Filtre et trie les documents de la Bibliothèque selon les critères actifs. */
export function filterAndSortLibraryItems(
  items: LibraryItem[],
  opts: {
    matiere?: string;
    kind?: '' | 'fiche' | 'cours';
    statut?: '' | Statut;
    text?: string;
    sortBy: LibrarySortBy;
  },
): LibraryItem[] {
  const filtered = filterItems(items, {
    matiere: opts.matiere || undefined,
    kind: opts.kind || undefined,
    statut: opts.statut || undefined,
    text: opts.text,
  });
  const sorted = [...filtered];
  sorted.sort((a, b) => {
    if (opts.sortBy === 'matiere') {
      const cmp = a.matiere.localeCompare(b.matiere, 'fr');
      if (cmp !== 0) return cmp;
    } else if (opts.sortBy === 'type') {
      const cmp = a.kind.localeCompare(b.kind, 'fr');
      if (cmp !== 0) return cmp;
    } else if (opts.sortBy === 'statut') {
      const rank = (s?: Statut) => (s === 'a_verifier' ? 0 : s === 'verifie' ? 1 : 2);
      const cmp = rank(a.statut) - rank(b.statut);
      if (cmp !== 0) return cmp;
    }
    return itemDisplayTitle(a).localeCompare(itemDisplayTitle(b), 'fr');
  });
  return sorted;
}

/** Supprime un document ainsi que son éventuel fichier sidecar JSON. */
export async function deleteLibraryItemWithSidecar(
  corpus: CorpusStore,
  item: LibraryItem,
  knownSha?: string,
  displayLabel?: string,
): Promise<void> {
  const label = displayLabel ?? itemDisplayTitle(item);
  let sha = knownSha;
  if (!sha) {
    try {
      sha = (await corpus.readFile(item.path)).sha;
    } catch {
      sha = undefined;
    }
  }
  await corpus.deleteFile(item.path, {
    message: `Suppression ${item.kind === 'cours' ? 'cours' : 'fiche'} : ${label}`,
    ...(sha ? { sha } : {}),
  });
  if (item.json) {
    try {
      const j = await corpus.readFile(item.json);
      await corpus.deleteFile(item.json, { message: `Suppression sidecar : ${label}`, sha: j.sha });
    } catch {
      await corpus.deleteLocalFile(item.json);
    }
  }
}

/** Télécharge un lot de documents (.md / .fiche.json) depuis la Bibliothèque. */
export async function downloadLibraryItems(
  corpus: CorpusStore,
  items: LibraryItem[],
): Promise<number> {
  let count = 0;
  for (const item of items) {
    const { content } = await corpus.readFile(item.path);
    const isCours = item.kind === 'cours';
    const mime = isCours ? 'text/markdown;charset=utf-8' : 'application/json';
    const name = isCours ? `${item.slug}.md` : `${item.slug}.fiche.json`;
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    count += 1;
    if (items.length > 1) {
      await new Promise((r) => setTimeout(r, 90));
    }
  }
  return count;
}
