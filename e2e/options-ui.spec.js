/**
 * Settings page: start page, drawer, saving of simple settings, keyboard.
 * No Git account and no network required.
 *
 * Run: npm run test:e2e:options
 */

const { expect } = require('@playwright/test');
const { test } = require('./fixtures/extension.js');
const { openOptionsPage, openArea } = require('./helpers/options-page.js');

const stored = (page, key) => page.evaluate(async (k) => (await chrome.storage.sync.get(k))[k], key);

test.describe('Settings page', () => {
  test('language, theme and size are saved and applied', async ({ page, extensionId }) => {
    await openOptionsPage(page, extensionId);
    await openArea(page, 'app');
    await page.locator('#theme-selector').getByRole('radio', { name: 'Dark' }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect.poll(() => stored(page, 'theme')).toBe('dark');

    await page.locator('#language-select').selectOption('de');
    await expect(page.locator('#drawer-title')).toHaveText('Darstellung und App');
  });

  test('settings are saved without a connection', async ({ page, extensionId }) => {
    await openOptionsPage(page, extensionId);
    await openArea(page, 'auto');
    await page.locator('#notifications-mode').selectOption('errorsOnly');
    await expect(page.locator('.toast.visible')).toHaveClass(/success/);
    await expect.poll(() => stored(page, 'notificationsMode')).toBe('errorsOnly');
  });

  test('the address opens an area, Escape closes it and focus returns', async ({ page, extensionId }) => {
    await openOptionsPage(page, extensionId);
    await page.locator('.tile[data-area="safe"]').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#area-safe')).toBeVisible();
    expect(new URL(page.url()).hash).toBe('#safe');
    await page.keyboard.press('Escape');
    await expect(page.locator('#drawer')).toBeHidden();
    await expect.poll(() => new URL(page.url()).hash).toBe('');
    await expect(page.locator('.tile[data-area="safe"]')).toBeFocused();

    await page.goto(`chrome-extension://${extensionId}/options.html#files`);
    await expect(page.locator('#area-files')).toBeVisible();
  });

  test('switches work with the keyboard', async ({ page, extensionId }) => {
    await openOptionsPage(page, extensionId);
    await openArea(page, 'safe');
    const guard = page.locator('#area-safe input.switch').first();
    const before = await guard.isChecked();
    await guard.focus();
    await page.keyboard.press('Space');
    await expect(guard).toBeChecked({ checked: !before });
    await expect(page.locator('.toast.visible')).toHaveClass(/success/);
  });

  test('context menu entries move within their group', async ({ page, extensionId }) => {
    await openOptionsPage(page, extensionId);
    await openArea(page, 'menu');
    const labels = page.locator('.context-menu-item-label');
    const [first, second] = await labels.allTextContents();
    await page.locator('.context-menu-item-reorder-btn:not([disabled])').first().click();
    await expect(labels.first()).toHaveText(second);
    await expect(labels.nth(1)).toHaveText(first);
  });

  test('changing the provider clears token and server of the old one', async ({ page, extensionId }) => {
    await openOptionsPage(page, extensionId);
    await openArea(page, 'conn');
    await page.locator('#token').fill('ghp_old');
    await page.locator('#token').blur();
    await page.locator('#git-provider').selectOption('gitea');
    await expect(page.locator('#token')).toHaveValue('');
    await expect(page.locator('#server-url')).toBeVisible();
  });

  test('customize shortcuts does not break the page', async ({ page, extensionId, context }) => {
    await openOptionsPage(page, extensionId);
    await openArea(page, 'menu');
    const extraPromise = context.waitForEvent('page', { timeout: 10000 }).catch(() => null);
    await page.locator('#btn-customize-shortcuts').click();
    await (await extraPromise)?.close().catch(() => {});
    await expect(page.locator('#area-menu')).toBeVisible();
  });
});
