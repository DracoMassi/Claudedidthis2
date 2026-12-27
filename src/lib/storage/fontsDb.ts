import { addAvailableFonts, setAvailableFonts } from '../render/typo';
import type { Db } from './db';

export const CUSTOM_FONTS_KEY = 'sequentia.custom-fonts';
const MAX_FONT_BYTES = 5 * 1024 * 1024;

function parseFontFile(fileName: string): { family: string; weight: string; style: 'normal' | 'italic' } {
  const stem = fileName.replace(/\.(otf|ttf|woff2?)$/i, '');
  const style: 'normal' | 'italic' = /italic|oblique/i.test(stem) ? 'italic' : 'normal';
  let weight = '400';
  if (/black|heavy/i.test(stem)) weight = '900';
  else if (/extrabold|ultrabold/i.test(stem)) weight = '800';
  else if (/semibold|demibold/i.test(stem)) weight = '600';
  else if (/bold/i.test(stem)) weight = '700';
  else if (/medium/i.test(stem)) weight = '500';
  else if (/extralight|ultralight/i.test(stem)) weight = '200';
  else if (/light/i.test(stem)) weight = '300';
  else if (/thin/i.test(stem)) weight = '100';
  const cleaned = stem
    .replace(/[-_ ]*(extra|ultra|semi|demi)?(bold|black|heavy|light|thin|medium|regular|book|roman|italic|oblique)+/gi, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  const base = cleaned || stem;
  const family = base.replace(/\b[a-z]/g, (c) => c.toUpperCase());
  return { family, weight, style };
}

export type CustomFontRecord = {
  id: string;
  fileName: string;
  family: string;
  weight: string;
  style: string;
  dataB64: string;
};

export type CustomFontInfo = Omit<CustomFontRecord, 'dataB64'>;

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function fromBase64(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

async function readRecords(db: Db): Promise<CustomFontRecord[]> {
  const raw = await db.get(CUSTOM_FONTS_KEY);
  return Array.isArray(raw) ? (raw as CustomFontRecord[]) : [];
}

function fontMimeType(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.woff2')) return 'font/woff2';
  if (lower.endsWith('.woff')) return 'font/woff';
  if (lower.endsWith('.otf')) return 'font/otf';
  return 'font/ttf';
}

function hasLoadedFace(family: string, weight: string, style: string): boolean {
  if (typeof document === 'undefined' || !document.fonts) return false;
  const targetFam = family.replace(/["']/g, '').trim().toLowerCase();
  const targetWeight = (weight || '400').trim();
  const targetStyle = (style || 'normal').trim();
  try {
    if (typeof (document.fonts as unknown as Iterable<FontFace>)[Symbol.iterator] !== 'function') return false;
    for (const face of document.fonts as unknown as Iterable<FontFace>) {
      if (
        face.status === 'loaded' &&
        face.family.replace(/["']/g, '').trim().toLowerCase() === targetFam &&
        String(face.weight || '400') === targetWeight &&
        String(face.style || 'normal') === targetStyle
      ) {
        return true;
      }
    }
  } catch { /* ignore */ }
  return false;
}

async function registerFace(rec: CustomFontRecord): Promise<boolean> {
  if (typeof FontFace === 'undefined' || !document.fonts?.add) return false;
  const weight = rec.weight || '400';
  const style = rec.style || 'normal';
  if (hasLoadedFace(rec.family, weight, style)) return true;

  const bytes = fromBase64(rec.dataB64);
  const activate = async (face: FontFace): Promise<boolean> => {
    await face.load();
    document.fonts.add(face);
    if (typeof document.fonts.load === 'function') {
      void document.fonts
        .load(`${style} ${weight} 16px "${rec.family}"`, 'ÀÉÈÊàéèê0123456789AaBbCc')
        .catch(() => []);
    }
    return true;
  };

  try {
    return await activate(new FontFace(rec.family, bytes, { weight, style }));
  } catch {
    if (typeof Blob === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) return false;
    let blobUrl = '';
    try {
      blobUrl = URL.createObjectURL(new Blob([bytes], { type: fontMimeType(rec.fileName) }));
      return await activate(new FontFace(rec.family, `url(${blobUrl})`, { weight, style }));
    } catch {
      if (blobUrl && URL.revokeObjectURL) URL.revokeObjectURL(blobUrl);
      return false;
    }
  }
}

/** Liste les métadonnées des polices importées localement dans IndexedDB. */
export async function listCustomFonts(db: Db): Promise<CustomFontInfo[]> {
  return (await readRecords(db)).map(({ id, fileName, family, weight, style }) => ({ id, fileName, family, weight, style }));
}

export const REMOTE_FONTS_KEY = 'sequentia.remote-fonts';

async function readRemoteRecords(db: Db): Promise<CustomFontRecord[]> {
  const raw = await db.get(REMOTE_FONTS_KEY);
  return Array.isArray(raw) ? (raw as CustomFontRecord[]) : [];
}

/** Liste les métadonnées des polices distantes mises en cache hors ligne dans IndexedDB. */
export async function listRemoteFonts(db: Db): Promise<CustomFontInfo[]> {
  return (await readRemoteRecords(db)).map(({ id, fileName, family, weight, style }) => ({ id, fileName, family, weight, style }));
}

/** Charge toutes les polices importées (et distantes en cache) depuis IndexedDB et les active. */
export async function loadCustomFonts(db: Db): Promise<string[]> {
  const [recs, remoteRecs] = await Promise.all([readRecords(db), readRemoteRecords(db)]);
  const byFace = new Map<string, CustomFontRecord>();
  for (const r of remoteRecs) {
    byFace.set(`${r.family.toLowerCase()}|${r.weight}|${r.style || 'normal'}`, r);
  }
  for (const r of recs) {
    byFace.set(`${r.family.toLowerCase()}|${r.weight}|${r.style || 'normal'}`, r);
  }
  const loaded: string[] = [];
  for (const r of byFace.values()) {
    if ((await registerFace(r)) && !loaded.includes(r.family)) loaded.push(r.family);
  }
  if (loaded.length) addAvailableFonts(loaded);
  return loaded;
}

/** Met en cache local les polices téléchargées à distance (ex. Google Drive), sans écraser les autres polices déjà en cache. */
export async function saveRemoteFontCache(
  db: Db,
  entries: { path: string; family: string; weight: string; style: string; data: ArrayBuffer }[],
): Promise<void> {
  if (!entries.length) return;
  const existing = await readRemoteRecords(db);
  const byKey = new Map<string, CustomFontRecord>();
  for (const r of existing) {
    byKey.set(`${r.fileName}|${r.weight}|${r.style || 'normal'}`, r);
  }
  for (const e of entries) {
    const fileName = e.path.split('/').pop() ?? e.path;
    const style = e.style || 'normal';
    byKey.set(`${fileName}|${e.weight}|${style}`, {
      id: `remote-${e.path}`,
      fileName,
      family: e.family,
      weight: e.weight,
      style,
      dataB64: toBase64(e.data),
    });
  }
  await db.put(REMOTE_FONTS_KEY, [...byKey.values()]);
}

/** Importe un ou plusieurs fichiers de police (.ttf, .otf, .woff, .woff2), les stocke en local et les active immédiatement. */
export async function importCustomFonts(db: Db, files: FileList | File[]): Promise<{ added: CustomFontInfo[]; errors: string[] }> {
  const current = await readRecords(db);
  const added: CustomFontInfo[] = [];
  const errors: string[] = [];
  const loadedFamilies: string[] = [];

  for (const file of [...files]) {
    if (!/\.(otf|ttf|woff2?)$/i.test(file.name)) {
      errors.push(`${file.name} : format non pris en charge (utilise .ttf, .otf, .woff ou .woff2).`);
      continue;
    }
    if (file.size > MAX_FONT_BYTES) {
      errors.push(`${file.name} : fichier trop lourd (5 Mo maximum).`);
      continue;
    }
    try {
      const buf = await file.arrayBuffer();
      const parsed = parseFontFile(file.name);
      const rec: CustomFontRecord = {
        id: `font-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        fileName: file.name,
        family: parsed.family,
        weight: parsed.weight,
        style: parsed.style ?? 'normal',
        dataB64: toBase64(buf),
      };
      const ok = await registerFace(rec);
      if (!ok && typeof FontFace !== 'undefined') {
        errors.push(`${file.name} : impossible de décoder cette police.`);
        continue;
      }
      current.push(rec);
      added.push({ id: rec.id, fileName: rec.fileName, family: rec.family, weight: rec.weight, style: rec.style });
      if (!loadedFamilies.includes(rec.family)) loadedFamilies.push(rec.family);
    } catch {
      errors.push(`${file.name} : lecture impossible.`);
    }
  }

  if (added.length) {
    await db.put(CUSTOM_FONTS_KEY, current);
    addAvailableFonts(loadedFamilies);
  }
  return { added, errors };
}

/** Supprime une police importée localement. */
export async function removeCustomFont(db: Db, id: string): Promise<void> {
  const next = (await readRecords(db)).filter((r) => r.id !== id);
  await db.put(CUSTOM_FONTS_KEY, next);
  const remote = await readRemoteRecords(db);
  setAvailableFonts([...remote, ...next].map((r) => r.family));
}

/** Retourne le nombre et le poids estimé des polices locales et distantes stockées dans IndexedDB. */
export async function inspectFontStorage(db: Db): Promise<{ localCount: number; remoteCount: number; localBytes: number; remoteBytes: number }> {
  const [locals, remotes] = await Promise.all([readRecords(db), readRemoteRecords(db)]);
  const sizeOf = (list: CustomFontRecord[]) =>
    list.reduce((sum, r) => sum + (typeof r.dataB64 === 'string' ? Math.round((r.dataB64.length * 3) / 4) : 0), 0);
  return {
    localCount: locals.length,
    remoteCount: remotes.length,
    localBytes: sizeOf(locals),
    remoteBytes: sizeOf(remotes),
  };
}

/** Vide uniquement le cache des polices distantes (conserve les polices importées manuellement). */
export async function clearRemoteFontCache(db: Db): Promise<void> {
  await db.put(REMOTE_FONTS_KEY, []);
  const locals = await readRecords(db);
  setAvailableFonts(locals.map((r) => r.family));
}
