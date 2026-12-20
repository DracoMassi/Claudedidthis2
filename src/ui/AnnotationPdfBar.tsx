import { useEffect, useState } from 'react';
import {
  getSettings,
  saveSettings,
  type CoursPdfAnnotationMode,
  type CoursPdfPaper,
} from '../lib/storage/settings';

/**
 * Sélecteur rapide du format PDF pour Wellnote (Standard, Cornell 35%, Espaces preuves/exos, Double)
 * avec papier discret et bascule « Entraînement vierge » / « Corrigé complet ».
 */
export default function AnnotationPdfBar() {
  const [s, setS] = useState(getSettings());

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

  return (
    <div
      className="annotation-pdf-bar"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 8,
        padding: '8px 10px',
        margin: '8px 0',
        borderRadius: 12,
        background: 'rgba(128,128,128,0.07)',
        fontSize: 12.5,
      }}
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
  );
}
