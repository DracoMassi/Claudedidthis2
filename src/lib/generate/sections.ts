export type Section = { titre: string; texte: string };

/** Découpe un cours Markdown selon ses titres `## ` ; ce qui précède le premier titre est ignoré. */
export function splitSections(md: string): Section[] {
  const out: Section[] = [];
  let cur: Section | null = null;
  for (const line of md.split(/\r?\n/)) {
    const m = line.match(/^##\s+(.*)$/);
    if (m) { cur = { titre: m[1].trim(), texte: '' }; out.push(cur); }
    else if (cur) cur.texte += (cur.texte ? '\n' : '') + line;
  }
  return out.map((s) => ({ ...s, texte: s.texte.trim() }));
}

/**
 * Découpe un cours Markdown selon ses titres `## ` tout en conservant le contenu
 * précédant le premier `## ` (ou l'intégralité du cours s'il n'a aucun `## `).
 */
export function splitSectionsWithIntro(md: string): Section[] {
  const stripped = md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  const lines = stripped.split(/\r?\n/);
  const introLines: string[] = [];
  let mainTitle = '';
  let foundH2 = false;

  for (const line of lines) {
    if (/^##\s+/.test(line)) {
      foundH2 = true;
      break;
    }
    const h1 = line.match(/^#\s+(.+)$/);
    if (h1 && !mainTitle && !introLines.some((l) => l.trim())) {
      mainTitle = h1[1].trim();
      continue;
    }
    if (/^<!--\s*page\s+\d+\s*-->$/i.test(line.trim())) continue;
    introLines.push(line);
  }

  const introText = introLines.join('\n').trim();
  const rest = foundH2 ? splitSections(stripped) : [];
  const out: Section[] = [];
  if (introText) {
    out.push({
      titre: rest.length ? 'Introduction / Notions clés' : mainTitle || 'Cours complet',
      texte: introText,
    });
  }
  return [...out, ...rest];
}
