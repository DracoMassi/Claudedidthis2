import katex from 'katex';
import 'katex/contrib/mhchem';
import { isProgramNiveau, matchProgramEntries } from '../generate/programmes';
import { MACROS } from '../render/macros';
import type { Problem, Statut } from '../types';
import { detectDuplicateSections } from './mathPdfKit';

export type CoursMeta = { matiere: string; niveau: string; chapitre: string; source: string; statut: Statut };

/** Ouverture tolérante d'un bloc figure : `:::figure`, `::::figure`, `::: figure Légende`, `:::figure : Légende`. Le groupe 1 est la légende éventuelle sur la même ligne. */
export const FIGURE_BLOCK_OPEN_RE = /^:{3,4}\s*figure\b[ \t]*[:\-–—]?[ \t]*(.*)$/i;
/** Ouverture tolérante d'un bloc masquable : `:::spoiler Titre`, `::::masque`, `::: corrige`. Groupe 1 = type, groupe 2 = titre. */
export const SPOILER_BLOCK_OPEN_RE = /^:{3,4}\s*(spoiler|masque|demo|corrige)\b[ \t]*[:\-–—]?[ \t]*(.*)$/i;
/** Fermeture d'un bloc `:::` (3 ou 4 deux-points, seule sur la ligne). */
export const COLON_BLOCK_CLOSE_RE = /^:{3,4}\s*$/;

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
    if (!inFence && FIGURE_BLOCK_OPEN_RE.test(trimmed)) {
      inFigure = true;
      out.push('');
      continue;
    }
    if (inFigure) {
      if (COLON_BLOCK_CLOSE_RE.test(trimmed)) inFigure = false;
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

/**
 * Consigne de format partagée par tous les chemins qui font produire du Markdown de cours
 * (transcription, réparation, mise en page PDF, Wikipédia, khôlles/TD/fusion).
 * Une fence englobante fait rendre tout le cours en bloc de code brut : elle est interdite.
 */
export const MARKDOWN_FORMAT_RULE =
  'FORMAT DE SORTIE STRICT : réponds par le Markdown BRUT du cours, sans aucune balise de code englobante (jamais de ```markdown, ```md ni ``` autour du cours ; les ``` sont réservés aux blocs svg/circuit/graphe/chimie/chrono et au vrai code). Aucun préambule ni commentaire (« Voici… »). La première ligne est le marqueur <!-- page N --> ou le titre #. Formules : $…$ en ligne, $$…$$ en bloc sur leurs propres lignes avec une ligne vide avant/après ; jamais \\(…\\) ni \\[…\\] ; environnements autorisés : aligned, cases, pmatrix/bmatrix, array ; \\text{…} et \\mathrm{…} uniquement dans les $…$ ; espèces chimiques en \\ce{…} ou $\\text{Cl}^-$ ; titres # à #### en début de ligne, sans indentation ; un calcul multi-étapes = un bloc aligned, une égalité par ligne (\\\\). Conteneurs ::: : réservés aux blocs :::figure, :::spoiler et :::masque, toujours fermés par une ligne ::: seule ; jamais de ::: seul, jamais d’autre conteneur (:::note, :::info…) ; la légende d’un schéma [Figure : …] doit être reprise telle quelle, mot pour mot, quand tu la réécris.';

const UNWRAP_FENCE_LANGS = new Set(['', 'markdown', 'md', 'mdx', 'mkd', 'mdown', 'latex', 'tex', 'text']);
const FENCE_LINE_RE = /^\s*(`{3,})\s*([A-Za-z][A-Za-z0-9_-]*)?\s*$/;

/** Vrai si un contenu ressemble à un cours Markdown (titre, marqueur de page, formules, liste + formules, conteneur :::). */
export function looksLikeCoursMarkdown(content: string): boolean {
  const hasFormula = /\$\$[\s\S]+?\$\$/.test(content) || /\$[^$\n]+\$/.test(content);
  return (
    /^\s*#{1,4}\s+\S/m.test(content) ||
    /<!--\s*page\s+\d+\s*-->/i.test(content) ||
    hasFormula ||
    (/^\s*:{3,4}\s*\S/m.test(content) && /^\s*[-*]\s+\S/m.test(content))
  );
}

function fenceContentLooksLikeCours(content: string): boolean {
  return looksLikeCoursMarkdown(content);
}

type WrappedFence = { start: number; end: number; content: string };

/**
 * Repère la première fence englobante de type markdown/md/latex/tex/text/sans langage
 * dont le contenu est un cours (titre, marqueur de page ou formules), où qu'elle soit
 * dans la réponse (préambule ou marqueur de page avant la fence inclus).
 * Les fences internes svg/circuit/graphe/chimie/chrono/code sont traversées sans fermer l'englobante.
 */
function findWrappedMarkdownFence(lines: string[]): WrappedFence | null {
  for (let start = 0; start < lines.length; start++) {
    const open = lines[start].match(FENCE_LINE_RE);
    if (!open) continue;
    const openTicks = open[1].length;
    const lang = (open[2] ?? '').toLowerCase();
    if (!UNWRAP_FENCE_LANGS.has(lang)) {
      // Fence typée (svg, python…) : sauter tout le bloc, sa fermeture ``` nue
      // ne doit pas être prise pour l'ouverture d'une fence englobante.
      let j = start + 1;
      while (j < lines.length) {
        const m = lines[j].match(FENCE_LINE_RE);
        if (m && !(m[2] ?? '') && m[1].length >= openTicks) break;
        j++;
      }
      start = j;
      continue;
    }

    let innerLang: string | null = null;
    let innerTicks = 0;
    let end = -1;
    for (let i = start + 1; i < lines.length; i++) {
      const m = lines[i].match(FENCE_LINE_RE);
      if (!m) continue;
      const ticks = m[1].length;
      const inner = (m[2] ?? '').toLowerCase();
      if (innerLang !== null) {
        if (inner === '' && ticks >= innerTicks) innerLang = null;
        continue;
      }
      if (inner === '') {
        // Fermeture de l'englobante : au moins autant de backticks que l'ouverture.
        // Une fence nue plus courte est du contenu (fermeture d'une fence interne d'un wrapper ````).
        if (ticks >= openTicks) {
          end = i;
          break;
        }
        continue;
      }
      // Fence interne typée (svg, circuit, python…) : elle se refermera sur un ``` nu.
      // Plus courte que l'englobante (````markdown … ```svg … ````) : simple contenu.
      if (ticks < openTicks) continue;
      innerLang = inner;
      innerTicks = ticks;
    }
    if (end === -1) {
      // Fence jamais refermée (réponse tronquée, fermeture consommée par une fence interne),
      // y compris fence nue sans langage : on déballe jusqu'à la fin si le contenu est un cours.
      end = lines.length;
    }
    const content = lines.slice(start + 1, end).join('\n');
    if (fenceContentLooksLikeCours(content)) return { start, end, content };
    // Pas un cours : on reprend la recherche après ce bloc pour ne pas déballer un vrai exemple.
    start = end;
  }
  return null;
}

/** Vrai si le Markdown contient un cours enveloppé dans une balise de code englobante. */
export function hasWrappedMarkdownFence(md: string): boolean {
  return findWrappedMarkdownFence(md.replace(/\r\n/g, '\n').split('\n')) !== null;
}

/**
 * Nettoie les conteneurs `:::` : les blocs connus (figure/spoiler/masque/demo/corrige) sont
 * normalisés (`::::figure Légende` → `:::figure` + ligne `caption:`), les conteneurs inconnus
 * (`:::note`…) sont déballés (contenu conservé), les `:::` orphelins sont retirés.
 * Le contenu des fences de code (```svg, ```python…) n'est jamais touché.
 */
export function cleanColonContainers(md: string): string {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  const stack: ('known' | 'unknown')[] = [];
  let inCode = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('```')) {
      inCode = !inCode;
      out.push(line);
      continue;
    }
    if (inCode) {
      out.push(line);
      continue;
    }
    const fig = trimmed.match(FIGURE_BLOCK_OPEN_RE);
    if (fig) {
      stack.push('known');
      out.push(':::figure');
      const caption = fig[1].trim();
      if (caption) out.push(`caption: ${caption}`);
      continue;
    }
    const spoiler = trimmed.match(SPOILER_BLOCK_OPEN_RE);
    if (spoiler) {
      stack.push('known');
      const title = spoiler[2].trim();
      out.push(`:::${spoiler[1].toLowerCase()}${title ? ` ${title}` : ''}`);
      continue;
    }
    if (COLON_BLOCK_CLOSE_RE.test(trimmed)) {
      const top = stack.pop();
      if (top === 'known') out.push(':::');
      // Orphelin ou fermeture d'un conteneur inconnu déballé : la ligne disparaît.
      continue;
    }
    if (/^:{3,4}\s*[A-Za-zÀ-ÿ]/.test(trimmed)) {
      // Conteneur inconnu (:::note, :::info…) : on déballe, le contenu se rend normalement.
      stack.push('unknown');
      continue;
    }
    out.push(line);
  }
  return out.join('\n');
}

/**
 * Déballe les fences englobantes markdown/md/mdx/latex/tex/text/sans langage (3 backticks ou plus,
 * refermées ou non) contenant un cours, où qu'elles soient (préambule « Voici… » en tête retiré
 * si le cours commence par un titre ou un marqueur de page), puis nettoie les conteneurs `:::`.
 * Ne touche jamais aux blocs svg/circuit/graphe/chimie/chrono/code.
 */
export function unwrapMarkdownFence(md: string): string {
  let lines = md.replace(/\r\n/g, '\n').split('\n');
  for (let pass = 0; pass < 4; pass++) {
    const found = findWrappedMarkdownFence(lines);
    if (!found) break;
    const before = lines.slice(0, found.start);
    const after = found.end < lines.length ? lines.slice(found.end + 1) : [];
    const beforeText = before.join('\n').trim();
    const dropPreamble =
      beforeText.length > 0 &&
      beforeText.length <= 200 &&
      !/^\s*#{1,4}\s/m.test(beforeText) &&
      !/<!--\s*page\s+\d+\s*-->/i.test(beforeText) &&
      /^(?:voici|here is|here's)\b/i.test(beforeText) &&
      /^\s*(?:#{1,4}\s|<!--\s*page\s+\d+\s*-->)/m.test(found.content.trimStart());
    lines = [...(dropPreamble ? [] : before), ...found.content.split('\n'), ...after];
  }
  return cleanColonContainers(lines.join('\n'));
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
  if (hasWrappedMarkdownFence(md)) {
    out.push({
      code: 'lint',
      message: 'Cours enveloppé dans une balise de code (```markdown) : il se rendrait en texte brut, la balise englobante doit être retirée.',
    });
  }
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
