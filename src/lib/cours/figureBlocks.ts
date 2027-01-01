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
  | { kind: 'generate'; caption: string; desc: string; blockIndex?: number; rawKind: 'placeholder' | 'block' | 'svg'; previousSvg?: string; rejectionReason?: string }
  | { kind: 'crop'; caption: string; desc: string; blockIndex?: number; rawKind: 'placeholder' | 'block' | 'svg' }
  | { kind: 'switch'; choice: FigureChoice; caption: string; desc: string; blockIndex: number; previousSvg?: string }
  | { kind: 'feedback'; verdict: 'approved' | 'rejected'; reason?: string; svg?: string; regenerate?: boolean; caption: string; desc: string; blockIndex?: number; rawKind: 'placeholder' | 'block' | 'svg' };

const RASTER_DATA_URL_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=]+$/i;

/** Consigne partagée par l'import (transcribe.ts) et la réparation (repair.ts) pour produire des schémas adaptés. */
export const SVG_SCHEMA_PROMPT_RULE = [
  'Figures et schémas (ordre de priorité) :',
  '1) Courbe/graphe mathématique → bloc ```graphe (seul sur la ligne d’ouverture, JSON strict sur les lignes suivantes : guillemets doubles droits `"..."`, aucune virgule finale, aucun commentaire `//`). Grammaire `expr` : variable unique `x`, multiplication `*` explicite (`2*x`, jamais `2x`), puissances `^`, fonctions autorisées (`sin, cos, tan, asin, acos, atan, sinh, cosh, tanh, exp, ln, log, sqrt, abs`), constantes (`pi, e`). En cas de pôle ou d’asymptote (ex. `1/x`), indique un `domaine` explicite évitant le pôle. Tu peux aussi ajouter un tableau optionnel `"parametres": [{ "nom": "a", "label": "a", "min": -3, "max": 3, "pas": 0.1, "valeur": 1 }]` (max 6) pour rendre un graphe interactif (curseurs + animation Play/Pause).\n```graphe\n{ "legende": "...", "axes": { "x": { "min": -3, "max": 3, "label": "x" }, "y": { "min": -2, "max": 4, "label": "y" }, "grille": true }, "courbes": [{ "expr": "x^2", "domaine": [-3, 3], "label": "f", "style": "plein" }] }\n```',
  '2) Circuit électrique simple (RC, RL, RLC, pont, AOP…) → bloc ```circuit (seul sur la ligne d’ouverture, JSON strict sur les lignes suivantes). Clés autorisées : `type` (`"R" | "C" | "L" | "interrupteur_ouvert" | "interrupteur_ferme" | "fil" | "bloc"`), `position` (`"serie" | "parallele"`), `label`, et optionnellement `entree` / `sortie`.\n```circuit\n{ "legende": "...", "entree": "uₑ", "sortie": "uₛ", "composants": [{ "type": "R", "position": "serie", "label": "R" }, { "type": "C", "position": "parallele", "label": "C" }] }\n```',
  '2b) Molécule ou réaction de chimie organique → bloc ```chimie (notation SMILES en JSON strict ou texte brut ; optionnellement `dessus` / `dessous` pour les conditions au-dessus/en dessous de la flèche de réaction).\n```chimie\n{ "legende": "Estérification", "smiles": "CC(=O)O.CCO>>CC(=O)OCC.O", "dessus": "H₂SO₄", "dessous": "Δ" }\n```',
  '2c) Chronogramme logique (SI, électronique numérique) → bloc ```chrono (JSON WaveDrom simplifié : `p`/`n` horloge, `0`/`1`/`.` niveaux, `=` bus avec `data`).\n```chrono\n{ "legende": "Bascule D", "signal": [{ "name": "clk", "wave": "p....." }, { "name": "Q", "wave": "0.1..0" }] }\n```',
  '2d) Schémas de Sciences Industrielles (SI) déterministes → utilise systématiquement :\n- Diagramme de Bode → bloc ```bode (JSON strict : `K`, `alpha`, `ordre1: [{ "tau": 0.1, "num": false }]`, `ordre2: [{ "wn": 10, "xi": 0.4 }]`, `retard`, `asymptotes`, `marges`).\n- Schéma-bloc d’asservissement → bloc ```bloc (JSON strict : `entree`, `sortie`, `erreur`, `comparateur: "-"|"+"`, `directe: [{ "nom": "...", "tf": "K/(1+τp)" }]`, `retour: "unitaire"` ou tableau, `perturbation`).\n- Liaisons mécaniques normalisées CPGE/NF → bloc ```liaison (JSON strict : `liaisons: [{ "type": "pivot"|"glissiere"|"pivot_glissant"|"helicoidale"|"rotule"|"appui_plan"|"lineaire_annulaire"|"lineaire_rectiligne"|"ponctuelle"|"encastrement", "axe": "x", "solide1": "1", "solide2": "2" }]`).\n```bloc\n{ "legende": "Asservissement simple", "entree": "E(p)", "sortie": "S(p)", "comparateur": "-", "directe": [{ "nom": "Correcteur", "tf": "K" }, { "nom": "Système", "tf": "1/(1+τp)" }], "retour": "unitaire" }\n```',
  `3) TOUT schéma dessiné ou structuré — même un croquis manuscrit imparfait — (crible, Venn, arbre, frise, géométrie, optique, bilan de forces, maille cristalline, diagramme, atome, montage) → DOIT impérativement être reconstruit dès la première passe en un bloc \`\`\`svg autonome qualité manuel scientifique (style TikZ/LaTeX). Comprends le concept scientifique et redessine tout en géométrie canonique parfaite (cercles vrais, axes droits, parallélisme, orthogonalité, symétries ; pour tout cube/maille 3D en perspective cavalière, applique un vecteur de profondeur constant \`(dx, -dy)\` aux 4 arêtes fuyantes, calcule centres de faces/milieux d’arêtes exactement, et garde 1 couleur constante par espèce chimique sans points parasites). Structure en calques propres : \`<defs>\` (\`<marker>\` pointes de flèches, \`<pattern>\` hachures, \`<radialGradient>\` volumes, tous \`id\` uniques et réellement utilisés) → \`<g id="fond">\` → \`<g id="geometrie">\` → \`<g id="annotations">\`. Hiérarchie de traits : contours \`2–2.5px\` (\`#1E293B\`), axes \`1.2–1.5px\`, arêtes cachées \`stroke-dasharray="5 4"\`, cotes \`0.9–1.2px\`. Marges intérieures \`≥ 36px\` sur les 4 bords du \`viewBox\` (ajoute \`+140px\` de largeur si des annotations se placent à droite), labels espacés \`≥ 12px\` de tout trait/autre texte, \`font-family="IBM Plex Sans, Inter, system-ui, sans-serif"\`, AUCUN \`stroke\`/\`paint-order\` sur \`<text>\`, AUCUN LaTeX \`$...$\` ni entité HTML nommée \`&sim;\`/\`&nbsp;\` ni emoji/smiley (\`&#9786;\`) : écris directement l’Unicode (\`S₁\`, \`x₀\`, \`Na⁺\`, \`Cl⁻\`, \`λ\`, \`θ\`, \`δ⁺\`, \`∼\`, \`≈\`, \`⇒\`, \`a/2\`). AUCUNE balise \`<style>\`, pas de grand titre ni « Figure : ... » dans le SVG. (TOUJOURS entouré de \`\`\`svg ... \`\`\` avec fermeture \`\`\` obligatoire, \`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 W H" width="100%" role="img" aria-label="Légende courte">...</svg>\`, \`W\` 420–680, \`H\` 240–560). ${MATH_SVG_STYLE_RULES}`,
  '4) UNIQUEMENT pour une vraie photographie, carte géographique détaillée ou planche anatomique impossible à schématiser → écris une légende entre crochets `[Figure : description précise]`.',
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

  // 2. Bloc ` ```svg `, `<svg>...</svg>` nu ou fragment SVG orphelin (hors `:::figure` et hors code non-SVG)
  if (target.rawKind === 'svg') {
    const norm = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/gi, ' ')
        .trim()
        .toLowerCase();
    const wanted = norm(target.caption || target.desc || '');
    const candidates: Array<{ start: number; end: number; rawSvg: string; labelNorm: string }> = [];
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (/^:::figure\s*$/i.test(trimmed)) {
        i++;
        while (i < lines.length && lines[i].trim() !== ':::') i++;
        continue;
      }
      if (/^```\s*svg\b/i.test(trimmed)) {
        let j = i + 1;
        while (j < lines.length && !lines[j].trim().startsWith('```')) j++;
        const rawSvg = lines.slice(i + 1, j).join('\n').trim();
        candidates.push({ start: i, end: j, rawSvg, labelNorm: norm(extractSvgLabel(rawSvg)) });
        i = j;
        continue;
      }
      if (trimmed.startsWith('```')) {
        let j = i + 1;
        while (j < lines.length && !lines[j].trim().startsWith('```')) j++;
        i = j;
        continue;
      }
      const looksLikeOrphanSvg =
        /^<(?:line|rect|circle|ellipse|path|polygon|polyline|g|defs|text)\b/i.test(trimmed) &&
        lines.slice(i, Math.min(lines.length, i + 60)).some((l) => /<\/svg>/i.test(l));
      if (/^<svg\b/i.test(trimmed) || looksLikeOrphanSvg) {
        let j = i;
        if (!/<\/svg>/i.test(trimmed)) {
          j++;
          while (j < lines.length && !/<\/svg>/i.test(lines[j])) j++;
        }
        const rawChunk = lines.slice(i, Math.min(j + 1, lines.length)).join('\n').trim();
        const normalizedSvg = /^<svg\b/i.test(rawChunk)
          ? rawChunk
          : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 260">${rawChunk.replace(/<\/svg>\s*$/i, '')}</svg>`;
        candidates.push({ start: i, end: j, rawSvg: normalizedSvg, labelNorm: norm(extractSvgLabel(normalizedSvg)) });
        i = j;
      }
    }
    const picked =
      candidates.find((c) => !wanted || c.labelNorm === wanted || wanted === 'illustration vectorielle') ??
      candidates.find((c) => wanted && c.labelNorm && (c.labelNorm.includes(wanted) || wanted.includes(c.labelNorm))) ??
      (candidates.length === 1 ? candidates[0] : undefined);
    if (picked) {
      const prev: ParsedFigureBlock = {
        active: 'svg',
        caption: target.caption || extractSvgLabel(picked.rawSvg) || 'Illustration vectorielle',
        svg: sanitizeSvg(picked.rawSvg) || undefined,
      };
      const next = serializeFigureBlock(updater(prev));
      const out = [...lines.slice(0, picked.start), next, ...lines.slice(Math.min(picked.end + 1, lines.length))];
      return { md: out.join('\n'), updated: true };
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
