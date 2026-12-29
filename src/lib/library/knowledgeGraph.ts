import type { CorpusMap } from '../storage/corpus';
import type { Statut } from '../types';
import { extractSearchableBody, normalizeSearchText } from './fullTextSearch';
import { itemDisplayTitle, type LibraryItem } from './index';

export type KnowledgeLinkKind = 'explicit' | 'notion' | 'theme';

export type KnowledgeNode = {
  id: string;
  item: LibraryItem;
  title: string;
  matiere: string;
  kind: 'fiche' | 'cours';
  statut?: Statut;
  chapitre: string;
  degree: number;
  x: number;
  y: number;
  radius: number;
};

export type KnowledgeEdge = {
  id: string;
  source: string;
  target: string;
  kind: KnowledgeLinkKind;
  weight: number;
  terms: string[];
};

export type KnowledgeGraph = {
  nodes: KnowledgeNode[];
  edges: KnowledgeEdge[];
  width: number;
  height: number;
};

const STOPWORDS = new Set([
  'dans', 'pour', 'avec', 'sans', 'sous', 'vers', 'chez', 'entre', 'comme', 'mais', 'donc', 'alors', 'ainsi', 'puis',
  'plus', 'moins', 'tres', 'bien', 'tout', 'tous', 'toute', 'toutes', 'cette', 'ceci', 'cela', 'ceux', 'celles', 'sont',
  'etre', 'avoir', 'faire', 'peut', 'peuvent', 'doit', 'doivent', 'soit', 'soient', 'sera', 'seront', 'etait', 'avait',
  'nous', 'vous', 'elle', 'elles', 'leurs', 'leur', 'notre', 'votre', 'meme', 'autre', 'autres', 'aussi', 'encore',
  'apres', 'avant', 'pendant', 'depuis', 'selon', 'contre', 'parce', 'quand', 'lorsque', 'comment', 'pourquoi', 'chaque',
  'quelque', 'quelques', 'plusieurs', 'aucun', 'aucune', 'rien', 'jamais', 'toujours', 'souvent', 'exemple', 'exemples',
  'exercice', 'exercices', 'cours', 'fiche', 'fiches', 'chapitre', 'section', 'partie', 'point', 'points', 'methode',
  'methodes', 'definition', 'definitions', 'theoreme', 'theoremes', 'propriete', 'proprietes', 'corollaire', 'lemme',
  'demonstration', 'preuve', 'remarque', 'remarques', 'attention', 'piege', 'pieges', 'resultat', 'resultats', 'donne',
  'donnee', 'donnees', 'montrer', 'determiner', 'calculer', 'verifier', 'definir', 'rappeler', 'utiliser', 'trouver',
  'ecrire', 'obtenir', 'deduire', 'etudier', 'noter', 'notes', 'page', 'pages', 'figure', 'schema', 'graphe', 'tableau',
  'ligne', 'texte', 'frac', 'left', 'right', 'text', 'mathbb', 'mathrm', 'begin', 'end', 'aligned', 'cases', 'pmatrix',
  'quad', 'qquad', 'cdot', 'times', 'alpha', 'beta', 'gamma', 'delta', 'lambda', 'omega', 'theta', 'sigma', 'varphi',
  'infty', 'forall', 'exists', 'equiv', 'approx', 'ldots', 'cdots', 'sqrt', 'true', 'false', 'null', 'meta', 'blocs',
  'titre', 'matiere', 'niveau', 'format', 'statut', 'source', 'legende', 'axes', 'courbes', 'style', 'plein', 'tirets',
  'parametres', 'valeur', 'label', 'composants', 'serie', 'parallele', 'type', 'position', 'cpge', 'mpsi', 'pcsi',
]);

const FRONTMATTER_RE = /^---\s*\n[\s\S]*?\n---\s*(?:\n|$)/;

function extractChapitre(item: LibraryItem, rawContent: string): string {
  if (!rawContent) return '';
  if (item.kind === 'fiche') {
    try {
      const parsed = JSON.parse(rawContent) as { meta?: { chapitre?: unknown; theme?: unknown } };
      const c = parsed.meta?.chapitre ?? parsed.meta?.theme;
      return typeof c === 'string' ? c.trim() : '';
    } catch {
      return '';
    }
  }
  const fm = rawContent.match(FRONTMATTER_RE);
  if (!fm) return '';
  const line = fm[0].match(/^(?:chapitre|chapter|theme)\s*:\s*(.+)$/im);
  return line ? line[1].trim().replace(/^["']|["']$/g, '') : '';
}

function extractTerms(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  const norm = normalizeSearchText(text);
  const tokens = norm.match(/[a-z][a-z0-9]{3,24}/g) ?? [];
  for (const tok of tokens) {
    if (STOPWORDS.has(tok)) continue;
    if (/^\d+$/.test(tok)) continue;
    counts.set(tok, (counts.get(tok) ?? 0) + 1);
  }
  return counts;
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Construit le graphe de connaissances réel à partir du corpus :
 * - `explicit` : citation directe d'un autre titre, slug ou lien `[[slug]]`
 * - `notion` : termes scientifiques et théorèmes rares partagés (pondération IDF)
 * - `theme` : même matière & chapitre proche (ex. cours et sa fiche associée)
 */
export function buildKnowledgeGraph(
  items: LibraryItem[],
  corpusMap: CorpusMap,
  opts?: { width?: number; height?: number },
): KnowledgeGraph {
  const width = opts?.width ?? 960;
  const height = opts?.height ?? 600;
  if (items.length === 0) return { nodes: [], edges: [], width, height };

  const docs = items.map((item) => {
    const raw = corpusMap[item.path]?.content ?? '';
    const title = itemDisplayTitle(item);
    const chapitre = extractChapitre(item, raw);
    const body = extractSearchableBody(item, raw);
    const fullText = `${title} ${chapitre} ${item.slug.replace(/[-_]+/g, ' ')} ${body}`;
    const normBody = normalizeSearchText(body);
    const normRaw = normalizeSearchText(raw);
    const termCounts = extractTerms(fullText);
    const chapterTokens = new Set(
      normalizeSearchText(`${chapitre} ${item.slug.replace(/[-_]+/g, ' ')}`)
        .match(/[a-z][a-z0-9]{2,}/g)
        ?.filter((t) => !STOPWORDS.has(t)) ?? [],
    );
    return {
      item,
      title,
      normTitle: normalizeSearchText(title),
      normSlug: normalizeSearchText(item.slug),
      chapitre,
      normBody,
      normRaw,
      termCounts,
      chapterTokens,
    };
  });

  // Fréquence documentaire (DF) pour ne retenir que les notions discriminantes
  const df = new Map<string, number>();
  for (const d of docs) {
    for (const term of d.termCounts.keys()) {
      df.set(term, (df.get(term) ?? 0) + 1);
    }
  }

  const maxDf = docs.length <= 2 ? docs.length : Math.max(2, Math.floor(docs.length * 0.65));
  const docTopTerms = docs.map((d) => {
    const weighted: { term: string; score: number }[] = [];
    for (const [term, tf] of d.termCounts.entries()) {
      const docFreq = df.get(term) ?? 1;
      if (docFreq < 2 || docFreq > maxDf) continue;
      const idf = Math.log(1 + docs.length / docFreq);
      weighted.push({ term, score: (1 + Math.log(tf)) * idf });
    }
    weighted.sort((a, b) => b.score - a.score);
    return new Map(weighted.slice(0, 28).map((w) => [w.term, w.score]));
  });

  const edgeMap = new Map<string, KnowledgeEdge>();
  const addEdge = (a: number, b: number, kind: KnowledgeLinkKind, weight: number, terms: string[]) => {
    const i = Math.min(a, b);
    const j = Math.max(a, b);
    const id = `${docs[i].item.path}<->${docs[j].item.path}`;
    const prev = edgeMap.get(id);
    if (!prev || weight > prev.weight || (kind === 'explicit' && prev.kind !== 'explicit')) {
      const mergedTerms = [...new Set([...(prev?.terms ?? []), ...terms])].slice(0, 4);
      edgeMap.set(id, {
        id,
        source: docs[i].item.path,
        target: docs[j].item.path,
        kind: prev?.kind === 'explicit' ? 'explicit' : kind,
        weight: prev ? Math.max(prev.weight, weight) : weight,
        terms: mergedTerms,
      });
    }
  };

  for (let i = 0; i < docs.length; i++) {
    for (let j = i + 1; j < docs.length; j++) {
      const a = docs[i];
      const b = docs[j];

      // 1. Lien explicite ([[slug]], slug exact ou titre exact >= 6 car.)
      const aMentionsB =
        (b.normSlug.length >= 4 && (a.normRaw.includes(`[[${b.normSlug}]]`) || a.normRaw.includes(b.item.path.toLowerCase())))
        || (b.normTitle.length >= 6 && a.normBody.includes(b.normTitle));
      const bMentionsA =
        (a.normSlug.length >= 4 && (b.normRaw.includes(`[[${a.normSlug}]]`) || b.normRaw.includes(a.item.path.toLowerCase())))
        || (a.normTitle.length >= 6 && b.normBody.includes(a.normTitle));
      if (aMentionsB || bMentionsA) {
        addEdge(i, j, 'explicit', 3, [aMentionsB ? b.title : a.title]);
        continue;
      }

      // 2. Même chapitre / fiche compagnon d'un cours dans la même matière
      const sameMatiere = a.item.matiere === b.item.matiere;
      const sharedChapTerms = [...a.chapterTokens].filter((t) => b.chapterTokens.has(t));
      if (sameMatiere && (sharedChapTerms.length >= 1 && (a.item.kind !== b.item.kind || sharedChapTerms.length >= 2))) {
        addEdge(i, j, 'theme', 1.4 + sharedChapTerms.length * 0.4, sharedChapTerms.slice(0, 3));
        continue;
      }

      // 3. Notions scientifiques partagées (pondérées IDF)
      const termsA = docTopTerms[i];
      const termsB = docTopTerms[j];
      const shared: { term: string; score: number }[] = [];
      let totalScore = 0;
      for (const [term, scoreA] of termsA.entries()) {
        const scoreB = termsB.get(term);
        if (scoreB !== undefined) {
          const s = Math.min(scoreA, scoreB);
          shared.push({ term, score: s });
          totalScore += s;
        }
      }
      const minShared = sameMatiere ? 2 : 3;
      if (shared.length >= minShared && totalScore >= (sameMatiere ? 1.8 : 2.8)) {
        shared.sort((x, y) => y.score - x.score);
        addEdge(i, j, 'notion', Math.min(2.6, 0.7 + totalScore * 0.3), shared.slice(0, 3).map((s) => s.term));
      } else if (sameMatiere && docs.length <= 24) {
        // Lien thématique léger pour regrouper visuellement une même matière si peu de documents
        addEdge(i, j, 'theme', 0.65, [a.item.matiere]);
      }
    }
  }

  // Limite douce du nombre d'arêtes par nœud pour éviter un plat de spaghettis sur de gros corpus
  const allEdges = [...edgeMap.values()].sort((x, y) => y.weight - x.weight);
  const perNodeCount = new Map<string, number>();
  const keptEdges: KnowledgeEdge[] = [];
  for (const e of allEdges) {
    if (e.kind === 'explicit') {
      keptEdges.push(e);
      perNodeCount.set(e.source, (perNodeCount.get(e.source) ?? 0) + 1);
      perNodeCount.set(e.target, (perNodeCount.get(e.target) ?? 0) + 1);
      continue;
    }
    const ca = perNodeCount.get(e.source) ?? 0;
    const cb = perNodeCount.get(e.target) ?? 0;
    if (ca >= 5 || cb >= 5) continue;
    keptEdges.push(e);
    perNodeCount.set(e.source, ca + 1);
    perNodeCount.set(e.target, cb + 1);
  }

  const degree = new Map<string, number>();
  for (const e of keptEdges) {
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
  }

  // Placement initial déterministe groupé par matière
  const sortedIndices = docs.map((_, idx) => idx).sort((a, b) => {
    const mc = docs[a].item.matiere.localeCompare(docs[b].item.matiere, 'fr');
    if (mc !== 0) return mc;
    return docs[a].title.localeCompare(docs[b].title, 'fr');
  });

  const cx = width / 2;
  const cy = height / 2;
  const initRadius = Math.min(width, height) * (docs.length === 1 ? 0 : docs.length <= 6 ? 0.28 : 0.36);
  const nodes: KnowledgeNode[] = new Array(docs.length);

  sortedIndices.forEach((docIdx, order) => {
    const d = docs[docIdx];
    const angle = (order / Math.max(1, docs.length)) * Math.PI * 2 - Math.PI / 2;
    const jitter = ((hashSeed(d.item.path) % 100) / 100 - 0.5) * 26;
    const deg = degree.get(d.item.path) ?? 0;
    nodes[docIdx] = {
      id: d.item.path,
      item: d.item,
      title: d.title,
      matiere: d.item.matiere,
      kind: d.item.kind,
      statut: d.item.statut,
      chapitre: d.chapitre,
      degree: deg,
      x: cx + Math.cos(angle) * (initRadius + jitter),
      y: cy + Math.sin(angle) * (initRadius + jitter * 0.7),
      radius: Math.min(26, 13 + Math.sqrt(deg) * 3.5 + (d.item.kind === 'cours' ? 2 : 0)),
    };
  });

  runForceLayout(nodes, keptEdges, width, height);

  return { nodes, edges: keptEdges, width, height };
}

function runForceLayout(nodes: KnowledgeNode[], edges: KnowledgeEdge[], width: number, height: number): void {
  if (nodes.length <= 1) return;
  const byId = new Map(nodes.map((n, i) => [n.id, i]));
  const vx = new Float64Array(nodes.length);
  const vy = new Float64Array(nodes.length);
  const cx = width / 2;
  const cy = height / 2;
  const iterations = Math.min(180, Math.max(90, 220 - nodes.length * 2));
  const repulsion = nodes.length > 24 ? 5200 : 8400;
  const pad = 58;

  for (let iter = 0; iter < iterations; iter++) {
    const temp = 1 - iter / iterations;
    const fx = new Float64Array(nodes.length);
    const fy = new Float64Array(nodes.length);

    // Répulsion pairwise
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        let dx = nodes[j].x - nodes[i].x;
        let dy = nodes[j].y - nodes[i].y;
        let dist2 = dx * dx + dy * dy;
        if (dist2 < 1) {
          dx = 1;
          dy = 0.5;
          dist2 = 1.25;
        }
        const dist = Math.sqrt(dist2);
        const minSep = nodes[i].radius + nodes[j].radius + 42;
        const force = repulsion / dist2 + (dist < minSep ? (minSep - dist) * 0.45 : 0);
        const ux = dx / dist;
        const uy = dy / dist;
        fx[i] -= ux * force;
        fy[i] -= uy * force;
        fx[j] += ux * force;
        fy[j] += uy * force;
      }
    }

    // Ressorts le long des arêtes
    for (const e of edges) {
      const si = byId.get(e.source);
      const ti = byId.get(e.target);
      if (si === undefined || ti === undefined) continue;
      const dx = nodes[ti].x - nodes[si].x;
      const dy = nodes[ti].y - nodes[si].y;
      const dist = Math.max(1, Math.sqrt(dx * dx + dy * dy));
      const ideal = e.kind === 'explicit' ? 115 : e.kind === 'theme' ? 135 : 160;
      const k = 0.045 * e.weight;
      const f = (dist - ideal) * k;
      const ux = dx / dist;
      const uy = dy / dist;
      fx[si] += ux * f;
      fy[si] += uy * f;
      fx[ti] -= ux * f;
      fy[ti] -= uy * f;
    }

    // Gravité douce vers le centre
    for (let i = 0; i < nodes.length; i++) {
      fx[i] += (cx - nodes[i].x) * 0.018;
      fy[i] += (cy - nodes[i].y) * 0.022;
      vx[i] = (vx[i] + fx[i] * 0.25) * 0.78;
      vy[i] = (vy[i] + fy[i] * 0.25) * 0.78;
      const maxStep = 24 * temp + 3;
      nodes[i].x += Math.max(-maxStep, Math.min(maxStep, vx[i]));
      nodes[i].y += Math.max(-maxStep, Math.min(maxStep, vy[i]));
      nodes[i].x = Math.max(pad, Math.min(width - pad, nodes[i].x));
      nodes[i].y = Math.max(pad, Math.min(height - pad, nodes[i].y));
    }
  }
}
