import { parseCoursMd } from '../cours/checks';
import { extractCoursTitle } from '../cours/preview';
import { NetworkError } from '../errors';
import type { GithubRepo, TreeEntry } from '../github/repo';
import { readLocalCorpus } from '../storage/corpus';
import type { Db } from '../storage/db';
import type { Statut } from '../types';

/** `json` : chemin de la version structurée d'un cours, quand elle existe (corpus/cours-json/). */
export type LibraryItem = {
  kind: 'fiche' | 'cours';
  matiere: string;
  slug: string;
  path: string;
  title?: string;
  statut?: Statut;
  json?: string;
};

const FICHE = /^corpus\/json\/([^/]+)\/([^/]+)\.json$/;
const COURS = /^corpus\/cours\/([^/]+)\/([^/]+)\.md$/;
const COURS_JSON = /^corpus\/cours-json\/([^/]+)\/([^/]+)\.json$/;
const CACHE_KEY = 'library-index';

export function formatSlugTitle(slug: string): string {
  const spaced = slug.replace(/[-_]+/g, ' ').trim();
  if (!spaced) return slug;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function itemDisplayTitle(item: Pick<LibraryItem, 'slug' | 'title'>): string {
  const raw = item.title?.trim() || formatSlugTitle(item.slug);
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : raw;
}

/** Seules les fiches validées sont enregistrées dans le dépôt : statut `verifie`. Le statut d'un cours se lit dans son en-tête. */
export function buildIndex(tree: TreeEntry[]): LibraryItem[] {
  const items: LibraryItem[] = [];
  const jsons = new Map<string, string>();
  for (const e of tree) {
    const j = e.type === 'blob' ? e.path.match(COURS_JSON) : null;
    if (j) jsons.set(`${j[1]}/${j[2]}`, e.path);
  }
  for (const e of tree) {
    if (e.type !== 'blob') continue;
    const f = e.path.match(FICHE);
    if (f) { items.push({ kind: 'fiche', matiere: f[1], slug: f[2], path: e.path, statut: 'verifie' }); continue; }
    const c = e.path.match(COURS);
    if (c) items.push({ kind: 'cours', matiere: c[1], slug: c[2], path: e.path, ...(jsons.has(`${c[1]}/${c[2]}`) ? { json: jsons.get(`${c[1]}/${c[2]}`) } : {}) });
  }
  return items;
}

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function filterItems(
  items: LibraryItem[],
  f: { matiere?: string; statut?: Statut; kind?: 'fiche' | 'cours'; text?: string },
): LibraryItem[] {
  const q = f.text ? norm(f.text.trim()) : '';
  return items.filter(
    (i) =>
      (!f.matiere || i.matiere === f.matiere)
      && (!f.kind || i.kind === f.kind)
      && (!f.statut || i.statut === f.statut)
      && (!q || norm(`${itemDisplayTitle(i)} ${i.slug} ${i.matiere}`).includes(q)),
  );
}

async function enrichFromLocalCorpus(items: LibraryItem[], db: Db): Promise<LibraryItem[]> {
  try {
    const local = await readLocalCorpus(db);
    return items.map((item) => {
      const file = local[item.path];
      if (!file) return item;
      if (item.kind === 'fiche') {
        try {
          const parsed = JSON.parse(file.content) as { meta?: { titre?: string; statut?: Statut } };
          return {
            ...item,
            ...(parsed.meta?.titre ? { title: parsed.meta.titre } : {}),
            ...(parsed.meta?.statut ? { statut: parsed.meta.statut } : {}),
          };
        } catch {
          return item;
        }
      }
      const parsed = parseCoursMd(file.content, { matiere: item.matiere, chapitre: item.slug });
      const title = extractCoursTitle(file.content, parsed.meta.chapitre || formatSlugTitle(item.slug));
      return {
        ...item,
        title,
        statut: parsed.meta.statut,
      };
    });
  } catch {
    return items;
  }
}

/** Un seul appel d'arbre ; enrichit les titres/statuts locaux et met en cache pour le hors-ligne. */
export async function loadIndex(repo: Pick<GithubRepo, 'listTree'>, db: Db): Promise<LibraryItem[]> {
  try {
    const items = await enrichFromLocalCorpus(buildIndex(await repo.listTree()), db);
    await db.put(CACHE_KEY, items);
    return items;
  } catch (e) {
    if (e instanceof NetworkError) {
      const cached = await db.get(CACHE_KEY);
      if (Array.isArray(cached)) return cached as LibraryItem[];
    }
    throw e;
  }
}

export async function setExemple(repo: Pick<GithubRepo, 'readFile' | 'writeFile'>, path: string, value: boolean): Promise<void> {
  const { content, sha } = await repo.readFile(path);
  const data = JSON.parse(content) as { meta: Record<string, unknown> };
  data.meta.exemple = value;
  const slug = path.split('/').pop()?.replace(/\.json$/, '') ?? path;
  await repo.writeFile(path, `${JSON.stringify(data, null, 2)}\n`, {
    sha, message: `${value ? 'Marquer comme exemple' : 'Retirer des exemples'} : ${slug}`,
  });
}
