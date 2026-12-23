import { useState } from 'react';
import { usePWAInstall } from './usePWAInstall';

export default function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        className={compact ? 'btn ghost pwa-btn' : 'btn'}
        onClick={() => void install()}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
        </svg>
        Installer l’appli
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          className={compact ? 'btn ghost pwa-btn' : 'btn ghost'}
          onClick={() => setShowIOSGuide(true)}
        >
          Installer sur iPad / iPhone
        </button>

        {showIOSGuide && (
          <div className="drive-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="ios-install-title">
            <div className="card drive-modal">
              <h2 id="ios-install-title" className="h2" style={{ marginTop: 0 }}>Installer Séquentia sur l’écran d’accueil</h2>
              <ol style={{ margin: '8px 0 16px', paddingLeft: 20, lineHeight: 1.6 }}>
                <li>Touche le bouton <strong>Partager</strong> (carré avec une flèche vers le haut) dans Safari.</li>
                <li>Fais défiler et touche <strong>Sur l’écran d’accueil</strong>.</li>
                <li>Confirme en haut à droite avec <strong>Ajouter</strong>.</li>
              </ol>
              <p className="muted" style={{ fontSize: 14, marginTop: 0 }}>
                L’application s’ouvrira en plein écran et protégera mieux tes données locales hors ligne.
                {' '}Sur iPadOS, l’appli installée a un stockage séparé de Safari : pense à restaurer ton coffre Google Drive (ou réimporter tes polices perso dans Réglages) une seule fois après l’installation.
              </p>
              <div className="toolbar" style={{ marginBottom: 0 }}>
                <span className="sp" />
                <button type="button" className="btn" onClick={() => setShowIOSGuide(false)}>Compris</button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
