import { extractJson } from '../gemini/json';
import type { GeminiFilePart, Msg } from '../gemini/client';
import { MAX_FICHE_TITRE_CHARS, titleHasFormula } from '../render/titleFit';
import type { Brief, Fiche, Problem } from '../types';

export type OverflowDetail = { page: number; extraPx: number; blocks: number };

export type GenerateDeps = {
  llm(messages: Msg[]): Promise<string>;
  validate(d: unknown): Problem[];
  lint(f: Fiche): Problem[];
  render(f: Fiche): { katexErrors: string[]; overflow: number[]; overflowDetails?: OverflowDetail[] };
};
/** Nombre maximal de tours de génération et de correction. */
export const MAX_TOURS = 4;
export type GenerateResult = {
  ok: boolean; tours: number; fiche?: Fiche; last?: string; problems: Problem[];
  /** Erreur qui a interrompu la boucle (quota, réseau, clé) : le dernier essai reste dans `last`. */
  error?: unknown;
};

/** Boucle de vérification : au plus `maxTours` tours ; les problèmes de chaque tour repartent au modèle. */
export async function generateFiche(
  brief: Brief, prompt: { system: string; user: string; files?: GeminiFilePart[] }, deps: GenerateDeps, maxTours = MAX_TOURS,
): Promise<GenerateResult> {
  let messages: Msg[] = [{ role: 'user', text: prompt.user, ...(prompt.files?.length ? { files: prompt.files } : {}) }];
  const isExhaustif = brief.densite === 'exhaustif';
  let last: string | undefined;
  let problems: Problem[] = [];
  for (let tour = 1; tour <= maxTours; tour++) {
    let raw: string;
    try {
      raw = await deps.llm([...messages]);
    } catch (error) {
      return { ok: false, tours: tour - 1, last, problems, error };
    }
    last = raw;
    problems = [];
    let data: unknown;
    try { data = extractJson(raw); } catch (e) { problems.push({ code: 'json', message: (e as Error).message }); }
    if (problems.length === 0) problems.push(...deps.validate(data));
    if (problems.length === 0) {
      const f = data as Fiche;
      const titreText = (f.meta?.titre ?? '').trim();
      const titreLen = titreText.length;
      if (titreLen > MAX_FICHE_TITRE_CHARS) {
        problems.push({
          code: 'schema',
          path: '/meta/titre',
          message: `titre trop long (${titreLen} caractères) : raccourcis-le à ${MAX_FICHE_TITRE_CHARS} caractères maximum pour qu’il tienne sur une seule ligne`,
        });
      }
      const formulaReason = titleHasFormula(titreText);
      if (formulaReason) {
        problems.push({
          code: 'lint',
          path: '/meta/titre',
          message: `titre avec formule interdit (${formulaReason}) : écris un titre en français pur sans symbole mathématique ni LaTeX`,
        });
      }
      problems.push(...deps.lint(f));
      const r = deps.render(f);
      problems.push(...r.katexErrors.map((message): Problem => ({ code: 'katex', message })));
      if (r.overflowDetails?.length) {
        problems.push(
          ...r.overflowDetails.map(
            (d): Problem => ({
              code: 'overflow',
              message: isExhaustif
                ? `débordement page ${d.page} (+${d.extraPx} px sur ${d.blocks} blocs) : DÉPLACE les derniers blocs vers une page supplémentaire sans supprimer de notions du cours`
                : `débordement page ${d.page} (+${d.extraPx} px sur ${d.blocks} blocs) : déplace les derniers blocs sur une page suivante ou allège`,
            }),
          ),
        );
      } else {
        problems.push(
          ...r.overflow.map(
            (p): Problem => ({
              code: 'overflow',
              message: isExhaustif
                ? `débordement page ${p} : déplace les derniers blocs vers une page supplémentaire sans supprimer de notions`
                : `débordement page ${p} : raccourcis ou découpe en deux pages`,
            }),
          ),
        );
      }
      if (problems.length === 0) return { ok: true, tours: tour, fiche: f, last: raw, problems: [] };
    }
    // Aux tours de correction, on ne renvoie plus les PDF binaires déjà lus au tour 1 ni les anciens brouillons complets :
    // fenêtre glissante compacte [demande texte, dernier essai, erreurs à corriger].
    messages = [
      { role: 'user', text: prompt.user },
      { role: 'model', text: raw },
      {
        role: 'user',
        text: `Corrige ces problèmes et renvoie le JSON COMPLET :\n- ${problems.map((p) => `${p.code}${p.path ? ` ${p.path}` : ''} : ${p.message}`).join('\n- ')}`,
      },
    ];
  }
  return { ok: false, tours: maxTours, last, problems };
}

export type MultiPartPromptInfo = { index: number; total: number; coveredTopics: string[] };

function tryRecoverFiche(raw: string | undefined): Fiche | undefined {
  if (!raw) return undefined;
  try {
    const parsed = extractJson(raw) as Partial<Fiche>;
    if (parsed && Array.isArray(parsed.pages) && parsed.pages.length > 0) {
      return parsed as Fiche;
    }
  } catch { /* JSON illisible */ }
  return undefined;
}

function batchTopics(batch: string[]): string[] {
  return batch
    .map((sec) => sec.match(/^##\s+(.+)$/m)?.[1]?.trim())
    .filter((t): t is string => Boolean(t));
}

/**
 * Génère une fiche exhaustive en plusieurs passes lorsqu'un cours dépasse la taille d'un lot confortable,
 * puis fusionne les pages dans l'ordre du cours sans limitation de nombre de pages.
 */
export async function generateMultiPartFiche(
  brief: Brief,
  batches: string[][],
  buildPartPrompt: (batch: string[], part: MultiPartPromptInfo | undefined, partBrief: Brief) => { system: string; user: string; files?: GeminiFilePart[] },
  deps: GenerateDeps,
  opts?: { maxTours?: number; onPart?: (index: number, total: number) => void },
): Promise<GenerateResult> {
  const maxTours = opts?.maxTours ?? MAX_TOURS;
  if (batches.length <= 1) {
    return generateFiche(brief, buildPartPrompt(batches[0] ?? [], undefined, brief), deps, maxTours);
  }

  const allPages: Fiche['pages'] = [];
  const allProblems: Problem[] = [];
  const coveredTopics: string[] = [];
  let firstMeta: Fiche['meta'] | undefined;
  let totalTours = 0;

  for (let i = 0; i < batches.length; i++) {
    opts?.onPart?.(i + 1, batches.length);
    const partBrief: Brief = brief;
    const partPrompt = buildPartPrompt(
      batches[i],
      { index: i + 1, total: batches.length, coveredTopics: [...coveredTopics] },
      partBrief,
    );
    const res = await generateFiche(partBrief, partPrompt, deps, maxTours);
    totalTours += res.tours;
    coveredTopics.push(...batchTopics(batches[i]));

    const partFiche = res.fiche ?? tryRecoverFiche(res.last);
    if (partFiche?.pages?.length) {
      if (!firstMeta && partFiche.meta) firstMeta = partFiche.meta;
      allPages.push(...partFiche.pages);
    }
    if (!res.ok) {
      for (const p of res.problems) {
        allProblems.push({ ...p, message: `[Partie ${i + 1}/${batches.length}] ${p.message}` });
      }
    }
    if (res.error) {
      if (allPages.length > 0) {
        const partial = assembleMergedFiche(brief, firstMeta, allPages);
        return { ok: false, tours: totalTours, fiche: partial, last: JSON.stringify(partial), problems: allProblems, error: res.error };
      }
      return { ok: false, tours: totalTours, last: res.last, problems: allProblems, error: res.error };
    }
  }

  if (allPages.length === 0) {
    return { ok: false, tours: totalTours, problems: allProblems };
  }

  const merged = assembleMergedFiche(brief, firstMeta, allPages);
  const finalProblems = [...allProblems, ...deps.validate(merged), ...deps.lint(merged)];
  return {
    ok: finalProblems.length === 0,
    tours: totalTours,
    fiche: merged,
    last: JSON.stringify(merged),
    problems: finalProblems,
  };
}

function assembleMergedFiche(brief: Brief, firstMeta: Fiche['meta'] | undefined, pages: Fiche['pages']): Fiche {
  const hasGraphe = pages.some((pg) => pg.blocks.some((b) => b.type === 'graphe'));
  return {
    schema_version: hasGraphe ? '1.2' : '1.1',
    meta: {
      titre: firstMeta?.titre || brief.sujet || brief.chapitre,
      matiere: brief.matiere,
      niveau: brief.niveau,
      chapitre: brief.chapitre,
      statut: 'a_verifier',
      format: brief.format ?? 'fiche',
      ...(firstMeta?.tags?.length ? { tags: firstMeta.tags } : {}),
      ...(firstMeta?.sources?.length ? { sources: firstMeta.sources } : {}),
      brief,
    },
    pages,
  };
}
