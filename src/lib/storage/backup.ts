import { ANKI_DECKS_KV_KEY, type AnkiDeckRecord } from '../anki/decks';
import { ANKI_KV_KEY, type AnkiStoreMap } from '../anki/sm2';
import { REF_DOCS_KV_KEY, type ReferenceDocRecord } from '../generate/referenceDocs';
import { CORPUS_KV_KEY, readLocalCorpus, writeLocalCorpus, type CorpusMap } from './corpus';
import type { Db, Draft } from './db';
import { CUSTOM_FONTS_KEY, loadCustomFonts, type CustomFontRecord } from './fontsDb';
import { getSettings, saveSettings, type Settings } from './settings';

export const BACKUP_VERSION = 1 as const;

/** Clés de réglages autorisées dans une sauvegarde : JAMAIS de clé API ni de jeton GitHub. */
export const SAFE_SETTING_KEYS = [
  'model',
  'modelSecours',
  'modeleActif',
  'maxPerMinute',
  'maxPerDay',
  'lotPages',
  'theme',
  'mode',
  'themeOverrides',
  'uiStyle',
  'uiBg',
  'appLogo',
  'ficheCouleurs',
  'fichePolices',
  'ficheTailles',
  'ficheTypoExtra',
  'ficheLayout',
  'ficheProfils',
  'coursPdfStyle',
] as const;

export type BackupBundle = {
  schema: 'sequentia-backup';
  backup_version: typeof BACKUP_VERSION;
  exportedAt: string;
  corpus: CorpusMap;
  drafts: Draft[];
  refs?: unknown;
  anki?: AnkiStoreMap;
  ankiDecks?: AnkiDeckRecord[];
  referenceDocs?: ReferenceDocRecord[];
  customFonts: CustomFontRecord[];
  styleSettings: Partial<Settings>;
};

export type RestoreSummary = {
  fiches: number;
  cours: number;
  drafts: number;
  fonts: number;
};

export type PersistStatus = 'granted' | 'denied' | 'unsupported';

function pickSafeSettings(s: Settings): Partial<Settings> {
  const out: Record<string, unknown> = {};
  for (const k of SAFE_SETTING_KEYS) {
    out[k] = s[k];
  }
  return out as Partial<Settings>;
}

/** Exporte tout l'espace local (fiches, cours, brouillons, progression & paquets Anki, polices, thème et style), sans aucune clé privée. */
export async function createBackup(db: Db): Promise<BackupBundle> {
  const corpus = await readLocalCorpus(db);
  const drafts = await db.listDrafts();
  const rawFonts = await db.get(CUSTOM_FONTS_KEY);
  const customFonts = Array.isArray(rawFonts) ? (rawFonts as CustomFontRecord[]) : [];
  const refs = await db.get('sequentia.refs');
  const rawAnki = await db.get(ANKI_KV_KEY);
  const anki = rawAnki && typeof rawAnki === 'object' && !Array.isArray(rawAnki) ? (rawAnki as AnkiStoreMap) : undefined;
  const rawDecks = await db.get(ANKI_DECKS_KV_KEY);
  const ankiDecks = Array.isArray(rawDecks) ? (rawDecks as AnkiDeckRecord[]) : undefined;
  const rawRefDocs = await db.get(REF_DOCS_KV_KEY);
  // On sauvegarde les références texte légères (.md/.tex/.txt) sans embarquer les gros manuels PDF de plusieurs dizaines de Mo.
  const referenceDocs = Array.isArray(rawRefDocs)
    ? (rawRefDocs as ReferenceDocRecord[]).filter((d) => d && !d.dataB64 && typeof d.textContent === 'string')
    : undefined;
  const styleSettings = pickSafeSettings(getSettings());

  saveSettings({ lastBackupAt: Date.now() });
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('sequentia-settings-changed'));

  return {
    schema: 'sequentia-backup',
    backup_version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    corpus,
    drafts,
    ...(refs !== undefined ? { refs } : {}),
    ...(anki !== undefined ? { anki } : {}),
    ...(ankiDecks !== undefined ? { ankiDecks } : {}),
    ...(referenceDocs?.length ? { referenceDocs } : {}),
    customFonts,
    styleSettings,
  };
}

/** Migre et restaure une sauvegarde dans l'espace local sans jamais écraser les clés API déjà saisies. */
export async function restoreBackup(db: Db, rawText: string): Promise<RestoreSummary> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Ce fichier n’est pas une sauvegarde Séquentia valide.');
  }
  if (!parsed || typeof parsed !== 'object' || (parsed as { schema?: unknown }).schema !== 'sequentia-backup') {
    throw new Error('Format de sauvegarde non reconnu.');
  }
  const bundle = parsed as Partial<BackupBundle> & { backup_version?: number };
  if (typeof bundle.backup_version !== 'number' || bundle.backup_version > BACKUP_VERSION) {
    throw new Error('Cette sauvegarde provient d’une version plus récente de Séquentia.');
  }

  let fiches = 0;
  let cours = 0;
  if (bundle.corpus && typeof bundle.corpus === 'object' && !Array.isArray(bundle.corpus)) {
    const existing = await readLocalCorpus(db);
    const merged: CorpusMap = { ...existing };
    for (const [path, file] of Object.entries(bundle.corpus)) {
      if (!file || typeof file.content !== 'string') continue;
      merged[path] = {
        content: file.content,
        sha: typeof file.sha === 'string' ? file.sha : `restored-${Date.now().toString(36)}`,
        updatedAt: typeof file.updatedAt === 'number' ? file.updatedAt : Date.now(),
      };
      if (/^corpus\/json\/.+\.json$/.test(path)) fiches++;
      else if (/^corpus\/cours\/.+\.md$/.test(path)) cours++;
    }
    await writeLocalCorpus(db, merged);
    await db.put(CORPUS_KV_KEY, merged);
  }

  let drafts = 0;
  if (Array.isArray(bundle.drafts)) {
    for (const d of bundle.drafts) {
      if (d && typeof d.id === 'string') {
        await db.putDraft(d);
        drafts++;
      }
    }
  }

  if (bundle.refs !== undefined) {
    await db.put('sequentia.refs', bundle.refs);
  }
  if (bundle.anki && typeof bundle.anki === 'object' && !Array.isArray(bundle.anki)) {
    const existingAnki = (await db.get(ANKI_KV_KEY)) as AnkiStoreMap | undefined;
    await db.put(ANKI_KV_KEY, { ...(existingAnki ?? {}), ...bundle.anki });
  }
  if (Array.isArray(bundle.ankiDecks)) {
    const existingDecks = (await db.get(ANKI_DECKS_KV_KEY)) as AnkiDeckRecord[] | undefined;
    const map = new Map<string, AnkiDeckRecord>();
    for (const d of existingDecks ?? []) if (d?.id) map.set(d.id, d);
    for (const d of bundle.ankiDecks) if (d?.id) map.set(d.id, d);
    await db.put(ANKI_DECKS_KV_KEY, [...map.values()]);
  }
  if (Array.isArray(bundle.referenceDocs)) {
    const existingDocs = (await db.get(REF_DOCS_KV_KEY)) as ReferenceDocRecord[] | undefined;
    const map = new Map<string, ReferenceDocRecord>();
    for (const d of existingDocs ?? []) if (d?.id) map.set(d.id, d);
    for (const d of bundle.referenceDocs) if (d?.id) map.set(d.id, d);
    await db.put(REF_DOCS_KV_KEY, [...map.values()]);
  }

  let fonts = 0;
  if (Array.isArray(bundle.customFonts) && bundle.customFonts.length > 0) {
    const currentRaw = await db.get(CUSTOM_FONTS_KEY);
    const current = Array.isArray(currentRaw) ? (currentRaw as CustomFontRecord[]) : [];
    const seen = new Set(current.map((f) => `${f.fileName}|${f.weight}|${f.style}`));
    for (const f of bundle.customFonts) {
      if (!f || typeof f.dataB64 !== 'string' || typeof f.family !== 'string') continue;
      const sig = `${f.fileName}|${f.weight}|${f.style}`;
      if (!seen.has(sig)) {
        current.push(f);
        seen.add(sig);
        fonts++;
      }
    }
    await db.put(CUSTOM_FONTS_KEY, current);
    await loadCustomFonts(db);
  }

  if (bundle.styleSettings && typeof bundle.styleSettings === 'object') {
    const safePatch: Partial<Settings> = {};
    for (const k of SAFE_SETTING_KEYS) {
      if (k in bundle.styleSettings && bundle.styleSettings[k] !== undefined) {
        (safePatch as Record<string, unknown>)[k] = bundle.styleSettings[k];
      }
    }
    saveSettings({ ...safePatch, lastBackupAt: Date.now() });
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('sequentia-settings-changed'));
  }

  return { fiches, cours, drafts, fonts };
}

export function formatBackupAge(lastBackupAt?: number, now = Date.now()): { label: string; stale: boolean } {
  if (!lastBackupAt) return { label: 'Aucune sauvegarde effectuée', stale: true };
  const days = Math.floor(Math.max(0, now - lastBackupAt) / (24 * 60 * 60 * 1000));
  if (days === 0) return { label: 'Dernière sauvegarde : aujourd’hui', stale: false };
  if (days === 1) return { label: 'Dernière sauvegarde : hier', stale: false };
  return { label: `Dernière sauvegarde : il y a ${days} jours`, stale: days >= 7 };
}

export async function isStoragePersisted(): Promise<PersistStatus> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persisted) return 'unsupported';
  try {
    return (await navigator.storage.persisted()) ? 'granted' : 'denied';
  } catch {
    return 'unsupported';
  }
}

export async function requestPersistentStorage(): Promise<PersistStatus> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return 'unsupported';
  try {
    return (await navigator.storage.persist()) ? 'granted' : 'denied';
  } catch {
    return 'unsupported';
  }
}
