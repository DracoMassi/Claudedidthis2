import { jsonSections, type CoursJson } from '../cours/json';
import { NotFoundError } from '../errors';
import type { CorpusRepoLike } from '../storage/corpus';
import { loadIndex, type LibraryItem } from '../library/index';
import type { Db } from '../storage/db';
import type { Brief, Fiche, Statut } from '../types';
import { extractKeywords, normText, pickCourseSections, pickExamples } from './context';
import { splitSectionsWithIntro } from './sections';

export function coursStatut(md: string): Statut {
  const fm = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  return fm?.[1].match(/^statut:\s*(\w+)/m)?.[1] === 'verifie' ? 'verifie' : 'a_verifier';
}

function rankCourseItems(items: LibraryItem[], brief: Brief): LibraryItem[] {
  const targetedSet = new Set(brief.source_cours ?? []);
  const keywords = extractKeywords(
    [brief.chapitre, brief.sujet, ...(brief.contenu_obligatoire ?? [])].join(' '),
  );
  return items
    .map((item) => {
      const slugNorm = normText(item.slug.replace(/[-_]+/g, ' '));
      const slugHits = keywords.reduce((n, w) => n + (slugNorm.includes(w) ? 1 : 0), 0);
      const priority = (targetedSet.has(item.path) ? 1000 : 0) + slugHits * 10 + (item.statut === 'verifie' ? 1 : 0);
      return { item, priority };
    })
    .sort((a, b) => b.priority - a.priority)
    .map((x) => x.item);
}

/** Lit dans Fiches la charte, les fiches exemples (même matière) et les sections de cours utiles au brief. */
export async function loadSources(
  repo: Pick<CorpusRepoLike, 'readFile' | 'listTree'>, db: Db, brief: Brief,
): Promise<{ charte: string; examples: Fiche[]; sections: string[] }> {
  const items = await loadIndex(repo, db);
  let charte = '';
  try { charte = (await repo.readFile('charte.md')).content; } catch (e) { if (!(e instanceof NotFoundError)) throw e; }
  const fiches: Fiche[] = [];
  for (const i of items.filter((x) => x.kind === 'fiche' && x.matiere === brief.matiere).slice(0, 8)) {
    try { fiches.push(JSON.parse((await repo.readFile(i.path)).content) as Fiche); } catch { /* fichier illisible : ignoré */ }
  }

  const targetedSet = new Set(brief.source_cours ?? []);
  const hasTargeted = targetedSet.size > 0;
  const isExhaustif = brief.densite === 'exhaustif';
  const isDeepCourse = isExhaustif || (hasTargeted && brief.densite !== 'synthese');
  const maxCoursesToRead = Math.max(isDeepCourse ? 24 : 8, targetedSet.size);
  const allSubjectCourses = items.filter((x) => x.kind === 'cours' && x.matiere === brief.matiere);
  const targetedCourses = hasTargeted ? allSubjectCourses.filter((x) => targetedSet.has(x.path)) : [];
  const rankedCourses = (
    targetedCourses.length > 0
      ? targetedCourses
      : rankCourseItems(allSubjectCourses, brief)
  ).slice(0, maxCoursesToRead);

  const cours: { md?: string; sections?: { titre: string; texte: string }[]; statut: Statut; targeted?: boolean }[] = [];
  for (const i of rankedCourses) {
    const targeted = targetedSet.has(i.path);
    try {
      if (i.json) {
        // version structurée : sections déjà découpées, statut dans les métadonnées
        try {
          const j = JSON.parse((await repo.readFile(i.json)).content) as CoursJson;
          cours.push({ sections: jsonSections(j), statut: j.meta.statut === 'verifie' ? 'verifie' : 'a_verifier', targeted });
          continue;
        } catch { /* JSON illisible : on retombe sur le Markdown */ }
      }
      const md = (await repo.readFile(i.path)).content;
      cours.push({ sections: splitSectionsWithIntro(md), statut: coursStatut(md), targeted });
    } catch { /* ignoré */ }
  }

  // En mode exhaustif sans cours coché manuellement, les cours correspondants incluent toutes leurs sections dans l'ordre du chapitre.
  if (isExhaustif && !hasTargeted && cours.length > 0) {
    const keywords = extractKeywords([brief.chapitre, brief.sujet, ...(brief.contenu_obligatoire ?? [])].join(' '));
    for (const c of cours) {
      const fullText = normText((c.sections ?? []).map((s) => `${s.titre} ${s.texte}`).join(' '));
      if (keywords.length === 0 || keywords.some((w) => fullText.includes(w))) {
        c.targeted = true;
      }
    }
  }

  const maxSections = isDeepCourse ? Infinity : brief.densite === 'synthese' ? 4 : 10;
  const maxChars = isDeepCourse ? 450_000 : brief.densite === 'synthese' ? 9_000 : 32_000;
  return {
    charte,
    examples: pickExamples(fiches, brief, 2),
    sections: pickCourseSections(cours, brief, maxSections, maxChars),
  };
}
