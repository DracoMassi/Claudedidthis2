import type { Block, Fiche } from '../types';

/**
 * Figures rendues par matplotlib / Graphviz (dossier figures/ en Python).
 * Un bloc `graphe`, `circuit` ou `sysml` DÉCRIT la figure ; le champ `rendu` en est le dessin (SVG), mis en cache avec
 * l'empreinte de la description. Si la description change, l'empreinte ne correspond plus : le dessin périmé n'est jamais
 * affiché (le graphe retombe sur le tracé de secours de l'appli, un circuit sur un message « à rendre »).
 */
export const RENDER_VERSION = 1; // même valeur que figures/common.py (un test vérifie l'égalité)
export const FIGURE_TYPES = ['graphe', 'circuit', 'sysml'] as const;
export type Rendu = { hash: string; svg: string; w?: number };
const NOT_IN_HASH = new Set(['rendu', 'legende', 'largeur']);

/** JSON canonique : clés triées, sans espaces (mêmes sorties que `canon` en Python). */
export function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canon(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

/** Hachage 53 bits (cyrb53), identique à `cyrb53` en Python. */
export function cyrb53(s: string): number {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

export function specHash(b: Block): string {
  const spec: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(b)) if (!NOT_IN_HASH.has(k)) spec[k] = v;
  return cyrb53(canon({ v: RENDER_VERSION, b: spec })).toString(16);
}

/** Largeur demandée (30 à 100 % de la page) ou null pour la taille par défaut. */
export function largeurPct(b: Block): number | null {
  const n = b.largeur;
  return typeof n === 'number' && Number.isFinite(n) ? Math.min(100, Math.max(30, Math.round(n))) : null;
}

export const isFigure = (b: Block): boolean => (FIGURE_TYPES as readonly string[]).includes(b.type);

/** Le dessin du bloc s'il correspond à sa description actuelle, sinon null. */
export function renduValide(b: Block): Rendu | null {
  const r = b.rendu as Partial<Rendu> | undefined;
  return r && typeof r.svg === 'string' && r.hash === specHash(b) ? (r as Rendu) : null;
}

/** Copie de la fiche sans les dessins (lourds, inutiles pour un modèle de langage). */
export function stripRendu<T>(x: T): T {
  if (Array.isArray(x)) return x.map(stripRendu) as unknown as T;
  if (x && typeof x === 'object') {
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(x as Record<string, unknown>)) if (k !== 'rendu') o[k] = stripRendu(v);
    return o as T;
  }
  return x;
}

/** Blocs figure dont le dessin manque ou est périmé : [chemin, type]. Un graphe sans dessin reste affiché (tracé de secours). */
export function figuresARendre(f: Fiche): { path: string; type: string }[] {
  const out: { path: string; type: string }[] = [];
  f.pages.forEach((pg, i) => pg.blocks.forEach((b, j) => {
    if (isFigure(b) && !renduValide(b)) out.push({ path: `/pages/${i}/blocks/${j}`, type: b.type });
  }));
  return out;
}
