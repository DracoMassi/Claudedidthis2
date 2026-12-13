import katex from 'katex';
import { MACROS } from '../render/macros';
import type { Problem, Statut } from '../types';

export type CoursMeta = { matiere: string; niveau: string; chapitre: string; source: string; statut: Statut };

/** Contrôles automatiques d'un cours transcrit : formules, titre, pages vides, passages illisibles. */
export function checkMarkdown(md: string): Problem[] {
  const out: Problem[] = [];
  const re = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(md)) !== null) {
    try {
      katex.renderToString(m[1] ?? m[2], { displayMode: m[1] !== undefined, macros: { ...MACROS }, throwOnError: true, strict: 'ignore' });
    } catch (e) { out.push({ code: 'katex', message: (e as Error).message }); }
  }
  if (!/^#\s+\S/m.test(md)) out.push({ code: 'lint', message: 'Aucun titre « # » trouvé (titre du chapitre)' });
  const marks = [...md.matchAll(/<!--\s*page\s+(\d+)\s*-->/g)];
  marks.forEach((mk, i) => {
    const debut = (mk.index ?? 0) + mk[0].length;
    const fin = i + 1 < marks.length ? (marks[i + 1].index ?? md.length) : md.length;
    if (md.slice(debut, fin).replace(/\s+/g, '').length < 10) out.push({ code: 'lint', message: `La page ${mk[1]} est vide ou presque` });
  });
  const n = (md.match(/\[illisible\]/g) ?? []).length;
  if (n > 0) out.push({ code: 'lint', message: `${n} passage${n > 1 ? 's' : ''} [illisible] à relire` });
  const nl = (md.match(/\[lot non transcrit/g) ?? []).length;
  if (nl > 0) out.push({ code: 'lint', message: `${nl} lot${nl > 1 ? 's' : ''} non transcrit${nl > 1 ? 's' : ''} : relance-le dans Imports en cours` });
  return out;
}

const yaml = (v: string): string => (/[:#"'\n]|^\s|\s$|^[-?!&*]/.test(v) ? JSON.stringify(v) : v);

/** Fichier cours : front matter de la spec §5.2 puis le Markdown. */
export function buildCoursMd(meta: CoursMeta, body: string): string {
  return `---\nmatiere: ${yaml(meta.matiere)}\nniveau: ${yaml(meta.niveau)}\nchapitre: ${yaml(meta.chapitre)}\nsource: ${yaml(meta.source)}\nstatut: ${meta.statut}\n---\n${body.trim()}\n`;
}

function unyaml(raw: string): string {
  const s = raw.trim();
  if (s.startsWith('"') && s.endsWith('"')) {
    try { return String(JSON.parse(s)); } catch { return s.slice(1, -1); }
  }
  if (s.startsWith("'") && s.endsWith("'")) return s.slice(1, -1);
  return s;
}

/** Extrait métadonnées YAML et corps Markdown d'un fichier `corpus/cours/*.md`. */
export function parseCoursMd(raw: string, fallback: Partial<CoursMeta> = {}): { meta: CoursMeta; body: string } {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  const base: CoursMeta = {
    matiere: fallback.matiere ?? 'maths',
    niveau: fallback.niveau ?? 'mpsi',
    chapitre: fallback.chapitre ?? '',
    source: fallback.source ?? 'cours édité',
    statut: fallback.statut ?? 'a_verifier',
  };
  if (!m) return { meta: base, body: raw };
  const lines = m[1].split(/\r?\n/);
  for (const line of lines) {
    const kv = line.match(/^([a-zA-Z_]+)\s*:\s*(.*)$/);
    if (!kv) continue;
    const [, k, v] = kv;
    const val = unyaml(v);
    if (k === 'matiere' && val) base.matiere = val;
    else if (k === 'niveau' && val) base.niveau = val;
    else if (k === 'chapitre') base.chapitre = val;
    else if (k === 'source') base.source = val;
    else if (k === 'statut' && (val === 'verifie' || val === 'a_verifier')) base.statut = val;
  }
  return { meta: base, body: m[2] };
}
