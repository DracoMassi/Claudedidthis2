import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { exportAnkiTsv, type Flashcard } from '../lib/anki/cards';
import {
  DIFFICULTY_LABELS,
  FOCUS_LABELS,
  deleteAnkiDeck,
  extractLocalCards,
  loadAnkiDecks,
  upsertAnkiDeck,
  type AnkiDeckRecord,
  type AnkiDifficulty,
  type AnkiFocus,
} from '../lib/anki/decks';
import { generateAnkiCardsWithGemini, type AnkiSourceFile } from '../lib/anki/generate';
import {
  formatNextInterval,
  loadAnkiStore,
  saveAnkiStore,
  scheduleCard,
  type AnkiRating,
  type AnkiStoreMap,
} from '../lib/anki/sm2';
import type { GithubRepo } from '../lib/github/repo';
import { itemDisplayTitle, loadIndex, type LibraryItem } from '../lib/library/index';
import { renderRich } from '../lib/render/rich';
import type { Db } from '../lib/storage/db';
import { getSettings } from '../lib/storage/settings';
import type { Fiche } from '../lib/types';
import AsyncButton from './AsyncButton';
import DocumentScanner from './DocumentScanner';
import { SelectField, TextArea, TextField } from './Field';
import { useCorpus } from './hooks';
import { Empty, Notice, Section } from './kit';
import { messageFor } from './messages';

function RichText({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    ref.current.replaceChildren(renderRich(text, []));
  }, [text]);
  return <div ref={ref} className={className} />;
}

export type AnkiPrefillTarget = {
  path?: string;
  title?: string;
  matiere?: string;
  markdown?: string;
};

type Props = {
  repo: GithubRepo | null;
  db: Db | null;
  initialTarget?: AnkiPrefillTarget | null;
  onGoLibrary?: () => void;
  refreshSignal?: number;
};

type SourceMode = 'drop' | 'library' | 'text';

const COUNT_PRESETS = [5, 10, 15, 20, 30];
const MATIERES = ['maths', 'physique', 'chimie', 'si', 'philosophie', 'histoire', 'informatique', 'anglais', 'autre'];

function mimeFromName(name: string, fallback: string): string {
  if (fallback) return fallback;
  const low = name.toLowerCase();
  if (low.endsWith('.pdf')) return 'application/pdf';
  if (low.endsWith('.png')) return 'image/png';
  if (low.endsWith('.webp')) return 'image/webp';
  if (low.endsWith('.jpg') || low.endsWith('.jpeg')) return 'image/jpeg';
  return 'text/plain';
}

export default function AnkiDeck({ repo, db, initialTarget, onGoLibrary, refreshSignal }: Props) {
  const corpus = useCorpus(db, repo);
  const rootRef = useRef<HTMLDivElement>(null);
  const [decks, setDecks] = useState<AnkiDeckRecord[]>([]);
  const [activeDeckId, setActiveDeckId] = useState<string>('');
  const [schedule, setSchedule] = useState<AnkiStoreMap>({});
  const [libraryItems, setLibraryItems] = useState<LibraryItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Studio à la demande
  const [showStudio, setShowStudio] = useState(true);
  const [sourceMode, setSourceMode] = useState<SourceMode>('drop');
  const [selectedPath, setSelectedPath] = useState('');
  const [droppedFiles, setDroppedFiles] = useState<AnkiSourceFile[]>([]);
  const [droppedText, setDroppedText] = useState('');
  const [pastedText, setPastedText] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [showScanner, setShowScanner] = useState(false);

  const [deckTitle, setDeckTitle] = useState('');
  const [matiere, setMatiere] = useState('maths');
  const [cardCount, setCardCount] = useState(12);
  const [focus, setFocus] = useState<AnkiFocus>('mixte');
  const [difficulty, setDifficulty] = useState<AnkiDifficulty>('standard');
  const [genMsg, setGenMsg] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [phaseMsg, setPhaseMsg] = useState('');

  // Lecteur SM-2
  const [freeMode, setFreeMode] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [qcmPick, setQcmPick] = useState<number | null>(null);
  const [doneCount, setDoneCount] = useState(0);
  const [freeCursor, setFreeCursor] = useState(0);

  const reloadAll = useCallback(async (silent = false) => {
    if (!db) return;
    if (!silent) setLoading(true);
    try {
      const [savedDecks, ankiMap, lib] = await Promise.all([
        loadAnkiDecks(db),
        loadAnkiStore(db),
        corpus ? loadIndex(corpus, db).catch(() => []) : Promise.resolve([]),
      ]);
      setDecks(savedDecks);
      setSchedule(ankiMap);
      setLibraryItems(lib);
      if (savedDecks.length > 0) {
        setActiveDeckId((cur) => (cur && savedDecks.some((d) => d.id === cur) ? cur : savedDecks[0].id));
        if (!silent && !initialTarget) setShowStudio(false);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [db, corpus, initialTarget]);

  useEffect(() => {
    void reloadAll(false);
  }, [reloadAll]);

  useEffect(() => {
    if (refreshSignal) void reloadAll(true);
  }, [refreshSignal, reloadAll]);

  useEffect(() => {
    if (!initialTarget) return;
    setShowStudio(true);
    setGenMsg(null);
    if (initialTarget.path) {
      setSourceMode('library');
      setSelectedPath(initialTarget.path);
    } else if (initialTarget.markdown) {
      setSourceMode('text');
      setPastedText(initialTarget.markdown);
    }
    if (initialTarget.title) setDeckTitle(initialTarget.title);
    if (initialTarget.matiere) setMatiere(initialTarget.matiere);
  }, [initialTarget]);

  const handleIncomingFiles = async (fileList: FileList | File[] | null) => {
    if (!fileList?.length) return;
    setGenMsg(null);
    const nextBinary: AnkiSourceFile[] = [];
    const textChunks: string[] = [];
    let firstTitle = '';

    for (const f of [...fileList]) {
      const baseTitle = f.name.replace(/\.[^.]+$/, '');
      if (!firstTitle) firstTitle = baseTitle;
      if (/\.(md|tex|txt|json)$/i.test(f.name) || f.type.startsWith('text/')) {
        textChunks.push(await f.text());
      } else {
        const mime = mimeFromName(f.name, f.type);
        nextBinary.push({
          name: f.name,
          mime,
          data: new Uint8Array(await f.arrayBuffer()),
        });
      }
    }

    setSourceMode('drop');
    if (nextBinary.length) setDroppedFiles((prev) => [...prev, ...nextBinary]);
    if (textChunks.length) setDroppedText((prev) => (prev ? `${prev}\n\n${textChunks.join('\n\n')}` : textChunks.join('\n\n')));
    if (!deckTitle.trim() && firstTitle) setDeckTitle(firstTitle);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    void handleIncomingFiles(e.dataTransfer.files);
  };

  const selectedLibraryItem = useMemo(
    () => libraryItems.find((i) => i.path === selectedPath) ?? null,
    [libraryItems, selectedPath],
  );

  useEffect(() => {
    if (sourceMode === 'library' && selectedLibraryItem) {
      const label = itemDisplayTitle(selectedLibraryItem);
      setDeckTitle((cur) => (!cur.trim() || libraryItems.some((i) => i.slug === cur || itemDisplayTitle(i) === cur) ? label : cur));
      setMatiere(selectedLibraryItem.matiere || 'maths');
    }
  }, [sourceMode, selectedLibraryItem, libraryItems]);

  const resolveSourcePayload = async (): Promise<{
    title: string;
    sourceLabel: string;
    fiche?: Fiche;
    markdown?: string;
    textContent?: string;
    files?: AnkiSourceFile[];
  }> => {
    const cleanTitle = deckTitle.trim();
    if (sourceMode === 'drop') {
      if (droppedFiles.length === 0 && !droppedText.trim()) {
        throw new Error('Glisse un document (PDF, image, Markdown) ou scanne un cours d’abord.');
      }
      const fallbackName = droppedFiles[0]?.name.replace(/\.[^.]+$/, '') || 'Document déposé';
      return {
        title: cleanTitle || fallbackName,
        sourceLabel: droppedFiles.length ? droppedFiles.map((f) => f.name).join(', ') : 'Fichier texte',
        textContent: droppedText.trim() || undefined,
        markdown: droppedText.trim() || undefined,
        files: droppedFiles.length ? droppedFiles : undefined,
      };
    }

    if (sourceMode === 'library') {
      if (!corpus || !selectedLibraryItem) {
        throw new Error('Choisis une fiche ou un cours dans ta bibliothèque.');
      }
      const { content } = await corpus.readFile(selectedLibraryItem.path);
      if (selectedLibraryItem.kind === 'fiche') {
        const fiche = JSON.parse(content) as Fiche;
        return {
          title: cleanTitle || fiche.meta.titre || selectedLibraryItem.slug,
          sourceLabel: `Fiche · ${selectedLibraryItem.slug}`,
          fiche,
          textContent: content,
        };
      }
      return {
        title: cleanTitle || selectedLibraryItem.slug,
        sourceLabel: `Cours · ${selectedLibraryItem.slug}`,
        markdown: content,
        textContent: content,
      };
    }

    if (!pastedText.trim()) {
      throw new Error('Colle d’abord le texte ou le cours à transformer en cartes.');
    }
    return {
      title: cleanTitle || 'Notes collées',
      sourceLabel: 'Texte collé',
      markdown: pastedText.trim(),
      textContent: pastedText.trim(),
    };
  };

  const canExtractLocally = useMemo(() => {
    if (sourceMode === 'library') return Boolean(selectedLibraryItem);
    if (sourceMode === 'text') return Boolean(pastedText.trim());
    return Boolean(droppedText.trim()) && droppedFiles.length === 0;
  }, [sourceMode, selectedLibraryItem, pastedText, droppedText, droppedFiles.length]);

  const createWithGemini = async (): Promise<boolean> => {
    if (!db) return false;
    setGenMsg(null);
    setPhaseMsg('');
    try {
      const s = getSettings();
      if (!s.geminiKey.trim()) {
        setGenMsg({ kind: 'error', text: 'Ajoute ta clé Gemini dans Réglages pour générer des flashcards sur mesure.' });
        return false;
      }
      const payload = await resolveSourcePayload();
      const deckId = `deck-${Date.now().toString(36)}`;
      const count = Math.max(1, Math.min(50, Math.round(cardCount) || 10));
      const generated = await generateAnkiCardsWithGemini({
        settings: s,
        deckId,
        title: payload.title,
        matiere,
        count,
        focus,
        difficulty,
        textContent: payload.textContent,
        files: payload.files,
        onPhase: setPhaseMsg,
      });

      const record: AnkiDeckRecord = {
        id: deckId,
        title: payload.title,
        matiere,
        sourceLabel: payload.sourceLabel,
        createdAt: Date.now(),
        params: { count, focus, difficulty, method: 'gemini' },
        cards: generated,
      };
      const nextDecks = await upsertAnkiDeck(db, record);
      setDecks(nextDecks);
      setActiveDeckId(record.id);
      setShowStudio(false);
      setRevealed(false);
      setQcmPick(null);
      setFreeCursor(0);
      setFreeMode(false);
      setPhaseMsg('');
      setGenMsg({ kind: 'ok', text: `Paquet « ${record.title} » créé (${record.cards.length} cartes).` });
      return true;
    } catch (e) {
      setPhaseMsg('');
      setGenMsg({
        kind: 'error',
        text: messageFor(e, { source: 'gemini', offline: !navigator.onLine }),
      });
      return false;
    }
  };

  const createLocally = async (): Promise<boolean> => {
    if (!db) return false;
    setGenMsg(null);
    try {
      const payload = await resolveSourcePayload();
      if (!payload.fiche && !payload.markdown) {
        setGenMsg({
          kind: 'info',
          text: 'L’extraction hors ligne fonctionne sur les fiches, cours Markdown ou texte. Pour un PDF/scan photo, utilise Gemini.',
        });
        return false;
      }
      const deckId = `deck-${Date.now().toString(36)}`;
      const count = Math.max(1, Math.min(50, Math.round(cardCount) || 10));
      const cards = extractLocalCards({
        deckId,
        sourceTitle: payload.title,
        matiere,
        fiche: payload.fiche,
        markdown: payload.markdown,
        count,
        focus,
      });
      if (cards.length === 0) {
        setGenMsg({
          kind: 'info',
          text: 'Aucune carte structurée détectée hors ligne dans ce texte : utilise « Générer avec Gemini » pour créer des flashcards sur mesure.',
        });
        return false;
      }
      const record: AnkiDeckRecord = {
        id: deckId,
        title: payload.title,
        matiere,
        sourceLabel: payload.sourceLabel,
        createdAt: Date.now(),
        params: { count, focus, difficulty, method: 'local' },
        cards,
      };
      const nextDecks = await upsertAnkiDeck(db, record);
      setDecks(nextDecks);
      setActiveDeckId(record.id);
      setShowStudio(false);
      setRevealed(false);
      setQcmPick(null);
      setFreeCursor(0);
      setFreeMode(false);
      setGenMsg({ kind: 'ok', text: `Paquet hors ligne « ${record.title} » prêt (${record.cards.length} cartes).` });
      return true;
    } catch (e) {
      setGenMsg({ kind: 'error', text: (e as Error).message || 'Impossible d’extraire les cartes.' });
      return false;
    }
  };

  const activeDeck = useMemo(
    () => decks.find((d) => d.id === activeDeckId) ?? decks[0] ?? null,
    [decks, activeDeckId],
  );
  const deckCards: Flashcard[] = activeDeck?.cards ?? [];

  const now = Date.now();
  const dueQueue = useMemo(() => {
    const t = Date.now();
    return deckCards
      .filter((c) => {
        const s = schedule[c.id];
        return !s || s.dueAt <= t;
      })
      .sort((a, b) => (schedule[a.id]?.dueAt ?? 0) - (schedule[b.id]?.dueAt ?? 0));
  }, [deckCards, schedule]);

  const stats = useMemo(() => {
    let nouveau = 0;
    let maitrise = 0;
    let aRevoir = 0;
    for (const c of deckCards) {
      const s = schedule[c.id];
      if (!s) {
        nouveau++;
        aRevoir++;
      } else {
        if (s.dueAt <= now) aRevoir++;
        if (s.intervalDays >= 6) maitrise++;
      }
    }
    return { total: deckCards.length, nouveau, maitrise, aRevoir };
  }, [deckCards, schedule, now]);

  const current = freeMode
    ? deckCards[freeCursor % Math.max(1, deckCards.length)] ?? null
    : dueQueue[0] ?? null;

  const rate = useCallback(async (rating: AnkiRating) => {
    if (!current || !db) return;
    const nextMap: AnkiStoreMap = {
      ...schedule,
      [current.id]: scheduleCard(schedule[current.id], rating),
    };
    setSchedule(nextMap);
    await saveAnkiStore(db, nextMap);
    setRevealed(false);
    setQcmPick(null);
    setDoneCount((n) => n + 1);
    if (freeMode) setFreeCursor((k) => k + 1);
  }, [current, db, schedule, freeMode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (rootRef.current?.closest('[hidden]')) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      if (!current || showStudio) return;
      if (e.code === 'Space' && !revealed) {
        e.preventDefault();
        setRevealed(true);
      } else if (revealed && (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4')) {
        e.preventDefault();
        void rate(Number(e.key) as AnkiRating);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current, revealed, rate, showStudio]);

  const exporterTsv = () => {
    if (!deckCards.length || !activeDeck) return;
    const tsv = exportAnkiTsv(deckCards);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([tsv], { type: 'text/plain;charset=utf-8' }));
    a.download = `${activeDeck.title.toLowerCase().replace(/[^a-z0-9]+/gi, '-')}-anki.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };

  const resetProgress = async () => {
    if (!db || !deckCards.length) return;
    const next = { ...schedule };
    for (const c of deckCards) delete next[c.id];
    setSchedule(next);
    await saveAnkiStore(db, next);
    setDoneCount(0);
    setFreeCursor(0);
    setRevealed(false);
  };

  const removeActiveDeck = async () => {
    if (!db || !activeDeck) return;
    const next = await deleteAnkiDeck(db, activeDeck.id);
    setDecks(next);
    setActiveDeckId(next[0]?.id ?? '');
    if (next.length === 0) setShowStudio(true);
  };

  if (loading) return <div className="card muted">Chargement de l’espace de révision…</div>;

  return (
    <div className="anki-wrap" ref={rootRef}>
      <div className="card anki-bar">
        <div className="toolbar" style={{ marginBottom: 0 }}>
          <button
            type="button"
            className={showStudio ? 'btn' : 'btn ghost'}
            onClick={() => setShowStudio((v) => !v)}
          >
            {showStudio ? 'Masquer le studio' : '+ Nouveau paquet à la demande'}
          </button>
          {decks.length > 0 && (
            <button
              type="button"
              className={!showStudio ? 'btn' : 'btn ghost'}
              onClick={() => setShowStudio(false)}
            >
              Mes paquets ({decks.length})
            </button>
          )}
          <span className="sp" />
          {onGoLibrary && (
            <button type="button" className="btn ghost" onClick={onGoLibrary}>
              Ouvrir la bibliothèque
            </button>
          )}
        </div>

        {showStudio && (
          <div className="anki-studio">
            <Section
              title="Créer un paquet sur mesure"
              hint="Glisse un document, scanne un polycopié ou choisis un cours/fiche existant, puis règle le nombre exact et l’orientation des cartes."
            >
              <div className="segmented" role="group" aria-label="Source des cartes" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
                <button type="button" aria-pressed={sourceMode === 'drop'} onClick={() => setSourceMode('drop')}>
                  Glisser un fichier / Scan
                </button>
                <button type="button" aria-pressed={sourceMode === 'library'} onClick={() => setSourceMode('library')}>
                  Cours ou fiche ({libraryItems.length})
                </button>
                <button type="button" aria-pressed={sourceMode === 'text'} onClick={() => setSourceMode('text')}>
                  Texte collé
                </button>
              </div>

              {sourceMode === 'drop' && (
                <div
                  className={`anki-dropzone${isDragging ? ' is-dragging' : ''}`}
                  onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={onDrop}
                >
                  <div className="drop-row">
                    <label className="drop" style={{ marginBottom: 0 }}>
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M12 16V4m0 0l-4 4m4-4l4 4" /><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
                      </svg>
                      <div>
                        <b>Glisser ou choisir un document</b>
                        <span>PDF, photos, .md, .tex, .txt</span>
                      </div>
                      <input
                        type="file"
                        multiple
                        accept="application/pdf,image/*,.md,.tex,.txt,.json"
                        onChange={(e) => { void handleIncomingFiles(e.target.files); e.target.value = ''; }}
                      />
                    </label>

                    <button
                      type="button"
                      className="drop anki-scan-btn"
                      onClick={() => setShowScanner(true)}
                    >
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M4 7V5a2 2 0 0 1 2-2h3M15 3h3a2 2 0 0 1 2 2v2M20 15v3a2 2 0 0 1-2 2h-3M9 21H6a2 2 0 0 1-2-2v-3" />
                        <line x1="7" y1="12" x2="17" y2="12" />
                      </svg>
                      <div>
                        <b>Scanner (iPhone / iPad)</b>
                        <span>Multi-pages, Live Text ou scan PDF iOS</span>
                      </div>
                    </button>
                  </div>

                  {(droppedFiles.length > 0 || droppedText.trim()) && (
                    <div className="anki-staged-files">
                      <span>
                        Prêt :{' '}
                        <strong>
                          {droppedFiles.length > 0
                            ? droppedFiles.map((f) => f.name).join(', ')
                            : 'Document texte chargé'}
                        </strong>
                      </span>
                      <button
                        type="button"
                        className="btn ghost expert-mini-btn"
                        onClick={() => { setDroppedFiles([]); setDroppedText(''); }}
                      >
                        Vider
                      </button>
                    </div>
                  )}
                </div>
              )}

              {sourceMode === 'library' && (
                <div>
                  {libraryItems.length === 0 ? (
                    <Notice kind="info">
                      Ta bibliothèque est encore vide. Glisse un fichier ci-dessus ou importe un cours dans l’onglet Cours.
                    </Notice>
                  ) : (
                    <SelectField
                      label="Choisir un cours ou une fiche de ta bibliothèque"
                      value={selectedPath}
                      onChange={(e) => setSelectedPath(e.target.value)}
                    >
                      <option value="">Sélectionner un document…</option>
                      {libraryItems.map((it) => (
                        <option key={it.path} value={it.path}>
                          [{it.kind === 'cours' ? 'Cours' : 'Fiche'}] {itemDisplayTitle(it)} ({it.matiere})
                        </option>
                      ))}
                    </SelectField>
                  )}
                </div>
              )}

              {sourceMode === 'text' && (
                <TextArea
                  label="Colle un cours, une liste de formules ou des notes"
                  rows={5}
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                />
              )}

              <div className="grid2" style={{ marginTop: 12 }}>
                <TextField
                  label="Nom du paquet"
                  value={deckTitle}
                  onChange={(e) => setDeckTitle(e.target.value)}
                />
                <SelectField label="Matière" value={matiere} onChange={(e) => setMatiere(e.target.value)}>
                  {MATIERES.map((m) => <option key={m} value={m}>{m}</option>)}
                </SelectField>
              </div>

              <div className="anki-params-box">
                <div className="anki-count-row">
                  <span className="muted" style={{ fontSize: 14 }}>Nombre de cartes :</span>
                  <div className="segmented" role="group" aria-label="Nombre de cartes prédéfini">
                    {COUNT_PRESETS.map((n) => (
                      <button key={n} type="button" aria-pressed={cardCount === n} onClick={() => setCardCount(n)}>
                        {n}
                      </button>
                    ))}
                  </div>
                  <div style={{ width: 110 }}>
                    <TextField
                      label="Exact"
                      type="number"
                      min={1}
                      max={50}
                      inputMode="numeric"
                      value={cardCount}
                      fieldStyle={{ margin: 0 }}
                      onChange={(e) => setCardCount(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                    />
                  </div>
                </div>

                <div className="grid2" style={{ marginTop: 10 }}>
                  <SelectField
                    label="Orientation des cartes"
                    value={focus}
                    onChange={(e) => setFocus(e.target.value as AnkiFocus)}
                    fieldStyle={{ margin: 0 }}
                  >
                    {(Object.keys(FOCUS_LABELS) as AnkiFocus[]).map((f) => (
                      <option key={f} value={f}>{FOCUS_LABELS[f]}</option>
                    ))}
                  </SelectField>
                  <SelectField
                    label="Niveau d’exigence"
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value as AnkiDifficulty)}
                    fieldStyle={{ margin: 0 }}
                  >
                    {(Object.keys(DIFFICULTY_LABELS) as AnkiDifficulty[]).map((d) => (
                      <option key={d} value={d}>{DIFFICULTY_LABELS[d]}</option>
                    ))}
                  </SelectField>
                </div>
              </div>

              <div className="toolbar" style={{ marginTop: 14, marginBottom: 0 }}>
                <AsyncButton className="btn" fx="shine" successLabel="Paquet créé" run={createWithGemini}>
                  Générer avec Gemini ({cardCount} cartes)
                </AsyncButton>
                {canExtractLocally && (
                  <AsyncButton className="btn ghost" successLabel="Extrait" run={createLocally}>
                    Extraction rapide hors ligne
                  </AsyncButton>
                )}
              </div>
              {phaseMsg && <p className="muted" style={{ margin: '8px 0 0', fontSize: 14 }}>{phaseMsg}</p>}
              {genMsg && <Notice kind={genMsg.kind}>{genMsg.text}</Notice>}
            </Section>
          </div>
        )}

        {decks.length > 0 && !showStudio && activeDeck && (
          <>
            <div className="grid2">
              <SelectField
                label="Paquet actif"
                value={activeDeck.id}
                onChange={(e) => {
                  setActiveDeckId(e.target.value);
                  setRevealed(false);
                  setQcmPick(null);
                  setFreeCursor(0);
                }}
                fieldStyle={{ margin: 0 }}
              >
                {decks.map((d) => {
                  const dueCount = d.cards.filter((c) => {
                    const s = schedule[c.id];
                    return !s || s.dueAt <= now;
                  }).length;
                  return (
                    <option key={d.id} value={d.id}>
                      {d.title} ({d.cards.length} cartes · {dueCount} à revoir · {d.matiere})
                    </option>
                  );
                })}
              </SelectField>
              <div className="anki-deck-meta-box">
                <span className="muted" style={{ fontSize: 13 }}>
                  Source : {activeDeck.sourceLabel} · {FOCUS_LABELS[activeDeck.params.focus]} · {DIFFICULTY_LABELS[activeDeck.params.difficulty]}
                </span>
              </div>
            </div>

            <div className="anki-stats">
              <span><strong>{stats.aRevoir}</strong> à réviser</span>
              <span aria-hidden="true">·</span>
              <span><strong>{stats.nouveau}</strong> nouvelles</span>
              <span aria-hidden="true">·</span>
              <span><strong>{stats.maitrise}</strong> maîtrisées</span>
              <span aria-hidden="true">·</span>
              <span><strong>{doneCount}</strong> vues aujourd’hui</span>
            </div>

            <div className="toolbar" style={{ marginBottom: 0 }}>
              <button type="button" className="btn ghost" onClick={() => { setFreeMode((v) => !v); setRevealed(false); setQcmPick(null); }}>
                {freeMode ? 'Revenir aux cartes dues' : 'Révision libre (tout revoir)'}
              </button>
              <button type="button" className="btn ghost" disabled={deckCards.length === 0} onClick={exporterTsv}>
                Exporter pour Anki (.txt)
              </button>
              <span className="sp" />
              <button type="button" className="btn ghost" disabled={deckCards.length === 0} onClick={() => void resetProgress()}>
                Réinitialiser
              </button>
              <button type="button" className="btn ghost" onClick={() => void removeActiveDeck()}>
                Supprimer le paquet
              </button>
            </div>
          </>
        )}
      </div>

      {!showStudio && decks.length === 0 && (
        <Empty
          title="Aucun paquet créé pour l’instant"
          action={<button type="button" className="btn" onClick={() => setShowStudio(true)}>Créer un paquet</button>}
        >
          Glisse un PDF, scanne un polycopié ou sélectionne une fiche pour générer le nombre exact de cartes que tu veux réviser.
        </Empty>
      )}

      {!showStudio && activeDeck && !current && (
        <div className="card anki-done">
          <h2 className="h2" style={{ marginTop: 0 }}>Paquet « {activeDeck.title} » à jour !</h2>
          <p className="muted">Toutes les cartes sélectionnées ont été révisées pour aujourd’hui.</p>
          <div className="toolbar" style={{ marginBottom: 0 }}>
            <button type="button" className="btn" onClick={() => { setFreeMode(true); setFreeCursor(0); setRevealed(false); }}>
              Continuer en révision libre
            </button>
            <button type="button" className="btn ghost" onClick={() => setShowStudio(true)}>
              Créer un autre paquet
            </button>
          </div>
        </div>
      )}

      {!showStudio && activeDeck && current && (
        <div className="card anki-stage" data-revealed={revealed ? '1' : '0'}>
          <div className="anki-card-meta">
            <span>{current.kind}</span>
            <span aria-hidden="true">·</span>
            <span>{current.ficheTitre}</span>
            <span aria-hidden="true">·</span>
            <span>{current.matiere}</span>
          </div>

          <h2 className="anki-front-title">{current.frontTitle}</h2>
          <RichText text={current.frontPrompt} className="anki-front-prompt" />

          {current.qcm && (
            <div className="anki-qcm-list" role="group" aria-label="Choix du QCM">
              {current.qcm.choix.map((ch, idx) => {
                const picked = qcmPick === idx;
                const isAnswer = idx === current.qcm!.reponse;
                const state = revealed || qcmPick !== null
                  ? (isAnswer ? 'correct' : picked ? 'wrong' : 'neutral')
                  : 'neutral';
                return (
                  <button
                    key={idx}
                    type="button"
                    className="anki-qcm-opt"
                    data-state={state}
                    onClick={() => {
                      setQcmPick(idx);
                      setRevealed(true);
                    }}
                  >
                    <span className="anki-qcm-letter">{String.fromCharCode(65 + idx)}</span>
                    <RichText text={ch} className="anki-qcm-text" />
                  </button>
                );
              })}
            </div>
          )}

          {!revealed ? (
            <div className="anki-reveal-row">
              <button type="button" className="btn btn-lg" onClick={() => setRevealed(true)}>
                Afficher la réponse
              </button>
              <small className="muted">Raccourci : <kbd className="kbd-hint">Espace</kbd></small>
            </div>
          ) : (
            <div className="anki-back">
              <div className="anki-back-label">Réponse</div>
              <div className="anki-back-body">
                {current.backLines.map((line, i) => (
                  <RichText key={i} text={line} className="anki-back-line" />
                ))}
              </div>

              <div className="anki-rate-grid" role="group" aria-label="Évaluer ma mémorisation">
                {([
                  [1, 'À revoir', 'again'],
                  [2, 'Difficile', 'hard'],
                  [3, 'Bien', 'good'],
                  [4, 'Facile', 'easy'],
                ] as const).map(([r, label, tone]) => (
                  <button
                    key={r}
                    type="button"
                    className="anki-rate-btn"
                    data-tone={tone}
                    onClick={() => void rate(r)}
                  >
                    <span className="anki-rate-head">
                      <kbd className="kbd-hint">{r}</kbd>
                      <b>{label}</b>
                    </span>
                    <small>{formatNextInterval(schedule[current.id], r)}</small>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {showScanner && (
        <DocumentScanner
          title="Scanner un cours ou des notes pour Anki"
          onCompleteFiles={(files) => handleIncomingFiles(files)}
          onCompleteText={(txt) => {
            setSourceMode('text');
            setPastedText((prev) => (prev ? `${prev}\n\n${txt}` : txt));
          }}
          onClose={() => setShowScanner(false)}
        />
      )}
    </div>
  );
}
