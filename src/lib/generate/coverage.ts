import { stripRendu } from '../figures/rendu';
import type { Brief, Fiche, Problem } from '../types';
import type { GenerateDeps } from './loop';

/**
 * Mode exhaustif : le CODE vérifie qu'aucune notion du cours ne manque, comme il vérifie le schéma ou le LaTeX.
 * Une section du cours est « couverte » si son titre se retrouve dans la fiche (tous ses mots-clés, ou 70 % d'un titre
 * de 3 mots ou plus), ou si au moins la moitié de ses formules y figurent. Les sections très courtes sont ignorées.
 */
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const VIDES = new Set(['cours', 'notion', 'notions', 'rappel', 'rappels', 'introduction', 'definition', 'definitions', 'exemple', 'exemples', 'dans', 'pour', 'avec', 'sans', 'entre', 'leur', 'leurs', 'cette', 'ainsi', 'chapitre', 'partie']);
const motsCles = (s: string) => [...new Set(norm(s).match(/[a-z0-9]{4,}/g) ?? [])].filter((w) => !VIDES.has(w));
/** Compare des formules sans tenir compte des espaces, \left/\right, \, et accolades. */
const flat = (s: string) => norm(s).replace(/\\(?:left|right|,|;|!|quad|qquad)/g, '').replace(/[\s{}]/g, '');
const MIN_SECTION = 80;
const MAX_LISTE = 8;

export function coverageProblems(f: Fiche, sections: string[]): Problem[] {
  const texte = norm(JSON.stringify(stripRendu(f.pages)));
  const plat = flat(JSON.stringify(stripRendu(f.pages)).replace(/\\\\/g, '\\'));
  const manquantes: string[] = [];
  for (const s of sections) {
    const m = s.match(/^##\s+(.*)\n?([\s\S]*)$/);
    const titre = (m?.[1] ?? s.split('\n')[0]).trim();
    const corps = m?.[2] ?? '';
    if (corps.trim().length < MIN_SECTION) continue;
    const mots = motsCles(titre);
    const presents = mots.filter((w) => texte.includes(w)).length;
    const titreOk = mots.length > 0 && (presents === mots.length || (mots.length >= 3 && presents / mots.length >= 0.7));
    if (titreOk) continue;
    const formules = [...corps.matchAll(/\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g)].map((x) => flat(x[1] ?? x[2])).filter((x) => x.length >= 4);
    const formulesOk = formules.length >= 2 && formules.filter((x) => plat.includes(x)).length / formules.length >= 0.5;
    if (!formulesOk) manquantes.push(titre);
  }
  if (!manquantes.length) return [];
  const liste = manquantes.slice(0, MAX_LISTE).map((t) => `« ${t} »`).join(', ');
  const reste = manquantes.length > MAX_LISTE ? ` et ${manquantes.length - MAX_LISTE} autre(s)` : '';
  return [{
    code: 'lint',
    message: `couverture (mode exhaustif) : ${manquantes.length} section(s) du cours absente(s) de la fiche : ${liste}${reste}. `
      + 'Ajoute les blocs correspondants (définition, propriété, théorème, méthode, exemple, piège) et conserve tout le reste.',
  }];
}

/** Dépendances de la boucle + contrôle de couverture quand le brief est exhaustif (sinon inchangées). */
export function withCoverage(deps: GenerateDeps, brief: Brief, sections: string[]): GenerateDeps {
  if (!brief.exhaustif || !sections.length) return deps;
  return { ...deps, lint: (f) => [...deps.lint(f), ...coverageProblems(f, sections)] };
}
