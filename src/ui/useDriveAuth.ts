import type { User } from 'firebase/auth';
import { useCallback, useEffect, useState } from 'react';
import { clearDriveToken, getAccessToken, getDriveUser, googleSignIn, initDriveAuth, logoutDrive } from '../lib/drive/auth';

type Listener = () => void;
const listeners = new Set<Listener>();
function notify() {
  for (const l of listeners) l();
}

export type DriveAuthState = {
  user: User | null;
  token: string | null;
  ready: boolean;
  busy: boolean;
  error: string;
  signIn: () => Promise<string | null>;
  signOut: () => Promise<void>;
  invalidateToken: () => void;
};

/** Synchronise l'état Google Drive (utilisateur Firebase + jeton OAuth en mémoire uniquement) entre les onglets. */
export function useDriveAuth(): DriveAuthState {
  const [user, setUser] = useState<User | null>(() => getDriveUser());
  const [token, setToken] = useState<string | null>(() => getAccessToken());
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const sync = useCallback(() => {
    setUser(getDriveUser());
    setToken(getAccessToken());
  }, []);

  useEffect(() => {
    listeners.add(sync);
    const unsub = initDriveAuth(
      (u, t) => {
        setUser(u);
        setToken(t);
        setReady(true);
      },
      (u) => {
        setUser(u);
        setToken(getAccessToken());
        setReady(true);
      },
    );
    return () => {
      listeners.delete(sync);
      unsub();
    };
  }, [sync]);

  const signIn = useCallback(async (): Promise<string | null> => {
    setBusy(true);
    setError('');
    try {
      const res = await googleSignIn();
      notify();
      return res?.accessToken ?? null;
    } catch (e) {
      const code = (e as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setError('Connexion annulée.');
      } else if (code === 'auth/popup-blocked') {
        setError('La fenêtre de connexion Google a été bloquée par le navigateur.');
      } else {
        setError("Impossible de se connecter à Google Drive. Réessayer.");
      }
      return null;
    } finally {
      setBusy(false);
    }
  }, []);

  const signOut = useCallback(async (): Promise<void> => {
    setBusy(true);
    setError('');
    try {
      await logoutDrive();
      notify();
    } catch {
      setError('Impossible de déconnecter Google Drive.');
    } finally {
      setBusy(false);
    }
  }, []);

  const invalidateToken = useCallback(() => {
    clearDriveToken();
    notify();
  }, []);

  return { user, token, ready, busy, error, signIn, signOut, invalidateToken };
}
