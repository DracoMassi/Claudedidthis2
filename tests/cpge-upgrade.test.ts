import { describe, expect, it, beforeEach } from 'vitest';
import {
  acceptPendingCandidate,
  extractAbbreviationCandidates,
  formatGlossaryForPrompt,
  loadGlossary,
  loadPendingCandidates,
  queuePendingCandidates,
  upsertGlossaryEntry,
} from '../src/lib/cours/abbreviations';
import {
  buildFusionPrompt,
  buildKhollePrompt,
  buildTdPrompt,
  extractCdpQuery,
  findPairedRssItem,
  isValidRssUrl,
  matchRssItems,
  parseRssXml,
} from '../src/lib/cours/kholle';
import { renderMarkdownPreview, setAllSpoilersOpen } from '../src/lib/cours/preview';
import { transcriptionPrompt } from '../src/lib/cours/transcribe';
import { resolveModelsForTask } from '../src/lib/gemini/router';
import { buildPrompt } from '../src/lib/generate/context';
import { auditFicheCoverage, extractCourseKeyItems } from '../src/lib/generate/coverage';
import { renderFiche } from '../src/lib/render/renderFiche';
import { validateFiche } from '../src/lib/schema/validate';
import type { Fiche } from '../src/lib/types';

describe('Routeur Gemini, Abréviations, Tapotement, RSS & Blocs CPGE', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('resolveModelsForTask route chaque tâche en mode auto et respecte le mode manuel', () => {
    const base = { model: 'gemini-helium', modelSecours: 'gemini-3.5-flash-lite', modeleActif: 'principal' as const };
    expect(resolveModelsForTask('lite_meta', base).primary).toBe('gemini-3.5-flash-lite');
    expect(resolveModelsForTask('ocr_scan', base).primary).toBe('gemini-3.5-flash-lite');
    expect(resolveModelsForTask('fiche_stem', base).primary).toBe('gemini-3.5-flash-lite');
    expect(resolveModelsForTask('deep_proof', base).primary).toBe('gemini-helium');

    const overridden = resolveModelsForTask('lite_meta', { ...base, geminiTaskModels: { lite_meta: 'gemini-4-hydrogen' } });
    expect(overridden.primary).toBe('gemini-4-hydrogen');

    const manual = resolveModelsForTask('deep_proof', {
      ...base,
      geminiRoutingMode: 'manuel',
      modeleActif: 'secours',
    });
    expect(manual.models).toEqual(['gemini-3.5-flash-lite', 'gemini-helium']);
  });

  it('lexique auto-apprenant : extrait les candidats, nettoie le Markdown et réinjecte dans le prompt', () => {
    const raw = `# Chapitre 1\n\nUn evn est complet.\n\n<!-- abbrev_candidates: [{"abbr":"evn","guess":"espace vectoriel normé","context":"Un evn est complet"}] -->`;
    const { cleanMd, candidates } = extractAbbreviationCandidates(raw, []);
    expect(cleanMd).not.toContain('abbrev_candidates');
    expect(candidates).toHaveLength(1);
    expect(candidates[0].abbr).toBe('evn');

    queuePendingCandidates(candidates);
    expect(loadPendingCandidates()).toHaveLength(1);

    acceptPendingCandidate(candidates[0]);
    expect(loadPendingCandidates()).toHaveLength(0);
    expect(loadGlossary()).toHaveLength(1);

    const prompt = transcriptionPrompt({ index: 0, fromPage: 1, toPage: 3, data: new Uint8Array([1]) });
    expect(prompt).toContain('## (grandes parties romaines');
    expect(prompt).toContain('### (sous-parties lettrées');
    expect(prompt).toContain('evn');
    expect(prompt).toContain('espace vectoriel normé');
    expect(formatGlossaryForPrompt(upsertGlossaryEntry({ abbr: 'cqfd', expansion: 'ce qu’il fallait démontrer' }))).toContain('cqfd');
  });

  it('mode Masque / Tapotement : replie preuves et corrigés, supporte Tout révéler / Tout masquer et Entraînement vierge', () => {
    const md = [
      '# Suites',
      '> **Théorème.** Toute suite croissante majorée converge.',
      '> **Démonstration.** Soit $L = \\sup u_n$.',
      ':::masque Corrigé Exercice 1',
      'On montre $u_n \\to 0$.',
      ':::',
    ].join('\n\n');

    const root = document.createElement('div');
    const r = renderMarkdownPreview(root, md, { maskMode: true });
    expect(r.maskableCount).toBe(2);
    const spoilers = [...root.querySelectorAll<HTMLDetailsElement>('details.md-spoiler')];
    expect(spoilers).toHaveLength(2);
    expect(spoilers.every((s) => !s.open)).toBe(true);

    setAllSpoilersOpen(root, true);
    expect(spoilers.every((s) => s.open)).toBe(true);
    setAllSpoilersOpen(root, false);
    expect(spoilers.every((s) => !s.open)).toBe(true);

    const printRoot = document.createElement('div');
    renderMarkdownPreview(printRoot, md, { maskForPrint: true });
    expect(printRoot.querySelectorAll('.md-blank-exercise-space')).toHaveLength(2);
    expect(printRoot.textContent).not.toContain('sup u_n');
  });

  it('parseRssXml classe correctement khôlles, TD et cours sans injecter de liens non-HTTP', () => {
    const xml = `
      <rss version="2.0"><channel>
        <item>
          <title>Programme de colle semaine 12</title>
          <link>https://cahier-de-prepa.fr/exemple/prog12</link>
          <description><![CDATA[<b>Questions de cours</b> : réduction.]]></description>
        </item>
        <item>
          <title>TD 7 : Intégration</title>
          <link>javascript:alert(1)</link>
          <description>Exercices corrigés</description>
        </item>
      </channel></rss>
    `;
    const items = parseRssXml(xml);
    expect(items).toHaveLength(2);
    expect(items[0].category).toBe('kholle');
    expect(items[0].link).toBe('https://cahier-de-prepa.fr/exemple/prog12');
    expect(items[1].category).toBe('td');
    expect(items[1].link).toBe('');
    expect(isValidRssUrl('https://cahier-de-prepa.fr/demo/rss.xml')).toBe(true);
    expect(isValidRssUrl('javascript:alert(1)')).toBe(false);
  });

  it('matchRssItems retrouve un nom copié Cahier de Prépa et apparie son corrigé', () => {
    const items = [
      { title: 'T01 A 2026 - 2027 entiers et réels', link: 'https://cahier-de-prepa.fr/mpsi/t01', description: '', category: 'td' as const },
      { title: 'T01 A 2026 - 2027 entiers et réels Correction', link: 'https://cahier-de-prepa.fr/mpsi/t01-corr', description: '', category: 'td' as const },
      { title: 'T06 A 2026 - 2027 primitives et équations différentielles du premier ordre', link: 'https://cahier-de-prepa.fr/mpsi/t06', description: '', category: 'td' as const },
    ];
    const matches = matchRssItems('T01 A 2026 - 2027 entiers et réels', items);
    expect(matches[0].item.link).toBe('https://cahier-de-prepa.fr/mpsi/t01');
    expect(matches[0].code).toBe('T1');
    expect(matches[0].isCorrection).toBe(false);

    const corrMatches = matchRssItems('T01 entiers et reels Correction', items);
    expect(corrMatches[0].item.link).toBe('https://cahier-de-prepa.fr/mpsi/t01-corr');
    expect(corrMatches[0].isCorrection).toBe(true);

    const pair = findPairedRssItem(matches[0].item, items);
    expect(pair?.link).toBe('https://cahier-de-prepa.fr/mpsi/t01-corr');
  });

  it('évite les faux appariements de fiches TD (série A/B, thème différent, catégorie) et reconnaît 2026_2027 / cor / énoncé', () => {
    const items = [
      { title: 'T01 A 2026_2027 entiers et réels — énoncé', link: 'https://ex/t01a', description: '', category: 'td' as const },
      { title: 'T01 B 2026_2027 complexes Correction', link: 'https://ex/t01b-corr', description: '', category: 'td' as const },
      { title: 'T01 A 2026_2027 entiers et réels — cor', link: 'https://ex/t01a-cor', description: '', category: 'td' as const },
      { title: 'K01 Programme de colle semaine 1 Correction', link: 'https://ex/k1-corr', description: '', category: 'kholle' as const },
      { title: 'TD01 Optique géométrique', link: 'https://ex/td01', description: '', category: 'td' as const },
      { title: 'TD01 Électrocinétique Correction', link: 'https://ex/td01-elec-corr', description: '', category: 'td' as const },
    ];
    // Ne doit jamais apparier T01 A avec T01 B Correction, ni TD01 Optique avec TD01 Électrocinétique Correction
    expect(findPairedRssItem(items[0], items)?.link).toBe('https://ex/t01a-cor');
    expect(findPairedRssItem(items[4], items)).toBeNull();
    // Reconnaissance des variantes cor / énoncé / 2026_2027 et catégorie T01
    expect(parseRssXml('<rss><channel><item><title>T01 A 2026 - 2027 entiers</title><description></description></item></channel></rss>')[0].category).toBe('td');
  });

  it('détecte le raccourci inline #cdp pour rechercher dans le flux RSS', () => {
    expect(extractCdpQuery('Optique géométrique')).toEqual({ active: false, query: '', cleanText: 'Optique géométrique' });
    expect(extractCdpQuery('#cdp')).toEqual({ active: true, query: '', cleanText: '' });
    expect(extractCdpQuery('#cdp TD 05')).toEqual({ active: true, query: 'TD 05', cleanText: '' });
    expect(extractCdpQuery('Chapitre 3 #CDP optique')).toEqual({ active: true, query: 'optique', cleanText: 'Chapitre 3' });
  });

  it('valide et rend les 4 nouveaux blocs CPGE et vérifie l’audit de couverture', () => {
    const fiche: Fiche = {
      schema_version: '1.2',
      meta: { titre: 'Test CPGE', matiere: 'maths', niveau: 'mpsi', chapitre: 'Analyse', statut: 'a_verifier' },
      pages: [
        {
          blocks: [
            { type: 'question_cours', question: 'Énoncer le théorème de Rolle.', reponse: 'Hypothèses + existence de $c$.' },
            { type: 'contre_exemple', propriete: 'Continue ⇒ dérivable', exemple: '$x \\mapsto |x|$ en $0$.' },
            { type: 'formulaire', titre: 'Dérivées', lignes: [{ label: 'Exp', latex: '(e^x)\' = e^x' }] },
            { type: 'algorithme', titre: 'Dichotomie', code: 'while b-a > eps:\n  pass', complexite: 'O(log n)' },
          ],
        },
      ],
    };
    const probs = validateFiche(fiche);
    expect(probs).toEqual([]);

    const host = document.createElement('div');
    const res = renderFiche(host, fiche);
    expect(res.katexErrors).toEqual([]);
    expect(host.textContent).toContain('Dichotomie');
    expect(host.textContent).toContain('Théorème de Rolle'.replace('T', 't'));

    const md = `
> **Théorème (Rolle).** Soit f continue...
> **Définition (Continuité).** Limite en un point.
`;
    const items = extractCourseKeyItems(md);
    expect(items).toHaveLength(2);
    const cov = auditFicheCoverage(md, fiche);
    expect(cov.covered.some((c) => c.label === 'Rolle')).toBe(true);
    expect(cov.missing.some((c) => c.label === 'Continuité')).toBe(true);

    const prompt = buildPrompt({
      charte: 'Charte',
      schema: {},
      examples: [],
      sections: [],
      brief: { id: 'p1', matiere: 'physique', niveau: 'terminale', chapitre: 'Ondes', sujet: 'Effet Doppler' },
    });
    expect(prompt.system).toContain('Physique-Chimie');
    expect(prompt.system).toContain('N\'AJOUTE JAMAIS de bloc « piege » ni de bloc « qcm »');
  });

  it('injecte la filière dynamique et le BO officiel dans les prompts Khôlle, TD et Fusion sans MPSI figé', () => {
    const kholle = buildKhollePrompt({
      matiere: 'chimie',
      titre: 'Mécanismes SN1/SN2',
      textInput: 'Étude cinétique.',
      niveau: 'pcsi',
      programme: 'Distinction SN1 et SN2 ; stéréochimie.',
    });
    expect(kholle).toContain('professeur de CPGE PCSI');
    expect(kholle).toContain('PROGRAMME OFFICIEL PCSI (BO CPGE)');
    expect(kholle).toContain('Distinction SN1 et SN2');
    expect(kholle).not.toContain('MPSI');

    const td = buildTdPrompt({
      matiere: 'maths',
      titre: 'Réduction',
      enonceText: 'Exo 1',
      corrigeText: 'Corrigé 1',
      niveau: 'mp',
      programme: 'Diagonalisation et polynôme minimal.',
    });
    expect(td).toContain('professeur de CPGE MP');
    expect(td).toContain('PROGRAMME OFFICIEL MP (BO CPGE)');
    expect(td).toContain('Diagonalisation');
    expect(td).not.toContain('MPSI');

    const fusion = buildFusionPrompt({
      matiere: 'physique',
      titre: 'Fluides parfaits',
      polyText: 'Euler',
      notesText: 'Astuce',
      niveau: 'psi',
      programme: 'Relation de Bernoulli.',
    });
    expect(fusion).toContain('professeur de CPGE PSI');
    expect(fusion).toContain('PROGRAMME OFFICIEL PSI (BO CPGE)');
    expect(fusion).toContain('Relation de Bernoulli');
    expect(fusion).not.toContain('MPSI');
  });
});
