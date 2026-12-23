import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VAULT_FILE_NAME } from '../src/lib/drive/vault';
import { getSettings, saveSettings } from '../src/lib/storage/settings';

const mockSignIn = vi.fn(async () => 'tok-google');
const mockSignOut = vi.fn(async () => undefined);
const mockInvalidateToken = vi.fn();

const mockAuthState = {
  user: {
    uid: 'uid-user-1',
    displayName: 'Camille Dupont',
    email: 'camille@example.com',
    photoURL: null,
  },
  token: 'tok-google',
  ready: true,
  busy: false,
  error: '',
  signIn: mockSignIn,
  signOut: mockSignOut,
  invalidateToken: mockInvalidateToken,
};

vi.mock('../src/ui/useDriveAuth', () => ({
  useDriveAuth: () => mockAuthState,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Settings : coffre Google Drive chiffré & confirmations explicites', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    localStorage.clear();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  const text = () => host.textContent ?? '';
  const buttonByText = (t: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(t));

  it('exige le code secret et une confirmation explicite avant toute écriture ou suppression sur Google Drive', async () => {
    let storedVaultContent: string | null = null;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('spaces=appDataFolder')) {
        return new Response(
          JSON.stringify({
            files: storedVaultContent ? [{ id: 'vault-id-1', name: VAULT_FILE_NAME, mimeType: 'application/json' }] : [],
          }),
          { status: 200 },
        );
      }
      if (url.includes('alt=media')) {
        return new Response(storedVaultContent ?? '{}', { status: 200 });
      }
      if (url.includes('/upload/drive/v3/files')) {
        const form = init?.body as FormData;
        storedVaultContent = await (form.get('file') as File).text();
        return new Response(JSON.stringify({ id: 'vault-id-1', name: VAULT_FILE_NAME, mimeType: 'application/json' }), { status: 200 });
      }
      if (init?.method === 'DELETE') {
        storedVaultContent = null;
        return new Response(null, { status: 204 });
      }
      return new Response('{}', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    saveSettings({ geminiKey: 'CLE-PERSO-123' });
    const Settings = (await import('../src/ui/Settings')).default;

    await act(async () => {
      root.render(<Settings />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(text()).toContain('Camille Dupont');
    expect(text()).toContain('Aucun coffre chiffré enregistré sur ce compte Google pour l’instant.');

    // Tentative sans code secret : bloquée, aucun upload Drive déclenché
    await act(async () => {
      buttonByText('Enregistrer clés & réglages sur Google')?.click();
    });
    expect(text()).toContain('code secret d’au moins 4 caractères');
    expect(storedVaultContent).toBeNull();

    // Saisie du code secret puis ouverture de la fenêtre de confirmation explicite
    const pinInput = [...host.querySelectorAll('input[type="password"]')].find((el) =>
      el.closest('.field')?.textContent?.includes('Code secret du coffre'),
    ) as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(pinInput, 'secret-42');
      pinInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      buttonByText('Enregistrer clés & réglages sur Google')?.click();
    });

    // Modale ouverte, pas encore envoyé sur Drive avant clic sur Confirmer
    expect(text()).toContain('Créer ton coffre chiffré sur Google Drive ?');
    expect(storedVaultContent).toBeNull();

    const waitFor = async (pred: () => boolean) => {
      for (let i = 0; i < 60; i++) {
        if (pred()) return;
        await act(async () => {
          await new Promise((r) => setTimeout(r, 25));
        });
      }
    };

    await act(async () => {
      [...host.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent === 'Confirmer')?.click();
    });
    await waitFor(() => storedVaultContent !== null && text().includes('Coffre chiffré détecté'));

    expect(storedVaultContent).not.toBeNull();
    expect(storedVaultContent).not.toContain('CLE-PERSO-123');
    expect(text()).toContain('Coffre chiffré détecté');
    expect(text()).toContain('contient une clé Gemini');

    // Efface la clé locale et vérifie la restauration depuis le coffre
    saveSettings({ geminiKey: '' });
    await act(async () => {
      setter.call(pinInput, 'secret-42');
      pinInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      buttonByText('Restaurer clés & réglages')?.click();
    });
    await waitFor(() => getSettings().geminiKey === 'CLE-PERSO-123');
    expect(getSettings().geminiKey).toBe('CLE-PERSO-123');
    expect(text()).toContain('Compte restauré depuis Google Drive');

    // Suppression exige également une confirmation explicite
    await act(async () => {
      buttonByText('Supprimer le coffre')?.click();
    });
    expect(text()).toContain('Supprimer le coffre de ton Google Drive ?');
    expect(storedVaultContent).not.toBeNull();
    await act(async () => {
      buttonByText('Confirmer la suppression')?.click();
    });
    await waitFor(() => storedVaultContent === null);
    expect(storedVaultContent).toBeNull();
    expect(text()).toContain('Aucun coffre chiffré enregistré sur ce compte Google pour l’instant.');
  }, 15000);
});
