import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  formatProgramContext,
  getProgrammeForNiveau,
  getProgrammeLabel,
  isProgramNiveau,
  matchProgramEntries,
  type ProgramEntry,
} from '../lib/generate/programmes';
import {
  CATEGORY_LABELS,
  deleteReferenceDoc,
  extractReferenceSlice,
  importReferenceFile,
  loadReferenceDocs,
  suggestReferenceRange,
  type ReferenceCategory,
  type ReferenceDocRecord,
} from '../lib/generate/referenceDocs';
import type { Db } from '../lib/storage/db';
import DrivePickerPanel from './DrivePickerPanel';
import { SelectField } from './Field';
import type { ReferenceSelection } from './runGenerate';
import { useDriveAuth } from './useDriveAuth';

function formatDocSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} Mo`;
}

export type ResolvedProgramContext = {
  programEntries: ProgramEntry[];
  programme: string;
  referenceSelections: ReferenceSelection[];
  referenceLabels: string[];
  referenceSnippets: string[];
  referenceFiles: { mime: string; data: Uint8Array }[];
  compareMode: boolean;
};

export function useProgramAndRefs(o: {
  db: Db | null;
  matiere: string;
  niveau: string;
  query: string;
  onNotice?: (msg: string) => void;
}) {
  const { db, matiere, niveau, query, onNotice } = o;
  const [useProgram, setUseProgram] = useState(true);
  const [manualProgIds, setManualProgIds] = useState<string[] | null>(null);
  const [compareMode, setCompareMode] = useState(true);
  const [refDocs, setRefDocs] = useState<ReferenceDocRecord[]>([]);
  const [docCategory, setDocCategory] = useState<ReferenceCategory>('manuel');
  const [selectedDocs, setSelectedDocs] = useState<Record<string, { checked: boolean; fromPage: number; toPage: number }>>({});
  const [docBusy, setDocBusy] = useState(false);

  const refreshRefDocs = useCallback(async () => {
    if (!db) return;
    setRefDocs(await loadReferenceDocs(db));
  }, [db]);

  useEffect(() => {
    void refreshRefDocs();
  }, [refreshRefDocs]);

  const hasOfficialProg = isProgramNiveau(niveau);
  const availableProgramEntries = useMemo(
    () => (hasOfficialProg ? getProgrammeForNiveau(niveau).filter((p) => p.matiere === matiere) : []),
    [hasOfficialProg, matiere, niveau],
  );
  const autoProgramEntries = useMemo(
    () => matchProgramEntries(matiere, niveau, query, 3),
    [matiere, niveau, query],
  );
  const selectedProgramEntries: ProgramEntry[] = useMemo(() => {
    if (!useProgram || !hasOfficialProg) return [];
    if (manualProgIds === null) return autoProgramEntries;
    return availableProgramEntries.filter((e) => manualProgIds.includes(e.id));
  }, [useProgram, hasOfficialProg, manualProgIds, autoProgramEntries, availableProgramEntries]);

  const toggleProgramEntry = (id: string) => {
    const current = manualProgIds ?? autoProgramEntries.map((e) => e.id);
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    setManualProgIds(next);
  };

  const importRefDocuments = async (files: FileList | File[] | null) => {
    if (!files?.length || !db) return;
    setDocBusy(true);
    onNotice?.('');
    try {
      const added: ReferenceDocRecord[] = [];
      for (const file of [...files]) {
        const rec = await importReferenceFile(db, file, {
          category: docCategory,
          matiere,
          niveau,
        });
        added.push(rec);
      }
      const nextList = await loadReferenceDocs(db);
      setRefDocs(nextList);
      setSelectedDocs((prev) => {
        const next = { ...prev };
        for (const doc of added) {
          const range = suggestReferenceRange(doc, query);
          next[doc.id] = { checked: true, fromPage: range.fromPage, toPage: range.toPage };
        }
        return next;
      });
      onNotice?.(`${added.length} document${added.length > 1 ? 's' : ''} de référence ajouté${added.length > 1 ? 's' : ''}`);
    } catch (e) {
      onNotice?.((e as Error).message || 'Impossible d’importer ce document de référence.');
    } finally {
      setDocBusy(false);
    }
  };

  const toggleRefDoc = (doc: ReferenceDocRecord, checked: boolean) => {
    setSelectedDocs((prev) => {
      const existing = prev[doc.id];
      if (existing) return { ...prev, [doc.id]: { ...existing, checked } };
      const range = suggestReferenceRange(doc, query);
      return { ...prev, [doc.id]: { checked, fromPage: range.fromPage, toPage: range.toPage } };
    });
  };

  const updateDocRange = (doc: ReferenceDocRecord, patch: Partial<{ fromPage: number; toPage: number }>) => {
    setSelectedDocs((prev) => {
      const cur = prev[doc.id] ?? { checked: true, fromPage: 1, toPage: Math.min(doc.pageCount, 10) };
      const fromPage = Math.max(1, Math.min(doc.pageCount, patch.fromPage ?? cur.fromPage));
      const rawTo = Math.max(fromPage, Math.min(doc.pageCount, patch.toPage ?? cur.toPage));
      const toPage = Math.min(rawTo, fromPage + 15);
      return { ...prev, [doc.id]: { ...cur, fromPage, toPage } };
    });
  };

  const autoLocateDoc = (doc: ReferenceDocRecord) => {
    const range = suggestReferenceRange(doc, query);
    setSelectedDocs((prev) => ({
      ...prev,
      [doc.id]: { checked: true, fromPage: range.fromPage, toPage: range.toPage },
    }));
    onNotice?.(
      range.matchedKeywords > 0
        ? `Pages ciblées automatiquement pour « ${doc.title} » : p. ${range.fromPage}–${range.toPage}.`
        : `Aucun mot-clé exact indexé dans « ${doc.title} » : ajuste les pages p. ${range.fromPage}–${range.toPage} manuellement.`,
    );
  };

  const removeRefDoc = async (docId: string) => {
    if (!db) return;
    const next = await deleteReferenceDoc(db, docId);
    setRefDocs(next);
    setSelectedDocs((prev) => {
      const copy = { ...prev };
      delete copy[docId];
      return copy;
    });
  };

  const activeReferenceSelections: ReferenceSelection[] = useMemo(
    () =>
      refDocs
        .filter((d) => selectedDocs[d.id]?.checked)
        .map((d) => {
          const st = selectedDocs[d.id];
          return { docId: d.id, fromPage: st.fromPage, toPage: st.toPage };
        }),
    [refDocs, selectedDocs],
  );

  const resolveContext = useCallback(async (): Promise<ResolvedProgramContext> => {
    const programme = formatProgramContext(selectedProgramEntries);
    const referenceLabels: string[] = [];
    const referenceSnippets: string[] = [];
    const referenceFiles: { mime: string; data: Uint8Array }[] = [];

    for (const sel of activeReferenceSelections) {
      const doc = refDocs.find((d) => d.id === sel.docId);
      if (!doc) continue;
      const slice = await extractReferenceSlice(doc, sel.fromPage, sel.toPage);
      referenceLabels.push(slice.label);
      if (slice.textSnippet) referenceSnippets.push(`### ${slice.label}\n${slice.textSnippet}`);
      if (slice.file) referenceFiles.push(slice.file);
    }

    return {
      programEntries: selectedProgramEntries,
      programme,
      referenceSelections: activeReferenceSelections,
      referenceLabels,
      referenceSnippets,
      referenceFiles,
      compareMode: compareMode && (selectedProgramEntries.length > 0 || activeReferenceSelections.length > 0),
    };
  }, [selectedProgramEntries, activeReferenceSelections, refDocs, compareMode]);

  return {
    useProgram,
    setUseProgram,
    manualProgIds,
    setManualProgIds,
    compareMode,
    setCompareMode,
    refDocs,
    refreshRefDocs,
    docCategory,
    setDocCategory,
    selectedDocs,
    docBusy,
    availableProgramEntries,
    selectedProgramEntries,
    activeReferenceSelections,
    toggleProgramEntry,
    importRefDocuments,
    toggleRefDoc,
    updateDocRange,
    autoLocateDoc,
    removeRefDoc,
    resolveContext,
  };
}

export type ProgramAndRefsController = ReturnType<typeof useProgramAndRefs>;

export default function ProgramAndRefsPanel({
  ctrl,
  niveau,
  compareLabel = 'Croise tes extraits de cours avec les manuels et le BO : corrige les hypothèses manquantes, les unités et les notations.',
}: {
  ctrl: ProgramAndRefsController;
  niveau: string;
  compareLabel?: string;
}) {
  const [showDrive, setShowDrive] = useState(false);
  const drive = useDriveAuth();

  return (
    <div className="gen-based-box">
      {isProgramNiveau(niveau) ? (
        <div className="prog-box">
          <label className="check-row">
            <input
              type="checkbox"
              checked={ctrl.useProgram}
              onChange={(e) => ctrl.setUseProgram(e.target.checked)}
            />
            <span>
              <b>Inclure le programme officiel {getProgrammeLabel(niveau)} (BO CPGE)</b>
              <small className="muted" style={{ display: 'block' }}>
                {ctrl.availableProgramEntries.length > 0
                  ? `${ctrl.selectedProgramEntries.length} chapitre${ctrl.selectedProgramEntries.length > 1 ? 's' : ''} officiel${ctrl.selectedProgramEntries.length > 1 ? 's' : ''} injecté${ctrl.selectedProgramEntries.length > 1 ? 's' : ''} (exigibles + bornes hors-programme).`
                  : 'Aucun module pré-encodé pour cette matière : importe ton programme officiel PDF ci-dessous.'}
              </small>
            </span>
          </label>

          {ctrl.useProgram && ctrl.availableProgramEntries.length > 0 && (
            <details className="adv" style={{ marginTop: 8, paddingTop: 8 }}>
              <summary>
                Voir / ajuster les chapitres BO ciblés ({ctrl.selectedProgramEntries.map((e) => e.titre).join(' · ') || 'aucun'})
              </summary>
              <div className="toolbar" style={{ marginTop: 8, marginBottom: 8 }}>
                <button
                  type="button"
                  className="btn ghost expert-mini-btn"
                  onClick={() => ctrl.setManualProgIds(null)}
                >
                  Détection automatique
                </button>
              </div>
              <ul className="ref-doc-list">
                {ctrl.availableProgramEntries.map((entry) => {
                  const checked = ctrl.selectedProgramEntries.some((s) => s.id === entry.id);
                  return (
                    <li key={entry.id} className="ref-doc-row">
                      <label className="check-row" style={{ flex: '1 1 240px' }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => ctrl.toggleProgramEntry(entry.id)}
                        />
                        <span>
                          <b>{entry.titre}</b>
                          <small className="muted" style={{ display: 'block' }}>
                            Hors-programme : {entry.horsProgramme[0]}
                          </small>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </details>
          )}
        </div>
      ) : (
        <p className="muted" style={{ margin: '0 0 8px' }}>
          Les programmes officiels intégrés couvrent <b>MPSI, PCSI, MP et PSI</b>. Tu peux tout de même joindre un programme ou manuel PDF ci-dessous.
        </p>
      )}

      <div className="ref-upload-bar">
        <SelectField
          label="Type de document"
          value={ctrl.docCategory}
          onChange={(e) => ctrl.setDocCategory(e.target.value as ReferenceCategory)}
          fieldStyle={{ margin: 0, flex: '1 1 220px' }}
        >
          <option value="manuel">{CATEGORY_LABELS.manuel}</option>
          <option value="programme">{CATEGORY_LABELS.programme}</option>
          <option value="annales">{CATEGORY_LABELS.annales}</option>
        </SelectField>
        <label className="btn ghost" style={{ cursor: 'pointer' }}>
          {ctrl.docBusy ? 'Indexation…' : 'Ajouter un PDF / manuel'}
          <input
            type="file"
            multiple
            accept="application/pdf,.md,.tex,.txt"
            hidden
            disabled={ctrl.docBusy}
            onChange={(e) => { void ctrl.importRefDocuments(e.target.files); e.target.value = ''; }}
          />
        </label>
        <button type="button" className="btn ghost" disabled={ctrl.docBusy} onClick={() => setShowDrive((v) => !v)}>
          {showDrive ? 'Masquer Drive' : 'Depuis Google Drive'}
        </button>
      </div>

      {showDrive && (
        <DrivePickerPanel
          drive={drive}
          onImport={async (imported) => { await ctrl.importRefDocuments(imported); }}
          onClose={() => setShowDrive(false)}
        />
      )}

      {ctrl.refDocs.length > 0 && (
        <ul className="ref-doc-list">
          {ctrl.refDocs.map((doc) => {
            const st = ctrl.selectedDocs[doc.id] ?? { checked: false, fromPage: 1, toPage: Math.min(doc.pageCount, 10) };
            return (
              <li key={doc.id} className="ref-doc-row">
                <div className="ref-doc-head">
                  <label className="check-row" style={{ flex: '1 1 220px' }}>
                    <input
                      type="checkbox"
                      checked={st.checked}
                      onChange={(e) => ctrl.toggleRefDoc(doc, e.target.checked)}
                    />
                    <span>
                      <b>{doc.title}</b>
                      <small className="muted" style={{ display: 'block' }}>
                        {CATEGORY_LABELS[doc.category]} · {doc.pageCount} p. · {formatDocSize(doc.sizeBytes)}
                      </small>
                    </span>
                  </label>
                  <button
                    type="button"
                    className="btn ghost expert-mini-btn"
                    onClick={() => void ctrl.removeRefDoc(doc.id)}
                  >
                    Retirer
                  </button>
                </div>
                {st.checked && doc.mime === 'application/pdf' && (
                  <div className="ref-range-row">
                    <label>
                      <span>De p.</span>
                      <input
                        type="number"
                        min={1}
                        max={doc.pageCount}
                        value={st.fromPage}
                        onChange={(e) => ctrl.updateDocRange(doc, { fromPage: Number(e.target.value) })}
                      />
                    </label>
                    <label>
                      <span>À p.</span>
                      <input
                        type="number"
                        min={st.fromPage}
                        max={Math.min(doc.pageCount, st.fromPage + 15)}
                        value={st.toPage}
                        onChange={(e) => ctrl.updateDocRange(doc, { toPage: Number(e.target.value) })}
                      />
                    </label>
                    <button
                      type="button"
                      className="btn ghost expert-mini-btn"
                      onClick={() => ctrl.autoLocateDoc(doc)}
                    >
                      Trouver pages auto
                    </button>
                    <small className="muted">(max 16 p. envoyées)</small>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {(ctrl.selectedProgramEntries.length > 0 || ctrl.activeReferenceSelections.length > 0) && (
        <label className="check-row" style={{ marginTop: 10 }}>
          <input
            type="checkbox"
            checked={ctrl.compareMode}
            onChange={(e) => ctrl.setCompareMode(e.target.checked)}
          />
          <span>
            <b>Mode comparaison critique</b>
            <small className="muted" style={{ display: 'block' }}>{compareLabel}</small>
          </span>
        </label>
      )}
    </div>
  );
}
