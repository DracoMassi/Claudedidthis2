import { useState } from 'react';
import { syncNiveauFromFiliere } from '../lib/classification';
import { AVAILABLE_GEMINI_MODELS } from '../lib/gemini/router';
import { seedStarterExample, type CorpusStore } from '../lib/storage/corpus';
import { getSettings, saveSettings } from '../lib/storage/settings';
import { GEMINI_STUDIO_KEY_URL } from '../lib/storage/share';
import AsyncButton from './AsyncButton';
import type { AccountState } from './useAccount';

const FILIERES = ['MPSI', 'MP', 'PCSI', 'PC', 'PSI', 'Autre'] as const;

type Props = {
  hasGemini: boolean;
  hasContent: boolean;
  corpus: CorpusStore | null;
  account?: AccountState;
  onGoCours: () => void;
  onGoLibrary: () => void;
  onDismiss: () => void;
};

/**
 * Accueil unifié en 2 étapes :
 * 1) Connexion Google (synchronisation auto des cours, fiches et réglages)
 * 2) Filière, clé Gemini gratuite et choix du modèle (Flash-Lite par défaut)
 */
export default function OnboardingCard({
  hasGemini,
  hasContent,
  corpus,
  account,
  onGoCours,
  onGoLibrary,
  onDismiss,
}: Props) {
  const initial = getSettings();
  const [filiere, setFiliere] = useState(initial.filiere || 'MPSI');
  const [keyInput, setKeyInput] = useState(initial.geminiKey || '');
  const [model, setModel] = useState(initial.model || 'gemini-3.5-flash-lite');
  const [savedNote, setSavedNote] = useState('');

  const handleSelectFiliere = (value: string) => {
    setFiliere(value);
    saveSettings({ filiere: value });
    syncNiveauFromFiliere(value);
    window.dispatchEvent(new Event('sequentia-settings-changed'));
  };

  const handleSaveKeyAndModel = () => {
    const cleanKey = keyInput.trim();
    saveSettings({
      filiere,
      geminiKey: cleanKey,
      model,
    });
    syncNiveauFromFiliere(filiere);
    window.dispatchEvent(new Event('sequentia-settings-changed'));
    setSavedNote(cleanKey ? 'Clé et modèle enregistrés.' : 'Modèle et filière enregistrés.');
  };

  const loadSample = async (): Promise<boolean> => {
    if (!corpus) return false;
    await seedStarterExample(corpus);
    onGoLibrary();
    return true;
  };

  const isSignedIn = Boolean(account?.user);
  const step1Done = isSignedIn;
  const step2Done = hasGemini;

  return (
    <section className="card onboarding-card" aria-label="Bienvenue sur Séquentia">
      <div className="onboarding-head">
        <div>
          <h2 className="h2" style={{ margin: '0 0 4px' }}>Bienvenue sur Séquentia</h2>
          <p className="muted ob-lead" style={{ margin: 0 }}>
            Synchronise ton compte, puis configure ta filière et ta clé Gemini.
          </p>
        </div>
        <button
          type="button"
          className="btn ghost ob-dismiss-btn"
          onClick={() => {
            saveSettings({ onboardingDismissed: true });
            onDismiss();
          }}
        >
          Masquer
        </button>
      </div>

      <ol className="onboarding-steps">
        <li data-done={step1Done ? '1' : undefined}>
          <div className="ob-num">1</div>
          <div className="ob-body">
            <b>Compte Google</b>
            <p>
              Synchronise tes cours, fiches et réglages entre tes appareils.
            </p>
            {isSignedIn ? (
              <div className="muted" style={{ fontSize: 13.5 }}>
                Connecté : <b>{account?.user?.displayName || account?.user?.email}</b>
                {' — '}
                <span>
                  {account?.syncState === 'syncing'
                    ? 'Synchro…'
                    : account?.syncState === 'offline'
                      ? 'Hors ligne'
                      : 'Synchro active'}
                </span>
              </div>
            ) : (
              <div className="toolbar ob-actions" style={{ marginBottom: 0 }}>
                <button
                  type="button"
                  className="btn"
                  disabled={account?.busy}
                  onClick={() => { void account?.signIn(); }}
                >
                  {account?.busy ? 'Connexion…' : 'Continuer avec Google'}
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    saveSettings({ onboardingDismissed: true });
                    onDismiss();
                  }}
                >
                  Sans compte
                </button>
              </div>
            )}
            {account?.error && <small style={{ color: 'var(--bad)' }}>{account.error}</small>}
          </div>
        </li>

        <li data-done={step2Done ? '1' : undefined}>
          <div className="ob-num">2</div>
          <div className="ob-body">
            <b>Filière &amp; clé Gemini</b>
            <p>
              Flash-Lite est actif par défaut.
            </p>

            <div className="toolbar ob-filiere-grid" style={{ marginBottom: 10 }} role="group" aria-label="Filière">
              {FILIERES.map((f) => (
                <button
                  key={f}
                  type="button"
                  className={filiere === f ? 'btn' : 'btn ghost'}
                  onClick={() => handleSelectFiliere(f)}
                >
                  {f}
                </button>
              ))}
            </div>

            <div className="grid2 ob-fields-grid" style={{ alignItems: 'end', marginBottom: 10 }}>
              <label className="field">
                <span>Clé Gemini</span>
                <input
                  type="password"
                  autoComplete="off"
                  placeholder="AIza…"
                  value={keyInput}
                  onChange={(e) => {
                    setKeyInput(e.target.value);
                    setSavedNote('');
                  }}
                />
              </label>
              <label className="field">
                <span>Modèle par défaut</span>
                <select
                  aria-label="Modèle par défaut"
                  value={model}
                  onChange={(e) => {
                    setModel(e.target.value);
                    saveSettings({ model: e.target.value });
                    window.dispatchEvent(new Event('sequentia-settings-changed'));
                    setSavedNote('');
                  }}
                >
                  {AVAILABLE_GEMINI_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>{m.label}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="toolbar ob-actions ob-step2-actions" style={{ marginBottom: 0 }}>
              <button type="button" className="btn" onClick={handleSaveKeyAndModel}>
                Enregistrer
              </button>
              <a
                className="btn ghost"
                href={GEMINI_STUDIO_KEY_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                Obtenir ma clé
              </a>
              <button type="button" className="btn ghost" onClick={onGoCours}>
                Importer un cours
              </button>
              {!hasContent && corpus && (
                <AsyncButton className="btn ghost" successLabel="Exemple prêt" run={loadSample}>
                  Exemple
                </AsyncButton>
              )}
            </div>
            {savedNote && <small className="muted" style={{ display: 'block', marginTop: 6 }}>{savedNote}</small>}
          </div>
        </li>
      </ol>
    </section>
  );
}
