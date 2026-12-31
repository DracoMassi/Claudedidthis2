import { readFileSync } from 'node:fs';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_REFS, mergeRef, refFromFiche, type RefSet } from '../src/lib/generate/refs';
import { finishJob, resetJobs, startJob, updateJob } from '../src/lib/jobs/store';
import { draftFromJson } from '../src/lib/relire/importer';
import { openDb } from '../src/lib/storage/db';
import { getSettings, saveSettings } from '../src/lib/storage/settings';
import type { Fiche } from '../src/lib/types';
import { THEMES, applyTheme, contrastRatio, contrastWarnings, resolveMode, type TokenName, type Tokens } from '../src/theme/themes';
import BlockPicker from '../src/ui/BlockPicker';
import { SelectField, TextArea, TextField } from '../src/ui/Field';
import Generate from '../src/ui/Generate';
import JobBar from '../src/ui/JobBar';
import Review from '../src/ui/Review';
import Settings from '../src/ui/Settings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('theme.css, index.html CSP & thèmes de l’interface', () => {
  const NOMS: TokenName[] = ['--page-bg', '--grid-line', '--card', '--card-border', '--accent', '--accent-text', '--accent-dark', '--logo', '--badge-bg', '--ok-bg', '--ok-text', '--text'];
  const HEX = /^(#[0-9A-Fa-f]{6}|transparent)$/;

  it('theme.css et index.html CSP/scripts', () => {
    const css = readFileSync('src/theme/theme.css', 'utf8');
    const html = readFileSync('index.html', 'utf8');
    const vars: Record<string, string> = {
      '--page-bg': '#F8E8EC', '--grid-line': '#EFCDD5', '--card': '#FFFFFF', '--card-border': '#E4B9C2',
      '--accent': '#DD0033', '--accent-text': '#DD0033', '--accent-dark': '#7C011D', '--logo': '#A8586B',
      '--badge-bg': '#F3D9DF', '--ok-bg': '#E3F0DC', '--ok-text': '#27500A', '--text': '#1B1B1B',
    };
    for (const [name, value] of Object.entries(vars)) expect(css, name).toContain(`${name}: ${value}`);

    const m = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/);
    expect(m).not.toBeNull();
    const connect = m![1].split(';').map((s) => s.trim()).find((s) => s.startsWith('connect-src'));
    expect(connect).toBe("connect-src 'self' data: blob: https://generativelanguage.googleapis.com https://www.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://gen-lang-client-0745402665.firebaseapp.com https://firestore.googleapis.com wss://firestore.googleapis.com https://firebaseinstallations.googleapis.com");
    expect(html).not.toMatch(/<script[^>]+src="https?:/);
  });

  it('les cinq thèmes clairs/sombres respectent les contrastes, resolveMode, applyTheme et contrastWarnings', () => {
    for (const id of ['ac', 'a', 'b', 'c', 'd'] as const) {
      for (const mode of ['light', 'dark'] as const) {
        const t = THEMES[id][mode];
        for (const n of NOMS) expect(t[n], `${id}/${mode} ${n}`).toMatch(HEX);
        expect(contrastRatio(t['--text'], t['--page-bg'])).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(t['--text'], t['--card'])).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(t['--accent-text'], t['--page-bg'])).toBeGreaterThanOrEqual(3);
        expect(contrastRatio('#FFFFFF', t['--accent'])).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(t['--accent-dark'], t['--badge-bg'])).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(t['--ok-text'], t['--ok-bg'])).toBeGreaterThanOrEqual(4.5);
        expect(contrastWarnings(t)).toEqual([]);
      }
    }
    expect(contrastRatio('#FFFFFF', '#DD0033')).toBeCloseTo(5.09, 2);
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 1);
    expect(resolveMode('auto', true)).toBe('dark');
    expect(resolveMode('clair', true)).toBe('light');

    const root = document.createElement('div');
    const overrides = { light: { '--accent': '#112233' } };
    applyTheme(root, { theme: 'ac', mode: 'clair', overrides }, false);
    expect(root.style.getPropertyValue('--accent')).toBe('#112233');
    expect(root.getAttribute('data-mode')).toBe('light');
    applyTheme(root, { theme: 'ac', mode: 'sombre', overrides }, false);
    expect(root.style.getPropertyValue('--accent')).toBe('#DD0033');
    expect(root.getAttribute('data-mode')).toBe('dark');

    const bad: Tokens = { ...THEMES.ac.light, '--accent-text': '#F8E8EC' };
    expect(contrastWarnings(bad)).toEqual(['--accent-text']);
  });
});

describe('champs à label flottant (Field)', () => {
  it('lie le label, gère textarea/select et aria-describedby', () => {
    const html = renderToStaticMarkup(<TextField label="Chapitre" value="" onChange={() => undefined} />);
    const id = /id="([^"]+)"/.exec(html)?.[1];
    expect(id).toBeTruthy();
    expect(html).toContain(`for="${id}"`);
    expect(html).toContain('placeholder=" "');
    expect(renderToStaticMarkup(<TextArea label="Notes" value="" onChange={() => undefined} />)).toContain('<textarea');
    expect(renderToStaticMarkup(<SelectField label="Matière" value="maths" onChange={() => undefined}><option>maths</option></SelectField>)).toContain('field-select');
    expect(renderToStaticMarkup(<TextField label="Clé" hint="Stockée sur l'appareil" onChange={() => undefined} />)).toMatch(/aria-describedby="[^"]+-h"/);
  });
});

describe('brouillons & Relire', () => {
  const fiche: Fiche = {
    schema_version: '1.1', meta: { titre: 'Rolle', matiere: 'maths', niveau: 'mpsi', chapitre: 'C', statut: 'verifie' },
    pages: [{ blocks: [{ type: 'theoreme', nom: 'Rolle', enonce: 'Soit f continue.' }] }],
  };
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => { vi.useFakeTimers(); host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });

  it('draftFromJson, sauvegarde automatique du brouillon et « Utiliser dans Générer »', async () => {
    const ok = draftFromJson(JSON.stringify(fiche), 1000);
    expect(ok.fiche?.meta.statut).toBe('a_verifier');
    expect(ok.id).toMatch(/^import-rolle-/);
    expect(draftFromJson('{"meta": ', 1000).problems[0].message).toContain('pas du JSON valide');
    expect(draftFromJson('[{"type":"definition"}]').problems[0].message).toContain('pas une fiche');

    const db = await openDb();
    await db.putDraft(ok);
    const onDraftChange = vi.fn();
    const onGenerateFrom = vi.fn();
    await act(async () => { root.render(<Review repo={null} db={db} draft={ok} path={null} onDraftChange={onDraftChange} onGenerateFrom={onGenerateFrom} />); });
    const ta = [...host.querySelectorAll('textarea')].find((t) => t.value === 'Soit f continue.')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    await act(async () => { setter.call(ta, 'Soit f continue sur [a, b].'); ta.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { await vi.advanceTimersByTimeAsync(800); });
    expect(JSON.stringify((await db.getDraft(ok.id))?.fiche)).toContain('Soit f continue sur [a, b].');
    expect(onDraftChange).toHaveBeenCalledTimes(1);
    const bouton = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Utiliser dans Générer')!;
    await act(async () => { bouton.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(JSON.stringify(onGenerateFrom.mock.calls[0][0])).toContain('Soit f continue sur [a, b].');

    // Cocher la checklist sur ce brouillon puis basculer sur un autre brouillon doit réinitialiser les cases
    const checks = [...host.querySelectorAll<HTMLInputElement>('.checklist input[type="checkbox"]')];
    expect(checks.length).toBeGreaterThan(0);
    await act(async () => { checks[0].click(); });
    expect(host.querySelector<HTMLInputElement>('.checklist input[type="checkbox"]')!.checked).toBe(true);
    const ok2 = draftFromJson(JSON.stringify({ ...fiche, meta: { ...fiche.meta, titre: 'Autre fiche' } }), 2000);
    await db.putDraft(ok2);
    await act(async () => { root.render(<Review repo={null} db={db} draft={ok2} path={null} />); });
    expect(host.querySelector<HTMLInputElement>('.checklist input[type="checkbox"]')!.checked).toBe(false);

    // Suppression directe d'un brouillon depuis Relire avec confirmation intégrée
    const onDeleted = vi.fn();
    await act(async () => { root.render(<Review repo={null} db={db} draft={ok2} path={null} onDeleted={onDeleted} />); });
    const delBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Supprimer ce brouillon')!;
    await act(async () => { delBtn.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    const confirmBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Confirmer la suppression')!;
    await act(async () => { confirmBtn.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(await db.getDraft(ok2.id)).toBeUndefined();
    expect(onDeleted).toHaveBeenCalledTimes(1);
  });
});

describe('UI smoke : Settings, Generate, JobBar & BlockPicker', () => {
  const fiche: Fiche = {
    schema_version: '1.1',
    meta: { titre: 'Continuité', matiere: 'maths', niveau: 'mpsi', chapitre: 'C', statut: 'verifie' },
    pages: [{ titre_page: 'Bases', blocks: [{ type: 'definition', terme: 'Continuité', enonce: 'x' }, { type: 'theoreme', nom: 'TVI', enonce: 'y' }] }],
  };
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => { localStorage.clear(); resetJobs(); host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); resetJobs(); vi.restoreAllMocks(); });
  const text = () => host.textContent ?? '';
  const click = (el: Element | null | undefined) => act(() => { el?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  const buttonByText = (t: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(t));
  const props = async (refs: RefSet = EMPTY_REFS, onRefsChange = vi.fn()) => ({ repo: null, db: await openDb(), onOpenDraft: vi.fn(), refs, onRefsChange, onGoLibrary: vi.fn() });

  it('Settings : bascule modèle, couleurs et tailles de fiche', () => {
    act(() => root.render(<Settings />));
    const radios = () => [...host.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect(radios()).toHaveLength(3);
    saveSettings({ modelSecours: '' });
    act(() => { window.dispatchEvent(new Event('sequentia-settings-changed')); });
    expect(radios()[2].disabled).toBe(true);
    saveSettings({ modelSecours: 'lite' });
    act(() => { window.dispatchEvent(new Event('sequentia-settings-changed')); });
    expect(radios()[2].disabled).toBe(false);
    click(radios()[2]);
    expect(radios()[2].getAttribute('aria-checked')).toBe('true');
    click(radios()[1]);
    expect(radios()[1].getAttribute('aria-checked')).toBe('true');
    click(radios()[0]);
    click(buttonByText('Physique'));
    expect(getSettings().ficheCouleurs.preset).toBe('physique');
    click(buttonByText('Personnalisé'));
    expect(host.querySelectorAll('input[type="color"]').length).toBeGreaterThanOrEqual(3);
    click(buttonByText('Revenir à la charte'));
    expect(getSettings().ficheCouleurs.preset).toBe('sequentia');
    click(buttonByText('Confort'));
    expect(getSettings().ficheTailles.global).toBe(115);
    const curseur = host.querySelector<HTMLInputElement>('input[type="range"]')!;
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(curseur, '95'); curseur.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(getSettings().ficheTailles.global).toBe(95);
    expect(host.querySelectorAll('select').length).toBeGreaterThanOrEqual(3);
    click(buttonByText('réglages d’origine'));
    expect(getSettings().ficheTailles.global).toBe(100);
  });

  it('Generate, JobBar & BlockPicker', async () => {
    startJob('generate', { title: 'TVI', steps: 4, message: 'Tour 2 sur 4 : envoi à Gemini (m)…' });
    updateJob('generate', { step: 2 });
    const p = await props();
    act(() => root.render(<Generate {...p} />));
    expect(text()).toContain('Tour 2 sur 4 : envoi à Gemini (m)…');
    expect(buttonByText('Génération…')?.disabled).toBe(true);
    expect(renderToStaticMarkup(<JobBar entree="Réglages" onGo={() => undefined} />)).toContain('Fiche : TVI');
    expect(renderToStaticMarkup(<JobBar entree="Générer" onGo={() => undefined} />)).toBe('');
    act(() => finishJob('generate', { state: 'done', outcome: 'ok', message: 'Brouillon prêt après 2 tours' }));
    click(buttonByText('Fermer'));
    expect(text()).not.toContain('Brouillon prêt après 2 tours');

    const refs = mergeRef(EMPTY_REFS, refFromFiche(fiche, 'f'));
    const onRefsChange = vi.fn();
    const pRefs = await props(refs, onRefsChange);
    act(() => root.render(<Generate {...pRefs} />));
    expect(text()).not.toContain('Reprendre un brief ou une fiche');
    expect(text()).not.toContain('Aucun brouillon');
    expect(host.querySelector('.actionbar')?.getAttribute('data-armed')).toBe('0');
    const contenuToggle = buttonByText('Contenu & exemples')!;
    expect(contenuToggle.getAttribute('aria-expanded')).toBe('false');
    click(contenuToggle);
    expect(contenuToggle.getAttribute('aria-expanded')).toBe('true');
    const refsToggle = buttonByText('Références')!;
    expect(refsToggle.getAttribute('aria-expanded')).toBe('false');
    click(refsToggle);
    expect(refsToggle.getAttribute('aria-expanded')).toBe('true');
    expect(contenuToggle.getAttribute('aria-expanded')).toBe('false');
    click(host.querySelector('[aria-label="Retirer Théorème : TVI"]'));
    expect(onRefsChange.mock.calls[0][0].items[0].blocks).toHaveLength(1);
    const reprendreBtn = [...host.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((b) => b.textContent?.includes('Les reprendre'))!;
    click(reprendreBtn);
    expect(onRefsChange.mock.calls.at(-1)?.[0].mode).toBe('reprendre');

    // Sélecteur compact classique de matière (remplace le cadran radial)
    const matiereGroup = [...host.querySelectorAll<HTMLElement>('.segbar-control')].find((el) =>
      el.getAttribute('aria-label') === 'Matière',
    )!;
    expect(matiereGroup).toBeTruthy();
    const physRadio = [...matiereGroup.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((b) =>
      b.textContent?.includes('Physique'),
    )!;
    click(physRadio);
    expect(physRadio.getAttribute('aria-checked')).toBe('true');

    // Barre de progression métro parisien + ruban live 3 lignes
    startJob('generate', { title: 'Circuit RC', steps: 4, message: 'Rédaction en cours…', stations: ['Rédaction', 'Reprise', 'Contrôle', 'Finalisation'] });
    updateJob('generate', { step: 2, streamLines: ['Loi des mailles', 'u_R + u_C = E', 'tau = R * C'] });
    act(() => root.render(<Generate {...pRefs} />));
    expect(host.querySelectorAll('.metro-station')).toHaveLength(4);
    expect(host.querySelectorAll('.metro-stream-line')).toHaveLength(3);
    expect(text()).toContain('tau = R * C');
    act(() => finishJob('generate', { state: 'done', outcome: 'ok', message: 'Terminé' }));
    act(() => root.render(<Generate {...pRefs} />));

    const sujetInput = [...host.querySelectorAll<HTMLInputElement>('input')].find((el) => el.labels?.[0]?.textContent?.includes('Sujet de la fiche'))!;
    expect([...host.querySelectorAll<HTMLInputElement>('input')].some((el) => el.labels?.[0]?.textContent?.includes('Chapitre'))).toBe(false);
    const setVal = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      setVal.call(sujetInput, 'Circuit RC');
      sujetInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(host.querySelector('.actionbar')?.getAttribute('data-armed')).toBe('1');
    expect(host.querySelector('.cta-reticle')?.getAttribute('data-armed')).toBe('1');

    const onSend = vi.fn();
    act(() => root.render(<BlockPicker fiche={fiche} path="corpus/json/maths/c.json" onSend={onSend} />));
    expect(buttonByText('Envoyer la sélection (0)')?.disabled).toBe(true);
    click(host.querySelectorAll('input[type="checkbox"]')[1]);
    click(buttonByText('Envoyer la sélection (1)'));
    expect(onSend.mock.calls[0][0].blocks.map((b: { block: { nom?: string } }) => b.block.nom)).toEqual(['TVI']);
    click(buttonByText('Envoyer toute la fiche (2)'));
    expect(onSend.mock.calls[1][0].blocks).toHaveLength(2);
  });

  it('Mode local autonome : GitHub supprimé, filtres Réglages et Bibliothèque fonctionnels', async () => {
    const Library = (await import('../src/ui/Library')).default;
    act(() => root.render(<Settings />));
    expect(text()).not.toContain('Jeton GitHub');
    expect(text()).not.toContain('Activer le mode avancé');

    // Filtre par catégorie dans Réglages
    click(buttonByText('Compte'));
    expect(host.querySelector('.settings-fold')?.closest('[hidden]')).not.toBeNull();
    click(buttonByText('Tout'));

    const db = await openDb();
    await act(async () => { root.render(<Library db={db} />); });
    expect(text()).toContain('Charger un exemple de démonstration');
    await act(async () => { buttonByText('Charger un exemple de démonstration')?.click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    const tviCard = host.querySelector('button.libcard[data-slug="theoreme-des-valeurs-intermediaires"]');
    expect(tviCard?.textContent).toContain('Théorème des valeurs intermédiaires');

    // Filtre Type dans Bibliothèque (menu Filtres)
    click(buttonByText('Filtres'));
    const typeCoursBtn = [...host.querySelectorAll<HTMLButtonElement>('.lib-filters-popover button')].find(
      (b) => b.textContent?.trim() === 'Cours',
    );
    click(typeCoursBtn);
    expect(host.querySelector('button.libcard[data-slug="theoreme-des-valeurs-intermediaires"]')).toBeNull();
    expect(host.querySelector('button.libcard[data-slug="continuite-et-tvi-exemple"]')).not.toBeNull();
  });

  it('Barre de navigation : la pastille rouge suit le survol puis revient sur l’onglet actif et glisse au clic', async () => {
    const themeCss = readFileSync('src/theme/theme.css', 'utf8');
    const appleCss = readFileSync('src/theme/apple.css', 'utf8');
    expect(themeCss).not.toMatch(/\.nav\s+button\[aria-current="page"\]/);
    expect(themeCss).not.toMatch(/\.nav\s+button\s*\{/);
    expect(appleCss).toMatch(/\.nav\s+button\s*\{[^}]*background:\s*var\(--b\);\s*color:\s*var\(--f\);/s);

    const App = (await import('../src/App')).default;
    await act(async () => { root.render(<App />); });
    const nav = host.querySelector<HTMLElement>('nav.nav')!;
    const buttons = [...nav.querySelectorAll<HTMLButtonElement>('button')];
    expect(buttons.length).toBe(4);

    buttons.forEach((btn, idx) => {
      Object.defineProperty(btn, 'offsetParent', { configurable: true, value: nav });
      Object.defineProperty(btn, 'offsetLeft', { configurable: true, value: idx * 100 + 10 });
      Object.defineProperty(btn, 'offsetWidth', { configurable: true, value: 80 + idx * 10 });
      btn.getBoundingClientRect = () => ({ left: idx * 100 + 10, right: idx * 100 + 90 + idx * 10, top: 6, bottom: 38, width: 80 + idx * 10, height: 32, x: idx * 100 + 10, y: 6, toJSON: () => ({}) });
    });
    nav.getBoundingClientRect = () => ({ left: 0, right: 800, top: 0, bottom: 44, width: 800, height: 44, x: 0, y: 0, toJSON: () => ({}) });

    await act(async () => { window.dispatchEvent(new Event('resize')); });
    const indicator = nav.querySelector<HTMLElement>('.nav-indicator')!;
    expect(nav.getAttribute('data-measured')).toBe('1');
    expect(indicator.style.transform).toBe('translate3d(10px, 0, 0)');
    expect(indicator.style.width).toBe('80px');

    // Survol d'un onglet inactif : la pastille rouge glisse vers lui, sans changer l'onglet actif
    await act(async () => {
      buttons[2].dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: 250 }));
    });
    expect(indicator.style.transform).toBe('translate3d(210px, 0, 0)');
    expect(indicator.style.width).toBe('100px');
    expect(buttons[0].getAttribute('aria-current')).toBe('page');

    // Sortie du survol : la pastille revient sur l'onglet actif
    await act(async () => {
      nav.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    });
    expect(indicator.style.transform).toBe('translate3d(10px, 0, 0)');
    expect(indicator.style.width).toBe('80px');

    // Clic sur le 3e onglet (Khôlles & TD) : la pastille glisse latéralement vers lui
    await act(async () => { buttons[2].click(); });
    expect(buttons[2].getAttribute('aria-current')).toBe('page');
    expect(indicator.style.transform).toBe('translate3d(210px, 0, 0)');
    expect(indicator.style.width).toBe('100px');
    expect(host.querySelector('main.screen')?.getAttribute('data-dir')).toBe('next');

    // Clic sur le 4e onglet (Cours) : la pastille glisse vers Cours
    await act(async () => { buttons[3].click(); });
    expect(buttons[3].getAttribute('aria-current')).toBe('page');
    expect(indicator.style.transform).toBe('translate3d(310px, 0, 0)');
    expect(indicator.style.width).toBe('110px');
    expect(host.querySelector('main.screen')?.getAttribute('data-dir')).toBe('next');

    // Retour vers le 1er onglet (Générer) : transition inversée
    await act(async () => { buttons[0].click(); });
    expect(host.querySelector('main.screen')?.getAttribute('data-dir')).toBe('prev');

    // Défilement vers le bas : la capsule flottante droite (.nav-dock) s'active et s'ouvre au survol
    const dock = host.querySelector<HTMLElement>('nav.nav-dock')!;
    expect(dock.getAttribute('data-active')).toBe('0');
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 180 });
    await act(async () => { window.dispatchEvent(new Event('scroll')); });
    expect(nav.getAttribute('data-compact')).toBe('1');
    expect(dock.getAttribute('data-active')).toBe('1');
    expect(dock.getAttribute('data-expanded')).toBe('0');
    await act(async () => {
      nav.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: 40 }));
      dock.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: 700 }));
    });
    expect(nav.getAttribute('data-compact')).toBe('0');
    expect(dock.getAttribute('data-expanded')).toBe('1');
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
    await act(async () => { window.dispatchEvent(new Event('scroll')); });
    expect(dock.getAttribute('data-active')).toBe('0');

    // Barre segmentée (SegmentedField) : la pastille rouge suit le survol et revient à la sélection
    const SegmentedField = (await import('../src/ui/SegmentedField')).default;
    let current = 'PCSI';
    const renderSeg = () => (
      <SegmentedField
        label="Niveau"
        value={current}
        options={[{ value: 'MPSI', label: 'MPSI' }, { value: 'PCSI', label: 'PCSI' }, { value: 'PTSI', label: 'PTSI' }]}
        onChange={(v) => { current = v; root.render(renderSeg()); }}
      />
    );
    await act(async () => { root.render(renderSeg()); });
    const group = host.querySelector<HTMLElement>('.segbar-control')!;
    const segBtns = [...group.querySelectorAll<HTMLButtonElement>('.segbar-btn')];
    group.getBoundingClientRect = () => ({ left: 0, right: 300, top: 0, bottom: 42, width: 300, height: 42, x: 0, y: 0, toJSON: () => ({}) });
    segBtns.forEach((b, i) => {
      b.getBoundingClientRect = () => ({ left: 4 + i * 80, right: 4 + i * 80 + 72, top: 4, bottom: 38, width: 72, height: 34, x: 4 + i * 80, y: 4, toJSON: () => ({}) });
    });
    await act(async () => { window.dispatchEvent(new Event('resize')); });
    const segInd = group.querySelector<HTMLElement>('.segbar-indicator')!;
    expect(group.getAttribute('data-measured')).toBe('1');
    expect(segInd.style.transform).toBe('translate3d(84px, 4px, 0)');
    await act(async () => { segBtns[2].dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); });
    expect(segInd.style.transform).toBe('translate3d(164px, 4px, 0)');
    await act(async () => { group.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })); });
    expect(segInd.style.transform).toBe('translate3d(84px, 4px, 0)');
    await act(async () => { segBtns[0].click(); });
    expect(segInd.style.transform).toBe('translate3d(4px, 4px, 0)');
  });
});

