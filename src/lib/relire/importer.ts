import { extractJson } from '../gemini/json';
import { validateFiche } from '../schema/validate';
import { slugify } from '../slug';
import type { Draft } from '../storage/db';
import type { Fiche } from '../types';

const isFiche = (x: unknown): x is Fiche =>
  typeof x === 'object' && x !== null && Array.isArray((x as Fiche).pages) && typeof (x as Fiche).meta === 'object' && (x as Fiche).meta !== null;

/**
 * Fabrique un brouillon à partir d'un JSON, valide ou non, sans rien écrire sur GitHub.
 * - une fiche : brouillon « à relire », avec la liste de ses problèmes ;
 * - autre chose (JSON cassé, liste de blocs…) : brouillon incomplet qui garde le texte tel quel, à corriger dans Relire.
 */
export function draftFromJson(text: string, now = Date.now()): Draft {
  let data: unknown;
  try { data = extractJson(text); } catch { data = undefined; }
  if (!isFiche(data)) {
    const message = data === undefined
      ? "Ce texte n'est pas du JSON valide : corrige-le dans Relire"
      : "Ce JSON n'est pas une fiche (il manque « meta » ou « pages ») : corrige-le dans Relire";
    return { id: `import-${now.toString(36)}`, fiche: null, raw: text, problems: [{ code: 'json', message }], updatedAt: now };
  }
  const fiche: Fiche = { ...data, meta: { ...data.meta, statut: 'a_verifier' } };
  return { id: `import-${slugify(fiche.meta.titre || 'fiche')}-${now.toString(36)}`, fiche, brief: fiche.meta.brief, problems: validateFiche(fiche), updatedAt: now };
}
