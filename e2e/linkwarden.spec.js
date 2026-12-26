/**
 * Linkwarden smoke tests: Options tab and Save popup rendering.
 */

const { test } = require('./fixtures/extension.js');
const { openArea } = require('./helpers/options-page.js');

async function skipWizardIfVisible(page) {
  const wizard = page.locator('#onboarding-wizard-screen');
  if (await wizard.isVisible()) {
    await page.locator('#onboarding-wizard-skip-btn').click();
    await test.expect(wizard).toBeHidden({ timeout: 3000 });
  }
}

test.describe('Linkwarden', () => {
  test('Linkwarden options tab renders correctly', async ({
    page,
    extensionId,
  }) => {
    await page.goto(`chrome-extension://${extensionId}/options.html`);
    await page.waitForLoadState('networkidle');
    await skipWizardIfVisible(page);

    await openArea(page, 'int');

    // Enable Linkwarden to see fields
    await page.locator('#linkwarden-enabled').check();

    // Verify key elements (settings should appear now)
    await test.expect(page.locator('#linkwarden-url')).toBeVisible();
    await test.expect(page.locator('#linkwarden-token')).toBeVisible();
    await test.expect(page.locator('#linkwarden-sync-enabled')).toBeAttached();
  });

  const saveUrl = (extensionId, url, title) =>
    `chrome-extension://${extensionId}/linkwarden-save.html?url=${encodeURIComponent(url)}&title=${encodeURIComponent(title)}`;

  /** Store a Linkwarden connection and answer its API without a network. */
  async function useFakeLinkwarden(page, extensionId, { links = [] } = {}) {
    const requests = [];
    await page.context().route('https://links.example.test/**', async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      requests.push({ method: request.method(), path, body: request.postDataJSON?.() });
      const answer = { collections: [{ id: 7, name: 'Reading' }], tags: [{ id: 1, name: 'css' }], links };
      const response = request.method() === 'GET' ? answer[path.split('/').pop()] || [] : { id: 99 };
      await route.fulfill({ status: 200, json: { response } });
    });
    await page.goto(`chrome-extension://${extensionId}/linkwarden-save.html`);
    await page.evaluate(async () => {
      const { encryptToken } = await import(chrome.runtime.getURL('lib/crypto.js'));
      await chrome.storage.sync.set({
        linkwardenUrl: 'https://links.example.test',
        linkwardenToken: await encryptToken('key'),
        linkwardenDefaultCollection: '7',
        linkwardenDefaultTags: 'later',
      });
    });
    return requests;
  }

  const countClose = (page) => page.evaluate(() => {
    window.__closed = 0;
    window.close = () => { window.__closed += 1; };
  });
  const closed = (page) => page.evaluate(() => window.__closed);

  test('Save window without a connection leads to the settings', async ({ page, extensionId }) => {
    await page.goto(saveUrl(extensionId, 'https://example.com', 'Test'));
    await test.expect(page.locator('#lw-setup')).toBeVisible();
    await test.expect(page.locator('#lw-form')).toBeHidden();
  });

  test('Save window sends title, collection and tags', async ({ page, extensionId }) => {
    const requests = await useFakeLinkwarden(page, extensionId);
    await page.goto(saveUrl(extensionId, 'https://example.com/a', 'A title'));
    await test.expect(page.locator('h1')).toContainText(/Save to Linkwarden/i);
    await test.expect(page.locator('#lw-title')).toHaveValue('A title');
    await test.expect(page.locator('#lw-url')).toHaveText('https://example.com/a');
    await test.expect(page.locator('#lw-collection')).toHaveValue('7');
    await page.locator('.tag-suggestion', { hasText: 'css' }).click();
    // Typed but not confirmed with Enter: must not get lost.
    await page.locator('#lw-tag-input').fill('draft');
    await page.locator('#lw-save-btn').click();
    await test.expect.poll(() => requests.find((r) => r.method === 'POST')?.body).toMatchObject({
      url: 'https://example.com/a',
      name: 'A title',
      collection: { id: 7 },
      tags: [{ name: 'later' }, { name: 'css' }, { name: 'draft' }],
    });
  });

  test('Only the same address counts as already saved; Escape closes the dialog first', async ({ page, extensionId }) => {
    await useFakeLinkwarden(page, extensionId, { links: [{ id: 5, url: 'https://example.com/item?id=1' }] });
    await page.goto(saveUrl(extensionId, 'https://example.com/item?id=2', 'Two'));
    await test.expect(page.locator('#lw-collection option')).toHaveCount(2);
    await test.expect(page.locator('#lw-duplicate-badge')).toBeHidden();

    await page.goto(saveUrl(extensionId, 'https://example.com/item?id=1', 'One'));
    await test.expect(page.locator('#lw-duplicate-badge')).toBeVisible();
    await countClose(page);
    await page.locator('#lw-delete-btn').click();
    await test.expect(page.locator('#app-dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await test.expect(page.locator('#app-dialog')).toHaveCount(0);
    test.expect(await closed(page)).toBe(0);
    await page.keyboard.press('Escape');
    test.expect(await closed(page)).toBe(1);
  });
});
