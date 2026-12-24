import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, type Auth, type User } from 'firebase/auth';
import { getFirebaseAuth } from '../firebase/client';

export const SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.appdata',
] as const;

let isSigningIn = false;
/** Jeton OAuth Drive conservé uniquement en mémoire vive (jamais dans localStorage ni sessionStorage). */
let cachedAccessToken: string | null = null;
let cachedUser: User | null = null;

function ensureAuth(): Auth {
  return getFirebaseAuth();
}

function makeProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  for (const scope of SCOPES) provider.addScope(scope);
  return provider;
}

/** Traduit précisément les erreurs Firebase Auth en français avec action concrète. */
export function formatGoogleAuthError(e: unknown, label = 'Google'): string {
  const code = (e as { code?: string })?.code ?? '';
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  console.error(`[Auth ${label}]`, code || e);
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Connexion annulée (la fenêtre Google a été fermée).';
    case 'auth/popup-blocked':
      return 'La fenêtre Google a été bloquée par ton navigateur. Autorise les fenêtres pop-up pour ce site (surtout sur Safari/iPad) puis réessaie.';
    case 'auth/unauthorized-domain':
      return `Le domaine « ${host || 'actuel'} » n’est pas autorisé dans Firebase Auth. Ajoute-le dans Firebase Console → Authentication → Paramètres → Domaines autorisés.`;
    case 'auth/operation-not-allowed':
      return 'La connexion Google n’est pas activée dans la console Firebase de ce projet.';
    case 'auth/network-request-failed':
      return 'Erreur réseau vers Google/Firebase. Vérifie ta connexion Internet ou un éventuel bloqueur de publicités / VPN.';
    case 'auth/web-storage-unsupported':
      return 'Le stockage du navigateur est bloqué (navigation privée stricte ou cookies désactivés).';
    case 'auth/internal-error':
      return 'Erreur interne de connexion Google. Vérifie tes bloqueurs de scripts, autorise les pop-ups ou vérifie que le domaine est autorisé dans Firebase.';
    default:
      return code
        ? `Impossible de se connecter à ${label} (${code}).`
        : `Impossible de se connecter à ${label}. Réessaie.`;
  }
}

/** Connexion Google simple (sans demander l'accès Drive) pour le compte unifié & la synchro Firestore. */
export async function signInGoogleAccount(): Promise<User> {
  const a = ensureAuth();
  isSigningIn = true;
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const result = await signInWithPopup(a, provider);
    cachedUser = result.user;
    return result.user;
  } finally {
    isSigningIn = false;
  }
}

export function initDriveAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: (user: User | null) => void,
): () => void {
  try {
    const a = ensureAuth();
    return onAuthStateChanged(a, (user) => {
      cachedUser = user;
      if (user && cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.(user);
      }
    });
  } catch {
    onAuthFailure?.(null);
    return () => undefined;
  }
}

export async function googleSignIn(): Promise<{ user: User; accessToken: string } | null> {
  const a = ensureAuth();
  try {
    isSigningIn = true;
    const result = await signInWithPopup(a, makeProvider());
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) throw new Error("Impossible d'obtenir le jeton d'accès Google Drive");
    cachedAccessToken = credential.accessToken;
    cachedUser = result.user;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getAccessToken(): string | null {
  return cachedAccessToken;
}

export function getDriveUser(): User | null {
  return cachedUser;
}

export async function logoutDrive(): Promise<void> {
  const a = ensureAuth();
  await a.signOut();
  cachedAccessToken = null;
  cachedUser = null;
}

export function clearDriveToken(): void {
  cachedAccessToken = null;
}
