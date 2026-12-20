import { useEffect, useState } from 'react';
import {
  acceptPendingCandidate,
  dismissPendingCandidate,
  loadGlossary,
  loadPendingCandidates,
  removeGlossaryEntry,
  upsertGlossaryEntry,
  type AbbreviationCandidate,
} from '../lib/cours/abbreviations';
import type { GlossaryEntry } from '../lib/gemini/router';

/**
 * Bandeau de validation des abréviations proposées par Gemini au fil des scans,
 * et gestion complète du lexique personnel en mode `showFullGlossary`.
 */
export default function AbbreviationBanner({ showFullGlossary = false }: { showFullGlossary?: boolean }) {
  const [pending, setPending] = useState<AbbreviationCandidate[]>(() => loadPendingCandidates());
  const [glossary, setGlossary] = useState<GlossaryEntry[]>(() => loadGlossary());
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [newAbbr, setNewAbbr] = useState('');
  const [newExpansion, setNewExpansion] = useState('');

  useEffect(() => {
    const sync = () => {
      setPending(loadPendingCandidates());
      setGlossary(loadGlossary());
    };
    window.addEventListener('sequentia-abbr-changed', sync);
    window.addEventListener('sequentia-settings-changed', sync);
    return () => {
      window.removeEventListener('sequentia-abbr-changed', sync);
      window.removeEventListener('sequentia-settings-changed', sync);
    };
  }, []);

  if (!showFullGlossary && pending.length === 0) return null;

  const addManual = () => {
    if (!newAbbr.trim() || !newExpansion.trim()) return;
    setGlossary(upsertGlossaryEntry({ abbr: newAbbr, expansion: newExpansion, source: 'user' }));
    setNewAbbr('');
    setNewExpansion('');
  };

  return (
    <div
      className="card"
      style={{
        padding: 14,
        marginBottom: 14,
        display: 'grid',
        gap: 10,
        borderRadius: 16,
      }}
    >
      {pending.length > 0 && (
        <div style={{ display: 'grid', gap: 8 }}>
          <div style={{ fontWeight: 600, fontSize: 13.5 }}>
            Abréviations repérées par Gemini ({pending.length}) — valide ou corrige pour les prochains scans
          </div>
          {pending.map((c) => (
            <div
              key={c.abbr}
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 8,
                padding: '8px 10px',
                borderRadius: 10,
                background: 'rgba(128,128,128,0.08)',
              }}
            >
              <code style={{ fontWeight: 700, padding: '2px 6px', borderRadius: 6, background: 'rgba(128,128,128,0.14)' }}>
                {c.abbr}
              </code>
              <span className="muted">→</span>
              <input
                type="text"
                className="field-input"
                aria-label={`Signification de ${c.abbr}`}
                style={{ flex: '1 1 180px', padding: '5px 9px', borderRadius: 8 }}
                value={edits[c.abbr] ?? c.guess}
                onChange={(e) => setEdits((prev) => ({ ...prev, [c.abbr]: e.target.value }))}
              />
              {c.context && (
                <span className="muted" style={{ fontSize: 11.5, flexBasis: '100%' }}>
                  Extrait : « {c.context} »
                </span>
              )}
              <button
                type="button"
                className="btn"
                style={{ padding: '5px 10px', fontSize: 12.5 }}
                onClick={() => acceptPendingCandidate(c, edits[c.abbr] ?? c.guess)}
              >
                Ajouter au lexique
              </button>
              <button
                type="button"
                className="btn ghost"
                style={{ padding: '5px 10px', fontSize: 12.5 }}
                onClick={() => dismissPendingCandidate(c.abbr)}
              >
                Ignorer
              </button>
            </div>
          ))}
        </div>
      )}

      {showFullGlossary && (
        <div style={{ display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <input
              type="text"
              placeholder="Abréviation (ex. evn)"
              value={newAbbr}
              onChange={(e) => setNewAbbr(e.target.value)}
              style={{ flex: '0 1 160px', padding: '7px 10px', borderRadius: 10, border: '1px solid rgba(128,128,128,0.28)' }}
            />
            <input
              type="text"
              placeholder="Forme complète (ex. espace vectoriel normé)"
              value={newExpansion}
              onChange={(e) => setNewExpansion(e.target.value)}
              style={{ flex: '1 1 220px', padding: '7px 10px', borderRadius: 10, border: '1px solid rgba(128,128,128,0.28)' }}
            />
            <button type="button" className="btn" onClick={addManual}>
              Ajouter
            </button>
          </div>
          {glossary.length === 0 ? (
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Aucune abréviation enregistrée pour l’instant. Gemini proposera celles qu’il détecte pendant tes scans.
            </p>
          ) : (
            <div style={{ display: 'grid', gap: 6 }}>
              {glossary.map((e) => (
                <div
                  key={e.abbr}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '6px 10px',
                    borderRadius: 10,
                    background: 'rgba(128,128,128,0.06)',
                    fontSize: 13,
                  }}
                >
                  <code style={{ fontWeight: 700 }}>{e.abbr}</code>
                  <span className="muted">→</span>
                  <span style={{ flex: 1 }}>{e.expansion}</span>
                  <button
                    type="button"
                    className="btn ghost"
                    style={{ padding: '2px 8px', fontSize: 11.5 }}
                    onClick={() => setGlossary(removeGlossaryEntry(e.abbr))}
                  >
                    Retirer
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
