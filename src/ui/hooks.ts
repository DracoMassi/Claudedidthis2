import { useEffect, useMemo, useState } from 'react';
import { GithubRepo } from '../lib/github/repo';
import { CorpusStore } from '../lib/storage/corpus';
import { openDb, type Db } from '../lib/storage/db';
import { getSettings } from '../lib/storage/settings';

/** Dépôt GitHub configuré dans le mode avancé, ou null s'il n'est pas configuré / désactivé. */
export function useRepo(): GithubRepo | null {
  const [v, setV] = useState(0);
  useEffect(() => {
    const f = () => setV((n) => n + 1);
    window.addEventListener('sequentia-settings-changed', f);
    return () => window.removeEventListener('sequentia-settings-changed', f);
  }, []);
  return useMemo(() => {
    const s = getSettings();
    return s.modeAvance && s.githubToken && s.owner && s.repo
      ? new GithubRepo(s.owner, s.repo, s.githubToken)
      : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v]);
}

export function useDb(): Db | null {
  const [db, setDb] = useState<Db | null>(null);
  useEffect(() => { void openDb().then(setDb); }, []);
  return db;
}

/** Espace documentaire local (IndexedDB) + synchronisation GitHub optionnelle. */
export function useCorpus(db: Db | null, repo: GithubRepo | null): CorpusStore | null {
  return useMemo(() => (db ? new CorpusStore(db, repo) : null), [db, repo]);
}
