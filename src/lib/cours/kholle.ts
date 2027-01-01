import { toBase64 } from '../bytes';
import { isAbortError, withTimeoutSignal } from '../net';
import { getProgrammeLabel, isProgramNiveau } from '../generate/programmes';
import { robustPost, type RobustCfg } from '../gemini/robust';
import { MARKDOWN_FORMAT_RULE, unwrapMarkdownFence } from './checks';

export type RssItem = {
  title: string;
  link: string;
  description: string;
  pubDate?: string;
  category: 'kholle' | 'td' | 'cours' | 'autre';
};

export type CdpQueryState = {
  active: boolean;
  query: string;
  cleanText: string;
};

/**
 * Détecte le raccourci `#cdp` dans un champ texte (ex. `#cdp`, `#cdp optique`, `Chapitre #cdp TD 4`).
 * Retourne la requête RSS associée et le texte nettoyé sans la commande `#cdp ...`.
 */
export function extractCdpQuery(text: string): CdpQueryState {
  const m = text.match(/(?:^|\s)#cdp(?:\s+(.*))?$/i);
  if (!m) return { active: false, query: '', cleanText: text };
  const idx = text.search(/(?:^|\s)#cdp(?:\s|$)/i);
  const cleanText = text.slice(0, idx).trim();
  const query = (m[1] ?? '').trim();
  return { active: true, query, cleanText };
}

function classifyRssTitle(title: string, desc: string): RssItem['category'] {
  const hay = `${title} ${desc}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/kholle|\bcolles?\b/.test(hay)) return 'kholle';
  if (/\b(td|tp|dm|ds|dl)(?![a-z])|\bt\s*0?\d{1,2}\b|exercices|feuille|corrige/.test(hay)) return 'td';
  if (/cours|chapitre|\bpoly\b|polycopie|resume/.test(hay)) return 'cours';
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

export type RssMatch = {
  item: RssItem;
  score: number;
  code: string;
  isCorrection: boolean;
};

const RSS_CACHE_KEY = 'sequentia.rss.cache';
const STOP_WORDS = new Set([
  'de', 'du', 'des', 'la', 'le', 'les', 'et', 'en', 'au', 'aux', 'un', 'une', 'sur', 'pour', 'par', 'dans', 'pdf', 'a',
]);

/** Détecte si un titre correspond à un corrigé ou une correction. */
export function isCorrectionTitle(text: string): boolean {
  const norm = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/_/g, ' ');
  return /\b(corrections?|corriges?|corr|cor|solutions?)\b/.test(norm);
}

/** Extrait un code court de document CPGE (ex: T01, TD8, DS03, DM4, K12, C05). */
export function extractDocCode(text: string): string {
  const norm = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/_/g, ' ');
  const m = norm.match(/\b(TD|TP|DS|DM|DL|KH|K|T|C|CH|EX)[\s.-]*(?:N\s*[°º]\s*)?0*(\d{1,3})\b/);
  if (!m) return '';
  return `${m[1]}${Number(m[2])}`;
}

/** Extrait une lettre de série juste après le code (ex: « T01 A » -> « A »). */
function extractDocSeries(text: string): string {
  const norm = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/_/g, ' ');
  const m = norm.match(/\b(?:TD|TP|DS|DM|DL|KH|K|T|C|CH|EX)[\s.-]*(?:N\s*[°º]\s*)?0*\d{1,3}[\s.-]+([A-Z])\b/);
  return m?.[1] ?? '';
}

/** Normalise un nom de document (accents, années scolaires, ponctuation, mots de correction/énoncé). */
export function normalizeDocKey(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\.pdf$/i, '')
    .replace(/_/g, ' ')
    .replace(/\b20\d{2}\s*[-–/ ]\s*20\d{2}\b/g, ' ')
    .replace(/\b(elements?\s+de\s+correction|corrections?|corriges?|corr|cor|solutions?|enonces?|sujets?)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function docTokens(text: string): string[] {
  return normalizeDocKey(text)
    .split(' ')
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

function topicTokens(text: string): string[] {
  const code = extractDocCode(text).toLowerCase();
  const codeLetters = code.replace(/\d+$/, '');
  return docTokens(text).filter((w) => {
    if (/^\d+$/.test(w)) return false;
    if (code && (w === code || w === codeLetters || new RegExp(`^${codeLetters}0*\\d+$`).test(w))) return false;
    return true;
  });
}

/** Classe les éléments RSS correspondant à un nom copié (ex. depuis Cahier de Prépa). */
export function matchRssItems(query: string, items: RssItem[], limit = 6): RssMatch[] {
  const qNorm = normalizeDocKey(query);
  if (!qNorm) return [];
  const qCode = extractDocCode(query);
  const qCorr = isCorrectionTitle(query);
  const qTokens = docTokens(query);

  const scored: RssMatch[] = [];
  for (const item of items) {
    const iCode = extractDocCode(item.title);
    const iCorr = isCorrectionTitle(item.title);
    const iNorm = normalizeDocKey(`${item.title} ${item.description}`);
    const iTitleNorm = normalizeDocKey(item.title);
    const iTokens = new Set(docTokens(`${item.title} ${item.description}`));

    let score = 0;
    if (qCode && iCode && qCode === iCode) score += 60;
    if (iTitleNorm === qNorm) score += 50;
    else if (iTitleNorm.includes(qNorm) || (qNorm.length >= 6 && qNorm.includes(iTitleNorm))) score += 32;
    else if (iNorm.includes(qNorm)) score += 18;

    if (qTokens.length > 0) {
      let hits = 0;
      for (const tok of qTokens) {
        if (iTokens.has(tok)) hits += 1;
        else if (tok.length >= 4 && iTitleNorm.includes(tok)) hits += 0.7;
      }
      score += Math.round((hits / qTokens.length) * 40);
    }

    if (score <= 0) continue;
    if (qCorr === iCorr) score += 12;
    else score -= 6;

    if (score >= 22) {
      scored.push({ item, score, code: iCode, isCorrection: iCorr });
    }
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Retrouve le binôme énoncé <-> correction correspondant à un document RSS donné. */
export function findPairedRssItem(target: RssItem, items: RssItem[]): RssItem | null {
  const tCode = extractDocCode(target.title);
  const tSeries = extractDocSeries(target.title);
  const tCorr = isCorrectionTitle(target.title);
  const tNorm = normalizeDocKey(target.title);
  const tTokens = docTokens(target.title);
  const tTopics = topicTokens(target.title);

  let best: { item: RssItem; score: number } | null = null;
  for (const cand of items) {
    if (cand === target || cand.title === target.title) continue;
    if (isCorrectionTitle(cand.title) === tCorr) continue;
    if (target.category !== 'autre' && cand.category !== 'autre' && target.category !== cand.category) continue;
    const cCode = extractDocCode(cand.title);
    if (tCode && cCode && tCode !== cCode) continue;
    const cSeries = extractDocSeries(cand.title);
    if (tSeries && cSeries && tSeries !== cSeries) continue;
    const cTopics = topicTokens(cand.title);
    if (tTopics.length > 0 && cTopics.length > 0) {
      const cTopicSet = new Set(cTopics);
      const topicHits = tTopics.filter((tok) => cTopicSet.has(tok)).length;
      if (topicHits === 0) continue;
    }
    const cNorm = normalizeDocKey(cand.title);
    let score = 0;
    if (tCode && cCode && tCode === cCode) score += 70;
    if (cNorm && tNorm && (cNorm === tNorm || cNorm.includes(tNorm) || tNorm.includes(cNorm))) score += 40;
    if (tTokens.length > 0) {
      const cSet = new Set(docTokens(cand.title));
      let hits = 0;
      for (const tok of tTokens) if (cSet.has(tok)) hits += 1;
      score += Math.round((hits / tTokens.length) * 30);
    }
    if (score >= 55 && (!best || score > best.score)) {
      best = { item: cand, score };
    }
  }
  return best?.item ?? null;
}

const RSS_CACHE_TIME_KEY = 'sequentia.rss.cache.at';

export function loadCachedRssXml(): string {
  try {
    return localStorage.getItem(RSS_CACHE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function loadCachedRssTime(): number | null {
  try {
    const raw = localStorage.getItem(RSS_CACHE_TIME_KEY);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

export function saveCachedRssXml(xml: string, at: number = Date.now()): void {
  try {
    localStorage.setItem(RSS_CACHE_KEY, xml);
    if (xml.trim()) localStorage.setItem(RSS_CACHE_TIME_KEY, String(at));
  } catch {
    // Stockage plein ou bloqué : on continue en mémoire.
  }
}

export function formatRssAge(ts: number | null): string {
  if (!ts) return 'Flux RSS non actualisé';
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (diffMin < 1) return 'RSS actualisé à l’instant';
  if (diffMin < 60) return `RSS il y a ${diffMin} min`;
  const diffH = Math.round(diffMin / 60);
  if (diffH < 24) return `RSS il y a ${diffH} h`;
  const diffD = Math.round(diffH / 24);
  return `RSS il y a ${diffD} j`;
}

export async function refreshRssCache(
  url: string,
  opts?: { signal?: AbortSignal; timeoutMs?: number },
): Promise<{ ok: boolean; count: number; updatedAt?: number; error?: string }> {
  const clean = url.trim();
  if (!isValidRssUrl(clean)) return { ok: false, count: 0, error: 'URL RSS invalide ou absente.' };
  const comp = withTimeoutSignal(opts?.signal, opts?.timeoutMs ?? 15_000);
  try {
    const res = await fetch(clean, { signal: comp.signal });
    if (!res.ok) return { ok: false, count: 0, error: `Serveur RSS indisponible (${res.status}).` };
    const xml = await res.text();
    const items = parseRssXml(xml);
    if (!items.length) return { ok: false, count: 0, error: 'Aucun document détecté dans le flux.' };
    const now = Date.now();
    saveCachedRssXml(xml, now);
    return { ok: true, count: items.length, updatedAt: now };
  } catch (err) {
    if (comp.didTimeout()) return { ok: false, count: 0, error: 'Le serveur RSS n’a pas répondu à temps.' };
    if (isAbortError(err)) return { ok: false, count: 0, error: 'Actualisation RSS annulée.' };
    return { ok: false, count: 0, error: 'Lecture directe bloquée (CORS) : colle le XML dans Khôlles & TD.' };
  } finally {
    comp.cleanup();
  }
}

/** Tente de télécharger un PDF directement en mémoire si le serveur distant autorise CORS. */
export async function fetchRssPdfAsFile(
  url: string,
  title: string,
  opts?: { signal?: AbortSignal; timeoutMs?: number },
): Promise<InlineBinaryFile | null> {
  if (!isValidRssUrl(url)) return null;
  const comp = withTimeoutSignal(opts?.signal, opts?.timeoutMs ?? 30_000);
  try {
    const res = await fetch(url, { signal: comp.signal });
    if (!res.ok) return null;
    const data = new Uint8Array(await res.arrayBuffer());
    const ct = (res.headers.get('content-type') ?? '').toLowerCase();
    const isPdfMagic = data.byteLength >= 4 && data[0] === 0x25 && data[1] === 0x50 && data[2] === 0x44 && data[3] === 0x46;
    if (!isPdfMagic && !ct.includes('pdf')) return null;
    const cleanName = title.replace(/[^\w\sÀ-ÿ-]/g, '').trim().slice(0, 64) || 'document';
    return { name: `${cleanName}.pdf`, mime: 'application/pdf', data };
  } catch {
    return null;
  } finally {
    comp.cleanup();
  }
}

function cleanMd(raw: string): string {
  return unwrapMarkdownFence(raw).trim();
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

function professorRoleLabel(niveau?: string): string {
  const n = (niveau ?? '').trim().toLowerCase();
  if (isProgramNiveau(n)) return `professeur de CPGE ${getProgrammeLabel(n)}`;
  if (n) return `professeur de ${n.toUpperCase()}`;
  return 'professeur de CPGE';
}

function boBlock(niveau?: string, programme?: string): string {
  const trimmed = programme?.trim();
  if (!trimmed) return '';
  const n = (niveau ?? '').trim().toLowerCase();
  const label = isProgramNiveau(n) ? ` ${getProgrammeLabel(n)}` : '';
  return `=== PROGRAMME OFFICIEL${label} (BO CPGE) ===\n${trimmed}\nRespecte strictement les théorèmes exigibles, les hypothèses et les bornes hors-programme ci-dessus.`;
}

/** Construit le prompt pour un programme de khôlle interactif (réutilisable en test). */
export function buildKhollePrompt(o: {
  matiere: string;
  titre: string;
  textInput: string;
  niveau?: string;
  programme?: string;
}): string {
  return [
    `Tu es ${professorRoleLabel(o.niveau)}. Transforme ce programme de khôlle (${o.matiere} — « ${o.titre} ») en un DOCUMENT DE RÉVISION INTERACTIF en Markdown prêt pour le mode Tapotement.`,
    `RÈGLES STRICTES :`,
    `- Respecte scrupuleusement le plan (# Titre, ## I. ..., ### A. ...).`,
    `- Pour chaque QUESTION DE COURS ou RÉSULTAT EXIGIBLE, écris d'abord l'énoncé / la question visible, puis place IMMÉDIATEMENT la démonstration ou réponse dans un bloc masquable :`,
    `  > **Démonstration.** ... (ou > **Réponse.** ...)`,
    `- Ajoute les pièges classiques en > **Piège.** ... (également masquables au tapotement).`,
    `- Écris toutes les formules en LaTeX propre entre $...$ ou $$...$$.`,
    `- N'omets aucune question de cours ni hypothèse du programme fourni.`,
    boBlock(o.niveau, o.programme),
    o.textInput.trim() ? `=== TEXTE DU PROGRAMME DE KHÔLLE ===\n${o.textInput.trim()}` : '',
    `Réponds uniquement par le Markdown complet. ${MARKDOWN_FORMAT_RULE}`,
  ].filter(Boolean).join('\n\n');
}

/** Construit un programme de khôlle interactif (questions de cours + démonstrations masquables). */
export async function buildKholleSheetWithGemini(o: {
  cfg: RobustCfg;
  matiere: string;
  titre: string;
  textInput: string;
  niveau?: string;
  programme?: string;
  files?: InlineBinaryFile[];
}): Promise<string> {
  const prompt = buildKhollePrompt(o);
  const parts = [...buildFileParts(o.files ?? []), { text: prompt }];
  const res = await robustPost(o.cfg, {
    contents: [{ role: 'user', parts }],
    generationConfig: { temperature: 0.2, responseMimeType: 'text/plain' },
  });
  return cleanMd(res.text);
}

/** Construit le prompt pour l'appariement d'une feuille de TD et de son corrigé (réutilisable en test). */
export function buildTdPrompt(o: {
  matiere: string;
  titre: string;
  enonceText: string;
  corrigeText: string;
  niveau?: string;
  programme?: string;
}): string {
  return [
    `Tu es ${professorRoleLabel(o.niveau)}. Associe la feuille d'EXERCICES (énoncé) et son CORRIGÉ (${o.matiere} — « ${o.titre} ») en un document Markdown interactif.`,
    `RÈGLES STRICTES :`,
    `- Numérote chaque exercice en ## Exercice N — titre court (respecte l'ordre d'origine).`,
    `- Laisse l'énoncé et les questions visibles.`,
    `- Place une éventuelle piste dans > **Indication.** ...`,
    `- Place la solution complète et détaillée dans > **Corrigé.** ... (elle sera masquée automatiquement en mode Tapotement et remplacée par un espace vierge en PDF Entraînement vierge).`,
    `- Ajoute > **Piège.** si une erreur fréquente existe.`,
    `- Formules en LaTeX propre entre $...$ ou $$...$$.`,
    boBlock(o.niveau, o.programme),
    o.enonceText.trim() ? `=== ÉNONCÉ ===\n${o.enonceText.trim()}` : '',
    o.corrigeText.trim() ? `=== CORRIGÉ ===\n${o.corrigeText.trim()}` : '',
    `Réponds uniquement par le Markdown complet. ${MARKDOWN_FORMAT_RULE}`,
  ].filter(Boolean).join('\n\n');
}

/** Apparie une feuille de TD (énoncé) et son corrigé pour produire des exercices à révélation par tapotement. */
export async function buildTdSheetWithGemini(o: {
  cfg: RobustCfg;
  matiere: string;
  titre: string;
  enonceText: string;
  corrigeText: string;
  niveau?: string;
  programme?: string;
  enonceFiles?: InlineBinaryFile[];
  corrigeFiles?: InlineBinaryFile[];
}): Promise<string> {
  const prompt = buildTdPrompt(o);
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

/** Construit le prompt pour la fusion polycopié officiel + notes manuscrites (réutilisable en test). */
export function buildFusionPrompt(o: {
  matiere: string;
  titre: string;
  polyText: string;
  notesText: string;
  niveau?: string;
  programme?: string;
}): string {
  return [
    `Tu es ${professorRoleLabel(o.niveau)}. Fusionne le POLYCOPIÉ OFFICIEL et les NOTES MANUSCRITES / ANNOTATIONS (${o.matiere} — « ${o.titre} »).`,
    `RÈGLES STRICTES :`,
    `- La structure, la numérotation et les théorèmes du polycopié officiel font autorité (# Chapitre, ## I., ### A., #### 1.).`,
    `- Insère les astuces, méthodes, remarques et compléments des notes manuscrites exactement aux endroits pertinents sous forme de > **Méthode.** / > **Remarque.** / > **Piège.** ou [Note en marge : ...].`,
    `- Conserve les démonstrations en > **Démonstration.** pour qu'elles soient masquables en mode Tapotement.`,
    `- Ne supprime aucun théorème ni aucune hypothèse.`,
    boBlock(o.niveau, o.programme),
    o.polyText.trim() ? `=== POLYCOPIÉ OFFICIEL ===\n${o.polyText.trim()}` : '',
    o.notesText.trim() ? `=== NOTES MANUSCRITES ===\n${o.notesText.trim()}` : '',
    `Réponds uniquement par le Markdown fusionné complet. ${MARKDOWN_FORMAT_RULE}`,
  ].filter(Boolean).join('\n\n');
}

/** Fusionne un polycopié officiel avec des notes manuscrites / annotations Wellnote. */
export async function fusePolyAndNotesWithGemini(o: {
  cfg: RobustCfg;
  matiere: string;
  titre: string;
  polyText: string;
  notesText: string;
  niveau?: string;
  programme?: string;
  polyFiles?: InlineBinaryFile[];
  notesFiles?: InlineBinaryFile[];
}): Promise<string> {
  const prompt = buildFusionPrompt(o);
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
