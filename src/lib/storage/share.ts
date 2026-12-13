import { buildCoursMd, parseCoursMd } from '../cours/checks';
import { extractCoursTitle } from '../cours/preview';
import { coursPath, saveCours } from '../cours/save';
import { validateFiche } from '../schema/validate';
import { slugify } from '../slug';
import type { Fiche } from '../types';
import { restoreBackup } from './backup';
import type { CorpusStore } from './corpus';

export const GEMINI_STUDIO_KEY_URL = 'https://aistudio.google.com/apikey';

export type ShareFileOutcome = 'shared' | 'downloaded' | 'cancelled';

/** Retourne l'URL publique propre de l'application (sans ancre ni paramètres temporaires). */
export function getShareableAppUrl(): string {
  if (typeof window === 'undefined') return '';
  const base = import.meta.env.BASE_URL || '/';
  const cleanBase = base.startsWith('/') ? base : `/${base}`;
  return new URL(cleanBase, window.location.origin).toString();
}

/** Construit un message clair prêt à envoyer à un ami pour démarrer avec sa propre clé Gemini. */
export function buildAppShareMessage(url = getShareableAppUrl()): string {
  return [
    `Je te partage Séquentia (fiches de révision, prise de cours et flashcards Anki) :`,
    url,
    '',
    'Pour démarrer en 30 secondes :',
    '1. Ouvre le lien (sur iPad/iPhone, ajoute l’appli à l’écran d’accueil).',
    `2. Crée ta clé Gemini gratuite sur Google AI Studio (${GEMINI_STUDIO_KEY_URL}) et colle-la dans Réglages.`,
    '3. Importe tes propres cours ou un fichier .md / .json partagé : tout reste privé sur ton appareil.',
  ]
    .filter((l, i, arr) => l || (i > 0 && arr[i - 1]))
    .join('\n');
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      /* fallback below */
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/** Partage l'URL de l'application (feuille de partage native si disponible, sinon presse-papiers). */
export async function shareAppWithFriend(mode: 'invite' | 'link' = 'invite'): Promise<'shared' | 'copied' | 'cancelled'> {
  const url = getShareableAppUrl();
  const text = mode === 'invite' ? buildAppShareMessage(url) : url;

  if (mode === 'invite' && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: 'Séquentia — Fiches & Cours',
        text: buildAppShareMessage(url),
        url,
      });
      return 'shared';
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return 'cancelled';
    }
  }

  if (await copyTextToClipboard(text)) return 'copied';
  throw new Error('Impossible de copier le lien automatiquement.');
}

function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/** Partage ou télécharge un fichier texte (.md / .json) pour l'envoyer facilement à un ami. */
export async function shareOrDownloadTextFile(o: {
  filename: string;
  content: string;
  mime: string;
  title?: string;
}): Promise<ShareFileOutcome> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File === 'function') {
    try {
      const file = new File([o.content], o.filename, { type: o.mime });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: o.title ?? o.filename,
          files: [file],
        });
        return 'shared';
      }
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return 'cancelled';
    }
  }

  downloadTextFile(o.filename, o.content, o.mime);
  return 'downloaded';
}

export async function exportSingleCoursFile(rawMd: string, slug: string): Promise<ShareFileOutcome> {
  const parsed = parseCoursMd(rawMd, { chapitre: slug });
  const normalized = /^---\r?\n/.test(rawMd.trimStart())
    ? rawMd
    : buildCoursMd(parsed.meta, parsed.body);
  const safeSlug = slugify(parsed.meta.chapitre || slug) || 'cours';
  return shareOrDownloadTextFile({
    filename: `${safeSlug}.md`,
    content: normalized,
    mime: 'text/markdown;charset=utf-8',
    title: parsed.meta.chapitre || safeSlug,
  });
}

export async function exportSingleFicheFile(fiche: Fiche, slug: string): Promise<ShareFileOutcome> {
  const safeSlug = slugify(fiche.meta.titre || slug) || 'fiche';
  return shareOrDownloadTextFile({
    filename: `${safeSlug}.fiche.json`,
    content: `${JSON.stringify(fiche, null, 2)}\n`,
    mime: 'application/json;charset=utf-8',
    title: fiche.meta.titre || safeSlug,
  });
}

export type SharedImportSummary = {
  fiches: number;
  cours: number;
  drafts: number;
  skipped: number;
};

async function uniqueFichePath(existingPaths: Set<string>, matiere: string, title: string): Promise<string> {
  const baseSlug = slugify(title) || 'fiche-partagee';
  const safeMat = slugify(matiere) || 'autre';
  let candidate = `corpus/json/${safeMat}/${baseSlug}.json`;
  let n = 2;
  while (existingPaths.has(candidate)) {
    candidate = `corpus/json/${safeMat}/${baseSlug}-${n++}.json`;
  }
  return candidate;
}

/**
 * Importe des fichiers partagés par un ami :
 * - cours Markdown (.md / .tex / .txt)
 * - fiche individuelle (.json / .fiche.json)
 * - sauvegarde complète (.sequentia.json)
 */
export async function importSharedDocuments(
  corpus: CorpusStore,
  files: FileList | File[],
  defaults: { matiere?: string; niveau?: string } = {},
): Promise<SharedImportSummary> {
  const summary: SharedImportSummary = { fiches: 0, cours: 0, drafts: 0, skipped: 0 };
  const arr = [...files];
  if (!arr.length) return summary;

  const existingEntries = await corpus.listTree();
  const existingPaths = new Set(existingEntries.map((e) => e.path));

  for (const file of arr) {
    const lower = file.name.toLowerCase();
    const raw = await file.text();

    if (lower.endsWith('.json')) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        summary.skipped++;
        continue;
      }

      if (parsed && typeof parsed === 'object' && (parsed as { schema?: unknown }).schema === 'sequentia-backup') {
        const res = await restoreBackup(corpus.db, raw);
        summary.fiches += res.fiches;
        summary.cours += res.cours;
        summary.drafts += res.drafts;
        continue;
      }

      if (validateFiche(parsed).length === 0) {
        const fiche = parsed as Fiche;
        const target = await uniqueFichePath(existingPaths, fiche.meta.matiere, fiche.meta.titre);
        existingPaths.add(target);
        await corpus.writeFile(target, `${JSON.stringify(fiche, null, 2)}\n`, {
          message: `Import fiche partagée : ${fiche.meta.titre}`,
        });
        summary.fiches++;
        continue;
      }

      summary.skipped++;
      continue;
    }

    if (/\.(md|markdown|txt|tex)$/i.test(lower)) {
      const stem = file.name.replace(/\.[^.]+$/, '');
      const parsed = parseCoursMd(raw, {
        matiere: defaults.matiere || 'maths',
        niveau: defaults.niveau || 'mpsi',
        chapitre: '',
        source: `partagé (${file.name})`,
        statut: 'a_verifier',
      });
      const baseTitle = parsed.meta.chapitre.trim() || extractCoursTitle(parsed.body, stem);
      let chapitre = baseTitle;
      let n = 2;
      while (existingPaths.has(coursPath({ matiere: parsed.meta.matiere, chapitre }))) {
        chapitre = `${baseTitle} (${n++})`;
      }
      const nextMeta = { ...parsed.meta, chapitre };
      const savedPath = await saveCours(corpus, nextMeta, parsed.body);
      existingPaths.add(savedPath);
      summary.cours++;
      continue;
    }

    summary.skipped++;
  }

  return summary;
}
