const ANKI_DECKS_KV_KEY = 'sequentia.anki.decks';
const ANKI_KV_KEY = 'sequentia.anki.sm2';
type AnkiDeckRecord = { id?: string } & Record<string, unknown>;
type AnkiStoreMap = Record<string, unknown>;
import { REF_DOCS_KV_KEY, type ReferenceDocRecord } from '../generate/referenceDocs';
import {
  parseProfileJson,
  resolveLayout,
  sanitizeCouleurs,
  sanitizeLogoDataUrl,
  type SavedStyleProfile,
} from '../render/layout';
import { normalizeHex } from '../render/palette';
import { resolveTypo, resolveTypoExtra } from '../render/typo';
import { readLocalCorpus, writeLocalCorpus, type CorpusMap } from './corpus';
import type { Db, Draft } from './db';
import { CUSTOM_FONTS_KEY, REMOTE_FONTS_KEY, loadCustomFonts, type CustomFontRecord } from './fontsDb';
import { getSettings, saveSettings, type AppLogoConfig, type Settings } from './settings';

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

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ALLOWED_THEMES = new Set(['ac', 'a', 'b', 'c', 'd']);
const ALLOWED_MODES = new Set(['auto', 'clair', 'sombre']);
const ALLOWED_UI_BGS = new Set(['aurore', 'quadrille', 'points', 'papier']);
const ALLOWED_PDF_STYLES = new Set(['auto', 'serif', 'sans', 'hybride']);
const ALLOWED_TOKENS = new Set([
  '--page-bg',
  '--grid-line',
  '--card',
  '--card-border',
  '--accent',
  '--accent-text',
  '--accent-dark',
  '--logo',
  '--badge-bg',
  '--ok-bg',
  '--ok-text',
  '--text',
]);

function isPlainKey(k: string): boolean {
  return Boolean(k) && !FORBIDDEN_KEYS.has(k);
}

export function isAllowedCorpusPath(p: string): boolean {
  if (!isPlainKey(p) || p.includes('..') || p.includes('\\') || p.startsWith('/') || /[\u0000-\u001f]/.test(p)) {
    return false;
  }
  if (p === 'charte.md') return true;
  return /^corpus\/(?:json|cours|cours-json)\/[^/]+\/[^/]+\.(?:json|md)$/i.test(p);
}

function sanitizeThemeOverrides(raw: unknown): Settings['themeOverrides'] | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const src = raw as Record<string, unknown>;
  const out: Settings['themeOverrides'] = {};
  for (const modeKey of ['light', 'dark'] as const) {
    const bucket = src[modeKey];
    if (!bucket || typeof bucket !== 'object' || Array.isArray(bucket)) continue;
    const cleanBucket: Record<string, string> = {};
    for (const [tok, val] of Object.entries(bucket)) {
      if (!ALLOWED_TOKENS.has(tok) || typeof val !== 'string') continue;
      if (tok === '--grid-line' && val.trim().toLowerCase() === 'transparent') {
        cleanBucket[tok] = 'transparent';
        continue;
      }
      const hex = normalizeHex(val);
      if (hex) cleanBucket[tok] = hex;
    }
    out[modeKey] = cleanBucket as Partial<Settings['themeOverrides'][typeof modeKey]>;
  }
  return out;
}

function sanitizeAppLogo(raw: unknown): AppLogoConfig | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const o = raw as Partial<AppLogoConfig>;
  const mode = o.mode === 'monogramme' || o.mode === 'image' ? o.mode : 'texte';
  const style = o.style === 'editorial' || o.style === 'majuscule' ? o.style : 'italique';
  const monogramme =
    o.monogramme === 'etoile' || o.monogramme === 'cahier' || o.monogramme === 'infini' ? o.monogramme : 'sigma';
  const numSize = Math.round(Number(o.taille));
  const taille = Number.isFinite(numSize) ? Math.min(42, Math.max(18, numSize)) : 24;
  const texte = typeof o.texte === 'string' ? o.texte.slice(0, 60) : 'sequentia';
  const cleanImg = sanitizeLogoDataUrl(o.imageDataUrl);
  const safeImg = cleanImg.startsWith('<svg')
    ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(cleanImg)}`
    : cleanImg;
  return {
    mode: mode === 'image' && !safeImg ? 'texte' : mode,
    texte,
    style,
    monogramme,
    ...(safeImg ? { imageDataUrl: safeImg } : {}),
    taille,
  };
}

function clampInt(v: unknown, min: number, max: number): number | undefined {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : undefined;
}

/** Valide et assainit un objet de réglages importés (sauvegarde ou coffre Drive) avant saveSettings. */
export function sanitizeSafeSettings(raw: unknown): Partial<Settings> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const src = raw as Record<string, unknown>;
  const out: Partial<Settings> = {};

  if (typeof src.model === 'string' && src.model.trim()) out.model = src.model.trim().slice(0, 80);
  if (typeof src.modelSecours === 'string') out.modelSecours = src.modelSecours.trim().slice(0, 80);
  if (src.modeleActif === 'principal' || src.modeleActif === 'secours') out.modeleActif = src.modeleActif;
  const mpm = clampInt(src.maxPerMinute, 1, 120);
  if (mpm !== undefined) out.maxPerMinute = mpm;
  const mpd = clampInt(src.maxPerDay, 1, 10_000);
  if (mpd !== undefined) out.maxPerDay = mpd;
  const lp = clampInt(src.lotPages, 1, 20);
  if (lp !== undefined) out.lotPages = lp;

  if (typeof src.theme === 'string' && ALLOWED_THEMES.has(src.theme)) out.theme = src.theme as Settings['theme'];
  if (typeof src.mode === 'string' && ALLOWED_MODES.has(src.mode)) out.mode = src.mode as Settings['mode'];
  const ov = sanitizeThemeOverrides(src.themeOverrides);
  if (ov !== undefined) out.themeOverrides = ov;

  if (src.uiStyle === 'studio' || src.uiStyle === 'classique') out.uiStyle = src.uiStyle;
  if (typeof src.uiBg === 'string' && ALLOWED_UI_BGS.has(src.uiBg)) out.uiBg = src.uiBg as Settings['uiBg'];
  if (typeof src.coursPdfStyle === 'string' && ALLOWED_PDF_STYLES.has(src.coursPdfStyle)) {
    out.coursPdfStyle = src.coursPdfStyle as Settings['coursPdfStyle'];
  }

  const logo = sanitizeAppLogo(src.appLogo);
  if (logo) out.appLogo = logo;

  if (src.ficheCouleurs !== undefined) out.ficheCouleurs = sanitizeCouleurs(src.ficheCouleurs);
  if (src.fichePolices !== undefined || src.ficheTailles !== undefined) {
    const typo = resolveTypo(
      src.fichePolices && typeof src.fichePolices === 'object' ? (src.fichePolices as Settings['fichePolices']) : undefined,
      src.ficheTailles && typeof src.ficheTailles === 'object' ? (src.ficheTailles as Settings['ficheTailles']) : undefined,
    );
    if (src.fichePolices !== undefined) out.fichePolices = typo.polices;
    if (src.ficheTailles !== undefined) out.ficheTailles = typo.tailles;
  }
  if (src.ficheTypoExtra !== undefined) {
    out.ficheTypoExtra = resolveTypoExtra(
      src.ficheTypoExtra && typeof src.ficheTypoExtra === 'object'
        ? (src.ficheTypoExtra as Partial<Settings['ficheTypoExtra']>)
        : undefined,
    );
  }
  if (src.ficheLayout !== undefined) {
    out.ficheLayout = resolveLayout(
      src.ficheLayout && typeof src.ficheLayout === 'object' ? (src.ficheLayout as Partial<Settings['ficheLayout']>) : undefined,
    );
  }
  if (Array.isArray(src.ficheProfils)) {
    const cleanProfils: SavedStyleProfile[] = [];
    for (const p of src.ficheProfils.slice(0, 40)) {
      const parsed = parseProfileJson(JSON.stringify(p));
      if (parsed) cleanProfils.push(parsed);
    }
    out.ficheProfils = cleanProfils;
  }
  return out;
}

function sanitizeCustomFont(raw: unknown): CustomFontRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const f = raw as Partial<CustomFontRecord>;
  if (typeof f.family !== 'string' || typeof f.dataB64 !== 'string' || typeof f.fileName !== 'string') return null;
  const family = f.family.replace(/["'\\;{}<>]/g, '').trim().slice(0, 80);
  const fileName = f.fileName.replace(/[/\\]/g, '').trim().slice(0, 120);
  const b64 = f.dataB64.replace(/\s+/g, '');
  if (!family || !fileName || !b64 || b64.length > 8_000_000 || !/^[a-z0-9+/=]+$/i.test(b64)) return null;
  const weight = typeof f.weight === 'string' && /^(?:[1-9]00|normal|bold)$/i.test(f.weight.trim()) ? f.weight.trim() : '400';
  const style = f.style === 'italic' ? 'italic' : 'normal';
  return {
    id: typeof f.id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(f.id) ? f.id : `font-${Date.now().toString(36)}`,
    family,
    weight,
    style,
    fileName,
    dataB64: b64,
  };
}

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
  remoteFonts?: CustomFontRecord[];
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
  const rawRemoteFonts = await db.get(REMOTE_FONTS_KEY);
  const remoteFonts = Array.isArray(rawRemoteFonts) ? (rawRemoteFonts as CustomFontRecord[]) : [];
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
    ...(remoteFonts.length ? { remoteFonts } : {}),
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
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || (parsed as { schema?: unknown }).schema !== 'sequentia-backup') {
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
    const merged: CorpusMap = Object.create(null) as CorpusMap;
    for (const [k, v] of Object.entries(existing)) {
      if (isPlainKey(k)) merged[k] = v;
    }
    for (const [path, file] of Object.entries(bundle.corpus)) {
      if (!isAllowedCorpusPath(path) || !file || typeof file !== 'object' || typeof file.content !== 'string') continue;
      merged[path] = {
        content: file.content,
        sha: typeof file.sha === 'string' ? file.sha : `restored-${Date.now().toString(36)}`,
        updatedAt: typeof file.updatedAt === 'number' && Number.isFinite(file.updatedAt) ? file.updatedAt : Date.now(),
      };
      if (/^corpus\/json\/.+\.json$/.test(path)) fiches++;
      else if (/^corpus\/cours\/.+\.md$/.test(path)) cours++;
    }
    await writeLocalCorpus(db, { ...merged });
  }

  let drafts = 0;
  if (Array.isArray(bundle.drafts)) {
    for (const d of bundle.drafts) {
      if (d && typeof d === 'object' && typeof d.id === 'string' && isPlainKey(d.id)) {
        await db.putDraft(d);
        drafts++;
      }
    }
  }

  if (bundle.refs !== undefined && typeof bundle.refs === 'object' && bundle.refs !== null && !Array.isArray(bundle.refs)) {
    await db.put('sequentia.refs', bundle.refs);
  }
  if (bundle.anki && typeof bundle.anki === 'object' && !Array.isArray(bundle.anki)) {
    const existingAnki = (await db.get(ANKI_KV_KEY)) as AnkiStoreMap | undefined;
    const mergedAnki: AnkiStoreMap = { ...(existingAnki ?? {}) };
    for (const [k, v] of Object.entries(bundle.anki)) {
      if (isPlainKey(k) && v && typeof v === 'object') mergedAnki[k] = v;
    }
    await db.put(ANKI_KV_KEY, mergedAnki);
  }
  if (Array.isArray(bundle.ankiDecks)) {
    const existingDecks = (await db.get(ANKI_DECKS_KV_KEY)) as AnkiDeckRecord[] | undefined;
    const map = new Map<string, AnkiDeckRecord>();
    for (const d of existingDecks ?? []) if (d?.id) map.set(d.id, d);
    for (const d of bundle.ankiDecks) if (d?.id && isPlainKey(d.id)) map.set(d.id, d);
    await db.put(ANKI_DECKS_KV_KEY, [...map.values()]);
  }
  if (Array.isArray(bundle.referenceDocs)) {
    const existingDocs = (await db.get(REF_DOCS_KV_KEY)) as ReferenceDocRecord[] | undefined;
    const map = new Map<string, ReferenceDocRecord>();
    for (const d of existingDocs ?? []) if (d?.id) map.set(d.id, d);
    for (const d of bundle.referenceDocs) {
      if (d?.id && isPlainKey(d.id) && typeof d.textContent === 'string' && !d.dataB64) map.set(d.id, d);
    }
    await db.put(REF_DOCS_KV_KEY, [...map.values()]);
  }

  let fonts = 0;
  let shouldReloadFonts = false;
  if (Array.isArray(bundle.customFonts) && bundle.customFonts.length > 0) {
    const currentRaw = await db.get(CUSTOM_FONTS_KEY);
    const current = Array.isArray(currentRaw) ? (currentRaw as CustomFontRecord[]) : [];
    const seen = new Set(current.map((f) => `${f.fileName}|${f.weight}|${f.style}`));
    for (const rawFont of bundle.customFonts) {
      const f = sanitizeCustomFont(rawFont);
      if (!f) continue;
      const sig = `${f.fileName}|${f.weight}|${f.style}`;
      if (!seen.has(sig)) {
        current.push(f);
        seen.add(sig);
        fonts++;
      }
    }
    await db.put(CUSTOM_FONTS_KEY, current);
    shouldReloadFonts = true;
  }
  if (Array.isArray(bundle.remoteFonts) && bundle.remoteFonts.length > 0) {
    const currentRaw = await db.get(REMOTE_FONTS_KEY);
    const current = Array.isArray(currentRaw) ? (currentRaw as CustomFontRecord[]) : [];
    const seen = new Set(current.map((f) => `${f.fileName}|${f.weight}|${f.style}`));
    for (const rawFont of bundle.remoteFonts) {
      const f = sanitizeCustomFont(rawFont);
      if (!f) continue;
      const sig = `${f.fileName}|${f.weight}|${f.style}`;
      if (!seen.has(sig)) {
        current.push(f);
        seen.add(sig);
        fonts++;
      }
    }
    await db.put(REMOTE_FONTS_KEY, current);
    shouldReloadFonts = true;
  }
  if (shouldReloadFonts) {
    await loadCustomFonts(db);
  }

  if (bundle.styleSettings && typeof bundle.styleSettings === 'object' && !Array.isArray(bundle.styleSettings)) {
    const safePatch = sanitizeSafeSettings(bundle.styleSettings);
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
