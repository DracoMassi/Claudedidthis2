// @vitest-environment jsdom
import { describe, expect, it, beforeEach } from 'vitest';
import type { FigureActionPayload } from '../src/lib/cours/figureBlocks';
import { buildFigureEl } from '../src/lib/cours/figureSvg';
import {
  addSvgFeedback,
  buildSvgLibraryPromptHint,
  formatSvgLibraryPromptHint,
  loadSvgLibrary,
  recordSvgFeedback,
  removeSvgLibraryEntry,
  selectRelevantSvgExamples,
  SVG_LIBRARY_STORAGE_KEY,
  type SvgLibraryEntry,
} from '../src/lib/cours/svgLibrary';

describe('svgLibrary (apprentissage IA par retours)', () => {
  beforeEach(() => {
    localStorage.removeItem(SVG_LIBRARY_STORAGE_KEY);
  });

  it('fusionne les retours identiques, incrémente count et cumule les défauts QA', () => {
    let entries: SvgLibraryEntry[] = [];
    entries = recordSvgFeedback(entries, {
      kind: 'rejected',
      label: 'Maille CFC',
      discipline: 'physique',
      reason: 'Perspective / géométrie',
      issues: ['LaTeX brut dans <text>'],
      now: 1000,
    });
    entries = recordSvgFeedback(entries, {
      kind: 'rejected',
      label: 'maille cfc!',
      discipline: 'physique',
      reason: 'Texte coupé / chevauché',
      issues: ['LaTeX brut dans <text>', 'Identifiants SVG dupliqués'],
      now: 2000,
    });

    expect(entries).toHaveLength(1);
    expect(entries[0].count).toBe(2);
    expect(entries[0].reason).toBe('Texte coupé / chevauché');
    expect(entries[0].issues).toEqual([
      'LaTeX brut dans <text>',
      'Identifiants SVG dupliqués',
    ]);
  });

  it('classe les exemples validés et les refus pertinents pour le prompt', () => {
    let entries: SvgLibraryEntry[] = [];
    entries = recordSvgFeedback(entries, {
      kind: 'approved',
      label: 'Maille cubique CsCl',
      discipline: 'physique',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 300"><rect x="10" y="10" width="80" height="80"/></svg>',
      now: 100,
    });
    entries = recordSvgFeedback(entries, {
      kind: 'approved',
      label: 'Diagramme E-pH du fer',
      discipline: 'chimie',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 300"><line x1="10" y1="10" x2="100" y2="100"/></svg>',
      now: 110,
    });
    entries = recordSvgFeedback(entries, {
      kind: 'rejected',
      label: 'Maille NaCl',
      discipline: 'physique',
      reason: 'Couleurs incohérentes',
      issues: ['Pictogramme / emoji parasite'],
      now: 120,
    });

    const picked = selectRelevantSvgExamples(entries, {
      description: 'Maille cristalline CFC',
      discipline: 'physique',
      maxApproved: 1,
      maxRejected: 2,
    });
    expect(picked.approved.map((e) => e.label)).toEqual(['Maille cubique CsCl']);
    expect(picked.rejected.map((e) => e.label)).toEqual(['Maille NaCl']);

    const hint = formatSvgLibraryPromptHint(entries, {
      description: 'Maille cristalline CFC',
      discipline: 'physique',
    });
    expect(hint).toContain('BIBLIOTHÈQUE PERSONNELLE');
    expect(hint).toContain('Couleurs incohérentes');
    expect(hint).toContain('Maille cubique CsCl');
    expect(hint).toContain('```svg');
  });

  it('persiste via localStorage, génère le hint et supprime proprement une entrée', () => {
    addSvgFeedback({
      kind: 'rejected',
      label: 'Site octaédrique',
      discipline: 'physique',
      reason: 'Points parasites sur les sommets',
    });
    const loaded = loadSvgLibrary();
    expect(loaded).toHaveLength(1);
    expect(buildSvgLibraryPromptHint({ description: 'Site T', discipline: 'physique' })).toContain(
      'Points parasites sur les sommets',
    );
    const afterRemove = removeSvgLibraryEntry(loaded, loaded[0].id);
    expect(afterRemove).toHaveLength(0);
  });

  it('expose les boutons Garder / Refuser et le panneau de motifs dans buildFigureEl', () => {
    const events: FigureActionPayload[] = [];
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 160" aria-label="Maille CFC"><rect x="40" y="40" width="100" height="100" fill="none" stroke="#1E293B"/></svg>';
    const fig = buildFigureEl(svg, 'Maille CFC', {
      rawKind: 'svg',
      desc: 'Maille CFC',
      ctx: {
        interactive: true,
        hasSource: false,
        onFigureAction: (a) => events.push(a),
      },
    });

    const approveBtn = fig.querySelector<HTMLButtonElement>('.md-figure-approve-btn');
    const rejectBtn = fig.querySelector<HTMLButtonElement>('.md-figure-reject-btn');
    expect(approveBtn).not.toBeNull();
    expect(rejectBtn).not.toBeNull();

    approveBtn!.click();
    expect(events[0]).toMatchObject({ kind: 'feedback', verdict: 'approved', desc: 'Maille CFC' });
    expect(approveBtn!.textContent).toBe('Validé ✓');

    rejectBtn!.click();
    const panel = fig.querySelector('.md-figure-feedback-panel');
    expect(panel).not.toBeNull();

    const chip = [...panel!.querySelectorAll<HTMLButtonElement>('.md-figure-feedback-chip')].find((c) =>
      c.textContent?.includes('Perspective'),
    );
    chip!.click();

    const input = panel!.querySelector<HTMLInputElement>('.md-figure-feedback-input')!;
    input.value = 'Décalage arrière incohérent';

    const sendRegen = [...panel!.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes('Refuser et régénérer'),
    );
    sendRegen!.click();

    expect(events[1]).toMatchObject({
      kind: 'feedback',
      verdict: 'rejected',
      regenerate: true,
      reason: 'Perspective / géométrie · Décalage arrière incohérent',
    });
    expect(fig.querySelector('.md-figure-feedback-panel')).toBeNull();
  });
});
