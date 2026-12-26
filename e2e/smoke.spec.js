/**
 * Smoke tests: Extension loads, popup and options page render.
 * No GitHub config required.
 */

const http = require('http');
const { test } = require('./fixtures/extension.js');
const { skipWizardIfVisible, openArea } = require('./helpers/options-page.js');

test.describe('Smoke', () => {
  test('Popup loads with header and main content', async ({
    page,
    extensionId,
  }) => {
    await page.goto(`chrome-extension://${extensionId}/popup.html`);
    await page.waitForLoadState('domcontentloaded');

    await test.expect(page.locator('.brand-name')).toContainText('GitSyncMarks');
    // Not connected yet: the popup says so and leads to the settings.
    await test.expect(page.locator('#status-title')).toHaveText('Not set up yet');
    await test.expect(page.locator('#open-settings-btn')).toBeVisible();
    await test.expect(page.locator('#sync-btn')).toBeHidden();
    await test.expect(page.locator('#settings-link')).toBeVisible();
  });

  test('Every settings area opens from the start page', async ({ page, extensionId }) => {
    await page.goto(`chrome-extension://${extensionId}/options.html`);
    await page.waitForLoadState('networkidle');
    await skipWizardIfVisible(page);
    for (const area of ['conn', 'auto', 'safe', 'prof', 'files', 'int', 'menu', 'dev', 'app', 'help']) {
      await openArea(page, area);
    }
    await openArea(page, 'conn');
    await test.expect(page.locator('#git-provider option[value="gitlab"]')).toHaveCount(1);
    await test.expect(page.locator('#git-provider option[value="codeberg"]')).toHaveCount(1);
    for (const id of ['#git-provider', '#token', '#owner', '#repo']) {
      await test.expect(page.locator(id)).toBeVisible();
    }
  });

  test('Search window: keyboard, click, clear and close', async ({ page, extensionId, context }) => {
    await page.goto(`chrome-extension://${extensionId}/search.html`);
    await test.expect(page.locator('h1')).toContainText(/Bookmark Search/i);
    await test.expect(page.locator('#search-clear-btn')).toBeHidden();
    const marker = `marker${Date.now()}`;
    // A real local server: a tab opened by the extension can load before context.route() applies to it.
    const server = http.createServer((req, res) => res.end('ok'));
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const site = `http://127.0.0.1:${server.address().port}`;
    await page.evaluate(async ([m, base]) => {
      for (const n of ['one', 'two']) {
        await chrome.bookmarks.create({ parentId: '1', title: `${m} ${n}`, url: `${base}/${m}-${n}` });
      }
    }, [marker, site]);
    const opened = async (action) => {
      const [tab] = await Promise.all([context.waitForEvent('page'), action()]);
      await tab.waitForURL(`${site}/**`);
      const url = tab.url();
      await tab.close();
      return url;
    };

    // Enter right after typing opens the match without waiting for the list.
    await page.locator('#search-input').fill(`${marker} two`);
    test.expect(await opened(() => page.keyboard.press('Enter'))).toBe(`${site}/${marker}-two`);

    await page.locator('#search-input').fill(marker);
    await test.expect(page.locator('.search-result-item')).toHaveCount(2);
    const second = await page.locator('.search-result-url').nth(1).textContent();
    await page.locator('#search-input').press('ArrowDown');
    test.expect(await opened(() => page.keyboard.press('Enter'))).toBe(second);
    const first = await page.locator('.search-result-url').first().textContent();
    test.expect(await opened(() => page.locator('.search-result-item').first().click())).toBe(first);

    await page.locator('#search-clear-btn').click();
    await test.expect(page.locator('.search-result-item')).toHaveCount(0);
    await test.expect(page.locator('#search-clear-btn')).toBeHidden();

    await page.evaluate(() => {
      window.__closed = 0;
      window.close = () => { window.__closed += 1; };
    });
    await page.keyboard.press('Escape');
    await page.locator('#search-close-btn').click();
    test.expect(await page.evaluate(() => window.__closed)).toBe(2);
    server.closeAllConnections();
    server.close();
  });

  test('Settings sync requires client name before actions', async ({ page, extensionId }) => {
    await page.goto(`chrome-extension://${extensionId}/options.html`);
    await page.waitForLoadState('networkidle');
    await skipWizardIfVisible(page);

    await openArea(page, 'dev');
    await page.locator('#sync-settings-to-git').check();

    const createBtn = page.locator('#settings-sync-create-btn');
    const importBtn = page.locator('#settings-sync-import-btn');
    const syncSelectedBtn = page.locator('#settings-sync-push-selected-btn');

    await page.locator('#settings-sync-client-name').fill('');
    await test.expect(createBtn).toBeDisabled();
    await test.expect(importBtn).toBeDisabled();
    await test.expect(syncSelectedBtn).toBeDisabled();

    await page.locator('#settings-sync-client-name').fill('my-laptop');
    await page.locator('#settings-sync-client-name').blur();
    await test.expect(createBtn).toBeEnabled();
  });
});
