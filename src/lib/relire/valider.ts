import { NotFoundError } from '../errors';
import type { GenerateDeps, GenerateResult } from '../generate/loop';
import { generateFiche } from '../generate/loop';
import type { GithubRepo } from '../github/repo';
import { slugify } from '../slug';
import type { Brief, Fiche } from '../types';

export { slugify };

export const ficheSavePath = (f: Fiche): string => `corpus/json/${f.meta.matiere}/${slugify(f.meta.titre)}.json`;

export type RewritableRepo = Pick<GithubRepo, 'writeFile' | 'readFile'> & {
  deleteFile?: (path: string, opts: { message: string; sha?: string }) => Promise<void>;
  deleteLocalFile?: (path: string) => Promise<boolean>;
};

async function removeObsoletePath(repo: RewritableRepo, oldPath: string, message: string, oldSha?: string): Promise<void> {
  try {
    if (repo.deleteFile) {
      await repo.deleteFile(oldPath, { message, ...(oldSha ? { sha: oldSha } : {}) });
    } else if (repo.deleteLocalFile) {
      await repo.deleteLocalFile(oldPath);
    }
  } catch (e) {
    if (!(e instanceof NotFoundError)) throw e;
  }
}

/**
 * Écrit la fiche validée dans corpus/json/<matiere>/<slug>.json.
 * - sans baseSha : création ; si le fichier existe déjà, GitHub refuse et ConflictError est propagée ;
 * - avec baseSha : mise à jour ; si le fichier a changé depuis l'ouverture, ConflictError ;
 * - force : relit le sha distant puis écrase (choix explicite de l'utilisateur).
 * - oldPath : si la classification (matière ou titre) change, déplace proprement la fiche vers le nouveau chemin
 *   sans réutiliser le sha de l'ancien fichier, puis supprime l'ancien fichier.
 */
export async function validerFiche(
  repo: RewritableRepo, fiche: Fiche, opts: { baseSha?: string; force?: boolean; oldPath?: string } = {},
): Promise<string> {
  const path = ficheSavePath(fiche);
  const moved = Boolean(opts.oldPath && opts.oldPath !== path);
  const verifiee: Fiche = { ...fiche, meta: { ...fiche.meta, statut: 'verifie' } };
  let sha = moved ? undefined : opts.baseSha;
  if (opts.force) {
    try { sha = (await repo.readFile(path)).sha; } catch (e) { if (e instanceof NotFoundError) sha = undefined; else throw e; }
  }
  await repo.writeFile(path, `${JSON.stringify(verifiee, null, 2)}\n`, { message: `Valider la fiche : ${fiche.meta.titre}`, ...(sha ? { sha } : {}) });
  if (moved && opts.oldPath) {
    await removeObsoletePath(repo, opts.oldPath, `Reclasser la fiche vers ${path}`, opts.baseSha);
  }
  return path;
}

/** Reclasse directement une fiche enregistrée (matière, niveau, chapitre, titre, format) et déplace le fichier si besoin. */
export async function reclassifyFiche(
  repo: RewritableRepo,
  currentPath: string,
  patch: Partial<Pick<Fiche['meta'], 'titre' | 'matiere' | 'niveau' | 'chapitre' | 'format'>>,
  opts: { force?: boolean } = {},
): Promise<{ path: string; fiche: Fiche; sha: string }> {
  const read = await repo.readFile(currentPath);
  const existing = JSON.parse(read.content) as Fiche;
  const nextMatiere = patch.matiere?.trim() || existing.meta.matiere;
  const nextNiveau = patch.niveau?.trim() || existing.meta.niveau;
  const nextChapitre = patch.chapitre !== undefined ? patch.chapitre.trim() : existing.meta.chapitre;
  const nextTitre = patch.titre?.trim() || existing.meta.titre;
  const nextFormat = patch.format ?? existing.meta.format;
  const updated: Fiche = {
    ...existing,
    meta: {
      ...existing.meta,
      titre: nextTitre,
      matiere: nextMatiere,
      niveau: nextNiveau,
      chapitre: nextChapitre,
      ...(nextFormat ? { format: nextFormat } : {}),
      ...(existing.meta.brief
        ? {
            brief: {
              ...existing.meta.brief,
              matiere: nextMatiere,
              niveau: nextNiveau,
              chapitre: nextChapitre || existing.meta.brief.chapitre,
              sujet: nextTitre || existing.meta.brief.sujet,
            },
          }
        : {}),
    },
  };
  const savedPath = await validerFiche(repo, updated, {
    baseSha: read.sha,
    oldPath: currentPath,
    force: opts.force,
  });
  const after = await repo.readFile(savedPath);
  return { path: savedPath, fiche: JSON.parse(after.content) as Fiche, sha: after.sha };
}

/** « Corriger avec Gemini » : relance la boucle avec la fiche actuelle et l'instruction ajoutées au message utilisateur. */
export function correctFiche(
  fiche: Fiche, instruction: string, prompt: { system: string; user: string }, deps: GenerateDeps,
): Promise<GenerateResult> {
  const brief: Brief = fiche.meta.brief ?? { id: slugify(fiche.meta.titre), matiere: fiche.meta.matiere, niveau: fiche.meta.niveau, chapitre: fiche.meta.chapitre, sujet: fiche.meta.titre };
  const user = `${prompt.user}\n\nFICHE ACTUELLE :\n${JSON.stringify(fiche)}\n\nINSTRUCTION DE CORRECTION : ${instruction}\nRenvoie le JSON COMPLET de la fiche corrigée.`;
  return generateFiche(brief, { system: prompt.system, user }, deps);
}
