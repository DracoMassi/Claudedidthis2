import type { Fiche } from '../types';
import { extractKeywords, normText } from './context';

export type CoverageItem = {
  kind: 'definition' | 'theoreme' | 'demonstration' | 'propriete';
  label: string;
  covered: boolean;
};

export type CoverageAudit = {
  expected: CoverageItem[];
  covered: CoverageItem[];
  missing: CoverageItem[];
  ratio: number;
};

const CALLOUT_EXTRACT_RE =
  /^>\s*\*\*\s*(Définition|Definition|Théorème|Theoreme|Proposition|Corollaire|Lemme|Démonstration|Demonstration|Preuve|Propriété|Propriete)(?:\s+\d+(?:\.\d+)*)?(?:\s+((?:de|des|du)\s[^*(]+?|d['’][^*(]+?))?(?:\s*\(([^)]+)\))?\.?\s*\*\*(?:\s*(.*))?$/i;

function classifyKind(raw: string): CoverageItem['kind'] {
  const n = normText(raw);
  if (n.startsWith('def')) return 'definition';
  if (n.startsWith('dem') || n.startsWith('preuve')) return 'demonstration';
  if (n.startsWith('prop') && !n.startsWith('proposition')) return 'propriete';
  return 'theoreme';
}

/**
 * Extrait les définitions, théorèmes/propositions et démonstrations présents dans un cours source
 * afin de vérifier automatiquement qu'une fiche générée ne les a pas oubliés ou tronqués.
 */
export function extractCourseKeyItems(courseMd: string): Omit<CoverageItem, 'covered'>[] {
  const out: Omit<CoverageItem, 'covered'>[] = [];
  const seen = new Set<string>();
  const lines = courseMd.replace(/\r\n/g, '\n').split('\n');

  for (const line of lines) {
    const m = line.trim().match(CALLOUT_EXTRACT_RE);
    if (!m) continue;
    const kind = classifyKind(m[1]);
    const nom = (m[2] ?? '').replace(/\.+\s*$/, '').replace(/^(?:(?:de|des|du)\s+|d['’])/i, '').trim();
    const paren = (m[3] ?? '').trim();
    const rest = (m[4] ?? '').replace(/\$[^$]*\$/g, '').trim().slice(0, 60);
    const label = nom || paren || rest || m[1];
    const key = `${kind}:${normText(label)}`;
    if (!label || seen.has(key)) continue;
    seen.add(key);
    out.push({ kind, label });
  }
  return out;
}

/**
 * Mesure la couverture d'un cours source par une fiche générée (ou un ensemble de fiches liées).
 * Un élément est considéré couvert si au moins la moitié de ses mots-clés significatifs apparaissent dans la fiche.
 */
export function auditFicheCoverage(courseMd: string, fiches: Fiche | Fiche[]): CoverageAudit {
  const list = Array.isArray(fiches) ? fiches : [fiches];
  const rawItems = extractCourseKeyItems(courseMd);
  if (!rawItems.length) {
    return { expected: [], covered: [], missing: [], ratio: 1 };
  }

  const ficheText = normText(
    list
      .flatMap((f) => f.pages.flatMap((p) => [p.titre_page ?? '', ...p.blocks.map((b) => JSON.stringify(b))]))
      .join(' '),
  );

  const expected: CoverageItem[] = rawItems.map((it) => {
    const kws = extractKeywords(it.label);
    if (!kws.length) {
      return { ...it, covered: ficheText.includes(normText(it.label)) };
    }
    const hits = kws.filter((w) => ficheText.includes(w)).length;
    const needed = kws.length <= 2 ? kws.length : Math.ceil(kws.length * 0.5);
    return { ...it, covered: hits >= needed };
  });

  const covered = expected.filter((e) => e.covered);
  const missing = expected.filter((e) => !e.covered);
  const ratio = expected.length ? covered.length / expected.length : 1;

  return { expected, covered, missing, ratio };
}
