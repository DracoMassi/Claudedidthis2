import { useEffect, useState } from 'react';
import {
  getSettings,
  saveSettings,
  type CoursPdfAnnotationMode,
  type CoursPdfPaper,
} from '../lib/storage/settings';
import { GearSix } from './icons';

const MODE_LABELS: Record<CoursPdfAnnotationMode, string> = {
  standard: 'Standard',
  cornell: 'Marge 35%',
  espaces: 'Espaces',
  double: 'Double',
};

const PAPER_LABELS: Record<CoursPdfPaper, string> = {
  blanc: 'Blanc',
  pointille: 'Pointillé',
  quadrille: 'Quadrillé',
};

/**
 * Sélecteur rapide du format PDF pour Wellnote (Standard, Cornell 35%, Espaces preuves/exos, Double)
 * replié par défaut sous un bouton engrenage compact pour laisser la priorité au cours.
 */
export default function AnnotationPdfBar({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const [s, setS] = useState(getSettings());
  const [open, setOpen] = useState(defaultOpen);

  useEffect(() => {
    const sync = () => setS(getSettings());
    window.addEventListener('sequentia-settings-changed', sync);
    return () => window.removeEventListener('sequentia-settings-changed', sync);
  }, []);

  const mode: CoursPdfAnnotationMode = s.coursPdfAnnotationMode ?? 'standard';
  const paper: CoursPdfPaper = s.coursPdfPaper ?? 'blanc';
  const maskPrint = Boolean(s.coursPdfMaskMode);

  const update = (patch: Partial<typeof s>) => {
    saveSettings(patch);
    setS(getSettings());
    window.dispatchEvent(new Event('sequentia-settings-changed'));
  };

  const summary = `PDF Wellnote · ${MODE_LABELS[mode]} · ${PAPER_LABELS[paper]}${maskPrint ? ' · Vierge' : ''}`;

  return (
    <div className="annotation-pdf-fold">
      {!defaultOpen && (
        <button
          type="button"
          className={`annotation-pdf-toggle annotation-pdf-gear${open ? ' is-open' : ''}`}
          aria-expanded={open}
          aria-label={summary}
          title={summary}
          onClick={() => setOpen((v) => !v)}
        >
          <GearSix weight={open ? 'fill' : 'regular'} size={16} aria-hidden="true" />
        </button>
      )}
      {open && (
        <div
          className="annotation-pdf-bar"
          role="group"
          aria-label="Réglages rapides PDF Wellnote"
        >
          <span className="muted" style={{ fontWeight: 600 }}>PDF Wellnote</span>
          <div className="segmented" role="group" aria-label="Mise en page d’annotation">
            {([
              ['standard', 'Standard'],
              ['cornell', 'Marge 35%'],
              ['espaces', 'Espaces'],
              ['double', 'Double'],
            ] as [CoursPdfAnnotationMode, string][]).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={mode === id}
                onClick={() => update({ coursPdfAnnotationMode: id })}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="segmented" role="group" aria-label="Fond papier">
            {([
              ['blanc', 'Blanc'],
              ['pointille', 'Pointillé'],
              ['quadrille', 'Quadrillé'],
            ] as [CoursPdfPaper, string][]).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={paper === id}
                onClick={() => update({ coursPdfPaper: id })}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn ghost"
            style={{ padding: '4px 10px', fontSize: 12 }}
            aria-pressed={maskPrint}
            onClick={() => update({ coursPdfMaskMode: !maskPrint })}
            title="Exporter en version vierge (preuves/corrigés remplacés par des espaces à rédiger)"
          >
            {maskPrint ? 'Entraînement vierge' : 'Corrigé complet'}
          </button>
        </div>
      )}
    </div>
  );
}
