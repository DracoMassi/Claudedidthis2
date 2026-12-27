import { describe, expect, it } from 'vitest';
import {
  createEmptyCard,
  createEmptyDeck,
  exportDeckToAnkiTsv,
  extractFlashcardsFromCours,
  extractFlashcardsFromFiche,
  formatAnkiMath,
  parseAnkiImportText,
  parseAnkiMathToMarkdown,
} from '../src/lib/flashcards/deck';
import { DEFAULT_NAV_ORDER, getSettings } from '../src/lib/storage/settings';
import type { Fiche } from '../src/lib/types';

describe('Onglet Flashcards & couplage Anki', () => {
  it('remplace Relire par Flashcards dans la navigation et migre les anciens réglages', () => {
    expect(DEFAULT_NAV_ORDER).toContain('Flashcards');
    expect(DEFAULT_NAV_ORDER).not.toContain('Relire');

    localStorage.setItem(
      'sequentia.settings',
      JSON.stringify({ uiLayout: { v: 4, navOrder: ['Générer', 'Relire', 'Cours', 'Bibliothèque', 'Khôlles & TD', 'Réglages'] } }),
    );
    const navOrder = getSettings().uiLayout.navOrder;
    expect(navOrder).toEqual(['Générer', 'Flashcards', 'Cours', 'Bibliothèque', 'Khôlles & TD', 'Réglages']);
  });

  it('convertit proprement les formules LaTeX entre Séquentia et MathJax Anki', () => {
    expect(formatAnkiMath('Soit $x \\in \\mathbb{R}$, $$\\sum_{k=1}^n k = \\frac{n(n+1)}{2}$$.')).toBe(
      'Soit \\(x \\in \\mathbb{R}\\), \\[\\sum_{k=1}^n k = \\frac{n(n+1)}{2}\\].',
    );
    expect(parseAnkiMathToMarkdown('Soit \\(x > 0\\) et \\[e^x > 1\\]')).toBe('Soit $x > 0$ et $$e^x > 1$$');
  });

  it('exporte puis réimporte un paquet Anki TSV en préservant contenu, formules et tags', () => {
    const deck = createEmptyDeck({
      title: 'Suites MPSI',
      matiere: 'maths',
      niveau: 'mpsi',
      tagPrefix: 'MPSI::Maths::Suites',
      cards: [
        createEmptyCard({
          recto: 'Théorème de convergence monotone',
          verso: 'Toute suite croissante majorée converge vers $\\sup u_n$.',
          kind: 'theoreme',
          tags: ['colles'],
        }),
      ],
    });

    const tsv = exportDeckToAnkiTsv(deck);
    expect(tsv).toContain('#separator:tab');
    expect(tsv).toContain('#html:true');
    expect(tsv).toContain('#deck:Suites MPSI');
    expect(tsv).toContain('#tags column:3');
    expect(tsv).toContain('\\(\\sup u_n\\)');
    expect(tsv).toContain('MPSI::Maths::Suites theoreme colles');

    const imported = parseAnkiImportText(tsv);
    expect(imported.detectedDeckTitle).toBe('Suites MPSI');
    expect(imported.cards).toHaveLength(1);
    expect(imported.cards[0].recto).toBe('Théorème de convergence monotone');
    expect(imported.cards[0].verso).toContain('$\\sup u_n$');
    expect(imported.cards[0].kind).toBe('theoreme');
    expect(imported.cards[0].tags).toContain('colles');
  });

  it('extrait des flashcards Recto/Verso depuis un cours Markdown (0 token)', () => {
    const md = [
      '# Arithmétique',
      '',
      '> **Définition (Divisibilité).** On dit que $a \\mid b$ s’il existe $k \\in \\mathbb{Z}$ tel que $b = ka$.',
      '',
      '> **Théorème (Bézout).** $a$ et $b$ sont premiers entre eux ssi $\\exists u, v \\in \\mathbb{Z}, au+bv=1$.',
      '> **Démonstration.** Considérer le sous-groupe $a\\mathbb{Z} + b\\mathbb{Z}$.',
      '',
      ':::masque Rappel : lemme d’Euclide',
      'Si $p$ premier divise $ab$, alors $p \\mid a$ ou $p \\mid b$.',
      ':::',
    ].join('\n');

    const cards = extractFlashcardsFromCours(md, { chapitre: 'Arithmétique' });
    expect(cards).toHaveLength(3);
    expect(cards[0].kind).toBe('definition');
    expect(cards[1].kind).toBe('theoreme');
    expect(cards[1].verso).toContain('sous-groupe');
    expect(cards[2].kind).toBe('question');
    expect(cards[2].recto).toContain('Euclide');
  });

  it('extrait des flashcards Recto/Verso depuis une Fiche JSON', () => {
    const fiche: Fiche = {
      schema_version: '1.2',
      meta: { titre: 'Rolle', matiere: 'maths', niveau: 'mpsi', chapitre: 'Dérivation', statut: 'verifie' },
      pages: [
        {
          blocks: [
            { type: 'question_cours', question: 'Énoncer Rolle.', reponse: 'Continue, dérivable, $f(a)=f(b)$.' },
            { type: 'contre_exemple', propriete: 'Continue ⇒ dérivable', exemple: '$|x|$ en $0$.' },
            { type: 'formulaire', titre: 'Dérivées', lignes: [{ label: 'ln(x)', latex: '1/x' }] },
          ],
        },
      ],
    };

    const cards = extractFlashcardsFromFiche(fiche);
    expect(cards).toHaveLength(3);
    expect(cards[0].kind).toBe('question');
    expect(cards[1].kind).toBe('piege');
    expect(cards[2].kind).toBe('formule');
    expect(cards[2].verso).toBe('$$1/x$$');
  });
});
