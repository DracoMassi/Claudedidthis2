import { useEffect, useState } from 'react';
import AsyncButton from './AsyncButton';
import { TextField } from './Field';
import FicheExpertSettings from './FicheExpertSettings';
import FichePaletteSettings from './FichePaletteSettings';
import FicheTypoSettings from './FicheTypoSettings';
import GoogleSignInButton from './GoogleSignInButton';
import LayoutSettings from './LayoutSettings';
import PWAInstallButton from './PWAInstallButton';
import ThemeSettings from './ThemeSettings';
import AbbreviationBanner from './AbbreviationBanner';
import AnnotationPdfBar from './AnnotationPdfBar';
import { AVAILABLE_GEMINI_MODELS, GEMINI_TASK_LIST } from '../lib/gemini/router';
import { Notice, Section } from './kit';
import ModelSwitch from './ModelSwitch';
import { SchemaLabModal } from './SchemaLabModal';
import SlidingGroup from './SlidingGroup';
import { useDriveAuth } from './useDriveAuth';
import type { AccountState } from './useAccount';
import { inspectDriveBackup, restoreBackupFromDrive, syncBackupToDrive } from '../lib/drive/sync';
import {
  deleteDriveVault,
  inspectDriveVault,
  restoreDriveVault,
  saveDriveVault,
  type InspectedDriveVault,
} from '../lib/drive/vault';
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
import { withTimeoutSignal } from '../lib/net';
import { clearKeys, getSettings, saveSettings, type CoursPdfStyle, type Settings as S } from '../lib/storage/settings';

async function testGithub(s: S): Promise<string> {
  return (await diagnoseGithub({ owner: s.owner, repo: s.repo, token: s.githubToken })).message;
}
async function testGemini(s: S): Promise<string> {
  if (!s.geminiKey.trim()) return 'Colle d’abord ta clé Gemini';
  const comp = withTimeoutSignal(undefined, 12_000);
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=1&key=${encodeURIComponent(s.geminiKey.trim())}`, { signal: comp.signal });
    if (r.ok) return 'Gemini : connecté';
    if (r.status === 400 || r.status === 403) return 'Clé refusée. Vérifie ta clé Gemini depuis Google AI Studio';
    if (r.status === 429) return 'Quota Gemini atteint temporairement. Réessaie dans quelques instants';
    return `Gemini a répondu ${r.status}`;
  } catch {
    return comp.didTimeout()
      ? "Gemini n'a pas répondu à temps. Réessayer"
      : "Gemini n'a pas répondu. Réessayer"; // une erreur CORS peut masquer un 503 : jamais « clé invalide »
  } finally {
    comp.cleanup();
  }
}

type PendingDriveConfirm =
  | { kind: 'save_vault'; overwriteFileId?: string; updatedAt?: string }
  | { kind: 'delete_vault'; fileId: string; updatedAt?: string }
  | { kind: 'save_backup'; folderId: string; folderName: string; existingFileId?: string };

type SettingsGroup = 'all' | 'compte' | 'modele' | 'apparence' | 'avance';

const SETTINGS_GROUP_OPTIONS = [
  { value: 'all', label: 'Tout' },
  { value: 'compte', label: 'Clés & Google' },
  { value: 'modele', label: 'Modèle' },
  { value: 'apparence', label: 'Apparence & PDF' },
  { value: 'avance', label: 'Avancé' },
] as const;

const FILIERE_OPTIONS = ['MPSI', 'MP', 'PCSI', 'PC', 'PSI', 'Autre'] as const;

const PDF_STYLE_OPTIONS = [
  { value: 'auto', label: 'Auto selon matière' },
  { value: 'serif', label: 'Classique serif' },
  { value: 'sans', label: 'Net sans-serif' },
  { value: 'hybride', label: 'Hybride sobre' },
] as const;

export default function Settings({ db: propDb, account }: { db?: Db | null; account?: AccountState } = {}) {
  const [group, setGroup] = useState<SettingsGroup>('all');
  const [s, setS] = useState<S>(getSettings());
  const [msg, setMsg] = useState('');
  const [backupMsg, setBackupMsg] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [driveSyncMsg, setDriveSyncMsg] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [vaultMsg, setVaultMsg] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [shareMsg, setShareMsg] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [persist, setPersist] = useState<PersistStatus>('unsupported');
  const [vaultPin, setVaultPin] = useState('');
  const [vaultInfo, setVaultInfo] = useState<InspectedDriveVault | null>(null);
  const [vaultLoading, setVaultLoading] = useState(false);
  const [vaultBusy, setVaultBusy] = useState(false);
  const [pendingDriveConfirm, setPendingDriveConfirm] = useState<PendingDriveConfirm | null>(null);
  const [schemaLabOpen, setSchemaLabOpen] = useState(false);
  const drive = useDriveAuth();

  useEffect(() => {
    void isStoragePersisted().then(setPersist);
  }, []);

  useEffect(() => {
    let active = true;
    const token = drive.token;
    if (!token || !drive.user) {
      setVaultInfo(null);
      return;
    }
    setVaultLoading(true);
    void inspectDriveVault(token)
      .then((info) => {
        if (active) setVaultInfo(info);
      })
      .catch((e) => {
        if (!active) return;
        if (e instanceof AuthError) {
          drive.invalidateToken();
        } else {
          setVaultMsg({ kind: 'error', text: (e as Error).message || 'Impossible de vérifier le coffre Google.' });
        }
      })
      .finally(() => {
        if (active) setVaultLoading(false);
      });
    return () => {
      active = false;
    };
  }, [drive.token, drive.user?.uid]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const requestSaveVault = async () => {
    setVaultMsg(null);
    if (vaultPin.trim().length < 4) {
      setVaultMsg({ kind: 'error', text: 'Choisis d’abord un code secret d’au moins 4 caractères pour chiffrer tes clés.' });
      return;
    }
    try {
      const token = drive.token ?? (await drive.signIn());
      if (!token) return;
      const latest = vaultInfo ?? (await inspectDriveVault(token));
      if (latest) setVaultInfo(latest);
      setPendingDriveConfirm({
        kind: 'save_vault',
        overwriteFileId: latest?.file.id,
        updatedAt: latest?.envelope.updatedAt,
      });
    } catch (e) {
      if (e instanceof AuthError) {
        drive.invalidateToken();
        setVaultMsg({ kind: 'error', text: 'Session Google expirée. Reconnecte-toi puis réessaie.' });
      } else {
        setVaultMsg({ kind: 'error', text: (e as Error).message || 'Impossible de préparer la sauvegarde du coffre.' });
      }
    }
  };

  const restoreVaultFromGoogle = async () => {
    setVaultMsg(null);
    if (vaultPin.trim().length < 4) {
      setVaultMsg({ kind: 'error', text: 'Entre le code secret de ton coffre (au moins 4 caractères).' });
      return;
    }
    setVaultBusy(true);
    try {
      const token = drive.token ?? (await drive.signIn());
      const uid = drive.user?.uid;
      if (!token || !uid) return;
      const res = await restoreDriveVault({
        token,
        userUid: uid,
        passphrase: vaultPin,
        existing: vaultInfo ?? undefined,
      });
      setS(getSettings());
      setVaultPin('');
      setVaultMsg({
        kind: 'ok',
        text: `Compte restauré depuis Google Drive : ${res.secrets.geminiKey ? 'clé Gemini récupérée' : 'aucune clé Gemini dans ce coffre'}, thème et réglages appliqués.`,
      });
    } catch (e) {
      if (e instanceof AuthError) {
        drive.invalidateToken();
        setVaultMsg({ kind: 'error', text: 'Session Google expirée. Reconnecte-toi puis réessaie.' });
      } else {
        setVaultMsg({ kind: 'error', text: (e as Error).message || 'Impossible de déchiffrer le coffre Google.' });
      }
    } finally {
      setVaultBusy(false);
    }
  };

  const syncToDrive = async (): Promise<boolean> => {
    setDriveSyncMsg(null);
    try {
      const token = drive.token ?? await drive.signIn();
      if (!token) return false;
      const info = await inspectDriveBackup(token);
      setPendingDriveConfirm({
        kind: 'save_backup',
        folderId: info.folderId,
        folderName: info.folderName,
        existingFileId: info.existingFileId,
      });
      return true;
    } catch (e) {
      if (e instanceof AuthError) {
        drive.invalidateToken();
        setDriveSyncMsg({ kind: 'error', text: 'Session Google Drive expirée. Reconnecte-toi puis réessaie.' });
      } else {
        setDriveSyncMsg({ kind: 'error', text: (e as Error).message || 'La préparation vers Google Drive a échoué.' });
      }
      return false;
    }
  };

  const confirmDriveAction = async () => {
    if (!pendingDriveConfirm) return;
    const token = drive.token;
    if (!token) {
      setPendingDriveConfirm(null);
      return;
    }
    setVaultBusy(true);
    try {
      if (pendingDriveConfirm.kind === 'save_vault') {
        const uid = drive.user?.uid;
        if (!uid) throw new Error('Compte Google requis.');
        const saved = await saveDriveVault({
          token,
          userUid: uid,
          passphrase: vaultPin,
          overwriteFileId: pendingDriveConfirm.overwriteFileId,
        });
        setVaultInfo(saved);
        setVaultPin('');
        setVaultMsg({
          kind: 'ok',
          text: pendingDriveConfirm.overwriteFileId
            ? 'Coffre chiffré mis à jour dans l’espace privé de ton Google Drive.'
            : 'Coffre chiffré créé dans l’espace privé de ton Google Drive.',
        });
      } else if (pendingDriveConfirm.kind === 'delete_vault') {
        await deleteDriveVault(token, pendingDriveConfirm.fileId);
        setVaultInfo(null);
        setVaultPin('');
        setVaultMsg({ kind: 'info', text: 'Coffre supprimé de ton Google Drive (tes réglages locaux restent sur cet appareil).' });
      } else if (pendingDriveConfirm.kind === 'save_backup') {
        const db = await ensureDb();
        const res = await syncBackupToDrive(token, db, {
          folderId: pendingDriveConfirm.folderId,
          folderName: pendingDriveConfirm.folderName,
          existingFileId: pendingDriveConfirm.existingFileId,
        });
        setS(getSettings());
        setDriveSyncMsg({
          kind: 'ok',
          text: `Espace ${res.updated ? 'mis à jour' : 'sauvegardé'} sur Drive (${res.folderName}/${res.fileName} · ${res.fiches} fiche${res.fiches > 1 ? 's' : ''}, ${res.cours} cours). Tes clés API ne sont jamais envoyées dans ce fichier.`,
        });
      }
      setPendingDriveConfirm(null);
    } catch (e) {
      const errMsg =
        e instanceof AuthError
          ? 'Session Google expirée. Reconnecte-toi puis réessaie.'
          : (e as Error).message || 'L’opération Google Drive a échoué.';
      if (e instanceof AuthError) drive.invalidateToken();
      if (pendingDriveConfirm.kind === 'save_backup') setDriveSyncMsg({ kind: 'error', text: errMsg });
      else setVaultMsg({ kind: 'error', text: errMsg });
      setPendingDriveConfirm(null);
    } finally {
      setVaultBusy(false);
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

  const showGroup = (g: Exclude<SettingsGroup, 'all'>) => group === 'all' || group === g;

  return (
    <div className="settings-shell">
      <div className="settings-subnav">
        <SlidingGroup
          ariaLabel="Catégories de réglages"
          value={group}
          options={SETTINGS_GROUP_OPTIONS}
          onChange={(v) => setGroup(v as SettingsGroup)}
          className="settings-subnav-tabs"
        />
      </div>

      <div className="card settings-card" hidden={!showGroup('compte')}>
        <Section
          title="Compte Google & synchronisation automatique"
          hint="Connecte-toi une seule fois : tes cours, fiches, réglages et ta clé Gemini sont synchronisés automatiquement entre tous tes appareils."
        >
          {account ? (
            <div className="toolbar" style={{ marginBottom: 12 }}>
              {account.user ? (
                <>
                  <div style={{ flex: 1, minWidth: 200 }}>
                    <b>{account.user.displayName || account.user.email}</b>
                    <div className="muted" style={{ fontSize: 13 }}>
                      {account.user.email}
                      {' · '}
                      {account.syncState === 'syncing'
                        ? 'Synchronisation…'
                        : account.syncState === 'offline'
                          ? 'Hors ligne (reprise automatique)'
                          : account.lastSyncAt
                            ? `Synchronisé à ${new Date(account.lastSyncAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
                            : 'Synchro automatique active'}
                    </div>
                  </div>
                  <button type="button" className="btn ghost" disabled={account.syncState === 'syncing'} onClick={() => void account.syncNow()}>
                    Synchroniser
                  </button>
                  <button type="button" className="btn ghost" disabled={account.busy} onClick={() => void account.signOut()}>
                    Déconnexion
                  </button>
                </>
              ) : (
                <button type="button" className="btn" disabled={account.busy} onClick={() => void account.signIn()}>
                  {account.busy ? 'Connexion…' : 'Continuer avec Google'}
                </button>
              )}
            </div>
          ) : null}
          {account?.error && <Notice kind="error">{account.error}</Notice>}

          <div className="toolbar" style={{ marginTop: 8, marginBottom: 0 }} role="group" aria-label="Filière">
            <span className="muted" style={{ fontSize: 13.5, marginRight: 4 }}>Filière :</span>
            {FILIERE_OPTIONS.map((f) => (
              <button
                key={f}
                type="button"
                className={(s.filiere || 'MPSI') === f ? 'btn' : 'btn ghost'}
                onClick={() => set('filiere', f)}
              >
                {f}
              </button>
            ))}
          </div>
        </Section>

        <Section
          title="Clé Gemini"
          hint="Ta clé gratuite Google AI Studio. Synchronisée uniquement dans ton espace privé si tu es connecté."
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
      </div>

      <div className="card settings-card" hidden={!showGroup('modele')}>
        <Section
          title="Modèle Gemini"
          hint="Flash-Lite est sélectionné par défaut : rapide, léger et largement suffisant sur le quota gratuit. Tu peux choisir un autre modèle globalement ou par tâche."
        >
          <div className="grid2">
            {text('model', 'Modèle principal (repli / manuel)')}
            {text('modelSecours', 'Modèle de secours (optionnel)')}
          </div>
          <ModelSwitch />
          <div className="toolbar" style={{ marginTop: 12, marginBottom: 0 }}>
            <button type="button" className="btn ghost" onClick={() => setSchemaLabOpen(true)}>
              Ouvrir le Labo schéma
            </button>
            <span className="muted" style={{ fontSize: 13 }}>
              Teste une capture seule (nettoyage polycopié, SVG et contrôle visuel) sans importer un cours.
            </span>
          </div>
          <details className="settings-fold-inner" style={{ marginTop: 12 }} open={group === 'modele'}>
            <summary className="settings-fold-title">Personnaliser le modèle par tâche</summary>
            <div className="settings-router-list" style={{ marginTop: 10 }}>
              {GEMINI_TASK_LIST.map((t) => (
                <div key={t.id} className="settings-router-row">
                  <div>
                    <b>{t.label}</b>
                    <div className="muted settings-router-reason">{t.reason}</div>
                  </div>
                  <select
                    className="settings-router-select"
                    aria-label={`Modèle pour ${t.label}`}
                    value={s.geminiTaskModels?.[t.id] ?? ''}
                    onChange={(e) => {
                      const next = { ...(s.geminiTaskModels ?? {}) };
                      if (e.target.value) next[t.id] = e.target.value;
                      else delete next[t.id];
                      set('geminiTaskModels', next);
                    }}
                  >
                    <option value="">Recommandé ({t.recommendedModel})</option>
                    {AVAILABLE_GEMINI_MODELS.map((m) => (
                      <option key={m.id} value={m.id}>{m.label}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </details>
        </Section>
      </div>

      <div className="settings-group-wrap" hidden={!showGroup('apparence')}>
        <div className="card settings-card">
          <Section
            title="Mise en page des PDF de cours"
            hint="Choisis la famille typographique appliquée lors de l’export PDF et de l’impression des cours."
          >
            <SlidingGroup
              ariaLabel="Style typographique des PDF de cours"
              value={s.coursPdfStyle ?? 'auto'}
              options={PDF_STYLE_OPTIONS}
              onChange={(v) => set('coursPdfStyle', v as CoursPdfStyle)}
              className="settings-pdf-tabs"
            />
            <div style={{ marginTop: 12 }}>
              <AnnotationPdfBar />
            </div>
          </Section>
        </div>
        <details className="settings-fold" open={group === 'apparence'}>
          <summary className="card settings-fold-summary">Thème de l’interface, couleurs &amp; typographie des fiches (Studio Expert)</summary>
          <div className="settings-fold-body">
            <LayoutSettings />
            <ThemeSettings />
            <FichePaletteSettings />
            <FicheTypoSettings />
            <FicheExpertSettings />
          </div>
        </details>
      </div>

      <div className="card settings-card" hidden={!showGroup('avance')}>
        <details className="settings-fold-inner" open={group === 'avance'}>
          <summary className="settings-fold-title">Options avancées (sauvegarde manuelle, partage, Drive, RSS, quotas &amp; GitHub)</summary>
          <div style={{ marginTop: 12 }}>
            <Section
              title="Partager l’application à un ami"
              hint="Envoie le lien de Séquentia : chacun dispose de son propre espace privé avec sa propre clé Gemini."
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
                      setShareMsg({ kind: 'info', text: 'L’accueil guidé s’affichera de nouveau.' });
                    }}
                  >
                    Revoir le guide de démarrage
                  </button>
                )}
              </div>
              {shareMsg && <Notice kind={shareMsg.kind}>{shareMsg.text}</Notice>}
            </Section>

            <Section
              title="Sauvegarde locale manuelle"
              hint="Optionnel si ton compte Google est connecté (la synchro automatique est déjà active)."
            >
              <div className="toolbar" style={{ marginBottom: 8 }}>
                <span className="muted" style={{ fontSize: 13.5, fontWeight: backupAge.stale ? 600 : 500 }}>
                  {backupAge.label}
                  {persist === 'granted' ? ' · Stockage persistant activé' : ''}
                </span>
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
              title="Google Drive & coffre chiffré (optionnel)"
              hint="Pour exporter manuellement un fichier JSON sur ton Google Drive ou chiffrer un coffre de clés avec un code secret."
            >
              <GoogleSignInButton drive={drive} />
              {drive.user && drive.token && (
                <div className="vault-panel">
                  <div className="vault-status">
                    {vaultLoading ? (
                      <span className="muted">Vérification du coffre sur ton compte Google…</span>
                    ) : vaultInfo ? (
                      <span>
                        <b>Coffre chiffré détecté</b> · mis à jour le {new Date(vaultInfo.envelope.updatedAt).toLocaleDateString('fr-FR')}
                        {vaultInfo.envelope.hasGeminiKey ? ' · contient une clé Gemini' : ''}
                      </span>
                    ) : (
                      <span className="muted">Aucun coffre chiffré enregistré sur ce compte Google pour l’instant.</span>
                    )}
                  </div>
                  <div className="grid2">
                    <TextField
                      label="Code secret du coffre (min. 4 caractères)"
                      type="password"
                      autoComplete="off"
                      hint="Sert uniquement à chiffrer/déchiffrer tes clés dans ton navigateur (jamais enregistré)."
                      value={vaultPin}
                      onChange={(e) => setVaultPin(e.target.value)}
                    />
                  </div>
                  <div className="toolbar" style={{ marginTop: 10, marginBottom: 0 }}>
                    <button type="button" className="btn" disabled={vaultBusy} onClick={() => void requestSaveVault()}>
                      {vaultInfo ? 'Mettre à jour mon coffre' : 'Enregistrer clés & réglages sur Google'}
                    </button>
                    {vaultInfo && (
                      <>
                        <button type="button" className="btn ghost" disabled={vaultBusy} onClick={() => void restoreVaultFromGoogle()}>
                          Restaurer clés &amp; réglages
                        </button>
                        <button
                          type="button"
                          className="btn ghost"
                          disabled={vaultBusy}
                          onClick={() =>
                            setPendingDriveConfirm({
                              kind: 'delete_vault',
                              fileId: vaultInfo.file.id,
                              updatedAt: vaultInfo.envelope.updatedAt,
                            })
                          }
                        >
                          Supprimer le coffre
                        </button>
                      </>
                    )}
                  </div>
                  {vaultMsg && <Notice kind={vaultMsg.kind}>{vaultMsg.text}</Notice>}
                </div>
              )}
              <div className="toolbar" style={{ marginTop: 12, marginBottom: 0 }}>
                <AsyncButton className="btn ghost" successLabel="Prêt" run={syncToDrive}>
                  Sauvegarder mon espace sur Drive
                </AsyncButton>
                <AsyncButton className="btn ghost" successLabel="Restauré" run={restoreFromDrive}>
                  Restaurer mon espace depuis Drive
                </AsyncButton>
              </div>
              {driveSyncMsg && <Notice kind={driveSyncMsg.kind}>{driveSyncMsg.text}</Notice>}
            </Section>

            <Section
              title="Lexique personnel d’abréviations"
              hint="Gemini propose les abréviations manuscrites ambiguës qu’il découvre pendant tes scans ; les entrées confirmées sont réinjectées automatiquement."
            >
              <AbbreviationBanner showFullGlossary />
            </Section>

            <Section
              title="Flux RSS Cahier de Prépa (local uniquement)"
              hint="Ton URL privée reste stockée dans ce navigateur uniquement et n’est jamais incluse dans le code."
            >
              <TextField
                label="URL RSS personnelle"
                type="url"
                placeholder="https://cahier-de-prepa.fr/.../rss.xml"
                value={s.cahierPrepaRssUrl ?? ''}
                onChange={(e) => set('cahierPrepaRssUrl', e.target.value)}
              />
            </Section>

            <Section title="Limites" hint="Évitent de dépasser le quota de ta clé Gemini.">
              <div className="grid3">
                {num('maxPerMinute', 'Requêtes par minute')}
                {num('maxPerDay', 'Requêtes par jour')}
                {num('lotPages', 'Pages par lot (cours)')}
              </div>
            </Section>

            <Section
              title="Synchronisation GitHub"
              hint="Facultatif : réservé à un usage avancé avec dépôt GitHub personnel."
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
        </details>
      </div>
      {pendingDriveConfirm && (
        <div className="drive-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="drive-vault-confirm-title">
          <div className="card drive-modal">
            <h3 id="drive-vault-confirm-title" className="page-title" style={{ marginTop: 0 }}>
              {pendingDriveConfirm.kind === 'delete_vault'
                ? 'Supprimer le coffre de ton Google Drive ?'
                : pendingDriveConfirm.kind === 'save_vault'
                  ? pendingDriveConfirm.overwriteFileId
                    ? 'Remplacer le coffre chiffré sur Google Drive ?'
                    : 'Créer ton coffre chiffré sur Google Drive ?'
                  : pendingDriveConfirm.existingFileId
                    ? 'Remplacer la sauvegarde sur Google Drive ?'
                    : 'Sauvegarder ton espace sur Google Drive ?'}
            </h3>
            <p>
              {pendingDriveConfirm.kind === 'delete_vault'
                ? 'Le fichier chiffré contenant tes clés et réglages sera supprimé définitivement de l’espace privé de ton Google Drive. Tes données locales sur cet appareil ne sont pas effacées.'
                : pendingDriveConfirm.kind === 'save_vault'
                  ? pendingDriveConfirm.overwriteFileId
                    ? 'Le coffre existant dans l’espace privé de ton Google Drive sera remplacé par tes clés (Gemini/GitHub) et réglages actuels, chiffrés localement avec ton code secret.'
                    : 'Un fichier chiffré contenant tes clés (Gemini/GitHub) et réglages actuels va être créé dans l’espace applicatif caché de ton Google Drive.'
                  : pendingDriveConfirm.existingFileId
                    ? `Le fichier ${pendingDriveConfirm.folderName}/sequentia-sauvegarde.json va être remplacé par ta sauvegarde actuelle (sans tes clés API).`
                    : `Un nouveau fichier ${pendingDriveConfirm.folderName}/sequentia-sauvegarde.json va être créé dans ton Google Drive (sans tes clés API).`}
            </p>
            <div className="toolbar" style={{ marginTop: 16, marginBottom: 0 }}>
              <button type="button" className="btn" disabled={vaultBusy} onClick={() => void confirmDriveAction()}>
                {vaultBusy
                  ? 'En cours…'
                  : pendingDriveConfirm.kind === 'delete_vault'
                    ? 'Confirmer la suppression'
                    : 'Confirmer'}
              </button>
              <button type="button" className="btn ghost" disabled={vaultBusy} onClick={() => setPendingDriveConfirm(null)}>
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}
      <SchemaLabModal open={schemaLabOpen} onClose={() => setSchemaLabOpen(false)} />
    </div>
  );
}
