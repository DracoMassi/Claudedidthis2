import { slugify } from '../slug';
import type { CoursMeta } from './checks';

/** Un cours découpé par titres : chaque section garde son texte (Markdown), ses pages et ses formules. */
export type CoursSection = { id: string; titre: string; niveau: number; pages: number[]; texte: string; formules: string[] };
export type CoursJson = { version: 1; meta: CoursMeta; sections: CoursSection[] };

export const coursJsonPath = (m: Pick<CoursMeta, 'matiere' | 'chapitre'>): string => `corpus/cours-json/${m.matiere}/${slugify(m.chapitre)}.json`;

const HEAD = /^(#{1,4})\s+(.+?)\s*$/;
const PAGE = /<!--\s*page\s+(\d+)\s*-->/g;
const FORMULE = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;

/**
 * Version structurée d'un cours Markdown, pour fabriquer des fiches directement à partir de ses sections.
 * Pure et déterministe : aucune IA, le Markdown reste la source de vérité.
 */
export function coursToJson(meta: CoursMeta, body: string): CoursJson {
  const sections: CoursSection[] = [];
  const ids = new Set<string>();
  let page: number | undefined;
  type Cur = { titre: string; niveau: number; pages: Set<number>; lignes: string[] };
  let cur = null as Cur | null;
  const ouvrir = (titre: string, niveau: number) => {
    cur = { titre, niveau, pages: new Set(page !== undefined ? [page] : []), lignes: [] };
  };
  const fermer = () => {
    if (!cur) return;
    const texte = cur.lignes.join('\n').trim();
    if (!texte && cur.niveau !== 1) { cur = null; return; }
    const base = slugify(cur.titre) || 'section';
    let id = base;
    for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
    ids.add(id);
    const formules = [...new Set([...texte.matchAll(FORMULE)].map((m) => (m[1] ?? m[2]).trim()))].slice(0, 60);
    sections.push({ id, titre: cur.titre, niveau: cur.niveau, pages: [...cur.pages], texte, formules });
    cur = null;
  };
  let code = false;
  for (const raw of body.split(/\r?\n/)) {
    let ligne = raw;
    for (const m of raw.matchAll(PAGE)) { page = Number(m[1]); cur?.pages.add(page); }
    ligne = ligne.replace(PAGE, '').trimEnd();
    if (/^\s*```/.test(ligne)) code = !code;
    const h = code ? null : HEAD.exec(ligne);
    if (h) { fermer(); ouvrir(h[2], h[1].length); continue; }
    if (!cur) { if (!ligne.trim()) continue; ouvrir('Introduction', 1); }
    cur?.lignes.push(ligne);
  }
  fermer();
  return { version: 1, meta, sections };
}

/** Sections utilisables comme extraits de cours (hors titre de chapitre et sections vides). */
export function jsonSections(c: CoursJson): { titre: string; texte: string }[] {
  const corps = c.sections.filter((s) => s.niveau >= 2 && s.texte);
  return (corps.length ? corps : c.sections.filter((s) => s.texte)).map((s) => ({ titre: s.titre, texte: s.texte }));
}
