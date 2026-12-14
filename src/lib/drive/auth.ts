import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, type Auth, type User } from 'firebase/auth';
import firebaseConfig from '../../../firebase-applet-config.json';

export const SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.appdata',
] as const;

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let isSigningIn = false;
/** Jeton OAuth conservé uniquement en mémoire vive (jamais dans localStorage ni sessionStorage). */
let cachedAccessToken: string | null = null;
let cachedUser: User | null = null;

function ensureAuth(): Auth {
  if (!auth) {
    app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
    auth = getAuth(app);
  }
  return auth;
}

function makeProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of SCOPES) provider.addScope(scope);
  return provider;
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
