// Supabase Edge Function : relais d'arrière-plan Séquentia (Gemini + Web Push).
// Déploiement (PowerShell) : npx supabase functions deploy background-cours --no-verify-jwt
// (La vérification d'accès est assurée par le jeton Firebase Auth RS256 via FIREBASE_PROJECT_ID.)

import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

declare const EdgeRuntime: {
  waitUntil(promise: Promise<unknown>): void;
};

type JobAction = 'ping' | 'enqueue' | 'list' | 'status' | 'ack';

type EnqueueBody = {
  action: 'enqueue';
  ownerId?: string;
  geminiApiKey?: string;
  title?: string;
  fromPage?: number;
  toPage?: number;
  model?: string;
  prompt?: string;
  mimeType?: string;
  base64Data?: string;
  temperature?: number;
  pushSubscription?: Record<string, unknown> | null;
  appUrl?: string;
};

const MODEL_RE = /^[a-z0-9][a-z0-9.-]{2,63}$/i;
const ALLOWED_MIME = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);
const MAX_BASE64_CHARS = 12 * 1024 * 1024; // ~9 Mo binaire
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  const allowRaw = (Deno.env.get('ALLOWED_ORIGINS') ?? '').trim();
  const allowList = allowRaw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  let allowOrigin = '';
  if (allowList.length === 0) {
    allowOrigin = origin || 'null';
  } else if (origin && allowList.includes(origin)) {
    allowOrigin = origin;
  } else {
    allowOrigin = allowList[0];
  }

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

function jsonResponse(
  body: unknown,
  status: number,
  cors: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...cors,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

const GOOGLE_SECURETOKEN_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

type CachedJwks = {
  expiresAt: number;
  keys: Map<string, JsonWebKey>;
};

let jwksCache: CachedJwks | null = null;

type AuthResult =
  | { ok: true; mode: 'firebase'; uid: string; email?: string }
  | { ok: true; mode: 'relay' }
  | { ok: false; status: 401 | 403; error: string };

function base64UrlToBytes(input: string): Uint8Array {
  const clean = input.trim();
  const padded = clean.padEnd(clean.length + ((4 - (clean.length % 4)) % 4), '=');
  const base64 = padded.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function decodeJwtJson(segment: string): Record<string, unknown> | null {
  try {
    const text = new TextDecoder().decode(base64UrlToBytes(segment));
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function getGoogleJwk(kid: string, forceRefresh = false): Promise<JsonWebKey | null> {
  const now = Date.now();
  if (!forceRefresh && jwksCache && jwksCache.expiresAt > now) {
    const hit = jwksCache.keys.get(kid);
    if (hit) return hit;
  }

  const res = await fetch(GOOGLE_SECURETOKEN_JWKS_URL);
  if (!res.ok) return null;

  const cacheControl = res.headers.get('cache-control') ?? '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const ttlSec = Math.max(60, Math.min(21_600, maxAgeMatch ? Number(maxAgeMatch[1]) : 3_600));

  const data = (await res.json().catch(() => null)) as { keys?: Array<JsonWebKey & { kid?: string }> } | null;
  const map = new Map<string, JsonWebKey>();
  for (const key of data?.keys ?? []) {
    if (key && typeof key.kid === 'string' && key.kid) {
      map.set(key.kid, key);
    }
  }
  jwksCache = { expiresAt: now + ttlSec * 1000, keys: map };
  return map.get(kid) ?? null;
}

async function verifyFirebaseIdToken(token: string, projectId: string): Promise<AuthResult> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return { ok: false, status: 401, error: 'Jeton Firebase invalide.' };
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeJwtJson(headerB64);
  const payload = decodeJwtJson(payloadB64);
  if (!header || !payload) {
    return { ok: false, status: 401, error: 'Jeton Firebase illisible.' };
  }
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return { ok: false, status: 401, error: 'Signature Firebase invalide.' };
  }

  const jwk = (await getGoogleJwk(header.kid)) ?? (await getGoogleJwk(header.kid, true));
  if (!jwk) {
    return { ok: false, status: 401, error: 'Clé publique Firebase introuvable.' };
  }

  let cryptoKey: CryptoKey;
  let sigBytes: Uint8Array;
  try {
    cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    sigBytes = base64UrlToBytes(sigB64);
  } catch {
    return { ok: false, status: 401, error: 'Clé de vérification invalide.' };
  }

  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    sigBytes,
    new TextEncoder().encode(`${headerB64}.${payloadB64}`),
  );
  if (!valid) {
    return { ok: false, status: 401, error: 'Jeton Firebase non authentique.' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIss = `https://securetoken.google.com/${projectId}`;
  const sub = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  const exp = typeof payload.exp === 'number' ? payload.exp : 0;
  const iat = typeof payload.iat === 'number' ? payload.iat : Number.POSITIVE_INFINITY;
  const authTime = payload.auth_time === undefined ? 0 : (typeof payload.auth_time === 'number' ? payload.auth_time : Number.POSITIVE_INFINITY);

  if (payload.iss !== expectedIss || payload.aud !== projectId) {
    return { ok: false, status: 401, error: 'Projet Firebase non autorisé.' };
  }
  if (!sub || sub.length > 128) {
    return { ok: false, status: 401, error: 'Identifiant utilisateur manquant.' };
  }
  if (exp <= nowSec || iat > nowSec + 60 || authTime > nowSec + 60) {
    return { ok: false, status: 401, error: 'Session expirée, reconnecte-toi.' };
  }

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : undefined;
  const allowEmailsRaw = (Deno.env.get('ALLOWED_EMAILS') ?? '').trim();
  if (allowEmailsRaw) {
    const allowEmails = allowEmailsRaw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (!email || payload.email_verified !== true || !allowEmails.includes(email)) {
      return { ok: false, status: 403, error: 'Compte non autorisé sur ce relais.' };
    }
  }

  return { ok: true, mode: 'firebase', uid: sub, email };
}

async function constantTimeEquals(provided: string, expected: string): Promise<boolean> {
  if (!provided || !expected) return false;
  const enc = new TextEncoder();
  const [aBuf, bBuf] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(provided)),
    crypto.subtle.digest('SHA-256', enc.encode(expected)),
  ]);
  const a = new Uint8Array(aBuf);
  const b = new Uint8Array(bBuf);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function authenticateRequest(req: Request): Promise<AuthResult> {
  const auth = req.headers.get('authorization') ?? '';
  if (!auth.toLowerCase().startsWith('bearer ')) {
    return { ok: false, status: 401, error: 'Connexion requise.' };
  }
  const token = auth.slice(7).trim();
  if (!token) {
    return { ok: false, status: 401, error: 'Jeton manquant.' };
  }

  const firebaseProjectId = (Deno.env.get('FIREBASE_PROJECT_ID') ?? '').trim();
  const relayToken = (Deno.env.get('RELAY_TOKEN') ?? '').trim();

  // Mode principal (sans RELAY_TOKEN côté utilisateur) : vérification cryptographique Firebase Auth.
  if (firebaseProjectId && token.split('.').length === 3) {
    return verifyFirebaseIdToken(token, firebaseProjectId);
  }

  // Fallback optionnel RELAY_TOKEN (utile pour un ping automatique hebdomadaire ou un ancien client).
  if (relayToken && (await constantTimeEquals(token, relayToken))) {
    return { ok: true, mode: 'relay' };
  }

  if (!firebaseProjectId && !relayToken) {
    return { ok: false, status: 401, error: 'FIREBASE_PROJECT_ID non configuré sur le relais.' };
  }
  return { ok: false, status: 401, error: 'Non autorisé.' };
}

async function sha256Hex(value: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function resolveOwnerHash(authResult: AuthResult, payload: Record<string, unknown>): Promise<string> {
  if (authResult.ok && authResult.mode === 'firebase') {
    return sha256Hex(authResult.uid);
  }
  const raw = String(payload.ownerId ?? '').trim();
  if (!raw) return 'shared';
  return sha256Hex(raw);
}

function getAdminSupabase() {
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!url || !serviceKey) {
    throw new Error('SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY manquant.');
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false },
  });
}

function isPushConfigured(): boolean {
  return Boolean(
    Deno.env.get('VAPID_PUBLIC_KEY') &&
      Deno.env.get('VAPID_PRIVATE_KEY') &&
      Deno.env.get('VAPID_SUBJECT'),
  );
}

async function sendCompletionPush(
  subscription: Record<string, unknown> | null | undefined,
  payload: { title: string; body: string; url?: string; tag?: string },
): Promise<void> {
  if (!subscription || !isPushConfigured()) return;
  try {
    webpush.setVapidDetails(
      Deno.env.get('VAPID_SUBJECT')!,
      Deno.env.get('VAPID_PUBLIC_KEY')!,
      Deno.env.get('VAPID_PRIVATE_KEY')!,
    );
    await webpush.sendNotification(
      subscription as unknown as webpush.PushSubscription,
      JSON.stringify(payload),
    );
  } catch {
    // Une souscription expirée ne doit jamais faire échouer le résultat du job.
  }
}

async function processGeminiJob(jobId: string, body: EnqueueBody): Promise<void> {
  const sb = getAdminSupabase();
  // Priorité à la clé envoyée par l'utilisateur pour CE lot (utilisée en mémoire uniquement, jamais stockée en base).
  const geminiKey = String(body.geminiApiKey ?? Deno.env.get('GEMINI_API_KEY') ?? '').trim();
  const title = (body.title ?? 'Cours').slice(0, 120);
  const model = (body.model ?? 'gemini-2.5-flash').trim();
  const parts: unknown[] = [];

  if (body.base64Data && body.mimeType) {
    parts.push({
      inlineData: {
        mimeType: body.mimeType,
        data: body.base64Data,
      },
    });
  }
  parts.push({ text: body.prompt ?? '' });

  try {
    if (!geminiKey) throw new Error('Aucune clé Gemini fournie (ni par l’utilisateur ni côté serveur).');

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig: {
            temperature: typeof body.temperature === 'number' ? Math.max(0, Math.min(1, body.temperature)) : 0.2,
          },
        }),
      },
    );

    const data = await res.json();
    if (!res.ok) {
      const msg = data?.error?.message || `Erreur Gemini HTTP ${res.status}`;
      throw new Error(String(msg).slice(0, 280));
    }

    const candidate = data?.candidates?.[0];
    const finishReason = candidate?.finishReason;
    if (finishReason === 'MAX_TOKENS') {
      throw new Error('Réponse tronquée par Gemini (MAX_TOKENS). Découpe ce lot en moins de pages.');
    }

    const text = (candidate?.content?.parts ?? [])
      .map((p: { text?: string }) => (typeof p?.text === 'string' ? p.text : ''))
      .join('')
      .trim();

    if (!text) {
      throw new Error('Réponse Gemini vide.');
    }

    await sb
      .from('bg_jobs')
      .update({
        status: 'done',
        result_md: text,
        error: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', jobId);

    await sendCompletionPush(body.pushSubscription, {
      title: `Séquentia · Lot prêt`,
      body: `${title} (pages ${body.fromPage ?? 1}–${body.toPage ?? body.fromPage ?? 1}) est transcrit.`,
      url: body.appUrl || '/',
      tag: `sequentia-job-${jobId}`,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erreur inconnue';
    await sb
      .from('bg_jobs')
      .update({
        status: 'error',
        error: message.slice(0, 280),
        updated_at: new Date().toISOString(),
      })
      .eq('id', jobId);

    await sendCompletionPush(body.pushSubscription, {
      title: `Séquentia · Échec d’un lot`,
      body: `${title} : ${message.slice(0, 120)}`,
      url: body.appUrl || '/',
      tag: `sequentia-job-${jobId}`,
    });
  }
}

Deno.serve(async (req: Request) => {
  const cors = getCorsHeaders(req);
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Méthode non autorisée' }, 405, cors);
  }
  const authResult = await authenticateRequest(req);
  if (!authResult.ok) {
    return jsonResponse({ error: authResult.error }, authResult.status, cors);
  }

  let payload: Record<string, unknown>;
  try {
    payload = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'JSON invalide' }, 400, cors);
  }

  const action = String(payload.action ?? '') as JobAction;

  if (action === 'ping') {
    const sb = getAdminSupabase();
    // Petite lecture DB pour empêcher la mise en pause après 7 jours d'inactivité.
    await sb.from('bg_jobs').select('id').limit(1);
    return jsonResponse(
      {
        ok: true,
        authMode: authResult.mode,
        configured: {
          firebase: Boolean((Deno.env.get('FIREBASE_PROJECT_ID') ?? '').trim()),
          gemini: Boolean(Deno.env.get('GEMINI_API_KEY')),
          push: isPushConfigured(),
        },
      },
      200,
      cors,
    );
  }

  // En mode Firebase Auth, un éventuel RELAY_TOKEN ne sert qu'au ping hebdomadaire (jamais aux lots utilisateurs).
  if (authResult.mode === 'relay' && (Deno.env.get('FIREBASE_PROJECT_ID') ?? '').trim()) {
    return jsonResponse({ error: 'Connexion Firebase requise pour cette action.' }, 403, cors);
  }

  const sb = getAdminSupabase();

  const ownerHash = await resolveOwnerHash(authResult, payload);

  if (action === 'list') {
    const { data, error } = await sb
      .from('bg_jobs')
      .select('id, title, from_page, to_page, model, status, result_md, error, created_at, updated_at')
      .eq('owner_hash', ownerHash)
      .order('created_at', { ascending: false })
      .limit(20);
    if (error) return jsonResponse({ error: 'Lecture de la file impossible.' }, 500, cors);
    return jsonResponse({ jobs: data ?? [] }, 200, cors);
  }

  if (action === 'status') {
    const id = String(payload.id ?? '');
    if (!UUID_RE.test(id)) return jsonResponse({ error: 'Identifiant invalide' }, 400, cors);
    const { data, error } = await sb
      .from('bg_jobs')
      .select('id, title, from_page, to_page, model, status, result_md, error, created_at, updated_at')
      .eq('id', id)
      .eq('owner_hash', ownerHash)
      .maybeSingle();
    if (error || !data) return jsonResponse({ error: 'Lot introuvable.' }, 404, cors);
    return jsonResponse({ job: data }, 200, cors);
  }

  if (action === 'ack') {
    const id = String(payload.id ?? '');
    if (!UUID_RE.test(id)) return jsonResponse({ error: 'Identifiant invalide' }, 400, cors);
    const { error } = await sb.from('bg_jobs').delete().eq('id', id).eq('owner_hash', ownerHash);
    if (error) return jsonResponse({ error: 'Suppression impossible.' }, 500, cors);
    return jsonResponse({ ok: true }, 200, cors);
  }

  if (action === 'enqueue') {
    const body = payload as EnqueueBody;
    const title = String(body.title ?? 'Cours').trim().slice(0, 120) || 'Cours';
    const fromPage = Number(body.fromPage ?? 1);
    const toPage = Number(body.toPage ?? fromPage);
    const model = String(body.model ?? 'gemini-2.5-flash').trim();
    const prompt = String(body.prompt ?? '').trim();
    const perReqGeminiKey = String(body.geminiApiKey ?? '').trim();

    if (!perReqGeminiKey && !Deno.env.get('GEMINI_API_KEY')) {
      return jsonResponse({ error: 'Clé Gemini manquante.' }, 400, cors);
    }
    if (!Number.isInteger(fromPage) || fromPage < 1 || !Number.isInteger(toPage) || toPage < fromPage) {
      return jsonResponse({ error: 'Plage de pages invalide.' }, 400, cors);
    }
    if (!MODEL_RE.test(model)) {
      return jsonResponse({ error: 'Nom de modèle invalide.' }, 400, cors);
    }
    if (!prompt || prompt.length > 60_000) {
      return jsonResponse({ error: 'Prompt manquant ou trop volumineux.' }, 400, cors);
    }
    if (body.base64Data) {
      if (!body.mimeType || !ALLOWED_MIME.has(body.mimeType)) {
        return jsonResponse({ error: 'Format de fichier non autorisé.' }, 400, cors);
      }
      if (body.base64Data.length > MAX_BASE64_CHARS) {
        return jsonResponse({ error: 'Lot trop lourd (max ~9 Mo).' }, 400, cors);
      }
    }

    const { data, error } = await sb
      .from('bg_jobs')
      .insert({
        owner_hash: ownerHash,
        title,
        from_page: fromPage,
        to_page: toPage,
        model,
        status: 'running',
        push_subscription: body.pushSubscription ?? null,
      })
      .select('id, status')
      .single();

    if (error || !data) {
      return jsonResponse({ error: 'Création du lot impossible.' }, 500, cors);
    }

    // L'appel Gemini + la notification Web Push continuent même si l'utilisateur ferme l'app.
    // La clé Gemini éventuelle reste uniquement en mémoire le temps de l'appel (jamais écrite en base).
    EdgeRuntime.waitUntil(
      processGeminiJob(data.id, {
        ...body,
        geminiApiKey: perReqGeminiKey || undefined,
        title,
        fromPage,
        toPage,
        model,
        prompt,
      }),
    );

    return jsonResponse({ id: data.id, status: data.status }, 202, cors);
  }

  return jsonResponse({ error: 'Action inconnue' }, 400, cors);
});
