import { slugify } from '../slug';
import type { Db } from '../storage/db';
import type { Fiche } from '../types';

/** Clé IndexedDB déjà prise en charge par backup.ts et la sauvegarde Google Drive. */
export const ANKI_DECKS_KV_KEY = 'sequentia.anki.decks';

export type FlashcardKind =
  | 'definition'
  | 'theoreme'
  | 'formule'
  | 'methode'
  | 'question'
  | 'piege'
  | 'libre';

export type FlashcardSrs = {
  dueAt: number;
  intervalDays: number;
  ease: number;
  reps: number;
  lapses: number;
};

export type SrsRating = 'again' | 'hard' | 'good' | 'easy';

export type Flashcard = {
  id: string;
  recto: string;
  verso: string;
  kind: FlashcardKind;
  tags: string[];
  updatedAt: number;
  srs?: FlashcardSrs;
};

export type FlashcardDeck = {
  id: string;
  title: string;
  matiere: string;
  niveau?: string;
  tagPrefix?: string;
  sourceLabel?: string;
  cards: Flashcard[];
  updatedAt: number;
};

export const FLASHCARD_KIND_META: Record<FlashcardKind, { label: string; tag: string }> = {
  definition: { label: 'Définition', tag: 'definition' },
  theoreme: { label: 'Théorème', tag: 'theoreme' },
  formule: { label: 'Formule', tag: 'formule' },
  methode: { label: 'Méthode', tag: 'methode' },
  question: { label: 'Question de cours', tag: 'question' },
  piege: { label: 'Piège', tag: 'piege' },
  libre: { label: 'Carte libre', tag: 'carte' },
};

export const FLASHCARD_KINDS: readonly FlashcardKind[] = [
  'definition',
  'theoreme',
  'formule',
  'methode',
  'question',
  'piege',
  'libre',
];

function makeId(prefix = 'fc'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createEmptyCard(partial?: Partial<Flashcard>): Flashcard {
  return {
    id: partial?.id || makeId('card'),
    recto: partial?.recto ?? '',
    verso: partial?.verso ?? '',
    kind: partial?.kind ?? 'libre',
    tags: Array.isArray(partial?.tags) ? partial.tags.filter(Boolean) : [],
    updatedAt: partial?.updatedAt ?? Date.now(),
  };
}

export function createEmptyDeck(partial?: Partial<FlashcardDeck>): FlashcardDeck {
  const title = partial?.title?.trim() || 'Nouveau paquet Anki';
  const matiere = partial?.matiere?.trim() || 'maths';
  const niveau = partial?.niveau?.trim() || undefined;
  const tagPrefix =
    partial?.tagPrefix?.trim() ||
    [niveau ? niveau.toUpperCase() : '', matiere.charAt(0).toUpperCase() + matiere.slice(1), slugify(title).replace(/-/g, '_')]
      .filter(Boolean)
      .join('::');
  return {
    id: partial?.id || makeId('deck'),
    title,
    matiere,
    niveau,
    tagPrefix,
    sourceLabel: partial?.sourceLabel,
    cards: Array.isArray(partial?.cards) ? partial.cards : [],
    updatedAt: partial?.updatedAt ?? Date.now(),
  };
}

function normalizeSrs(raw: unknown): FlashcardSrs | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const dueAt = typeof o.dueAt === 'number' && Number.isFinite(o.dueAt) ? o.dueAt : 0;
  const intervalDays = typeof o.intervalDays === 'number' && Number.isFinite(o.intervalDays) ? Math.max(0, o.intervalDays) : 0;
  const ease = typeof o.ease === 'number' && Number.isFinite(o.ease) ? Math.max(1.3, o.ease) : 2.5;
  const reps = typeof o.reps === 'number' && Number.isFinite(o.reps) ? Math.max(0, Math.floor(o.reps)) : 0;
  const lapses = typeof o.lapses === 'number' && Number.isFinite(o.lapses) ? Math.max(0, Math.floor(o.lapses)) : 0;
  return { dueAt, intervalDays, ease, reps, lapses };
}

export function scheduleFlashcard(card: Flashcard, rating: SrsRating, now = Date.now()): Flashcard {
  const prev: FlashcardSrs = card.srs ?? { dueAt: now, intervalDays: 0, ease: 2.5, reps: 0, lapses: 0 };
  let ease = prev.ease;
  let reps = prev.reps;
  let lapses = prev.lapses;
  let intervalDays = prev.intervalDays;
  let dueAt = now;

  if (rating === 'again') {
    reps = 0;
    lapses += 1;
    intervalDays = 0;
    ease = Math.max(1.3, Number((ease - 0.2).toFixed(2)));
    dueAt = now + 10 * 60_000;
  } else if (rating === 'hard') {
    intervalDays = reps === 0 ? 1 : Math.max(1, Math.round(intervalDays * 1.2));
    ease = Math.max(1.3, Number((ease - 0.15).toFixed(2)));
    reps += 1;
    dueAt = now + intervalDays * 86_400_000;
  } else if (rating === 'good') {
    intervalDays = reps === 0 ? 1 : reps === 1 ? 3 : Math.max(1, Math.round(intervalDays * ease));
    reps += 1;
    dueAt = now + intervalDays * 86_400_000;
  } else {
    intervalDays = reps === 0 ? 4 : Math.max(2, Math.round(intervalDays * ease * 1.3));
    ease = Number((ease + 0.15).toFixed(2));
    reps += 1;
    dueAt = now + intervalDays * 86_400_000;
  }

  return {
    ...card,
    updatedAt: now,
    srs: { dueAt, intervalDays, ease, reps, lapses },
  };
}

export function getDueFlashcards(deck: FlashcardDeck, now = Date.now()): Flashcard[] {
  return deck.cards.filter((c) => (c.srs?.dueAt ?? 0) <= now);
}

export function formatSrsInterval(days: number): string {
  if (days <= 0) return '10 min';
  if (days < 14) return `${days} j`;
  if (days < 30) return `${Math.round(days / 7)} sem.`;
  return `${Math.round(days / 30)} mois`;
}

export function normalizeFlashcardDeck(raw: unknown): FlashcardDeck | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : makeId('deck');
  const title = typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : 'Paquet sans titre';
  const matiere = typeof obj.matiere === 'string' && obj.matiere.trim() ? obj.matiere.trim() : 'maths';
  const rawCards = Array.isArray(obj.cards) ? obj.cards : [];
  const cards: Flashcard[] = [];
  for (const c of rawCards) {
    if (!c || typeof c !== 'object') continue;
    const co = c as Record<string, unknown>;
    const recto = typeof co.recto === 'string' ? co.recto : typeof co.front === 'string' ? co.front : '';
    const verso = typeof co.verso === 'string' ? co.verso : typeof co.back === 'string' ? co.back : '';
    if (!recto.trim() && !verso.trim()) continue;
    const kindRaw = typeof co.kind === 'string' ? co.kind : 'libre';
    const kind: FlashcardKind = (FLASHCARD_KINDS as readonly string[]).includes(kindRaw) ? (kindRaw as FlashcardKind) : 'libre';
    const tags = Array.isArray(co.tags)
      ? co.tags.filter((t): t is string => typeof t === 'string' && Boolean(t.trim())).map((t) => t.trim())
      : [];
    const srs = normalizeSrs(co.srs);
    cards.push({
      id: typeof co.id === 'string' && co.id.trim() ? co.id.trim() : makeId('card'),
      recto,
      verso,
      kind,
      tags,
      updatedAt: typeof co.updatedAt === 'number' && Number.isFinite(co.updatedAt) ? co.updatedAt : Date.now(),
      ...(srs ? { srs } : {}),
    });
  }
  return {
    id,
    title,
    matiere,
    niveau: typeof obj.niveau === 'string' && obj.niveau.trim() ? obj.niveau.trim() : undefined,
    tagPrefix: typeof obj.tagPrefix === 'string' && obj.tagPrefix.trim() ? obj.tagPrefix.trim() : undefined,
    sourceLabel: typeof obj.sourceLabel === 'string' && obj.sourceLabel.trim() ? obj.sourceLabel.trim() : undefined,
    cards,
    updatedAt: typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : Date.now(),
  };
}

export type DeckSyncHooks = {
  onSave?: (deck: FlashcardDeck) => void;
  onDelete?: (deckId: string) => void;
};

let deckSyncHooks: DeckSyncHooks = {};
let suppressDeckSyncHooks = 0;

export function setDeckSyncHooks(hooks: DeckSyncHooks): void {
  deckSyncHooks = hooks;
}

export async function runWithoutDeckSyncHooks<T>(fn: () => Promise<T>): Promise<T> {
  suppressDeckSyncHooks++;
  try {
    return await fn();
  } finally {
    suppressDeckSyncHooks--;
  }
}

export async function loadFlashcardDecks(db: Db): Promise<FlashcardDeck[]> {
  try {
    const raw = await db.get(ANKI_DECKS_KV_KEY);
    if (!Array.isArray(raw)) return [];
    return raw
      .map(normalizeFlashcardDeck)
      .filter((d): d is FlashcardDeck => d !== null)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function saveFlashcardDecks(db: Db, decks: FlashcardDeck[]): Promise<void> {
  await db.put(ANKI_DECKS_KV_KEY, decks);
}

export async function upsertFlashcardDeck(db: Db, deck: FlashcardDeck): Promise<FlashcardDeck[]> {
  const existing = await loadFlashcardDecks(db);
  const nextDeck: FlashcardDeck = { ...deck, updatedAt: Date.now() };
  const next = [nextDeck, ...existing.filter((d) => d.id !== nextDeck.id)];
  await saveFlashcardDecks(db, next);
  if (suppressDeckSyncHooks === 0) deckSyncHooks.onSave?.(nextDeck);
  return next;
}

export async function deleteFlashcardDeck(db: Db, deckId: string): Promise<FlashcardDeck[]> {
  const existing = await loadFlashcardDecks(db);
  const next = existing.filter((d) => d.id !== deckId);
  await saveFlashcardDecks(db, next);
  if (suppressDeckSyncHooks === 0) deckSyncHooks.onDelete?.(deckId);
  return next;
}

/**
 * Convertit le LaTeX `$...$` / `$$...$$` en notation MathJax native d'Anki (`\(...\)` / `\[...\]`),
 * tout en préservant les dollars échappés `\$`.
 */
export function formatAnkiMath(text: string): string {
  const input = text.trim();
  if (!input) return '';
  let out = '';
  let i = 0;
  while (i < input.length) {
    if (input[i] === '\\' && input[i + 1] === '$') {
      out += '$';
      i += 2;
      continue;
    }
    if (input.startsWith('$$', i)) {
      const end = input.indexOf('$$', i + 2);
      if (end > i + 2) {
        const expr = input.slice(i + 2, end).trim();
        out += `\\[${expr}\\]`;
        i = end + 2;
        continue;
      }
    }
    if (input[i] === '$') {
      let j = i + 1;
      while (j < input.length && input[j] !== '\n') {
        if (input[j] === '$' && input[j - 1] !== '\\') break;
        j++;
      }
      if (j < input.length && input[j] === '$' && j > i + 1) {
        const expr = input.slice(i + 1, j).trim();
        out += `\\(${expr}\\)`;
        i = j + 1;
        continue;
      }
    }
    out += input[i];
    i++;
  }
  return out;
}

/** Convertit la notation MathJax d'Anki (`\(...\)` / `\[...\]`) en `$...$` / `$$...$$` pour KaTeX dans Séquentia. */
export function parseAnkiMathToMarkdown(text: string): string {
  return text
    .replace(/\\\[([\s\S]*?)\\\]/g, (_, expr: string) => `$$${expr.trim()}$$`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_, expr: string) => `$${expr.trim()}$`)
    .replace(/<br\s*\/?>/gi, '\n')
    .trim();
}

function escapeAnkiHtmlField(raw: string): string {
  const mathConverted = formatAnkiMath(raw);
  const escaped = mathConverted
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  // Markdown gras / italique légers -> HTML simple compris par Anki
  return escaped
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>')
    .replace(/\t/g, '    ')
    .replace(/\r?\n/g, '<br>');
}

function unescapeAnkiField(raw: string): string {
  const unquoted = raw.replace(/^"(.*)"$/, '$1').replace(/""/g, '"');
  const htmlDecoded = unquoted
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:b|strong)>/gi, '**')
    .replace(/<\/?(?:i|em)>/gi, '*')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
  return parseAnkiMathToMarkdown(htmlDecoded);
}

/**
 * Exporte un paquet au format texte TSV compatible import direct Anki (Desktop / iOS / Android).
 * Utilise les en-têtes modernes `#separator:tab`, `#html:true` et `#tags column:3`.
 */
export function exportDeckToAnkiTsv(
  deck: FlashcardDeck,
  opts?: { includeHeader?: boolean; includeDeckHeader?: boolean },
): string {
  const includeHeader = opts?.includeHeader ?? true;
  const includeDeckHeader = opts?.includeDeckHeader ?? true;
  const lines: string[] = [];

  if (includeHeader) {
    lines.push('#separator:tab');
    lines.push('#html:true');
    if (includeDeckHeader && deck.title.trim()) {
      lines.push(`#deck:${deck.title.replace(/[\r\n\t]+/g, ' ').trim()}`);
    }
    lines.push('#tags column:3');
  }

  for (const card of deck.cards) {
    if (!card.recto.trim() && !card.verso.trim()) continue;
    const tagSet = new Set<string>();
    if (deck.tagPrefix?.trim()) tagSet.add(deck.tagPrefix.trim().replace(/\s+/g, '_'));
    tagSet.add(FLASHCARD_KIND_META[card.kind].tag);
    for (const t of card.tags) {
      const clean = t.trim().replace(/\s+/g, '_');
      if (clean) tagSet.add(clean);
    }
    const recto = escapeAnkiHtmlField(card.recto);
    const verso = escapeAnkiHtmlField(card.verso);
    lines.push(`${recto}\t${verso}\t${[...tagSet].join(' ')}`);
  }

  return `${lines.join('\n')}\n`;
}

/** Importe un texte TSV/CSV/`;` exporté depuis Anki ou rédigé en paires Recto/Verso. */
export function parseAnkiImportText(raw: string): { cards: Flashcard[]; skipped: number; detectedDeckTitle?: string } {
  const lines = raw.replace(/^\uFEFF/, '').split(/\r?\n/);
  let sep: string | null = null;
  let detectedDeckTitle: string | undefined;
  const contentLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('#')) {
      const sepMatch = trimmed.match(/^#separator:\s*(.+)$/i);
      if (sepMatch) {
        const val = sepMatch[1].trim().toLowerCase();
        if (val === 'tab') sep = '\t';
        else if (val === 'semicolon') sep = ';';
        else if (val === 'comma') sep = ',';
        else if (val.length === 1) sep = val;
      }
      const deckMatch = trimmed.match(/^#deck:\s*(.+)$/i);
      if (deckMatch && deckMatch[1].trim()) detectedDeckTitle = deckMatch[1].trim();
      continue;
    }
    contentLines.push(line);
  }

  if (!sep) {
    if (contentLines.some((l) => l.includes('\t'))) sep = '\t';
    else if (contentLines.some((l) => l.includes(';'))) sep = ';';
    else sep = ',';
  }

  const cards: Flashcard[] = [];
  let skipped = 0;
  for (const line of contentLines) {
    const cols = splitLineRespectingQuotes(line, sep);
    if (cols.length < 2) {
      skipped++;
      continue;
    }
    const recto = unescapeAnkiField(cols[0]);
    const verso = unescapeAnkiField(cols[1]);
    if (!recto && !verso) {
      skipped++;
      continue;
    }
    const tags = cols[2]
      ? cols[2]
          .replace(/^"(.*)"$/, '$1')
          .split(/\s+/)
          .map((t) => t.trim())
          .filter(Boolean)
      : [];
    cards.push(createEmptyCard({ recto, verso, tags, kind: inferKindFromTags(tags) }));
  }

  return { cards, skipped, ...(detectedDeckTitle ? { detectedDeckTitle } : {}) };
}

function splitLineRespectingQuotes(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (ch === sep && !inQuotes) {
      out.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out;
}

function inferKindFromTags(tags: string[]): FlashcardKind {
  const lower = tags.map((t) => t.toLowerCase());
  for (const k of FLASHCARD_KINDS) {
    if (lower.includes(FLASHCARD_KIND_META[k].tag)) return k;
  }
  return 'libre';
}

function mapCalloutLabelToKind(rawLabel: string): FlashcardKind | null {
  const n = rawLabel.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/definition/.test(n)) return 'definition';
  if (/theoreme|proposition|lemme|corollaire|propriete/.test(n)) return 'theoreme';
  if (/formule|formulaire/.test(n)) return 'formule';
  if (/methode/.test(n)) return 'methode';
  if (/piege|attention|erreur/.test(n)) return 'piege';
  if (/question/.test(n)) return 'question';
  return null;
}

/**
 * Extrait automatiquement des flashcards Recto/Verso depuis un cours Markdown (0 token IA).
 * Repère les encadrés `> **Définition/Théorème/Méthode/Piège...**`, les démonstrations rattachées et les `:::masque`.
 */
export function extractFlashcardsFromCours(
  md: string,
  opts?: { chapitre?: string },
): Flashcard[] {
  const cards: Flashcard[] = [];
  const lines = md.replace(/\r?\n/g, '\n').split('\n');
  const chapterTag = opts?.chapitre?.trim() ? slugify(opts.chapitre).replace(/-/g, '_') : '';

  let i = 0;
  while (i < lines.length) {
    const trimmed = lines[i].trim();

    // Bloc :::masque Titre ... :::
    const maskStart = trimmed.match(/^:::masque(?:\s+(.*))?$/i);
    if (maskStart) {
      const title = (maskStart[1] ?? '').trim() || 'Question de cours';
      const bodyLines: string[] = [];
      i++;
      while (i < lines.length && lines[i].trim() !== ':::') {
        bodyLines.push(lines[i]);
        i++;
      }
      const verso = bodyLines.join('\n').trim();
      if (verso) {
        cards.push(
          createEmptyCard({
            recto: title,
            verso,
            kind: 'question',
            tags: chapterTag ? [chapterTag] : [],
          }),
        );
      }
      i++;
      continue;
    }

    // Bloc citation > **Type (Nom).** Contenu
    if (trimmed.startsWith('>')) {
      const blockLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        blockLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      const joined = blockLines.join('\n').trim();
      const head = joined.match(/^\*\*([^*]+?)\.?\*\*\s*([\s\S]*)$/);
      if (head) {
        const label = head[1].replace(/[.:]\s*$/, '').trim();
        const kind = mapCalloutLabelToKind(label);
        const body = head[2].trim();

        // Si le bloc suivant est une démonstration / réponse, l'attache comme Verso
        let nextProof = '';
        let peek = i;
        while (peek < lines.length && !lines[peek].trim()) peek++;
        if (peek < lines.length && lines[peek].trim().startsWith('>')) {
          const proofLines: string[] = [];
          let pIdx = peek;
          while (pIdx < lines.length && lines[pIdx].trim().startsWith('>')) {
            proofLines.push(lines[pIdx].trim().replace(/^>\s?/, ''));
            pIdx++;
          }
          const proofJoined = proofLines.join('\n').trim();
          const pm = proofJoined.match(/^\*\*(?:D[eé]monstration|Preuve|R[eé]ponse|Corrig[eé])[^*]*\*\*\s*([\s\S]*)$/i);
          if (pm && pm[1].trim()) {
            nextProof = pm[1].trim();
            i = pIdx;
          }
        }

        if (kind && body) {
          if (nextProof) {
            cards.push(
              createEmptyCard({
                recto: `**${label}.**\n${body}`,
                verso: nextProof,
                kind,
                tags: chapterTag ? [chapterTag] : [],
              }),
            );
          } else {
            const promptPrefix =
              kind === 'definition'
                ? 'Donner la définition :'
                : kind === 'theoreme'
                  ? 'Énoncer précisément :'
                  : kind === 'methode'
                    ? 'Quelle est la méthode ?'
                    : kind === 'piege'
                      ? 'Quel piège éviter ?'
                      : kind === 'formule'
                        ? 'Rappeler la formule :'
                        : '';
            const cleanRecto = promptPrefix ? `${promptPrefix} **${label}**` : `**${label}**`;
            cards.push(
              createEmptyCard({
                recto: cleanRecto,
                verso: body,
                kind,
                tags: chapterTag ? [chapterTag] : [],
              }),
            );
          }
        }
      }
      continue;
    }

    i++;
  }

  return cards;
}

/** Extrait des flashcards Recto/Verso depuis une Fiche JSON structurée (0 token IA). */
export function extractFlashcardsFromFiche(fiche: Fiche): Flashcard[] {
  const cards: Flashcard[] = [];
  const chapTag = slugify(fiche.meta.chapitre || fiche.meta.titre || '').replace(/-/g, '_');
  const tags = chapTag ? [chapTag] : [];

  for (const page of fiche.pages ?? []) {
    for (const block of page.blocks ?? []) {
      const b = block as Record<string, unknown>;
      const t = typeof b.type === 'string' ? b.type : '';
      if (t === 'definition' && typeof b.texte === 'string') {
        cards.push(
          createEmptyCard({
            recto: `Définition : **${typeof b.titre === 'string' && b.titre ? b.titre : fiche.meta.titre}**`,
            verso: b.texte,
            kind: 'definition',
            tags,
          }),
        );
      } else if (t === 'theoreme' && typeof b.enonce === 'string') {
        cards.push(
          createEmptyCard({
            recto: `Énoncer le théorème : **${typeof b.titre === 'string' && b.titre ? b.titre : fiche.meta.titre}**`,
            verso: b.enonce,
            kind: 'theoreme',
            tags,
          }),
        );
      } else if (t === 'formule' && typeof b.latex === 'string') {
        cards.push(
          createEmptyCard({
            recto: typeof b.titre === 'string' && b.titre ? `Formule : **${b.titre}**` : 'Formule à connaître',
            verso: `$$${b.latex}$$${typeof b.commentaire === 'string' && b.commentaire ? `\n${b.commentaire}` : ''}`,
            kind: 'formule',
            tags,
          }),
        );
      } else if (t === 'question_cours' && typeof b.question === 'string' && typeof b.reponse === 'string') {
        cards.push(
          createEmptyCard({
            recto: b.question,
            verso: b.reponse,
            kind: 'question',
            tags,
          }),
        );
      } else if (t === 'contre_exemple' && typeof b.propriete === 'string' && typeof b.exemple === 'string') {
        cards.push(
          createEmptyCard({
            recto: `Contre-exemple à : **${b.propriete}**`,
            verso: b.exemple,
            kind: 'piege',
            tags,
          }),
        );
      } else if (t === 'methode' && Array.isArray(b.etapes)) {
        const steps = b.etapes.filter((s): s is string => typeof s === 'string' && Boolean(s.trim()));
        if (steps.length) {
          cards.push(
            createEmptyCard({
              recto: `Méthode : **${typeof b.titre === 'string' && b.titre ? b.titre : fiche.meta.titre}**`,
              verso: steps.map((s, idx) => `${idx + 1}. ${s}`).join('\n'),
              kind: 'methode',
              tags,
            }),
          );
        }
      } else if (t === 'formulaire' && Array.isArray(b.lignes)) {
        for (const row of b.lignes) {
          const r = row as { label?: string; latex?: string };
          if (typeof r?.label === 'string' && typeof r?.latex === 'string' && r.latex.trim()) {
            cards.push(
              createEmptyCard({
                recto: `Formule : **${r.label}**`,
                verso: `$$${r.latex}$$`,
                kind: 'formule',
                tags,
              }),
            );
          }
        }
      } else if (t === 'piege' && typeof b.texte === 'string') {
        cards.push(
          createEmptyCard({
            recto: `Piège à éviter : **${typeof b.titre === 'string' && b.titre ? b.titre : fiche.meta.chapitre}**`,
            verso: b.texte,
            kind: 'piege',
            tags,
          }),
        );
      }
    }
  }

  return cards;
}
