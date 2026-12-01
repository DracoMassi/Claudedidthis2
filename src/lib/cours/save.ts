import { NotFoundError } from '../errors';
import type { GithubRepo } from '../github/repo';
import { slugify } from '../slug';
import { buildCoursMd, type CoursMeta } from './checks';
import { coursJsonPath, coursToJson } from './json';

/** Écrit la version JSON du cours (sections, pages, formules). Renvoie false si l'écriture a échoué. */
export async function saveCoursJson(repo: Pick<GithubRepo, 'writeFile' | 'readFile'>, meta: CoursMeta, body: string): Promise<boolean> {
  const path = coursJsonPath(meta);
  try {
    let sha: string | undefined;
    try { sha = (await repo.readFile(path)).sha; } catch (e) { if (!(e instanceof NotFoundError)) throw e; }
    await repo.writeFile(path, `${JSON.stringify(coursToJson(meta, body), null, 2)}\n`, { message: `Cours (JSON) : ${meta.chapitre}`, ...(sha ? { sha } : {}) });
    return true;
  } catch { return false; }
}

export const coursPath = (m: Pick<CoursMeta, 'matiere' | 'chapitre'>): string => `corpus/cours/${m.matiere}/${slugify(m.chapitre)}.md`;

/** Enregistre un cours. Un cours déjà présent n'est jamais écrasé sans `force` (ConflictError). */
export async function saveCours(
  repo: Pick<GithubRepo, 'writeFile' | 'readFile'>, meta: CoursMeta, body: string, opts: { baseSha?: string; force?: boolean } = {},
): Promise<string> {
  const path = coursPath(meta);
  let sha = opts.baseSha;
  if (opts.force) {
    try { sha = (await repo.readFile(path)).sha; } catch (e) { if (e instanceof NotFoundError) sha = undefined; else throw e; }
  }
  await repo.writeFile(path, buildCoursMd(meta, body), { message: `Cours : ${meta.chapitre} (${meta.statut})`, ...(sha ? { sha } : {}) });
  await saveCoursJson(repo, meta, body); // version structurée à côté du Markdown ; son échec ne fait pas échouer l'enregistrement
  return path;
}
