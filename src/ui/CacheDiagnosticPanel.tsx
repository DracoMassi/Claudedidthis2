import { useCallback, useEffect, useState } from 'react';
import { clearLotCache, inspectLotCache } from '../lib/cours/lotCache';
import { clearReferenceDocs, loadReferenceDocs } from '../lib/generate/referenceDocs';
import { openDb, type Db } from '../lib/storage/db';
import { clearRemoteFontCache, inspectFontStorage } from '../lib/storage/fontsDb';
import { Notice } from './kit';

type CacheStats = {
  lotsCount: number;
  lotsBytes: number;
  refsCount: number;
  refsBytes: number;
  remoteFontsCount: number;
  remoteFontsBytes: number;
  localFontsCount: number;
  localFontsBytes: number;
  browserUsageBytes?: number;
  browserQuotaBytes?: number;
};

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${Math.max(0, Math.round(bytes))} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace('.', ',')} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace('.', ',')} Mo`;
}

export default function CacheDiagnosticPanel({ db: propDb }: { db?: Db | null }) {
  const [stats, setStats] = useState<CacheStats | null>(null);
  const [busy, setBusy] = useState<'' | 'lots' | 'refs' | 'fonts' | 'refresh'>('');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'info' | 'error'; text: string } | null>(null);

  const ensureDb = useCallback(async (): Promise<Db> => propDb ?? openDb(), [propDb]);

  const refresh = useCallback(async () => {
    setBusy('refresh');
    try {
      const db = await ensureDb();
      const [lots, refs, fonts] = await Promise.all([
        inspectLotCache(db),
        loadReferenceDocs(db),
        inspectFontStorage(db),
      ]);
      const refsBytes = refs.reduce((sum, r) => sum + (Number.isFinite(r.sizeBytes) ? r.sizeBytes : 0), 0);
      let browserUsageBytes: number | undefined;
      let browserQuotaBytes: number | undefined;
      try {
        if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
          const est = await navigator.storage.estimate();
          if (typeof est.usage === 'number') browserUsageBytes = est.usage;
          if (typeof est.quota === 'number') browserQuotaBytes = est.quota;
        }
      } catch {
        /* estimate indisponible */
      }
      setStats({
        lotsCount: lots.count,
        lotsBytes: lots.bytes,
        refsCount: refs.length,
        refsBytes,
        remoteFontsCount: fonts.remoteCount,
        remoteFontsBytes: fonts.remoteBytes,
        localFontsCount: fonts.localCount,
        localFontsBytes: fonts.localBytes,
        browserUsageBytes,
        browserQuotaBytes,
      });
    } catch {
      setMsg({ kind: 'error', text: 'Impossible d’analyser le stockage local IndexedDB.' });
    } finally {
      setBusy('');
    }
  }, [ensureDb]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const purge = async (layer: 'lots' | 'refs' | 'fonts') => {
    setBusy(layer);
    setMsg(null);
    try {
      const db = await ensureDb();
      if (layer === 'lots') {
        await clearLotCache(db);
        setMsg({ kind: 'ok', text: 'Cache des lots OCR vidé (tes cours et fiches enregistrés sont intacts).' });
      } else if (layer === 'refs') {
        await clearReferenceDocs(db);
        setMsg({ kind: 'ok', text: 'Manuels et BO locaux retirés du cache (tu peux les ré-importer quand tu veux).' });
      } else {
        await clearRemoteFontCache(db);
        setMsg({ kind: 'ok', text: 'Cache des polices distantes vidé (tes polices importées manuellement restent actives).' });
      }
      await refresh();
    } catch {
      setMsg({ kind: 'error', text: 'La purge a échoué. Réessaie dans un instant.' });
      setBusy('');
    }
  };

  return (
    <div style={{ display: 'grid', gap: 10 }}>
      {stats && (
        <ul className="rows" style={{ marginBottom: 0 }}>
          <li className="rowcard">
            <div className="what">
              <b>Cache OCR des lots</b>
              <small>
                {stats.lotsCount} lot{stats.lotsCount > 1 ? 's' : ''} en cache — {formatBytes(stats.lotsBytes)}
              </small>
            </div>
            <div className="acts">
              <button
                type="button"
                className="btn ghost"
                disabled={busy !== '' || stats.lotsCount === 0}
                onClick={() => void purge('lots')}
              >
                {busy === 'lots' ? 'Purge…' : 'Purger'}
              </button>
            </div>
          </li>
          <li className="rowcard">
            <div className="what">
              <b>Manuels &amp; BO de référence</b>
              <small>
                {stats.refsCount} document{stats.refsCount > 1 ? 's' : ''} — {formatBytes(stats.refsBytes)}
              </small>
            </div>
            <div className="acts">
              <button
                type="button"
                className="btn ghost"
                disabled={busy !== '' || stats.refsCount === 0}
                onClick={() => void purge('refs')}
              >
                {busy === 'refs' ? 'Purge…' : 'Purger'}
              </button>
            </div>
          </li>
          <li className="rowcard">
            <div className="what">
              <b>Polices en cache (Drive)</b>
              <small>
                {stats.remoteFontsCount} distante{stats.remoteFontsCount > 1 ? 's' : ''} ({formatBytes(stats.remoteFontsBytes)})
                {stats.localFontsCount > 0 ? ` — ${stats.localFontsCount} locale${stats.localFontsCount > 1 ? 's' : ''} (${formatBytes(stats.localFontsBytes)}) conservée${stats.localFontsCount > 1 ? 's' : ''}` : ''}
              </small>
            </div>
            <div className="acts">
              <button
                type="button"
                className="btn ghost"
                disabled={busy !== '' || stats.remoteFontsCount === 0}
                onClick={() => void purge('fonts')}
              >
                {busy === 'fonts' ? 'Purge…' : 'Purger'}
              </button>
            </div>
          </li>
        </ul>
      )}
      <div className="toolbar" style={{ marginBottom: 0 }}>
        <button type="button" className="btn ghost" disabled={busy !== ''} onClick={() => void refresh()}>
          {busy === 'refresh' ? 'Analyse…' : 'Actualiser le diagnostic'}
        </button>
        {stats?.browserUsageBytes !== undefined && (
          <small className="muted">
            Espace navigateur utilisé : {formatBytes(stats.browserUsageBytes)}
            {stats.browserQuotaBytes ? ` sur ${formatBytes(stats.browserQuotaBytes)}` : ''}
          </small>
        )}
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
    </div>
  );
}
