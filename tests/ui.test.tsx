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
    expect(connect).toBe("connect-src 'self' data: blob: https://api.github.com https://generativelanguage.googleapis.com https://www.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://gen-lang-client-0745402665.firebaseapp.com");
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
    expect(draftFromJson('[{"type":"piege"}]').problems[0].message).toContain('pas une fiche');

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
    expect(radios()).toHaveLength(2);
    expect(radios()[1].disabled).toBe(true);
    saveSettings({ modelSecours: 'lite' });
    act(() => { window.dispatchEvent(new Event('sequentia-settings-changed')); });
    expect(radios()[1].disabled).toBe(false);
    click(radios()[1]);
    expect(radios()[1].getAttribute('aria-checked')).toBe('true');
    click(radios()[0]);
    click(buttonByText('Océan'));
    expect(getSettings().ficheCouleurs.preset).toBe('ocean');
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
    expect(buttonByText('Génération en cours…')?.disabled).toBe(true);
    expect(renderToStaticMarkup(<JobBar entree="Réglages" onGo={() => undefined} />)).toContain('Fiche : TVI');
    expect(renderToStaticMarkup(<JobBar entree="Générer" onGo={() => undefined} />)).toBe('');
    act(() => finishJob('generate', { state: 'done', outcome: 'ok', message: 'Brouillon prêt après 2 tours' }));
    click(buttonByText('Fermer'));
    expect(text()).not.toContain('Brouillon prêt après 2 tours');

    const refs = mergeRef(EMPTY_REFS, refFromFiche(fiche, 'f'));
    const onRefsChange = vi.fn();
    const pRefs = await props(refs, onRefsChange);
    act(() => root.render(<Generate {...pRefs} />));
    click(host.querySelector('[aria-label="Retirer Théorème : TVI"]'));
    expect(onRefsChange.mock.calls[0][0].items[0].blocks).toHaveLength(1);
    const select = host.querySelector<HTMLSelectElement>('select option[value="reprendre"]')!.parentElement as HTMLSelectElement;
    act(() => { select.value = 'reprendre'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(onRefsChange.mock.calls.at(-1)?.[0].mode).toBe('reprendre');

    const onSend = vi.fn();
    act(() => root.render(<BlockPicker fiche={fiche} path="corpus/json/maths/c.json" onSend={onSend} />));
    expect(buttonByText('Envoyer la sélection (0)')?.disabled).toBe(true);
    click(host.querySelectorAll('input[type="checkbox"]')[1]);
    click(buttonByText('Envoyer la sélection (1)'));
    expect(onSend.mock.calls[0][0].blocks.map((b: { block: { nom?: string } }) => b.block.nom)).toEqual(['TVI']);
    click(buttonByText('Envoyer toute la fiche (2)'));
    expect(onSend.mock.calls[1][0].blocks).toHaveLength(2);
  });

  it('Mode local par défaut : GitHub masqué hors mode avancé et Bibliothèque autonome sans dépôt', async () => {
    const Library = (await import('../src/ui/Library')).default;
    act(() => root.render(<Settings />));
    expect(text()).not.toContain('Jeton GitHub');
    const toggle = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    act(() => { toggle.click(); });
    expect(text()).toContain('Jeton GitHub');
    expect(getSettings().modeAvance).toBe(true);

    const db = await openDb();
    await act(async () => { root.render(<Library repo={null} db={db} />); });
    expect(text()).toContain('Charger un exemple de démonstration');
    await act(async () => { buttonByText('Charger un exemple de démonstration')?.click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(text()).toContain('theoreme-des-valeurs-intermediaires');
  });
});
