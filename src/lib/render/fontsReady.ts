import { getSettings } from '../storage/settings';
import { DEFAULT_POLICES, POLICES_INTEGREES, POLICES_SYSTEME } from './typo';

let fontInitPromise: Promise<void> | null = null;
const pendingExternalLoads = new Set<Promise<unknown>>();

const GLYPH_PROBE = 'ÀÉÈÊÎÔÙÇàéèêîôùçœæ0123456789AaBbCcαβπΣ';

const BUNDLED_FACE_SPECS = [
  '400 16px "Inter Variable"',
  '500 16px "Inter Variable"',
  '600 16px "Inter Variable"',
  '700 16px "Inter Variable"',
  'italic 400 16px "Inter Variable"',
  'italic 700 16px "Inter Variable"',
  '400 16px "Source Serif 4 Variable"',
  '600 16px "Source Serif 4 Variable"',
  '700 16px "Source Serif 4 Variable"',
  'italic 400 16px "Source Serif 4 Variable"',
  'italic 700 16px "Source Serif 4 Variable"',
  '400 16px "IBM Plex Sans"',
  '500 16px "IBM Plex Sans"',
  '600 16px "IBM Plex Sans"',
  '700 16px "IBM Plex Sans"',
  'italic 400 16px "IBM Plex Sans"',
  'italic 600 16px "IBM Plex Sans"',
  '400 16px "JetBrains Mono Variable"',
  'italic 400 16px "JetBrains Mono Variable"',
  '600 16px "JetBrains Mono Variable"',
  '700 16px "JetBrains Mono Variable"',
  '400 16px "Andaluz"',
  'italic 400 16px "Andaluz"',
  '100 16px "Melbourne"',
  '400 16px "Melbourne"',
  'italic 400 16px "Melbourne"',
  '700 16px "Melbourne"',
  'italic 700 16px "Melbourne"',
  '400 16px "KaTeX_Main"',
  '700 16px "KaTeX_Main"',
  'italic 400 16px "KaTeX_Math"',
  '400 16px "KaTeX_AMS"',
  '400 16px "KaTeX_Size1"',
  '400 16px "KaTeX_Size2"',
];

const BUNDLED_FAMILY_MAP: Record<string, string> = {
  Inter: 'Inter Variable',
  'Source Serif 4': 'Source Serif 4 Variable',
  'JetBrains Mono': 'JetBrains Mono Variable',
};

const normFamily = (name: string): string => name.replace(/["']/g, '').trim().toLowerCase();

/** Enregistre une promesse de chargement de polices (IndexedDB / GitHub) pour que les exports l'attendent. */
export function trackFontLoad<T>(p: Promise<T>): Promise<T> {
  pendingExternalLoads.add(p);
  void p.finally(() => { pendingExternalLoads.delete(p); });
  return p;
}

/** Retourne les noms normalisés des FontFace effectivement chargées dans le navigateur. */
export function getLoadedFontFamilies(): Set<string> {
  const out = new Set<string>();
  if (typeof document === 'undefined' || !document.fonts) return out;
  try {
    if (typeof (document.fonts as unknown as Iterable<FontFace>)[Symbol.iterator] === 'function') {
      for (const face of document.fonts as unknown as Iterable<FontFace>) {
        if (face.status === 'loaded' && face.family) out.add(normFamily(face.family));
      }
    }
  } catch { /* environnement partiel */ }
  return out;
}

/** Indique si une famille donnée (dont Andaluz / Melbourne) est réellement prête dans le navigateur. */
export function isFontFamilyLoaded(family: string): boolean {
  const clean = family.trim();
  if (!clean) return false;
  if (POLICES_SYSTEME.some((s) => normFamily(s) === normFamily(clean))) return true;
  if (POLICES_INTEGREES.some((b) => normFamily(b) === normFamily(clean))) {
    const loaded = getLoadedFontFamilies();
    if (loaded.size === 0) return true;
    const mapped = BUNDLED_FAMILY_MAP[clean] ?? clean;
    return loaded.has(normFamily(clean)) || loaded.has(normFamily(mapped));
  }
  return getLoadedFontFamilies().has(normFamily(clean));
}

/** Liste les polices signature Séquentia (Andaluz, Melbourne) non encore présentes dans document.fonts. */
export function getMissingSignatureFonts(): string[] {
  const required = [DEFAULT_POLICES.titre, DEFAULT_POLICES.section];
  return [...new Set(required)].filter((f) => !isFontFamilyLoaded(f));
}

/** Déclenche immédiatement le chargement des polices CSS embarquées (qui sinon restent paresseuses tant qu'un nœud ne les utilise pas). */
export function preloadBundledFonts(): Promise<void> {
  if (fontInitPromise) return fontInitPromise;
  fontInitPromise = (async () => {
    if (typeof document === 'undefined' || !document.fonts?.load) return;
    const tasks = BUNDLED_FACE_SPECS.map((spec) =>
      document.fonts.load(spec, GLYPH_PROBE).catch(() => []),
    );
    for (const family of Object.values(DEFAULT_POLICES)) {
      tasks.push(document.fonts.load(`400 16px "${family}"`, GLYPH_PROBE).catch(() => []));
      tasks.push(document.fonts.load(`700 16px "${family}"`, GLYPH_PROBE).catch(() => []));
    }
    await Promise.race([
      Promise.allSettled(tasks),
      new Promise<void>((resolve) => setTimeout(resolve, 3000)),
    ]);
  })();
  return fontInitPromise;
}

function warmActiveCustomFaces(): Promise<unknown>[] {
  if (typeof document === 'undefined' || !document.fonts?.load) return [];
  const tasks: Promise<unknown>[] = [];
  const wanted = new Set<string>([
    ...Object.values(DEFAULT_POLICES),
    ...Object.values(getSettings().fichePolices ?? {}),
  ]);
  for (const fam of wanted) {
    const clean = fam.replace(/["']/g, '').trim();
    if (!clean) continue;
    tasks.push(document.fonts.load(`400 16px "${clean}"`, GLYPH_PROBE).catch(() => []));
    tasks.push(document.fonts.load(`italic 400 16px "${clean}"`, GLYPH_PROBE).catch(() => []));
    tasks.push(document.fonts.load(`500 16px "${clean}"`, GLYPH_PROBE).catch(() => []));
    tasks.push(document.fonts.load(`600 16px "${clean}"`, GLYPH_PROBE).catch(() => []));
    tasks.push(document.fonts.load(`700 16px "${clean}"`, GLYPH_PROBE).catch(() => []));
  }
  try {
    if (typeof (document.fonts as unknown as Iterable<FontFace>)[Symbol.iterator] === 'function') {
      for (const face of document.fonts as unknown as Iterable<FontFace>) {
        if (face.status === 'unloaded' && face.family) {
          const clean = face.family.replace(/["']/g, '').trim();
          tasks.push(
            document.fonts
              .load(`${face.style || 'normal'} ${face.weight || '400'} 16px "${clean}"`, GLYPH_PROBE)
              .catch(() => []),
          );
        }
      }
    }
  } catch { /* ignore */ }
  return tasks;
}

/** Attend que toutes les polices embarquées, importées localement et distantes soient prêtes avant mesure/export. */
export async function ensureFontsReady(timeoutMs = 1500): Promise<void> {
  if (typeof document === 'undefined') return;
  const deadline = Date.now() + timeoutMs;

  await preloadBundledFonts();

  while (pendingExternalLoads.size > 0 && Date.now() < deadline) {
    const remaining = Math.max(20, deadline - Date.now());
    await Promise.race([
      Promise.allSettled([...pendingExternalLoads]),
      new Promise<void>((resolve) => setTimeout(resolve, remaining)),
    ]);
  }

  const warmTasks = warmActiveCustomFaces();
  if (document.fonts?.ready) warmTasks.push(document.fonts.ready);
  if (warmTasks.length > 0) {
    const remaining = Math.max(20, deadline - Date.now());
    await Promise.race([
      Promise.allSettled(warmTasks),
      new Promise<void>((resolve) => setTimeout(resolve, remaining)),
    ]);
  }
}
