import { ConflictError, NotFoundError } from '../errors';
import { notifyCloudItemDeleted, notifyCloudItemSaved } from '../firebase/sync';
import type { Fiche } from '../types';
import type { Db } from './db';

export const CORPUS_KV_KEY = 'sequentia.corpus';

export type TreeEntry = {
  path: string;
  type: 'blob' | 'tree';
  sha: string;
};

export type CorpusFile = {
  content: string;
  sha: string;
  updatedAt: number;
};

export type CorpusMap = Record<string, CorpusFile>;

export type CorpusRepoLike = {
  listTree(): Promise<TreeEntry[]>;
  readFile(path: string): Promise<{ content: string; sha: string }>;
  writeFile(path: string, content: string, opts: { message: string; sha?: string }): Promise<{ sha: string }>;
};

/** Charte intégrée par défaut : permet de générer et relire hors ligne. */
export const DEFAULT_CHARTE_MD = `# Charte Séquentia

- Fiches claires, rigoureuses et lisibles au format A4 (ou 4:5 pour un post) : titre en Andaluz, sections en Melbourne gras, corps en Melbourne normal.
- Chaque théorème précise ses hypothèses exactes avant la conclusion.
- Formules en LaTeX standard ($...$ en ligne, $$...$$ en bloc) sans commande exotique ; accompagne les formules physiques/paramétrées de leurs grandeurs et unités SI à droite.
- Utilise les archétypes adaptés : comparaison en 2–3 colonnes pour les oppositions, tableau de référence pour les listes structurées (primitives, nomenclature, trigo, probabilités), démonstration justifiée pas à pas, méthode actionnable (sans blocs Piège ni QCM).

## Checklist de relecture

- Hypothèses explicites, signes vérifiés et unités SI exactes sur chaque grandeur
- Quantificateurs, orthographe et notations cohérents sur toute la fiche (aucun doublon)
- Aucune formule coupée ni bloc qui déborde de la page
`;

function localSha(content: string): string {
  let h = 2166136261;
  for (let i = 0; i < content.length; i++) {
    h ^= content.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `local-${(h >>> 0).toString(16)}-${content.length.toString(36)}`;
}

export async function readLocalCorpus(db: Db): Promise<CorpusMap> {
  const raw = await db.get(CORPUS_KV_KEY);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return raw as CorpusMap;
}

export async function writeLocalCorpus(db: Db, map: CorpusMap): Promise<void> {
  await db.put(CORPUS_KV_KEY, map);
}

/**
 * Espace documentaire local (IndexedDB) synchronisé automatiquement avec Firestore
 * lorsque l'utilisateur est connecté.
 */
export class CorpusStore implements CorpusRepoLike {
  readonly db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  async listTree(): Promise<TreeEntry[]> {
    const local = await readLocalCorpus(this.db);
    return Object.entries(local).map(([path, file]) => ({
      path,
      type: 'blob',
      sha: file.sha,
    }));
  }

  async readFile(path: string): Promise<{ content: string; sha: string }> {
    const local = await readLocalCorpus(this.db);
    const file = local[path];
    if (file) return { content: file.content, sha: file.sha };
    if (path === 'charte.md') return { content: DEFAULT_CHARTE_MD, sha: 'default-charte' };
    throw new NotFoundError();
  }

  async writeFile(path: string, content: string, opts: { message: string; sha?: string }): Promise<{ sha: string }> {
    const local = await readLocalCorpus(this.db);
    const existing = local[path];
    if (existing) {
      if (!opts.sha || opts.sha !== existing.sha) throw new ConflictError();
    }
    const sha = localSha(content);

    const entry: CorpusFile = { content, sha, updatedAt: Date.now() };
    local[path] = entry;
    await writeLocalCorpus(this.db, local);
    notifyCloudItemSaved(path, entry);
    return { sha };
  }

  async deleteLocalFile(path: string): Promise<boolean> {
    const local = await readLocalCorpus(this.db);
    if (!(path in local)) return false;
    delete local[path];
    await writeLocalCorpus(this.db, local);
    return true;
  }

  async deleteFile(path: string, _opts: { message: string; sha?: string } = { message: 'Suppression' }): Promise<void> {
    const deleted = await this.deleteLocalFile(path);
    if (deleted) notifyCloudItemDeleted(path);
  }

  async countLocalItems(): Promise<{ fiches: number; cours: number }> {
    const local = await readLocalCorpus(this.db);
    let fiches = 0;
    let cours = 0;
    for (const p of Object.keys(local)) {
      if (/^corpus\/json\/.+\.json$/.test(p)) fiches++;
      else if (/^corpus\/cours\/.+\.md$/.test(p)) cours++;
    }
    return { fiches, cours };
  }
}

export const STARTER_FICHE: Fiche = {
  schema_version: '1.2',
  meta: {
    titre: 'Théorème des valeurs intermédiaires',
    matiere: 'maths',
    niveau: 'mpsi',
    chapitre: 'Continuité',
    statut: 'verifie',
    format: 'fiche',
    exemple: true,
    brief: {
      id: 'tvi-exemple',
      matiere: 'maths',
      niveau: 'mpsi',
      chapitre: 'Continuité',
      sujet: 'Théorème des valeurs intermédiaires',
      format: 'fiche',
      contenu_obligatoire: ['Énoncé du TVI', 'Cas strictement monotone', 'Méthode de dichotomie'],
    },
  },
  pages: [
    {
      titre_page: 'Continuité sur un segment',
      blocks: [
        {
          type: 'theoreme',
          nom: 'Théorème des valeurs intermédiaires (TVI)',
          hypotheses: ['Soit $f : [a, b] \\to \\mathbb{R}$ continue sur le segment $[a, b]$.'],
          enonce: 'Pour tout réel $y$ compris entre $f(a)$ et $f(b)$, il existe au moins un réel $c \\in [a, b]$ tel que $f(c) = y$.',
        },
        {
          type: 'methode',
          titre: 'Existence et unicité d’une solution à $f(x) = y$',
          etapes: [
            'Vérifier la continuité de $f$ sur l’intervalle $[a, b]$.',
            'Vérifier que $f$ est strictement monotone sur $[a, b]$ (par exemple via le signe de $f’$).',
            'Encadrer $y$ entre $f(a)$ et $f(b)$ (ou les limites aux bornes), puis conclure par le corollaire du TVI.',
          ],
        },
        {
          type: 'exemple',
          enonce: 'Montrer que $x^3 + x - 1 = 0$ admet une unique solution réelle.',
          solution: 'Soit $f(x) = x^3 + x - 1$, continue et strictement croissante sur $[0, 1]$ ($f’(x) = 3x^2 + 1 > 0$). Comme $f(0) = -1 < 0 < 1 = f(1)$, le corollaire du TVI donne une unique solution dans $]0, 1[$.',
        },
      ],
    },
  ],
};

export const STARTER_COURS_MD = `---
matiere: maths
niveau: mpsi
chapitre: Continuite et TVI (exemple)
statut: verifie
source: Exemple de démarrage Séquentia
---

# Continuité et théorème des valeurs intermédiaires

## 1. Définition de la continuité en un point

Soit $f : I \\to \\mathbb{R}$ et $a \\in I$. On dit que $f$ est **continue en $a$** lorsque $\\lim_{x \\to a} f(x) = f(a)$.

> **Méthode :** Pour montrer qu'une fonction définie par morceaux est continue en un raccord $a$, vérifier que $\\lim_{x \\to a^-} f(x) = \\lim_{x \\to a^+} f(x) = f(a)$.

## 2. Théorème des valeurs intermédiaires

> **Théorème :** Si $f : [a, b] \\to \\mathbb{R}$ est continue, tout réel compris entre $f(a)$ et $f(b)$ possède au moins un antécédent dans $[a, b]$.

\`\`\`graphe
{
  "legende": "Illustration interactive du TVI : fais glisser m entre f(0) = −1 et f(1) = 1",
  "axes": {
    "x": { "min": -0.2, "max": 1.2, "label": "x" },
    "y": { "min": -1.5, "max": 2, "label": "y" },
    "grille": true
  },
  "parametres": [
    { "nom": "m", "label": "m", "min": -1, "max": 1, "pas": 0.05, "valeur": 0 }
  ],
  "courbes": [
    { "expr": "x^3+x-1", "domaine": [-0.2, 1.2], "label": "f(x) = x³ + x − 1", "style": "plein" },
    { "expr": "m", "domaine": [-0.2, 1.2], "label": "y = m", "style": "tirets" }
  ],
  "points": [
    { "x": 0, "y": -1, "label": "f(0) = −1", "marque": "rond" },
    { "x": 1, "y": 1, "label": "f(1) = 1", "marque": "rond" }
  ]
}
\`\`\`
`;

/** Ajoute une fiche et un cours d'exemple dans l'espace local pour découvrir l'application immédiatement. */
export async function seedStarterExample(corpus: CorpusStore): Promise<void> {
  const fichePath = 'corpus/json/maths/theoreme-des-valeurs-intermediaires.json';
  const coursPath = 'corpus/cours/maths/continuite-et-tvi-exemple.md';
  const local = await readLocalCorpus(corpus.db);
  if (!local[fichePath]) {
    await corpus.writeFile(fichePath, `${JSON.stringify(STARTER_FICHE, null, 2)}\n`, {
      message: 'Exemple de démarrage : TVI',
    });
  }
  if (!local[coursPath]) {
    await corpus.writeFile(coursPath, STARTER_COURS_MD, {
      message: 'Cours d’exemple : Continuité et TVI',
    });
  }
}
