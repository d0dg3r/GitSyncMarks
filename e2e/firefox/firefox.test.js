/**
 * Whole flows in a real Firefox, against the in-memory Git host. No account, no network.
 * Playwright cannot load extensions in Firefox, so this talks to geckodriver directly.
 *
 * Usage: npm run test:firefox   (needs firefox and geckodriver in PATH)
 * The tested package is build/firefox; only a fetch redirect to the local Git host is added.
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { startFakeServer } = require('../helpers/fake-git-server.js');

const ADDON_ID = 'gitsyncmarks@d0dg3r';
const UUID = '3f1d2c4b-5a69-4788-9a0b-1c2d3e4f5a6b';
const BASE = `moz-extension://${UUID}`;
const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf';

let git;
let driver;
let driverUrl;
let session;
let dir;

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});

async function wd(method, route, body) {
  const res = await fetch(`${driverUrl}${route}`, {
    method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body),
  });
  const { value } = await res.json();
  if (value?.error) throw new Error(`${value.error}: ${value.message}`);
  return value;
}
const on = (method, route, body) => wd(method, `/session/${session}${route}`, body);

/** Run a function in the current extension page; promises are awaited. */
const run = (fn, ...args) => on('POST', '/execute/sync', { script: `return (${fn})(...arguments)`, args });

/* global Services, gBrowser */
/** WebDriver may not navigate to extension pages, so the browser window itself opens them. */
async function open(page) {
  const url = `${BASE}/${page}`;
  await on('POST', '/moz/context', { context: 'chrome' });
  await run((u) => {
    const principal = Services.scriptSecurityManager.getSystemPrincipal();
    gBrowser.selectedTab = gBrowser.addTab(u, { triggeringPrincipal: principal });
    gBrowser.removeAllTabsBut(gBrowser.selectedTab, { animate: false, skipWarnAboutClosingTabs: true });
  }, url);
  await on('POST', '/moz/context', { context: 'content' });
  await until(`${page} to load`, async () => {
    const [handle] = await on('GET', '/window/handles');
    await on('POST', '/window', { handle });
    return run((u) => location.href.startsWith(u) && document.readyState === 'complete', url);
  });
}

async function until(what, check, timeout = 20000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try {
      last = await check();
      if (last) return last;
    } catch (err) {
      last = err;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${what}; last: ${last}`);
}

const visible = (css) => run((c) => !!document.querySelector(c)?.checkVisibility({ visibilityProperty: true }), css);
const state = () => run(() => document.querySelector('#status-area')?.dataset.state);
const find = async (css) => (await on('POST', '/element', { using: 'css selector', value: css }))[ELEMENT];

async function click(css) {
  await until(`${css} to be clickable`, async () => {
    if (!await visible(css)) return false;
    await on('POST', `/element/${await find(css)}/click`, {});
    return true;
  });
}

async function fill(css, text) {
  const id = await until(css, async () => await visible(css) && find(css));
  await on('POST', `/element/${id}/clear`, {});
  await on('POST', `/element/${id}/value`, { text });
}

const add = (props) => run((p) => browser.bookmarks.create(p), props);
const bookmark = (title, parentId = 'toolbar_____') =>
  add({ parentId, title, url: `https://${title.toLowerCase()}.test/` });

/** Titles in a root folder, in order; separators as "---". */
const titlesIn = (id) => run(async (i) =>
  (await browser.bookmarks.getChildren(i)).map((n) => (n.type === 'separator' ? '---' : n.title)), id);

async function clearBookmarks() {
  await run(async () => {
    for (const root of ['toolbar_____', 'menu________', 'unfiled_____']) {
      for (const node of await browser.bookmarks.getChildren(root)) await browser.bookmarks.removeTree(node.id);
    }
  });
}

/** On a slow computer the tiles are visible before the page reacts to them, so click until the area opens. */
async function openArea(area) {
  await until(`the area ${area}`, async () => {
    if (await visible(`#area-${area}`)) return true;
    await on('POST', `/element/${await find(`.tile[data-area="${area}"]`)}/click`, {});
    return visible(`#area-${area}`);
  });
}

async function connect(repo) {
  await openArea('conn');
  await fill('#token', 'ghp_test');
  await fill('#owner', 'alice');
  await fill('#repo', repo);
  await run(() => document.activeElement.blur());
  await until('the connection to be saved', () => run(() => !!document.querySelector('.toast.visible.success')));
  await click('#drawer-close');
  await until('the sync button', () => visible('#sync-btn'));
}

async function pushAll() {
  await click('#push-btn');
  await click('#app-dialog-confirm');
  await until('the push to finish', async () => await state() === 'ok');
}

async function sync() {
  await until('the sync button to be enabled', () => run(() => !document.querySelector('#sync-btn').disabled));
  await click('#sync-btn');
  await until('the sync to finish', async () => !await visible('#sync-spinner'));
}

const pathOf = (repo, title) =>
  Object.entries(git.repos[repo].files()).find(([, text]) => text.includes(`"${title}"`))[0];

/** Unpacked copy of build/firefox whose requests to GitHub go to the local Git host. */
function testCopy() {
  const copy = path.join(dir, 'addon');
  fs.cpSync(path.join(__dirname, '../../build/firefox'), copy, { recursive: true });
  fs.writeFileSync(path.join(copy, 'redirect.js'),
    `{ const real = globalThis.fetch.bind(globalThis);
       globalThis.fetch = (url, init) => real(String(url).replace('https://api.github.com', '${git.url}'), init); }`);
  const manifestPath = path.join(copy, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.background.scripts.unshift('redirect.js');
  manifest.host_permissions.push('http://127.0.0.1/*');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  for (const page of ['options.html', 'popup.html']) {
    const file = path.join(copy, page);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('<head>', '<head><script src="redirect.js"></script>'));
  }
  return copy;
}

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitsyncmarks-firefox-'));
  git = await startFakeServer(['home', 'work']);
  const port = await freePort();
  driverUrl = `http://127.0.0.1:${port}`;
  driver = spawn('geckodriver', ['--port', String(port), '--websocket-port', '0', '--profile-root', dir, '--allow-system-access'], { stdio: 'ignore' });
  await until('geckodriver', async () => (await wd('GET', '/status')).ready);
  ({ sessionId: session } = await wd('POST', '/session', {
    capabilities: {
      alwaysMatch: {
        'moz:firefoxOptions': {
          args: ['-headless', '--width=1280', '--height=1000'],
          prefs: {
            'extensions.webextensions.uuids': JSON.stringify({ [ADDON_ID]: UUID }),
            'intl.locale.requested': 'en-US',
          },
        },
      },
    },
  }));
  await on('POST', '/moz/addon/install', { path: testCopy(), temporary: true });
  await open('options.html');
  await click('#onboarding-wizard-skip-btn');
  await until('the start page', () => visible('.tile'));
  await clearBookmarks();
}, { timeout: 90000 });

after(async () => {
  if (session) await wd('DELETE', `/session/${session}`).catch(() => {});
  driver?.kill();
  await git?.close();
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

test('connect and upload: toolbar and menu arrive, separators stay local', async () => {
  await bookmark('Alpha');
  await add({ parentId: 'toolbar_____', type: 'separator' });
  await bookmark('Omega');
  await bookmark('Menu', 'menu________');
  await connect('home');
  await pushAll();
  assert.deepEqual(git.titles('home'), ['Alpha', 'Menu', 'Omega']);
  assert.deepEqual(await titlesIn('toolbar_____'), ['Alpha', '---', 'Omega']);
});

test('a change from another device arrives and separators keep their place', async () => {
  const folder = path.posix.dirname(pathOf('home', 'Alpha'));
  const order = JSON.parse(git.repos.home.files()[`${folder}/_order.json`]);
  await git.commit('home', {
    [`${folder}/beta.json`]: JSON.stringify({ title: 'Beta', url: 'https://beta.test/' }),
    [`${folder}/_order.json`]: JSON.stringify([...order, 'beta.json']),
  });
  await bookmark('Gamma');
  await sync();
  await until('both sides to match', async () =>
    (await titlesIn('toolbar_____')).includes('Beta') && git.titles('home').includes('Gamma'));
  const titles = await titlesIn('toolbar_____');
  assert.deepEqual(titles.slice(0, 3), ['Alpha', '---', 'Omega']);
  assert.deepEqual([...titles].sort(), ['---', 'Alpha', 'Beta', 'Gamma', 'Omega']);
  assert.deepEqual(git.titles('home'), ['Alpha', 'Beta', 'Gamma', 'Menu', 'Omega']);
});

test('a conflict is shown in the popup and solved per bookmark', async () => {
  await git.commit('home', {
    [pathOf('home', 'Alpha')]: JSON.stringify({ title: 'Remote title', url: 'https://alpha.test/' }),
  });
  await run(async () => {
    const [node] = await browser.bookmarks.search({ title: 'Alpha' });
    await browser.bookmarks.update(node.id, { title: 'Local title' });
  });
  await open('popup.html');
  await sync();
  await until('the conflict', () => visible('#conflict-box'));
  assert.ok((await titlesIn('toolbar_____')).includes('Local title'));
  assert.ok(git.titles('home').includes('Remote title'));
  await run(() => document.querySelectorAll('.conflict-file button')[1].click());
  await until('the repository title', async () => (await titlesIn('toolbar_____')).includes('Remote title'));
});

test('switching profiles keeps the bookmarks apart', async () => {
  await open('options.html');
  await openArea('prof');
  await click('#profile-add-btn');
  await fill('#app-dialog-input', 'Work');
  await click('#app-dialog-confirm');
  await until('the new profile', () =>
    run(() => document.querySelector('#profile-select')?.selectedOptions[0]?.textContent === 'Work'));
  await click('#drawer-close');
  await connect('work');
  await clearBookmarks();
  await bookmark('Office');
  await pushAll();
  assert.deepEqual(git.titles('work'), ['Office']);

  await open('popup.html');
  await until('the profile list', () => visible('#profile-select'));
  await run(() => {
    const select = document.querySelector('#profile-select');
    select.value = [...select.options].find((o) => o.textContent === 'Default').value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await click('#app-dialog-confirm');
  await until('the bookmarks of the first profile', async () => (await titlesIn('toolbar_____')).includes('Omega'));
  assert.ok(!(await titlesIn('toolbar_____')).includes('Office'));
  assert.deepEqual(git.titles('work'), ['Office']);
  assert.deepEqual(git.titles('home'), ['Beta', 'Gamma', 'Menu', 'Omega', 'Remote title']);
  for (const repo of Object.values(git.repos)) assert.deepEqual(repo.unknownRoutes, []);
});
