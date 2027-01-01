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
import { syncNiveauFromFiliere } from '../lib/classification';
import AbbreviationBanner from './AbbreviationBanner';
import AnnotationPdfBar from './AnnotationPdfBar';
import CacheDiagnosticPanel from './CacheDiagnosticPanel';
import { RequestBudget } from '../lib/gemini/budget';
import { AVAILABLE_GEMINI_MODELS, GEMINI_TASK_LIST } from '../lib/gemini/router';
import { Notice, Quota, Section } from './kit';
import ModelSwitch from './ModelSwitch';
import SlidingGroup from './SlidingGroup';
import { AttemptLog } from './status';
import { useDriveAuth } from './useDriveAuth';
import type { AccountState } from './useAccount';
import { inspectDriveBackup, restoreBackupFromDrive, syncBackupToDrive } from '../lib/drive/sync';
import { AuthError } from '../lib/errors';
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
import {
  getFirebaseIdToken,
  getRelayConfig,
  isPushSupported,
  loadPushSubscription,
  pingRelay,
  savePushSubscription,
  subscribeToWebPush,
} from '../lib/relay/supabaseRelay';
import { withTimeoutSignal } from '../lib/net';
import { clearKeys, getSettings, saveSettings, type CoursPdfStyle, type Settings as S } from '../lib/storage/settings';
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

type PendingDriveConfirm = { kind: 'save_backup'; folderId: string; folderName: string; existingFileId?: string };

type SettingsGroup = 'all' | 'compte' | 'modele' | 'apparence' | 'avance';
type AppearanceSubTab = 'interface' | 'fiches' | 'pdf';

const APPEARANCE_SUBTAB_OPTIONS = [
  { value: 'interface', label: 'Interface' },
  { value: 'fiches', label: 'Fiches' },
  { value: 'pdf', label: 'PDF de cours' },
] as const;

const SETTINGS_GROUP_OPTIONS = [
  { value: 'all', label: 'Tout' },
  { value: 'compte', label: 'Compte' },
  { value: 'modele', label: 'Modèle' },
  { value: 'apparence', label: 'Apparence' },
  { value: 'avance', label: 'Avancé' },
] as const;

const FILIERE_OPTIONS = ['MPSI', 'MP', 'PCSI', 'PC', 'PSI', 'Autre'] as const;

const PDF_STYLE_OPTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'serif', label: 'Serif' },
  { value: 'sans', label: 'Sans-serif' },
  { value: 'hybride', label: 'Hybride' },
] as const;

export default function Settings({ db: propDb, account }: { db?: Db | null; account?: AccountState } = {}) {
  const [group, setGroup] = useState<SettingsGroup>('all');
  const [appearanceTab, setAppearanceTab] = useState<AppearanceSubTab>('interface');
  const [s, setS] = useState<S>(getSettings());
  const [msg, setMsg] = useState('');
  const [backupMsg, setBackupMsg] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [driveSyncMsg, setDriveSyncMsg] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [shareMsg, setShareMsg] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [relayMsg, setRelayMsg] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [pushReady, setPushReady] = useState<boolean>(() => Boolean(loadPushSubscription()));
  const [persist, setPersist] = useState<PersistStatus>('unsupported');
  const [driveBusy, setDriveBusy] = useState(false);
  const [pendingDriveConfirm, setPendingDriveConfirm] = useState<PendingDriveConfirm | null>(null);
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
  const text = (k: 'geminiKey' | 'model' | 'modelSecours', label: string, secret = false) => (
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
    setDriveBusy(true);
    try {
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
      setPendingDriveConfirm(null);
    } catch (e) {
      const errMsg =
        e instanceof AuthError
          ? 'Session Google expirée. Reconnecte-toi puis réessaie.'
          : (e as Error).message || 'L’opération Google Drive a échoué.';
      if (e instanceof AuthError) drive.invalidateToken();
      setDriveSyncMsg({ kind: 'error', text: errMsg });
      setPendingDriveConfirm(null);
    } finally {
      setDriveBusy(false);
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
                onClick={() => {
                  syncNiveauFromFiliere(f);
                  set('filiere', f);
                }}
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

        <Section
          title="Arrière-plan & notifications (Supabase)"
          hint="Continue la transcription de tes lots de cours même écran verrouillé ou appli fermée. Utilise ta connexion Google et ta clé Gemini (jamais stockée sur le serveur)."
        >
          <label className="toolbar" style={{ gap: 10, marginBottom: 10, cursor: 'pointer', alignItems: 'center' }}>
            <input
              type="checkbox"
              checked={Boolean(s.backgroundRelayEnabled)}
              onChange={(e) => set('backgroundRelayEnabled', e.target.checked)}
            />
            <span>Envoyer les lots de cours en arrière-plan via Supabase</span>
          </label>
          <div className="toolbar" style={{ marginTop: 6, marginBottom: 0 }}>
            <AsyncButton
              className="btn ghost"
              successLabel="Relais connecté"
              run={async () => {
                setRelayMsg(null);
                try {
                  const cfg = getRelayConfig({ url: s.supabaseRelayUrl, vapidPublicKey: s.vapidPublicKey });
                  const token = await getFirebaseIdToken();
                  const res = await pingRelay(cfg.url, token);
                  const authLabel = res.authMode === 'firebase' ? 'Firebase OK' : 'Jeton OK';
                  const pushLabel = res.configured.push ? 'Web Push configuré' : 'Web Push non configuré';
                  setRelayMsg({
                    kind: res.ok ? 'ok' : 'error',
                    text: `Relais connecté · ${authLabel} · ${pushLabel}.`,
                  });
                  return Boolean(res.ok);
                } catch (e) {
                  setRelayMsg({
                    kind: 'error',
                    text: (e as Error).message || 'Impossible de joindre le relais Supabase.',
                  });
                  return false;
                }
              }}
            >
              Tester le relais
            </AsyncButton>
            {isPushSupported() && (
              <AsyncButton
                className="btn ghost"
                successLabel="Activées"
                run={async () => {
                  setRelayMsg(null);
                  const cfg = getRelayConfig({ url: s.supabaseRelayUrl, vapidPublicKey: s.vapidPublicKey });
                  if (!cfg.vapidPublicKey) {
                    setRelayMsg({
                      kind: 'info',
                      text: 'Clé publique Web Push absente de cette version (variable VITE_VAPID_PUBLIC_KEY).',
                    });
                    return false;
                  }
                  const sub = await subscribeToWebPush(cfg.vapidPublicKey);
                  if (!sub) {
                    setRelayMsg({
                      kind: 'error',
                      text: 'Notifications refusées ou indisponibles sur cet appareil (sur iOS, installe d’abord Séquentia sur l’écran d’accueil).',
                    });
                    return false;
                  }
                  savePushSubscription(sub);
                  setPushReady(true);
                  setRelayMsg({ kind: 'ok', text: 'Notifications Web Push activées sur cet appareil.' });
                  return true;
                }}
              >
                {pushReady ? 'Réactiver les notifications' : 'Activer les notifications'}
              </AsyncButton>
            )}
          </div>
          {!account?.user && (
            <div className="muted" style={{ fontSize: 13, marginTop: 8 }}>
              Connecte-toi avec Google ci-dessus pour utiliser le relais (aucun mot de passe supplémentaire requis).
            </div>
          )}
          {relayMsg && <Notice kind={relayMsg.kind}>{relayMsg.text}</Notice>}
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
          <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
            <Quota used={(() => {
              const u = new RequestBudget({ perMinute: s.maxPerMinute, perDay: s.maxPerDay }, undefined, 'sequentia.budget').used();
              return `${u.day}/${u.limit}`;
            })()} />
          </div>
          <div style={{ marginTop: 10 }}>
            <AttemptLog refreshKey={`${s.model}|${s.modelSecours}|${s.geminiRoutingMode}`} />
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
        <details className="settings-fold" open={group === 'apparence'}>
          <summary className="card settings-fold-summary">Apparence : interface, fiches &amp; PDF de cours</summary>
          <div className="settings-fold-body">
            <SlidingGroup
              ariaLabel="Sous-onglets d’apparence"
              value={appearanceTab}
              options={APPEARANCE_SUBTAB_OPTIONS}
              onChange={(v) => setAppearanceTab(v as AppearanceSubTab)}
              className="settings-subnav-tabs"
            />
            {appearanceTab === 'interface' && (
              <>
                <LayoutSettings />
                <ThemeSettings />
              </>
            )}
            {appearanceTab === 'fiches' && (
              <>
                <FichePaletteSettings />
                <FicheTypoSettings />
                <FicheExpertSettings />
              </>
            )}
            {appearanceTab === 'pdf' && (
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
                    <AnnotationPdfBar defaultOpen />
                  </div>
                </Section>
              </div>
            )}
          </div>
        </details>
      </div>

      <div className="card settings-card" hidden={!showGroup('avance')}>
        <details className="settings-fold-inner" open={group === 'avance'}>
          <summary className="settings-fold-title">Options avancées (sauvegarde manuelle, partage, Drive, RSS &amp; quotas)</summary>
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
              title="Google Drive (optionnel)"
              hint="Pour exporter ou restaurer manuellement une sauvegarde JSON dans ton Google Drive (sans jamais y inclure tes clés API)."
            >
              <GoogleSignInButton drive={drive} />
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
              title="Flux RSS Cahier de Prépa"
              hint="Synchronisé avec ton compte Google (privé)."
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
              title="Diagnostic & purge du cache local"
              hint="Vérifie l’espace utilisé par chaque couche IndexedDB et purge-la séparément sans jamais supprimer tes fiches ni tes cours."
            >
              <CacheDiagnosticPanel db={propDb} />
            </Section>

            <Section
              title="Confidentialité & données"
              hint="Résumé transparent du stockage local et des services externes optionnels (détails complets dans PRIVACY.md)."
            >
              <p className="hint" style={{ margin: 0, lineHeight: 1.55 }}>
                Tes fiches, cours, flashcards et réglages restent stockés localement dans ton navigateur (IndexedDB et
                <code> localStorage</code>). Aucun traqueur ni publicité. Les échanges externes n’ont lieu qu’à ta
                demande : appels Gemini avec ta propre clé (jamais sauvegardée sur Drive), synchronisation Firebase
                isolée sous ton compte (<code>/users/&#123;uid&#125;/</code>) si tu te connectes, et sauvegardes ou
                polices Google Drive sur action explicite.
              </p>
            </Section>
          </div>
        </details>
      </div>
      {pendingDriveConfirm && (
        <div className="drive-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="drive-backup-confirm-title">
          <div className="card drive-modal">
            <h3 id="drive-backup-confirm-title" className="page-title" style={{ marginTop: 0 }}>
              {pendingDriveConfirm.existingFileId
                ? 'Remplacer la sauvegarde sur Google Drive ?'
                : 'Sauvegarder ton espace sur Google Drive ?'}
            </h3>
            <p>
              {pendingDriveConfirm.existingFileId
                ? `Le fichier ${pendingDriveConfirm.folderName}/sequentia-sauvegarde.json va être remplacé par ta sauvegarde actuelle (sans tes clés API).`
                : `Un nouveau fichier ${pendingDriveConfirm.folderName}/sequentia-sauvegarde.json va être créé dans ton Google Drive (sans tes clés API).`}
            </p>
            <div className="toolbar" style={{ marginTop: 16, marginBottom: 0 }}>
              <button type="button" className="btn" disabled={driveBusy} onClick={() => void confirmDriveAction()}>
                {driveBusy ? 'En cours…' : 'Confirmer'}
              </button>
              <button type="button" className="btn ghost" disabled={driveBusy} onClick={() => setPendingDriveConfirm(null)}>
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
