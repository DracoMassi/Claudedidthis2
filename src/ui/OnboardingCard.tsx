import { useEffect, useState } from 'react';
import { loadLastClassification } from '../lib/classification';
import { isStoragePersisted, requestPersistentStorage, type PersistStatus } from '../lib/storage/backup';
import { seedStarterExample, type CorpusStore } from '../lib/storage/corpus';
import { saveSettings } from '../lib/storage/settings';
import { GEMINI_STUDIO_KEY_URL, importSharedDocuments } from '../lib/storage/share';
import AsyncButton from './AsyncButton';
import PWAInstallButton from './PWAInstallButton';

type Props = {
  hasGemini: boolean;
  hasContent: boolean;
  corpus: CorpusStore | null;
  onGoSettings: () => void;
  onGoCours: () => void;
  onGoLibrary: () => void;
  onDismiss: () => void;
};

export default function OnboardingCard({
  hasGemini,
  hasContent,
  corpus,
  onGoSettings,
  onGoCours,
  onGoLibrary,
  onDismiss,
}: Props) {
  const [persist, setPersist] = useState<PersistStatus>('unsupported');
  const [persistNote, setPersistNote] = useState('');
  const [importNote, setImportNote] = useState('');

  useEffect(() => {
    void isStoragePersisted().then(setPersist);
  }, []);

  const enablePersist = async () => {
    const res = await requestPersistentStorage();
    setPersist(res);
    setPersistNote(
      res === 'granted'
        ? 'Stockage protégé sur cet appareil.'
        : 'Sur iPad/iPhone : touche Partager puis « Sur l’écran d’accueil » pour éviter que Safari efface tes données après 7 jours.',
    );
  };

  const loadSample = async (): Promise<boolean> => {
    if (!corpus) return false;
    await seedStarterExample(corpus);
    onGoLibrary();
    return true;
  };

  const handleImportShared = async (files: FileList | null) => {
    if (!files?.length || !corpus) return;
    setImportNote('');
    try {
      const defaults = loadLastClassification();
      const res = await importSharedDocuments(corpus, files, defaults);
      if (res.cours + res.fiches > 0) {
        onGoLibrary();
      } else {
        setImportNote('Aucun cours (.md) ou fiche (.json) valide trouvé dans ce fichier.');
      }
    } catch (e) {
      setImportNote((e as Error).message || 'Import impossible.');
    }
  };

  return (
    <section className="card onboarding-card" aria-label="Bien démarrer">
      <div className="onboarding-head">
        <div>
          <h2 className="h2" style={{ margin: '0 0 4px' }}>Bien démarrer sur cet appareil</h2>
          <p className="muted" style={{ margin: 0, fontSize: 15 }}>
            Tes fiches et tes cours restent privés sur ton appareil. Trois étapes rapides pour ne rien perdre :
          </p>
        </div>
        <button
          type="button"
          className="btn ghost"
          onClick={() => {
            saveSettings({ onboardingDismissed: true });
            onDismiss();
          }}
        >
          Masquer ce guide
        </button>
      </div>

      <ol className="onboarding-steps">
        <li data-done={persist === 'granted' ? '1' : undefined}>
          <div className="ob-num">1</div>
          <div className="ob-body">
            <b>Protéger tes données (surtout sur iPad / iPhone)</b>
            <p>
              Ajoute l’appli à l’écran d’accueil et active le stockage persistant, puis exporte une sauvegarde dans Réglages de temps en temps.
            </p>
            <div className="toolbar" style={{ marginBottom: 0 }}>
              {persist === 'granted' ? (
                <span className="chip" data-k="ok">Stockage persistant activé</span>
              ) : (
                <button type="button" className="btn ghost" onClick={() => void enablePersist()}>
                  Activer le stockage persistant
                </button>
              )}
              <PWAInstallButton />
            </div>
            {persistNote && <small className="muted">{persistNote}</small>}
          </div>
        </li>

        <li data-done={hasGemini ? '1' : undefined}>
          <div className="ob-num">2</div>
          <div className="ob-body">
            <b>Ajouter ta clé Gemini personnelle</b>
            <p>
              Colle ta clé créée sur Google AI Studio dans Réglages, ou connecte ton compte Google pour la retrouver entre tes appareils.
            </p>
            <div className="toolbar" style={{ marginBottom: 0 }}>
              {hasGemini ? (
                <span className="chip" data-k="ok">Clé Gemini enregistrée</span>
              ) : (
                <>
                  <button type="button" className="btn" onClick={onGoSettings}>
                    Configurer ma clé Gemini
                  </button>
                  <a
                    className="btn ghost"
                    href={GEMINI_STUDIO_KEY_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Créer ma clé (Google AI Studio)
                  </a>
                </>
              )}
            </div>
          </div>
        </li>

        <li data-done={hasContent ? '1' : undefined}>
          <div className="ob-num">3</div>
          <div className="ob-body">
            <b>Ajouter ton premier cours ou importer un fichier partagé</b>
            <p>
              Importe un PDF, une photo ou du texte dans Cours, charge un cours partagé (.md / .json) ou essaie l’exemple intégré.
            </p>
            <div className="toolbar" style={{ marginBottom: 0 }}>
              <button type="button" className="btn ghost" onClick={onGoCours}>
                Importer un cours
              </button>
              {corpus && (
                <label className="expert-file-btn">
                  Importer (.md / .json)
                  <input
                    type="file"
                    multiple
                    accept=".md,.markdown,.txt,.json,.sequentia.json,application/json,text/markdown"
                    onChange={(e) => { void handleImportShared(e.target.files); e.target.value = ''; }}
                  />
                </label>
              )}
              {!hasContent && corpus && (
                <AsyncButton className="btn ghost" successLabel="Exemple prêt" run={loadSample}>
                  Charger un exemple
                </AsyncButton>
              )}
            </div>
            {importNote && <small className="muted">{importNote}</small>}
          </div>
        </li>
      </ol>
    </section>
  );
}
