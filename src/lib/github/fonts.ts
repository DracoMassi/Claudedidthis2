import type { GithubRepo } from './repo';

type Face = { family: string; path: string; weight: string; style?: string };

/** Polices connues, utilisées si le dossier fonts/ du dépôt ne peut pas être listé. */
const FONTS: Face[] = [
  { family: 'Andaluz', path: 'fonts/Andaluz-Regular.otf', weight: '400' },
  { family: 'Melbourne', path: 'fonts/melbourne.ttf', weight: '400' },
  { family: 'Melbourne', path: 'fonts/melbournebold.ttf', weight: '700' },
];

const WEIGHTS: Record<string, string> = {
  thin: '100',
  extralight: '200',
  light: '300',
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
  extrabold: '800',
  black: '900',
  heavy: '900',
};

/** Famille, graisse et style déduits du nom de fichier : `melbournebold.ttf` donne Melbourne 700. */
export function parseFontFile(path: string): Face {
  let name = (path.split('/').pop() ?? path).replace(/\.(otf|ttf|woff2?)$/i, '');
  let style = 'normal';
  let weight = '400';
  const it = /[-_ ]?(italic|oblique)$/i;
  if (it.test(name)) { style = 'italic'; name = name.replace(it, ''); }
  const w = /[-_ ]?(regular|thin|extralight|light|medium|semibold|extrabold|bold|black|heavy)$/i.exec(name);
  if (w) { weight = WEIGHTS[w[1].toLowerCase()]; name = name.slice(0, w.index); }
  const family = name.replace(/[-_]+/g, ' ').trim().replace(/^./, (c) => c.toUpperCase()) || name;
  return { family, path, weight, style };
}

/**
 * Charge les polices privées du dossier fonts/ du dépôt Fiches (toute police déposée là est proposée dans Réglages).
 * Ne rejette jamais : en cas d'échec, Inter reste la police de repli.
 */
export async function loadFonts(
  repo: Pick<GithubRepo, 'readBinary'> & Partial<Pick<GithubRepo, 'listTree'>>,
  opts?: { onFontData?: (item: { path: string; family: string; weight: string; style: string; data: ArrayBuffer }) => void },
): Promise<{ loaded: string[]; fallback: boolean }> {
  let faces = FONTS;
  if (repo.listTree) {
    try {
      const found = (await repo.listTree()).filter((e) => e.type === 'blob' && /^fonts\/[^/]+\.(otf|ttf|woff2?)$/i.test(e.path)).map((e) => parseFontFile(e.path));
      if (found.length) faces = found;
    } catch { /* arbre illisible : liste connue */ }
  }
  const results = await Promise.all(
    faces.map(async (f) => {
      try {
        const data = await repo.readBinary(f.path);
        const face = new FontFace(f.family, data, { weight: f.weight, style: f.style ?? 'normal' });
        await face.load();
        return { f, face, data };
      } catch {
        return null;
      }
    }),
  );
  const loaded: string[] = [];
  for (const item of results) {
    if (!item) continue;
    document.fonts.add(item.face);
    opts?.onFontData?.({
      path: item.f.path,
      family: item.f.family,
      weight: item.f.weight,
      style: item.f.style ?? 'normal',
      data: item.data,
    });
    if (!loaded.includes(item.f.family)) loaded.push(item.f.family);
  }
  const voulues = new Set(faces.map((f) => f.family));
  return { loaded, fallback: loaded.length < voulues.size };
}
