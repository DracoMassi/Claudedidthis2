import { useMemo, useState } from 'react';
import {
  extractCdpQuery,
  findPairedRssItem,
  isCorrectionTitle,
  loadCachedRssXml,
  matchRssItems,
  parseRssXml,
  refreshRssCache,
  type RssItem,
} from '../lib/cours/kholle';
import { getSettings } from '../lib/storage/settings';

type Props = {
  value: string;
  busy?: boolean;
  onSelect: (item: RssItem, cleanText: string) => void;
  onSelectMany?: (items: RssItem[], cleanText: string) => void;
  onSelectPair?: (item: RssItem, paired: RssItem, cleanText: string) => void;
  onDismiss?: (cleanText: string) => void;
};

const itemKey = (it: RssItem, idx?: number) => `${it.link || it.title}::${it.pubDate || idx || ''}`;

/**
 * Détecteur inline `#cdp` : dès que l'utilisateur tape `#cdp` (ex. `#cdp optique`, `#cdp TD 5`)
 * dans un champ de titre/sujet/chapitre, affiche les documents correspondants du flux RSS
 * Cahier de Prépa pour les sélectionner seul, par paire ou en lot.
 */
export default function CdpRssInlinePicker({ value, busy = false, onSelect, onSelectMany, onSelectPair, onDismiss }: Props) {
  const cdp = extractCdpQuery(value);
  const [refreshTick, setRefreshTick] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);

  const items = useMemo(() => {
    if (!cdp.active) return [];
    const xml = loadCachedRssXml();
    return xml ? parseRssXml(xml) : [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cdp.active, refreshTick]);

  const matches = useMemo(() => {
    if (!cdp.active || !items.length) return [];
    const limit = onSelectMany ? 12 : 6;
    if (!cdp.query) {
      return items.slice(0, limit).map((item) => ({
        item,
        code: '',
        isCorrection: isCorrectionTitle(item.title),
      }));
    }
    return matchRssItems(cdp.query, items, limit);
  }, [cdp.active, cdp.query, items, onSelectMany]);

  if (!cdp.active) return null;

  const rssUrl = (getSettings().cahierPrepaRssUrl ?? '').trim();

  const toggleKey = (key: string) => {
    setSelectedKeys((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const selectedItems = matches
    .map((m, idx) => ({ key: itemKey(m.item, idx), item: m.item }))
    .filter((entry) => selectedKeys.includes(entry.key))
    .map((entry) => entry.item);

  const handleImportSelected = () => {
    if (!onSelectMany || selectedItems.length === 0) return;
    onSelectMany(selectedItems, cdp.cleanText);
    setSelectedKeys([]);
  };

  const handleRefresh = async () => {
    if (!rssUrl) {
      setFeedback('Configure d’abord ton URL RSS dans Réglages ou Khôlles & TD.');
      return;
    }
    setRefreshing(true);
    setFeedback('');
    try {
      const res = await refreshRssCache(rssUrl);
      if (res.ok) {
        setRefreshTick((n) => n + 1);
        setFeedback(`RSS actualisé (${res.count} docs).`);
      } else {
        setFeedback(res.error ?? 'Actualisation RSS impossible.');
      }
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="rss-finder" data-ui="cdp-inline-picker" role="region" aria-label="Recherche RSS Cahier de Prépa">
      <div className="rss-finder-bar" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
        <span className="muted" style={{ fontSize: 12.5 }}>
          <b>#cdp</b> — {cdp.query ? `Recherche « ${cdp.query} » dans le RSS` : 'Documents récents du RSS'}
        </span>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {onSelectMany && selectedItems.length > 0 && (
            <>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={handleImportSelected}
              >
                Importer la sélection ({selectedItems.length})
              </button>
              <button
                type="button"
                className="btn ghost expert-mini-btn"
                disabled={busy}
                onClick={() => setSelectedKeys([])}
              >
                Vider
              </button>
            </>
          )}
          {rssUrl && (
            <button
              type="button"
              className="btn ghost expert-mini-btn"
              disabled={refreshing || busy}
              onClick={() => void handleRefresh()}
            >
              {refreshing ? 'Actualisation…' : 'Actualiser'}
            </button>
          )}
          {onDismiss && (
            <button
              type="button"
              className="btn ghost expert-mini-btn"
              onClick={() => {
                setSelectedKeys([]);
                onDismiss(cdp.cleanText);
              }}
            >
              Fermer
            </button>
          )}
        </div>
      </div>

      {feedback && <span className="muted" style={{ fontSize: 12.5 }}>{feedback}</span>}

      {items.length === 0 ? (
        <span className="muted" style={{ fontSize: 12.5 }}>
          Aucun flux RSS en cache. {rssUrl ? 'Clique sur « Actualiser » ou colle le XML dans Khôlles & TD.' : 'Ajoute ton URL RSS dans Réglages ou colle le XML dans Khôlles & TD.'}
        </span>
      ) : matches.length === 0 ? (
        <span className="muted" style={{ fontSize: 12.5 }}>
          Aucun document correspondant à « {cdp.query} » dans le flux RSS.
        </span>
      ) : (
        <div className="rss-match-list">
          {matches.map((m, idx) => {
            const pair = onSelectPair ? findPairedRssItem(m.item, items) : null;
            const key = itemKey(m.item, idx);
            const checked = selectedKeys.includes(key);
            return (
              <div key={`${m.item.link || m.item.title}-${idx}`} className="rss-match-row">
                <div className="rss-match-info">
                  {onSelectMany && (
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={busy}
                      aria-label={`Sélectionner ${m.item.title}`}
                      onChange={() => toggleKey(key)}
                    />
                  )}
                  {m.code && <span className="rss-badge">{m.code}</span>}
                  <span className="rss-badge" data-corr={m.isCorrection ? '1' : '0'}>
                    {m.isCorrection ? 'Corrigé' : 'Énoncé'}
                  </span>
                  <span className="rss-match-title" title={m.item.title}>{m.item.title}</span>
                </div>
                <div className="rss-match-acts">
                  {pair && onSelectPair && (
                    <button
                      type="button"
                      className="btn"
                      disabled={busy}
                      onClick={() => onSelectPair(m.item, pair, cdp.cleanText)}
                    >
                      Énoncé + Corrigé
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={busy}
                    onClick={() => onSelect(m.item, cdp.cleanText)}
                  >
                    Utiliser
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
