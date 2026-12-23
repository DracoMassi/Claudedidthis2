import { AuthError, ConflictError, NetworkError, NotFoundError, RateLimitError } from '../errors';
import { isAbortError, withTimeoutSignal } from '../net';

const DEFAULT_GITHUB_TIMEOUT_MS = 25_000;

export type TreeEntry = { path: string; type: 'blob' | 'tree'; sha: string };

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function fromBase64(b64: string): string {
  const bin = atob(b64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}
const encodePath = (p: string) => p.split('/').map(encodeURIComponent).join('/');

export class GithubRepo {
  private owner: string;
  private name: string;
  private token: string;
  private fetchImpl: typeof fetch;
  constructor(owner: string, name: string, token: string, fetchImpl: typeof fetch = (...a) => fetch(...a)) {
    this.owner = owner.trim(); this.name = name.trim(); this.token = token.trim(); this.fetchImpl = fetchImpl;
  }

  private async request(path: string, init: RequestInit = {}, accept = 'application/vnd.github+json', timeoutMs = DEFAULT_GITHUB_TIMEOUT_MS): Promise<Response> {
    const comp = withTimeoutSignal(init.signal ?? undefined, timeoutMs);
    let r: Response;
    try {
      r = await this.fetchImpl(
        `https://api.github.com/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.name)}${path}`,
        {
          ...init,
          signal: comp.signal,
          headers: {
            ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
            Accept: accept,
            'X-GitHub-Api-Version': '2022-11-28',
          },
        },
      );
    } catch (err) {
      if (comp.didTimeout()) throw new NetworkError('GitHub n’a pas répondu à temps');
      if (isAbortError(err) || init.signal?.aborted) throw err;
      throw new NetworkError();
    } finally {
      comp.cleanup();
    }
    if (r.status === 401) throw new AuthError('Jeton refusé ou expiré', 401);
    if (r.status === 403) {
      if (r.headers.get('x-ratelimit-remaining') === '0') {
        const reset = Number(r.headers.get('x-ratelimit-reset'));
        throw new RateLimitError(Number.isFinite(reset) && reset > 0 ? Math.max(1, Math.ceil(reset - Date.now() / 1000)) : 60);
      }
      throw new AuthError('Jeton sans la permission nécessaire', 403);
    }
    if (r.status === 404) throw new NotFoundError();
    if (r.status === 409 || r.status === 422) throw new ConflictError();
    if (!r.ok) throw new NetworkError(`GitHub a répondu ${r.status}`);
    return r;
  }

  async listTree(): Promise<TreeEntry[]> {
    const j = (await (await this.request('/git/trees/HEAD?recursive=1')).json()) as { tree: TreeEntry[] };
    return j.tree.map(({ path, type, sha }) => ({ path, type, sha }));
  }

  async readFile(path: string): Promise<{ content: string; sha: string }> {
    const j = (await (await this.request(`/contents/${encodePath(path)}`)).json()) as { content: string; sha: string };
    return { content: fromBase64(j.content), sha: j.sha };
  }

  private async json<T>(path: string, init?: RequestInit): Promise<T> {
    return (await (await this.request(path, init)).json()) as T;
  }

  /** Branche par défaut du dépôt (main, master…). */
  async defaultBranch(): Promise<string> {
    return (await this.json<{ default_branch: string }>('')).default_branch;
  }

  /** Dernier commit d'une branche, ou null si elle n'existe pas. */
  async branchSha(branch: string): Promise<string | null> {
    try { return (await this.json<{ object: { sha: string } }>(`/git/ref/heads/${encodePath(branch)}`)).object.sha; }
    catch (e) { if (e instanceof NotFoundError) return null; throw e; }
  }

  /**
   * Écrit plusieurs fichiers (contenu en base64) dans UN SEUL commit d'une branche, créée au besoin depuis la branche par défaut.
   * Un seul commit : un seul déclenchement côté GitHub, et l'envoi est tout ou rien. Reprend si la branche a bougé entre-temps.
   */
  async commitFiles(branch: string, files: { path: string; b64: string }[], message: string): Promise<string> {
    if (!branch || branch.startsWith('/') || branch.includes('..') || /[\u0000-\u0020~^:?*[\\]/.test(branch)) {
      throw new ConflictError();
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        let head = await this.branchSha(branch);
        if (!head) {
          const base = await this.branchSha(await this.defaultBranch());
          if (!base) throw new NotFoundError();
          await this.json('/git/refs', { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: base }) });
          head = base;
        }
        const parent = await this.json<{ tree: { sha: string } }>(`/git/commits/${head}`);
        const tree: { path: string; mode: string; type: string; sha: string }[] = [];
        for (const f of files) {
          const b = await this.json<{ sha: string }>('/git/blobs', { method: 'POST', body: JSON.stringify({ content: f.b64, encoding: 'base64' }) });
          tree.push({ path: f.path, mode: '100644', type: 'blob', sha: b.sha });
        }
        const t = await this.json<{ sha: string }>('/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: parent.tree.sha, tree }) });
        const c = await this.json<{ sha: string }>('/git/commits', { method: 'POST', body: JSON.stringify({ message, tree: t.sha, parents: [head] }) });
        await this.json(`/git/refs/heads/${encodePath(branch)}`, { method: 'PATCH', body: JSON.stringify({ sha: c.sha }) });
        return c.sha;
      } catch (e) {
        if (e instanceof ConflictError && attempt < 2) continue;
        throw e;
      }
    }
    throw new ConflictError();
  }

  /** Lit un fichier sur une branche donnée ; null s'il n'existe pas. */
  async readFileAt(path: string, ref: string): Promise<{ content: string; sha: string } | null> {
    try {
      const j = await this.json<{ content: string; sha: string }>(`/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`);
      return { content: fromBase64(j.content), sha: j.sha };
    } catch (e) { if (e instanceof NotFoundError) return null; throw e; }
  }

  async readBinary(path: string): Promise<ArrayBuffer> {
    return (await this.request(`/contents/${encodePath(path)}`, {}, 'application/vnd.github.raw+json')).arrayBuffer();
  }

  async writeFile(path: string, content: string, opts: { message: string; sha?: string }): Promise<{ sha: string }> {
    const body: Record<string, string> = { message: opts.message, content: toBase64(content) };
    if (opts.sha) body.sha = opts.sha;
    const j = (await (await this.request(`/contents/${encodePath(path)}`, { method: 'PUT', body: JSON.stringify(body) })).json()) as { content: { sha: string } };
    return { sha: j.content.sha };
  }

  async deleteFile(path: string, opts: { message: string; sha?: string }): Promise<void> {
    const sha = opts.sha ?? (await this.readFile(path)).sha;
    await this.request(`/contents/${encodePath(path)}`, {
      method: 'DELETE',
      body: JSON.stringify({ message: opts.message, sha }),
    });
  }
}
