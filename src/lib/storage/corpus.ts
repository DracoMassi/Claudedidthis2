import { ConflictError, NetworkError, NotFoundError } from '../errors';
import { notifyCloudItemDeleted, notifyCloudItemSaved } from '../firebase/sync';
import type { GithubRepo, TreeEntry } from '../github/repo';
import type { Fiche } from '../types';
import type { Db } from './db';

export const CORPUS_KV_KEY = 'sequentia.corpus';

export type CorpusFile = {
  content: string;
  sha: string;
  updatedAt: number;
};

export type CorpusMap = Record<string, CorpusFile>;

export type CorpusRepoLike = Pick<GithubRepo, 'listTree' | 'readFile' | 'writeFile'>;

/** Charte intégrée par défaut : permet de générer et relire hors ligne sans dépôt GitHub. */
export const DEFAULT_CHARTE_MD = `# Charte Séquentia

- Fiches claires, rigoureuses et lisibles au format A4 (ou 4:5 pour un post).
- Chaque théorème précise ses hypothèses exactes avant la conclusion.
- Formules en LaTeX standard ($...$ en ligne, $$...$$ en bloc) sans commande exotique.
- Pas de texte superflu : définitions précises, lois, formules avec unités SI, démonstrations pas-à-pas et méthodes/protocoles actionnables (sans blocs Piège ni QCM).

## Checklist de relecture

- Hypothèses explicites et unités SI cohérentes sur chaque grandeur
- Quantificateurs et notations cohérents sur toute la fiche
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
 * Espace documentaire hybride : fonctionne 100 % en local dans IndexedDB par défaut,
 * et se synchronise en plus avec GitHub uniquement si un dépôt distant est configuré.
 */
export class CorpusStore implements CorpusRepoLike {
  readonly db: Db;
  readonly remote: GithubRepo | null;

  constructor(db: Db, remote: GithubRepo | null = null) {
    this.db = db;
    this.remote = remote;
  }

  get hasRemote(): boolean {
    return this.remote !== null;
  }

  async listTree(): Promise<TreeEntry[]> {
    const local = await readLocalCorpus(this.db);
    const localEntries: TreeEntry[] = Object.entries(local).map(([path, file]) => ({
      path,
      type: 'blob',
      sha: file.sha,
    }));
    if (!this.remote) return localEntries;

    try {
      const remoteEntries = await this.remote.listTree();
      const seen = new Set(remoteEntries.map((e) => e.path));
      return [...remoteEntries, ...localEntries.filter((e) => !seen.has(e.path))];
    } catch (e) {
      if (e instanceof NetworkError && localEntries.length > 0) return localEntries;
      throw e;
    }
  }

  async readFile(path: string): Promise<{ content: string; sha: string }> {
    const local = await readLocalCorpus(this.db);
    if (this.remote) {
      try {
        const res = await this.remote.readFile(path);
        return res;
      } catch (e) {
        if (!(e instanceof NotFoundError) && !(e instanceof NetworkError)) throw e;
        const cached = local[path];
        if (cached) return { content: cached.content, sha: cached.sha };
        if (path === 'charte.md') return { content: DEFAULT_CHARTE_MD, sha: 'default-charte' };
        throw e;
      }
    }

    const file = local[path];
    if (file) return { content: file.content, sha: file.sha };
    if (path === 'charte.md') return { content: DEFAULT_CHARTE_MD, sha: 'default-charte' };
    throw new NotFoundError();
  }

  async writeFile(path: string, content: string, opts: { message: string; sha?: string }): Promise<{ sha: string }> {
    const local = await readLocalCorpus(this.db);
    let sha: string;

    if (this.remote) {
      const res = await this.remote.writeFile(path, content, opts);
      sha = res.sha;
    } else {
      const existing = local[path];
      if (existing) {
        if (!opts.sha || opts.sha !== existing.sha) throw new ConflictError();
      }
      sha = localSha(content);
    }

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

  async deleteFile(path: string, opts: { message: string; sha?: string } = { message: 'Suppression' }): Promise<void> {
    if (this.remote) {
      try {
        await this.remote.deleteFile(path, opts);
      } catch (e) {
        if (!(e instanceof NotFoundError)) throw e;
      }
    }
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
