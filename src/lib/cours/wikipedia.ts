import { TruncatedError } from '../errors';
import { robustPost, type RobustCfg } from '../gemini/robust';
import { shouldAcceptRepairedMarkdown, splitCoursIntoChunks } from './repair';

export type WikiEntry = {
  slug: string;
  terms: string[];
  subjects?: ('philosophie' | 'histoire' | 'general')[];
};

const WIKI_BASE = 'https://fr.wikipedia.org/wiki/';

export function wikipediaUrl(slug: string): string {
  return `${WIKI_BASE}${encodeURIComponent(slug).replace(/%2F/g, '/')}`;
}

export function isWikipediaFriendlyMatiere(matiere?: string): boolean {
  const norm = (matiere ?? '').trim().toLowerCase();
  return norm === 'philosophie' || norm === 'histoire' || norm === 'lettres' || norm === 'culture';
}

export const WIKI_ENTRIES: WikiEntry[] = [
  // ───────── PHILOSOPHES & PENSEURS ─────────
  { slug: 'Socrate', terms: ['Socrate'], subjects: ['philosophie'] },
  { slug: 'Platon', terms: ['Platon'], subjects: ['philosophie'] },
  { slug: 'Aristote', terms: ['Aristote'], subjects: ['philosophie'] },
  { slug: 'Épicure', terms: ['Épicure', 'Epicure'], subjects: ['philosophie'] },
  { slug: 'Épictète', terms: ['Épictète', 'Epictète'], subjects: ['philosophie'] },
  { slug: 'Marc_Aurèle', terms: ['Marc Aurèle', 'Marc-Aurèle'], subjects: ['philosophie', 'histoire'] },
  { slug: 'Sénèque', terms: ['Sénèque'], subjects: ['philosophie'] },
  { slug: 'Augustin_d%27Hippone', terms: ['Saint Augustin', 'Augustin d’Hippone', "Augustin d'Hippone"], subjects: ['philosophie', 'histoire'] },
  { slug: 'Thomas_d%27Aquin', terms: ['Saint Thomas d’Aquin', "Saint Thomas d'Aquin", 'Thomas d’Aquin', "Thomas d'Aquin"], subjects: ['philosophie', 'histoire'] },
  { slug: 'Nicolas_Machiavel', terms: ['Nicolas Machiavel', 'Machiavel'], subjects: ['philosophie', 'histoire'] },
  { slug: 'Michel_de_Montaigne', terms: ['Michel de Montaigne', 'Montaigne'], subjects: ['philosophie', 'histoire'] },
  { slug: 'Étienne_de_La_Boétie', terms: ['Étienne de La Boétie', 'La Boétie'], subjects: ['philosophie', 'histoire'] },
  { slug: 'Thomas_Hobbes', terms: ['Thomas Hobbes', 'Hobbes'], subjects: ['philosophie', 'histoire'] },
  { slug: 'René_Descartes', terms: ['René Descartes', 'Descartes'], subjects: ['philosophie'] },
  { slug: 'Blaise_Pascal', terms: ['Blaise Pascal', 'Pascal'], subjects: ['philosophie'] },
  { slug: 'Baruch_Spinoza', terms: ['Baruch Spinoza', 'Spinoza'], subjects: ['philosophie'] },
  { slug: 'John_Locke', terms: ['John Locke', 'Locke'], subjects: ['philosophie', 'histoire'] },
  { slug: 'Gottfried_Wilhelm_Leibniz', terms: ['Gottfried Wilhelm Leibniz', 'Leibniz'], subjects: ['philosophie'] },
  { slug: 'David_Hume', terms: ['David Hume', 'Hume'], subjects: ['philosophie'] },
  { slug: 'Montesquieu', terms: ['Montesquieu'], subjects: ['philosophie', 'histoire'] },
  { slug: 'Voltaire', terms: ['Voltaire'], subjects: ['philosophie', 'histoire'] },
  { slug: 'Denis_Diderot', terms: ['Denis Diderot', 'Diderot'], subjects: ['philosophie', 'histoire'] },
  { slug: 'Jean-Jacques_Rousseau', terms: ['Jean-Jacques Rousseau', 'Rousseau'], subjects: ['philosophie', 'histoire'] },
  { slug: 'Emmanuel_Kant', terms: ['Emmanuel Kant', 'Kant'], subjects: ['philosophie'] },
  { slug: 'Georg_Wilhelm_Friedrich_Hegel', terms: ['Friedrich Hegel', 'Hegel'], subjects: ['philosophie'] },
  { slug: 'Arthur_Schopenhauer', terms: ['Arthur Schopenhauer', 'Schopenhauer'], subjects: ['philosophie'] },
  { slug: 'Alexis_de_Tocqueville', terms: ['Alexis de Tocqueville', 'Tocqueville'], subjects: ['philosophie', 'histoire'] },
  { slug: 'Søren_Kierkegaard', terms: ['Søren Kierkegaard', 'Kierkegaard'], subjects: ['philosophie'] },
  { slug: 'Karl_Marx', terms: ['Karl Marx', 'Marx'], subjects: ['philosophie', 'histoire'] },
  { slug: 'Friedrich_Engels', terms: ['Friedrich Engels', 'Engels'], subjects: ['philosophie', 'histoire'] },
  { slug: 'Friedrich_Nietzsche', terms: ['Friedrich Nietzsche', 'Nietzsche'], subjects: ['philosophie'] },
  { slug: 'Sigmund_Freud', terms: ['Sigmund Freud', 'Freud'], subjects: ['philosophie'] },
  { slug: 'Émile_Durkheim', terms: ['Émile Durkheim', 'Durkheim'], subjects: ['philosophie', 'histoire'] },
  { slug: 'Henri_Bergson', terms: ['Henri Bergson', 'Bergson'], subjects: ['philosophie'] },
  { slug: 'Edmund_Husserl', terms: ['Edmund Husserl', 'Husserl'], subjects: ['philosophie'] },
  { slug: 'Max_Weber', terms: ['Max Weber', 'Weber'], subjects: ['philosophie', 'histoire'] },
  { slug: 'Bertrand_Russell', terms: ['Bertrand Russell', 'Russell'], subjects: ['philosophie'] },
  { slug: 'Gaston_Bachelard', terms: ['Gaston Bachelard', 'Bachelard'], subjects: ['philosophie'] },
  { slug: 'Martin_Heidegger', terms: ['Martin Heidegger', 'Heidegger'], subjects: ['philosophie'] },
  { slug: 'Ludwig_Wittgenstein', terms: ['Ludwig Wittgenstein', 'Wittgenstein'], subjects: ['philosophie'] },
  { slug: 'Karl_Popper', terms: ['Karl Popper', 'Popper'], subjects: ['philosophie'] },
  { slug: 'Jean-Paul_Sartre', terms: ['Jean-Paul Sartre', 'Sartre'], subjects: ['philosophie'] },
  { slug: 'Hannah_Arendt', terms: ['Hannah Arendt', 'Arendt'], subjects: ['philosophie', 'histoire'] },
  { slug: 'Emmanuel_Levinas', terms: ['Emmanuel Levinas', 'Emmanuel Lévinas', 'Levinas', 'Lévinas'], subjects: ['philosophie'] },
  { slug: 'Maurice_Merleau-Ponty', terms: ['Maurice Merleau-Ponty', 'Merleau-Ponty'], subjects: ['philosophie'] },
  { slug: 'Simone_de_Beauvoir', terms: ['Simone de Beauvoir', 'Beauvoir'], subjects: ['philosophie', 'histoire'] },
  { slug: 'Simone_Weil', terms: ['Simone Weil'], subjects: ['philosophie', 'histoire'] },
  { slug: 'Albert_Camus', terms: ['Albert Camus', 'Camus'], subjects: ['philosophie', 'histoire'] },
  { slug: 'Paul_Ricœur', terms: ['Paul Ricœur', 'Paul Ricoeur', 'Ricœur'], subjects: ['philosophie'] },
  { slug: 'John_Rawls', terms: ['John Rawls', 'Rawls'], subjects: ['philosophie'] },
  { slug: 'Thomas_Kuhn', terms: ['Thomas Kuhn'], subjects: ['philosophie'] },
  { slug: 'Hans_Jonas', terms: ['Hans Jonas', 'Jonas'], subjects: ['philosophie'] },
  { slug: 'Michel_Foucault', terms: ['Michel Foucault', 'Foucault'], subjects: ['philosophie', 'histoire'] },
  { slug: 'Gilles_Deleuze', terms: ['Gilles Deleuze', 'Deleuze'], subjects: ['philosophie'] },
  { slug: 'Jürgen_Habermas', terms: ['Jürgen Habermas', 'Habermas'], subjects: ['philosophie'] },
  { slug: 'Pierre_Bourdieu', terms: ['Pierre Bourdieu', 'Bourdieu'], subjects: ['philosophie', 'histoire'] },
  { slug: 'Georges_Canguilhem', terms: ['Georges Canguilhem', 'Canguilhem'], subjects: ['philosophie'] },
  { slug: 'Averroès', terms: ['Averroès', 'Ibn Rochd'], subjects: ['philosophie', 'histoire'] },

  // ───────── CONCEPTS, COURANTS & ŒUVRES PHILOSOPHIQUES ─────────
  { slug: 'Allégorie_de_la_caverne', terms: ['allégorie de la caverne', 'mythe de la caverne'], subjects: ['philosophie'] },
  { slug: 'Maïeutique_(philosophie)', terms: ['maïeutique'], subjects: ['philosophie'] },
  { slug: 'Stoïcisme', terms: ['stoïcisme', 'stoïciens'], subjects: ['philosophie'] },
  { slug: 'Épicurisme', terms: ['épicurisme', 'épicuriens'], subjects: ['philosophie'] },
  { slug: 'Scepticisme_(philosophie)', terms: ['scepticisme'], subjects: ['philosophie'] },
  { slug: 'Rationalisme', terms: ['rationalisme'], subjects: ['philosophie'] },
  { slug: 'Empirisme', terms: ['empirisme'], subjects: ['philosophie'] },
  { slug: 'Idéalisme_(philosophie)', terms: ['idéalisme transcendantal', 'idéalisme'], subjects: ['philosophie'] },
  { slug: 'Phénoménologie', terms: ['phénoménologie'], subjects: ['philosophie'] },
  { slug: 'Existentialisme', terms: ['existentialisme'], subjects: ['philosophie'] },
  { slug: 'Utilitarisme', terms: ['utilitarisme'], subjects: ['philosophie'] },
  { slug: 'Contrat_social', terms: ['contrat social'], subjects: ['philosophie', 'histoire'] },
  { slug: 'État_de_nature', terms: ['état de nature'], subjects: ['philosophie'] },
  { slug: 'Impératif_catégorique', terms: ['impératif catégorique'], subjects: ['philosophie'] },
  { slug: 'Cogito_ergo_sum', terms: ['cogito ergo sum', 'cogito'], subjects: ['philosophie'] },
  { slug: 'Conatus', terms: ['conatus'], subjects: ['philosophie'] },
  { slug: 'Dialectique', terms: ['dialectique'], subjects: ['philosophie'] },
  { slug: 'Déterminisme', terms: ['déterminisme'], subjects: ['philosophie'] },
  { slug: 'Libre_arbitre', terms: ['libre arbitre', 'libre-arbitre'], subjects: ['philosophie'] },
  { slug: 'Nihilisme', terms: ['nihilisme'], subjects: ['philosophie'] },
  { slug: 'Aliénation_(marxisme)', terms: ['aliénation'], subjects: ['philosophie'] },
  { slug: 'Réfutabilité', terms: ['falsifiabilité', 'réfutabilité'], subjects: ['philosophie'] },
  { slug: 'Inconscient', terms: ['inconscient psychique', 'inconscient freudien'], subjects: ['philosophie'] },
  { slug: 'Banalité_du_mal', terms: ['banalité du mal'], subjects: ['philosophie', 'histoire'] },
  { slug: 'Bioéthique', terms: ['bioéthique'], subjects: ['philosophie'] },
  { slug: 'Léviathan_(Thomas_Hobbes)', terms: ['Léviathan'], subjects: ['philosophie'] },
  { slug: 'Critique_de_la_raison_pure', terms: ['Critique de la raison pure'], subjects: ['philosophie'] },
  { slug: 'Discours_de_la_méthode', terms: ['Discours de la méthode'], subjects: ['philosophie'] },
  { slug: 'Éthique_(Spinoza)', terms: ['Éthique de Spinoza'], subjects: ['philosophie'] },
  { slug: 'Phénoménologie_de_l%27esprit', terms: ['Phénoménologie de l’esprit', "Phénoménologie de l'esprit"], subjects: ['philosophie'] },

  // ───────── HISTOIRE, GÉOPOLITIQUE & FIGURES HISTORIQUES ─────────
  { slug: 'Renaissance', terms: ['Renaissance'], subjects: ['histoire'] },
  { slug: 'Humanisme', terms: ['Humanisme'], subjects: ['histoire', 'philosophie'] },
  { slug: 'Guerres_de_Religion_(France)', terms: ['guerres de Religion', 'Guerres de Religion'], subjects: ['histoire'] },
  { slug: 'Édit_de_Nantes', terms: ['Édit de Nantes', 'édit de Nantes'], subjects: ['histoire'] },
  { slug: 'Siècle_des_Lumières', terms: ['Siècle des Lumières', 'philosophie des Lumières'], subjects: ['histoire', 'philosophie'] },
  { slug: 'Révolution_française', terms: ['Révolution française'], subjects: ['histoire'] },
  { slug: 'Déclaration_des_droits_de_l%27homme_et_du_citoyen_de_1789', terms: ['Déclaration des droits de l’homme et du citoyen', "Déclaration des droits de l'homme et du citoyen", 'DDHC'], subjects: ['histoire', 'philosophie'] },
  { slug: 'Napoléon_Bonaparte', terms: ['Napoléon Bonaparte', 'Napoléon Ier'], subjects: ['histoire'] },
  { slug: 'Napoléon_III', terms: ['Napoléon III'], subjects: ['histoire'] },
  { slug: 'Congrès_de_Vienne', terms: ['Congrès de Vienne'], subjects: ['histoire'] },
  { slug: 'Révolution_industrielle', terms: ['Révolution industrielle', 'révolution industrielle'], subjects: ['histoire'] },
  { slug: 'Printemps_des_peuples', terms: ['Printemps des peuples'], subjects: ['histoire'] },
  { slug: 'Commune_de_Paris_(1871)', terms: ['Commune de Paris'], subjects: ['histoire'] },
  { slug: 'Troisième_République_(France)', terms: ['Troisième République', 'IIIe République'], subjects: ['histoire'] },
  { slug: 'Quatrième_République_(France)', terms: ['Quatrième République', 'IVe République'], subjects: ['histoire'] },
  { slug: 'Cinquième_République_(France)', terms: ['Cinquième République', 'Ve République'], subjects: ['histoire'] },
  { slug: 'Affaire_Dreyfus', terms: ['Affaire Dreyfus', 'affaire Dreyfus'], subjects: ['histoire'] },
  { slug: 'Loi_de_séparation_des_Églises_et_de_l%27État', terms: ['loi de 1905', 'séparation des Églises et de l’État', "séparation des Églises et de l'État"], subjects: ['histoire'] },
  { slug: 'Première_Guerre_mondiale', terms: ['Première Guerre mondiale', 'Grande Guerre'], subjects: ['histoire'] },
  { slug: 'Traité_de_Versailles', terms: ['Traité de Versailles', 'traité de Versailles'], subjects: ['histoire'] },
  { slug: 'Révolution_russe_de_1917', terms: ['Révolution russe', 'révolution d’Octobre', "révolution d'Octobre"], subjects: ['histoire'] },
  { slug: 'Krach_de_1929', terms: ['Krach de 1929', 'krach de 1929', 'Grande Dépression'], subjects: ['histoire'] },
  { slug: 'Front_populaire_(France)', terms: ['Front populaire'], subjects: ['histoire'] },
  { slug: 'Seconde_Guerre_mondiale', terms: ['Seconde Guerre mondiale'], subjects: ['histoire'] },
  { slug: 'Régime_de_Vichy', terms: ['régime de Vichy', 'Régime de Vichy'], subjects: ['histoire'] },
  { slug: 'Conférence_de_Yalta', terms: ['Conférence de Yalta', 'accords de Yalta'], subjects: ['histoire'] },
  { slug: 'Accords_de_Bretton_Woods', terms: ['Accords de Bretton Woods', 'accords de Bretton Woods', 'Bretton Woods'], subjects: ['histoire'] },
  { slug: 'Guerre_froide', terms: ['Guerre froide', 'guerre froide'], subjects: ['histoire'] },
  { slug: 'Plan_Marshall', terms: ['Plan Marshall', 'plan Marshall'], subjects: ['histoire'] },
  { slug: 'Rideau_de_fer', terms: ['Rideau de fer', 'rideau de fer'], subjects: ['histoire'] },
  { slug: 'Décolonisation', terms: ['décolonisation', 'Décolonisation'], subjects: ['histoire'] },
  { slug: 'Conférence_de_Bandung', terms: ['Conférence de Bandung', 'conférence de Bandung'], subjects: ['histoire'] },
  { slug: 'Construction_européenne', terms: ['construction européenne', 'Construction européenne'], subjects: ['histoire'] },
  { slug: 'Traité_de_Rome', terms: ['Traité de Rome', 'traité de Rome'], subjects: ['histoire'] },
  { slug: 'Traité_de_Maastricht', terms: ['Traité de Maastricht', 'traité de Maastricht'], subjects: ['histoire'] },
  { slug: 'Chute_du_mur_de_Berlin', terms: ['chute du mur de Berlin', 'Chute du mur de Berlin', 'mur de Berlin'], subjects: ['histoire'] },
  { slug: 'Trente_Glorieuses', terms: ['Trente Glorieuses'], subjects: ['histoire'] },
  { slug: 'Choc_pétrolier', terms: ['choc pétrolier', 'chocs pétroliers'], subjects: ['histoire'] },
  { slug: 'Mondialisation', terms: ['mondialisation'], subjects: ['histoire'] },
  { slug: 'Otto_von_Bismarck', terms: ['Otto von Bismarck', 'Bismarck'], subjects: ['histoire'] },
  { slug: 'Jean_Jaurès', terms: ['Jean Jaurès', 'Jaurès'], subjects: ['histoire'] },
  { slug: 'Georges_Clemenceau', terms: ['Georges Clemenceau', 'Clemenceau'], subjects: ['histoire'] },
  { slug: 'Vladimir_Ilitch_Lénine', terms: ['Lénine'], subjects: ['histoire'] },
  { slug: 'Joseph_Staline', terms: ['Joseph Staline', 'Staline'], subjects: ['histoire'] },
  { slug: 'Franklin_Delano_Roosevelt', terms: ['Franklin Delano Roosevelt', 'Franklin Roosevelt', 'Roosevelt'], subjects: ['histoire'] },
  { slug: 'Winston_Churchill', terms: ['Winston Churchill', 'Churchill'], subjects: ['histoire'] },
  { slug: 'Charles_de_Gaulle', terms: ['Charles de Gaulle', 'général de Gaulle'], subjects: ['histoire'] },
  { slug: 'Léon_Blum', terms: ['Léon Blum'], subjects: ['histoire'] },
  { slug: 'Jean_Moulin', terms: ['Jean Moulin'], subjects: ['histoire'] },
  { slug: 'Mao_Zedong', terms: ['Mao Zedong', 'Mao Tsé-toung'], subjects: ['histoire'] },
  { slug: 'Mikhaïl_Gorbatchev', terms: ['Mikhaïl Gorbatchev', 'Gorbatchev'], subjects: ['histoire'] },
  { slug: 'Simone_Veil', terms: ['Simone Veil'], subjects: ['histoire'] },
  { slug: 'Nelson_Mandela', terms: ['Nelson Mandela', 'Mandela'], subjects: ['histoire'] },
  { slug: 'Mohandas_Karamchand_Gandhi', terms: ['Mahatma Gandhi', 'Gandhi'], subjects: ['histoire'] },
  { slug: 'Keynésianisme', terms: ['keynésianisme'], subjects: ['histoire'] },
  { slug: 'John_Maynard_Keynes', terms: ['John Maynard Keynes', 'Keynes'], subjects: ['histoire'] },
  { slug: 'Taylorisme', terms: ['taylorisme'], subjects: ['histoire'] },
  { slug: 'Fordisme', terms: ['fordisme'], subjects: ['histoire'] },
];

type CompiledTerm = {
  term: string;
  termLower: string;
  slug: string;
  caseSensitive: boolean;
};

const COMPILED_TERMS: CompiledTerm[] = (() => {
  const list: CompiledTerm[] = [];
  for (const entry of WIKI_ENTRIES) {
    for (const term of entry.terms) {
      // Les noms propres courts (ex. "Pascal", "Kant") exigent la majuscule exacte pour éviter les faux positifs.
      const startsUpper = /^[A-ZÉÈÊÀÂÎÔÛÇ]/.test(term);
      const isSingleShort = !term.includes(' ') && !term.includes('-');
      list.push({
        term,
        termLower: term.toLowerCase(),
        slug: entry.slug,
        caseSensitive: startsUpper && isSingleShort,
      });
    }
  }
  return list.sort((a, b) => b.term.length - a.term.length);
})();

const WORD_CHAR_RE = /[\p{L}\p{N}_]/u;

function isWordBoundary(text: string, start: number, end: number): boolean {
  const prev = start > 0 ? text[start - 1] : '';
  const next = end < text.length ? text[end] : '';
  if (prev && WORD_CHAR_RE.test(prev)) return false;
  if (next && WORD_CHAR_RE.test(next)) return false;
  return true;
}

export type TextSegment =
  | { kind: 'text'; value: string }
  | { kind: 'wiki'; label: string; url: string; slug: string };

/**
 * Découpe un segment de texte brut en morceaux texte / liens Wikipédia
 * en ne liant que la première occurrence de chaque article dans `seenSlugs`.
 */
export function splitTextWithWikipediaLinks(
  text: string,
  seenSlugs: Set<string>,
): TextSegment[] {
  if (!text.trim()) return [{ kind: 'text', value: text }];

  const lower = text.toLowerCase();
  const out: TextSegment[] = [];
  let cursor = 0;
  let i = 0;

  while (i < text.length) {
    // Saute rapidement les espaces et ponctuations
    if (!WORD_CHAR_RE.test(text[i])) {
      i++;
      continue;
    }

    let matched: CompiledTerm | null = null;
    for (const item of COMPILED_TERMS) {
      if (seenSlugs.has(item.slug)) continue;
      if (i + item.term.length > text.length) continue;

      if (item.caseSensitive) {
        if (text.slice(i, i + item.term.length) !== item.term) continue;
      } else {
        if (lower.slice(i, i + item.term.length) !== item.termLower) continue;
      }

      if (!isWordBoundary(text, i, i + item.term.length)) continue;
      matched = item;
      break;
    }

    if (matched) {
      if (i > cursor) {
        out.push({ kind: 'text', value: text.slice(cursor, i) });
      }
      const label = text.slice(i, i + matched.term.length);
      seenSlugs.add(matched.slug);
      out.push({
        kind: 'wiki',
        label,
        url: wikipediaUrl(matched.slug),
        slug: matched.slug,
      });
      i += matched.term.length;
      cursor = i;
      continue;
    }

    // Avance jusqu'à la fin du mot courant pour ne pas tester en plein milieu d'un mot
    while (i < text.length && WORD_CHAR_RE.test(text[i])) i++;
  }

  if (cursor < text.length) {
    out.push({ kind: 'text', value: text.slice(cursor) });
  }
  return out;
}

export function buildWikipediaLinkPrompt(o: {
  md: string;
  title?: string;
  matiere?: string;
}): string {
  const subject = [o.matiere?.toUpperCase(), o.title].filter(Boolean).join(' · ');
  return [
    `Tu es professeur de CPGE et éditeur encyclopédique. Enrichis ce cours Markdown${subject ? ` (${subject})` : ''} en ajoutant des liens Wikipédia français pertinents sur les notions, penseurs, œuvres, événements, traités et doctrines mentionnés.`,
    'RÈGLES STRICTES :',
    '1. CONSERVE INTÉGRALEMENT le contenu du cours, les formules `$...$` / `$$...$$`, les schémas, les encadrés `> **...**` et tous les repères `<!-- page N -->`.',
    '2. Ajoute des liens Markdown de la forme `[terme exact du texte](https://fr.wikipedia.org/wiki/Titre_Article)` uniquement sur les références culturelles, philosophiques, historiques, géopolitiques ou scientifiques importantes (auteurs, œuvres, événements, traités, courants, concepts précis).',
    '3. NE LIE JAMAIS un même article deux fois : uniquement la PREMIÈRE occurrence pertinente dans le cours.',
    '4. Ne modifie PAS les titres `#` / `##`, ni l’intérieur des blocs de code ```` ``` ````, ni les formules `$...$`, ni les liens déjà existants `[...](...)`.',
    '5. Utilise exclusivement des URL `https://fr.wikipedia.org/wiki/...` exactes avec accents et underscores standards.',
    '',
    '=== COURS À ENRICHIR ===',
    o.md,
    '',
    'Réponds uniquement par le Markdown complet enrichi (sans balise ```markdown englobante ni commentaire).',
  ].join('\n');
}

export async function enrichCoursWikipediaWithGemini(o: {
  cfg: RobustCfg;
  md: string;
  title?: string;
  matiere?: string;
}): Promise<{ md: string; changed: boolean; linkedCount: number }> {
  const chunks = o.md.length > 9500 ? splitCoursIntoChunks(o.md, 9000) : [o.md];
  const beforeLinks = (o.md.match(/https:\/\/fr\.wikipedia\.org\/wiki\//g) ?? []).length;

  const runChunk = async (chunkMd: string, extraNote?: string) => {
    const prompt = extraNote ? `${buildWikipediaLinkPrompt({ ...o, md: chunkMd })}\n\n${extraNote}` : buildWikipediaLinkPrompt({ ...o, md: chunkMd });
    const res = await robustPost(o.cfg, {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.1, responseMimeType: 'text/plain' },
    });
    if (res.finishReason === 'MAX_TOKENS') {
      throw new TruncatedError('Réponse tronquée par Gemini lors de l’enrichissement Wikipédia.');
    }
    return res.text
      .trim()
      .replace(/^```(?:markdown|md)?\s*\n?/i, '')
      .replace(/\n?```\s*$/, '')
      .trim();
  };

  let finalMd: string;
  if (chunks.length <= 1) {
    const enriched = await runChunk(o.md);
    const accepted = shouldAcceptRepairedMarkdown(o.md, enriched);
    finalMd = accepted ? enriched : o.md;
  } else {
    const seenSlugs = new Set<string>();
    const outChunks: string[] = [];
    let truncatedCount = 0;

    for (const chunk of chunks) {
      const existing = [...chunk.matchAll(/https:\/\/fr\.wikipedia\.org\/wiki\/([^\s)\]]+)/g)].map((m) => m[1]);
      for (const s of existing) seenSlugs.add(s);

      try {
        const note = seenSlugs.size
          ? `Articles Wikipédia déjà liés dans les parties précédentes (ne pas les lier à nouveau) : ${[...seenSlugs].slice(0, 60).join(', ')}`
          : undefined;
        const candidate = await runChunk(chunk, note);
        const chosen = shouldAcceptRepairedMarkdown(chunk, candidate) ? candidate : chunk;
        for (const m of chosen.matchAll(/https:\/\/fr\.wikipedia\.org\/wiki\/([^\s)\]]+)/g)) {
          seenSlugs.add(m[1]);
        }
        outChunks.push(chosen);
      } catch (e) {
        if (e instanceof TruncatedError) {
          truncatedCount++;
          outChunks.push(chunk);
        } else {
          throw e;
        }
      }
    }

    if (truncatedCount === chunks.length) {
      throw new TruncatedError('Réponse tronquée par Gemini sur tous les tronçons Wikipédia.');
    }
    const joined = outChunks.join('\n\n').trim();
    finalMd = shouldAcceptRepairedMarkdown(o.md, joined) ? joined : o.md;
  }

  const afterLinks = (finalMd.match(/https:\/\/fr\.wikipedia\.org\/wiki\//g) ?? []).length;
  return {
    md: finalMd,
    changed: finalMd !== o.md,
    linkedCount: Math.max(0, afterLinks - beforeLinks),
  };
}
