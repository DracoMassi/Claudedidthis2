/**
 * Client léger pour le relais d'arrière-plan Séquentia (Supabase Edge Function + Web Push).
 * Aucun secret n'est stocké ici : l'URL publique et la clé VAPID publique proviennent
 * des variables Vite (`VITE_SUPABASE_RELAY_URL`, `VITE_VAPID_PUBLIC_KEY`).
 */

export type RelayConfig = {
  url: string;
  vapidPublicKey: string;
};

export type RelayJobStatus = 'queued' | 'running' | 'done' | 'error';

export type RelayJobRecord = {
  id: string;
  title: string;
  from_page: number;
  to_page: number;
  model: string;
  status: RelayJobStatus;
  result_md: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
};

export type EnqueueRelayJobInput = {
  ownerId?: string;
  geminiApiKey?: string;
  title: string;
  fromPage: number;
  toPage: number;
  model: string;
  prompt: string;
  mimeType?: string;
  base64Data?: string;
  temperature?: number;
  pushSubscription?: PushSubscriptionJSON | null;
  appUrl?: string;
};

export const DEFAULT_SUPABASE_RELAY_URL =
  'https://fynsxtjntmmzfcropmmw.supabase.co/functions/v1/background-cours';

/** Clé publique VAPID (P-256 non secrète) utilisée côté navigateur pour PushManager.subscribe. */
export const DEFAULT_VAPID_PUBLIC_KEY =
  'BLHSIUDLgij9JhVxgq92vNQuIpjvvuDijBhZQMVTeZCB0qQArJHCOowR_I0NV32_mCJUTut9OXpB-b6yXhIz-jk';

const PUSH_SUB_KEY = 'sequentia.pushSubscription';

export function getRelayConfig(overrides?: { url?: string; vapidPublicKey?: string }): RelayConfig {
  const url = String(
    overrides?.url || import.meta.env?.VITE_SUPABASE_RELAY_URL || DEFAULT_SUPABASE_RELAY_URL,
  )
    .trim()
    .replace(/\/+$/, '');
  const vapidPublicKey = String(
    overrides?.vapidPublicKey || import.meta.env?.VITE_VAPID_PUBLIC_KEY || DEFAULT_VAPID_PUBLIC_KEY,
  ).trim();
  return { url, vapidPublicKey };
}

export function savePushSubscription(sub: PushSubscriptionJSON | null): void {
  try {
    if (!sub) localStorage.removeItem(PUSH_SUB_KEY);
    else localStorage.setItem(PUSH_SUB_KEY, JSON.stringify(sub));
  } catch { /* stockage local indisponible */ }
}

export function loadPushSubscription(): PushSubscriptionJSON | null {
  try {
    const raw = localStorage.getItem(PUSH_SUB_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as PushSubscriptionJSON) : null;
  } catch {
    return null;
  }
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

/** Convertit une clé publique VAPID base64url en Uint8Array utilisable par PushManager.subscribe. */
export function urlBase64ToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padded = base64Url.trim().padEnd(base64Url.trim().length + ((4 - (base64Url.trim().length % 4)) % 4), '=');
  const base64 = padded.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const buffer = new ArrayBuffer(raw.length);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Demande la permission de notification et souscrit l'appareil au Web Push. */
export async function subscribeToWebPush(vapidPublicKey: string): Promise<PushSubscriptionJSON | null> {
  if (!vapidPublicKey.trim() || !isPushSupported()) return null;
  try {
    const permission = Notification.permission === 'granted'
      ? 'granted'
      : await Notification.requestPermission();
    if (permission !== 'granted') return null;

    const reg = await navigator.serviceWorker.ready;
    const existing = await reg.pushManager.getSubscription();
    if (existing) return existing.toJSON();

    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    });
    return sub.toJSON();
  } catch {
    return null;
  }
}

async function callRelay<T>(
  url: string,
  token: string,
  body: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const cleanUrl = url.trim().replace(/\/+$/, '');
  const cleanToken = token.trim();
  if (!cleanUrl) throw new Error('URL du relais Supabase non configurée.');
  if (!cleanToken) throw new Error('Jeton du relais Supabase manquant.');

  const res = await fetchImpl(cleanUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cleanToken}`,
    },
    body: JSON.stringify(body),
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(String(data.error ?? `Erreur relais HTTP ${res.status}`));
  }
  return data as T;
}

/**
 * Récupère automatiquement le jeton de session Firebase Auth de l'utilisateur connecté.
 * Permet d'appeler le relais Supabase sans jamais saisir de RELAY_TOKEN.
 */
export async function getFirebaseIdToken(forceRefresh = false): Promise<string> {
  const { getFirebaseAuth } = await import('../firebase/client');
  const user = getFirebaseAuth().currentUser;
  if (!user) {
    throw new Error('Connecte-toi à ton compte Séquentia pour utiliser l’arrière-plan.');
  }
  const token = await user.getIdToken(forceRefresh);
  if (!token) {
    throw new Error('Impossible de récupérer le jeton de session Firebase.');
  }
  return token;
}

export async function pingRelay(
  url: string,
  token: string,
  fetchImpl?: typeof fetch,
): Promise<{ ok: boolean; authMode?: 'firebase' | 'relay'; configured: { firebase?: boolean; gemini: boolean; push: boolean } }> {
  return callRelay(url, token, { action: 'ping' }, fetchImpl);
}

export async function enqueueBackgroundJob(
  url: string,
  token: string,
  input: EnqueueRelayJobInput,
  fetchImpl?: typeof fetch,
): Promise<{ id: string; status: RelayJobStatus }> {
  return callRelay(url, token, { action: 'enqueue', ...input }, fetchImpl);
}

export async function listBackgroundJobs(
  url: string,
  token: string,
  fetchImpl?: typeof fetch,
  ownerId?: string,
): Promise<RelayJobRecord[]> {
  const res = await callRelay<{ jobs?: RelayJobRecord[] }>(
    url,
    token,
    ownerId ? { action: 'list', ownerId } : { action: 'list' },
    fetchImpl,
  );
  return Array.isArray(res.jobs) ? res.jobs : [];
}

export async function getBackgroundJobStatus(
  url: string,
  token: string,
  id: string,
  fetchImpl?: typeof fetch,
  ownerId?: string,
): Promise<RelayJobRecord | null> {
  const res = await callRelay<{ job?: RelayJobRecord }>(
    url,
    token,
    ownerId ? { action: 'status', id, ownerId } : { action: 'status', id },
    fetchImpl,
  );
  return res.job ?? null;
}

export async function ackBackgroundJob(
  url: string,
  token: string,
  id: string,
  fetchImpl?: typeof fetch,
  ownerId?: string,
): Promise<boolean> {
  const res = await callRelay<{ ok?: boolean }>(
    url,
    token,
    ownerId ? { action: 'ack', id, ownerId } : { action: 'ack', id },
    fetchImpl,
  );
  return Boolean(res.ok);
}
