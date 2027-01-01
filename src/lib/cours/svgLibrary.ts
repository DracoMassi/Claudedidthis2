/**
 * Bibliothèque locale d'apprentissage SVG (sans modèle déterministe figé).
 * Mémorise au fil de l'usage les schémas validés par l'étudiant (exemples de style/proportions)
 * et les schémas refusés ou régénérés (motifs + défauts QA détectés automatiquement),
 * puis injecte dynamiquement les entrées les plus pertinentes dans les prompts Gemini.
 */

export type SvgFeedbackKind = 'approved' | 'rejected';

export type SvgLibraryEntry = {
  id: string;
  kind: SvgFeedbackKind;
  label: string;
  discipline: string;
  reason?: string;
  svg?: string;
  issues?: string[];
  updatedAt: number;
  count: number;
};

export type SvgFeedbackInput = {
  kind: SvgFeedbackKind;
  label: string;
  discipline?: string;
  reason?: string;
  svg?: string;
  issues?: string[];
  now?: number;
};

export type SvgLibraryQuery = {
  description?: string;
  discipline?: string;
  maxApproved?: number;
  maxRejected?: number;
};

export const SVG_LIBRARY_STORAGE_KEY = 'sequentia.svgLibrary';
const MAX_ENTRIES = 24;
const MAX_APPROVED_SVG_CHARS = 4200;

const STOP_WORDS = new Set([
  'le', 'la', 'les', 'un', 'une', 'des', 'du', 'de', 'd', 'l',
  'et', 'ou', 'en', 'au', 'aux', 'par', 'pour', 'sur', 'sous', 'dans',
  'avec', 'sans', 'entre', 'vers', 'chez', 'est', 'sont', 'schema', 'figure',
  'graphe', 'diagramme', 'illustration', 'vectorielle', 'cours', 'dun', 'dune',
]);

function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokenize(s: string): string[] {
  return normalizeText(s)
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

function compactSvgSnippet(svg: string | undefined): string | undefined {
  if (!svg) return undefined;
  const trimmed = svg.replace(/\s*\n\s*/g, '\n').trim();
  if (!trimmed.startsWith('<svg') || trimmed.length > MAX_APPROVED_SVG_CHARS) return undefined;
  return trimmed;
}

function normalizeDiscipline(raw?: string): string {
  const s = normalizeText(raw || '');
  if (!s) return 'auto';
  if (/\bsii?\b|ingenieur|meca|cinemat/.test(s)) return 'si';
  if (/chimie/.test(s)) return 'chimie';
  if (/physique|optique|cristal/.test(s)) return 'physique';
  if (/math/.test(s)) return 'maths';
  return 'auto';
}

function makeId(kind: SvgFeedbackKind, labelNorm: string): string {
  const slug = labelNorm.slice(0, 32).replace(/\s+/g, '-') || 'schema';
  return `${kind}:${slug}`;
}

function uniqueStrings(list: string[] | undefined, max = 6): string[] | undefined {
  if (!list?.length) return undefined;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const clean = item.replace(/\s+/g, ' ').trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean.slice(0, 140));
    if (out.length >= max) break;
  }
  return out.length ? out : undefined;
}

function pruneEntries(entries: SvgLibraryEntry[]): SvgLibraryEntry[] {
  if (entries.length <= MAX_ENTRIES) return entries;
  // Conserve prioritairement les exemples validés avec SVG et les refus répétés/récents
  const score = (e: SvgLibraryEntry) =>
    (e.kind === 'approved' && e.svg ? 2000 : 0) +
    Math.min(e.count, 5) * 120 +
    e.updatedAt / 1e10;
  return [...entries].sort((a, b) => score(b) - score(a)).slice(0, MAX_ENTRIES);
}

/**
 * Enregistre un retour (validé ou refusé) dans la liste de façon pure et idempotente.
 * Fusionne les doublons ayant la même étiquette normalisée et le même verdict.
 */
export function recordSvgFeedback(
  entries: SvgLibraryEntry[],
  input: SvgFeedbackInput,
): SvgLibraryEntry[] {
  const rawLabel = input.label.replace(/\s+/g, ' ').trim().slice(0, 120) || 'Schéma scientifique';
  const labelNorm = normalizeText(rawLabel) || 'schema scientifique';
  const id = makeId(input.kind, labelNorm);
  const discipline = normalizeDiscipline(input.discipline);
  const reason = input.reason?.replace(/\s+/g, ' ').trim().slice(0, 220) || undefined;
  const svg = input.kind === 'approved' ? compactSvgSnippet(input.svg) : undefined;
  const issues = uniqueStrings(input.issues);
  const now = input.now ?? Date.now();

  const existing = entries.find((e) => e.id === id);
  const rest = entries.filter((e) => e.id !== id);
  if (existing) {
    const updated: SvgLibraryEntry = {
      ...existing,
      label: rawLabel,
      discipline: discipline !== 'auto' ? discipline : existing.discipline,
      reason: reason ?? existing.reason,
      svg: svg ?? existing.svg,
      issues: uniqueStrings([...(existing.issues ?? []), ...(issues ?? [])]),
      updatedAt: now,
      count: existing.count + 1,
    };
    return pruneEntries([updated, ...rest]);
  }

  const next: SvgLibraryEntry = {
    id,
    kind: input.kind,
    label: rawLabel,
    discipline,
    ...(reason ? { reason } : {}),
    ...(svg ? { svg } : {}),
    ...(issues ? { issues } : {}),
    updatedAt: now,
    count: 1,
  };
  return pruneEntries([next, ...rest]);
}

export function removeSvgLibraryEntry(entries: SvgLibraryEntry[], id: string): SvgLibraryEntry[] {
  return entries.filter((e) => e.id !== id);
}

/**
 * Sélectionne les exemples validés et les refus les plus pertinents pour un nouveau schéma.
 */
export function selectRelevantSvgExamples(
  entries: SvgLibraryEntry[],
  query: SvgLibraryQuery,
): { approved: SvgLibraryEntry[]; rejected: SvgLibraryEntry[] } {
  const maxApproved = query.maxApproved ?? 2;
  const maxRejected = query.maxRejected ?? 4;
  if (!entries.length) return { approved: [], rejected: [] };

  const qNorm = normalizeText(query.description || '');
  const qTokens = new Set(tokenize(query.description || ''));
  const qDisc = normalizeDiscipline(query.discipline);

  const rank = (e: SvgLibraryEntry): number => {
    let s = 0;
    const eNorm = normalizeText(e.label);
    if (qNorm && eNorm && (qNorm === eNorm || qNorm.includes(eNorm) || eNorm.includes(qNorm))) {
      s += 12;
    }
    if (qTokens.size > 0) {
      let overlap = 0;
      for (const tok of tokenize(e.label)) {
        if (qTokens.has(tok)) overlap++;
      }
      s += overlap * 4;
    }
    if (qDisc !== 'auto' && e.discipline === qDisc) {
      s += 3;
    } else if (qDisc !== 'auto' && e.discipline !== 'auto' && e.discipline !== qDisc) {
      s -= 1;
    }
    s += Math.min(e.count, 5) * 0.6;
    return s;
  };

  const approved = entries
    .filter((e) => e.kind === 'approved' && Boolean(e.svg))
    .map((e) => ({ e, score: rank(e) }))
    .filter(({ score }) => (qNorm ? score >= 2 : true))
    .sort((a, b) => b.score - a.score || b.e.updatedAt - a.e.updatedAt)
    .slice(0, maxApproved)
    .map(({ e }) => e);

  const rejected = entries
    .filter((e) => e.kind === 'rejected' && Boolean(e.reason || e.issues?.length))
    .map((e) => ({ e, score: rank(e) }))
    .filter(({ score }) => score >= 0)
    .sort((a, b) => b.score - a.score || b.e.updatedAt - a.e.updatedAt)
    .slice(0, maxRejected)
    .map(({ e }) => e);

  return { approved, rejected };
}

/**
 * Formate un bloc concis à injecter dans les prompts Gemini afin que l'IA tienne compte
 * de la bibliothèque de références et des erreurs refusées par l'étudiant.
 */
export function formatSvgLibraryPromptHint(
  entries: SvgLibraryEntry[],
  query: SvgLibraryQuery,
): string {
  const { approved, rejected } = selectRelevantSvgExamples(entries, query);
  if (!approved.length && !rejected.length) return '';

  const blocks: string[] = ['=== BIBLIOTHÈQUE PERSONNELLE DE L’ÉTUDIANT (APPRENTISSAGE SVG) ==='];

  if (rejected.length > 0) {
    blocks.push('Erreurs déjà refusées par l’étudiant (à ÉVITER impérativement) :');
    for (const r of rejected) {
      const details = [r.reason, ...(r.issues ?? [])].filter(Boolean).join(' ; ');
      const freq = r.count > 1 ? ` (×${r.count})` : '';
      blocks.push(`- « ${r.label} »${freq} : ${details}`);
    }
  }

  if (approved.length > 0) {
    blocks.push('Exemples SVG déjà validés (reprends ce niveau de propreté, de proportions et de lisibilité sans copier le sujet) :');
    for (const a of approved) {
      blocks.push(`Exemple validé — « ${a.label} » :\n\`\`\`svg\n${a.svg}\n\`\`\``);
    }
  }

  return blocks.join('\n');
}

// ─────────────────────────────────────────────────────────────────────────────
// Persistance locale (localStorage) — zéro coût serveur, vie privée préservée
// ─────────────────────────────────────────────────────────────────────────────

function hasStorage(): boolean {
  try {
    return typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function';
  } catch {
    return false;
  }
}

export function loadSvgLibrary(): SvgLibraryEntry[] {
  if (!hasStorage()) return [];
  try {
    const raw = localStorage.getItem(SVG_LIBRARY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e): e is SvgLibraryEntry =>
        Boolean(e && typeof e === 'object' && typeof e.id === 'string' && typeof e.label === 'string' && (e.kind === 'approved' || e.kind === 'rejected')),
    );
  } catch {
    return [];
  }
}

export function saveSvgLibrary(entries: SvgLibraryEntry[]): void {
  if (!hasStorage()) return;
  try {
    localStorage.setItem(SVG_LIBRARY_STORAGE_KEY, JSON.stringify(pruneEntries(entries)));
  } catch {
    /* quota localStorage plein : échec silencieux */
  }
}

export function addSvgFeedback(input: SvgFeedbackInput): SvgLibraryEntry[] {
  const next = recordSvgFeedback(loadSvgLibrary(), input);
  saveSvgLibrary(next);
  return next;
}

export function buildSvgLibraryPromptHint(query: SvgLibraryQuery): string {
  return formatSvgLibraryPromptHint(loadSvgLibrary(), query);
}
