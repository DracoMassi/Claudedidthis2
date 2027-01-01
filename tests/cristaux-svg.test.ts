// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { inspectSvgGeometry } from '../src/lib/cours/figureQuality';
import { extractCoursTitle } from '../src/lib/cours/preview';
import { sanitizeSvg } from '../src/lib/render/sanitizeSvg';

describe('Cristaux SVG hardening & chapitre title', () => {
  it('prioritise chapitre du frontmatter sur le premier # H1 dans extractCoursTitle', () => {
    const md = [
      '---',
      'matiere: physique',
      'niveau: mpsi',
      'chapitre: Cristaux',
      'source: Cristaux.pdf (p. 1-10)',
      'statut: verifie',
      '---',
      '$\\text{CM}_3\\text{ Cristallographie}$',
      '',
      "# I. L'État Solide",
    ].join('\n');
    expect(extractCoursTitle(md, 'fallback')).toBe('Cristaux');
    expect(extractCoursTitle('# Titre seul\n\nTexte', 'fallback')).toBe('Titre seul');
    expect(extractCoursTitle('Paragraphe sans titre', 'fallback')).toBe('fallback');
  });

  it('préfixe les id SVG de façon unique entre schémas et déterministe pour un même schéma', () => {
    const svgDiffraction = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 120">
      <defs><marker id="arrow" viewBox="0 0 10 10"><path d="M 0 1 L 10 5 L 0 9 z" fill="#DD0033"/></marker></defs>
      <line x1="10" y1="60" x2="100" y2="60" stroke="#DD0033" marker-end="url(#arrow)"/>
    </svg>`;
    const svgNaCl = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 120">
      <defs><marker id="arrow" viewBox="0 0 10 10"><path d="M 0 1 L 10 5 L 0 9 z" fill="#1E293B"/></marker></defs>
      <line x1="10" y1="20" x2="10" y2="100" stroke="#1E293B" marker-start="url(#arrow)" marker-end="url(#arrow)"/>
    </svg>`;

    const a1 = sanitizeSvg(svgDiffraction);
    const a2 = sanitizeSvg(svgDiffraction);
    const b = sanitizeSvg(svgNaCl);

    expect(a1).toBe(a2);
    // Idempotence : re-sanitizer ne re-préfixe pas
    expect(sanitizeSvg(a1)).toBe(a1);

    const idA = /id="([^"]+)"/.exec(a1)?.[1];
    const idB = /id="([^"]+)"/.exec(b)?.[1];
    expect(idA).toBeTruthy();
    expect(idB).toBeTruthy();
    expect(idA).not.toBe('arrow');
    expect(idB).not.toBe('arrow');
    expect(idA).not.toBe(idB);
    expect(a1).toContain(`marker-end="url(#${idA})"`);
    expect(b).toContain(`marker-start="url(#${idB})"`);
    expect(b).toContain(`marker-end="url(#${idB})"`);
  });

  it('convertit les entités HTML (&sim;) et les exposants +/- sans accolades en Unicode dans Cristaux', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 200">
      <text x="20" y="40">&#955; &sim; 683 nm</text>
      <text x="20" y="80">$\\mathrm{Cl}^- (0;0;0)$</text>
      <text x="20" y="120">$\\mathrm{Na}^+ (\\frac{1}{2};0;0)$</text>
      <text x="20" y="160">$\\frac{a}{2}$</text>
    </svg>`;
    const clean = sanitizeSvg(svg);
    expect(clean).not.toContain('&sim;');
    expect(clean).not.toContain('&amp;sim;');
    expect(clean).toContain('λ ∼ 683 nm');
    expect(clean).toContain('Cl⁻ (0;0;0)');
    expect(clean).toContain('Na⁺ (1/2;0;0)');
    expect(clean).toContain('a/2');
  });

  it('détecte les smileys/emojis, le LaTeX brut et les identifiants dupliqués dans inspectSvgGeometry', () => {
    const bad = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 200">
      <defs>
        <marker id="arr"><path d="M0 0 L10 5 L0 10 z"/></marker>
        <marker id="arr"><path d="M0 0 L10 5 L0 10 z"/></marker>
      </defs>
      <rect x="20" y="20" width="80" height="40"/>
      <line x1="100" y1="40" x2="200" y2="40"/>
      <line x1="100" y1="60" x2="200" y2="60"/>
      <circle cx="260" cy="60" r="10"/>
      <text x="40" y="100">&#9786;</text>
      <text x="120" y="140">$\\mathrm{Na}^+ (\\frac{1}{2};0;0)$</text>
    </svg>`;
    const report = inspectSvgGeometry(bad);
    expect(report.ok).toBe(false);
    expect(report.duplicateIds).toEqual(['arr']);
    expect(report.artifacts?.length).toBeGreaterThan(0);
    expect(report.rawLatex?.length).toBeGreaterThan(0);
  });
});
