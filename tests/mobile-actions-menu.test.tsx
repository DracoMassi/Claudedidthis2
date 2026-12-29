// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDb } from '../src/lib/storage/db';
import ActionsMenu, { type ActionsMenuSection } from '../src/ui/ActionsMenu';
import Cours from '../src/ui/Cours';

const SECTIONS: ActionsMenuSection[] = [
  {
    id: 'ia',
    title: 'Amélioration IA',
    subtitle: 'Relecture, mise en page PDF',
    render: (close) => (
      <button type="button" role="menuitem" onClick={close}>
        Relire le scan
      </button>
    ),
  },
  {
    id: 'export',
    title: 'Export & partage',
    subtitle: 'Markdown, Drive',
    render: (close) => (
      <button type="button" role="menuitem" onClick={close}>
        Exporter .md
      </button>
    ),
  },
];

function mockMatchMedia(isMobile: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query.includes('max-width: 640px') ? isMobile : query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

describe('ActionsMenu mobile sub-menus & Compléter un cours', () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.appendChild(host);
  });

  afterEach(() => {
    host.remove();
    document.body.querySelectorAll('.lib-actions-backdrop').forEach((n) => n.remove());
    vi.unstubAllGlobals();
  });

  it('ouvre les sections en sous-menus navigables sur mobile avec action rapide épinglée et retour via ‹ Retour / Escape', async () => {
    mockMatchMedia(true);
    const onQuick = vi.fn();
    const root = createRoot(host);

    await act(async () => {
      root.render(
        <ActionsMenu
          label="Plus d’actions"
          quickActions={(close) => (
            <button
              type="button"
              role="menuitem"
              className="lib-menu-quick-btn"
              onClick={() => {
                onQuick();
                close();
              }}
            >
              + Ajouter des pages
            </button>
          )}
          sections={SECTIONS}
        />,
      );
    });

    const trigger = host.querySelector('button')!;
    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const sheet = document.body.querySelector('.lib-actions-menu.is-sheet')!;
    expect(sheet).toBeTruthy();
    expect(sheet.getAttribute('data-submenu')).toBe('root');
    expect(sheet.textContent).toContain('+ Ajouter des pages');
    expect(sheet.textContent).toContain('Amélioration IA');
    expect(sheet.textContent).toContain('Export & partage');
    // Les éléments internes ne sont pas encore affichés à la racine
    expect(sheet.textContent).not.toContain('Relire le scan');

    // Navigation dans le sous-menu IA
    const iaBtn = [...sheet.querySelectorAll<HTMLButtonElement>('button.lib-menu-subitem')].find((b) =>
      b.textContent?.includes('Amélioration IA'),
    )!;
    await act(async () => {
      iaBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(sheet.getAttribute('data-submenu')).toBe('ia');
    expect(sheet.textContent).toContain('Relire le scan');

    // Escape remonte d’abord à la racine du menu
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(sheet.getAttribute('data-submenu')).toBe('root');

    // Second Escape ferme le menu
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(document.body.querySelector('.lib-actions-menu.is-sheet')).toBeNull();

    // Action rapide ferme et exécute le callback
    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const quickBtn = document.body.querySelector<HTMLButtonElement>('.lib-menu-quick-btn')!;
    await act(async () => {
      quickBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onQuick).toHaveBeenCalledTimes(1);

    await act(async () => root.unmount());
  });

  it('affiche toutes les sections à plat sur bureau (aucun clic supplémentaire)', async () => {
    mockMatchMedia(false);
    const root = createRoot(host);

    await act(async () => {
      root.render(<ActionsMenu label="Plus d’actions" sections={SECTIONS} />);
    });

    await act(async () => {
      host.querySelector('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const popover = host.querySelector('.lib-actions-menu')!;
    expect(popover.classList.contains('is-sheet')).toBe(false);
    expect(popover.textContent).toContain('Relire le scan');
    expect(popover.textContent).toContain('Exporter .md');

    await act(async () => root.unmount());
  });

  it('affiche le bouton + Pages en haut et le bandeau Compléter ce cours quand appendPrompt est actif', async () => {
    mockMatchMedia(true);
    vi.stubGlobal('scrollTo', vi.fn());
    const db = await openDb();
    const root = createRoot(host);

    await act(async () => {
      root.render(
        <Cours
          db={db}
          initialEdit={{
            path: 'cours/physique/atome.md',
            meta: { matiere: 'physique', niveau: 'mpsi', chapitre: 'Structures des entités', source: '' },
            md: '# CM1\n\nContenu initial.',
            appendPrompt: true,
          }}
        />,
      );
    });

    expect(host.querySelector('.cours-top-append-btn')?.textContent).toContain('+ Pages');
    const banner = host.querySelector('.cours-append-banner');
    expect(banner).toBeTruthy();
    expect(banner?.textContent).toContain('Compléter ce cours');
    expect(banner?.textContent).toContain('Choisir PDF / photos');

    // Masquer ferme bien le bandeau
    const dismiss = [...banner!.querySelectorAll('button')].find((b) => b.textContent?.includes('Masquer'))!;
    await act(async () => {
      dismiss.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(host.querySelector('.cours-append-banner')).toBeNull();

    await act(async () => root.unmount());
  });
});
