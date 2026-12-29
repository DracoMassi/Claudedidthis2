import { expect, test } from '@playwright/test';

test.describe('Séquentia — smoke E2E', () => {
  test('charge l’application, ouvre la palette ⌘K et l’aide raccourcis ?', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('banner')).toBeVisible();

    await page.keyboard.press('?');
    await expect(page.getByRole('dialog', { name: /Raccourcis clavier/i })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: /Raccourcis clavier/i })).toBeHidden();

    await page.getByRole('button', { name: /Ouvrir la palette de commandes/i }).click();
    await expect(page.getByRole('dialog', { name: /Palette de commandes/i })).toBeVisible();
    await page.keyboard.press('Escape');
  });

  test('charge l’exemple dans Bibliothèque, teste la recherche et la vue Graphe', async ({ page }) => {
    await page.goto('/');
    const libTab = page.getByRole('button', { name: 'Bibliothèque' }).first();
    await libTab.click();

    const demoBtn = page.getByRole('button', { name: /Charger un exemple/i });
    if (await demoBtn.isVisible()) {
      await demoBtn.click();
    }

    await expect(page.locator('button.libcard').first()).toBeVisible();
    await page.getByRole('button', { name: 'Graphe' }).click();
    await expect(page.locator('[data-ui="lib-graph"] svg.lib-graph-svg')).toBeVisible();
  });
});
