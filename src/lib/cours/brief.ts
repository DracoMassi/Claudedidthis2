import { slugify } from '../slug';
import type { Brief } from '../types';

const unquote = (v: string) => v.trim().replace(/^(['"])(.*)\1$/, '$2');

/** Brief prérempli pour fabriquer une fiche à partir d'un cours enregistré (métadonnées de l'en-tête, sinon chemin du fichier). */
export function coursBrief(md: string, item: { matiere: string; slug: string; path?: string }): Brief {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(md)?.[1] ?? '';
  const get = (k: string) => { const m = new RegExp(`^${k}:\\s*(.+)$`, 'm').exec(fm); return m ? unquote(m[1]) : ''; };
  const chapitre = get('chapitre') || item.slug.replace(/-/g, ' ');
  return {
    id: slugify(chapitre) || item.slug,
    matiere: get('matiere') || item.matiere,
    niveau: get('niveau') || 'mpsi',
    chapitre,
    sujet: chapitre,
    densite: 'exhaustif',
    ...(item.path ? { source_cours: [item.path] } : {}),
  };
}
