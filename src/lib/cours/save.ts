import { NotFoundError } from '../errors';
import { slugify } from '../slug';
import type { CorpusRepoLike } from '../storage/corpus';
import { buildCoursMd, type CoursMeta } from './checks';
import { coursJsonPath, coursToJson } from './json';

/** Écrit la version JSON du cours (sections, pages, formules). Renvoie false si l'écriture a échoué. */
export async function saveCoursJson(repo: Pick<CorpusRepoLike, 'writeFile' | 'readFile'>, meta: CoursMeta, body: string): Promise<boolean> {
  const path = coursJsonPath(meta);
  try {
    let sha: string | undefined;
    try { sha = (await repo.readFile(path)).sha; } catch (e) { if (!(e instanceof NotFoundError)) throw e; }
    await repo.writeFile(path, `${JSON.stringify(coursToJson(meta, body), null, 2)}\n`, { message: `Cours (JSON) : ${meta.chapitre}`, ...(sha ? { sha } : {}) });
    return true;
  } catch { return false; }
}

export const coursPath = (m: Pick<CoursMeta, 'matiere' | 'chapitre'>): string => `corpus/cours/${m.matiere}/${slugify(m.chapitre)}.md`;

type CoursRepo = Pick<CorpusRepoLike, 'writeFile' | 'readFile'> & {
  deleteFile?: (path: string, opts: { message: string; sha?: string }) => Promise<void>;
  deleteLocalFile?: (path: string) => Promise<boolean>;
};

async function removeOldCoursPath(repo: CoursRepo, oldPath: string, message: string, oldSha?: string): Promise<void> {
  try {
    if (repo.deleteFile) await repo.deleteFile(oldPath, { message, ...(oldSha ? { sha: oldSha } : {}) });
    else if (repo.deleteLocalFile) await repo.deleteLocalFile(oldPath);
  } catch (e) {
    if (!(e instanceof NotFoundError)) throw e;
  }
}

/** Enregistre un cours. Un cours déjà présent n'est jamais écrasé sans `force` (ConflictError). */
export async function saveCours(
  repo: CoursRepo, meta: CoursMeta, body: string, opts: { baseSha?: string; force?: boolean; oldPath?: string } = {},
): Promise<string> {
  const path = coursPath(meta);
  const moved = Boolean(opts.oldPath && opts.oldPath !== path);
  let sha = moved ? undefined : opts.baseSha;
  if (opts.force) {
    try { sha = (await repo.readFile(path)).sha; } catch (e) { if (e instanceof NotFoundError) sha = undefined; else throw e; }
  }
  await repo.writeFile(path, buildCoursMd(meta, body), { message: `Cours : ${meta.chapitre} (${meta.statut})`, ...(sha ? { sha } : {}) });
  const newJson = coursJsonPath(meta);
  await saveCoursJson(repo, meta, body); // version structurée à côté du Markdown ; son échec ne fait pas échouer l'enregistrement
  if (moved && opts.oldPath) {
    await removeOldCoursPath(repo, opts.oldPath, `Déplacer le cours vers ${path}`, opts.baseSha);
    const oldJson = opts.oldPath.replace(/^corpus\/cours\//, 'corpus/cours-json/').replace(/\.md$/, '.json');
    if (oldJson !== newJson && oldJson !== opts.oldPath) {
      await removeOldCoursPath(repo, oldJson, `Déplacer le JSON du cours vers ${newJson}`);
    }
  }
  return path;
}
