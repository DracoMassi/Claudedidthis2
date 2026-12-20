import { useEffect, useState } from 'react';
import { clearJournal, recentAttempts, type AttemptEvent } from '../lib/gemini/journal';
import { GEMINI_TASK_LIST, resolveModelsForTask } from '../lib/gemini/router';
import { getSettings, saveSettings } from '../lib/storage/settings';

const OUTCOME_LABEL: Record<AttemptEvent['outcome'], string> = {
  ok: 'OK',
  busy: 'Surchargé',
  quota: 'Quota',
  network: 'Réseau',
  auth: 'Clé refusée',
  other: 'Erreur',
};

/**
 * Bascule Auto (routage par tâche Gemini) / Manuel (Principal / Secours) +
 * journal compact des derniers appels Gemini pour une transparence totale.
 */
export default function ModelSwitch({ compact = false }: { compact?: boolean }) {
  const [s, setS] = useState(getSettings());
  const [showJournal, setShowJournal] = useState(false);
  const [journal, setJournal] = useState<AttemptEvent[]>(() => recentAttempts().slice(-15).reverse());

  useEffect(() => {
    const f = () => setS(getSettings());
    window.addEventListener('sequentia-settings-changed', f);
    return () => window.removeEventListener('sequentia-settings-changed', f);
  }, []);

  useEffect(() => {
    if (!showJournal) return;
    setJournal(recentAttempts().slice(-20).reverse());
    const id = window.setInterval(() => setJournal(recentAttempts().slice(-20).reverse()), 1500);
    return () => window.clearInterval(id);
  }, [showJournal]);

  const routingMode = s.geminiRoutingMode ?? 'auto';
  const hasAlt = s.modelSecours.trim() !== '';
  const active = hasAlt && s.modeleActif === 'secours' ? 'secours' : 'principal';

  const pickManual = (v: 'principal' | 'secours') => {
    saveSettings({ geminiRoutingMode: 'manuel', modeleActif: v });
    window.dispatchEvent(new Event('sequentia-settings-changed'));
  };

  const pickAuto = () => {
    saveSettings({ geminiRoutingMode: 'auto' });
    window.dispatchEvent(new Event('sequentia-settings-changed'));
  };

  return (
    <div className="modelswitch" data-compact={compact || undefined}>
      <span className="ms-label">Modèle utilisé</span>
      <div className="ms-group" role="radiogroup" aria-label="Modèle utilisé">
        <button
          type="button"
          role="radio"
          aria-checked={routingMode === 'auto'}
          onClick={pickAuto}
          title="Choisit automatiquement le meilleur modèle Gemini selon la tâche"
        >
          <b>Auto</b>
          <small>par tâche</small>
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={routingMode === 'manuel' && active === 'principal'}
          onClick={() => pickManual('principal')}
        >
          <b>Principal</b>
          <small>{s.model}</small>
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={routingMode === 'manuel' && active === 'secours'}
          disabled={!hasAlt}
          title={hasAlt ? undefined : 'Renseigne un modèle de secours dans Réglages'}
          onClick={() => pickManual('secours')}
        >
          <b>Secours</b>
          <small>{hasAlt ? s.modelSecours : 'non renseigné'}</small>
        </button>
      </div>
      <button
        type="button"
        className="btn ghost"
        style={{ padding: '4px 10px', fontSize: 12 }}
        aria-expanded={showJournal}
        onClick={() => setShowJournal((v) => !v)}
      >
        {showJournal ? 'Masquer appels' : 'Journal Gemini'}
      </button>

      {showJournal && (
        <div
          className="gemini-journal-drawer"
          style={{
            width: '100%',
            marginTop: 8,
            padding: 12,
            borderRadius: 12,
            background: 'var(--bg-elevated, var(--surface))',
            border: '1px solid var(--border, rgba(128,128,128,0.22))',
            fontSize: 12.5,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <b>Derniers appels Gemini ({journal.length})</b>
            <button
              type="button"
              className="btn ghost"
              style={{ padding: '2px 8px', fontSize: 11.5 }}
              onClick={() => { clearJournal(); setJournal([]); }}
            >
              Vider
            </button>
          </div>
          {!compact && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 6, marginBottom: 10 }}>
              {GEMINI_TASK_LIST.slice(0, 4).map((t) => {
                const r = resolveModelsForTask(t.id, s);
                return (
                  <div key={t.id} style={{ padding: '6px 8px', borderRadius: 8, background: 'rgba(128,128,128,0.08)' }}>
                    <div style={{ fontWeight: 600 }}>{t.shortLabel}</div>
                    <div className="muted" style={{ fontSize: 11.5 }}>{r.primary}</div>
                  </div>
                );
              })}
            </div>
          )}
          {journal.length === 0 ? (
            <div className="muted">Aucun appel enregistré pour l’instant.</div>
          ) : (
            <div style={{ display: 'grid', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
              {journal.map((ev, idx) => (
                <div
                  key={`${ev.t}-${idx}`}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'auto 1fr auto',
                    gap: '2px 10px',
                    padding: '6px 8px',
                    borderRadius: 8,
                    background: ev.outcome === 'ok' ? 'rgba(52, 199, 89, 0.08)' : 'rgba(255, 59, 48, 0.08)',
                  }}
                >
                  <span style={{ fontWeight: 600 }}>{OUTCOME_LABEL[ev.outcome]}</span>
                  <span>
                    <b>{ev.taskLabel || ev.task || 'Appel Gemini'}</b> · {ev.model}
                    {ev.ms !== undefined ? ` · ${(ev.ms / 1000).toFixed(1)} s` : ''}
                  </span>
                  <span className="muted">{new Date(ev.t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
                  {(ev.reason || ev.message) && (
                    <span className="muted" style={{ gridColumn: '1 / -1', fontSize: 11.5 }}>
                      {ev.reason ? `${ev.reason} ` : ''}{ev.message ? `— ${ev.message}` : ''}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
