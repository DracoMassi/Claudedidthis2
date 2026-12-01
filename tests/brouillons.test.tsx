import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { draftFromJson } from '../src/lib/relire/importer';
import { openDb } from '../src/lib/storage/db';
import type { Fiche } from '../src/lib/types';
import Review from '../src/ui/Review';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const fiche: Fiche = {
  schema_version: '1.1', meta: { titre: 'Rolle', matiere: 'maths', niveau: 'mpsi', chapitre: 'C', statut: 'verifie' },
  pages: [{ blocks: [{ type: 'theoreme', nom: 'Rolle', enonce: 'Soit f continue.' }] }],
};

describe('JSON non validé : enregistrer, modifier, générer', () => {
  it('un JSON devient un brouillon, valide ou non, sans rien écrire sur GitHub', () => {
    const ok = draftFromJson(JSON.stringify(fiche), 1000);
    expect(ok.fiche?.meta.statut).toBe('a_verifier');
    expect(ok.id).toMatch(/^import-rolle-/);
    expect(Array.isArray(ok.problems)).toBe(true);
    const casse = draftFromJson('{"meta": ', 1000);
    expect(casse).toMatchObject({ fiche: null, raw: '{"meta": ' });
    expect(casse.problems[0].message).toContain('pas du JSON valide');
    expect(draftFromJson('[{"type":"piege"}]').problems[0].message).toContain("pas une fiche");
  });

  describe('Relire', () => {
    let host: HTMLDivElement;
    let root: Root;
    beforeEach(() => { vi.useFakeTimers(); host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
    afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });

    it('les modifications d\'un brouillon sont enregistrées toutes seules, et « Utiliser dans Générer » envoie la fiche', async () => {
      const db = await openDb();
      const draft = draftFromJson(JSON.stringify(fiche), 1000);
      await db.putDraft(draft);
      const onDraftChange = vi.fn();
      const onGenerateFrom = vi.fn();
      await act(async () => { root.render(<Review repo={null} db={db} draft={draft} path={null} onDraftChange={onDraftChange} onGenerateFrom={onGenerateFrom} />); });
      const ta = [...host.querySelectorAll('textarea')].find((t) => t.value === 'Soit f continue.')!;
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      await act(async () => { setter.call(ta, 'Soit f continue sur [a, b].'); ta.dispatchEvent(new Event('input', { bubbles: true })); });
      expect(onDraftChange).not.toHaveBeenCalled();
      await act(async () => { await vi.advanceTimersByTimeAsync(800); });
      const stocke = await db.getDraft(draft.id);
      expect(JSON.stringify(stocke?.fiche)).toContain('Soit f continue sur [a, b].');
      expect(onDraftChange).toHaveBeenCalledTimes(1);
      expect(host.textContent).toContain('Brouillon enregistré sur cet appareil');
      const bouton = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Utiliser dans Générer')!;
      await act(async () => { bouton.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      expect(onGenerateFrom).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(onGenerateFrom.mock.calls[0][0])).toContain('Soit f continue sur [a, b].');
    });
  });
});
