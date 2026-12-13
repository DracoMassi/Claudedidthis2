import { useEffect, useState } from 'react';
import AsyncButton from './AsyncButton';
import { TextField } from './Field';
import FicheExpertSettings from './FicheExpertSettings';
import FichePaletteSettings from './FichePaletteSettings';
import FicheTypoSettings from './FicheTypoSettings';
import GoogleSignInButton from './GoogleSignInButton';
import PWAInstallButton from './PWAInstallButton';
import ThemeSettings from './ThemeSettings';
import { Notice, Section } from './kit';
import ModelSwitch from './ModelSwitch';
import { useDriveAuth } from './useDriveAuth';
import { restoreBackupFromDrive, syncBackupToDrive } from '../lib/drive/sync';
import { AuthError } from '../lib/errors';
import { diagnoseGithub } from '../lib/github/diagnose';
import {
  createBackup,
  formatBackupAge,
  isStoragePersisted,
  requestPersistentStorage,
  restoreBackup,
  type PersistStatus,
} from '../lib/storage/backup';
import { openDb, type Db } from '../lib/storage/db';
import { GEMINI_STUDIO_KEY_URL, getShareableAppUrl, shareAppWithFriend } from '../lib/storage/share';
import { clearKeys, getSettings, saveSettings, type CoursPdfStyle, type Settings as S } from '../lib/storage/settings';

async function testGithub(s: S): Promise<string> {
  return (await diagnoseGithub({ owner: s.owner, repo: s.repo, token: s.githubToken })).message;
}
async function testGemini(s: S): Promise<string> {
  if (!s.geminiKey.trim()) return 'Colle d’abord ta clé Gemini';
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=1&key=${encodeURIComponent(s.geminiKey.trim())}`);
    if (r.ok) return 'Gemini : connecté';
    if (r.status === 400 || r.status === 403) return 'Clé refusée. Vérifie ta clé Gemini depuis Google AI Studio';
    if (r.status === 429) return 'Quota Gemini atteint temporairement. Réessaie dans quelques instants';
    return `Gemini a répondu ${r.status}`;
  } catch {
    return "Gemini n'a pas répondu. Réessayer"; // une erreur CORS peut masquer un 503 : jamais « clé invalide »
  }
}

export default function Settings({ db: propDb }: { db?: Db | null } = {}) {
  const [s, setS] = useState<S>(getSettings());
  const [msg, setMsg] = useState('');
  const [backupMsg, setBackupMsg] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [driveSyncMsg, setDriveSyncMsg] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [shareMsg, setShareMsg] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [persist, setPersist] = useState<PersistStatus>('unsupported');
  const drive = useDriveAuth();

  useEffect(() => {
    void isStoragePersisted().then(setPersist);
  }, []);

  const ensureDb = async (): Promise<Db> => propDb ?? openDb();

  const set = <K extends keyof S>(k: K, v: S[K]) => {
    saveSettings({ [k]: v } as Partial<S>);
    setS(getSettings());
    window.dispatchEvent(new Event('sequentia-settings-changed'));
  };
  const text = (k: 'geminiKey' | 'githubToken' | 'owner' | 'repo' | 'model' | 'modelSecours', label: string, secret = false) => (
    <TextField label={label} type={secret ? 'password' : 'text'} autoComplete="off" value={s[k]} onChange={(e) => set(k, e.target.value)} />
  );
  const num = (k: 'maxPerMinute' | 'maxPerDay' | 'lotPages', label: string) => (
    <TextField label={label} type="number" min={1} inputMode="numeric" value={s[k]} onChange={(e) => set(k, Math.max(1, Number(e.target.value) || 1))} />
  );

  const exportAll = async (): Promise<boolean> => {
    try {
      const db = await ensureDb();
      const bundle = await createBackup(db);
      setS(getSettings());
      const stamp = new Date().toISOString().slice(0, 10);
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `sequentia-sauvegarde-${stamp}.sequentia.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      const nbFiches = Object.keys(bundle.corpus).filter((p) => p.startsWith('corpus/json/')).length;
      const nbCours = Object.keys(bundle.corpus).filter((p) => p.startsWith('corpus/cours/')).length;
      setBackupMsg({
        kind: 'ok',
        text: `Sauvegarde exportée (${nbFiches} fiche${nbFiches > 1 ? 's' : ''}, ${nbCours} cours, ${bundle.drafts.length} brouillon${bundle.drafts.length > 1 ? 's' : ''}). Tes clés privées ne sont pas incluses.`,
      });
      return true;
    } catch {
      setBackupMsg({ kind: 'error', text: 'Impossible de créer la sauvegarde sur cet appareil.' });
      return false;
    }
  };

  const importAll = async (file: File | undefined) => {
    if (!file) return;
    try {
      const db = await ensureDb();
      const res = await restoreBackup(db, await file.text());
      setS(getSettings());
      setBackupMsg({
        kind: 'ok',
        text: `Sauvegarde importée : ${res.fiches} fiche${res.fiches > 1 ? 's' : ''}, ${res.cours} cours, ${res.drafts} brouillon${res.drafts > 1 ? 's' : ''}${res.fonts ? `, ${res.fonts} police${res.fonts > 1 ? 's' : ''}` : ''}.`,
      });
    } catch (e) {
      setBackupMsg({ kind: 'error', text: (e as Error).message || 'Sauvegarde illisible.' });
    }
  };

  const askPersist = async () => {
    const status = await requestPersistentStorage();
    setPersist(status);
    setBackupMsg({
      kind: status === 'granted' ? 'ok' : 'info',
      text:
        status === 'granted'
          ? 'Stockage persistant activé sur cet appareil.'
          : status === 'unsupported'
            ? 'Le navigateur gère lui-même le stockage (sur iPad/iPhone, ajoute l’appli à l’écran d’accueil).'
            : 'Le navigateur n’a pas encore accordé le stockage persistant. Ajoute l’appli à l’écran d’accueil et garde des sauvegardes régulières.',
    });
  };

  const syncToDrive = async (): Promise<boolean> => {
    setDriveSyncMsg(null);
    try {
      const token = drive.token ?? await drive.signIn();
      if (!token) return false;
      const db = await ensureDb();
      const res = await syncBackupToDrive(token, db);
      setS(getSettings());
      setDriveSyncMsg({
        kind: 'ok',
        text: `Espace ${res.updated ? 'mis à jour' : 'sauvegardé'} sur Drive (${res.folderName}/${res.fileName} · ${res.fiches} fiche${res.fiches > 1 ? 's' : ''}, ${res.cours} cours). Tes clés API ne sont jamais envoyées.`,
      });
      return true;
    } catch (e) {
      if (e instanceof AuthError) {
        drive.invalidateToken();
        setDriveSyncMsg({ kind: 'error', text: 'Session Google Drive expirée. Reconnecte-toi puis réessaie.' });
      } else {
        setDriveSyncMsg({ kind: 'error', text: (e as Error).message || 'La sauvegarde sur Drive a échoué.' });
      }
      return false;
    }
  };

  const restoreFromDrive = async (): Promise<boolean> => {
    setDriveSyncMsg(null);
    try {
      const token = drive.token ?? await drive.signIn();
      if (!token) return false;
      const db = await ensureDb();
      const res = await restoreBackupFromDrive(token, db);
      setS(getSettings());
      setDriveSyncMsg({
        kind: 'ok',
        text: `Espace restauré depuis Drive : ${res.fiches} fiche${res.fiches > 1 ? 's' : ''}, ${res.cours} cours, ${res.drafts} brouillon${res.drafts > 1 ? 's' : ''}.`,
      });
      return true;
    } catch (e) {
      if (e instanceof AuthError) {
        drive.invalidateToken();
        setDriveSyncMsg({ kind: 'error', text: 'Session Google Drive expirée. Reconnecte-toi puis réessaie.' });
      } else {
        setDriveSyncMsg({ kind: 'error', text: (e as Error).message || 'La restauration depuis Drive a échoué.' });
      }
      return false;
    }
  };

  const ok = msg.endsWith('connecté');
  const backupAge = formatBackupAge(s.lastBackupAt);

  return (
    <>
      <div className="card">
        <Section
          title="Clé Gemini"
          hint="Chaque utilisateur utilise sa propre clé Gemini gratuite (Google AI Studio). Elle reste uniquement dans ce navigateur, sans jamais être partagée."
        >
          <div className="grid2">
            {text('geminiKey', 'Clé Gemini personnelle', true)}
          </div>
          <div className="toolbar" style={{ marginTop: 12, marginBottom: 0 }}>
            <AsyncButton className="btn ghost" successLabel="Connecté" run={async () => { const r = await testGemini(s); setMsg(r); return r.endsWith('connecté'); }}>Tester Gemini</AsyncButton>
            <a
              className="btn ghost"
              href={GEMINI_STUDIO_KEY_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              Créer ma clé sur AI Studio
            </a>
            <span className="sp" />
            <button className="btn ghost" onClick={() => { clearKeys(); setS(getSettings()); setMsg('Clés effacées'); }}>Effacer mes clés</button>
          </div>
          {msg && <Notice kind={ok ? 'ok' : msg === 'Clés effacées' ? 'info' : 'error'}>{msg}</Notice>}
        </Section>

        <Section
          title="Partager l’application à un ami"
          hint="Envoie le lien de Séquentia : ton ami utilisera son propre espace privé sur son appareil avec sa propre clé Gemini, sans accéder à tes cours ni à tes clés."
        >
          <div className="toolbar" style={{ marginBottom: 8 }}>
            <button
              type="button"
              className="btn"
              onClick={async () => {
                setShareMsg(null);
                try {
                  const res = await shareAppWithFriend('invite');
                  if (res === 'shared') setShareMsg({ kind: 'ok', text: 'Invitation partagée.' });
                  else if (res === 'copied') setShareMsg({ kind: 'ok', text: 'Lien et mode d’emploi copiés dans le presse-papiers.' });
                } catch (e) {
                  setShareMsg({ kind: 'error', text: (e as Error).message || 'Partage impossible.' });
                }
              }}
            >
              Partager l’appli + guide
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={async () => {
                setShareMsg(null);
                try {
                  await shareAppWithFriend('link');
                  setShareMsg({ kind: 'ok', text: `Lien copié : ${getShareableAppUrl()}` });
                } catch (e) {
                  setShareMsg({ kind: 'error', text: (e as Error).message || 'Copie impossible.' });
                }
              }}
            >
              Copier le lien seul
            </button>
            {s.onboardingDismissed && (
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  set('onboardingDismissed', false);
                  setShareMsg({ kind: 'info', text: 'Le guide de démarrage rapide s’affichera de nouveau en haut des onglets.' });
                }}
              >
                Revoir le guide de démarrage
              </button>
            )}
          </div>
          {shareMsg && <Notice kind={shareMsg.kind}>{shareMsg.text}</Notice>}
        </Section>

        <Section
          title="Mise en page des PDF de cours"
          hint="Choisis la famille typographique appliquée lors de l’export PDF et de l’impression des cours."
        >
          <div className="segmented" role="group" aria-label="Style typographique des PDF de cours">
            {([
              ['auto', 'Auto selon matière'],
              ['serif', 'Classique serif (Source Serif 4)'],
              ['sans', 'Net sans-serif (IBM Plex Sans)'],
              ['hybride', 'Hybride sobre'],
            ] as [CoursPdfStyle, string][]).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={(s.coursPdfStyle ?? 'auto') === id}
                onClick={() => set('coursPdfStyle', id)}
              >
                {label}
              </button>
            ))}
          </div>
        </Section>

        <Section
          title="Sauvegarde de mon espace"
          hint="Sur iPad et iPhone, Safari peut effacer les données après 7 jours sans ouverture. Ajoute Séquentia à l’écran d’accueil et exporte une sauvegarde régulièrement (tes clés API ne sont jamais exportées)."
        >
          <div className="toolbar" style={{ marginBottom: 8 }}>
            <span className={backupAge.stale ? 'chip' : 'chip'} data-k={backupAge.stale ? 'accent' : 'ok'}>
              {backupAge.label}
            </span>
            {persist === 'granted' && <span className="chip" data-k="ok">Stockage persistant activé</span>}
          </div>
          <div className="toolbar" style={{ marginBottom: 0 }}>
            <AsyncButton className="btn" successLabel="Exporté" run={exportAll}>Exporter ma sauvegarde</AsyncButton>
            <label className="expert-file-btn">
              Importer une sauvegarde
              <input
                type="file"
                accept=".json,.sequentia.json,application/json"
                onChange={(e) => { void importAll(e.target.files?.[0]); e.target.value = ''; }}
              />
            </label>
            {persist !== 'granted' && (
              <button type="button" className="btn ghost" onClick={() => void askPersist()}>
                Activer le stockage persistant
              </button>
            )}
            <PWAInstallButton />
          </div>
          {backupMsg && <Notice kind={backupMsg.kind}>{backupMsg.text}</Notice>}
        </Section>

        <Section
          title="Google Drive (optionnel)"
          hint="Importe tes PDF/cours, exporte tes PDF et synchronise ton espace (fiches, cours, Anki et style, sans clé API) dans ton dossier privé Séquentia."
        >
          <GoogleSignInButton drive={drive} />
          <div className="toolbar" style={{ marginTop: 12, marginBottom: 0 }}>
            <AsyncButton className="btn ghost" successLabel="Synchronisé" run={syncToDrive}>
              Sauvegarder mon espace sur Drive
            </AsyncButton>
            <AsyncButton className="btn ghost" successLabel="Restauré" run={restoreFromDrive}>
              Restaurer depuis Drive
            </AsyncButton>
          </div>
          {driveSyncMsg && <Notice kind={driveSyncMsg.kind}>{driveSyncMsg.text}</Notice>}
        </Section>

        <Section title="Modèle" hint="Le modèle choisi passe en premier ; l’autre prend le relais s’il reste surchargé.">
          <div className="grid2">
            {text('model', 'Modèle Gemini')}
            {text('modelSecours', 'Modèle de secours (optionnel)')}
          </div>
          <ModelSwitch />
        </Section>

        <Section title="Limites" hint="Évitent de dépasser le quota de ta clé Gemini.">
          <div className="grid3">
            {num('maxPerMinute', 'Requêtes par minute')}
            {num('maxPerDay', 'Requêtes par jour')}
            {num('lotPages', 'Pages par lot (cours)')}
          </div>
        </Section>

        <Section
          title="Mode avancé (synchronisation GitHub)"
          hint="Réservé à un usage avec dépôt GitHub personnel (synchronisation distante et tâches en arrière-plan). Facultatif : l’app fonctionne entièrement en local sans GitHub."
        >
          <label className="check" style={{ marginBottom: s.modeAvance ? 12 : 0 }}>
            <input
              type="checkbox"
              checked={s.modeAvance}
              onChange={(e) => set('modeAvance', e.target.checked)}
            />
            <span>Activer le mode avancé GitHub</span>
          </label>
          {s.modeAvance && (
            <>
              <div className="grid2">
                {text('githubToken', 'Jeton GitHub (limité au dépôt Fiches)', true)}
                {text('owner', 'Propriétaire du dépôt')}
                {text('repo', 'Nom du dépôt')}
              </div>
              <div className="toolbar" style={{ marginTop: 12, marginBottom: 0 }}>
                <AsyncButton className="btn ghost" successLabel="Connecté" run={async () => { const r = await testGithub(s); setMsg(r); return r.endsWith('connecté'); }}>Tester GitHub</AsyncButton>
              </div>
            </>
          )}
        </Section>
      </div>
      <ThemeSettings />
      <FichePaletteSettings />
      <FicheTypoSettings />
      <FicheExpertSettings />
    </>
  );
}
