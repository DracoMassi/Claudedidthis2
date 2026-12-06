import { parseFontFile } from '../github/fonts';
import { addAvailableFonts } from '../render/typo';
import type { Db } from './db';

export const CUSTOM_FONTS_KEY = 'sequentia.custom-fonts';
const MAX_FONT_BYTES = 5 * 1024 * 1024;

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

async function registerFace(rec: CustomFontRecord): Promise<boolean> {
  if (typeof FontFace === 'undefined' || !document.fonts?.add) return false;
  try {
    const face = new FontFace(rec.family, fromBase64(rec.dataB64), { weight: rec.weight, style: rec.style });
    await face.load();
    document.fonts.add(face);
    return true;
  } catch {
    return false;
  }
}

/** Liste les métadonnées des polices importées localement dans IndexedDB. */
export async function listCustomFonts(db: Db): Promise<CustomFontInfo[]> {
  return (await readRecords(db)).map(({ id, fileName, family, weight, style }) => ({ id, fileName, family, weight, style }));
}

/** Charge toutes les polices importées depuis IndexedDB et les ajoute aux polices disponibles de l'appli. */
export async function loadCustomFonts(db: Db): Promise<string[]> {
  const recs = await readRecords(db);
  const loaded: string[] = [];
  for (const r of recs) {
    if (await registerFace(r) && !loaded.includes(r.family)) loaded.push(r.family);
  }
  addAvailableFonts(loaded);
  return loaded;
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
}
