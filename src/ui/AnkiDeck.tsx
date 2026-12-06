import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cardsFromFiche, exportAnkiTsv, type Flashcard } from '../lib/anki/cards';
import { formatNextInterval, loadAnkiStore, saveAnkiStore, scheduleCard, type AnkiRating, type AnkiStoreMap } from '../lib/anki/sm2';
import type { GithubRepo } from '../lib/github/repo';
import { loadIndex } from '../lib/library/index';
import { renderRich } from '../lib/render/rich';
import { seedStarterExample } from '../lib/storage/corpus';
import type { Db } from '../lib/storage/db';
import type { Fiche } from '../lib/types';
import AsyncButton from './AsyncButton';
import { SelectField } from './Field';
import { useCorpus } from './hooks';
import { Empty } from './kit';

function RichText({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    ref.current.replaceChildren(renderRich(text, []));
  }, [text]);
  return <div ref={ref} className={className} />;
}

type Props = {
  repo: GithubRepo | null;
  db: Db | null;
  initialFichePath?: string | null;
  onGoLibrary?: () => void;
};

export default function AnkiDeck({ repo, db, initialFichePath, onGoLibrary }: Props) {
  const corpus = useCorpus(db, repo);
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [schedule, setSchedule] = useState<AnkiStoreMap>({});
  const [loading, setLoading] = useState(true);
  const [filterFiche, setFilterFiche] = useState<string>(initialFichePath ?? '');
  const [filterMatiere, setFilterMatiere] = useState<string>('');
  const [freeMode, setFreeMode] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [qcmPick, setQcmPick] = useState<number | null>(null);
  const [doneCount, setDoneCount] = useState(0);
  const [freeCursor, setFreeCursor] = useState(0);

  useEffect(() => {
    if (initialFichePath) {
      setFilterFiche(initialFichePath);
      setFreeMode(false);
      setFreeCursor(0);
    }
  }, [initialFichePath]);

  const reload = useCallback(async () => {
    if (!corpus || !db) return;
    setLoading(true);
    try {
      const [items, ankiMap] = await Promise.all([loadIndex(corpus, db), loadAnkiStore(db)]);
      const allCards: Flashcard[] = [];
      for (const item of items.filter((i) => i.kind === 'fiche')) {
        try {
          const { content } = await corpus.readFile(item.path);
          const fiche = JSON.parse(content) as Fiche;
          allCards.push(...cardsFromFiche(item.path, fiche));
        } catch {
          // Fiche illisible ignorée
        }
      }
      setCards(allCards);
      setSchedule(ankiMap);
    } finally {
      setLoading(false);
    }
  }, [corpus, db]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const fiches = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of cards) map.set(c.fichePath, c.ficheTitre);
    return [...map.entries()];
  }, [cards]);

  const matieres = useMemo(() => [...new Set(cards.map((c) => c.matiere))], [cards]);

  const deck = useMemo(
    () =>
      cards.filter(
        (c) => (!filterFiche || c.fichePath === filterFiche) && (!filterMatiere || c.matiere === filterMatiere),
      ),
    [cards, filterFiche, filterMatiere],
  );

  const now = Date.now();
  const dueQueue = useMemo(() => {
    const t = Date.now();
    return deck
      .filter((c) => {
        const s = schedule[c.id];
        return !s || s.dueAt <= t;
      })
      .sort((a, b) => (schedule[a.id]?.dueAt ?? 0) - (schedule[b.id]?.dueAt ?? 0));
  }, [deck, schedule]);

  const stats = useMemo(() => {
    let nouveau = 0;
    let maitrise = 0;
    let aRevoir = 0;
    for (const c of deck) {
      const s = schedule[c.id];
      if (!s) {
        nouveau++;
        aRevoir++;
      } else {
        if (s.dueAt <= now) aRevoir++;
        if (s.intervalDays >= 6) maitrise++;
      }
    }
    return { total: deck.length, nouveau, maitrise, aRevoir };
  }, [deck, schedule, now]);

  const current = freeMode
    ? deck[freeCursor % Math.max(1, deck.length)] ?? null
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
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!current) return;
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
  }, [current, revealed, rate]);

  const exporterTsv = () => {
    const tsv = exportAnkiTsv(deck);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([tsv], { type: 'text/plain;charset=utf-8' }));
    a.download = 'sequentia-anki.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };

  const resetProgress = async () => {
    if (!db) return;
    const next = { ...schedule };
    for (const c of deck) delete next[c.id];
    setSchedule(next);
    await saveAnkiStore(db, next);
    setDoneCount(0);
    setFreeCursor(0);
    setRevealed(false);
  };

  if (loading) return <div className="card muted">Préparation des cartes mémoire…</div>;

  if (cards.length === 0) {
    return (
      <Empty
        title="Aucune carte à réviser pour l’instant"
        action={(
          <div className="toolbar" style={{ marginBottom: 0 }}>
            {corpus && (
              <AsyncButton className="btn" successLabel="Exemple ajouté" run={async () => { await seedStarterExample(corpus); await reload(); return true; }}>
                Charger une fiche d’exemple
              </AsyncButton>
            )}
            {onGoLibrary && <button className="btn ghost" onClick={onGoLibrary}>Ouvrir la bibliothèque</button>}
          </div>
        )}
      >
        Chaque fiche validée (définitions, théorèmes, formules, pièges, QCM) génère automatiquement ses cartes Anki.
      </Empty>
    );
  }

  return (
    <div className="anki-wrap">
      <div className="card anki-bar">
        <div className="grid2">
          <SelectField
            label="Paquet (fiche)"
            value={filterFiche}
            onChange={(e) => { setFilterFiche(e.target.value); setRevealed(false); setQcmPick(null); setFreeCursor(0); }}
            fieldStyle={{ margin: 0 }}
          >
            <option value="">Toutes les fiches ({cards.length} cartes)</option>
            {fiches.map(([path, titre]) => <option key={path} value={path}>{titre}</option>)}
          </SelectField>
          <SelectField
            label="Matière"
            value={filterMatiere}
            onChange={(e) => { setFilterMatiere(e.target.value); setRevealed(false); setQcmPick(null); setFreeCursor(0); }}
            fieldStyle={{ margin: 0 }}
          >
            <option value="">Toutes les matières</option>
            {matieres.map((m) => <option key={m}>{m}</option>)}
          </SelectField>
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
          <button type="button" className="btn ghost" disabled={deck.length === 0} onClick={exporterTsv}>
            Exporter pour Anki (.txt)
          </button>
          <span className="sp" />
          <button type="button" className="btn ghost" disabled={deck.length === 0} onClick={() => void resetProgress()}>
            Réinitialiser ce paquet
          </button>
        </div>
      </div>

      {!current ? (
        <div className="card anki-done">
          <h2 className="h2" style={{ marginTop: 0 }}>Paquet à jour !</h2>
          <p className="muted">Toutes les cartes sélectionnées ont été révisées pour aujourd’hui.</p>
          <div className="toolbar" style={{ marginBottom: 0 }}>
            <button type="button" className="btn" onClick={() => { setFreeMode(true); setFreeCursor(0); setRevealed(false); }}>
              Continuer en révision libre
            </button>
          </div>
        </div>
      ) : (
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
              <small className="muted">Raccourci : barre Espace</small>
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
                    <b>{label}</b>
                    <small>{formatNextInterval(schedule[current.id], r)}</small>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
