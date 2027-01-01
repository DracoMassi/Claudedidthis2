import { describe, expect, it } from 'vitest';
import {
  bodeSpecToSvg,
  blocSpecToSvg,
  computeBodeMargins,
  evalBode,
  liaisonSpecToSvg,
  parseBlocBlock,
  parseBodeBlock,
  parseLiaisonBlock,
  type LiaisonType,
} from '../src/lib/cours/siSvg';
import { renderCodeFigure } from '../src/lib/cours/figureSvg';

describe('SI SVG engines (Bode, Bloc, Liaisons)', () => {
  describe('Diagramme de Bode (```bode)', () => {
    it('parse JSON avec virgules finales et calcule exactement gain/phase d’un 1er ordre', () => {
      const spec = parseBodeBlock(`{
        "legende": "Filtre passe-bas du 1er ordre",
        "K": 10,
        "ordre1": [{ "tau": 0.1 },],
      }`);
      expect(spec).not.toBeNull();
      expect(spec?.legende).toBe('Filtre passe-bas du 1er ordre');

      // À ω → 0 : G = 20 dB, φ ≈ 0°
      const dc = evalBode(spec!, 1e-3);
      expect(dc.gainDb).toBeCloseTo(20, 2);
      expect(dc.phaseDeg).toBeCloseTo(0, 1);

      // À ω = 1/τ = 10 rad/s : G = 20 - 3,01 dB, φ = -45°
      const wc = evalBode(spec!, 10);
      expect(wc.gainDb).toBeCloseTo(20 - 20 * Math.log10(Math.SQRT2), 3);
      expect(wc.phaseDeg).toBeCloseTo(-45, 2);
    });

    it('gère un système du 2e ordre + intégrateur et calcule les marges', () => {
      const spec = parseBodeBlock(`{
        "legende": "Système bouclé",
        "K": 20,
        "alpha": 1,
        "ordre2": [{ "wn": 10, "xi": 0.3 }],
        "asymptotes": true,
        "marges": true
      }`);
      expect(spec).not.toBeNull();
      const margins = computeBodeMargins(spec!, 0.1, 1000);
      expect(margins.w0dB).toBeDefined();
      expect(margins.margePhaseDeg).toBeDefined();
      expect(margins.w180).toBeCloseTo(10, 0);
      expect(margins.margeGainDb).toBeDefined();

      const svg = bodeSpecToSvg(spec!);
      expect(svg).toContain('class="seq-bode"');
      expect(svg).toContain('viewBox="0 0 640 432"');
      expect(svg).toContain('Gain G (dB)');
      expect(svg).toContain('Phase φ (°)');
      expect(svg).toContain('Pulsation ω');
      expect(svg).toContain('Mφ');
      expect(svg).toContain('MG');
    });

    it('rend via renderCodeFigure pour le langage bode', () => {
      const el = renderCodeFigure('bode', '{ "legende": "Test Bode", "K": 1, "ordre1": [{ "tau": 1 }] }');
      expect(el).not.toBeNull();
      expect(el?.querySelector('svg.seq-bode')).not.toBeNull();
      expect(el?.textContent).toContain('Test Bode');
    });
  });

  describe('Schéma-bloc d’asservissement (```bloc)', () => {
    it('rend un schéma-bloc en boucle fermée à retour unitaire avec fraction empilée', () => {
      const spec = parseBlocBlock(`{
        "legende": "Asservissement de position",
        "entree": "θc(p)",
        "erreur": "ε(p)",
        "sortie": "θ(p)",
        "comparateur": "-",
        "directe": [
          { "nom": "Correcteur", "tf": "K" },
          { "nom": "Moteur", "tf": "1/(1+τp)" }
        ],
        "retour": "unitaire"
      }`);
      expect(spec).not.toBeNull();
      const svg = blocSpecToSvg(spec!);
      expect(svg).toContain('class="seq-bloc"');
      expect(svg).toContain('θc(p)');
      expect(svg).toContain('ε(p)');
      expect(svg).toContain('θ(p)');
      expect(svg).toContain('Correcteur');
      expect(svg).toContain('1+τp');
      expect(svg).toContain('sbk-frac');
      // Les ids de marqueurs sont préfixés (unicité quand plusieurs SVG coexistent dans la page)
      expect(svg).toMatch(/marker-end="url\(#[^"]*sbk-arr-/);
    });

    it('supporte un retour non unitaire et une perturbation', () => {
      const spec = parseBlocBlock(`{
        "entree": "E(p)",
        "sortie": "S(p)",
        "directe": [{ "nom": "C", "tf": "Kp" }, { "nom": "G", "tf": "K/p" }],
        "retour": [{ "nom": "Capteur", "tf": "B" }],
        "perturbation": { "nom": "Cr(p)", "position": 1 }
      }`);
      expect(spec).not.toBeNull();
      const svg = blocSpecToSvg(spec!);
      expect(svg).toContain('Capteur');
      expect(svg).toContain('Cr(p)');
      expect(svg).toContain('sbk-pert');
    });

    it('rend via renderCodeFigure pour bloc, schema-bloc et asservissement', () => {
      for (const lang of ['bloc', 'schema-bloc', 'asservissement']) {
        const el = renderCodeFigure(lang, '{ "directe": ["K"] }');
        expect(el).not.toBeNull();
        expect(el?.querySelector('svg.seq-bloc')).not.toBeNull();
      }
    });
  });

  describe('Liaisons mécaniques normalisées (```liaison)', () => {
    const ALL_10: LiaisonType[] = [
      'encastrement',
      'pivot',
      'glissiere',
      'pivot_glissant',
      'helicoidale',
      'rotule',
      'appui_plan',
      'lineaire_annulaire',
      'lineaire_rectiligne',
      'ponctuelle',
    ];

    it('génère les 10 symboles normalisés CPGE/NF avec classes de solides et DDL', () => {
      const spec = parseLiaisonBlock(JSON.stringify({
        legende: 'Catalogue des 10 liaisons',
        liaisons: ALL_10.map((type) => ({ type, axe: 'x', solide1: 'S1', solide2: 'S2' })),
      }));
      expect(spec).not.toBeNull();
      expect(spec?.liaisons).toHaveLength(10);
      const svg = liaisonSpecToSvg(spec!);
      expect(svg).toContain('class="seq-liaison"');
      expect(svg).toContain('Encastrement');
      expect(svg).toContain('Pivot glissant');
      expect(svg).toContain('Hélicoïdale');
      expect(svg).toContain('Appui plan');
      expect(svg).toContain('Linéaire annulaire');
      expect(svg).toContain('Linéaire rectiligne');
      expect(svg).toContain('Ponctuelle');
      expect(svg).toContain('0 DDL');
      expect(svg).toContain('5 DDL');
    });

    it('accepte les alias français courants (accents, espaces, noms géométriques)', () => {
      const spec = parseLiaisonBlock(`{
        "liaisons": ["glissière", "sphère-plan", "pivot glissant", "sphérique", "hélicoïdale"]
      }`);
      expect(spec?.liaisons.map((l) => l.type)).toEqual([
        'glissiere',
        'ponctuelle',
        'pivot_glissant',
        'rotule',
        'helicoidale',
      ]);
    });

    it('rend via renderCodeFigure pour liaison, liaisons et cinematique', () => {
      for (const lang of ['liaison', 'liaisons', 'cinematique']) {
        const el = renderCodeFigure(lang, '{ "type": "pivot", "axe": "z" }');
        expect(el).not.toBeNull();
        expect(el?.querySelector('svg.seq-liaison')).not.toBeNull();
      }
    });
  });
});
