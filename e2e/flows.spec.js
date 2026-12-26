/**
 * Whole flows through the real pages and the real background worker, against an in-memory Git host.
 * No Git account and no network required.
 */

const { expect } = require('@playwright/test');
const { test: base } = require('./fixtures/extension.js');
const { openOptionsPage, openArea } = require('./helpers/options-page.js');
const { startFakeGit } = require('./helpers/fake-git-server.js');

const test = base.extend({
  git: async ({ context, extensionId }, use) => {
    expect(extensionId).toBeTruthy();
    const git = await startFakeGit(context, ['home', 'work']);
    await use(git);
    await git.close();
  },
});

const addBookmark = (page, title) => page.evaluate(
  (t) => chrome.bookmarks.create({ parentId: '1', title: t, url: `https://${t.toLowerCase()}.test/` }), title
);

const localTitles = (page) => page.evaluate(async () => {
  const titles = [];
  const walk = (nodes) => nodes.forEach((n) => (n.url ? titles.push(n.title) : walk(n.children || [])));
  walk(await chrome.bookmarks.getTree());
  return titles.sort();
});

async function connect(page, repo) {
  await openArea(page, 'conn');
  await page.locator('#token').fill('ghp_test');
  await page.locator('#owner').fill('alice');
  await page.locator('#repo').fill(repo);
  await page.locator('#repo').blur();
  await expect(page.locator('.toast.visible')).toHaveClass(/success/);
  await page.locator('#drawer-close').click();
  await expect(page.locator('#sync-btn')).toBeVisible();
}

async function pushAll(page) {
  await page.locator('#push-btn').click();
  await page.locator('#app-dialog-confirm').click();
  await expect(page.locator('#sync-btn')).toBeEnabled();
  await expect(page.locator('#status-area')).toHaveAttribute('data-state', 'ok');
}

async function sync(page) {
  await page.locator('#sync-btn').click();
  await expect(page.locator('#sync-spinner')).toBeHidden();
}

const pathOf = (git, repo, title) =>
  Object.entries(git.repos[repo].files()).find(([, text]) => text.includes(`"${title}"`))[0];

test.describe('Flows', () => {
  test('connect, upload, take over a change from another device', async ({ page, extensionId, git }) => {
    await openOptionsPage(page, extensionId);
    await addBookmark(page, 'Alpha');
    await connect(page, 'home');
    await pushAll(page);
    expect(git.titles('home')).toEqual(['Alpha']);

    const folder = pathOf(git, 'home', 'Alpha').split('/').slice(0, -1).join('/');
    const order = JSON.parse(git.repos.home.files()[`${folder}/_order.json`]);
    await git.commit('home', {
      [`${folder}/beta.json`]: JSON.stringify({ title: 'Beta', url: 'https://beta.test/' }),
      [`${folder}/_order.json`]: JSON.stringify([...order, 'beta.json']),
    });
    await addBookmark(page, 'Gamma');
    await sync(page);
    await expect(page.locator('#status-area')).toHaveAttribute('data-state', 'ok');
    expect(await localTitles(page)).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(git.titles('home')).toEqual(['Alpha', 'Beta', 'Gamma']);
    for (const repo of Object.values(git.repos)) expect(repo.unknownRoutes).toEqual([]);
  });

  test('a conflict is shown in the popup and solved per bookmark', async ({ page, extensionId, git }) => {
    await openOptionsPage(page, extensionId);
    const { id } = await addBookmark(page, 'Alpha');
    await connect(page, 'home');
    await pushAll(page);

    await git.commit('home', {
      [pathOf(git, 'home', 'Alpha')]: JSON.stringify({ title: 'Remote title', url: 'https://alpha.test/' }),
    });
    await page.evaluate((i) => chrome.bookmarks.update(i, { title: 'Local title' }), id);

    await page.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(page.locator('#sync-btn')).toBeEnabled();
    await sync(page);
    await expect(page.locator('#conflict-box')).toBeVisible();
    expect(await localTitles(page)).toEqual(['Local title']);
    expect(git.titles('home')).toEqual(['Remote title']);

    await page.locator('.conflict-file button').nth(1).click();
    await expect(page.locator('#conflict-box')).toBeHidden();
    await expect.poll(() => localTitles(page)).toEqual(['Remote title']);
  });

  test('profiles keep their bookmarks apart, also when switched in the popup', async ({ page, extensionId, git }) => {
    await openOptionsPage(page, extensionId);
    await addBookmark(page, 'Private');
    await connect(page, 'home');
    await pushAll(page);

    await openArea(page, 'prof');
    await page.locator('#profile-add-btn').click();
    await page.locator('#app-dialog-input').fill('Work');
    await page.locator('#app-dialog-confirm').click();
    await expect(page.locator('#profile-list')).toContainText('Work');
    await expect(page.locator('#profile-select option:checked')).toHaveText('Work');
    await connect(page, 'work');
    for (const node of await page.evaluate(() => chrome.bookmarks.getChildren('1'))) {
      await page.evaluate((i) => chrome.bookmarks.remove(i), node.id);
    }
    await addBookmark(page, 'Office');
    await pushAll(page);
    expect(git.titles('work')).toEqual(['Office']);
    expect(git.titles('home')).toEqual(['Private']);

    await page.goto(`chrome-extension://${extensionId}/popup.html`);
    const select = page.locator('#profile-select');
    await expect(select).toBeVisible();
    await select.selectOption({ label: 'Default' });
    await page.locator('#app-dialog-cancel').click();
    await expect(select.locator('option:checked')).toHaveText('Work');
    await select.selectOption({ label: 'Default' });
    await page.locator('#app-dialog-confirm').click();
    await expect.poll(() => localTitles(page), { timeout: 15000 }).toEqual(['Private']);
    expect(git.titles('work')).toEqual(['Office']);
  });

  test('a profile deleted on another device leaves a choice in the popup', async ({ page, extensionId, git }) => {
    await openOptionsPage(page, extensionId);
    await addBookmark(page, 'Alpha');
    await connect(page, 'home');
    await pushAll(page);
    // What arrives through the browser's own sync when another device replaced the profile.
    await page.evaluate(async () => {
      const { profiles } = await chrome.storage.sync.get('profiles');
      const [profile] = Object.values(profiles);
      await chrome.storage.sync.set({ profiles: { other: { ...profile, id: 'other', name: 'Other', repo: 'work' } } });
    });
    await expect(page.locator('#hero-setup-btn')).toBeHidden();
    await expect(page.locator('#status-area')).toHaveAttribute('data-state', 'warning');

    await page.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(page.locator('#status-area')).toHaveAttribute('data-state', 'warning');
    await page.locator('#profile-select').selectOption({ label: 'Other' });
    await page.locator('#app-dialog-confirm').click();
    await expect(page.locator('#status-area')).toHaveAttribute('data-state', 'setup');
    expect(await localTitles(page)).toEqual([]);
    const backups = await page.evaluate(async () => (await chrome.storage.local.get('localBackups')).localBackups);
    expect(JSON.stringify(backups[0].files)).toContain('Alpha');
    expect(git.titles('home')).toEqual(['Alpha']);
    expect(git.titles('work')).toEqual([]);
  });

  test('importing bookmarks asks first and can be undone from the local backup', async ({ page, extensionId, git }) => {
    await openOptionsPage(page, extensionId);
    await addBookmark(page, 'Alpha');
    await connect(page, 'home');
    await pushAll(page);

    await openArea(page, 'dev');
    const file = {
      name: 'bookmarks.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({
        version: 1,
        bookmarks: [{ title: 'Bookmarks Bar', role: 'toolbar', children: [{ title: 'Imported', url: 'https://imported.test/' }] }],
      })),
    };
    await page.locator('#import-file').setInputFiles(file);
    await page.locator('#import-btn').click();
    await page.locator('#app-dialog-cancel').click();
    expect(await localTitles(page)).toEqual(['Alpha']);
    await page.locator('#import-btn').click();
    await page.locator('#app-dialog-confirm').click();
    await expect.poll(() => localTitles(page)).toEqual(['Imported']);

    await openArea(page, 'safe');
    await page.locator('#restore-backup-btn').click();
    await page.locator('#app-dialog-confirm').click();
    await expect.poll(() => localTitles(page)).toEqual(['Alpha']);
  });

  test('a failed upload shows the error and leaves both sides alone', async ({ page, extensionId, git }) => {
    await openOptionsPage(page, extensionId);
    await addBookmark(page, 'Alpha');
    await connect(page, 'home');
    await pushAll(page);
    await addBookmark(page, 'Beta');
    git.repos.home.failNext('POST', '/git/trees', 403);
    await sync(page);
    await expect(page.locator('#status-area')).toHaveAttribute('data-state', 'error');
    expect(await localTitles(page)).toEqual(['Alpha', 'Beta']);
    expect(git.titles('home')).toEqual(['Alpha']);
    await sync(page);
    await expect(page.locator('#status-area')).toHaveAttribute('data-state', 'ok');
    expect(git.titles('home')).toEqual(['Alpha', 'Beta']);
  });
});
