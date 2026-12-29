import MiniSearch from 'minisearch';
import type { CorpusMap } from '../storage/corpus';
import { itemDisplayTitle, type LibraryItem } from './index';

export type SnippetPart = {
  text: string;
  hit: boolean;
};

export type LibrarySearchIndex = {
  engine: MiniSearch<{ id: string; title: string; slug: string; chapitre: string; matiere: string; body: string }>;
  bodies: Map<string, string>;
  normalizedBodies: Map<string, string>;
  chapitres: Map<string, string>;
  byPath: Map<string, LibraryItem>;
};

const FENCED_NON_TEXT_RE = /```(?:svg|graphe|circuit|json)\b[\s\S]*?```/gi;
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;
const FRONTMATTER_RE = /^---\s*\n[\s\S]*?\n---\s*(?:\n|$)/;

/** Normalise une chaîne pour une recherche insensible à la casse et aux accents français. */
export function normalizeSearchText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘]/g, "'");
}

function collectJsonStrings(value: unknown, out: string[]): void {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed) out.push(trimmed);
    return;
  }
  if (Array.isArray(value)) {
    for (const v of value) collectJsonStrings(v, out);
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === 'schema_version' || k === 'id' || k === 'type' || k === 'statut' || k === 'format' || k === 'exemple') continue;
      if (k === 'graphe' || k === 'circuit' || k === 'svg') continue;
      collectJsonStrings(v, out);
    }
  }
}

/** Extrait un texte propre et indexable depuis un cours Markdown ou une fiche JSON. */
export function extractSearchableBody(item: LibraryItem, rawContent: string): string {
  if (!rawContent) return '';
  if (item.kind === 'fiche') {
    try {
      const parsed: unknown = JSON.parse(rawContent);
      const parts: string[] = [];
      collectJsonStrings(parsed, parts);
      return parts.join(' ').replace(/\s+/g, ' ').trim();
    } catch {
      return rawContent.replace(/\s+/g, ' ').trim();
    }
  }
  return rawContent
    .replace(FRONTMATTER_RE, '')
    .replace(HTML_COMMENT_RE, ' ')
    .replace(FENCED_NON_TEXT_RE, ' ')
    .replace(/^[#>*-]+\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeSearch(str: string): string[] {
  return str
    .split(/[\s,;:!?()[\]{}"'«»/|+=<>~]+/)
    .map((t) => t.replace(/^\\+/, ''))
    .filter((t) => t.length >= 2);
}

function extractChapitre(item: LibraryItem, rawContent: string): string {
  if (!rawContent) return '';
  if (item.kind === 'fiche') {
    try {
      const parsed = JSON.parse(rawContent) as { meta?: { chapitre?: unknown; theme?: unknown } };
      const c = parsed.meta?.chapitre ?? parsed.meta?.theme;
      return typeof c === 'string' ? c.trim() : '';
    } catch {
      return '';
    }
  }
  const fm = rawContent.match(FRONTMATTER_RE);
  if (!fm) return '';
  const line = fm[0].match(/^(?:chapitre|chapter|theme)\s*:\s*(.+)$/im);
  return line ? line[1].trim().replace(/^["']|["']$/g, '') : '';
}

/** Construit un index MiniSearch en mémoire à partir des documents et du contenu local IndexedDB. */
export function buildLibrarySearchIndex(items: LibraryItem[], corpusMap: CorpusMap): LibrarySearchIndex {
  const engine = new MiniSearch<{ id: string; title: string; slug: string; chapitre: string; matiere: string; body: string }>({
    fields: ['title', 'slug', 'chapitre', 'matiere', 'body'],
    storeFields: ['id'],
    tokenize: tokenizeSearch,
    processTerm: (term) => normalizeSearchText(term) || null,
  });

  const bodies = new Map<string, string>();
  const normalizedBodies = new Map<string, string>();
  const chapitres = new Map<string, string>();
  const byPath = new Map<string, LibraryItem>();
  const docs: { id: string; title: string; slug: string; chapitre: string; matiere: string; body: string }[] = [];

  for (const item of items) {
    const raw = corpusMap[item.path]?.content ?? '';
    const body = extractSearchableBody(item, raw);
    const chapitre = extractChapitre(item, raw);
    const title = itemDisplayTitle(item);
    bodies.set(item.path, body);
    normalizedBodies.set(item.path, normalizeSearchText(body));
    chapitres.set(item.path, chapitre);
    byPath.set(item.path, item);
    docs.push({
      id: item.path,
      title,
      slug: item.slug.replace(/[-_]+/g, ' '),
      chapitre,
      matiere: item.matiere,
      body,
    });
  }

  engine.addAll(docs);
  return { engine, bodies, normalizedBodies, chapitres, byPath };
}

/** Construit un extrait sûr (segments React `<mark>`) centré autour de la première correspondance. */
export function buildSearchSnippet(
  body: string,
  query: string,
  maxLen = 104,
): SnippetPart[] | null {
  if (!body || !query.trim()) return null;
  const normBody = normalizeSearchText(body);
  const normQuery = normalizeSearchText(query.trim());
  const rawTerms = tokenizeSearch(normQuery).filter((t) => t.length >= 2);
  const needles = normQuery.length >= 2 ? [normQuery, ...rawTerms] : rawTerms;
  if (!needles.length) return null;

  let firstIdx = -1;
  let firstLen = 0;
  for (const needle of needles) {
    const idx = normBody.indexOf(needle);
    if (idx !== -1) {
      firstIdx = idx;
      firstLen = needle.length;
      break;
    }
  }
  if (firstIdx === -1) return null;

  const half = Math.max(20, Math.floor((maxLen - firstLen) / 2));
  let start = Math.max(0, firstIdx - half);
  let end = Math.min(body.length, firstIdx + firstLen + half);

  if (start > 0) {
    const nextSpace = body.indexOf(' ', start);
    if (nextSpace !== -1 && nextSpace < firstIdx) start = nextSpace + 1;
  }
  if (end < body.length) {
    const prevSpace = body.lastIndexOf(' ', end);
    if (prevSpace > firstIdx + firstLen) end = prevSpace;
  }

  const slice = body.slice(start, end);
  const normSlice = normalizeSearchText(slice);
  const matchTerms = [...new Set(needles)].sort((a, b) => b.length - a.length);
  const ranges: { s: number; e: number }[] = [];

  for (const term of matchTerms) {
    let from = 0;
    while (from < normSlice.length) {
      const idx = normSlice.indexOf(term, from);
      if (idx === -1) break;
      const e = idx + term.length;
      if (!ranges.some((r) => idx < r.e && e > r.s)) {
        ranges.push({ s: idx, e });
      }
      from = e;
    }
  }

  if (!ranges.length) return null;
  ranges.sort((a, b) => a.s - b.s);

  const parts: SnippetPart[] = [];
  if (start > 0) parts.push({ text: '…', hit: false });
  let cursor = 0;
  for (const r of ranges) {
    if (r.s > cursor) parts.push({ text: slice.slice(cursor, r.s), hit: false });
    parts.push({ text: slice.slice(r.s, r.e), hit: true });
    cursor = r.e;
  }
  if (cursor < slice.length) parts.push({ text: slice.slice(cursor), hit: false });
  if (end < body.length) parts.push({ text: '…', hit: false });
  return parts;
}

/**
 * Recherche plein texte tolérante aux fautes/accents + correspondance exacte sur formules LaTeX.
 * Retourne les documents classés par pertinence et les extraits surlignés correspondants.
 */
export function searchLibraryIndex(
  index: LibrarySearchIndex,
  query: string,
): { items: LibraryItem[]; snippets: Map<string, SnippetPart[]> } {
  const q = query.trim();
  if (!q) {
    return { items: [...index.byPath.values()], snippets: new Map() };
  }

  const normQ = normalizeSearchText(q);
  const seen = new Set<string>();
  const ranked: LibraryItem[] = [];
  const snippets = new Map<string, SnippetPart[]>();

  const pushHit = (path: string) => {
    if (seen.has(path)) return;
    const item = index.byPath.get(path);
    if (!item) return;
    seen.add(path);
    ranked.push(item);
    const body = index.bodies.get(path) ?? '';
    const snippet = buildSearchSnippet(body, q);
    if (snippet) snippets.set(path, snippet);
  };

  const results = index.engine.search(q, {
    prefix: true,
    fuzzy: 0.2,
    boost: { title: 4, chapitre: 3, slug: 2.5, matiere: 2, body: 1 },
    combineWith: 'AND',
  });
  for (const r of results) pushHit(String(r.id));

  // Filet de sécurité pour les expressions mathématiques/LaTeX exactes (ex. x^3, f(x), \mathbb{R})
  if (normQ.length >= 2) {
    for (const [path, item] of index.byPath.entries()) {
      if (seen.has(path)) continue;
      const chap = index.chapitres.get(path) ?? '';
      const metaHay = normalizeSearchText(`${itemDisplayTitle(item)} ${chap} ${item.matiere} ${item.slug}`);
      const bodyHay = index.normalizedBodies.get(path) ?? '';
      if (metaHay.includes(normQ) || bodyHay.includes(normQ)) {
        pushHit(path);
      }
    }
  }

  return { items: ranked, snippets };
}
