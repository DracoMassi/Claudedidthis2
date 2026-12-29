import katex from 'katex';
import 'katex/contrib/mhchem';
import { isProgramNiveau, matchProgramEntries } from '../generate/programmes';
import { MACROS } from '../render/macros';
import type { Problem, Statut } from '../types';
import { detectDuplicateSections } from './mathPdfKit';

export type CoursMeta = { matiere: string; niveau: string; chapitre: string; source: string; statut: Statut };

function isEscaped(s: string, idx: number): boolean {
  let bs = 0;
  for (let k = idx - 1; k >= 0 && s[k] === '\\'; k--) bs++;
  return bs % 2 === 1;
}

function stripMarkdownCode(md: string): string {
  const lines = md.split(/\r?\n/);
  const out: string[] = [];
  let inFence = false;
  let inFigure = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!inFence && /^:::figure\s*$/i.test(trimmed)) {
      inFigure = true;
      out.push('');
      continue;
    }
    if (inFigure) {
      if (trimmed === ':::') inFigure = false;
      out.push('');
      continue;
    }
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      out.push('');
      continue;
    }
    if (inFence) {
      out.push('');
      continue;
    }
    out.push(line.replace(/`[^`\n]+`/g, ' '));
  }
  return out.join('\n');
}

function extractMathSegments(s: string): { segments: { expr: string; display: boolean }[]; orphelins: number[] } {
  const orphelins: number[] = [];
  const segments: { expr: string; display: boolean }[] = [];
  let i = 0;
  while (i < s.length) {
    if (s[i] === '$' && !isEscaped(s, i)) {
      if (s.startsWith('$$', i)) {
        let j = i + 2;
        while (j < s.length) {
          if (s.startsWith('$$', j) && !isEscaped(s, j)) break;
          j++;
        }
        if (j < s.length && j > i + 2) {
          segments.push({ expr: s.slice(i + 2, j), display: true });
          i = j + 2;
          continue;
        }
        orphelins.push(i);
        i += 2;
        continue;
      } else {
        let j = i + 1;
        while (j < s.length && s[j] !== '\n') {
          if (s[j] === '$' && !isEscaped(s, j)) break;
          j++;
        }
        if (j < s.length && s[j] === '$' && j > i + 1) {
          segments.push({ expr: s.slice(i + 1, j), display: false });
          i = j + 1;
          continue;
        }
        orphelins.push(i);
      }
    }
    i++;
  }
  return { segments, orphelins };
}

/** Consigne partagée par l'import (transcribe.ts) et la réparation (repair.ts) pour exécuter et retirer les ordres écrits pour l'IA. */
export const INLINE_AI_DIRECTIVE_RULE =
  'CONSIGNES ADRESSÉES À L’IA DANS LE DOCUMENT : si le cours contient une note écrite par l’étudiant pour une IA (ex. « Gemini, fais… », « Gémini, écris… », « Claude, complète… », « si Gemini/Claude lit ça, démontre-le… », « [IA : …] »), EXÉCUTE réellement cette demande à l’endroit exact (rédige la démonstration, complète les cas triviaux, trace le schéma SVG, explique ou corrige le point demandé avec rigueur) et SUPPRIME intégralement la phrase-consigne : elle ne doit JAMAIS être recopiée dans le cours final.';

const INLINE_AI_DIRECTIVE_PATTERNS: RegExp[] = [
  /si\s+(?:gemini|g[eé]mini|claude|l['’]?ia|chatgpt)\s*[»"']?\s+lit\s+(?:ça|ca|ceci|ce\s+cours)/i,
  /\b(?:gemini|g[eé]mini|claude)\s*[»"']?\s*[:,]\s*(?:fais|fait|ecris|écris|ecrit|écrit|complete|complète|redige|rédige|demontre|démontre|montre|ajoute|trace|dessine|corrige|explique|detaille|détaille|donne|mets|fais-le|fais-moi)/i,
  /\b(?:gemini|g[eé]mini|claude)\s*[»"']?\s+(?:fais|fait|ecris|écris|ecrit|écrit|complete|complète|redige|rédige|demontre|démontre|trace|dessine|corrige|explique|detaille|détaille)\b/i,
  /\[\s*(?:gemini|g[eé]mini|claude|ia)\s*[:,-][^\]]{3,}\]/i,
];

/** Repère les consignes adressées à Gemini/Claude/IA restées recopiées dans le Markdown d'un cours. */
export function detectInlineAiDirectives(md: string): { line: number; snippet: string }[] {
  const prose = stripMarkdownCode(md);
  const lines = prose.split('\n');
  const hits: { line: number; snippet: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || /^<!--/.test(raw)) continue;
    // Ignore le contenu à l'intérieur des formules $...$ / $$...$$
    const withoutMath = raw.replace(/\$\$[\s\S]*?\$\$/g, ' ').replace(/\$[^$\n]+\$/g, ' ');
    if (INLINE_AI_DIRECTIVE_PATTERNS.some((re) => re.test(withoutMath))) {
      hits.push({ line: i + 1, snippet: raw.length > 90 ? `${raw.slice(0, 89)}…` : raw });
    }
  }
  return hits;
}

function normPlain(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

const HP_ALLOWED_CONTEXT = /hors[\s-]?programme|\bhp\b|culture\s+g[eé]n[eé]rale|pour\s+aller\s+plus\s+loin/i;

/**
 * Extrait les termes discriminants d'une ligne hors-programme du BO (noms propres composés,
 * acronymes techniques, mots spécialisés) pour limiter les faux positifs.
 */
function extractDistinctiveHpTerms(hpLine: string): string[] {
  const candidates = new Set<string>();
  const parens = hpLine.matchAll(/\b([A-Z][a-zà-öø-ÿ]+-[A-Z][a-zà-öø-ÿ]+|[A-Z]{3,6})\b/g);
  for (const m of parens) {
    const t = m[1];
    if (!/^(PDF|MPSI|PCSI|PTSI|PSI|MP|BO|CPGE|S2I|ITC|SQL|API|HTML|CSS|SVG|JSON|DOM|CPU|RAM|LED)$/.test(t)) {
      candidates.add(t);
    }
  }
  const knownMarkers = [
    'Cantor-Bernstein',
    'Lebesgue',
    'Banach',
    'Hahn-Banach',
    'Zorn',
    'Jordan',
    'Sylvester',
    'Galois',
    'Stokes',
    'Green-Riemann',
    'Baire',
    'Stone-Weierstrass',
    'Ascoli',
    'ZFC',
    'Carathéodory',
    'Riemann-Lebesgue',
    'Cholesky',
    'Schrödinger',
    'Dirac',
    'Heaviside',
  ];
  const lineNorm = normPlain(hpLine);
  for (const mk of knownMarkers) {
    if (lineNorm.includes(normPlain(mk))) candidates.add(mk);
  }
  return [...candidates];
}

/**
 * Contrôles déterministes d'intégrité éditoriale (#13 hors-BO, #17 preuves/exercices orphelins & renvois cassés).
 * Fonction pure, sans appel IA.
 */
export function checkCoursIntegrity(md: string, opts?: { matiere?: string; niveau?: string }): Problem[] {
  const out: Problem[] = [];
  const prose = stripMarkdownCode(md);
  const lines = prose.split('\n');

  // 1) Preuves / démonstrations orphelines (aucun énoncé théorème/proposition/lemme/corollaire/exercice juste avant)
  const STATEMENT_RE = /\b(theoreme|proposition|lemme|corollaire|propriete|exercice|exo|question|probleme|application|exemple|remarque|methode|fait|formule|relation|loi|principe)\b/;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!/^>?\s*\*\*(?:Démonstration|Demonstration|Preuve)\b/i.test(line)) continue;
    let foundContext = false;
    let lookback = 0;
    for (let j = i - 1; j >= 0 && lookback < 14; j--) {
      const prev = lines[j].trim();
      if (!prev || /^<!--/.test(prev) || prev === '---') continue;
      lookback++;
      if (STATEMENT_RE.test(normPlain(prev))) {
        foundContext = true;
        break;
      }
      if (/^#{1,2}\s+/.test(prev)) break;
    }
    if (!foundContext) {
      out.push({
        code: 'lint',
        message: `Démonstration orpheline (ligne ${i + 1}) : aucun énoncé (théorème, proposition, lemme…) détecté juste avant.`,
      });
    }
  }

  // 2) Exercices numérotés sans corrigé / indication / bloc masqué
  const exoSections: { num: string; title: string; hasSolution: boolean }[] = [];
  const headingMatches = [...prose.matchAll(/^(#{2,4})\s+(Exercice\s+(\d+)\b[^\n]*)$/gim)];
  headingMatches.forEach((m, idx) => {
    const start = (m.index ?? 0) + m[0].length;
    const rawEnd = idx + 1 < headingMatches.length ? (headingMatches[idx + 1].index ?? prose.length) : prose.length;
    let body = prose.slice(start, rawEnd);
    // Coupe avant un éventuel nouvel énoncé de cours (Théorème, Définition, Proposition…)
    const nextStatement = body.search(/^\s*(?:>\s*)?\*\*(?:Th[eé]or[eè]me|D[eé]finition|Proposition|Lemme|Corollaire|Propri[eé]t[eé])\b/im);
    if (nextStatement > 0) body = body.slice(0, nextStatement);
    const hasSolution = /\b(?:corrig[eé]|solutions?|r[eé]ponses?|indications?)(?![a-zà-öø-ÿ])|:::masque/i.test(body);
    exoSections.push({ num: m[3], title: m[2].trim(), hasSolution });
  });
  const orphanExos = exoSections.filter((e) => !e.hasSolution);
  if (orphanExos.length > 0 && orphanExos.length < exoSections.length) {
    out.push({
      code: 'lint',
      message: `${orphanExos.length} exercice${orphanExos.length > 1 ? 's' : ''} sans corrigé ni indication détecté${orphanExos.length > 1 ? 's' : ''} (${orphanExos.map((e) => `Ex. ${e.num}`).join(', ')}).`,
    });
  }

  // 3) Renvois numérotés cassés (uniquement lorsqu'au moins 1 élément numéroté de même type est défini dans le cours)
  const checkRefKind = (label: string, defRe: RegExp, refRe: RegExp) => {
    const defined = new Set<string>();
    for (const m of prose.matchAll(defRe)) defined.add(String(Number(m[1])));
    if (defined.size === 0) return;
    const broken = new Set<string>();
    for (const m of prose.matchAll(refRe)) {
      const n = String(Number(m[1]));
      if (!defined.has(n)) broken.add(n);
    }
    if (broken.size > 0) {
      out.push({
        code: 'lint',
        message: `Renvoi potentiellement cassé vers ${label} ${[...broken].sort((a, b) => Number(a) - Number(b)).join(', ')}.`,
      });
    }
  };
  checkRefKind(
    'l’exercice',
    /^(?:#{2,4}\s+|>\s*\*\*|\*\*)Exercice\s+(\d+)\b/gim,
    /\b(?:voir|cf\.?|d['’]apr[eè]s)\s+l['’]?\s*(?:exercice|exo)\s+(\d+)\b/gi,
  );
  checkRefKind(
    'le théorème',
    /^(?:#{2,4}\s+|>\s*\*\*|\*\*)Th[eé]or[eè]me\s+(\d+)\b/gim,
    /\b(?:voir|cf\.?|d['’]apr[eè]s)\s+le\s+th[eé]or[eè]me\s+(\d+)\b/gi,
  );
  checkRefKind(
    'la figure',
    /^(?:#{2,4}\s+|>\s*\*\*|\*\*|Figure\s+|Fig\.?\s*)?Figure\s+(\d+)\b/gim,
    /\b(?:voir|cf\.?)\s+la\s+fig(?:ure|\.)?\s+(\d+)\b/gi,
  );

  // 4) Détection déterministe hors-BO selon la filière et la matière actives
  if (opts?.niveau && opts?.matiere && isProgramNiveau(opts.niveau)) {
    const matched = matchProgramEntries(opts.matiere, opts.niveau, prose.slice(0, 800), 3);
    const flagged = new Set<string>();
    for (const entry of matched) {
      for (const hp of entry.horsProgramme) {
        for (const term of extractDistinctiveHpTerms(hp)) {
          const termRe = new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
          const hitLine = lines.find((ln) => termRe.test(ln) && !HP_ALLOWED_CONTEXT.test(ln));
          if (hitLine && !flagged.has(term)) {
            flagged.add(term);
            out.push({
              code: 'lint',
              message: `Point hors-programme potentiel (${opts.niveau.toUpperCase()} — ${entry.titre}) : « ${term} ». Vérifie qu’il est bien marqué comme remarque ou hors-BO.`,
            });
          }
        }
      }
    }
  }

  return out;
}

/** Contrôles automatiques d'un cours transcrit : formules, titre, pages vides, passages illisibles, consignes IA restées en clair, intégrité et hors-BO. */
export function checkMarkdown(md: string, opts?: { matiere?: string; niveau?: string }): Problem[] {
  const out: Problem[] = [];
  const prose = stripMarkdownCode(md);
  const { segments, orphelins } = extractMathSegments(prose);
  for (const i of orphelins) {
    out.push({ code: 'katex', message: `« $ » non fermé, ligne ${prose.slice(0, i).split('\n').length} : ${prose.slice(i, i + 40).split('\n')[0]}` });
  }
  for (const seg of segments) {
    try {
      katex.renderToString(seg.expr, { displayMode: seg.display, macros: { ...MACROS }, throwOnError: true, strict: 'ignore' });
    } catch (e) { out.push({ code: 'katex', message: (e as Error).message }); }
  }
  if (!/^#\s+\S/m.test(prose)) out.push({ code: 'lint', message: 'Aucun titre « # » trouvé (titre du chapitre)' });
  const marks = [...md.matchAll(/<!--\s*page\s+(\d+)\s*-->/g)];
  marks.forEach((mk, i) => {
    const debut = (mk.index ?? 0) + mk[0].length;
    const fin = i + 1 < marks.length ? (marks[i + 1].index ?? md.length) : md.length;
    if (md.slice(debut, fin).replace(/\s+/g, '').length < 10) out.push({ code: 'lint', message: `La page ${mk[1]} est vide ou presque` });
  });
  const n = (prose.match(/\[illisible\]/g) ?? []).length;
  if (n > 0) out.push({ code: 'lint', message: `${n} passage${n > 1 ? 's' : ''} [illisible] à relire` });
  const nl = (prose.match(/\[lot non transcrit/g) ?? []).length;
  if (nl > 0) out.push({ code: 'lint', message: `${nl} lot${nl > 1 ? 's' : ''} non transcrit${nl > 1 ? 's' : ''} : relance-le dans Imports en cours` });
  for (const dir of detectInlineAiDirectives(md)) {
    out.push({
      code: 'lint',
      message: `Consigne IA restée recopiée (ligne ${dir.line}) : « ${dir.snippet} » — lance « Réparer / Enrichir avec Gemini » pour l’exécuter et la supprimer.`,
    });
  }
  for (const dup of detectDuplicateSections(md)) {
    out.push({
      code: 'lint',
      message: `Section dupliquée (${dup.count}×) : « ${dup.title} » (lignes ${dup.lines.join(', ')})`,
    });
  }
  out.push(...checkCoursIntegrity(md, opts));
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
  const m = raw.replace(/^\uFEFF/, '').match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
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
