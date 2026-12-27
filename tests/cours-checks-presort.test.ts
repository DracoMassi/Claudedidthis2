import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { checkCoursIntegrity, checkMarkdown } from '../src/lib/cours/checks';
import { classifyPageText, filterPdfPages } from '../src/lib/cours/chunk';
import { estimateCoursImport, formatDurationCompact, formatImportEstimate } from '../src/lib/cours/estimate';

describe('Pré-tri PDF (#11), estimation (#2) et contrôles intégrité / hors-BO (#13, #17)', () => {
  it('classifie correctement une page vide, un sommaire et une page de cours', () => {
    expect(classifyPageText('   ')).toBe('empty_text');
    expect(classifyPageText('12')).toBe('empty_text');
    expect(
      classifyPageText(
        'Sommaire\nChapitre 1 : Suites ........ 3\nChapitre 2 : Séries ........ 14\nChapitre 3 : Intégration .... 28',
      ),
    ).toBe('summary');
    expect(
      classifyPageText('Théorème de Rolle : soit f continue sur [a, b] et dérivable sur ]a, b[ telle que f(a)=f(b).'),
    ).toBe('content');
  });

  it('filterPdfPages ne conserve que les pages 1-indexées demandées', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([200, 200]);
    doc.addPage([200, 200]);
    doc.addPage([200, 200]);
    const raw = await doc.save();
    const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;

    const filtered = await filterPdfPages(buf, [1, 3]);
    expect(filtered.droppedCount).toBe(1);
    const reloaded = await PDFDocument.load(filtered.data);
    expect(reloaded.getPageCount()).toBe(2);
  });

  it('estime les appels, la durée, le modèle rapide et l’alerte de quota jour', () => {
    expect(formatDurationCompact(45)).toBe('45 s');
    expect(formatDurationCompact(125)).toBe('2 min 05');

    const est = estimateCoursImport({
      pendingLots: 3,
      autoAudit: true,
      ocrModel: 'gemini-3.5-flash-lite',
      remainingDayQuota: 2,
      avgMsPerLot: 10_000,
    });
    expect(est.estimatedCalls).toBe(4);
    expect(est.liteModelActive).toBe(true);
    expect(est.exceedsDailyQuota).toBe(true);
    expect(est.minSeconds).toBeLessThanOrEqual(est.maxSeconds);

    const text = formatImportEstimate(est);
    expect(text).toContain('~4 appels');
    expect(text).toContain('gemini-3.5-flash-lite (rapide)');
    expect(text).toContain('quota jour juste (2 restants)');
  });

  it('détecte les démonstrations orphelines, les exercices sans corrigé et les renvois cassés', () => {
    const md = [
      '# Chapitre 1 : Suites',
      '',
      '## Introduction',
      '',
      '> **Démonstration.** Preuve isolée sans théorème avant.',
      '',
      '## Exercice 1 — Convergence',
      'Montrer que la suite converge.',
      '> **Corrigé.** Par encadrement.',
      '',
      '## Exercice 2 — Divergence',
      'Montrer que la suite diverge. Voir l’exercice 9.',
      '',
      '> **Théorème 1.** Toute suite croissante majorée converge.',
      '> **Démonstration.** Soit L la borne supérieure.',
      'Voir le théorème 4.',
    ].join('\n');

    const issues = checkCoursIntegrity(md);
    expect(issues.some((p) => p.message.includes('Démonstration orpheline'))).toBe(true);
    expect(issues.some((p) => p.message.includes('Ex. 2') && p.message.includes('sans corrigé'))).toBe(true);
    expect(issues.some((p) => p.message.includes('l’exercice 9'))).toBe(true);
    expect(issues.some((p) => p.message.includes('le théorème 4'))).toBe(true);
    // La démonstration du Théorème 1 ne doit pas être signalée comme orpheline
    expect(issues.filter((p) => p.message.includes('Démonstration orpheline'))).toHaveLength(1);
  });

  it('signale un terme hors-BO uniquement hors contexte « hors programme »', () => {
    const mdFlagged = [
      '# Ensembles et applications',
      'En logique, nous démontrons le théorème de Cantor-Bernstein pour comparer les cardinaux infinis.',
    ].join('\n');
    const flagged = checkMarkdown(mdFlagged, { matiere: 'maths', niveau: 'mpsi' });
    expect(flagged.some((p) => p.message.includes('Cantor-Bernstein') && p.message.includes('hors-programme'))).toBe(true);

    const mdAllowed = [
      '# Ensembles et applications',
      'Remarque hors programme : le théorème de Cantor-Bernstein permet de comparer les cardinaux infinis.',
    ].join('\n');
    const allowed = checkMarkdown(mdAllowed, { matiere: 'maths', niveau: 'mpsi' });
    expect(allowed.some((p) => p.message.includes('Cantor-Bernstein'))).toBe(false);
  });
});
