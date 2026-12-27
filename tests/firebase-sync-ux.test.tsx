// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  classifyItemKind,
  extractSyncableProfile,
  itemIdForPath,
  MAX_SYNC_CONTENT_LEN,
  mergeCorpusMaps,
  type CloudCorpusItemDoc,
} from '../src/lib/firebase/sync';
import { getSettings, saveSettings } from '../src/lib/storage/settings';
import OnboardingCard from '../src/ui/OnboardingCard';
import Settings from '../src/ui/Settings';
import type { AccountState } from '../src/ui/useAccount';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setInputValue(el: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function setSelectValue(el: HTMLSelectElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function mockAccount(overrides: Partial<AccountState> = {}): AccountState {
  return {
    user: null,
    authReady: true,
    busy: false,
    error: null,
    syncState: 'idle',
    lastSyncAt: null,
    signIn: vi.fn(async () => {}),
    signOut: vi.fn(async () => {}),
    syncNow: vi.fn(async () => {}),
    ...overrides,
  };
}

describe('Firebase sync helpers & UX simplifiée', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    localStorage.clear();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    host.remove();
    vi.restoreAllMocks();
  });

  it('extractSyncableProfile n’expose aucun secret et borne les champs numériques', () => {
    const s = getSettings();
    const profile = extractSyncableProfile({
      ...s,
      geminiKey: 'SECRET-GEMINI',
      githubToken: 'SECRET-GH',
      owner: 'moi',
      repo: 'prive',
      cahierPrepaRssUrl: 'https://secret/rss',
      filiere: 'MP',
      maxPerMinute: 999,
      maxPerDay: -5,
      lotPages: 100,
      coursPdfQuality: 'haute',
      coursPdfEcoInk: true,
      geminiTaskModels: {
        ocr_scan: 'gemini-3.5-flash-lite',
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ['cle_invalide' as any]: 'modele-x',
      },
    });

    expect(profile).not.toHaveProperty('geminiKey');
    expect(profile).not.toHaveProperty('githubToken');
    expect(profile).not.toHaveProperty('owner');
    expect(profile).not.toHaveProperty('repo');
    expect(profile).not.toHaveProperty('cahierPrepaRssUrl');
    expect(profile.filiere).toBe('MP');
    expect(profile.maxPerMinute).toBe(120);
    expect(profile.maxPerDay).toBe(1);
    expect(profile.lotPages).toBe(30);
    expect(profile.coursPdfQuality).toBe('haute');
    expect(profile.coursPdfEcoInk).toBe(true);
    expect(profile.geminiTaskModels).toEqual({ ocr_scan: 'gemini-3.5-flash-lite' });
  });

  it('classifyItemKind et itemIdForPath produisent des identifiants Firestore valides', async () => {
    expect(classifyItemKind('corpus/json/maths/suites.json')).toBe('fiche');
    expect(classifyItemKind('corpus/cours/physique/ondes.md')).toBe('cours');
    expect(classifyItemKind('autre/fichier.txt')).toBe('autre');

    const idA = await itemIdForPath('corpus/json/maths/suites & séries.json');
    const idB = await itemIdForPath('corpus/json/maths/suites & séries.json');
    const idC = await itemIdForPath('corpus/cours/maths/suites.md');

    expect(idA).toBe(idB);
    expect(idA).not.toBe(idC);
    expect(idA).toMatch(/^[a-zA-Z0-9_-]+$/);
    expect(idA.length).toBeLessThanOrEqual(128);
  });

  it('mergeCorpusMaps fusionne en last-write-wins et ignore les fichiers trop volumineux', () => {
    const local = {
      'corpus/cours/maths/a.md': { content: 'local-recent', sha: 's1', updatedAt: 200 },
      'corpus/cours/maths/b.md': { content: 'local-ancien', sha: 's2', updatedAt: 100 },
      'corpus/cours/maths/gros.md': { content: 'x'.repeat(MAX_SYNC_CONTENT_LEN + 10), sha: 's3', updatedAt: 300 },
    };
    const remote: CloudCorpusItemDoc[] = [
      {
        ownerId: 'u1',
        path: 'corpus/cours/maths/a.md',
        kind: 'cours',
        content: 'distant-ancien',
        sha: 'r1',
        clientUpdatedAt: 150,
      },
      {
        ownerId: 'u1',
        path: 'corpus/cours/maths/b.md',
        kind: 'cours',
        content: 'distant-recent',
        sha: 'r2',
        clientUpdatedAt: 250,
      },
      {
        ownerId: 'u1',
        path: 'corpus/json/maths/c.json',
        kind: 'fiche',
        content: '{"meta":{"titre":"C"}}',
        sha: 'r3',
        clientUpdatedAt: 50,
      },
    ];

    const res = mergeCorpusMaps(local, remote);
    expect(res.merged['corpus/cours/maths/a.md'].content).toBe('local-recent');
    expect(res.merged['corpus/cours/maths/b.md'].content).toBe('distant-recent');
    expect(res.merged['corpus/json/maths/c.json'].content).toBe('{"meta":{"titre":"C"}}');
    expect(res.toPull).toEqual(['corpus/cours/maths/b.md', 'corpus/json/maths/c.json']);
    expect(res.toPush).toEqual(['corpus/cours/maths/a.md']);
  });

  it('OnboardingCard affiche le parcours en 2 étapes avec Flash-Lite par défaut et enregistre filière, clé et modèle', async () => {
    const account = mockAccount();
    await act(async () => {
      root.render(
        <OnboardingCard
          hasGemini={false}
          hasContent={false}
          corpus={null}
          account={account}
          onGoCours={() => {}}
          onGoLibrary={() => {}}
          onDismiss={() => {}}
        />,
      );
    });

    const buttons = [...host.querySelectorAll<HTMLButtonElement>('button')];
    const googleBtn = buttons.find((b) => b.textContent?.includes('Continuer avec Google'));
    expect(googleBtn).toBeTruthy();

    await act(async () => {
      googleBtn!.click();
    });
    expect(account.signIn).toHaveBeenCalledTimes(1);

    const pcBtn = buttons.find((b) => b.textContent?.trim() === 'PC');
    expect(pcBtn).toBeTruthy();
    await act(async () => {
      pcBtn!.click();
    });

    const select = host.querySelector<HTMLSelectElement>('select[aria-label="Modèle par défaut"]')!;
    expect(select.value).toBe('gemini-3.5-flash-lite');

    await act(async () => {
      setSelectValue(select, 'gemini-helium');
    });

    const keyInput = host.querySelector<HTMLInputElement>('input[type="password"]')!;
    await act(async () => {
      setInputValue(keyInput, 'AIzaTestKey123');
    });

    const saveBtn = buttons.find((b) => b.textContent?.trim() === 'Enregistrer')!;
    await act(async () => {
      saveBtn.click();
    });

    expect(getSettings()).toMatchObject({
      filiere: 'PC',
      geminiKey: 'AIzaTestKey123',
      model: 'gemini-helium',
    });
  });

  it('Settings garde le modèle Gemini visible (Flash-Lite par défaut) et replie les options avancées', async () => {
    saveSettings({ filiere: 'MPSI' });
    const account = mockAccount();

    await act(async () => {
      root.render(<Settings account={account} />);
    });

    expect(host.textContent).toContain('Modèle Gemini');
    expect(host.textContent).toContain('Gemini 3.5 Flash-Lite (recommandé, gratuit & rapide)');

    const modelInput = [...host.querySelectorAll<HTMLInputElement>('input[type="text"]')].find(
      (inp) => inp.value === 'gemini-3.5-flash-lite',
    );
    expect(modelInput).toBeTruthy();

    const advancedDetails = [...host.querySelectorAll<HTMLDetailsElement>('details')].find((d) =>
      d.querySelector('summary')?.textContent?.includes('Options avancées'),
    );
    expect(advancedDetails).toBeTruthy();
    expect(advancedDetails!.open).toBe(false);
    expect(advancedDetails!.textContent).toContain('Sauvegarde locale manuelle');
    expect(advancedDetails!.textContent).toContain('Google Drive (optionnel)');
    expect(advancedDetails!.textContent).toContain('Flux RSS Cahier de Prépa');
    expect(advancedDetails!.textContent).not.toContain('Synchronisation GitHub');
  });
});
