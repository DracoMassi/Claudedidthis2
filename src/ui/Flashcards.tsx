import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadLastClassification, MATIERE_OPTIONS } from '../lib/classification';
import { parseCoursMd } from '../lib/cours/checks';
import { renderMarkdownPreview } from '../lib/cours/preview';
import {
  FLASHCARD_KINDS,
  FLASHCARD_KIND_META,
  createEmptyCard,
  createEmptyDeck,
  deleteFlashcardDeck,
  exportDeckToAnkiTsv,
  extractFlashcardsFromCours,
  extractFlashcardsFromFiche,
  loadFlashcardDecks,
  parseAnkiImportText,
  upsertFlashcardDeck,
  type Flashcard,
  type FlashcardDeck,
  type FlashcardKind,
} from '../lib/flashcards/deck';
import { itemDisplayTitle, loadIndex, type LibraryItem } from '../lib/library/index';
import { slugify } from '../lib/slug';
import type { CorpusStore } from '../lib/storage/corpus';
import type { Db } from '../lib/storage/db';
import type { Fiche } from '../lib/types';
import { SelectField, TextArea, TextField } from './Field';
import { DownloadSimple, MagnifyingGlass, Trash, UploadSimple } from './icons';
import { Empty, Notice } from './kit';

export type FlashcardSeed = {
  title: string;
  matiere: string;
  markdown: string;
  seq: number;
};

type Props = {
  db: Db | null;
  corpus: CorpusStore | null;
  seed?: FlashcardSeed | null;
  onSeedConsumed?: () => void;
};

/** Rendu Markdown + KaTeX sûr (sans innerHTML) pour le Recto et le Verso d'une flashcard. */
function CardFacePreview({ content, placeholder }: { content: string; placeholder: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!content.trim()) {
      el.replaceChildren();
      return;
    }
    renderMarkdownPreview(el, content, {
      wikipediaLinks: false,
      hidePageMarkers: true,
      interactiveFigures: false,
      maskMode: false,
    });
  }, [content]);

  if (!content.trim()) {
    return <p className="fc-empty-face">{placeholder}</p>;
  }
  return <div ref={ref} className="md-preview fc-face-md" />;
}

export default function Flashcards({ db, corpus, seed, onSeedConsumed }: Props) {
  const [decks, setDecks] = useState<FlashcardDeck[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftCard, setDraftCard] = useState<Flashcard | null>(null);
  const [draftTagsText, setDraftTagsText] = useState('');
  const [query, setQuery] = useState('');
  const [showTsv, setShowTsv] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState('');
  const [showExtract, setShowExtract] = useState(false);
  const [libItems, setLibItems] = useState<LibraryItem[]>([]);
  const [extractBusy, setExtractBusy] = useState(false);
  const [confirmDeleteDeck, setConfirmDeleteDeck] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'info' | 'error'; text: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const consumedSeedRef = useRef<number | null>(null);

  const refreshDecks = useCallback(async () => {
    if (!db) return;
    const loaded = await loadFlashcardDecks(db);
    setDecks(loaded);
    setActiveId((prev) => (prev && loaded.some((d) => d.id === prev) ? prev : loaded[0]?.id ?? null));
  }, [db]);

  useEffect(() => {
    void refreshDecks();
  }, [refreshDecks]);

  // Réception d'un cours depuis « Cours › Créer des flashcards »
  useEffect(() => {
    if (!seed || !db || consumedSeedRef.current === seed.seq) return;
    consumedSeedRef.current = seed.seq;
    void (async () => {
      const extracted = extractFlashcardsFromCours(seed.markdown, { chapitre: seed.title });
      const cards =
        extracted.length > 0
          ? extracted
          : [createEmptyCard({ recto: `Idées clés : **${seed.title}**`, verso: 'Aucune définition ou théorème détecté automatiquement : complète ou ajoute tes cartes ici.', kind: 'libre' })];
      const deck = createEmptyDeck({
        title: seed.title || 'Paquet de cours',
        matiere: seed.matiere || loadLastClassification().matiere,
        niveau: loadLastClassification().niveau,
        sourceLabel: `Extrait du cours « ${seed.title} »`,
        cards,
      });
      const next = await upsertFlashcardDeck(db, deck);
      setDecks(next);
      setActiveId(deck.id);
      setEditingId(null);
      setDraftCard(null);
      setShowTsv(false);
      setMsg({
        kind: extracted.length > 0 ? 'ok' : 'info',
        text:
          extracted.length > 0
            ? `${extracted.length} flashcard${extracted.length > 1 ? 's' : ''} extraite${extracted.length > 1 ? 's' : ''} depuis « ${seed.title} » — relis, ajuste, puis exporte vers Anki.`
            : `Paquet « ${seed.title} » créé (aucun encadré structuré détecté automatiquement).`,
      });
      onSeedConsumed?.();
    })();
  }, [seed, db, onSeedConsumed]);

  const activeDeck = useMemo(
    () => decks.find((d) => d.id === activeId) ?? null,
    [decks, activeId],
  );

  const persistDeck = async (nextDeck: FlashcardDeck) => {
    if (!db) return;
    const list = await upsertFlashcardDeck(db, nextDeck);
    setDecks(list);
    setActiveId(nextDeck.id);
  };

  const filteredCards = useMemo(() => {
    if (!activeDeck) return [];
    const q = query.trim().toLowerCase();
    if (!q) return activeDeck.cards;
    return activeDeck.cards.filter((c) => {
      const kindLabel = FLASHCARD_KIND_META[c.kind].label.toLowerCase();
      return (
        c.recto.toLowerCase().includes(q) ||
        c.verso.toLowerCase().includes(q) ||
        kindLabel.includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [activeDeck, query]);

  const tsvPreview = useMemo(() => (activeDeck ? exportDeckToAnkiTsv(activeDeck) : ''), [activeDeck]);

  const handleCreateDeck = async () => {
    const cls = loadLastClassification();
    const deck = createEmptyDeck({
      title: `Paquet ${decks.length + 1}`,
      matiere: cls.matiere,
      niveau: cls.niveau,
      cards: [
        createEmptyCard({
          recto: 'Énoncer le théorème ou la définition',
          verso: 'Rédige ici la réponse complète avec du LaTeX : $\\sum_{k=1}^n k = \\frac{n(n+1)}{2}$.',
          kind: 'theoreme',
        }),
      ],
    });
    await persistDeck(deck);
    setConfirmDeleteDeck(false);
    setEditingId(deck.cards[0].id);
    setDraftCard(deck.cards[0]);
    setDraftTagsText('');
    setMsg({ kind: 'ok', text: 'Nouveau paquet créé. Modifie la première carte ou extrais un cours.' });
  };

  const handleDeleteDeck = async () => {
    if (!db || !activeDeck) return;
    const title = activeDeck.title;
    const next = await deleteFlashcardDeck(db, activeDeck.id);
    setDecks(next);
    setActiveId(next[0]?.id ?? null);
    setConfirmDeleteDeck(false);
    setEditingId(null);
    setDraftCard(null);
    setMsg({ kind: 'info', text: `Paquet « ${title} » supprimé.` });
  };

  const handleAddCard = async () => {
    if (!activeDeck) {
      await handleCreateDeck();
      return;
    }
    const card = createEmptyCard({ recto: '', verso: '', kind: 'question' });
    const nextDeck = { ...activeDeck, cards: [card, ...activeDeck.cards] };
    await persistDeck(nextDeck);
    setEditingId(card.id);
    setDraftCard(card);
    setDraftTagsText('');
    setQuery('');
  };

  const startEdit = (card: Flashcard) => {
    setEditingId(card.id);
    setDraftCard({ ...card, tags: [...card.tags] });
    setDraftTagsText(card.tags.join(' '));
  };

  const cancelEdit = () => {
    setEditingId(null);
    setDraftCard(null);
    setDraftTagsText('');
  };

  const saveEdit = async () => {
    if (!activeDeck || !draftCard) return;
    const cleanTags = draftTagsText
      .split(/[\s,;]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    const updated: Flashcard = { ...draftCard, tags: cleanTags, updatedAt: Date.now() };
    const nextDeck = {
      ...activeDeck,
      cards: activeDeck.cards.map((c) => (c.id === updated.id ? updated : c)),
    };
    await persistDeck(nextDeck);
    setEditingId(null);
    setDraftCard(null);
    setDraftTagsText('');
    setMsg({ kind: 'ok', text: 'Carte mise à jour.' });
  };

  const duplicateCard = async (card: Flashcard) => {
    if (!activeDeck) return;
    const idx = activeDeck.cards.findIndex((c) => c.id === card.id);
    const copy = createEmptyCard({ recto: card.recto, verso: card.verso, kind: card.kind, tags: [...card.tags] });
    const nextCards = [...activeDeck.cards];
    nextCards.splice(idx + 1, 0, copy);
    await persistDeck({ ...activeDeck, cards: nextCards });
    startEdit(copy);
  };

  const removeCard = async (cardId: string) => {
    if (!activeDeck) return;
    const nextDeck = { ...activeDeck, cards: activeDeck.cards.filter((c) => c.id !== cardId) };
    await persistDeck(nextDeck);
    if (editingId === cardId) cancelEdit();
  };

  const moveCard = async (cardId: string, dir: -1 | 1) => {
    if (!activeDeck) return;
    const idx = activeDeck.cards.findIndex((c) => c.id === cardId);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= activeDeck.cards.length) return;
    const nextCards = [...activeDeck.cards];
    const [item] = nextCards.splice(idx, 1);
    nextCards.splice(target, 0, item);
    await persistDeck({ ...activeDeck, cards: nextCards });
  };

  const exportDownloadAnki = () => {
    if (!activeDeck) return;
    const tsv = exportDeckToAnkiTsv(activeDeck);
    const blob = new Blob([tsv], { type: 'text/tab-separated-values;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slugify(activeDeck.title) || 'sequentia-anki'}-anki.txt`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setMsg({
      kind: 'ok',
      text: `Export Anki prêt (${activeDeck.cards.length} carte${activeDeck.cards.length > 1 ? 's' : ''}) — dans Anki : Fichier › Importer, formules converties en \\(...\\).`,
    });
  };

  const copyTsv = async () => {
    if (!activeDeck) return;
    try {
      await navigator.clipboard.writeText(exportDeckToAnkiTsv(activeDeck));
      setMsg({ kind: 'ok', text: 'TSV compatible Anki copié dans le presse-papiers.' });
    } catch {
      setShowTsv(true);
      setMsg({ kind: 'info', text: 'Copie manuelle disponible dans l’aperçu TSV ci-dessous.' });
    }
  };

  const runImportText = async (raw: string, fallbackTitle?: string) => {
    if (!db) return;
    const parsed = parseAnkiImportText(raw);
    if (!parsed.cards.length) {
      setMsg({ kind: 'error', text: 'Aucune carte valide détectée (format attendu : Recto [tab / ; / ,] Verso).' });
      return;
    }
    if (activeDeck && !parsed.detectedDeckTitle) {
      await persistDeck({ ...activeDeck, cards: [...parsed.cards, ...activeDeck.cards] });
      setMsg({
        kind: 'ok',
        text: `${parsed.cards.length} carte${parsed.cards.length > 1 ? 's' : ''} importée${parsed.cards.length > 1 ? 's' : ''} dans « ${activeDeck.title} »${parsed.skipped ? ` (${parsed.skipped} ligne${parsed.skipped > 1 ? 's' : ''} ignorée${parsed.skipped > 1 ? 's' : ''})` : ''}.`,
      });
    } else {
      const cls = loadLastClassification();
      const deck = createEmptyDeck({
        title: parsed.detectedDeckTitle || fallbackTitle || 'Paquet importé Anki',
        matiere: cls.matiere,
        niveau: cls.niveau,
        sourceLabel: 'Import Anki',
        cards: parsed.cards,
      });
      await persistDeck(deck);
      setMsg({
        kind: 'ok',
        text: `Paquet « ${deck.title} » créé avec ${parsed.cards.length} carte${parsed.cards.length > 1 ? 's' : ''}.`,
      });
    }
    setImportText('');
    setShowImport(false);
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const raw = await file.text();
      await runImportText(raw, file.name.replace(/\.[^.]+$/, ''));
    } catch {
      setMsg({ kind: 'error', text: 'Impossible de lire ce fichier Anki.' });
    }
  };

  const openExtractPicker = async () => {
    setShowExtract((v) => !v);
    if (!showExtract && corpus && db) {
      try {
        const list = await loadIndex(corpus, db);
        setLibItems(list);
      } catch {
        setLibItems([]);
      }
    }
  };

  const extractFromLibraryItem = async (item: LibraryItem) => {
    if (!corpus || !db) return;
    setExtractBusy(true);
    try {
      const file = await corpus.readFile(item.path);
      if (!file.content) {
        setMsg({ kind: 'error', text: 'Document introuvable dans le stockage local.' });
        return;
      }
      const title = itemDisplayTitle(item);
      let cards: Flashcard[] = [];
      let niveau: string | undefined;
      if (item.kind === 'cours') {
        const parsed = parseCoursMd(file.content);
        niveau = parsed.meta.niveau || undefined;
        cards = extractFlashcardsFromCours(parsed.body, { chapitre: parsed.meta.chapitre || title });
      } else {
        const fiche = JSON.parse(file.content) as Fiche;
        niveau = fiche.meta.niveau || undefined;
        cards = extractFlashcardsFromFiche(fiche);
      }
      if (!cards.length) {
        setMsg({ kind: 'info', text: `Aucun bloc structuré extractible automatiquement dans « ${title} ».` });
        return;
      }
      const deck = createEmptyDeck({
        title,
        matiere: item.matiere || 'maths',
        niveau,
        sourceLabel: item.kind === 'cours' ? `Cours : ${title}` : `Fiche : ${title}`,
        cards,
      });
      await persistDeck(deck);
      setShowExtract(false);
      setMsg({
        kind: 'ok',
        text: `${cards.length} flashcard${cards.length > 1 ? 's' : ''} extraite${cards.length > 1 ? 's' : ''} depuis « ${title} ».`,
      });
    } catch {
      setMsg({ kind: 'error', text: 'Erreur lors de l’extraction depuis ce document.' });
    } finally {
      setExtractBusy(false);
    }
  };

  const updateDeckMeta = async (patch: Partial<Pick<FlashcardDeck, 'title' | 'matiere' | 'tagPrefix'>>) => {
    if (!activeDeck) return;
    await persistDeck({ ...activeDeck, ...patch });
  };

  return (
    <div className="fc-shell">
      {/* Barre supérieure des paquets */}
      <div className="card fc-deckbar">
        <div className="fc-deck-tabs" role="tablist" aria-label="Paquets de flashcards">
          {decks.map((d) => (
            <button
              key={d.id}
              type="button"
              role="tab"
              aria-selected={d.id === activeId}
              className={d.id === activeId ? 'fc-deck-pill is-active' : 'fc-deck-pill'}
              onClick={() => {
                setActiveId(d.id);
                setEditingId(null);
                setDraftCard(null);
                setConfirmDeleteDeck(false);
              }}
            >
              <span>{d.title}</span>
              <span className="fc-count">{d.cards.length}</span>
            </button>
          ))}
          <button type="button" className="btn ghost fc-new-deck-btn" onClick={() => void handleCreateDeck()}>
            + Nouveau paquet
          </button>
        </div>

        <div className="fc-anki-actions">
          <button type="button" className="btn ghost" onClick={() => void openExtractPicker()}>
            Extraire d’un cours / fiche
          </button>
          <button type="button" className="btn ghost" onClick={() => setShowImport((v) => !v)}>
            <UploadSimple weight="bold" size={15} aria-hidden="true" />
            Importer Anki
          </button>
          <button type="button" className="btn ghost" disabled={!activeDeck} onClick={() => void copyTsv()}>
            Copier TSV
          </button>
          <button type="button" className="btn" disabled={!activeDeck || activeDeck.cards.length === 0} onClick={exportDownloadAnki}>
            <DownloadSimple weight="bold" size={15} aria-hidden="true" />
            Exporter pour Anki
          </button>
        </div>
      </div>

      {msg && (
        <Notice
          kind={msg.kind}
          action={<button type="button" onClick={() => setMsg(null)}>Fermer</button>}
        >
          {msg.text}
        </Notice>
      )}

      {/* Tiroir d'extraction depuis Bibliothèque */}
      {showExtract && (
        <div className="card fc-drawer">
          <div className="fc-drawer-head">
            <b>Extraire des cartes depuis ta Bibliothèque (0 token IA)</b>
            <button type="button" className="btn ghost" onClick={() => setShowExtract(false)}>Fermer</button>
          </div>
          {libItems.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>Aucun cours ni fiche enregistré pour le moment.</p>
          ) : (
            <ul className="fc-extract-list">
              {libItems.slice(0, 24).map((it) => (
                <li key={it.path}>
                  <div>
                    <b>{itemDisplayTitle(it)}</b>
                    <small className="muted"> — {it.kind === 'cours' ? 'Cours' : 'Fiche'} · {it.matiere}</small>
                  </div>
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={extractBusy}
                    onClick={() => void extractFromLibraryItem(it)}
                  >
                    Extraire
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Tiroir d'import Anki */}
      {showImport && (
        <div className="card fc-drawer">
          <div className="fc-drawer-head">
            <b>Importer des cartes depuis Anki (.txt, .tsv, .csv)</b>
            <button type="button" className="btn ghost" onClick={() => setShowImport(false)}>Fermer</button>
          </div>
          <p className="muted" style={{ margin: '0 0 10px', fontSize: 13.5 }}>
            Les formules MathJax <code>\(...\)</code> et <code>\[...\]</code> sont reconverties automatiquement en LaTeX lisible.
          </p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,.tsv,.csv,text/plain,text/csv"
            hidden
            onChange={(e) => {
              void handleImportFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <TextArea
            label="Coller un export Anki (ou choisir un fichier)"
            rows={4}
            placeholder={'Définition de la continuité\t\\(\\forall \\varepsilon > 0, \\exists \\eta > 0...\\)\tMPSI::Maths'}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
          />
          <div className="toolbar" style={{ marginTop: 10, marginBottom: 0 }}>
            <button type="button" className="btn" disabled={!importText.trim()} onClick={() => void runImportText(importText)}>
              Importer le texte
            </button>
            <button type="button" className="btn ghost" onClick={() => fileInputRef.current?.click()}>
              Choisir un fichier (.txt / .tsv / .csv)
            </button>
          </div>
        </div>
      )}

      {!activeDeck ? (
        <Empty
          title="Aucun paquet de flashcards"
          action={
            <div className="toolbar" style={{ marginBottom: 0, justifyContent: 'center' }}>
              <button type="button" className="btn" onClick={() => void handleCreateDeck()}>Créer un paquet</button>
              <button type="button" className="btn ghost" onClick={() => void openExtractPicker()}>Extraire d’un cours</button>
            </div>
          }
        >
          Crée un paquet, importe un export Anki ou extrais automatiquement définitions, théorèmes et méthodes depuis tes cours pour les relire et les exporter vers Anki.
        </Empty>
      ) : (
        <>
          {/* Métadonnées du paquet actif */}
          <div className="card fc-meta-bar">
            <div className="fc-meta-fields">
              <TextField
                label="Nom du paquet Anki"
                value={activeDeck.title}
                onChange={(e) => void updateDeckMeta({ title: e.target.value })}
              />
              <SelectField
                label="Matière"
                value={activeDeck.matiere}
                onChange={(e) => void updateDeckMeta({ matiere: e.target.value })}
              >
                {MATIERE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </SelectField>
              <TextField
                label="Préfixe de tags Anki"
                placeholder="MPSI::Maths::Suites"
                value={activeDeck.tagPrefix ?? ''}
                onChange={(e) => void updateDeckMeta({ tagPrefix: e.target.value })}
              />
            </div>

            <div className="fc-subbar">
              <div className="fc-search">
                <MagnifyingGlass weight="bold" size={15} aria-hidden="true" />
                <input
                  type="search"
                  placeholder="Filtrer les cartes (texte, formule, tag)…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Filtrer les cartes"
                />
              </div>

              <div className="fc-subbar-acts">
                <button type="button" className="btn ghost" onClick={() => setShowTsv((v) => !v)}>
                  {showTsv ? 'Masquer l’aperçu TSV' : 'Aperçu TSV Anki'}
                </button>
                <button type="button" className="btn" onClick={() => void handleAddCard()}>
                  + Nouvelle carte
                </button>
                {!confirmDeleteDeck ? (
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => setConfirmDeleteDeck(true)}
                    aria-label="Supprimer ce paquet"
                  >
                    <Trash weight="regular" size={16} aria-hidden="true" />
                  </button>
                ) : (
                  <span className="fc-confirm-del">
                    <button type="button" className="btn ghost" onClick={() => void handleDeleteDeck()}>Confirmer</button>
                    <button type="button" className="btn ghost" onClick={() => setConfirmDeleteDeck(false)}>Annuler</button>
                  </span>
                )}
              </div>
            </div>

            {activeDeck.sourceLabel && (
              <small className="muted">{activeDeck.sourceLabel} — {activeDeck.cards.length} carte{activeDeck.cards.length > 1 ? 's' : ''}</small>
            )}
          </div>

          {/* Aperçu brut TSV Anki */}
          {showTsv && (
            <div className="card fc-tsv-box">
              <div className="fc-drawer-head">
                <b>Aperçu exact envoyé à Anki (MathJax <code>\(...\)</code> / <code>\[...\]</code>)</b>
                <button type="button" className="btn ghost" onClick={() => void copyTsv()}>Copier</button>
              </div>
              <pre>{tsvPreview}</pre>
            </div>
          )}

          {/* Liste tactile des cartes Recto | Verso */}
          {filteredCards.length === 0 ? (
            <Empty title={query ? 'Aucune carte ne correspond' : 'Paquet vide'}>
              {query ? 'Essaie un autre mot-clé ou vide le filtre.' : 'Clique sur « + Nouvelle carte » ou importe un export Anki.'}
            </Empty>
          ) : (
            <div className="fc-grid">
              {filteredCards.map((card, idx) => {
                const isEditing = editingId === card.id && draftCard !== null;
                const realIdx = activeDeck.cards.findIndex((c) => c.id === card.id);
                const meta = FLASHCARD_KIND_META[card.kind];

                return (
                  <article key={card.id} className="fc-card" data-kind={card.kind}>
                    <header className="fc-card-head">
                      <div className="fc-card-badges">
                        <span className="fc-card-num">#{String(realIdx + 1).padStart(2, '0')}</span>
                        <span className="fc-kind-tag" data-kind={card.kind}>{meta.label}</span>
                        {card.tags.map((t) => (
                          <span key={t} className="fc-tag">#{t}</span>
                        ))}
                      </div>
                      {!isEditing && (
                        <div className="fc-card-tools">
                          <button type="button" onClick={() => void moveCard(card.id, -1)} disabled={realIdx === 0} title="Monter">↑</button>
                          <button type="button" onClick={() => void moveCard(card.id, 1)} disabled={realIdx === activeDeck.cards.length - 1} title="Descendre">↓</button>
                          <button type="button" onClick={() => void duplicateCard(card)}>Dupliquer</button>
                          <button type="button" className="is-primary" onClick={() => startEdit(card)}>Modifier</button>
                          <button type="button" onClick={() => void removeCard(card.id)} title="Supprimer cette carte" aria-label="Supprimer cette carte">
                            <Trash weight="regular" size={14} aria-hidden="true" />
                          </button>
                        </div>
                      )}
                    </header>

                    {isEditing && draftCard ? (
                      <div className="fc-editor">
                        <div className="fc-editor-meta">
                          <SelectField
                            label="Type de carte"
                            value={draftCard.kind}
                            onChange={(e) => setDraftCard({ ...draftCard, kind: e.target.value as FlashcardKind })}
                          >
                            {FLASHCARD_KINDS.map((k) => (
                              <option key={k} value={k}>{FLASHCARD_KIND_META[k].label}</option>
                            ))}
                          </SelectField>
                          <TextField
                            label="Tags supplémentaires (séparés par espace)"
                            placeholder="ex. colles indispensable"
                            value={draftTagsText}
                            onChange={(e) => setDraftTagsText(e.target.value)}
                          />
                        </div>

                        <div className="fc-split">
                          <div className="fc-pane">
                            <TextArea
                              label="Recto (Question / Énoncé)"
                              rows={4}
                              value={draftCard.recto}
                              onChange={(e) => setDraftCard({ ...draftCard, recto: e.target.value })}
                            />
                            <div className="fc-live-box">
                              <span className="fc-face-label">Aperçu recto</span>
                              <CardFacePreview content={draftCard.recto} placeholder="Rien à afficher pour le moment." />
                            </div>
                          </div>

                          <div className="fc-pane">
                            <TextArea
                              label="Verso (Réponse / Preuve / Formule)"
                              rows={4}
                              value={draftCard.verso}
                              onChange={(e) => setDraftCard({ ...draftCard, verso: e.target.value })}
                            />
                            <div className="fc-live-box">
                              <span className="fc-face-label">Aperçu verso</span>
                              <CardFacePreview content={draftCard.verso} placeholder="Rien à afficher pour le moment." />
                            </div>
                          </div>
                        </div>

                        <div className="fc-editor-acts">
                          <button type="button" className="btn" onClick={() => void saveEdit()}>Enregistrer la carte</button>
                          <button type="button" className="btn ghost" onClick={cancelEdit}>Annuler</button>
                        </div>
                      </div>
                    ) : (
                      <div className="fc-split-read" onDoubleClick={() => startEdit(card)} title="Double-clique pour modifier">
                        <div className="fc-face fc-face-front">
                          <span className="fc-face-label">Recto</span>
                          <CardFacePreview content={card.recto} placeholder="Recto vide" />
                        </div>
                        <div className="fc-face fc-face-back">
                          <span className="fc-face-label">Verso</span>
                          <CardFacePreview content={card.verso} placeholder="Verso vide" />
                        </div>
                      </div>
                    )}
                    {/* Petite astuce discrète sur la première carte */}
                    {idx === 0 && !isEditing && (
                      <div className="fc-card-foot">Double-clique sur une carte pour l’éditer rapidement</div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
