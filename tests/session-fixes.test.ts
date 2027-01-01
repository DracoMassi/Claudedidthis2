import { describe, expect, it } from 'vitest';
import { updateFigureInMarkdown } from '../src/lib/cours/figureBlocks';
import { applyTombstonesToDecks, mergeDeckLists, type CloudDeckDoc, type CloudTombstoneDoc } from '../src/lib/firebase/sync';
import { createEmptyCard, createEmptyDeck, formatSrsInterval, getDueFlashcards, scheduleFlashcard } from '../src/lib/flashcards/deck';
import { titleHasFormula } from '../src/lib/render/titleFit';

describe('titleHasFormula', () => {
  it('accepts clean French chapter titles', () => {
    expect(titleHasFormula('Espaces vectoriels normés')).toBeNull();
    expect(titleHasFormula('Théorème de Bolzano-Weierstrass')).toBeNull();
    expect(titleHasFormula('Cinématique du point : repères')).toBeNull();
  });

  it('rejects dollar math, LaTeX commands, subscripts, and superscripts', () => {
    expect(titleHasFormula('Calcul de $e^x$')).not.toBeNull();
    expect(titleHasFormula('Équation \\frac{a}{b}')).not.toBeNull();
    expect(titleHasFormula('Champ \\vec{E}')).not.toBeNull();
    expect(titleHasFormula('Suite u_n')).not.toBeNull();
    expect(titleHasFormula('Polynôme x^2')).not.toBeNull();
    expect(titleHasFormula('Formule \\(a+b\\)')).not.toBeNull();
  });
});

describe('updateFigureInMarkdown normalized SVG matching', () => {
  const sampleMd = [
    '# Circuit RC',
    '',
    '```svg',
    '<svg viewBox="0 0 400 260" aria-label="Schéma du circuit RC série">',
    '  <rect x="10" y="10" width="80" height="40" />',
    '</svg>',
    '```',
  ].join('\n');

  it('updates standalone svg block even when label differs in accents or punctuation', () => {
    const replacement = '<svg viewBox="0 0 400 260" aria-label="Circuit RC"><circle cx="200" cy="130" r="40" /></svg>';
    const res = updateFigureInMarkdown(
      sampleMd,
      { rawKind: 'svg', desc: 'schema du circuit rc serie' },
      (prev) => ({ ...prev, active: 'svg', svg: replacement }),
    );
    expect(res.updated).toBe(true);
    expect(res.md).toContain('<circle cx="200" cy="130" r="40"');
    expect(res.md).not.toContain('<rect x="10" y="10" width="80" height="40" />');
  });

  it('falls back to updating the sole svg block if label changed after regeneration', () => {
    const replacement = '<svg viewBox="0 0 400 260"><path d="M0 0 L10 10" /></svg>';
    const res = updateFigureInMarkdown(
      sampleMd,
      { rawKind: 'svg', desc: 'Autre légende' },
      (prev) => ({ ...prev, active: 'svg', svg: replacement }),
    );
    expect(res.updated).toBe(true);
    expect(res.md).toContain('M0 0 L10 10');
  });
});

describe('Flashcards SM-2 scheduling', () => {
  it('schedules again, hard, good, easy progression accurately', () => {
    const now = 1_700_000_000_000;
    const base = createEmptyCard({ id: 'c1', recto: 'Q', verso: 'A' });

    const again = scheduleFlashcard(base, 'again', now);
    expect(again.srs?.reps).toBe(0);
    expect(again.srs?.lapses).toBe(1);
    expect(again.srs?.intervalDays).toBe(0);
    expect(again.srs?.dueAt).toBe(now + 10 * 60_000);

    const good1 = scheduleFlashcard(base, 'good', now);
    expect(good1.srs?.reps).toBe(1);
    expect(good1.srs?.intervalDays).toBe(1);

    const good2 = scheduleFlashcard(good1, 'good', now + 86_400_000);
    expect(good2.srs?.reps).toBe(2);
    expect(good2.srs?.intervalDays).toBe(3);

    const easy = scheduleFlashcard(good2, 'easy', now + 4 * 86_400_000);
    expect(easy.srs!.intervalDays).toBeGreaterThan(good2.srs!.intervalDays);
    expect(formatSrsInterval(0)).toBe('10 min');
    expect(formatSrsInterval(3)).toBe('3 j');
    expect(formatSrsInterval(14)).toBe('2 sem.');
  });

  it('filters due flashcards properly', () => {
    const now = 1_700_000_000_000;
    const dueCard = createEmptyCard({ id: 'c1', recto: 'Q1', verso: 'A1' });
    const futureCard = scheduleFlashcard(createEmptyCard({ id: 'c2', recto: 'Q2', verso: 'A2' }), 'easy', now);
    const deck = createEmptyDeck({ id: 'd1', title: 'Test', cards: [dueCard, futureCard] });
    expect(getDueFlashcards(deck, now).map((c) => c.id)).toEqual(['c1']);
  });
});

describe('Flashcard deck Firestore merge & tombstones', () => {
  it('applies tombstones and keeps newer local decks', () => {
    const oldDeck = createEmptyDeck({ id: 'd-old', title: 'Old', updatedAt: 100 });
    const freshDeck = createEmptyDeck({ id: 'd-fresh', title: 'Fresh', updatedAt: 500 });
    const tombstones: CloudTombstoneDoc[] = [
      { ownerId: 'u1', targetKind: 'deck', targetKey: 'd-old', clientDeletedAt: 200 },
      { ownerId: 'u1', targetKind: 'deck', targetKey: 'd-fresh', clientDeletedAt: 200 },
    ];
    const res = applyTombstonesToDecks([oldDeck, freshDeck], tombstones);
    expect(res.removedIds).toEqual(['d-old']);
    expect(res.kept.map((d) => d.id)).toEqual(['d-fresh']);
  });

  it('merges remote and local decks last-write-wins', () => {
    const localNewer = createEmptyDeck({ id: 'd1', title: 'Local newer', updatedAt: 300 });
    const localOlder = createEmptyDeck({ id: 'd2', title: 'Local older', updatedAt: 100 });
    const remoteOlderDoc: CloudDeckDoc = {
      ownerId: 'u1',
      deckId: 'd1',
      content: JSON.stringify(createEmptyDeck({ id: 'd1', title: 'Remote older', updatedAt: 200 })),
      clientUpdatedAt: 200,
    };
    const remoteNewerDoc: CloudDeckDoc = {
      ownerId: 'u1',
      deckId: 'd2',
      content: JSON.stringify(createEmptyDeck({ id: 'd2', title: 'Remote newer', updatedAt: 400 })),
      clientUpdatedAt: 400,
    };
    const res = mergeDeckLists([localNewer, localOlder], [remoteOlderDoc, remoteNewerDoc]);
    expect(res.toPush.map((d) => d.id)).toEqual(['d1']);
    expect(res.toPull.map((d) => d.id)).toEqual(['d2']);
    expect(res.merged.find((d) => d.id === 'd1')?.title).toBe('Local newer');
    expect(res.merged.find((d) => d.id === 'd2')?.title).toBe('Remote newer');
  });
});

describe('sanitizeSvg and SVG recovery', () => {
  it('converts LaTeX math functions, symbols, and double-escaped backslashes in <text>', async () => {
    const { sanitizeSvg } = await import('../src/lib/render/sanitizeSvg');
    const raw = '<svg viewBox="0 0 300 100"><text x="10" y="30">\\sin \\theta/2 \\approx \\lambda/a</text><text x="10" y="60">\\\\sin \\\\theta/2 \\\\sim 1,2 \\\\lambda/a</text><text x="10" y="90">$a$</text></svg>';
    const clean = sanitizeSvg(raw);
    expect(clean).toContain('sin θ/2 ≈ λ/a');
    expect(clean).toContain('sin θ/2 ∼ 1,2 λ/a');
    expect(clean).not.toContain('$a$');
    expect(clean).toContain('>a<');
  });

  it('repairs missing xmlns and bare ampersands / less-than inside <text>', async () => {
    const { sanitizeSvg } = await import('../src/lib/render/sanitizeSvg');
    const raw = '<svg viewBox="0 0 200 80"><text x="10" y="40">a < b & c</text></svg>';
    const clean = sanitizeSvg(raw);
    expect(clean).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(clean).toContain('a &lt; b &amp; c');
  });

  it('recovers orphan SVG fragment missing its opening <svg> tag', async () => {
    const { renderCodeFigure } = await import('../src/lib/cours/figureSvg');
    const fragment = '<line x1="70" y1="110" x2="210" y2="110" stroke="#DD0033"/><text x="115" y="130">$a$</text></svg>';
    const fig = renderCodeFigure('svg', fragment);
    expect(fig).not.toBeNull();
    expect(fig!.querySelector('svg')).not.toBeNull();
    expect(fig!.textContent).not.toContain('<line');
  });
});
