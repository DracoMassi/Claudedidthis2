import { deleteDoc, doc, getDoc, increment, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore';
import { getFirebaseAuth, getFirebaseDb, handleFirestoreError, OperationType } from '../firebase/client';
import { parseCoursMd } from '../cours/checks';
import { extractCoursTitle } from '../cours/preview';
import { coursPath, saveCours } from '../cours/save';
import { validateFiche } from '../schema/validate';
import { slugify } from '../slug';
import type { Fiche } from '../types';
import type { CorpusStore } from './corpus';
import { getShareableAppUrl } from './share';

export type ShareBundleItem = {
  kind: 'cours' | 'fiche';
  name: string;
  content: string;
};

export type ShareBundlePayload = {
  v: 1;
  items: ShareBundleItem[];
};

export type ShareLinkResult = {
  url: string;
  shareId: string;
  keyB64: string;
  expiresAt: Date;
  maxReads: number;
  itemCount: number;
  sizeBytes: number;
  rawBytes: number;
};

export type PeekedShareBundle = {
  source: 'firestore' | 'offline';
  shareId?: string;
  keyB64?: string;
  items: ShareBundleItem[];
  expiresAt?: Date;
  maxReads?: number;
  reads?: number;
};

export type ImportedShareSummary = {
  cours: number;
  fiches: number;
  skipped: number;
  burned: boolean;
  remainingReads?: number;
};

const MAX_CIPHERTEXT_LEN = 850_000;
const MAX_BUNDLE_ITEMS = 100;
const SHARE_ID_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const OFFLINE_PREFIX = 'SEQ1.';

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64: string): Uint8Array {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const bin = atob(padded + '='.repeat(padLen));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function generateShareId(len = 16): string {
  const rand = new Uint8Array(len);
  crypto.getRandomValues(rand);
  let out = '';
  for (let i = 0; i < len; i++) out += SHARE_ID_ALPHABET[rand[i] % SHARE_ID_ALPHABET.length];
  return out;
}

async function compressUtf8(text: string): Promise<Uint8Array> {
  const raw = new TextEncoder().encode(text);
  if (typeof CompressionStream === 'function') {
    try {
      const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      const buf = await new Response(stream).arrayBuffer();
      const comp = new Uint8Array(buf);
      if (comp.length < raw.length) {
        const out = new Uint8Array(comp.length + 1);
        out[0] = 1; // deflate-raw
        out.set(comp, 1);
        return out;
      }
    } catch { /* fallback non compressé */ }
  }
  const out = new Uint8Array(raw.length + 1);
  out[0] = 0; // raw UTF-8
  out.set(raw, 1);
  return out;
}

async function decompressUtf8(data: Uint8Array): Promise<string> {
  if (data.length < 1) throw new Error('Paquet de partage vide ou corrompu.');
  const flag = data[0];
  const body = data.subarray(1);
  if (flag === 0) {
    return new TextDecoder().decode(body);
  }
  if (flag === 1) {
    if (typeof DecompressionStream !== 'function') {
      throw new Error('Ton navigateur ne supporte pas la décompression de ce lien.');
    }
    const stream = new Blob([body.slice()]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const buf = await new Response(stream).arrayBuffer();
    return new TextDecoder().decode(buf);
  }
  throw new Error('Format de paquet de partage non reconnu.');
}

function validateBundlePayload(parsed: unknown): ShareBundlePayload {
  if (!parsed || typeof parsed !== 'object') throw new Error('Contenu de partage invalide.');
  const obj = parsed as { v?: unknown; items?: unknown };
  if (obj.v !== 1 || !Array.isArray(obj.items) || obj.items.length === 0) {
    throw new Error('Format de partage non reconnu.');
  }
  if (obj.items.length > MAX_BUNDLE_ITEMS) {
    throw new Error(`Trop de documents dans ce partage (max ${MAX_BUNDLE_ITEMS}).`);
  }
  const items: ShareBundleItem[] = [];
  for (const it of obj.items) {
    if (!it || typeof it !== 'object') continue;
    const rec = it as { kind?: unknown; name?: unknown; content?: unknown };
    if ((rec.kind !== 'cours' && rec.kind !== 'fiche') || typeof rec.content !== 'string' || typeof rec.name !== 'string') {
      continue;
    }
    items.push({ kind: rec.kind, name: rec.name.slice(0, 180), content: rec.content });
  }
  if (!items.length) throw new Error('Aucun cours ou fiche exploitable dans ce partage.');
  return { v: 1, items };
}

/** Chiffre un lot de cours/fiches côté client (AES-GCM 256 + deflate-raw). La clé n’est jamais envoyée au serveur. */
export async function encryptShareBundle(items: ShareBundleItem[]): Promise<{
  ciphertextB64: string;
  ivB64: string;
  keyB64: string;
  rawBytes: number;
  sizeBytes: number;
}> {
  if (!items.length) throw new Error('Sélectionne au moins un cours ou une fiche à partager.');
  if (items.length > MAX_BUNDLE_ITEMS) throw new Error(`Maximum ${MAX_BUNDLE_ITEMS} documents par partage.`);
  const json = JSON.stringify({ v: 1, items } satisfies ShareBundlePayload);
  const rawBytes = new TextEncoder().encode(json).length;
  const compressed = await compressUtf8(json);

  const keyRaw = new Uint8Array(32);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(keyRaw);
  crypto.getRandomValues(iv);

  const cryptoKey = await crypto.subtle.importKey('raw', keyRaw, { name: 'AES-GCM' }, false, ['encrypt']);
  const encBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, compressed.slice());
  const ciphertextB64 = bytesToBase64Url(new Uint8Array(encBuf));

  return {
    ciphertextB64,
    ivB64: bytesToBase64Url(iv),
    keyB64: bytesToBase64Url(keyRaw),
    rawBytes,
    sizeBytes: ciphertextB64.length,
  };
}

/** Déchiffre un paquet chiffré côté client à l'aide de la clé issue du #fragment. */
export async function decryptShareBundle(
  ciphertextB64: string,
  ivB64: string,
  keyB64: string,
): Promise<ShareBundlePayload> {
  try {
    const keyRaw = base64UrlToBytes(keyB64);
    const iv = base64UrlToBytes(ivB64);
    const cipher = base64UrlToBytes(ciphertextB64);
    if (keyRaw.length !== 32) throw new Error('Clé de déchiffrement invalide.');
    const cryptoKey = await crypto.subtle.importKey('raw', keyRaw.slice(), { name: 'AES-GCM' }, false, ['decrypt']);
    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv.slice() }, cryptoKey, cipher.slice());
    const json = await decompressUtf8(new Uint8Array(plainBuf));
    return validateBundlePayload(JSON.parse(json));
  } catch (e) {
    if (e instanceof Error && /navigateur|non reconnu|exploitable/.test(e.message)) throw e;
    throw new Error('Impossible de déchiffrer ce lien (clé incomplète, modifiée ou corrompue).');
  }
}

/** Encode un petit lot hors-ligne en texte compact `SEQ1.<base64url>` (zéro serveur). */
export async function encodeOfflineShareCode(items: ShareBundleItem[]): Promise<string> {
  const json = JSON.stringify({ v: 1, items } satisfies ShareBundlePayload);
  const compressed = await compressUtf8(json);
  return `${OFFLINE_PREFIX}${bytesToBase64Url(compressed)}`;
}

/** Décode un code compact hors-ligne `SEQ1.<base64url>`. */
export async function decodeOfflineShareCode(code: string): Promise<ShareBundlePayload> {
  const clean = code.trim().replace(/\s+/g, '');
  if (!clean.startsWith(OFFLINE_PREFIX)) throw new Error('Code compact invalide (doit commencer par SEQ1.).');
  const bytes = base64UrlToBytes(clean.slice(OFFLINE_PREFIX.length));
  const json = await decompressUtf8(bytes);
  return validateBundlePayload(JSON.parse(json));
}

/** Crée un lien court autodestructible dans Firestore (chiffrement zero-knowledge). */
export async function createSharedBundleLink(o: {
  items: ShareBundleItem[];
  maxReads: number;
  ttlHours: number;
}): Promise<ShareLinkResult> {
  const user = getFirebaseAuth().currentUser;
  if (!user) {
    throw new Error('Connecte-toi avec Google (Réglages) pour créer un lien court autodestructible, ou utilise le code compact hors-ligne.');
  }
  const encrypted = await encryptShareBundle(o.items);
  if (encrypted.ciphertextB64.length > MAX_CIPHERTEXT_LEN) {
    throw new Error('Sélection trop volumineuse pour un seul lien (max ~850 Ko compressés). Partage en deux fois ou exporte en fichier.');
  }

  const maxReads = Math.max(1, Math.min(100, Math.floor(o.maxReads)));
  const ttlHours = Math.max(1, Math.min(24 * 30, Math.floor(o.ttlHours)));
  const shareId = generateShareId(16);
  const expiresAt = new Date(Date.now() + ttlHours * 3_600_000);
  const path = `shared_bundles/${shareId}`;

  try {
    await setDoc(doc(getFirebaseDb(), 'shared_bundles', shareId), {
      v: 1,
      creatorId: user.uid,
      ciphertext: encrypted.ciphertextB64,
      iv: encrypted.ivB64,
      itemCount: o.items.length,
      maxReads,
      reads: 0,
      expiresAt: Timestamp.fromDate(expiresAt),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  const baseUrl = getShareableAppUrl() || (typeof window !== 'undefined' ? `${window.location.origin}/` : '');
  const u = new URL(baseUrl);
  u.searchParams.set('s', shareId);
  u.hash = encrypted.keyB64;

  return {
    url: u.toString(),
    shareId,
    keyB64: encrypted.keyB64,
    expiresAt,
    maxReads,
    itemCount: o.items.length,
    sizeBytes: encrypted.sizeBytes,
    rawBytes: encrypted.rawBytes,
  };
}

/** Parse une URL `?s=<id>#<key>`, un raccourci `<id>#<key>`, ou un code hors-ligne `SEQ1.<data>`. */
export function parseShareInput(raw: string):
  | { kind: 'firestore'; shareId: string; keyB64: string }
  | { kind: 'offline'; code: string }
  | null {
  const s = raw.trim();
  if (!s) return null;

  if (s.replace(/\s+/g, '').startsWith(OFFLINE_PREFIX)) {
    return { kind: 'offline', code: s.replace(/\s+/g, '') };
  }

  // URL complète ou relative (?s=abc#key)
  try {
    const candidate = s.startsWith('http://') || s.startsWith('https://')
      ? s
      : s.startsWith('?')
        ? `https://local.invalid/${s}`
        : null;
    if (candidate) {
      const u = new URL(candidate);
      const id = u.searchParams.get('s')?.trim() ?? '';
      const key = u.hash.replace(/^#/, '').trim();
      if (/^[a-zA-Z0-9_-]{8,128}$/.test(id) && key.length >= 20) {
        return { kind: 'firestore', shareId: id, keyB64: key };
      }
      const code = u.hash.replace(/^#code=/, '').trim();
      if (code.startsWith(OFFLINE_PREFIX)) {
        return { kind: 'offline', code };
      }
    }
  } catch { /* fallback court */ }

  // Raccourci `shareId#keyB64`
  const shortMatch = s.match(/^([a-zA-Z0-9_-]{8,128})#([a-zA-Z0-9_-]{20,})$/);
  if (shortMatch) {
    return { kind: 'firestore', shareId: shortMatch[1], keyB64: shortMatch[2] };
  }

  return null;
}

/** Lit et déchiffre un partage pour aperçu SANS consommer de lecture (protège contre les bots de prévisualisation). */
export async function peekSharedBundle(rawInput: string): Promise<PeekedShareBundle> {
  const parsed = parseShareInput(rawInput);
  if (!parsed) {
    throw new Error('Lien ou code de partage invalide. Colle le lien complet (avec le #…) ou un code SEQ1.…');
  }
  if (parsed.kind === 'offline') {
    const payload = await decodeOfflineShareCode(parsed.code);
    return { source: 'offline', items: payload.items };
  }

  const ref = doc(getFirebaseDb(), 'shared_bundles', parsed.shareId);
  let snap;
  try {
    snap = await getDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `shared_bundles/${parsed.shareId}`);
  }
  if (!snap.exists()) {
    throw new Error('Ce lien a déjà été autodétruit, a expiré ou n’existe pas.');
  }
  const data = snap.data() as {
    ciphertext?: string;
    iv?: string;
    maxReads?: number;
    reads?: number;
    expiresAt?: Timestamp;
  };
  const expiresAt = data.expiresAt?.toDate ? data.expiresAt.toDate() : undefined;
  const maxReads = typeof data.maxReads === 'number' ? data.maxReads : 1;
  const reads = typeof data.reads === 'number' ? data.reads : 0;

  if (expiresAt && expiresAt.getTime() <= Date.now()) {
    try { await deleteDoc(ref); } catch { /* ignore */ }
    throw new Error('Ce lien de partage a expiré et a été détruit.');
  }
  if (reads >= maxReads) {
    try { await deleteDoc(ref); } catch { /* ignore */ }
    throw new Error('Ce lien a déjà atteint sa limite de lectures et a été détruit.');
  }
  if (!data.ciphertext || !data.iv) {
    throw new Error('Paquet de partage incomplet.');
  }

  const payload = await decryptShareBundle(data.ciphertext, data.iv, parsed.keyB64);
  return {
    source: 'firestore',
    shareId: parsed.shareId,
    keyB64: parsed.keyB64,
    items: payload.items,
    expiresAt,
    maxReads,
    reads,
  };
}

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

/** Importe un paquet aperçu dans la bibliothèque locale, incrémente le compteur et détruit le lien si dernière lecture. */
export async function importPeekedShareBundle(
  bundle: PeekedShareBundle,
  corpus: CorpusStore,
  defaults: { matiere?: string; niveau?: string } = {},
): Promise<ImportedShareSummary> {
  const summary: ImportedShareSummary = { cours: 0, fiches: 0, skipped: 0, burned: false };
  const existingEntries = await corpus.listTree();
  const existingPaths = new Set(existingEntries.map((e) => e.path));

  for (const item of bundle.items) {
    if (item.kind === 'fiche') {
      try {
        const parsed = JSON.parse(item.content) as unknown;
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
      } catch { /* fallback skipped */ }
      summary.skipped++;
      continue;
    }

    const stem = item.name.replace(/\.[^.]+$/, '') || 'Cours partagé';
    const parsed = parseCoursMd(item.content, {
      matiere: defaults.matiere || 'maths',
      niveau: defaults.niveau || 'mpsi',
      chapitre: '',
      source: 'partagé',
      statut: 'a_verifier',
    });
    const baseTitle = parsed.meta.chapitre.trim() || extractCoursTitle(parsed.body, stem);
    let chapitre = baseTitle;
    let n = 2;
    while (existingPaths.has(coursPath({ matiere: parsed.meta.matiere, chapitre }))) {
      chapitre = `${baseTitle} (${n++})`;
    }
    const savedPath = await saveCours(corpus, { ...parsed.meta, chapitre }, parsed.body);
    existingPaths.add(savedPath);
    summary.cours++;
  }

  if (bundle.source === 'firestore' && bundle.shareId) {
    const ref = doc(getFirebaseDb(), 'shared_bundles', bundle.shareId);
    const maxReads = bundle.maxReads ?? 1;
    const prevReads = bundle.reads ?? 0;
    try {
      await updateDoc(ref, { reads: increment(1) });
      if (prevReads + 1 >= maxReads) {
        await deleteDoc(ref);
        summary.burned = true;
        summary.remainingReads = 0;
      } else {
        summary.remainingReads = Math.max(0, maxReads - (prevReads + 1));
      }
    } catch {
      /* Si déjà consommé en parallèle ou supprimé, l'import local reste réussi. */
    }
  }

  return summary;
}
