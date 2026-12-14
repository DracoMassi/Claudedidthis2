import type { DriveAuthState } from './useDriveAuth';

type Props = {
  drive: DriveAuthState;
  compact?: boolean;
};

/** Bouton officiel « Sign in with Google » (gsi-material-button) + état de session Google Drive. */
export default function GoogleSignInButton({ drive, compact = false }: Props) {
  const { user, token, busy, error, signIn, signOut } = drive;
  const connected = Boolean(user && token);

  return (
    <div className="drive-auth">
      {connected && user ? (
        <div className="drive-user">
          <div className="drive-user-meta">
            {user.photoURL ? (
              <img src={user.photoURL} alt="" className="drive-avatar" referrerPolicy="no-referrer" />
            ) : (
              <span className="drive-avatar drive-avatar-fallback" aria-hidden="true">
                {(user.displayName ?? user.email ?? 'G').slice(0, 1).toUpperCase()}
              </span>
            )}
              <div className="drive-user-text">
                <b>{user.displayName || 'Compte Google'}</b>
                {!compact && user.email && <small>{user.email}</small>}
                <small className="drive-ok">Compte Google connecté · Drive &amp; coffre prêts</small>
              </div>
            </div>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => void signOut()}>
              Déconnecter
            </button>
          </div>
      ) : (
        <div className="drive-signin-row">
          <button
            type="button"
            className="gsi-material-button"
            disabled={busy}
            onClick={() => void signIn()}
            aria-label="Se connecter avec Google"
          >
            <span className="gsi-material-button-state" aria-hidden="true" />
            <span className="gsi-material-button-content-wrapper">
              <span className="gsi-material-button-icon" aria-hidden="true">
                <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" style={{ display: 'block' }}>
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                  <path fill="none" d="M0 0h48v48H0z" />
                </svg>
              </span>
              <span className="gsi-material-button-contents">
                {busy ? 'Connexion…' : user ? 'Reconnecter mon compte Google' : 'Se connecter avec Google'}
              </span>
            </span>
          </button>
          {user && !token && !compact && (
            <small className="muted">Session rechargée : clique pour réactiver le jeton Google (conservé uniquement en mémoire).</small>
          )}
        </div>
      )}
      {error && <p className="drive-err" role="alert">{error}</p>}
    </div>
  );
}
