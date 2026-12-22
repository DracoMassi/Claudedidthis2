/**
 * Transforme le flux texte brut (JSON ou Markdown) renvoyé par Gemini en streaming
 * en un ruban compact de 3 lignes lisibles (sans accolades ni clés techniques bruyantes).
 */
const TECH_KEYS = new Set([
  'schema_version', 'meta', 'statut', 'format', 'niveau', 'matiere', 'chapitre',
  'pages', 'blocks', 'type', 'id', 'brief', 'tags', 'sources', 'style', 'couleur',
  'position', 'width', 'height', 'x', 'y', 'dx', 'dy', 'color', 'fill', 'stroke',
  'a_verifier', 'verifie', 'fiche', 'post', 'true', 'false', 'null',
]);

export function extractStreamLines(raw: string, maxLines = 3): string[] {
  if (!raw || !raw.trim()) return [];
  // Décode les sauts de ligne échappés dans les chaînes JSON pour révéler les phrases en direct
  const decoded = raw
    .replace(/\\r\\n|\\n/g, '\n')
    .replace(/\\t/g, ' ')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');

  const cleaned: string[] = [];
  for (const rawLine of decoded.split('\n')) {
    let s = rawLine.trim();
    if (!s) continue;
    // Retire la syntaxe d'objet JSON en début / fin de ligne
    s = s.replace(/^[,\]}[]+/, '').replace(/[,\]}]+$/, '').trim();
    // Si c'est une paire "cle": "valeur", ne garde que la valeur quand la clé est connue ou verbeuse
    const kv = s.match(/^"([a-zA-Z0-9_]+)"\s*:\s*(.*)$/);
    if (kv) {
      const key = kv[1];
      let val = kv[2].trim().replace(/^"/, '').replace(/"$/, '').trim();
      if (!val || val === '{' || val === '[' || TECH_KEYS.has(val)) continue;
      if (key === 'titre' || key === 'titre_page' || key === 'terme' || key === 'nom') {
        s = val;
      } else if (TECH_KEYS.has(key)) {
        continue;
      } else {
        s = val;
      }
    } else {
      s = s.replace(/^"/, '').replace(/"$/, '').trim();
    }
    // Filtre les lignes purement techniques ou trop courtes
    if (!s || /^[{}\[\]:,"'0-9.\s-]+$/.test(s)) continue;
    if (TECH_KEYS.has(s.toLowerCase())) continue;
    if (s.length < 4) continue;
    const clipped = s.length > 96 ? `${s.slice(0, 95).trimEnd()}…` : s;
    if (cleaned[cleaned.length - 1] !== clipped) {
      cleaned.push(clipped);
    }
  }
  return cleaned.slice(-Math.max(1, maxLines));
}
