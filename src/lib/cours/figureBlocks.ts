import { toBase64 } from '../bytes';
import { TruncatedError } from '../errors';
import { robustPost, type RobustCfg } from '../gemini/robust';
import { sanitizeSvg } from '../render/sanitizeSvg';
import { MATH_SVG_STYLE_RULES } from './mathPdfKit';

export type FigureChoice = 'svg' | 'original';

export type ParsedFigureBlock = {
  active: FigureChoice;
  caption: string;
  /** Data URL raster sécurisée (`data:image/(png|jpeg|jpg|webp|gif);base64,...`) extraite du scan/PDF source. */
  original?: string;
  /** Code SVG brut généré par Gemini ou écrit par l'utilisateur. */
  svg?: string;
};

export type FigureActionPayload =
  | { kind: 'generate'; caption: string; desc: string; blockIndex?: number; rawKind: 'placeholder' | 'block' | 'svg' }
  | { kind: 'crop'; caption: string; desc: string; blockIndex?: number; rawKind: 'placeholder' | 'block' | 'svg' }
  | { kind: 'switch'; choice: FigureChoice; caption: string; desc: string; blockIndex: number };

const RASTER_DATA_URL_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=]+$/i;

/** Consigne partagée par l'import (transcribe.ts) et la réparation (repair.ts) pour produire des schémas adaptés. */
export const SVG_SCHEMA_PROMPT_RULE = [
  'Figures et schémas (ordre de priorité) :',
  '1) Courbe/graphe mathématique → bloc ```graphe (seul sur la ligne d’ouverture, JSON strict sur les lignes suivantes : guillemets doubles droits `"..."`, aucune virgule finale, aucun commentaire `//`). Grammaire `expr` : variable unique `x`, multiplication `*` explicite (`2*x`, jamais `2x`), puissances `^`, fonctions autorisées (`sin, cos, tan, asin, acos, atan, sinh, cosh, tanh, exp, ln, log, sqrt, abs`), constantes (`pi, e`). En cas de pôle ou d’asymptote (ex. `1/x`), indique un `domaine` explicite évitant le pôle.\n```graphe\n{ "legende": "...", "axes": { "x": { "min": -3, "max": 3, "label": "x" }, "y": { "min": -2, "max": 4, "label": "y" }, "grille": true }, "courbes": [{ "expr": "x^2", "domaine": [-3, 3], "label": "f", "style": "plein" }] }\n```',
  '2) Circuit électrique simple (RC, RL, RLC, pont, AOP…) → bloc ```circuit (seul sur la ligne d’ouverture, JSON strict sur les lignes suivantes). Clés autorisées : `type` (`"R" | "C" | "L" | "interrupteur_ouvert" | "interrupteur_ferme" | "fil" | "bloc"`), `position` (`"serie" | "parallele"`), `label`, et optionnellement `entree` / `sortie`.\n```circuit\n{ "legende": "...", "entree": "uₑ", "sortie": "uₛ", "composants": [{ "type": "R", "position": "serie", "label": "R" }, { "type": "C", "position": "parallele", "label": "C" }] }\n```',
  `3) Tout autre schéma structuré (crible d’Ératosthène, Venn, arbre, frise, géométrie, optique, bilan de forces, liaison SI, maille cristalline, diagramme) → génère directement un bloc \`\`\`svg autonome et propre (\`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 W H" width="100%" role="img" aria-label="Légende courte">...</svg>\`, avec \`W\` entre 420 et 680 et \`H\` entre 240 et 560 selon le ratio réel). ${MATH_SVG_STYLE_RULES}`,
  '4) Photo, carte géographique, dessin anatomique ou schéma manuscrit trop complexe pour du SVG → écris une légende entre crochets `[Figure : description précise]` (l’étudiant pourra découper l’extrait original ou générer un SVG à la demande).',
].join('\n');

export function isSafeRasterDataUrl(url: string | undefined | null): url is string {
  if (!url) return false;
  const compact = url.trim().replace(/\s+/g, '');
  return RASTER_DATA_URL_RE.test(compact);
}

/** Parse le contenu interne d'un bloc `:::figure ... :::`. */
export function parseFigureBlock(innerLines: string[]): ParsedFigureBlock {
  let active: FigureChoice = 'svg';
  let caption = '';
  let original: string | undefined;
  const svgLines: string[] = [];
  let inSvgFence = false;
  let inRawSvg = false;

  for (const rawLine of innerLines) {
    const trimmed = rawLine.trim();

    if (inSvgFence) {
      if (trimmed.startsWith('```')) {
        inSvgFence = false;
      } else {
        svgLines.push(rawLine);
      }
      continue;
    }

    if (inRawSvg) {
      svgLines.push(rawLine);
      if (/<\/svg>/i.test(trimmed)) inRawSvg = false;
      continue;
    }

    if (/^```\s*svg\b/i.test(trimmed)) {
      inSvgFence = true;
      continue;
    }

    if (/^<svg\b/i.test(trimmed)) {
      svgLines.push(rawLine);
      if (!/<\/svg>/i.test(trimmed)) inRawSvg = true;
      continue;
    }

    const kv = rawLine.match(/^\s*(active|choice|caption|legende|original|image)\s*:\s*(.*)$/i);
    if (kv) {
      const k = kv[1].toLowerCase();
      const v = kv[2].trim();
      if (k === 'active' || k === 'choice') {
        active = v.toLowerCase() === 'original' ? 'original' : 'svg';
      } else if (k === 'caption' || k === 'legende') {
        caption = v;
      } else if (k === 'original' || k === 'image') {
        if (isSafeRasterDataUrl(v)) original = v.replace(/\s+/g, '');
      }
    }
  }

  const rawSvg = svgLines.join('\n').trim();
  const cleanSvg = rawSvg ? sanitizeSvg(rawSvg) : undefined;
  const resolvedActive: FigureChoice =
    active === 'original' && original ? 'original' : cleanSvg ? 'svg' : original ? 'original' : 'svg';

  return {
    active: resolvedActive,
    caption,
    ...(original ? { original } : {}),
    ...(cleanSvg ? { svg: cleanSvg } : {}),
  };
}

/** Sérialise un bloc `:::figure ... :::` proprement dans le Markdown du cours. */
export function serializeFigureBlock(block: ParsedFigureBlock): string {
  const lines: string[] = [':::figure'];
  const safeOriginal = isSafeRasterDataUrl(block.original) ? block.original.replace(/\s+/g, '') : undefined;
  const cleanSvg = block.svg ? sanitizeSvg(block.svg) : '';
  const active: FigureChoice =
    block.active === 'original' && safeOriginal
      ? 'original'
      : cleanSvg
        ? 'svg'
        : safeOriginal
          ? 'original'
          : 'svg';

  lines.push(`active: ${active}`);
  if (block.caption.trim()) {
    lines.push(`caption: ${block.caption.replace(/\r?\n/g, ' ').trim()}`);
  }
  if (safeOriginal) {
    lines.push(`original: ${safeOriginal}`);
  }
  if (cleanSvg) {
    lines.push('```svg');
    lines.push(cleanSvg);
    lines.push('```');
  }
  lines.push(':::');
  return lines.join('\n');
}

/** Extrait la légende (`aria-label` ou `<title>`) d'un SVG si elle existe. */
export function extractSvgLabel(svgMarkup: string): string {
  const aria = svgMarkup.match(/\baria-label="([^"]+)"/i);
  if (aria?.[1]?.trim()) {
    return aria[1].trim().replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  }
  const title = svgMarkup.match(/<title[^>]*>([^<]+)<\/title>/i);
  if (title?.[1]?.trim()) return title[1].trim();
  return '';
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Remplace un bloc `:::figure` existant (par index d'apparition), ou une ligne `[Figure : ...]` /
 * bloc ` ```svg ` correspondant dans le Markdown d'un cours.
 */
export function updateFigureInMarkdown(
  md: string,
  target: {
    rawKind: 'placeholder' | 'block' | 'svg';
    caption?: string;
    desc: string;
    blockIndex?: number;
  },
  updater: (prev: ParsedFigureBlock) => ParsedFigureBlock,
): { md: string; updated: boolean } {
  const lines = md.split(/\r?\n/);

  // 1. Bloc `:::figure` existant
  if (target.rawKind === 'block' && typeof target.blockIndex === 'number') {
    let seenBlock = 0;
    for (let i = 0; i < lines.length; i++) {
      if (/^:::figure\s*$/i.test(lines[i].trim())) {
        let j = i + 1;
        while (j < lines.length && lines[j].trim() !== ':::') j++;
        if (seenBlock === target.blockIndex) {
          const parsed = parseFigureBlock(lines.slice(i + 1, j));
          const next = serializeFigureBlock(updater(parsed));
          const out = [...lines.slice(0, i), next, ...lines.slice(Math.min(j + 1, lines.length))];
          return { md: out.join('\n'), updated: true };
        }
        seenBlock++;
        i = j;
      }
    }
    return { md, updated: false };
  }

  // 2. Bloc ` ```svg ` existant (matching par caption/aria-label ou premier SVG non encapsulé)
  if (target.rawKind === 'svg') {
    const wanted = (target.caption || target.desc || '').trim().toLowerCase();
    for (let i = 0; i < lines.length; i++) {
      if (/^```\s*svg\b/i.test(lines[i].trim())) {
        // Ignorer si déjà à l'intérieur d'un :::figure
        if (i > 0 && lines[i - 1].trim() !== '' && /^original:|^caption:|^active:|^:::figure/i.test(lines[i - 1].trim())) {
          continue;
        }
        let j = i + 1;
        while (j < lines.length && !lines[j].trim().startsWith('```')) j++;
        const rawSvg = lines.slice(i + 1, j).join('\n').trim();
        const label = extractSvgLabel(rawSvg).trim().toLowerCase();
        if (!wanted || label === wanted || wanted === 'illustration vectorielle') {
          const prev: ParsedFigureBlock = {
            active: 'svg',
            caption: target.caption || extractSvgLabel(rawSvg) || 'Illustration vectorielle',
            svg: sanitizeSvg(rawSvg) || undefined,
          };
          const next = serializeFigureBlock(updater(prev));
          const out = [...lines.slice(0, i), next, ...lines.slice(Math.min(j + 1, lines.length))];
          return { md: out.join('\n'), updated: true };
        }
        i = j;
      }
    }
  }

  // 3. Ligne `[Figure : ...]` ou `[Schéma ...]` (autonome ou dans un paragraphe)
  const candidates = [target.caption, target.desc].filter((s): s is string => Boolean(s && s.trim()));
  for (const cand of candidates) {
    const needle = `[${cand.trim()}]`;
    const exactIdx = md.indexOf(needle);
    if (exactIdx !== -1) {
      const prev: ParsedFigureBlock = {
        active: 'svg',
        caption: (target.desc || target.caption || '').trim(),
      };
      const block = serializeFigureBlock(updater(prev));
      const before = md.slice(0, exactIdx).replace(/[ \t]+$/, '');
      const after = md.slice(exactIdx + needle.length).replace(/^[ \t]+/, '');
      const sepBefore = before.endsWith('\n') || !before ? '' : '\n\n';
      const sepAfter = after.startsWith('\n') || !after ? '' : '\n\n';
      return { md: `${before}${sepBefore}${block}${sepAfter}${after}`, updated: true };
    }
  }

  // Recherche souple par expression régulière sur la description
  if (target.desc.trim()) {
    const re = new RegExp(
      `\\[(?:(?:Figure|Sch[eé]ma|Graphe|Courbe|Diagramme|Circuit)\\s*:\\s*)?${escapeRe(target.desc.trim())}\\]`,
      'i',
    );
    const m = md.match(re);
    if (m && typeof m.index === 'number') {
      const prev: ParsedFigureBlock = { active: 'svg', caption: target.desc.trim() };
      const block = serializeFigureBlock(updater(prev));
      const before = md.slice(0, m.index).replace(/[ \t]+$/, '');
      const after = md.slice(m.index + m[0].length).replace(/^[ \t]+/, '');
      const sepBefore = before.endsWith('\n') || !before ? '' : '\n\n';
      const sepAfter = after.startsWith('\n') || !after ? '' : '\n\n';
      return { md: `${before}${sepBefore}${block}${sepAfter}${after}`, updated: true };
    }
  }

  return { md, updated: false };
}

/** Retourne la data URL raster (`original`) déjà attachée à un bloc `:::figure`, si elle existe. */
export function findFigureOriginalInMarkdown(md: string, blockIndex?: number): string | undefined {
  if (typeof blockIndex !== 'number' || blockIndex < 0) return undefined;
  const lines = md.split(/\r?\n/);
  let seenBlock = 0;
  for (let i = 0; i < lines.length; i++) {
    if (/^:::figure\s*$/i.test(lines[i].trim())) {
      let j = i + 1;
      while (j < lines.length && lines[j].trim() !== ':::') j++;
      if (seenBlock === blockIndex) {
        return parseFigureBlock(lines.slice(i + 1, j)).original;
      }
      seenBlock++;
      i = j;
    }
  }
  return undefined;
}

/** Trouve le numéro de page (`<!-- page N -->`) le plus proche avant une figure donnée. */
export function inferFigurePage(md: string, desc: string, fallback = 1): number {
  const needle = desc.trim();
  const pos = needle ? md.toLowerCase().indexOf(needle.toLowerCase()) : -1;
  if (pos <= 0) return fallback;
  const before = md.slice(0, pos);
  const matches = [...before.matchAll(/<!--\s*page\s+(\d+)\s*-->/gi)];
  const last = matches.at(-1);
  const n = last ? Number.parseInt(last[1], 10) : NaN;
  return Number.isFinite(n) && n >= 1 ? n : fallback;
}

/** Récupère un court extrait de contexte autour d'une figure dans le cours pour guider Gemini. */
export function extractFigureContext(md: string, desc: string): string {
  const pos = desc.trim() ? md.toLowerCase().indexOf(desc.trim().toLowerCase()) : -1;
  if (pos === -1) return '';
  return md.slice(Math.max(0, pos - 380), Math.min(md.length, pos + 420)).trim();
}

/** Extrait et assainit un bloc `<svg>...</svg>` depuis une réponse texte Gemini. */
export function extractCleanSvg(raw: string): string {
  const stripped = raw.trim().replace(/^```(?:svg|xml|html)?\s*\n?/i, '').replace(/\n?```\s*$/, '').trim();
  const match = stripped.match(/<svg[\s\S]*?<\/svg>/i);
  if (!match) return '';
  const clean = sanitizeSvg(match[0]);
  if (!clean || !/<svg\b/i.test(clean) || !/viewBox=/i.test(clean)) return '';
  return clean;
}

/** Génère un schéma vectoriel SVG propre et autonome à la demande via Gemini. */
export async function generateFigureSvgWithGemini(o: {
  cfg: RobustCfg;
  description: string;
  caption?: string;
  matiere?: string;
  surroundingContext?: string;
  sourcePageImage?: { mime: string; data: Uint8Array };
}): Promise<string> {
  const promptLines = [
    `Génère uniquement un code SVG propre, lisible et exact illustrant ce schéma de cours${o.matiere ? ` (${o.matiere})` : ''} :`,
    `« ${o.description.trim()} »`,
  ];
  if (o.caption && o.caption.trim() && o.caption.trim() !== o.description.trim()) {
    promptLines.push(`Légende : ${o.caption.trim()}`);
  }
  if (o.surroundingContext?.trim()) {
    promptLines.push(`Extrait du cours autour du schéma :\n${o.surroundingContext.trim()}`);
  }
  if (o.sourcePageImage) {
    promptLines.push("Une image de la page source est jointe : reproduis fidèlement le schéma qui y figure, en version vectorielle nette et épurée.");
  }
  promptLines.push(
    [
      'Règles techniques strictes :',
      '- Commence par 2 lignes max de cadrage (`Emprise / repères / éléments clés`), puis donne le bloc ```svg (`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 W H" width="100%" role="img" aria-label="...">...</svg>`, avec `W` entre 420 et 680 et `H` entre 240 et 560 selon le ratio réel).',
      '- Structure en calques (`<defs>` → `<g id="fond">` → `<g id="geometrie">` → `<g id="annotations">`) et laisse au moins `28px` de marge intérieure sur les 4 bords.',
      `- ${MATH_SVG_STYLE_RULES}`,
    ].join('\n'),
  );

  const parts: unknown[] = [];
  if (o.sourcePageImage) {
    parts.push({
      inlineData: {
        mimeType: o.sourcePageImage.mime,
        data: toBase64(o.sourcePageImage.data),
      },
    });
  }
  parts.push({ text: promptLines.join('\n\n') });

  const r = await robustPost(o.cfg, {
    contents: [{ role: 'user', parts }],
    generationConfig: { temperature: 0.2, responseMimeType: 'text/plain' },
  });
  if (r.finishReason === 'MAX_TOKENS') throw new TruncatedError('Schéma SVG tronqué par Gemini.');
  const svg = extractCleanSvg(r.text);
  if (!svg) {
    throw new Error('Gemini n’a pas renvoyé de SVG valide (essayez de préciser la description ou gardez l’extrait original).');
  }
  return svg;
}
