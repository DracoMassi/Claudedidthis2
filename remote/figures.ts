/**
 * Rendu des figures (graphes matplotlib, schémas électriques, SysML) pendant une tâche GitHub : appelle le paquet Python
 * `figures/` de l'appli. La fiche passe par l'entrée standard (jamais par une ligne de commande ni un shell), le résultat
 * revient en JSON. Les erreurs de DESCRIPTION repartent au modèle ; une panne d'environnement (Python, Graphviz) fait
 * échouer la tâche avec un message clair plutôt que de boucler.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isFigure } from '../src/lib/figures/rendu';
import type { Fiche, Problem } from '../src/lib/types';

/** Racine de l'appli (là où se trouve le dossier figures/) : variable FIGURES_ROOT, sinon d'après ce fichier, sinon le dossier courant. */
function appRoot(): string {
  if (process.env.FIGURES_ROOT) return process.env.FIGURES_ROOT;
  try { return fileURLToPath(new URL('..', import.meta.url)); } catch { return process.cwd(); }
}

export function renderFigures(f: Fiche, opts: { appRoot?: string; python?: string } = {}): { problems: Problem[]; fiche: Fiche } {
  if (!f.pages.some((p) => p.blocks.some(isFigure))) return { problems: [], fiche: f };
  const r = spawnSync(opts.python ?? process.env.PYTHON ?? 'python3', ['-m', 'figures', 'render'], {
    cwd: opts.appRoot ?? appRoot(), input: JSON.stringify(f), encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 180_000,
  });
  if (r.error || r.status !== 0) {
    const detail = r.error?.message ?? (r.stderr || '').trim().split('\n').pop() ?? `code ${r.status}`;
    throw new Error(`rendu des figures impossible : ${detail} (Python, matplotlib, schemdraw et Graphviz doivent être installés : voir figures/requirements.txt)`);
  }
  const out = JSON.parse(r.stdout) as { fiche: Fiche; problems: { path: string; message: string }[] };
  return { fiche: out.fiche, problems: out.problems.map((p): Problem => ({ code: 'lint', path: p.path, message: p.message })) };
}
