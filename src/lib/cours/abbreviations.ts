import type { GlossaryEntry } from '../gemini/router';
import { getSettings, saveSettings } from '../storage/settings';

export type AbbreviationCandidate = {
  abbr: string;
  guess: string;
  context?: string;
};

const CANDIDATE_COMMENT_RE = /<!--\s*abbrev_candidates:\s*(\[[\s\S]*?\])\s*-->/gi;

function normalizeAbbr(abbr: string): string {
  return abbr.trim().replace(/\s+/g, ' ');
}

/** Charge le lexique d'abréviations confirmées depuis les réglages locaux. */
export function loadGlossary(): GlossaryEntry[] {
  const raw = getSettings().abbreviations;
  return Array.isArray(raw) ? raw.filter((e) => e && typeof e.abbr === 'string' && typeof e.expansion === 'string') : [];
}

export type AbbreviationSyncHooks = {
  onUpsert?: (entry: GlossaryEntry) => void;
  onDelete?: (abbr: string) => void;
};

let abbrSyncHooks: AbbreviationSyncHooks = {};
let suppressAbbrHooks = false;

/** Branche la synchronisation cloud (Firestore) sans créer de dépendance circulaire. */
export function setAbbreviationSyncHooks(hooks: AbbreviationSyncHooks): void {
  abbrSyncHooks = hooks;
}

/** Exécute une mise à jour locale du lexique sans redéclencher d'envoi cloud (lors d'un pull). */
export function runWithoutAbbreviationSyncHooks<T>(fn: () => T): T {
  const prev = suppressAbbrHooks;
  suppressAbbrHooks = true;
  try {
    return fn();
  } finally {
    suppressAbbrHooks = prev;
  }
}

/** Sauvegarde le lexique d'abréviations et notifie l'interface. */
export function saveGlossary(entries: GlossaryEntry[]): void {
  const cleaned: GlossaryEntry[] = [];
  const seen = new Set<string>();
  for (const e of entries) {
    const abbr = normalizeAbbr(e.abbr);
    const expansion = e.expansion.trim();
    if (!abbr || !expansion) continue;
    const key = abbr.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push({
      abbr,
      expansion,
      ...(e.context?.trim() ? { context: e.context.trim() } : {}),
      source: e.source ?? 'user',
      updatedAt: e.updatedAt ?? Date.now(),
    });
  }
  saveSettings({ abbreviations: cleaned });
  try {
    window.dispatchEvent(new Event('sequentia-settings-changed'));
    window.dispatchEvent(new Event('sequentia-abbr-changed'));
  } catch { /* environnement Node / test */ }
}

/** Ajoute ou met à jour une abréviation dans le lexique persistant. */
export function upsertGlossaryEntry(entry: GlossaryEntry): GlossaryEntry[] {
  const abbr = normalizeAbbr(entry.abbr);
  const expansion = entry.expansion.trim();
  if (!abbr || !expansion) return loadGlossary();
  const cur = loadGlossary();
  const key = abbr.toLowerCase();
  const saved: GlossaryEntry = {
    abbr,
    expansion,
    ...(entry.context?.trim() ? { context: entry.context.trim() } : {}),
    source: entry.source ?? 'user',
    updatedAt: Date.now(),
  };
  const next = cur.filter((e) => e.abbr.trim().toLowerCase() !== key);
  next.push(saved);
  next.sort((a, b) => a.abbr.localeCompare(b.abbr, 'fr'));
  saveGlossary(next);
  if (!suppressAbbrHooks) abbrSyncHooks.onUpsert?.(saved);
  return next;
}

/** Supprime une abréviation du lexique. */
export function removeGlossaryEntry(abbr: string): GlossaryEntry[] {
  const normalized = normalizeAbbr(abbr);
  const key = normalized.toLowerCase();
  const next = loadGlossary().filter((e) => e.abbr.trim().toLowerCase() !== key);
  saveGlossary(next);
  if (!suppressAbbrHooks && normalized) abbrSyncHooks.onDelete?.(normalized);
  return next;
}

/** Formate le lexique confirmé pour l'injecter dans un prompt de transcription ou de réparation. */
export function formatGlossaryForPrompt(entries: GlossaryEntry[]): string {
  if (!entries.length) return '';
  const lines = entries.map((e) =>
    e.context?.trim()
      ? `- « ${e.abbr} » = ${e.expansion} (contexte : ${e.context.trim()})`
      : `- « ${e.abbr} » = ${e.expansion}`,
  );
  return `=== LEXIQUE PERSONNEL D’ABRÉVIATIONS (APPRIS) ===\nDéveloppe systématiquement ces abréviations manuscrites dans le texte propre du cours :\n${lines.join('\n')}`;
}

/** Extrait les candidats d'abréviations proposés par Gemini (stockés dans un commentaire HTML invisible) et nettoie le Markdown. */
export function extractAbbreviationCandidates(
  md: string,
  existingGlossary: GlossaryEntry[] = loadGlossary(),
): { cleanMd: string; candidates: AbbreviationCandidate[] } {
  const known = new Set(existingGlossary.map((e) => e.abbr.trim().toLowerCase()));
  const found: AbbreviationCandidate[] = [];
  const seen = new Set<string>();

  const cleanMd = md.replace(CANDIDATE_COMMENT_RE, (_, jsonText: string) => {
    try {
      const parsed = JSON.parse(jsonText) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as Record<string, unknown>;
          const abbr = typeof rec.abbr === 'string' ? normalizeAbbr(rec.abbr) : '';
          const guess = typeof rec.guess === 'string' ? rec.guess.trim() : '';
          const context = typeof rec.context === 'string' ? rec.context.trim() : undefined;
          if (!abbr || !guess) continue;
          const key = abbr.toLowerCase();
          if (known.has(key) || seen.has(key)) continue;
          seen.add(key);
          found.push({ abbr, guess, ...(context ? { context } : {}) });
        }
      }
    } catch { /* JSON mal formé : on retire simplement le commentaire */ }
    return '';
  }).replace(/\n{3,}/g, '\n\n').trim();

  return { cleanMd, candidates: found };
}

/** Supprime uniquement les commentaires invisibles de candidats d'abréviations. */
export function stripAbbreviationComments(md: string): string {
  return md.replace(CANDIDATE_COMMENT_RE, '').replace(/\n{3,}/g, '\n\n').trim();
}

const PENDING_KEY = 'sequentia.abbrPending';
let pendingMemory: AbbreviationCandidate[] = [];

function readPending(): AbbreviationCandidate[] {
  try {
    const raw = JSON.parse(localStorage.getItem(PENDING_KEY) ?? '[]') as unknown;
    return Array.isArray(raw) ? (raw as AbbreviationCandidate[]) : [];
  } catch {
    return pendingMemory;
  }
}

function writePending(list: AbbreviationCandidate[]): void {
  pendingMemory = list;
  try { localStorage.setItem(PENDING_KEY, JSON.stringify(list)); } catch { /* noop */ }
  try { window.dispatchEvent(new Event('sequentia-abbr-changed')); } catch { /* noop */ }
}

export function loadPendingCandidates(): AbbreviationCandidate[] {
  const known = new Set(loadGlossary().map((e) => e.abbr.trim().toLowerCase()));
  return readPending().filter((c) => c && c.abbr && !known.has(c.abbr.trim().toLowerCase()));
}

export function queuePendingCandidates(candidates: AbbreviationCandidate[]): void {
  if (!candidates.length) return;
  const known = new Set(loadGlossary().map((e) => e.abbr.trim().toLowerCase()));
  const cur = readPending();
  const seen = new Set(cur.map((c) => c.abbr.trim().toLowerCase()));
  const next = [...cur];
  let added = false;
  for (const c of candidates) {
    const abbr = normalizeAbbr(c.abbr);
    const guess = c.guess.trim();
    if (!abbr || !guess) continue;
    const key = abbr.toLowerCase();
    if (known.has(key) || seen.has(key)) continue;
    seen.add(key);
    next.push({ abbr, guess, ...(c.context?.trim() ? { context: c.context.trim() } : {}) });
    added = true;
  }
  if (added) writePending(next.slice(-30));
}

export function dismissPendingCandidate(abbr: string): void {
  const key = normalizeAbbr(abbr).toLowerCase();
  writePending(readPending().filter((c) => c.abbr.trim().toLowerCase() !== key));
}

export function acceptPendingCandidate(candidate: AbbreviationCandidate, finalExpansion?: string): GlossaryEntry[] {
  const expansion = (finalExpansion ?? candidate.guess).trim();
  const updated = upsertGlossaryEntry({
    abbr: candidate.abbr,
    expansion,
    context: candidate.context,
    source: 'gemini',
  });
  dismissPendingCandidate(candidate.abbr);
  return updated;
}

export function clearPendingCandidates(): void {
  writePending([]);
}

