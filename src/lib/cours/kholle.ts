import { toBase64 } from '../bytes';
import { robustPost, type RobustCfg } from '../gemini/robust';

export type RssItem = {
  title: string;
  link: string;
  description: string;
  pubDate?: string;
  category: 'kholle' | 'td' | 'cours' | 'autre';
};

export type S2iResource = {
  title: string;
  theme: string;
  url: string;
  description: string;
};

/** Ressources pédagogiques MPSI sur le site S2I de Franck Achard (Lycée Lakanal). */
export const S2I_ACHARD_MPSI_BASE_URL = 'http://s2i.cpge.achard.free.fr';
export const S2I_ACHARD_MPSI_RESOURCES: S2iResource[] = [
  {
    title: 'Accueil S2I — MPSI',
    theme: 'Portail',
    url: 'http://s2i.cpge.achard.free.fr/',
    description: 'Accès direct aux cours, TD, TP et fiches de synthèse S2I pour la filière MPSI.',
  },
  {
    title: 'Automatique & asservissements',
    theme: 'MPSI — S2I',
    url: 'http://s2i.cpge.achard.free.fr/',
    description: 'SLCI, transformée de Laplace, schémas-blocs, réponses temporelles et fréquentielles (Bode).',
  },
  {
    title: 'Cinématique & statique graphique/analytique',
    theme: 'MPSI — S2I',
    url: 'http://s2i.cpge.achard.free.fr/',
    description: 'Torseur cinématique, liaisons, fermeture géométrique et principe fondamental de la statique.',
  },
  {
    title: 'Ingénierie système & SysML',
    theme: 'MPSI — S2I',
    url: 'http://s2i.cpge.achard.free.fr/',
    description: 'Diagrammes d’exigences, cas d’utilisation, blocs internes et chaînes d’énergie / d’information.',
  },
];

function classifyRssTitle(title: string, desc: string): RssItem['category'] {
  const hay = `${title} ${desc}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/kholle|colle|programme de colle|programme de kholle/.test(hay)) return 'kholle';
  if (/\btd\b|exercices|feuille|corrige|dm\b|ds\b/.test(hay)) return 'td';
  if (/cours|chapitre|poly|resume/.test(hay)) return 'cours';
  return 'autre';
}

function safeHttpUrl(url: string): string {
  const t = url.trim();
  return /^https?:\/\//i.test(t) ? t : '';
}

function stripTags(raw: string): string {
  return raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Parseur XML RSS 2.0 / Atom côté client (aucun innerHTML, validation stricte des liens HTTP/HTTPS). */
export function parseRssXml(xmlText: string): RssItem[] {
  const text = xmlText.trim();
  if (!text) return [];

  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(text, 'text/xml');
    const parseErr = doc.querySelector('parsererror');
    if (!parseErr) {
      const nodes = [...doc.querySelectorAll('item, entry')];
      return nodes.map((node) => {
        const title = (node.querySelector('title')?.textContent ?? '').trim();
        const linkEl = node.querySelector('link');
        const link = safeHttpUrl(linkEl?.getAttribute('href') || linkEl?.textContent || '');
        const descRaw = node.querySelector('description, summary, content')?.textContent ?? '';
        const description = stripTags(descRaw);
        const pubDate = (node.querySelector('pubDate, updated, published')?.textContent ?? '').trim() || undefined;
        return {
          title: title || 'Sans titre',
          link,
          description,
          pubDate,
          category: classifyRssTitle(title, description),
        };
      });
    }
  }

  // Repli léger sans DOMParser (environnement test Node)
  const items: RssItem[] = [];
  const itemMatches = text.match(/<item[\s\S]*?<\/item>/gi) ?? [];
  for (const block of itemMatches) {
    const pick = (tag: string) => {
      const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
      return (m?.[1] ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim();
    };
    const title = stripTags(pick('title')) || 'Sans titre';
    const link = safeHttpUrl(pick('link'));
    const description = stripTags(pick('description'));
    const pubDate = stripTags(pick('pubDate')) || undefined;
    items.push({ title, link, description, pubDate, category: classifyRssTitle(title, description) });
  }
  return items;
}

/** Valide qu'une URL RSS est bien HTTP(S) avant stockage ou tentative de chargement. */
export function isValidRssUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export type InlineBinaryFile = { name: string; mime: string; data: Uint8Array };

function cleanMd(raw: string): string {
  return raw.trim().replace(/^```(?:markdown|md)?\s*\n?/i, '').replace(/\n?```\s*$/, '').trim();
}

function buildFileParts(files: InlineBinaryFile[], maxBytes = 15 * 1024 * 1024): unknown[] {
  const parts: unknown[] = [];
  let total = 0;
  for (const f of files) {
    if (total + f.data.byteLength > maxBytes) break;
    total += f.data.byteLength;
    parts.push({ inlineData: { mimeType: f.mime || 'application/pdf', data: toBase64(f.data) } });
  }
  return parts;
}

/** Construit un programme de khôlle interactif (questions de cours + démonstrations masquables). */
export async function buildKholleSheetWithGemini(o: {
  cfg: RobustCfg;
  matiere: string;
  titre: string;
  textInput: string;
  files?: InlineBinaryFile[];
}): Promise<string> {
  const prompt = [
    `Tu es professeur de CPGE MPSI. Transforme ce programme de khôlle (${o.matiere} — « ${o.titre} ») en un DOCUMENT DE RÉVISION INTERACTIF en Markdown prêt pour le mode Tapotement.`,
    `RÈGLES STRICTES :`,
    `- Respecte scrupuleusement le plan (# Titre, ## I. ..., ### A. ...).`,
    `- Pour chaque QUESTION DE COURS ou RÉSULTAT EXIGIBLE, écris d'abord l'énoncé / la question visible, puis place IMMÉDIATEMENT la démonstration ou réponse dans un bloc masquable :`,
    `  > **Démonstration.** ... (ou > **Réponse.** ...)`,
    `- Ajoute les pièges classiques en > **Piège.** ... (également masquables au tapotement).`,
    `- Écris toutes les formules en LaTeX propre entre $...$ ou $$...$$.`,
    `- N'omets aucune question de cours ni hypothèse du programme fourni.`,
    o.textInput.trim() ? `=== TEXTE DU PROGRAMME DE KHÔLLE ===\n${o.textInput.trim()}` : '',
    'Réponds uniquement par le Markdown complet.',
  ].filter(Boolean).join('\n\n');

  const parts = [...buildFileParts(o.files ?? []), { text: prompt }];
  const res = await robustPost(o.cfg, {
    contents: [{ role: 'user', parts }],
    generationConfig: { temperature: 0.2, responseMimeType: 'text/plain' },
  });
  return cleanMd(res.text);
}

/** Apparie une feuille de TD (énoncé) et son corrigé pour produire des exercices à révélation par tapotement. */
export async function buildTdSheetWithGemini(o: {
  cfg: RobustCfg;
  matiere: string;
  titre: string;
  enonceText: string;
  corrigeText: string;
  enonceFiles?: InlineBinaryFile[];
  corrigeFiles?: InlineBinaryFile[];
}): Promise<string> {
  const prompt = [
    `Tu es professeur de CPGE MPSI. Associe la feuille d'EXERCICES (énoncé) et son CORRIGÉ (${o.matiere} — « ${o.titre} ») en un document Markdown interactif.`,
    `RÈGLES STRICTES :`,
    `- Numérote chaque exercice en ## Exercice N — titre court (respecte l'ordre d'origine).`,
    `- Laisse l'énoncé et les questions visibles.`,
    `- Place une éventuelle piste dans > **Indication.** ...`,
    `- Place la solution complète et détaillée dans > **Corrigé.** ... (elle sera masquée automatiquement en mode Tapotement et remplacée par un espace vierge en PDF Entraînement vierge).`,
    `- Ajoute > **Piège.** si une erreur fréquente existe.`,
    `- Formules en LaTeX propre entre $...$ ou $$...$$.`,
    o.enonceText.trim() ? `=== ÉNONCÉ ===\n${o.enonceText.trim()}` : '',
    o.corrigeText.trim() ? `=== CORRIGÉ ===\n${o.corrigeText.trim()}` : '',
    'Réponds uniquement par le Markdown complet.',
  ].filter(Boolean).join('\n\n');

  const parts = [
    ...buildFileParts([...(o.enonceFiles ?? []), ...(o.corrigeFiles ?? [])]),
    { text: prompt },
  ];
  const res = await robustPost(o.cfg, {
    contents: [{ role: 'user', parts }],
    generationConfig: { temperature: 0.15, responseMimeType: 'text/plain' },
  });
  return cleanMd(res.text);
}

/** Fusionne un polycopié officiel avec des notes manuscrites / annotations Wellnote. */
export async function fusePolyAndNotesWithGemini(o: {
  cfg: RobustCfg;
  matiere: string;
  titre: string;
  polyText: string;
  notesText: string;
  polyFiles?: InlineBinaryFile[];
  notesFiles?: InlineBinaryFile[];
}): Promise<string> {
  const prompt = [
    `Tu es professeur de CPGE MPSI. Fusionne le POLYCOPIÉ OFFICIEL et les NOTES MANUSCRITES / ANNOTATIONS (${o.matiere} — « ${o.titre} »).`,
    `RÈGLES STRICTES :`,
    `- La structure, la numérotation et les théorèmes du polycopié officiel font autorité (# Chapitre, ## I., ### A., #### 1.).`,
    `- Insère les astuces, méthodes, remarques et compléments des notes manuscrites exactement aux endroits pertinents sous forme de > **Méthode.** / > **Remarque.** / > **Piège.** ou [Note en marge : ...].`,
    `- Conserve les démonstrations en > **Démonstration.** pour qu'elles soient masquables en mode Tapotement.`,
    `- Ne supprime aucun théorème ni aucune hypothèse.`,
    o.polyText.trim() ? `=== POLYCOPIÉ OFFICIEL ===\n${o.polyText.trim()}` : '',
    o.notesText.trim() ? `=== NOTES MANUSCRITES ===\n${o.notesText.trim()}` : '',
    'Réponds uniquement par le Markdown fusionné complet.',
  ].filter(Boolean).join('\n\n');

  const parts = [
    ...buildFileParts([...(o.polyFiles ?? []), ...(o.notesFiles ?? [])]),
    { text: prompt },
  ];
  const res = await robustPost(o.cfg, {
    contents: [{ role: 'user', parts }],
    generationConfig: { temperature: 0.15, responseMimeType: 'text/plain' },
  });
  return cleanMd(res.text);
}
