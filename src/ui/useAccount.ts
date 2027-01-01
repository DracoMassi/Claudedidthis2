import { onAuthStateChanged, type User } from 'firebase/auth';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatGoogleAuthError, logoutDrive, signInGoogleAccount } from '../lib/drive/auth';
import { getFirebaseAuth, testConnection } from '../lib/firebase/client';
import { setAbbreviationSyncHooks } from '../lib/cours/abbreviations';
import {
  notifyCloudAbbreviationDeleted,
  notifyCloudAbbreviationUpsert,
  notifyCloudDeckDeleted,
  notifyCloudDeckSaved,
  notifyCloudDraftDeleted,
  notifyCloudDraftSaved,
  pullCloudAccount,
  pushCloudPrivateSecrets,
  pushCloudProfile,
  setActiveSyncUid,
  syncCloudCorpus,
} from '../lib/firebase/sync';
import { setDeckSyncHooks } from '../lib/flashcards/deck';
import { setDraftSyncHooks, type Db } from '../lib/storage/db';
import { getSettings } from '../lib/storage/settings';

export type AccountSyncState = 'idle' | 'syncing' | 'synced' | 'offline';

export type AccountState = {
  user: User | null;
  authReady: boolean;
  busy: boolean;
  error: string;
  syncState: AccountSyncState;
  lastSyncAt: number | null;
  signIn: () => Promise<User | null>;
  signOut: () => Promise<void>;
  syncNow: () => Promise<void>;
};

const DEBOUNCE_MS = 1500;

/**
 * Compte Google unifié (Firebase Auth + synchronisation Firestore automatique).
 * Aucun bouton de sauvegarde manuelle requis : profil, clé Gemini (isolée) et fiches/cours
 * sont synchronisés automatiquement entre appareils dès la connexion.
 */
export function useAccount(db: Db | null, onSynced?: () => void): AccountState {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [syncState, setSyncState] = useState<AccountSyncState>('idle');
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);
  const onSyncedRef = useRef(onSynced);
  onSyncedRef.current = onSynced;
  const dbRef = useRef<Db | null>(db);
  dbRef.current = db;
  const pushTimerRef = useRef<number | null>(null);
  const syncedUidRef = useRef<string | null>(null);

  const runSync = useCallback(async (uid: string) => {
    setSyncState('syncing');
    try {
      await pullCloudAccount(uid);
      if (dbRef.current) {
        await syncCloudCorpus(dbRef.current, uid);
      }
      setLastSyncAt(Date.now());
      setSyncState('synced');
      onSyncedRef.current?.();
    } catch {
      setSyncState('offline');
    }
  }, []);

  useEffect(() => {
    void testConnection();
    let unsub: () => void = () => {};
    try {
      const auth = getFirebaseAuth();
      unsub = onAuthStateChanged(auth, (u) => {
        setUser(u);
        setAuthReady(true);
        const verifiedUid = u && u.emailVerified ? u.uid : null;
        setActiveSyncUid(verifiedUid);
        if (verifiedUid) {
          if (syncedUidRef.current !== verifiedUid) {
            syncedUidRef.current = verifiedUid;
            void runSync(verifiedUid);
          }
        } else {
          syncedUidRef.current = null;
          setSyncState('idle');
          setLastSyncAt(null);
        }
      });
    } catch {
      setAuthReady(true);
    }
    const draftTimers = new Map<string, number>();
    setDraftSyncHooks({
      onSave: (draft) => {
        const prev = draftTimers.get(draft.id);
        if (prev !== undefined) window.clearTimeout(prev);
        draftTimers.set(
          draft.id,
          window.setTimeout(() => {
            draftTimers.delete(draft.id);
            notifyCloudDraftSaved(draft);
          }, DEBOUNCE_MS),
        );
      },
      onDelete: (id) => {
        const prev = draftTimers.get(id);
        if (prev !== undefined) {
          window.clearTimeout(prev);
          draftTimers.delete(id);
        }
        notifyCloudDraftDeleted(id);
      },
    });
    setAbbreviationSyncHooks({
      onUpsert: (entry) => notifyCloudAbbreviationUpsert(entry),
      onDelete: (abbr) => notifyCloudAbbreviationDeleted(abbr),
    });
    const deckTimers = new Map<string, number>();
    setDeckSyncHooks({
      onSave: (deck) => {
        const prev = deckTimers.get(deck.id);
        if (prev !== undefined) window.clearTimeout(prev);
        deckTimers.set(
          deck.id,
          window.setTimeout(() => {
            deckTimers.delete(deck.id);
            notifyCloudDeckSaved(deck);
          }, DEBOUNCE_MS),
        );
      },
      onDelete: (deckId) => {
        const prev = deckTimers.get(deckId);
        if (prev !== undefined) {
          window.clearTimeout(prev);
          deckTimers.delete(deckId);
        }
        notifyCloudDeckDeleted(deckId);
      },
    });
    return () => {
      unsub();
      setDraftSyncHooks({});
      setAbbreviationSyncHooks({});
      setDeckSyncHooks({});
      for (const timer of draftTimers.values()) window.clearTimeout(timer);
      draftTimers.clear();
      for (const timer of deckTimers.values()) window.clearTimeout(timer);
      deckTimers.clear();
      if (pushTimerRef.current !== null) window.clearTimeout(pushTimerRef.current);
    };
  }, [runSync]);

  // Déclenche une synchro lorsque IndexedDB devient prêt après la détection de session.
  useEffect(() => {
    if (db && user?.emailVerified && syncState === 'idle') {
      syncedUidRef.current = user.uid;
      void runSync(user.uid);
    }
  }, [db, user, syncState, runSync]);

  // Pousse les changements de réglages/clé Gemini avec debounce (>= 1,5 s) sans jamais écrire à la frappe.
  useEffect(() => {
    if (!user?.emailVerified) return;
    const uid = user.uid;
    const onSettingsChanged = () => {
      if (pushTimerRef.current !== null) window.clearTimeout(pushTimerRef.current);
      pushTimerRef.current = window.setTimeout(() => {
        pushTimerRef.current = null;
        const s = getSettings();
        setSyncState('syncing');
        void Promise.all([
          pushCloudProfile(uid, s),
          pushCloudPrivateSecrets(uid, s.geminiKey, s.cahierPrepaRssUrl),
        ])
          .then(() => {
            setLastSyncAt(Date.now());
            setSyncState('synced');
          })
          .catch(() => setSyncState('offline'));
      }, DEBOUNCE_MS);
    };
    window.addEventListener('sequentia-settings-changed', onSettingsChanged);
    return () => {
      window.removeEventListener('sequentia-settings-changed', onSettingsChanged);
      if (pushTimerRef.current !== null) {
        window.clearTimeout(pushTimerRef.current);
        pushTimerRef.current = null;
      }
    };
  }, [user]);

  const signIn = useCallback(async (): Promise<User | null> => {
    setBusy(true);
    setError('');
    try {
      const u = await signInGoogleAccount();
      return u;
    } catch (e) {
      setError(formatGoogleAuthError(e, 'Google'));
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
      setActiveSyncUid(null);
      syncedUidRef.current = null;
      setSyncState('idle');
      setLastSyncAt(null);
    } catch {
      setError('Impossible de te déconnecter.');
    } finally {
      setBusy(false);
    }
  }, []);

  const syncNow = useCallback(async (): Promise<void> => {
    if (!user?.emailVerified) return;
    await runSync(user.uid);
  }, [user, runSync]);

  return { user, authReady, busy, error, syncState, lastSyncAt, signIn, signOut, syncNow };
}
