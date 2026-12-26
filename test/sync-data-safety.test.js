/**
 * Data-loss regressions: the real sync engine against a fake browser and fake GitHub repos.
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeBrowser } from './helpers/fake-browser.js';
import { createFakeGitHub } from './helpers/fake-github.js';
import { installNetwork, commitTo, bookmarkFile, remoteTitles, seedProfiles } from './helpers/fake-network.js';

globalThis.chrome = createFakeBrowser().chrome;
for (const level of ['log', 'warn', 'error']) console[level] = () => {};
const core = await import('../lib/sync-core.js');
const pm = await import('../lib/profile-manager.js');
const { switchProfile } = await import('../lib/profile-switch.js');
const { restoreFromCommit } = await import('../lib/sync-history.js');

let browser;
let work;
let home;
let net;

const add = (title, parentId = '1') =>
  browser.bookmarks.create({ parentId, title, url: `https://${title.toLowerCase()}.test/` });
const titles = () => browser.bookmarks.toolbarBookmarks().map((b) => b.title).sort();
const remove = async (title) => {
  const node = browser.bookmarks.toolbarSnapshot().find((b) => b.title === title);
  await chrome.bookmarks.remove(node.id);
};
const otherDevice = (files, repo = work, key = 'alice/work') => commitTo(repo, key, files);
const offline = (repoName) => (method, url) => {
  if (url.pathname.includes(`/${repoName}`)) throw new TypeError('Failed to fetch');
  return null;
};
const syncOk = async () => {
  const result = await core.sync();
  assert.equal(result.success, true, result.message);
  return result;
};

beforeEach(() => {
  browser = createFakeBrowser();
  globalThis.chrome = browser.chrome;
  work = createFakeGitHub({ repo: 'work' });
  home = createFakeGitHub({ repo: 'home' });
  net = installNetwork({ 'alice/work': work, 'alice/home': home });
  seedProfiles(browser, { work: 'work', home: 'home' });
});

describe('merge with a failing or slow commit', () => {
  it('keeps unpushed local bookmarks when the commit fails', async () => {
    await add('Base');
    await syncOk();
    await add('Local');
    await otherDevice({ 'bookmarks/toolbar/remote_x.json': bookmarkFile('Remote') });
    work.failNext('POST', '/git/commits', 502);
    assert.equal((await core.sync()).success, false);
    await syncOk();
    assert.deepEqual(titles(), ['Base', 'Local', 'Remote']);
    await syncOk();
    assert.deepEqual(remoteTitles(work), ['Base', 'Local', 'Remote']);
  });

  it('keeps a bookmark added while the merge commit is running', async () => {
    await add('Base');
    await syncOk();
    await add('Local');
    await otherDevice({ 'bookmarks/toolbar/remote_x.json': bookmarkFile('Remote') });
    let done = false;
    net.hook.before = async (method, url) => {
      if (!done && method === 'POST' && url.pathname.endsWith('/git/commits')) {
        done = true;
        await add('During');
      }
      return null;
    };
    await syncOk();
    await syncOk();
    assert.deepEqual(titles(), ['Base', 'During', 'Local', 'Remote']);
    assert.deepEqual(remoteTitles(work), ['Base', 'During', 'Local', 'Remote']);
  });

  it('reports a moved remote for a retry instead of writing single files over it', async () => {
    await add('Base');
    await syncOk();
    await add('Local');
    let moved = false;
    let fetched = false;
    net.hook.before = async (method, url) => {
      // The commit reads the branch head again; by then another device has pushed.
      if (!moved && method === 'GET' && url.pathname.endsWith('/ref/heads/main') && fetched) {
        moved = true;
        await otherDevice({ 'bookmarks/toolbar/remote_x.json': bookmarkFile('Remote') });
      }
      if (url.pathname.includes('/git/trees/')) fetched = true;
      return null;
    };
    const result = await core.sync();
    assert.equal(result.remoteMoved, true);
    assert.equal(net.calls.some((c) => c.startsWith('PUT')), false);
    await syncOk();
    assert.deepEqual(remoteTitles(work), ['Base', 'Local', 'Remote']);
  });

  it('does not bring back a bookmark that both devices had added and one deleted', async () => {
    await add('Base');
    await syncOk();
    await add('Same');
    const snapshot = work.files();
    await syncOk();
    const withSame = Object.fromEntries(Object.entries(work.files()).filter(([p, c]) => snapshot[p] !== c));
    // Second device: same base as before, same bookmark added by hand.
    const state = browser.local.syncState.work;
    for (const path of Object.keys(withSame)) {
      if (path in snapshot && state.lastSyncFiles[path]) state.lastSyncFiles[path].content = snapshot[path];
      else delete state.lastSyncFiles[path];
    }
    await syncOk();
    await remove('Same');
    await syncOk();
    assert.deepEqual(titles(), ['Base']);
    assert.deepEqual(remoteTitles(work), ['Base']);
  });
});

describe('interrupted apply', () => {
  it('undoes the partial tree and merges again, keeping local edits', async () => {
    await add('Base');
    await syncOk();
    await add('Local');
    await otherDevice({ 'bookmarks/toolbar/remote_x.json': bookmarkFile('Remote') });
    // The worker dies after the tree was partly rewritten.
    const files = await (await import('../lib/sync-settings.js')).getLocalFileMap('bookmarks', {});
    await remove('Base');
    browser.local.applyInProgress = {
      profileId: 'work', startedAt: 1, recover: { mode: 'merge', files, basePath: 'bookmarks' },
    };
    await add('AfterCrash');
    await syncOk();
    assert.deepEqual(titles(), ['AfterCrash', 'Base', 'Local', 'Remote']);
    assert.deepEqual(remoteTitles(work), ['AfterCrash', 'Base', 'Local', 'Remote']);
  });
});

describe('remote files the browser cannot hold', () => {
  it('settles after one sync and never deletes them on the remote', async () => {
    await add('Base');
    await syncOk();
    const create = chrome.bookmarks.create;
    chrome.bookmarks.create = async (node) => {
      if (node.url?.startsWith('place:')) throw new Error('Invalid URL.');
      return create(node);
    };
    const path = 'bookmarks/toolbar/smart_1.json';
    await otherDevice({ [path]: JSON.stringify({ title: 'Smart', url: 'place:sort=8' }) });
    await syncOk();
    const backups = browser.local.localBackups.length;
    for (let i = 0; i < 3; i += 1) assert.equal((await syncOk()).message, (await syncOk()).message);
    assert.equal(browser.local.localBackups.length, backups);
    await add('Later');
    await syncOk();
    assert.ok(path in work.files());
    assert.deepEqual(remoteTitles(work), ['Base', 'Later', 'Smart']);
  });

  it('normalizes a hand-written file name once', async () => {
    await add('Base');
    await syncOk();
    await otherDevice({ 'bookmarks/toolbar/my-link.json': bookmarkFile('Hand') });
    await syncOk();
    await syncOk();
    const head = JSON.stringify(work.files());
    await syncOk();
    assert.equal(JSON.stringify(work.files()), head);
    assert.deepEqual(titles(), ['Base', 'Hand']);
    assert.deepEqual(remoteTitles(work), ['Base', 'Hand']);
  });
});

describe('profile switch', () => {
  it('does not push a bulk deletion that the guard blocked', async () => {
    for (let i = 0; i < 20; i += 1) await add(`Item${i}`);
    await syncOk();
    for (let i = 1; i < 20; i += 1) await remove(`Item${i}`);
    const result = await switchProfile('home');
    assert.equal(result.success, true);
    assert.ok(result.warning);
    assert.equal(remoteTitles(work).length, 20);
    await switchProfile('work');
    assert.deepEqual(titles(), ['Item0']);
    assert.equal((await core.sync()).conflict, true);
  });

  it('keeps bookmarks added while the repository is unreachable', async () => {
    await add('Base');
    await syncOk();
    await add('Offline');
    net.hook.before = offline('work');
    assert.equal((await switchProfile('home')).success, true);
    assert.deepEqual(titles(), []);
    net.hook.before = null;
    await switchProfile('work');
    assert.deepEqual(titles(), ['Base', 'Offline']);
    await syncOk();
    assert.deepEqual(remoteTitles(work), ['Base', 'Offline']);
  });

  it('merges parked bookmarks with what other devices pushed meanwhile', async () => {
    await add('Base');
    await syncOk();
    await add('Offline');
    net.hook.before = offline('work');
    await switchProfile('home');
    net.hook.before = null;
    await otherDevice({ 'bookmarks/toolbar/remote_x.json': bookmarkFile('Remote') });
    await switchProfile('work');
    await syncOk();
    assert.deepEqual(titles(), ['Base', 'Offline', 'Remote']);
    assert.deepEqual(remoteTitles(work), ['Base', 'Offline', 'Remote']);
  });

  it('shows an empty tree for an empty target and does not push the old profile there', async () => {
    await add('Work1');
    await syncOk();
    await switchProfile('home');
    assert.deepEqual(titles(), []);
    await core.sync();
    assert.deepEqual(remoteTitles(home), []);
  });

  it('stays on the current profile when the target cannot be loaded', async () => {
    await add('Work1');
    await syncOk();
    net.hook.before = offline('home');
    const result = await switchProfile('home');
    assert.equal(result.success, false);
    assert.equal(await pm.getActiveProfileId(), 'work');
    assert.deepEqual(titles(), ['Work1']);
  });

  it('uploads normal changes before switching', async () => {
    await add('Base');
    await syncOk();
    await add('New');
    const result = await switchProfile('home');
    assert.deepEqual(result, { success: true, warning: undefined });
    assert.deepEqual(remoteTitles(work), ['Base', 'New']);
  });

  it('ignores an active profile that arrives from another device', async () => {
    await add('Work1');
    await syncOk();
    browser.sync.activeProfileId = 'home';
    await syncOk();
    assert.equal(await pm.getActiveProfileId(), 'work');
    assert.deepEqual(remoteTitles(home), []);
  });

  it('never restores a backup of another profile', async () => {
    await add('Work1');
    await syncOk();
    await switchProfile('home');
    const result = await core.restoreLocalBackup();
    // The only "home" backup-able state is empty, so nothing of "work" may appear.
    assert.equal(result.success, false);
    assert.deepEqual(titles(), []);
  });
});

describe('changed sync target', () => {
  for (const change of [{ branch: 'other' }, { gitProvider: 'gitea', serverUrl: 'https://git.test' }]) {
    it(`drops the merge base when ${Object.keys(change).join(' and ')} changes`, async () => {
      await add('Base');
      await syncOk();
      await pm.saveProfile('work', change);
      assert.equal((await pm.getSyncState('work')).lastSyncFiles, null);
    });
  }

  it('asks instead of merging when the profile was repointed by another device', async () => {
    await add('Base');
    await syncOk();
    await otherDevice({ 'bookmarks/toolbar/h_1.json': bookmarkFile('Home') }, home, 'alice/home');
    browser.sync.profiles.work.repo = 'home';
    const result = await core.sync();
    assert.equal(result.conflict, true);
    assert.deepEqual(titles(), ['Base']);
    assert.deepEqual(remoteTitles(home), ['Home']);
  });
});

describe('Linkwarden folder with "push to Git" off', () => {
  it('stays out of the repository and survives a pull', async () => {
    Object.assign(browser.sync, { linkwardenSyncEnabled: true, linkwardenSyncParent: 'toolbar', linkwardenSyncPushToGit: false });
    await add('Base');
    const folder = await chrome.bookmarks.create({ parentId: '1', title: 'Linkwarden' });
    await add('Secret', folder.id);
    await syncOk();
    assert.deepEqual(remoteTitles(work), ['Base']);
    await otherDevice({ 'bookmarks/toolbar/remote_x.json': bookmarkFile('Remote') });
    await syncOk();
    const [kept] = await chrome.bookmarks.getSubTree(folder.id).catch(() => [null]);
    assert.equal(kept?.children?.[0]?.title, 'Secret');
  });
});

describe('history restore', () => {
  it('takes a local backup first', async () => {
    await add('One');
    await syncOk();
    const first = (await pm.getSyncState('work')).lastCommitSha;
    await add('Two');
    await syncOk();
    assert.equal((await restoreFromCommit(first)).success, true);
    assert.deepEqual(titles(), ['One']);
    assert.equal(browser.local.localBackups[0].reason, 'before-history-restore');
    await syncOk();
    assert.deepEqual(remoteTitles(work), ['One']);
  });
});

describe('another root folder takes part in sync', () => {
  const accountBar = { id: '50', title: 'Bookmarks bar', folderType: 'bookmarks-bar', syncing: true };

  it('asks instead of deleting when an empty account bar replaces the local one', async () => {
    await add('Base');
    await syncOk();
    browser.bookmarks.addRootFolder(accountBar);
    await add('New', '50');
    const result = await core.sync();
    assert.equal(result.conflict, true);
    assert.deepEqual(remoteTitles(work), ['Base']);
  });

  it('asks after an update from a version that synced both bars as one', async () => {
    await add('Base');
    await syncOk();
    delete browser.local.syncRootIds;
    browser.bookmarks.addRootFolder(accountBar);
    await add('New', '50');
    assert.equal((await core.sync()).conflict, true);
    assert.deepEqual(remoteTitles(work), ['Base']);
  });

  it('keeps the base after an update when there is only one bar', async () => {
    await add('Base');
    await syncOk();
    delete browser.local.syncRootIds;
    await add('Local');
    await syncOk();
    assert.deepEqual(remoteTitles(work), ['Base', 'Local']);
  });
});
