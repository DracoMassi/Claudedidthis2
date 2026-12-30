import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CorpusStore } from '../lib/storage/corpus';
import { copyTextToClipboard } from '../lib/storage/share';
import {
  createSharedBundleLink,
  encodeOfflineShareCode,
  importPeekedShareBundle,
  peekSharedBundle,
  type PeekedShareBundle,
  type ShareBundleItem,
  type ShareLinkResult,
} from '../lib/storage/shareBundle';
import { X } from './icons';
import { Notice } from './kit';

export type ShareBundleModalProps = {
  open: boolean;
  mode: 'export' | 'import';
  onClose: () => void;
  corpus: CorpusStore | null;
  /** Documents à partager en mode `export`. */
  exportItems?: ShareBundleItem[];
  /** Lien ou code déjà détecté (ex. depuis l'URL `?s=...#...`). */
  initialImportInput?: string;
  defaults?: { matiere?: string; niveau?: string };
  onImported?: (summary: { cours: number; fiches: number }) => void;
};

const TTL_OPTIONS = [
  { label: '24 h', value: 24 },
  { label: '7 jours', value: 24 * 7 },
  { label: '30 jours', value: 24 * 30 },
];

const READ_OPTIONS = [
  { label: '1 lecture (détruit)', value: 1 },
  { label: '5 lectures', value: 5 },
  { label: '20 lectures', value: 20 },
  { label: '100 lectures', value: 100 },
];

function formatKb(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} Ko`;
}

export default function ShareBundleModal({
  open,
  mode,
  onClose,
  corpus,
  exportItems = [],
  initialImportInput = '',
  defaults,
  onImported,
}: ShareBundleModalProps) {
  const [ttlHours, setTtlHours] = useState(24 * 7);
  const [maxReads, setMaxReads] = useState(1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [linkResult, setLinkResult] = useState<ShareLinkResult | null>(null);
  const [offlineCode, setOfflineCode] = useState('');
  const [copiedKey, setCopiedKey] = useState<'link' | 'code' | null>(null);

  const [importInput, setImportInput] = useState(initialImportInput);
  const [peeked, setPeeked] = useState<PeekedShareBundle | null>(null);

  useEffect(() => {
    if (!open) return;
    setErr('');
    setInfo('');
    setLinkResult(null);
    setOfflineCode('');
    setCopiedKey(null);
    setPeeked(null);
    setImportInput(initialImportInput);

    if (mode === 'import' && initialImportInput.trim()) {
      void (async () => {
        setBusy(true);
        try {
          const p = await peekSharedBundle(initialImportInput);
          setPeeked(p);
        } catch (e) {
          setErr(e instanceof Error ? e.message : 'Lien invalide.');
        } finally {
          setBusy(false);
        }
      })();
    }
  }, [open, mode, initialImportInput]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleGenerateLink = async () => {
    setBusy(true);
    setErr('');
    setInfo('');
    setCopiedKey(null);
    try {
      const res = await createSharedBundleLink({
        items: exportItems,
        maxReads,
        ttlHours,
      });
      setLinkResult(res);
      setInfo('Lien chiffré créé : la clé est uniquement dans l’URL (après #), jamais envoyée au serveur.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Impossible de créer le lien de partage.');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateOffline = async () => {
    setBusy(true);
    setErr('');
    setInfo('');
    setCopiedKey(null);
    try {
      const code = await encodeOfflineShareCode(exportItems);
      setOfflineCode(code);
      if (code.length > 6000) {
        setInfo(`Code compact généré (${code.length} car.) : assez long pour un SMS, préfère le lien court ci-dessus.`);
      } else {
        setInfo(`Code compact hors-ligne généré (${code.length} car.).`);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Impossible de compresser ces documents.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async (text: string, which: 'link' | 'code') => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedKey(which);
      setTimeout(() => setCopiedKey((prev) => (prev === which ? null : prev)), 2000);
    } else {
      setErr('Copie impossible automatiquement : sélectionne le texte et copie-le.');
    }
  };

  const handleNativeShare = async () => {
    if (!linkResult) return;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: exportItems.length === 1 ? exportItems[0].name : `${exportItems.length} documents Séquentia`,
          text: `${exportItems.length} document${exportItems.length > 1 ? 's' : ''} partagé${exportItems.length > 1 ? 's' : ''} sur Séquentia (lien chiffré${linkResult.maxReads === 1 ? ', détruit après 1 lecture' : ''})`,
          url: linkResult.url,
        });
        return;
      } catch (e) {
        if ((e as Error)?.name === 'AbortError') return;
      }
    }
    await handleCopy(linkResult.url, 'link');
  };

  const handlePeek = async () => {
    if (!importInput.trim()) return;
    setBusy(true);
    setErr('');
    setInfo('');
    setPeeked(null);
    try {
      const p = await peekSharedBundle(importInput);
      setPeeked(p);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lien ou code invalide.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!peeked || !corpus) return;
    setBusy(true);
    setErr('');
    setInfo('');
    try {
      const res = await importPeekedShareBundle(peeked, corpus, defaults);
      const parts: string[] = [];
      if (res.cours > 0) parts.push(`${res.cours} cours`);
      if (res.fiches > 0) parts.push(`${res.fiches} fiche${res.fiches > 1 ? 's' : ''}`);
      const importedLabel = parts.join(' et ') || '0 document';
      const burnLabel = res.burned
        ? ' Le lien a été autodétruit.'
        : typeof res.remainingReads === 'number'
          ? ` Lectures restantes : ${res.remainingReads}.`
          : '';
      setInfo(`${importedLabel} importé${res.cours + res.fiches > 1 ? 's' : ''} dans ta bibliothèque.${burnLabel}`);
      setPeeked(null);
      setImportInput('');
      onImported?.({ cours: res.cours, fiches: res.fiches });
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Échec de l’importation.');
    } finally {
      setBusy(false);
    }
  };

  const coursCount = peeked ? peeked.items.filter((x) => x.kind === 'cours').length : 0;
  const fichesCount = peeked ? peeked.items.filter((x) => x.kind === 'fiche').length : 0;

  const modal = (
    <div
      className="share-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'export' ? 'Partager des cours ou fiches' : 'Recevoir un partage'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="card share-modal-card">
        <div className="share-modal-head">
          <div>
            <b>{mode === 'export' ? 'Partager un lien chiffré' : 'Recevoir un partage'}</b>
            <small className="muted" style={{ display: 'block' }}>
              {mode === 'export'
                ? `${exportItems.length} document${exportItems.length > 1 ? 's' : ''} · chiffrement AES-GCM côté client`
                : 'Colle un lien autodestructible (?s=…#…) ou un code compact SEQ1.…'}
            </small>
          </div>
          <button type="button" className="btn ghost share-modal-close" aria-label="Fermer" onClick={onClose}>
            <X weight="bold" size={14} aria-hidden="true" />
          </button>
        </div>

        {mode === 'export' ? (
          <div className="share-modal-body">
            <div className="share-modal-grid">
              <label className="share-modal-field">
                <span>Expiration</span>
                <select value={ttlHours} onChange={(e) => setTtlHours(Number(e.target.value))}>
                  {TTL_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </label>
              <label className="share-modal-field">
                <span>Autodestruction</span>
                <select value={maxReads} onChange={(e) => setMaxReads(Number(e.target.value))}>
                  {READ_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="share-modal-acts">
              <button
                type="button"
                className="btn"
                disabled={busy || exportItems.length === 0}
                onClick={() => void handleGenerateLink()}
              >
                {busy && !offlineCode ? 'Chiffrement…' : linkResult ? 'Nouveau lien' : 'Créer le lien court'}
              </button>
              <button
                type="button"
                className="btn ghost"
                disabled={busy || exportItems.length === 0}
                onClick={() => void handleGenerateOffline()}
                title="Génère un code texte compressé sans passer par internet"
              >
                Code compact hors-ligne
              </button>
            </div>

            {linkResult && (
              <div className="share-result-box">
                <input type="text" readOnly value={linkResult.url} aria-label="Lien de partage chiffré" onFocus={(e) => e.currentTarget.select()} />
                <div className="share-result-meta muted">
                  {formatKb(linkResult.rawBytes)} → {formatKb(linkResult.sizeBytes)} chiffré · {linkResult.maxReads === 1 ? '1 lecture' : `${linkResult.maxReads} lectures`}
                </div>
                <div className="share-modal-acts">
                  <button type="button" className="btn" onClick={() => void handleCopy(linkResult.url, 'link')}>
                    {copiedKey === 'link' ? 'Lien copié' : 'Copier le lien'}
                  </button>
                  <button type="button" className="btn ghost" onClick={() => void handleNativeShare()}>
                    Envoyer…
                  </button>
                </div>
              </div>
            )}

            {offlineCode && (
              <div className="share-result-box">
                <textarea
                  readOnly
                  rows={3}
                  value={offlineCode}
                  aria-label="Code compact hors-ligne"
                  onFocus={(e) => e.currentTarget.select()}
                />
                <div className="share-modal-acts">
                  <button type="button" className="btn ghost" onClick={() => void handleCopy(offlineCode, 'code')}>
                    {copiedKey === 'code' ? 'Code copié' : 'Copier le code'}
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="share-modal-body">
            <textarea
              rows={3}
              value={importInput}
              onChange={(e) => setImportInput(e.target.value)}
              placeholder="Colle ici le lien https://…/?s=…#… ou un code SEQ1.…"
              aria-label="Lien ou code de partage à importer"
            />
            <div className="share-modal-acts">
              <button
                type="button"
                className="btn"
                disabled={busy || !importInput.trim()}
                onClick={() => void handlePeek()}
              >
                {busy && !peeked ? 'Vérification…' : 'Ouvrir l’aperçu'}
              </button>
            </div>

            {peeked && (
              <div className="share-result-box">
                <b>
                  {coursCount > 0 ? `${coursCount} cours` : ''}
                  {coursCount > 0 && fichesCount > 0 ? ' · ' : ''}
                  {fichesCount > 0 ? `${fichesCount} fiche${fichesCount > 1 ? 's' : ''}` : ''}
                </b>
                <ul className="share-peek-list">
                  {peeked.items.slice(0, 8).map((it, idx) => (
                    <li key={idx}>
                      <span>{it.kind === 'cours' ? 'Cours' : 'Fiche'}</span> · {it.name}
                    </li>
                  ))}
                  {peeked.items.length > 8 && (
                    <li className="muted">+ {peeked.items.length - 8} autre{peeked.items.length - 8 > 1 ? 's' : ''}…</li>
                  )}
                </ul>
                {peeked.source === 'firestore' && (
                  <small className="muted">
                    {peeked.maxReads && peeked.reads !== undefined && peeked.reads + 1 >= peeked.maxReads
                      ? 'Dernière lecture : ce lien sera détruit après l’import.'
                      : peeked.maxReads !== undefined && peeked.reads !== undefined
                        ? `Lecture ${(peeked.reads ?? 0) + 1} sur ${peeked.maxReads}.`
                        : ''}
                  </small>
                )}
                <div className="share-modal-acts">
                  <button
                    type="button"
                    className="btn"
                    disabled={busy || !corpus}
                    onClick={() => void handleConfirmImport()}
                  >
                    {busy ? 'Import…' : 'Importer dans ma bibliothèque'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {err && <Notice kind="error">{err}</Notice>}
        {info && !err && <Notice kind="ok">{info}</Notice>}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
