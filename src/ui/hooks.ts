import { useEffect, useMemo, useState } from 'react';
import { CorpusStore } from '../lib/storage/corpus';
import { openDb, type Db } from '../lib/storage/db';

export function useDb(): Db | null {
  const [db, setDb] = useState<Db | null>(null);
  useEffect(() => { void openDb().then(setDb); }, []);
  return db;
}

/** Espace documentaire local (IndexedDB) synchronisé avec Firestore si connecté. */
export function useCorpus(db: Db | null): CorpusStore | null {
  return useMemo(() => (db ? new CorpusStore(db) : null), [db]);
}
