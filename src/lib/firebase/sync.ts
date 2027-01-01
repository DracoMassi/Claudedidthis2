import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { loadGlossary, runWithoutAbbreviationSyncHooks, saveGlossary } from '../cours/abbreviations';
import {
  loadFlashcardDecks,
  normalizeFlashcardDeck,
  runWithoutDeckSyncHooks,
  saveFlashcardDecks,
  type FlashcardDeck,
} from '../flashcards/deck';
import type { GlossaryEntry } from '../gemini/router';
import { sha256Text } from '../hash';
import { readLocalCorpus, writeLocalCorpus, type CorpusFile } from '../storage/corpus';
import { runWithoutDraftSyncHooks, type Db, type Draft } from '../storage/db';
import { getSettings, saveSettings, type Settings } from '../storage/settings';
import { getFirebaseAuth, getFirebaseDb, handleFirestoreError, OperationType } from './client';

export const MAX_SYNC_CONTENT_LEN = 850_000;
export const MAX_SYNC_ITEMS_QUERY = 200;
export const DRAFT_SYNC_PREFIX = 'drafts/';

export const ALLOWED_TASK_MODEL_KEYS = new Set([
  'lite_meta',
  'ocr_scan',
  'abbreviations',
  'fusion',
  'layout',
  'fiche_stem',
  'td_kholle',
  'deep_proof',
]);

export type CloudItemKind = 'fiche' | 'cours' | 'autre';

export type CloudCorpusItemDoc = {
  ownerId: string;
  path: string;
  kind: CloudItemKind;
  content: string;
  sha: string;
  clientUpdatedAt: number;
};

export function classifyItemKind(path: string): CloudItemKind {
  if (/^corpus\/json\/.+\.json$/.test(path)) return 'fiche';
  if (/^corpus\/cours\/.+\.md$/.test(path)) return 'cours';
  return 'autre';
}

export function draftPathForId(id: string): string {
  return `${DRAFT_SYNC_PREFIX}${encodeURIComponent(id)}.json`;
}

export function isDraftSyncPath(path: string): boolean {
  return path.startsWith(DRAFT_SYNC_PREFIX) && path.endsWith('.json');
}

export async function itemIdForPath(path: string): Promise<string> {
  const hash = await sha256Text(path);
  return `it_${hash.slice(0, 28)}`;
}

export type CloudAbbreviationDoc = {
  ownerId: string;
  abbr: string;
  expansion: string;
  context?: string;
  source?: 'user' | 'gemini';
  deleted: boolean;
  clientUpdatedAt: number;
};

export type CloudDeckDoc = {
  ownerId: string;
  deckId: string;
  content: string;
  clientUpdatedAt: number;
};

export type CloudTombstoneDoc = {
  ownerId: string;
  targetKind: 'item' | 'draft' | 'deck';
  targetKey: string;
  clientDeletedAt: number;
};

export async function abbreviationIdFor(abbr: string): Promise<string> {
  const hash = await sha256Text(abbr.trim().toLowerCase());
  return `ab_${hash.slice(0, 28)}`;
}

export async function deckDocIdFor(deckId: string): Promise<string> {
  const hash = await sha256Text(deckId.trim());
  return `dk_${hash.slice(0, 28)}`;
}

export async function tombstoneIdFor(kind: 'item' | 'draft' | 'deck', key: string): Promise<string> {
  const hash = await sha256Text(`${kind}:${key}`);
  return `tb_${hash.slice(0, 28)}`;
}

/** Fusion déterministe du lexique d'abréviations (last-write-wins par updatedAt avec support des tombstones deleted). */
export function mergeAbbreviationLists(
  local: GlossaryEntry[],
  remote: CloudAbbreviationDoc[],
): { merged: GlossaryEntry[]; toPush: GlossaryEntry[]; changedLocal: boolean } {
  const byKey = new Map<string, { entry?: GlossaryEntry; deleted: boolean; updatedAt: number; origin: 'local' | 'remote' }>();

  for (const l of local) {
    const abbr = l.abbr.trim().replace(/\s+/g, ' ');
    const expansion = l.expansion.trim();
    if (!abbr || !expansion) continue;
    const key = abbr.toLowerCase();
    byKey.set(key, {
      entry: {
        abbr,
        expansion,
        ...(l.context?.trim() ? { context: l.context.trim() } : {}),
        source: l.source === 'gemini' ? 'gemini' : 'user',
        updatedAt: Number.isFinite(l.updatedAt) ? Number(l.updatedAt) : 0,
      },
      deleted: false,
      updatedAt: Number.isFinite(l.updatedAt) ? Number(l.updatedAt) : 0,
      origin: 'local',
    });
  }

  let changedLocal = false;
  for (const r of remote) {
    if (!r || typeof r.abbr !== 'string' || !r.abbr.trim()) continue;
    const abbr = r.abbr.trim().replace(/\s+/g, ' ');
    const key = abbr.toLowerCase();
    const rTime = Number.isFinite(r.clientUpdatedAt) ? Number(r.clientUpdatedAt) : 0;
    const cur = byKey.get(key);
    if (!cur || rTime > cur.updatedAt) {
      if (r.deleted) {
        if (cur && !cur.deleted) changedLocal = true;
        byKey.set(key, { deleted: true, updatedAt: rTime, origin: 'remote' });
      } else if (typeof r.expansion === 'string' && r.expansion.trim()) {
        const nextEntry: GlossaryEntry = {
          abbr,
          expansion: r.expansion.trim(),
          ...(typeof r.context === 'string' && r.context.trim() ? { context: r.context.trim() } : {}),
          source: r.source === 'gemini' ? 'gemini' : 'user',
          updatedAt: rTime,
        };
        if (
          !cur ||
          cur.deleted ||
          cur.entry?.expansion !== nextEntry.expansion ||
          cur.entry?.context !== nextEntry.context ||
          cur.entry?.abbr !== nextEntry.abbr
        ) {
          changedLocal = true;
        }
        byKey.set(key, { entry: nextEntry, deleted: false, updatedAt: rTime, origin: 'remote' });
      }
    }
  }

  const merged: GlossaryEntry[] = [];
  const toPush: GlossaryEntry[] = [];
  for (const item of byKey.values()) {
    if (!item.deleted && item.entry) {
      merged.push(item.entry);
      if (item.origin === 'local') toPush.push(item.entry);
    }
  }
  merged.sort((a, b) => a.abbr.localeCompare(b.abbr, 'fr'));
  return { merged, toPush, changedLocal };
}

/** Applique les tombstones de suppression au corpus local avant fusion (supprime tout fichier non modifié depuis la suppression). */
export function applyTombstonesToCorpus(
  local: Record<string, CorpusFile>,
  tombstones: CloudTombstoneDoc[],
): { cleaned: Record<string, CorpusFile>; removedPaths: string[]; deletedAtByPath: Map<string, number> } {
  const deletedAtByPath = new Map<string, number>();
  for (const t of tombstones) {
    if (t.targetKind !== 'item' || !t.targetKey) continue;
    const prev = deletedAtByPath.get(t.targetKey) ?? -1;
    if (t.clientDeletedAt > prev) deletedAtByPath.set(t.targetKey, t.clientDeletedAt);
  }
  const cleaned: Record<string, CorpusFile> = {};
  const removedPaths: string[] = [];
  for (const [path, file] of Object.entries(local)) {
    const delAt = deletedAtByPath.get(path);
    if (delAt !== undefined && delAt >= (file.updatedAt ?? 0)) {
      removedPaths.push(path);
      continue;
    }
    cleaned[path] = file;
  }
  return { cleaned, removedPaths, deletedAtByPath };
}

/** Applique les tombstones de suppression aux brouillons locaux avant fusion. */
export function applyTombstonesToDrafts(
  local: Draft[],
  tombstones: CloudTombstoneDoc[],
): { kept: Draft[]; removedIds: string[]; deletedAtById: Map<string, number> } {
  const deletedAtById = new Map<string, number>();
  for (const t of tombstones) {
    if (t.targetKind !== 'draft' || !t.targetKey) continue;
    const prev = deletedAtById.get(t.targetKey) ?? -1;
    if (t.clientDeletedAt > prev) deletedAtById.set(t.targetKey, t.clientDeletedAt);
  }
  const kept: Draft[] = [];
  const removedIds: string[] = [];
  for (const d of local) {
    const delAt = deletedAtById.get(d.id);
    if (delAt !== undefined && delAt >= (d.updatedAt ?? 0)) {
      removedIds.push(d.id);
      continue;
    }
    kept.push(d);
  }
  return { kept, removedIds, deletedAtById };
}

/** Fusion déterministe des brouillons locaux et distants (last-write-wins par updatedAt). */
export function mergeDraftLists(
  local: Draft[],
  remoteDocs: CloudCorpusItemDoc[],
): { toPull: Draft[]; toPush: Draft[] } {
  const localById = new Map<string, Draft>();
  for (const d of local) localById.set(d.id, d);

  const remoteById = new Map<string, { draft: Draft; updatedAt: number }>();
  const toPull: Draft[] = [];
  const toPush: Draft[] = [];

  for (const r of remoteDocs) {
    if (!isDraftSyncPath(r.path) || typeof r.content !== 'string') continue;
    try {
      const parsed = JSON.parse(r.content) as Partial<Draft>;
      if (!parsed || typeof parsed !== 'object' || typeof parsed.id !== 'string' || !parsed.id.trim()) continue;
      const remoteUpdatedAt = Number.isFinite(parsed.updatedAt) ? Number(parsed.updatedAt) : r.clientUpdatedAt;
      const remoteDraft: Draft = {
        id: parsed.id,
        fiche: parsed.fiche ?? null,
        raw: typeof parsed.raw === 'string' ? parsed.raw : undefined,
        brief: parsed.brief,
        problems: Array.isArray(parsed.problems) ? parsed.problems : [],
        updatedAt: remoteUpdatedAt,
      };
      remoteById.set(remoteDraft.id, { draft: remoteDraft, updatedAt: remoteUpdatedAt });
      const loc = localById.get(remoteDraft.id);
      if (!loc || remoteUpdatedAt > (loc.updatedAt ?? 0)) {
        toPull.push(remoteDraft);
      }
    } catch {
      /* brouillon distant illisible ignoré sans bloquer la synchro */
    }
  }

  for (const loc of local) {
    const serialized = JSON.stringify(loc);
    if (serialized.length > MAX_SYNC_CONTENT_LEN) continue;
    const rem = remoteById.get(loc.id);
    if (!rem || (loc.updatedAt ?? 0) > rem.updatedAt) {
      toPush.push(loc);
    }
  }

  return { toPull, toPush };
}

/** Applique les tombstones de suppression aux paquets de flashcards locaux. */
export function applyTombstonesToDecks(
  local: FlashcardDeck[],
  tombstones: CloudTombstoneDoc[],
): { kept: FlashcardDeck[]; removedIds: string[]; deletedAtById: Map<string, number> } {
  const deletedAtById = new Map<string, number>();
  for (const t of tombstones) {
    if (t.targetKind !== 'deck' || !t.targetKey) continue;
    const prev = deletedAtById.get(t.targetKey) ?? -1;
    if (t.clientDeletedAt > prev) deletedAtById.set(t.targetKey, t.clientDeletedAt);
  }
  const kept: FlashcardDeck[] = [];
  const removedIds: string[] = [];
  for (const d of local) {
    const delAt = deletedAtById.get(d.id);
    if (delAt !== undefined && delAt >= (d.updatedAt ?? 0)) {
      removedIds.push(d.id);
      continue;
    }
    kept.push(d);
  }
  return { kept, removedIds, deletedAtById };
}

/** Fusion déterministe des paquets de flashcards locaux et distants (last-write-wins par updatedAt). */
export function mergeDeckLists(
  local: FlashcardDeck[],
  remoteDocs: CloudDeckDoc[],
): { merged: FlashcardDeck[]; toPull: FlashcardDeck[]; toPush: FlashcardDeck[] } {
  const byId = new Map<string, { deck: FlashcardDeck; origin: 'local' | 'remote' }>();
  for (const d of local) {
    byId.set(d.id, { deck: d, origin: 'local' });
  }

  const remoteTimes = new Map<string, number>();
  const toPull: FlashcardDeck[] = [];

  for (const r of remoteDocs) {
    if (!r || typeof r.content !== 'string') continue;
    try {
      const parsed = normalizeFlashcardDeck(JSON.parse(r.content));
      if (!parsed) continue;
      const remoteUpdatedAt = Number.isFinite(parsed.updatedAt) ? parsed.updatedAt : r.clientUpdatedAt;
      const deck: FlashcardDeck = { ...parsed, updatedAt: remoteUpdatedAt };
      remoteTimes.set(deck.id, remoteUpdatedAt);
      const loc = byId.get(deck.id);
      if (!loc || remoteUpdatedAt > (loc.deck.updatedAt ?? 0)) {
        byId.set(deck.id, { deck, origin: 'remote' });
        toPull.push(deck);
      }
    } catch {
      /* paquet distant illisible ignoré */
    }
  }

  const toPush: FlashcardDeck[] = [];
  for (const loc of local) {
    const serialized = JSON.stringify(loc);
    if (serialized.length > MAX_SYNC_CONTENT_LEN) continue;
    const remTime = remoteTimes.get(loc.id);
    if (remTime === undefined || (loc.updatedAt ?? 0) > remTime) {
      toPush.push(loc);
    }
  }

  const merged = [...byId.values()]
    .map((v) => v.deck)
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  return { merged, toPull, toPush };
}

/** Extrait strictement les champs synchronisables autorisés par firebase-blueprint.json. */
export function extractSyncableProfile(s: Settings): Record<string, unknown> {
  const cleanTaskModels: Record<string, string> = {};
  if (s.geminiTaskModels && typeof s.geminiTaskModels === 'object') {
    for (const [k, v] of Object.entries(s.geminiTaskModels)) {
      if (ALLOWED_TASK_MODEL_KEYS.has(k) && typeof v === 'string' && v.trim()) {
        cleanTaskModels[k] = v.trim().slice(0, 80);
      }
    }
  }
  return {
    filiere: (s.filiere ?? '').trim().slice(0, 40),
    model: (s.model ?? '').trim().slice(0, 80),
    modelSecours: (s.modelSecours ?? '').trim().slice(0, 80),
    modeleActif: s.modeleActif === 'secours' ? 'secours' : 'principal',
    geminiRoutingMode: s.geminiRoutingMode === 'manuel' ? 'manuel' : 'auto',
    geminiTaskModels: cleanTaskModels,
    coursPdfStyle: ['auto', 'serif', 'sans', 'hybride'].includes(s.coursPdfStyle ?? '') ? s.coursPdfStyle : 'auto',
    coursPdfAnnotationMode: ['standard', 'cornell', 'espaces', 'double'].includes(s.coursPdfAnnotationMode ?? '')
      ? s.coursPdfAnnotationMode
      : 'standard',
    coursPdfPaper: ['blanc', 'pointille', 'quadrille'].includes(s.coursPdfPaper ?? '') ? s.coursPdfPaper : 'blanc',
    coursPdfMaskMode: Boolean(s.coursPdfMaskMode),
    coursPdfQuality: ['leger', 'standard', 'haute'].includes(s.coursPdfQuality ?? '') ? s.coursPdfQuality : 'standard',
    coursPdfEcoInk: Boolean(s.coursPdfEcoInk),
    maxPerMinute: Math.min(120, Math.max(1, Math.round(Number(s.maxPerMinute) || 5))),
    maxPerDay: Math.min(10000, Math.max(1, Math.round(Number(s.maxPerDay) || 100))),
    lotPages: Math.min(30, Math.max(1, Math.round(Number(s.lotPages) || 5))),
    onboardingDismissed: Boolean(s.onboardingDismissed),
  };
}

/** Fusion déterministe entre fichiers locaux et distants (last-write-wins par clientUpdatedAt). */
export function mergeCorpusMaps(
  local: Record<string, CorpusFile>,
  remote: CloudCorpusItemDoc[],
): {
  merged: Record<string, CorpusFile>;
  toPull: string[];
  toPush: string[];
} {
  const merged: Record<string, CorpusFile> = { ...local };
  const remoteByPath = new Map<string, CloudCorpusItemDoc>();
  const toPull: string[] = [];
  const toPush: string[] = [];

  for (const r of remote) {
    if (!r.path || typeof r.content !== 'string') continue;
    remoteByPath.set(r.path, r);
    const l = local[r.path];
    if (!l || (r.clientUpdatedAt > (l.updatedAt ?? 0) && r.sha !== l.sha)) {
      merged[r.path] = {
        content: r.content,
        sha: r.sha,
        updatedAt: r.clientUpdatedAt,
      };
      toPull.push(r.path);
    }
  }

  for (const [path, file] of Object.entries(local)) {
    if (file.content.length > MAX_SYNC_CONTENT_LEN) continue;
    const r = remoteByPath.get(path);
    if (!r || ((file.updatedAt ?? 0) > r.clientUpdatedAt && file.sha !== r.sha)) {
      toPush.push(path);
    }
  }

  return { merged, toPull, toPush };
}

let lastPushedProfileJson = '';
let lastPushedSecretsJson = '';
let activeUid: string | null = null;

function sanitizeCloudRssUrl(raw: string | undefined): string {
  const clean = (raw ?? '').trim().slice(0, 500);
  if (!clean) return '';
  return /^https?:\/\/.+/i.test(clean)
    ? clean.replace(/^https?/i, (m) => m.toLowerCase())
    : '';
}

export function setActiveSyncUid(uid: string | null): void {
  if (activeUid !== uid) {
    activeUid = uid;
    lastPushedProfileJson = '';
    lastPushedSecretsJson = '';
  }
}

export function getActiveSyncUid(): string | null {
  return activeUid;
}

/** Charge le profil et la clé Gemini privée depuis Firestore et les applique localement. */
export async function pullCloudAccount(uid: string): Promise<{ hasProfile: boolean; hasKey: boolean }> {
  const firestore = getFirebaseDb();
  const profilePath = `users/${uid}/profile/main`;
  const secretPath = `users/${uid}/private/secrets`;
  const current = getSettings();
  const patch: Partial<Settings> = {};
  let hasProfile = false;
  let hasKey = false;

  try {
    const snap = await getDoc(doc(firestore, 'users', uid, 'profile', 'main'));
    if (snap.exists()) {
      hasProfile = true;
      const d = snap.data() as Record<string, unknown>;
      if (typeof d.filiere === 'string') patch.filiere = d.filiere;
      if (typeof d.model === 'string' && d.model) patch.model = d.model;
      if (typeof d.modelSecours === 'string') patch.modelSecours = d.modelSecours;
      if (d.modeleActif === 'principal' || d.modeleActif === 'secours') patch.modeleActif = d.modeleActif;
      if (d.geminiRoutingMode === 'auto' || d.geminiRoutingMode === 'manuel') patch.geminiRoutingMode = d.geminiRoutingMode;
      if (d.geminiTaskModels && typeof d.geminiTaskModels === 'object') {
        patch.geminiTaskModels = d.geminiTaskModels as Settings['geminiTaskModels'];
      }
      if (typeof d.coursPdfStyle === 'string') patch.coursPdfStyle = d.coursPdfStyle as Settings['coursPdfStyle'];
      if (typeof d.coursPdfAnnotationMode === 'string') {
        patch.coursPdfAnnotationMode = d.coursPdfAnnotationMode as Settings['coursPdfAnnotationMode'];
      }
      if (typeof d.coursPdfPaper === 'string') patch.coursPdfPaper = d.coursPdfPaper as Settings['coursPdfPaper'];
      if (typeof d.coursPdfMaskMode === 'boolean') patch.coursPdfMaskMode = d.coursPdfMaskMode;
      if (d.coursPdfQuality === 'leger' || d.coursPdfQuality === 'standard' || d.coursPdfQuality === 'haute') {
        patch.coursPdfQuality = d.coursPdfQuality;
      }
      if (typeof d.coursPdfEcoInk === 'boolean') patch.coursPdfEcoInk = d.coursPdfEcoInk;
      if (typeof d.maxPerMinute === 'number') patch.maxPerMinute = d.maxPerMinute;
      if (typeof d.maxPerDay === 'number') patch.maxPerDay = d.maxPerDay;
      if (typeof d.lotPages === 'number') patch.lotPages = d.lotPages;
      if (typeof d.onboardingDismissed === 'boolean') patch.onboardingDismissed = d.onboardingDismissed;
      lastPushedProfileJson = JSON.stringify(extractSyncableProfile({ ...current, ...patch }));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, profilePath);
  }

  let hasRemoteRss = false;
  try {
    const secSnap = await getDoc(doc(firestore, 'users', uid, 'private', 'secrets'));
    if (secSnap.exists()) {
      const data = secSnap.data() as { geminiKey?: unknown; cahierPrepaRssUrl?: unknown };
      const remoteKey = typeof data.geminiKey === 'string' ? data.geminiKey.trim() : '';
      const remoteRss = typeof data.cahierPrepaRssUrl === 'string' ? sanitizeCloudRssUrl(data.cahierPrepaRssUrl) : '';
      if (remoteKey) {
        hasKey = true;
        if (!current.geminiKey.trim()) {
          patch.geminiKey = remoteKey;
        }
      }
      if (typeof data.cahierPrepaRssUrl === 'string') {
        hasRemoteRss = Boolean(remoteRss);
        if (remoteRss && !(current.cahierPrepaRssUrl ?? '').trim()) {
          patch.cahierPrepaRssUrl = remoteRss;
        }
      }
      lastPushedSecretsJson = JSON.stringify({
        geminiKey: remoteKey,
        cahierPrepaRssUrl: remoteRss,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, secretPath);
  }

  if (Object.keys(patch).length > 0) {
    saveSettings(patch);
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('sequentia-settings-changed'));
  }

  // Première connexion : initialise automatiquement le profil et les secrets distants à partir des réglages locaux.
  if (!hasProfile) {
    await pushCloudProfile(uid, getSettings());
  }
  const localKey = current.geminiKey.trim();
  const localRss = sanitizeCloudRssUrl(current.cahierPrepaRssUrl);
  if ((!hasKey && localKey) || (!hasRemoteRss && localRss)) {
    await pushCloudPrivateSecrets(uid, localKey || (patch.geminiKey ?? ''), localRss || (patch.cahierPrepaRssUrl ?? ''));
  }

  return { hasProfile, hasKey };
}

export async function pushCloudProfile(uid: string, s: Settings): Promise<boolean> {
  const payload = extractSyncableProfile(s);
  const serialized = JSON.stringify(payload);
  if (serialized === lastPushedProfileJson) return false;

  const firestore = getFirebaseDb();
  const ref = doc(firestore, 'users', uid, 'profile', 'main');
  const path = `users/${uid}/profile/main`;
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await setDoc(
        ref,
        {
          ...payload,
          ownerId: uid,
          createdAt: existing.data().createdAt,
          updatedAt: serverTimestamp(),
        },
      );
    } else {
      await setDoc(ref, {
        ...payload,
        ownerId: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    lastPushedProfileJson = serialized;
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function pushCloudPrivateSecrets(
  uid: string,
  geminiKey: string,
  cahierPrepaRssUrl?: string,
): Promise<boolean> {
  const cleanKey = geminiKey.trim().slice(0, 256);
  const cleanRss = sanitizeCloudRssUrl(cahierPrepaRssUrl);
  const serialized = JSON.stringify({ geminiKey: cleanKey, cahierPrepaRssUrl: cleanRss });
  if (serialized === lastPushedSecretsJson) return false;

  const firestore = getFirebaseDb();
  const ref = doc(firestore, 'users', uid, 'private', 'secrets');
  const path = `users/${uid}/private/secrets`;
  try {
    await setDoc(ref, {
      ownerId: uid,
      geminiKey: cleanKey,
      cahierPrepaRssUrl: cleanRss,
      updatedAt: serverTimestamp(),
    });
    lastPushedSecretsJson = serialized;
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function pushCloudSecretKey(uid: string, geminiKey: string): Promise<boolean> {
  return pushCloudPrivateSecrets(uid, geminiKey, getSettings().cahierPrepaRssUrl);
}

export async function pushCloudCorpusItem(uid: string, path: string, file: CorpusFile): Promise<boolean> {
  if (!uid || !path || path.length > 240 || file.content.length > MAX_SYNC_CONTENT_LEN) return false;
  const firestore = getFirebaseDb();
  const itemId = await itemIdForPath(path);
  const docPath = `users/${uid}/items/${itemId}`;
  const ref = doc(firestore, 'users', uid, 'items', itemId);
  try {
    const existing = await getDoc(ref);
    const base = {
      ownerId: uid,
      path,
      kind: classifyItemKind(path),
      content: file.content,
      sha: file.sha.slice(0, 128) || 'local',
      clientUpdatedAt: Number.isFinite(file.updatedAt) && file.updatedAt >= 0 ? file.updatedAt : Date.now(),
      updatedAt: serverTimestamp(),
    };
    if (existing.exists()) {
      await setDoc(ref, { ...base, createdAt: existing.data().createdAt });
    } else {
      await setDoc(ref, { ...base, createdAt: serverTimestamp() });
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function deleteCloudCorpusItem(uid: string, path: string): Promise<void> {
  if (!uid || !path) return;
  const firestore = getFirebaseDb();
  const itemId = await itemIdForPath(path);
  const docPath = `users/${uid}/items/${itemId}`;
  try {
    await deleteDoc(doc(firestore, 'users', uid, 'items', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export async function pushCloudAbbreviation(
  uid: string,
  entry: { abbr: string; expansion: string; context?: string; source?: 'user' | 'gemini'; updatedAt?: number },
  deleted = false,
): Promise<boolean> {
  const cleanAbbr = entry.abbr.trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!uid || !cleanAbbr) return false;
  const firestore = getFirebaseDb();
  const id = await abbreviationIdFor(cleanAbbr);
  const docPath = `users/${uid}/abbreviations/${id}`;
  const ref = doc(firestore, 'users', uid, 'abbreviations', id);
  try {
    const existing = await getDoc(ref);
    const payload = {
      ownerId: uid,
      abbr: cleanAbbr,
      expansion: deleted ? '' : entry.expansion.trim().slice(0, 200),
      ...(entry.context?.trim() && !deleted ? { context: entry.context.trim().slice(0, 240) } : {}),
      source: entry.source === 'gemini' ? 'gemini' : 'user',
      deleted,
      clientUpdatedAt: Number.isFinite(entry.updatedAt) && Number(entry.updatedAt) >= 0 ? Number(entry.updatedAt) : Date.now(),
      updatedAt: serverTimestamp(),
    };
    if (existing.exists()) {
      await setDoc(ref, { ...payload, createdAt: existing.data().createdAt });
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function recordCloudTombstone(
  uid: string,
  targetKind: 'item' | 'draft' | 'deck',
  targetKey: string,
  clientDeletedAt = Date.now(),
): Promise<void> {
  const cleanKey = targetKey.trim().slice(0, 240);
  if (!uid || !cleanKey) return;
  const firestore = getFirebaseDb();
  const id = await tombstoneIdFor(targetKind, cleanKey);
  const docPath = `users/${uid}/tombstones/${id}`;
  const ref = doc(firestore, 'users', uid, 'tombstones', id);
  try {
    const existing = await getDoc(ref);
    const payload = {
      ownerId: uid,
      targetKind,
      targetKey: cleanKey,
      clientDeletedAt: Math.max(0, Math.floor(clientDeletedAt)),
      updatedAt: serverTimestamp(),
    };
    if (existing.exists()) {
      await setDoc(ref, { ...payload, createdAt: existing.data().createdAt });
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function pushCloudDeck(uid: string, deck: FlashcardDeck): Promise<boolean> {
  const cleanDeckId = deck.id.trim().slice(0, 128);
  if (!uid || !cleanDeckId) return false;
  const content = JSON.stringify(deck);
  if (content.length > MAX_SYNC_CONTENT_LEN) return false;
  const firestore = getFirebaseDb();
  const docId = await deckDocIdFor(cleanDeckId);
  const docPath = `users/${uid}/decks/${docId}`;
  const ref = doc(firestore, 'users', uid, 'decks', docId);
  try {
    const existing = await getDoc(ref);
    const payload = {
      ownerId: uid,
      deckId: cleanDeckId,
      content,
      clientUpdatedAt: Number.isFinite(deck.updatedAt) && deck.updatedAt >= 0 ? Math.floor(deck.updatedAt) : Date.now(),
      updatedAt: serverTimestamp(),
    };
    if (existing.exists()) {
      await setDoc(ref, { ...payload, createdAt: existing.data().createdAt });
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function deleteCloudDeck(uid: string, deckId: string): Promise<void> {
  if (!uid || !deckId.trim()) return;
  const firestore = getFirebaseDb();
  const docId = await deckDocIdFor(deckId);
  const docPath = `users/${uid}/decks/${docId}`;
  try {
    await deleteDoc(doc(firestore, 'users', uid, 'decks', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

/** Synchronisation bidirectionnelle (tombstones + corpus + brouillons + abréviations) avec Firestore. */
export async function syncCloudCorpus(db: Db, uid: string): Promise<{ pulled: number; pushed: number }> {
  const firestore = getFirebaseDb();
  const colPath = `users/${uid}/items`;
  let remoteDocs: CloudCorpusItemDoc[] = [];
  try {
    const q = query(
      collection(firestore, colPath),
      where('ownerId', '==', uid),
      limit(MAX_SYNC_ITEMS_QUERY),
    );
    const snap = await getDocs(q);
    remoteDocs = snap.docs.map((d) => d.data() as CloudCorpusItemDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }

  // Tombstones de suppression multi-appareils
  let tombstones: CloudTombstoneDoc[] = [];
  const tombColPath = `users/${uid}/tombstones`;
  try {
    const tq = query(
      collection(firestore, tombColPath),
      where('ownerId', '==', uid),
      limit(MAX_SYNC_ITEMS_QUERY),
    );
    const tSnap = await getDocs(tq);
    tombstones = tSnap.docs.map((d) => d.data() as CloudTombstoneDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, tombColPath);
  }

  const corpusRemoteAll = remoteDocs.filter((r) => !isDraftSyncPath(r.path));
  const draftRemoteAll = remoteDocs.filter((r) => isDraftSyncPath(r.path));

  const rawLocal = await readLocalCorpus(db);
  const { cleaned: local, removedPaths: removedLocalPaths, deletedAtByPath } = applyTombstonesToCorpus(rawLocal, tombstones);
  const corpusRemote = corpusRemoteAll.filter((r) => {
    const delAt = deletedAtByPath.get(r.path);
    return delAt === undefined || r.clientUpdatedAt > delAt;
  });

  const { merged, toPull, toPush } = mergeCorpusMaps(local, corpusRemote);
  if (toPull.length > 0 || removedLocalPaths.length > 0) {
    await writeLocalCorpus(db, merged);
  }

  let pushed = 0;
  for (const path of toPush) {
    const file = merged[path];
    if (file && (await pushCloudCorpusItem(uid, path, file))) {
      pushed++;
    }
  }

  const rawLocalDrafts = await db.listDrafts();
  const { kept: localDrafts, removedIds: removedDraftIds, deletedAtById } = applyTombstonesToDrafts(rawLocalDrafts, tombstones);
  const draftRemote = draftRemoteAll.filter((r) => {
    const rawName = r.path.slice(DRAFT_SYNC_PREFIX.length, -'.json'.length);
    const id = decodeURIComponent(rawName);
    const delAt = deletedAtById.get(id);
    return delAt === undefined || r.clientUpdatedAt > delAt;
  });
  const { toPull: draftsToPull, toPush: draftsToPush } = mergeDraftLists(localDrafts, draftRemote);
  await runWithoutDraftSyncHooks(async () => {
    for (const id of removedDraftIds) {
      await db.deleteDraft(id);
    }
    for (const d of draftsToPull) {
      await db.putDraft(d);
    }
  });
  for (const d of draftsToPush) {
    const content = JSON.stringify(d);
    if (content.length > MAX_SYNC_CONTENT_LEN) continue;
    const ok = await pushCloudCorpusItem(uid, draftPathForId(d.id), {
      content,
      sha: `draft-${d.updatedAt}`,
      updatedAt: d.updatedAt,
    });
    if (ok) pushed++;
  }

  // Synchronisation du lexique personnel d'abréviations
  let remoteAbbrs: CloudAbbreviationDoc[] = [];
  const abbrColPath = `users/${uid}/abbreviations`;
  try {
    const aq = query(
      collection(firestore, abbrColPath),
      where('ownerId', '==', uid),
      limit(MAX_SYNC_ITEMS_QUERY),
    );
    const aSnap = await getDocs(aq);
    remoteAbbrs = aSnap.docs.map((d) => d.data() as CloudAbbreviationDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, abbrColPath);
  }

  const abbrMerge = mergeAbbreviationLists(loadGlossary(), remoteAbbrs);
  if (abbrMerge.changedLocal) {
    runWithoutAbbreviationSyncHooks(() => {
      saveGlossary(abbrMerge.merged);
    });
  }
  for (const entry of abbrMerge.toPush) {
    if (await pushCloudAbbreviation(uid, entry, false)) {
      pushed++;
    }
  }

  // Synchronisation des paquets de flashcards et de leur progression SM-2
  let remoteDecks: CloudDeckDoc[] = [];
  const decksColPath = `users/${uid}/decks`;
  try {
    const dq = query(
      collection(firestore, decksColPath),
      where('ownerId', '==', uid),
      limit(MAX_SYNC_ITEMS_QUERY),
    );
    const dSnap = await getDocs(dq);
    remoteDecks = dSnap.docs.map((d) => d.data() as CloudDeckDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, decksColPath);
  }

  const rawLocalDecks = await loadFlashcardDecks(db);
  const { kept: localDecks, removedIds: removedDeckIds, deletedAtById: deckDeletedAtById } = applyTombstonesToDecks(rawLocalDecks, tombstones);
  const filteredRemoteDecks = remoteDecks.filter((r) => {
    const delAt = deckDeletedAtById.get(r.deckId);
    return delAt === undefined || r.clientUpdatedAt > delAt;
  });
  const deckMerge = mergeDeckLists(localDecks, filteredRemoteDecks);
  if (deckMerge.toPull.length > 0 || removedDeckIds.length > 0) {
    await runWithoutDeckSyncHooks(async () => {
      await saveFlashcardDecks(db, deckMerge.merged);
    });
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('sequentia-decks-changed'));
  }
  for (const d of deckMerge.toPush) {
    if (await pushCloudDeck(uid, d)) {
      pushed++;
    }
  }

  return {
    pulled:
      toPull.length +
      draftsToPull.length +
      (abbrMerge.changedLocal ? 1 : 0) +
      removedLocalPaths.length +
      removedDraftIds.length +
      deckMerge.toPull.length +
      removedDeckIds.length,
    pushed,
  };
}

/** Aide non bloquante : envoie un fichier sauvegardé vers Firestore si un compte Google vérifié est actif. */
export function notifyCloudItemSaved(path: string, file: CorpusFile): void {
  if (typeof window === 'undefined') return;
  try {
    const user = getFirebaseAuth().currentUser;
    if (!user || !user.emailVerified || !activeUid || activeUid !== user.uid) return;
    void pushCloudCorpusItem(user.uid, path, file).catch(() => { /* mode hors ligne : resynchronisé au prochain lancement */ });
  } catch { /* firebase non initialisé en test unitaire */ }
}

/** Aide non bloquante : supprime un fichier de Firestore et écrit un tombstone multi-appareils. */
export function notifyCloudItemDeleted(path: string): void {
  if (typeof window === 'undefined') return;
  try {
    const user = getFirebaseAuth().currentUser;
    if (!user || !user.emailVerified || !activeUid || activeUid !== user.uid) return;
    void Promise.all([
      recordCloudTombstone(user.uid, 'item', path),
      deleteCloudCorpusItem(user.uid, path),
    ]).catch(() => { /* ignoré hors ligne */ });
  } catch { /* firebase non initialisé en test unitaire */ }
}

/** Aide non bloquante : synchronise un brouillon enregistré vers Firestore si un compte Google vérifié est actif. */
export function notifyCloudDraftSaved(draft: Draft): void {
  if (typeof window === 'undefined') return;
  try {
    const user = getFirebaseAuth().currentUser;
    if (!user || !user.emailVerified || !activeUid || activeUid !== user.uid) return;
    const content = JSON.stringify(draft);
    if (content.length > MAX_SYNC_CONTENT_LEN) return;
    void pushCloudCorpusItem(user.uid, draftPathForId(draft.id), {
      content,
      sha: `draft-${draft.updatedAt}`,
      updatedAt: draft.updatedAt,
    }).catch(() => { /* ignoré hors ligne */ });
  } catch { /* firebase non initialisé en test unitaire */ }
}

/** Aide non bloquante : supprime un brouillon de Firestore et écrit un tombstone multi-appareils. */
export function notifyCloudDraftDeleted(id: string): void {
  if (typeof window === 'undefined' || !id) return;
  try {
    const user = getFirebaseAuth().currentUser;
    if (!user || !user.emailVerified || !activeUid || activeUid !== user.uid) return;
    void Promise.all([
      recordCloudTombstone(user.uid, 'draft', id),
      deleteCloudCorpusItem(user.uid, draftPathForId(id)),
    ]).catch(() => { /* ignoré hors ligne */ });
  } catch { /* firebase non initialisé en test unitaire */ }
}

/** Aide non bloquante : synchronise l'ajout ou la mise à jour d'une abréviation. */
export function notifyCloudAbbreviationUpsert(entry: GlossaryEntry): void {
  if (typeof window === 'undefined') return;
  try {
    const user = getFirebaseAuth().currentUser;
    if (!user || !user.emailVerified || !activeUid || activeUid !== user.uid) return;
    void pushCloudAbbreviation(user.uid, entry, false).catch(() => { /* ignoré hors ligne */ });
  } catch { /* firebase non initialisé en test unitaire */ }
}

/** Aide non bloquante : marque une abréviation comme supprimée dans Firestore (tombstone multi-appareils). */
export function notifyCloudAbbreviationDeleted(abbr: string): void {
  if (typeof window === 'undefined' || !abbr.trim()) return;
  try {
    const user = getFirebaseAuth().currentUser;
    if (!user || !user.emailVerified || !activeUid || activeUid !== user.uid) return;
    void pushCloudAbbreviation(user.uid, { abbr, expansion: '', updatedAt: Date.now() }, true).catch(() => { /* ignoré hors ligne */ });
  } catch { /* firebase non initialisé en test unitaire */ }
}

/** Aide non bloquante : synchronise un paquet de flashcards vers Firestore si un compte Google vérifié est actif. */
export function notifyCloudDeckSaved(deck: FlashcardDeck): void {
  if (typeof window === 'undefined') return;
  try {
    const user = getFirebaseAuth().currentUser;
    if (!user || !user.emailVerified || !activeUid || activeUid !== user.uid) return;
    void pushCloudDeck(user.uid, deck).catch(() => { /* ignoré hors ligne */ });
  } catch { /* firebase non initialisé en test unitaire */ }
}

/** Aide non bloquante : supprime un paquet de flashcards de Firestore et écrit un tombstone multi-appareils. */
export function notifyCloudDeckDeleted(deckId: string): void {
  if (typeof window === 'undefined' || !deckId.trim()) return;
  try {
    const user = getFirebaseAuth().currentUser;
    if (!user || !user.emailVerified || !activeUid || activeUid !== user.uid) return;
    void Promise.all([
      recordCloudTombstone(user.uid, 'deck', deckId),
      deleteCloudDeck(user.uid, deckId),
    ]).catch(() => { /* ignoré hors ligne */ });
  } catch { /* firebase non initialisé en test unitaire */ }
}
