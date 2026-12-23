import { readFileSync } from 'node:fs';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deleteDriveFile,
  downloadDriveFile,
  ensureSequentiaFolder,
  findAppDataFile,
  findDriveFileInFolder,
  listDriveFiles,
  uploadAppDataFile,
  uploadDriveFile,
} from '../src/lib/drive/client';
import { inspectDriveBackup, restoreBackupFromDrive, syncBackupToDrive } from '../src/lib/drive/sync';
import {
  collectLocalVaultSecrets,
  decryptVault,
  deleteDriveVault,
  encryptVault,
  inspectDriveVault,
  restoreDriveVault,
  saveDriveVault,
  VAULT_FILE_NAME,
} from '../src/lib/drive/vault';
import { AuthError, ConflictError, NetworkError, NotFoundError, RateLimitError } from '../src/lib/errors';
import { printPages } from '../src/lib/export/pdf';
import type { GenerateDeps } from '../src/lib/generate/loop';
import { diagnoseGithub, libraryMessage } from '../src/lib/github/diagnose';
import { GithubRepo } from '../src/lib/github/repo';
import { buildIndex, filterItems, loadIndex, setExemple, type LibraryItem } from '../src/lib/library/index';
import { canValidate, parseChecklist } from '../src/lib/relire/checklist';
import { correctFiche, validerFiche } from '../src/lib/relire/valider';
import { slugify } from '../src/lib/slug';
import { exportDraft, openDb, type Draft } from '../src/lib/storage/db';
import { clearKeys, getSettings, saveSettings } from '../src/lib/storage/settings';
import type { Fiche } from '../src/lib/types';
import { messageFor } from '../src/ui/messages';

describe('IndexedDB & base mémoire (db)', () => {
  afterEach(() => vi.unstubAllGlobals());
  const draft = (id: string, updatedAt: number): Draft => ({
    id, fiche: null, raw: '{"a":1}', brief: { id, matiere: 'maths', niveau: 'mpsi', chapitre: 'C', sujet: 'S' },
    problems: [{ code: 'json', message: 'x' }], updatedAt,
  });

  async function contrat(db: Awaited<ReturnType<typeof openDb>>) {
    await db.putDraft(draft('a', 1));
    await db.putDraft(draft('b', 3));
    await db.putDraft(draft('c', 2));
    expect((await db.getDraft('a'))?.id).toBe('a');
    expect((await db.listDrafts()).map((d) => d.id)).toEqual(['b', 'c', 'a']);
    await db.deleteDraft('b');
    expect(await db.getDraft('b')).toBeUndefined();
    await db.put('library-index', [{ path: 'x' }]);
    expect(await db.get('library-index')).toEqual([{ path: 'x' }]);
    expect(await db.get('absent')).toBeUndefined();
  }

  it('fonctionne avec IndexedDB, en mémoire sans indexedDB, et exportDraft', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    await contrat(await openDb());
    vi.stubGlobal('indexedDB', undefined);
    await contrat(await openDb());
    const d = draft('a', 1);
    expect(JSON.parse(exportDraft(d))).toEqual(d);
  });
});

describe('settings', () => {
  beforeEach(() => localStorage.clear());

  it('valeurs par défaut, sauvegarde et clearKeys', () => {
    const s = getSettings();
    expect(s.maxPerMinute).toBe(5);
    expect(s.maxPerDay).toBe(100);
    expect(s.lotPages).toBe(5);
    expect(s.theme).toBe('d');
    expect(s.mode).toBe('auto');
    expect(s.themeOverrides).toEqual({});
    expect(s.geminiKey).toBe('');
    expect(s.githubToken).toBe('');
    expect(s.model).toBe('gemini-3.5-flash-lite');

    saveSettings({ owner: 'moi', repo: 'Fiches', maxPerDay: 40 });
    expect(getSettings()).toMatchObject({ owner: 'moi', repo: 'Fiches', maxPerDay: 40, maxPerMinute: 5 });

    saveSettings({ geminiKey: 'g', githubToken: 't', model: 'autre-modele', owner: 'moi' });
    clearKeys();
    expect(getSettings()).toMatchObject({ geminiKey: '', githubToken: '', model: 'autre-modele', owner: 'moi' });
  });
});

describe('GithubRepo, diagnostic, messages & slugify', () => {
  const json = (status: number, body: unknown = {}, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
  const repoWith = (impl: (url: string, init?: RequestInit) => Promise<Response>) => {
    const f = vi.fn(impl);
    return { repo: new GithubRepo('moi', 'Fiches', 'tok', f as unknown as typeof fetch), f };
  };
  const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
  const unb64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));

  it('writeFile, readFile, listTree et erreurs réseau/conflit', async () => {
    const w1 = repoWith(async () => json(200, { content: { sha: 'nouveau' } }));
    const r = await w1.repo.writeFile('corpus/json/maths/x.json', 'Continuité ∀ε', { message: 'm' });
    expect(unb64(JSON.parse(String(w1.f.mock.calls[0][1]?.body)).content)).toBe('Continuité ∀ε');
    expect(r.sha).toBe('nouveau');

    const w2 = repoWith(async () => json(200, { content: { sha: 's2' } }));
    await w2.repo.writeFile('a.json', 'x', { message: 'm', sha: 's1' });
    expect(JSON.parse(String(w2.f.mock.calls[0][1]?.body)).sha).toBe('s1');

    for (const status of [409, 422]) {
      const w3 = repoWith(async () => json(status, { message: 'conflit' }));
      await expect(w3.repo.writeFile('a.json', 'x', { message: 'm', sha: 'vieux' })).rejects.toBeInstanceOf(ConflictError);
    }

    const enc = b64('Continuité ∀ε');
    const r1 = repoWith(async () => json(200, { content: `${enc.slice(0, 8)}\n${enc.slice(8)}\n`, encoding: 'base64', sha: 'abc' }));
    expect(await r1.repo.readFile('x.md')).toEqual({ content: 'Continuité ∀ε', sha: 'abc' });

    await expect(repoWith(async () => json(404, { message: 'Not Found' })).repo.readFile('absent.md')).rejects.toBeInstanceOf(NotFoundError);

    const t1 = repoWith(async () => json(200, { tree: [{ path: 'a/b.json', type: 'blob', sha: '1', size: 3 }, { path: 'a', type: 'tree', sha: '2' }] }));
    expect(await t1.repo.listTree()).toEqual([{ path: 'a/b.json', type: 'blob', sha: '1' }, { path: 'a', type: 'tree', sha: '2' }]);
    await expect(repoWith(async () => { throw new TypeError('Failed to fetch'); }).repo.listTree()).rejects.toBeInstanceOf(NetworkError);
  });

  it('diagnostic GitHub, distinguer 401/403/quota, messageFor et slugify', async () => {
    const o = { owner: 'DracoMassi', repo: 'Fiches', token: 'tok' };
    const api = (meta: Response, tree: Response) => vi.fn(async (u: string) => (String(u).endsWith('/git/trees/HEAD') ? tree : meta)) as unknown as typeof fetch;
    expect(await diagnoseGithub(o, api(json(200), json(200, { tree: [{ path: 'corpus' }] })))).toEqual({ ok: true, message: 'GitHub : connecté' });

    const cas: [Response, Response, string][] = [
      [json(200), json(403), 'Contents'], [json(404), json(404), 'Dépôt introuvable'], [json(401), json(401), '401'],
      [json(200), json(409), 'vide'], [json(403, {}, { 'x-ratelimit-remaining': '0' }), json(403), 'limite'],
      [json(200), json(200, { tree: [{ path: 'README.md' }] }), 'corpus/'],
    ];
    for (const [meta, tree, attendu] of cas) {
      const r = await diagnoseGithub(o, api(meta, tree));
      expect(r.ok).toBe(false);
      expect(r.message).toContain(attendu);
    }

    expect((await diagnoseGithub(o, vi.fn(async () => { throw new TypeError('x'); }) as unknown as typeof fetch)).message).toContain("n'a pas répondu");
    expect((await diagnoseGithub({ ...o, token: '' })).ok).toBe(false);

    const r401 = new GithubRepo('o', 'r', 'tok', vi.fn(async () => json(401)) as unknown as typeof fetch);
    await expect(r401.listTree()).rejects.toMatchObject({ name: 'AuthError', status: 401 });
    const rLim = new GithubRepo('o', 'r', 'tok', vi.fn(async () => json(403, {}, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 120) })) as unknown as typeof fetch);
    await expect(rLim.listTree()).rejects.toBeInstanceOf(RateLimitError);

    expect(libraryMessage(new AuthError('x', 403))).toContain('Contents');
    expect(libraryMessage(new ConflictError())).toContain('vide');
    expect(messageFor(new RateLimitError(12))).toBe('Quota atteint. Réessaie dans 12 secondes');
    expect(messageFor(new NetworkError())).toBe("Gemini n'a pas répondu. Réessayer");
    expect(messageFor(new AuthError(), { source: 'github' })).toBe('Ajoute ou renouvelle ton jeton GitHub dans Réglages');
    expect(slugify('Théorème des valeurs intermédiaires')).toBe('theoreme-des-valeurs-intermediaires');
  });
});

describe('relire (checklist, validerFiche, correctFiche)', () => {
  const v10: Fiche = JSON.parse(readFileSync('tests/fixtures/fiche-v10.json', 'utf8'));

  it('parseChecklist et canValidate', () => {
    const md = '# Charte\n## Ton\n- ignoré\n## Checklist de relecture\n- Hypothèses vérifiées\n* Notations\n\n## Autre\n- ignoré aussi';
    expect(parseChecklist(md)).toEqual(['Hypothèses vérifiées', 'Notations']);
    expect(canValidate([true, true, false])).toBe(false);
    expect(canValidate([])).toBe(false);
    expect(canValidate([true, true, true])).toBe(true);
  });

  it('validerFiche, ConflictError, force et correctFiche', async () => {
    const mk = (writeImpl = async () => ({ sha: 'n' })) => ({
      writeFile: vi.fn(writeImpl),
      readFile: vi.fn(async () => ({ content: '{}', sha: 'sha-distant' })),
    });
    const r1 = mk();
    const path = await validerFiche(r1, { ...v10, meta: { ...v10.meta, titre: 'Théorème des valeurs intermédiaires', statut: 'a_verifier' } });
    expect(path).toBe('corpus/json/maths/theoreme-des-valeurs-intermediaires.json');
    expect(JSON.parse((r1.writeFile.mock.calls[0] as unknown as [string, string])[1]).meta.statut).toBe('verifie');

    const r2 = mk();
    await validerFiche(r2, v10, { baseSha: 'sha-ouverture' });
    expect((r2.writeFile.mock.calls[0] as unknown as [string, string, { sha?: string }])[2].sha).toBe('sha-ouverture');

    const r3 = mk(async () => { throw new ConflictError(); });
    await expect(validerFiche(r3, v10, { baseSha: 'vieux' })).rejects.toBeInstanceOf(ConflictError);

    const r4 = mk();
    await validerFiche(r4, v10, { baseSha: 'vieux', force: true });
    expect((r4.writeFile.mock.calls[0] as unknown as [string, string, { sha?: string }])[2].sha).toBe('sha-distant');

    const llm = vi.fn(async () => JSON.stringify(v10));
    const deps: GenerateDeps = { llm, validate: () => [], lint: () => [], render: () => ({ katexErrors: [], overflow: [] }) };
    expect((await correctFiche(v10, 'découpe la page 3', { system: 's', user: 'BRIEF…' }, deps)).ok).toBe(true);
    expect((llm.mock.calls[0][0] as { text: string }[])[0].text).toContain('découpe la page 3');
  });
});

describe('bibliothèque (index, cache, setExemple) & printPages', () => {
  const TREE = [
    { path: 'charte.md', type: 'blob' as const, sha: '0' },
    { path: 'corpus', type: 'tree' as const, sha: '1' },
    { path: 'corpus/json/maths/continuite-1.json', type: 'blob' as const, sha: '2' },
    { path: 'corpus/json/physique/optique.json', type: 'blob' as const, sha: '3' },
    { path: 'corpus/json/maths/.gitkeep', type: 'blob' as const, sha: '4' },
    { path: 'corpus/cours/maths/dénombrement.md', type: 'blob' as const, sha: '5' },
    { path: 'fonts/melbourne.ttf', type: 'blob' as const, sha: '6' },
  ];

  beforeEach(() => { window.print = vi.fn(); });
  afterEach(() => document.getElementById('print-page-style')?.remove());

  it('buildIndex, filterItems, loadIndex avec repli cache, setExemple et printPages', async () => {
    const items = buildIndex(TREE);
    expect(items).toEqual([
      { kind: 'fiche', matiere: 'maths', slug: 'continuite-1', path: 'corpus/json/maths/continuite-1.json', statut: 'verifie' },
      { kind: 'fiche', matiere: 'physique', slug: 'optique', path: 'corpus/json/physique/optique.json', statut: 'verifie' },
      { kind: 'cours', matiere: 'maths', slug: 'dénombrement', path: 'corpus/cours/maths/dénombrement.md' },
    ]);
    expect(filterItems(items, { matiere: 'maths' })).toHaveLength(2);
    expect(filterItems(items, { statut: 'verifie' })).toHaveLength(2);
    expect(filterItems(items, { text: 'DENOMBREMENT' }).map((i) => i.slug)).toEqual(['dénombrement']);

    const db = await openDb();
    const repo = { listTree: vi.fn(async () => TREE) };
    expect(await loadIndex(repo, db)).toHaveLength(3);
    expect(await db.get('library-index')).toHaveLength(3);

    const db2 = await openDb();
    const cached: LibraryItem[] = [{ kind: 'fiche', matiere: 'maths', slug: 'x', path: 'corpus/json/maths/x.json', statut: 'verifie' }];
    await db2.put('library-index', cached);
    expect(await loadIndex({ listTree: vi.fn(async () => { throw new NetworkError(); }) }, db2)).toEqual(cached);

    const fiche = { schema_version: '1.1', meta: { titre: 'T', matiere: 'maths', niveau: 'mpsi', chapitre: 'C', statut: 'verifie' }, pages: [] };
    const rEx = { readFile: vi.fn(async () => ({ content: JSON.stringify(fiche), sha: 'sha-lu' })), writeFile: vi.fn(async () => ({ sha: 'n' })) };
    await setExemple(rEx, 'corpus/json/maths/x.json', true);
    expect(JSON.parse((rEx.writeFile.mock.calls[0] as unknown as [string, string])[1]).meta.exemple).toBe(true);

    printPages('fiche');
    expect(document.getElementById('print-page-style')?.textContent).toContain('size: 1240px 1754px');
    expect(window.print).toHaveBeenCalledTimes(1);
  });
});

describe('Google Drive client', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('liste les fichiers, rejette en AuthError sur 401, télécharge, crée le dossier et gère POST/PATCH', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toContain('name+contains');
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer tok');
      return new Response(JSON.stringify({ files: [{ id: '1', name: 'cours.pdf', mimeType: 'application/pdf' }] }), { status: 200 });
    }));
    expect((await listDriveFiles({ token: 'tok', search: "algebre'1" }))[0].name).toBe('cours.pdf');

    vi.stubGlobal('fetch', vi.fn(async () => new Response('unauth', { status: 401 })));
    await expect(listDriveFiles({ token: 'bad' })).rejects.toBeInstanceOf(AuthError);

    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('alt=media')) return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
      if (url.includes('application%2Fvnd.google-apps.folder') || url.includes('mimeType+%3D+%27application')) return new Response(JSON.stringify({ files: [] }), { status: 200 });
      if (init?.method === 'POST' && !url.includes('/upload/')) return new Response(JSON.stringify({ id: 'fld-1', name: 'Séquentia', mimeType: 'application/vnd.google-apps.folder' }), { status: 200 });
      if (url.includes('in+parents')) return new Response(JSON.stringify({ files: [{ id: 'f-old', name: 'fiche.pdf', mimeType: 'application/pdf' }] }), { status: 200 });
      if (url.includes('/upload/')) return new Response(JSON.stringify({ id: init?.method === 'PATCH' ? 'f-old' : 'f-new', name: 'fiche.pdf', mimeType: 'application/pdf' }), { status: 200 });
      return new Response('{}', { status: 200 });
    }));

    expect([...(await downloadDriveFile('tok', '1'))]).toEqual([1, 2, 3]);
    const folder = await ensureSequentiaFolder('tok');
    expect(folder.id).toBe('fld-1');
    expect((await findDriveFileInFolder('tok', folder.id, 'fiche.pdf'))?.id).toBe('f-old');
    expect((await uploadDriveFile({ token: 'tok', folderId: folder.id, name: 'fiche.pdf', mimeType: 'application/pdf', data: new Uint8Array([9]) })).id).toBe('f-new');
    expect((await uploadDriveFile({ token: 'tok', folderId: folder.id, name: 'fiche.pdf', mimeType: 'application/pdf', data: new Uint8Array([9]), overwriteFileId: 'f-old' })).id).toBe('f-old');
  });

  it('gère appDataFolder (findAppDataFile, uploadAppDataFile POST/PATCH, deleteDriveFile) et inspectDriveBackup', async () => {
    const calls: Array<{ url: string; method: string; body?: unknown }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body });
      if (url.includes('spaces=appDataFolder')) {
        return new Response(JSON.stringify({ files: [{ id: 'app-1', name: VAULT_FILE_NAME, mimeType: 'application/json' }] }), { status: 200 });
      }
      if (url.includes('/upload/drive/v3/files/app-1')) {
        return new Response(JSON.stringify({ id: 'app-1', name: VAULT_FILE_NAME, mimeType: 'application/json' }), { status: 200 });
      }
      if (url.includes('/upload/drive/v3/files/bak-1')) {
        return new Response(JSON.stringify({ id: 'bak-1', name: 'sequentia-sauvegarde.json', mimeType: 'application/json' }), { status: 200 });
      }
      if (url.includes('/upload/drive/v3/files')) {
        return new Response(JSON.stringify({ id: 'app-new', name: VAULT_FILE_NAME, mimeType: 'application/json' }), { status: 200 });
      }
      if (init?.method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      if (url.includes('application%2Fvnd.google-apps.folder')) {
        return new Response(JSON.stringify({ files: [{ id: 'fld-s', name: 'Séquentia', mimeType: 'application/vnd.google-apps.folder' }] }), { status: 200 });
      }
      if (url.includes('in+parents')) {
        return new Response(JSON.stringify({ files: [{ id: 'bak-1', name: 'sequentia-sauvegarde.json', mimeType: 'application/json', modifiedTime: '2026-12-01T10:00:00Z' }] }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    }));

    const found = await findAppDataFile('tok', VAULT_FILE_NAME);
    expect(found?.id).toBe('app-1');
    expect(calls[0].url).toContain('spaces=appDataFolder');

    const created = await uploadAppDataFile({ token: 'tok', name: VAULT_FILE_NAME, mimeType: 'application/json', data: '{"ok":1}' });
    expect(created.id).toBe('app-new');

    const patched = await uploadAppDataFile({ token: 'tok', name: VAULT_FILE_NAME, mimeType: 'application/json', data: '{"ok":2}', overwriteFileId: 'app-1' });
    expect(patched.id).toBe('app-1');
    expect(calls.find((c) => c.url.includes('/upload/drive/v3/files/app-1'))?.method).toBe('PATCH');

    await deleteDriveFile('tok', 'app-1');
    expect(calls.find((c) => c.method === 'DELETE')?.url).toContain('/files/app-1');

    const backupInfo = await inspectDriveBackup('tok');
    expect(backupInfo).toEqual({
      folderId: 'fld-s',
      folderName: 'Séquentia',
      existingFileId: 'bak-1',
      existingModifiedTime: '2026-12-01T10:00:00Z',
    });

    const db = await openDb();
    const res = await syncBackupToDrive('tok', db, {
      folderId: backupInfo.folderId,
      folderName: backupInfo.folderName,
      existingFileId: backupInfo.existingFileId,
    });
    expect(res.updated).toBe(true);
    expect(res.fileName).toBe('sequentia-sauvegarde.json');
  });

  it('chiffre, inspecte, restaure et supprime le coffre personnel sur Google Drive (appDataFolder)', async () => {
    localStorage.clear();
    saveSettings({
      geminiKey: 'SECRET-GEMINI',
      githubToken: 'SECRET-GH',
      owner: 'alice',
      repo: 'Fiches',
      modeAvance: true,
      mode: 'sombre',
      coursPdfStyle: 'serif',
    });

    const secrets = collectLocalVaultSecrets();
    const envelope = await encryptVault(secrets, 'mon-code-secret', 'uid-alice');
    const serializedEnvelope = JSON.stringify(envelope);
    expect(serializedEnvelope).not.toContain('SECRET-GEMINI');
    expect(serializedEnvelope).not.toContain('SECRET-GH');
    expect(envelope.hasGeminiKey).toBe(true);
    expect(envelope.hasGithubToken).toBe(true);

    const decrypted = await decryptVault(envelope, 'mon-code-secret', 'uid-alice');
    expect(decrypted.geminiKey).toBe('SECRET-GEMINI');
    expect(decrypted.githubToken).toBe('SECRET-GH');
    expect(decrypted.settings.coursPdfStyle).toBe('serif');

    await expect(decryptVault(envelope, 'mauvais-code', 'uid-alice')).rejects.toThrow('Code secret incorrect');
    await expect(decryptVault(envelope, 'mon-code-secret', 'uid-autre')).rejects.toThrow('Code secret incorrect');
    await expect(encryptVault(secrets, '12', 'uid-alice')).rejects.toThrow('au moins 4 caractères');

    let storedFile: { id: string; content: string } | null = null;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('spaces=appDataFolder')) {
        return new Response(
          JSON.stringify({ files: storedFile ? [{ id: storedFile.id, name: VAULT_FILE_NAME, mimeType: 'application/json' }] : [] }),
          { status: 200 },
        );
      }
      if (url.includes('alt=media')) {
        if (!storedFile) return new Response('not found', { status: 404 });
        return new Response(storedFile.content, { status: 200 });
      }
      if (url.includes('/upload/drive/v3/files')) {
        const form = init?.body as FormData;
        const file = form.get('file') as File;
        const text = await file.text();
        storedFile = { id: init?.method === 'PATCH' && storedFile ? storedFile.id : 'vault-1', content: text };
        return new Response(JSON.stringify({ id: storedFile.id, name: VAULT_FILE_NAME, mimeType: 'application/json' }), { status: 200 });
      }
      if (init?.method === 'DELETE') {
        storedFile = null;
        return new Response(null, { status: 204 });
      }
      return new Response('{}', { status: 200 });
    }));

    expect(await inspectDriveVault('tok')).toBeNull();
    const saved = await saveDriveVault({ token: 'tok', userUid: 'uid-alice', passphrase: 'code-1234' });
    expect(saved.file.id).toBe('vault-1');
    expect(storedFile?.content).not.toContain('SECRET-GEMINI');

    const inspected = await inspectDriveVault('tok');
    expect(inspected?.envelope.hasGeminiKey).toBe(true);

    // Simule un nouvel appareil vierge puis restauration via coffre Drive
    localStorage.clear();
    expect(getSettings().geminiKey).toBe('');
    const restored = await restoreDriveVault({ token: 'tok', userUid: 'uid-alice', passphrase: 'code-1234' });
    expect(restored.secrets.geminiKey).toBe('SECRET-GEMINI');
    expect(getSettings().geminiKey).toBe('SECRET-GEMINI');
    expect(getSettings().githubToken).toBe('SECRET-GH');
    expect(getSettings().owner).toBe('alice');
    expect(getSettings().modeAvance).toBe(true);
    expect(getSettings().coursPdfStyle).toBe('serif');

    await deleteDriveVault('tok', 'vault-1');
    expect(storedFile).toBeNull();

    // Vérifie que restoreBackupFromDrive importe l'espace sans toucher aux clés API
    const db = await openDb();
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('application%2Fvnd.google-apps.folder')) {
        return new Response(JSON.stringify({ files: [{ id: 'fld-1', name: 'Séquentia', mimeType: 'application/vnd.google-apps.folder' }] }), { status: 200 });
      }
      if (url.includes('in+parents')) {
        return new Response(JSON.stringify({ files: [{ id: 'bak-1', name: 'sequentia-sauvegarde.json', mimeType: 'application/json' }] }), { status: 200 });
      }
      if (url.includes('alt=media')) {
        return new Response(
          JSON.stringify({ schema: 'sequentia-backup', backup_version: 1, exportedAt: '2026-12-01', corpus: {}, drafts: [], customFonts: [], styleSettings: { mode: 'clair' } }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    }));
    await restoreBackupFromDrive('tok', db);
    expect(getSettings().geminiKey).toBe('SECRET-GEMINI');
  });
});

describe('Mode local (CorpusStore) & Sauvegarde sans clés privées', () => {
  beforeEach(() => localStorage.clear());

  it('validerFiche, saveCours, loadIndex, loadSources et sauvegarde complète sans GitHub', async () => {
    const { saveCours } = await import('../src/lib/cours/save');
    const { loadSources } = await import('../src/lib/generate/sources');
    const { createBackup, formatBackupAge, restoreBackup } = await import('../src/lib/storage/backup');
    const { CorpusStore, DEFAULT_CHARTE_MD, seedStarterExample } = await import('../src/lib/storage/corpus');

    const db = await openDb();
    const corpus = new CorpusStore(db, null);

    // Charte intégrée disponible hors ligne
    expect((await corpus.readFile('charte.md')).content).toBe(DEFAULT_CHARTE_MD);

    // Enregistrement local de cours et de fiche sans dépôt GitHub
    const fiche: Fiche = JSON.parse(readFileSync('tests/fixtures/fiche-v10.json', 'utf8'));
    await saveCours(corpus, { matiere: 'maths', niveau: 'mpsi', chapitre: 'Suites', statut: 'verifie', source: 'notes' }, '# Suites\n\nSoit $(u_n)$ bornée.');
    const fichePath = await validerFiche(corpus, { ...fiche, meta: { ...fiche.meta, titre: 'Suites adjacentes', statut: 'a_verifier' } });

    const index = await loadIndex(corpus, db);
    expect(index.some((i) => i.path === fichePath && i.statut === 'verifie')).toBe(true);
    expect(index.some((i) => i.kind === 'cours' && i.slug === 'suites')).toBe(true);

    const sources = await loadSources(corpus, db, { id: 'b', matiere: 'maths', niveau: 'mpsi', chapitre: 'Suites', sujet: 'Suites' });
    expect(sources.charte).toContain('Checklist de relecture');
    expect(sources.examples.length).toBe(1);
    expect(sources.sections.length).toBeGreaterThanOrEqual(1);

    // Starter example + sauvegarde sans clés secrètes
    await seedStarterExample(corpus);
    saveSettings({ geminiKey: 'SECRET-GEMINI', githubToken: 'SECRET-GH', owner: 'draco', repo: 'Fiches', mode: 'sombre' });
    await db.putDraft({ id: 'd1', fiche: null, raw: '{}', problems: [], updatedAt: 100 });

    const bundle = await createBackup(db);
    const raw = JSON.stringify(bundle);
    expect(raw).not.toContain('SECRET-GEMINI');
    expect(raw).not.toContain('SECRET-GH');
    expect(formatBackupAge(getSettings().lastBackupAt).stale).toBe(false);

    // Restauration sur un appareil vierge qui a déjà une clé Gemini personnelle
    localStorage.clear();
    saveSettings({ geminiKey: 'CLE-AMI' });
    const db2 = await openDb();
    const summary = await restoreBackup(db2, raw);
    expect(summary.fiches).toBeGreaterThanOrEqual(2);
    expect(summary.cours).toBeGreaterThanOrEqual(2);
    expect(summary.drafts).toBe(1);
    expect(getSettings().geminiKey).toBe('CLE-AMI');
    expect(getSettings().mode).toBe('sombre');

    const corpus2 = new CorpusStore(db2, null);
    expect(await corpus2.deleteLocalFile(fichePath)).toBe(true);

    // Rejette les clés de pollution de prototype, chemins hors corpus et réglages CSS/SVG malveillants
    const malicious = JSON.stringify({
      schema: 'sequentia-backup',
      backup_version: 1,
      exportedAt: '2026-12-01',
      corpus: {
        '../escape.json': { content: '{}', sha: 'x', updatedAt: 1 },
        'arbitrary/key': { content: '{}', sha: 'x', updatedAt: 1 },
        '__proto__': { content: '{}', sha: 'x', updatedAt: 1 },
        'corpus/json/maths/valide.json': { content: '{}', sha: 'ok', updatedAt: 1 },
      },
      drafts: [],
      customFonts: [{ id: '1', family: 'Bad";color:red', weight: '400', style: 'normal', fileName: 'x.ttf', dataB64: 'not!b64!', addedAt: 1 }],
      styleSettings: {
        theme: 'invalid-theme',
        appLogo: { mode: 'image', texte: 'x', style: 'italique', monogramme: 'sigma', taille: 24, imageDataUrl: 'javascript:alert(1)' },
        ficheCouleurs: { preset: 'perso', custom: { titre: 'url(evil)', sousTitre: '#223344', logo: '#000' } },
      },
    });
    const db3 = await openDb();
    const resMal = await restoreBackup(db3, malicious);
    expect(resMal.fiches).toBe(1);
    expect(resMal.fonts).toBe(0);
    const storedCorpus = await db3.get('sequentia.corpus') as Record<string, unknown>;
    expect(Object.keys(storedCorpus)).toEqual(['corpus/json/maths/valide.json']);
    expect(getSettings().appLogo.mode).toBe('texte');
    expect(getSettings().appLogo.imageDataUrl).toBeUndefined();
    expect(getSettings().ficheCouleurs.custom.titre).toBe('#DD0033');
  });
});

