#!/usr/bin/env node
/**
 * Generate store screenshots for Chrome Web Store and Firefox AMO.
 * Requires: npm run build:chrome first (build/chrome/ must exist).
 *
 * The real pages run against an in-memory Git host (e2e/helpers/fake-git-server.js) and a
 * stubbed Linkwarden, so the pictures show real data without an account or a network.
 * Each screenshot shows light and dark mode side by side (1280x800 total).
 * Output: store-assets/<language>/chrome-*.png; firefox-*.png are copies (same UI).
 *
 * Usage: node scripts/generate-screenshots.js [language,…]
 */

const path = require('path');
const fs = require('fs');
const os = require('os');
const { chromium } = require('playwright');
const sharp = require('sharp');
const { startFakeGit } = require('../e2e/helpers/fake-git-server.js');

const ROOT = path.resolve(__dirname, '..');
const EXTENSION_PATH = path.join(ROOT, 'build', 'chrome');
const STORE_ASSETS = path.join(ROOT, 'store-assets');
const HALF = { width: 640, height: 800 };

const ALL_LANGUAGES = ['en', 'de', 'fr', 'es', 'pt_BR', 'it', 'ja', 'zh_CN', 'ko', 'ru', 'tr', 'pl'];
const languages = process.argv[2] ? process.argv[2].split(',') : ALL_LANGUAGES;

const PAGE_URL = 'https://git-scm.com/book/en/v2';
const LINKWARDEN = 'https://links.example.com';

/** `size` is the window size before scaling to one half; it must keep the 4:5 shape. */
const SHOTS = [
  { file: '1-start', page: 'options.html', size: { width: 880, height: 1100 } },
  { file: '2-connection', page: 'options.html#conn', size: { width: 640, height: 800 } },
  { file: '3-menu', page: 'options.html#menu', size: { width: 640, height: 800 } },
  { file: '4-linkwarden', page: 'options.html#int', size: { width: 640, height: 800 } },
  { file: '5-history', page: 'options.html#safe', size: { width: 640, height: 800 }, ready: '.history-item' },
  { file: '6-search', page: 'search.html', size: { width: 640, height: 800 }, search: 'git' },
  { file: '7-popup', page: 'popup.html', size: { width: 480, height: 600 }, center: 360 },
  {
    file: '8-linkwarden-save',
    page: `linkwarden-save.html?url=${encodeURIComponent(PAGE_URL)}&title=${encodeURIComponent('Pro Git')}`,
    size: { width: 560, height: 700 },
    center: 480,
  },
  { file: '9-wizard-welcome', page: 'options.html?screenshot=wizard&step=0', size: { width: 560, height: 700 } },
  { file: '10-wizard-token', page: 'options.html?screenshot=wizard&step=1', size: { width: 560, height: 700 } },
  { file: '11-wizard-repo', page: 'options.html?screenshot=wizard&step=5', size: { width: 560, height: 700 } },
];

const BOOKMARKS = {
  Dev: [['GitHub', 'https://github.com/'], ['Pro Git', PAGE_URL], ['MDN Web Docs', 'https://developer.mozilla.org/']],
  News: [['Hacker News', 'https://news.ycombinator.com/'], ['LWN.net', 'https://lwn.net/']],
  Tools: [['Git Cheat Sheet', 'https://git-scm.com/cheat-sheet'], ['Forgejo', 'https://forgejo.org/'], ['Linkwarden', 'https://linkwarden.app/']],
};

async function stubLinkwarden(context) {
  await context.route(`${LINKWARDEN}/**`, (route) => {
    const url = route.request().url();
    const response = url.includes('/collections') ? [{ id: 1, name: 'Tools' }, { id: 2, name: 'Reading list' }]
      : url.includes('/tags') ? ['git', 'docs', 'linux', 'howto', 'css'].map((name, id) => ({ id, name }))
        : [];
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ response }) });
  });
}

/** Spread the commits of the seeded repository over the last days. */
function spreadCommitDates(repo) {
  const realFetch = repo.fetch;
  repo.fetch = async (url, init) => {
    const answer = await realFetch(url, init);
    if (!url.includes('/commits?')) return answer;
    const list = await answer.json();
    list.forEach(({ commit }, i) => {
      const date = new Date(Date.now() - (i * 26 + 1) * 3600000).toISOString();
      commit.author.date = date;
      commit.committer.date = date;
    });
    return new Response(JSON.stringify(list), { status: answer.status });
  };
}

/** Two connected profiles, some bookmarks and a few commits to show in the history. */
async function seed(page) {
  await page.evaluate(async ({ bookmarks, linkwarden }) => {
    const load = (file) => import(chrome.runtime.getURL(file));
    const { encryptToken } = await load('lib/crypto.js');
    const { setEncryptedProfileToken } = await load('lib/profile-manager.js');
    const token = await encryptToken('demo');
    const profile = (id, name, repo) => ({
      id, name, gitProvider: 'github', owner: 'alice', repo, branch: 'main', filePath: 'bookmarks',
    });
    await chrome.storage.sync.set({
      profiles: { default: profile('default', 'Home', 'my-bookmarks'), work: profile('work', 'Work', 'work-links') },
      onboardingWizardCompleted: true,
      autoSync: false,
      linkwardenEnabled: true,
      linkwardenUrl: linkwarden,
      linkwardenToken: token,
      linkwardenDefaultTags: 'git, docs',
      linkwardenDefaultCollection: '1',
      linkwardenDefaultScreenshot: true,
    });
    await setEncryptedProfileToken('default', token);
    await setEncryptedProfileToken('work', token);
    await chrome.storage.local.set({
      activeProfileId: 'default',
      whatsNewSeenVersion: chrome.runtime.getManifest().version,
    });
    for (const [title, items] of Object.entries(bookmarks)) {
      const folder = await chrome.bookmarks.create({ parentId: '1', title });
      for (const [name, url] of items) await chrome.bookmarks.create({ parentId: folder.id, title: name, url });
      const result = await chrome.runtime.sendMessage({ action: 'push' });
      if (!result?.success) throw new Error(`Push failed: ${JSON.stringify(result)}`);
    }
    await chrome.storage.sync.set({ autoSync: true });
  }, { bookmarks: BOOKMARKS, linkwarden: LINKWARDEN });
}

async function capture(page, base, shot, theme) {
  await page.evaluate((t) => chrome.storage.sync.set({ theme: t }), theme);
  await page.setViewportSize(shot.size);
  // A changed hash alone would not reload the page.
  await page.goto('about:blank');
  await page.goto(base + shot.page);
  await page.waitForLoadState('networkidle');
  if (shot.ready) await page.locator(shot.ready).first().waitFor({ timeout: 10000 });
  if (shot.search) await page.fill('#search-input', shot.search);
  if (shot.center) {
    await page.addStyleTag({
      content: `html{display:flex;align-items:center;justify-content:center;min-height:100vh;background:${theme === 'dark' ? '#0b0f14' : '#e6eaef'}}`
        + `body{width:${shot.center}px;flex:none;min-height:0;border-radius:12px;overflow:hidden;box-shadow:0 8px 40px rgb(0 0 0 / .25)}`,
    });
  }
  await page.waitForTimeout(500);
  const image = await page.screenshot({ animations: 'disabled' });
  return sharp(image).resize(HALF.width, HALF.height).toBuffer();
}

async function main() {
  if (!fs.existsSync(EXTENSION_PATH)) {
    console.error(`Extension not found at ${EXTENSION_PATH}. Run "npm run build:chrome" first.`);
    process.exit(1);
  }

  // A few browsers at a time, one per language.
  const queue = [...languages];
  const worker = async () => {
    for (let language = queue.shift(); language; language = queue.shift()) await renderLanguage(language);
  };
  await Promise.all([worker(), worker(), worker()]);
}

/** One fresh browser per language: a long-running headless browser crashes after some dozen captures. */
async function renderLanguage(language) {
  const launchArgs = [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`];
  if (process.env.CI) launchArgs.push('--no-sandbox', '--disable-dev-shm-usage');
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitsyncmarks-screenshots-'));
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: true,
    deviceScaleFactor: 2,
    args: launchArgs,
  });
  const git = await startFakeGit(context, ['my-bookmarks', 'work-links']);
  try {
    spreadCommitDates(git.repos['my-bookmarks']);
    await stubLinkwarden(context);
    // The optional host permission for the stubbed server cannot be granted without a dialog.
    await context.addInitScript(() => {
      if (globalThis.chrome?.permissions) chrome.permissions.contains = async () => true;
    });
    const serviceWorker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', { timeout: 90000 });
    const base = `chrome-extension://${serviceWorker.url().split('/')[2]}/`;
    const page = await context.newPage();
    await page.goto(`${base}options.html`);
    await page.waitForLoadState('networkidle');
    await seed(page);
    await page.evaluate((l) => chrome.storage.sync.set({ language: l }), language);

    const images = {};
    for (const theme of ['light', 'dark']) {
      for (const shot of SHOTS) {
        await page.goto(`${base}options.html`);
        images[`${theme}-${shot.file}`] = await capture(page, base, shot, theme);
      }
    }

    // Replace the old pictures only when all new ones exist.
    const dir = path.join(STORE_ASSETS, language);
    await fs.promises.mkdir(dir, { recursive: true });
    for (const old of await fs.promises.readdir(dir)) {
      if (/^(chrome|firefox)-.*\.png$/.test(old)) await fs.promises.unlink(path.join(dir, old));
    }
    for (const { file } of SHOTS) {
      const target = path.join(dir, `chrome-${file}.png`);
      const picture = await sharp({ create: { width: HALF.width * 2, height: HALF.height, channels: 3, background: '#fff' } })
        .composite([
          { input: images[`light-${file}`], left: 0, top: 0 },
          { input: images[`dark-${file}`], left: HALF.width, top: 0 },
        ])
        .png({ palette: true, dither: 0 })
        .toBuffer();
      // The stores want 24-bit PNG; with 256 colors these compress to about half the size.
      const { data, info } = await sharp(picture).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      await sharp(data, { raw: info }).png({ compressionLevel: 9 }).toFile(target);
      await fs.promises.copyFile(target, path.join(dir, `firefox-${file}.png`));
    }
    console.log(`${language}: ${SHOTS.length} screenshots`);
  } finally {
    await context.close();
    await git.close();
    await fs.promises.rm(userDataDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
