import { useEffect, useMemo, useRef, useState } from 'react';
import { extractCdpQuery, loadCachedRssXml, matchRssItems, parseRssXml, type RssItem } from '../lib/cours/kholle';
import { buildLibrarySearchIndex, searchLibraryIndex, type SnippetPart } from '../lib/library/fullTextSearch';
import { itemDisplayTitle, loadIndex, type LibraryItem } from '../lib/library/index';
import { readLocalCorpus, type CorpusMap, type CorpusStore } from '../lib/storage/corpus';
import type { Db } from '../lib/storage/db';
import { getSettings, saveSettings, type NavItemId } from '../lib/storage/settings';
import { ArrowRight, BookOpenText, Clock, FileText, GearSix, MagnifyingGlass, SquaresFour } from './icons';

type PaletteEntry = {
  id: string;
  group: 'Navigation' | 'Documents' | 'Flux RSS' | 'Actions';
  label: string;
  meta?: string;
  snippet?: SnippetPart[];
  kind: 'nav' | 'doc' | 'rss' | 'action';
  onSelect: () => void;
};

type Props = {
  open: boolean;
  onClose: () => void;
  onNavigate: (tab: NavItemId) => void;
  onOpenDoc: (item: LibraryItem) => void;
  onOpenRss: (item: RssItem) => void;
  onRefreshRss: () => void;
  corpus: CorpusStore | null;
  db: Db | null;
  navOrder: readonly NavItemId[];
};

export default function CommandPalette({
  open,
  onClose,
  onNavigate,
  onOpenDoc,
  onOpenRss,
  onRefreshRss,
  corpus,
  db,
  navOrder,
}: Props) {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [docs, setDocs] = useState<LibraryItem[]>([]);
  const [corpusMap, setCorpusMap] = useState<CorpusMap>({});
  const [rssItems, setRssItems] = useState<RssItem[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIdx(0);
    const t = window.setTimeout(() => inputRef.current?.focus(), 10);
    const cached = loadCachedRssXml();
    setRssItems(cached ? parseRssXml(cached) : []);
    if (corpus && db) {
      let alive = true;
      void Promise.all([loadIndex(corpus, db), readLocalCorpus(db).catch(() => ({} as CorpusMap))])
        .then(([list, local]) => {
          if (!alive) return;
          setDocs(list);
          setCorpusMap(local);
        })
        .catch(() => {
          if (alive) setDocs([]);
        });
      return () => { alive = false; window.clearTimeout(t); };
    }
    return () => window.clearTimeout(t);
  }, [open, corpus, db]);

  const searchIndex = useMemo(() => buildLibrarySearchIndex(docs, corpusMap), [docs, corpusMap]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const out: PaletteEntry[] = [];

    for (const tab of navOrder) {
      if (!q || tab.toLowerCase().includes(q)) {
        out.push({
          id: `nav-${tab}`,
          group: 'Navigation',
          label: tab,
          meta: 'Onglet',
          kind: 'nav',
          onSelect: () => { onNavigate(tab); onClose(); },
        });
      }
    }

    const s = getSettings();
    const actions: { id: string; label: string; meta: string; keywords: string; run: () => void }[] = [
      {
        id: 'act-rss',
        label: 'Actualiser le flux RSS',
        meta: 'Cahier de Prépa',
        keywords: 'rss actualiser refresh synchro flux',
        run: () => { onRefreshRss(); onClose(); },
      },
      {
        id: 'act-density',
        label: s.uiDensity === 'compact' ? 'Passer en densité confortable' : 'Passer en densité compacte',
        meta: 'Affichage',
        keywords: 'densite compact confort espacement',
        run: () => {
          saveSettings({ uiDensity: s.uiDensity === 'compact' ? 'confort' : 'compact' });
          window.dispatchEvent(new Event('sequentia-settings-changed'));
          onClose();
        },
      },
      {
        id: 'act-measure',
        label: s.uiMeasure === 'prose' ? 'Passer en lecture pleine largeur' : 'Passer en lecture centrée (68 ch)',
        meta: 'Affichage',
        keywords: 'largeur lecture prose plein ecran',
        run: () => {
          saveSettings({ uiMeasure: s.uiMeasure === 'prose' ? 'full' : 'prose' });
          window.dispatchEvent(new Event('sequentia-settings-changed'));
          onClose();
        },
      },
    ];
    for (const act of actions) {
      if (!q || act.label.toLowerCase().includes(q) || act.keywords.includes(q)) {
        out.push({
          id: act.id,
          group: 'Actions',
          label: act.label,
          meta: act.meta,
          kind: 'action',
          onSelect: act.run,
        });
      }
    }

    const cdp = extractCdpQuery(query);
    if (cdp.active) {
      const rssOut: PaletteEntry[] = [];
      const list = cdp.query ? matchRssItems(cdp.query, rssItems, 8).map((m) => m.item) : rssItems.slice(0, 8);
      for (const item of list) {
        rssOut.push({
          id: `rss-${item.link || item.title}`,
          group: 'Flux RSS',
          label: item.title,
          meta: item.pubDate ? item.pubDate.slice(0, 16) : 'RSS',
          kind: 'rss',
          onSelect: () => { onOpenRss(item); onClose(); },
        });
      }
      return rssOut;
    }

    if (q) {
      const res = searchLibraryIndex(searchIndex, query.trim());
      for (const d of res.items.slice(0, 8)) {
        out.push({
          id: `doc-${d.path}`,
          group: 'Documents',
          label: itemDisplayTitle(d),
          meta: `${d.kind === 'cours' ? 'Cours' : 'Fiche'} — ${d.matiere}`,
          snippet: res.snippets.get(d.path),
          kind: 'doc',
          onSelect: () => { onOpenDoc(d); onClose(); },
        });
      }
    } else {
      for (const d of docs.slice(0, 5)) {
        out.push({
          id: `doc-${d.path}`,
          group: 'Documents',
          label: itemDisplayTitle(d),
          meta: `${d.kind === 'cours' ? 'Cours' : 'Fiche'} — ${d.matiere}`,
          kind: 'doc',
          onSelect: () => { onOpenDoc(d); onClose(); },
        });
      }
    }

    if (rssItems.length > 0 && q.length >= 2) {
      const matches = matchRssItems(query, rssItems, 5);
      for (const m of matches) {
        out.push({
          id: `rss-${m.item.link || m.item.title}`,
          group: 'Flux RSS',
          label: m.item.title,
          meta: m.item.pubDate ? m.item.pubDate.slice(0, 16) : 'RSS',
          kind: 'rss',
          onSelect: () => { onOpenRss(m.item); onClose(); },
        });
      }
    }

    return out;
  }, [query, navOrder, docs, searchIndex, rssItems, onNavigate, onOpenDoc, onOpenRss, onRefreshRss, onClose]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => (entries.length ? (i + 1) % entries.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => (entries.length ? (i - 1 + entries.length) % entries.length : 0));
      } else if (e.key === 'Enter' && entries[activeIdx]) {
        e.preventDefault();
        entries[activeIdx].onSelect();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, entries, activeIdx, onClose]);

  if (!open) return null;

  const grouped: { name: PaletteEntry['group']; items: { entry: PaletteEntry; idx: number }[] }[] = [];
  entries.forEach((entry, idx) => {
    let g = grouped.find((x) => x.name === entry.group);
    if (!g) {
      g = { name: entry.group, items: [] };
      grouped.push(g);
    }
    g.items.push({ entry, idx });
  });

  const renderIcon = (kind: PaletteEntry['kind'], label: string) => {
    if (kind === 'doc') return <FileText size={15} weight="regular" aria-hidden="true" />;
    if (kind === 'rss') return <Clock size={15} weight="regular" aria-hidden="true" />;
    if (kind === 'action') return <GearSix size={15} weight="regular" aria-hidden="true" />;
    if (label === 'Cours') return <BookOpenText size={15} weight="regular" aria-hidden="true" />;
    if (label === 'Bibliothèque') return <SquaresFour size={15} weight="regular" aria-hidden="true" />;
    return <ArrowRight size={15} weight="regular" aria-hidden="true" />;
  };

  return (
    <div
      className="cmdk-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Palette de commandes"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="cmdk-panel">
        <div className="cmdk-input-row">
          <MagnifyingGlass size={16} weight="regular" aria-hidden="true" className="cmdk-search-ico" />
          <input
            ref={inputRef}
            type="text"
            className="cmdk-input"
            value={query}
            placeholder="Aller à, ouvrir un doc ou taper #cdp…"
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Rechercher dans Séquentia"
          />
          <kbd className="cmdk-kbd">Esc</kbd>
        </div>
        <div className="cmdk-list" role="listbox">
          {grouped.length === 0 ? (
            <div className="cmdk-empty">Aucun résultat pour « {query} »</div>
          ) : (
            grouped.map((g) => (
              <div key={g.name} className="cmdk-group">
                <div className="cmdk-group-title">{g.name}</div>
                {g.items.map(({ entry, idx }) => (
                  <button
                    key={entry.id}
                    type="button"
                    role="option"
                    aria-selected={idx === activeIdx}
                    className="cmdk-item"
                    data-active={idx === activeIdx ? '1' : '0'}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={entry.onSelect}
                  >
                    <span className="cmdk-item-ico">{renderIcon(entry.kind, entry.label)}</span>
                    <span className="cmdk-item-body">
                      <span className="cmdk-item-label">{entry.label}</span>
                      {entry.snippet && (
                        <span className="cmdk-item-snippet">
                          {entry.snippet.map((part, pi) =>
                            part.hit ? <mark key={pi}>{part.text}</mark> : <span key={pi}>{part.text}</span>,
                          )}
                        </span>
                      )}
                    </span>
                    {entry.meta && <span className="cmdk-item-meta">{entry.meta}</span>}
                  </button>
                ))}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
