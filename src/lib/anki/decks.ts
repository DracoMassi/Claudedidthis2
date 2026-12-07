import type { Db } from '../storage/db';
import type { Fiche } from '../types';
import { cardsFromFiche, type Flashcard } from './cards';

export const ANKI_DECKS_KV_KEY = 'sequentia.ankiDecks';

export type AnkiFocus = 'mixte' | 'definitions_formules' | 'methodes_pieges' | 'qcm' | 'demonstrations';
export type AnkiDifficulty = 'essentiel' | 'standard' | 'approfondi';

export type AnkiDeckRecord = {
  id: string;
  title: string;
  matiere: string;
  sourceLabel: string;
  createdAt: number;
  params: {
    count: number;
    focus: AnkiFocus;
    difficulty: AnkiDifficulty;
    method: 'gemini' | 'local';
  };
  cards: Flashcard[];
};

export const FOCUS_LABELS: Record<AnkiFocus, string> = {
  mixte: 'Mixte équilibré',
  definitions_formules: 'Définitions & formules',
  methodes_pieges: 'Méthodes & pièges',
  qcm: 'QCM d’entraînement',
  demonstrations: 'Théorèmes & démonstrations',
};

export const DIFFICULTY_LABELS: Record<AnkiDifficulty, string> = {
  essentiel: 'Essentiel',
  standard: 'Standard',
  approfondi: 'Approfondi',
};

export async function loadAnkiDecks(db: Db): Promise<AnkiDeckRecord[]> {
  const raw = await db.get(ANKI_DECKS_KV_KEY);
  if (!Array.isArray(raw)) return [];
  return raw.filter((d): d is AnkiDeckRecord => Boolean(d && typeof d.id === 'string' && Array.isArray(d.cards)));
}

export async function saveAnkiDecks(db: Db, decks: AnkiDeckRecord[]): Promise<void> {
  await db.put(ANKI_DECKS_KV_KEY, decks);
}

export async function upsertAnkiDeck(db: Db, deck: AnkiDeckRecord): Promise<AnkiDeckRecord[]> {
  const cur = await loadAnkiDecks(db);
  const idx = cur.findIndex((d) => d.id === deck.id);
  const next = idx >= 0 ? cur.map((d, i) => (i === idx ? deck : d)) : [deck, ...cur];
  await saveAnkiDecks(db, next);
  return next;
}

export async function deleteAnkiDeck(db: Db, deckId: string): Promise<AnkiDeckRecord[]> {
  const cur = await loadAnkiDecks(db);
  const next = cur.filter((d) => d.id !== deckId);
  await saveAnkiDecks(db, next);
  return next;
}

function kindMatchesFocus(kind: Flashcard['kind'], focus: AnkiFocus): number {
  if (focus === 'mixte') return 1;
  if (focus === 'definitions_formules') {
    return kind === 'Définition' || kind === 'Formule' || kind === 'Propriétés' ? 2 : 0;
  }
  if (focus === 'methodes_pieges') {
    return kind === 'Méthode' || kind === 'Piège' || kind === 'Exemple' ? 2 : 0;
  }
  if (focus === 'qcm') {
    return kind === 'QCM' ? 2 : 0;
  }
  if (focus === 'demonstrations') {
    return kind === 'Théorème' || kind === 'Démonstration' ? 2 : 0;
  }
  return 1;
}

function classifyCallout(firstLine: string): Flashcard['kind'] | null {
  const clean = firstLine
    .replace(/^[*_`\s]+/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (/^(definition|def)\b/.test(clean)) return 'Définition';
  if (/^(theoreme|proposition|lemme|corollaire)\b/.test(clean)) return 'Théorème';
  if (/^(demonstration|preuve)\b/.test(clean)) return 'Démonstration';
  if (/^(methode|algorithme)\b/.test(clean)) return 'Méthode';
  if (/^(piege|attention|erreur)\b/.test(clean)) return 'Piège';
  if (/^(propriete|proprietes)\b/.test(clean)) return 'Propriétés';
  if (/^(exemple|exercice|application)\b/.test(clean)) return 'Exemple';
  return null;
}

/** Extrait des cartes mémoire hors ligne depuis un cours Markdown (encadrés > **...**, formules $$...$$ et sections ##). */
export function cardsFromCoursMarkdown(o: {
  deckId: string;
  title: string;
  matiere: string;
  markdown: string;
}): Flashcard[] {
  const out: Flashcard[] = [];
  const body = o.markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  const lines = body.split(/\r?\n/);

  let currentSection = o.title;
  let quoteBuf: string[] = [];

  const flushQuote = (idx: number) => {
    if (!quoteBuf.length) return;
    const kind = classifyCallout(quoteBuf[0]);
    if (kind) {
      const joined = quoteBuf.join('\n').trim();
      const headMatch = joined.match(/^(?:\*\*|__)?([^.:*\n]+(?:\([^)]*\))?)(?:\*\*|__)?\s*[:.]\s*([\s\S]*)$/);
      const titlePart = headMatch?.[1]?.trim() || kind;
      const bodyPart = headMatch?.[2]?.trim() || joined;
      if (bodyPart) {
        out.push({
          id: `${o.deckId}::q-${idx}`,
          fichePath: o.deckId,
          ficheTitre: o.title,
          matiere: o.matiere,
          kind,
          frontTitle: `${titlePart} · ${currentSection}`,
          frontPrompt:
            kind === 'Piège'
              ? `Quel piège classique concerne ${currentSection} et comment l’éviter ?`
              : kind === 'Méthode'
                ? `Quelle méthode appliquer pour : ${currentSection} ?`
                : `Restitue l’énoncé exact (${currentSection}).`,
          backLines: bodyPart.split(/\n{2,}/).map((s) => s.trim()).filter(Boolean),
        });
      }
    }
    quoteBuf = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const h = line.match(/^#{1,3}\s+(.*)$/);
    if (h) {
      flushQuote(i);
      currentSection = h[1].trim();
      continue;
    }
    const q = line.match(/^>\s?(.*)$/);
    if (q) {
      quoteBuf.push(q[1]);
      continue;
    }
    flushQuote(i);

    const mathLine = line.trim();
    if (mathLine.startsWith('$$') && mathLine.endsWith('$$') && mathLine.length > 4) {
      out.push({
        id: `${o.deckId}::f-${i}`,
        fichePath: o.deckId,
        ficheTitre: o.title,
        matiere: o.matiere,
        kind: 'Formule',
        frontTitle: `Formule · ${currentSection}`,
        frontPrompt: `Écris la formule associée à « ${currentSection} ».`,
        backLines: [mathLine],
      });
    }
  }
  flushQuote(lines.length);

  // Complète avec les paragraphes de sections si peu d'encadrés ont été détectés
  if (out.length < 3) {
    const sections = body.split(/^##+\s+/m).slice(1);
    sections.forEach((sec, si) => {
      const [heading, ...rest] = sec.split(/\r?\n/);
      const content = rest.join(' ').replace(/\s+/g, ' ').trim();
      if (!heading?.trim() || content.length < 24) return;
      const snippet = content.length > 360 ? `${content.slice(0, 357)}…` : content;
      out.push({
        id: `${o.deckId}::s-${si}`,
        fichePath: o.deckId,
        ficheTitre: o.title,
        matiere: o.matiere,
        kind: 'Définition',
        frontTitle: heading.trim(),
        frontPrompt: 'Résume les notions clés de cette section.',
        backLines: [snippet],
      });
    });
  }

  return out;
}

/** Extrait et filtre hors ligne les cartes d'une fiche ou d'un cours Markdown selon les paramètres demandés. */
export function extractLocalCards(o: {
  deckId: string;
  sourceTitle: string;
  matiere: string;
  fiche?: Fiche;
  markdown?: string;
  count: number;
  focus: AnkiFocus;
}): Flashcard[] {
  let pool: Flashcard[] = [];
  if (o.fiche) {
    pool = cardsFromFiche(o.deckId, o.fiche).map((c, idx) => ({
      ...c,
      id: `${o.deckId}::${idx}`,
      fichePath: o.deckId,
      ficheTitre: o.sourceTitle,
      matiere: o.matiere,
    }));
  } else if (o.markdown) {
    pool = cardsFromCoursMarkdown({
      deckId: o.deckId,
      title: o.sourceTitle,
      matiere: o.matiere,
      markdown: o.markdown,
    });
  }

  const prioritized = [...pool].sort(
    (a, b) => kindMatchesFocus(b.kind, o.focus) - kindMatchesFocus(a.kind, o.focus),
  );
  const matching = o.focus === 'mixte'
    ? prioritized
    : prioritized.filter((c) => kindMatchesFocus(c.kind, o.focus) > 0);

  const selected = matching.length > 0 ? matching : prioritized;
  return selected.slice(0, Math.max(1, o.count));
}
