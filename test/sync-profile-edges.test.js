/**
 * Regressions around the edges of sync and profiles: deletions pushed on top of another device's
 * changes, profiles that vanish while in use, and tokens that must stay with their server.
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeBrowser } from './helpers/fake-browser.js';
import { createFakeGitHub } from './helpers/fake-github.js';
import { installNetwork, commitTo, bookmarkFile, remoteTitles, seedProfiles } from './helpers/fake-network.js';

globalThis.chrome = createFakeBrowser().chrome;
console.log = () => {};
console.warn = () => {};

const core = await import('../lib/sync-core.js');
const pm = await import('../lib/profile-manager.js');
const { switchProfile } = await import('../lib/profile-switch.js');
const { countParkedChanges } = await import('../lib/profile-switch-logic.js');
const { getLocalFileMap, importSettingsJson } = await import('../lib/sync-settings.js');
const { testMirrorConnection } = await import('../lib/mirror-push.js');
const { getLatestLocalBackupInfo } = await import('../lib/local-backup.js');
const { commitBookmarkChanges } = await import('../lib/commit-bookmarks.js');
const { GitHubError } = await import('../lib/github-api.js');
const { GiteaAPI } = await import('../lib/providers/gitea-api.js');
const { GitLabAPI } = await import('../lib/providers/gitlab-api.js');

let browser;
let work;
let home;

const add = (title) => browser.bookmarks.create({ parentId: '1', title, url: `https://${title.toLowerCase()}.test/` });
const titles = () => browser.bookmarks.toolbarBookmarks().map((b) => b.title).sort();
const pathOf = (files, part) => Object.keys(files).find((p) => p.includes(part));

beforeEach(() => {
  browser = createFakeBrowser();
  globalThis.chrome = browser.chrome;
  work = createFakeGitHub({ repo: 'work' });
  home = createFakeGitHub({ repo: 'home' });
  installNetwork({ 'alice/work': work, 'alice/home': home });
  seedProfiles(browser, { work: 'work', home: 'home' });
});

describe('pending local deletions', () => {
  it('do not hide what another device changed in the same commit', async () => {
    await add('Base');
    await core.sync();
    await commitTo(work, 'alice/work', {
      [pathOf(work.files(), 'base')]: bookmarkFile('BaseEdited', 'https://base.test/'),
      'bookmarks/toolbar/extra_x.json': bookmarkFile('Extra'),
      'bookmarks/toolbar/other_y.json': bookmarkFile('Other'),
    });
    await pm.addPendingLocalDeletes(['extra_x.json']);

    assert.equal((await core.sync()).success, true);
    assert.deepEqual(titles(), ['BaseEdited', 'Other']);
    assert.equal(remoteTitles(work).includes('Extra'), false);

    const commits = () => work.requests.filter((r) => /^POST .*\/git\/commits$/.test(r)).length;
    await core.sync(); // may still complete the order file the other device left out
    const before = commits();
    assert.equal((await core.sync()).success, true);
    assert.equal(commits(), before, 'nothing is left to push');
    assert.deepEqual(titles(), ['BaseEdited', 'Other']);
    assert.deepEqual([...remoteTitles(work)].sort(), ['BaseEdited', 'Other']);
  });

  it('are forgotten once both sides agree', async () => {
    await add('Base');
    await core.sync();
    const node = await add('Foo');
    const files = await getLocalFileMap('bookmarks', {});
    const path = pathOf(files, 'foo');
    await browser.chrome.bookmarks.remove(node.id);
    await pm.addPendingLocalDeletes([path.split('/').pop()]);
    await core.sync();
    assert.deepEqual(await pm.getPendingLocalDeletes(), []);

    await commitTo(work, 'alice/work', { [path]: files[path] });
    await core.sync();
    assert.deepEqual(titles(), ['Base', 'Foo']);
  });
});

describe('the active profile disappears', () => {
  it('sync waits for a choice, and the switch keeps a backup that can be restored', async () => {
    await add('WorkA');
    await core.sync();
    delete browser.sync.profiles.work;

    const status = await core.getSyncStatus();
    assert.equal(status.profileMissing, true);
    assert.equal(status.configured, false);
    assert.equal((await core.sync()).success, false);
    assert.equal((await core.push()).success, false);
    assert.equal((await core.restoreLocalBackup()).success, false);

    assert.equal((await switchProfile('home')).success, true);
    assert.deepEqual(titles(), []);
    assert.ok(await getLatestLocalBackupInfo());
    assert.equal((await core.restoreLocalBackup()).success, true);
    assert.deepEqual(titles(), ['WorkA']);
  });

  it('a settings import without it never writes its bookmarks to another repository', async () => {
    await switchProfile('home');
    await add('HomeA');
    await core.sync();
    await switchProfile('work');
    await add('WorkA');
    await core.sync();

    await importSettingsJson(JSON.stringify({ activeProfileId: 'home', profiles: { home: browser.sync.profiles.home } }));
    await core.sync();
    assert.deepEqual([...remoteTitles(home)], ['HomeA']);
    assert.deepEqual(titles(), ['WorkA']);

    await switchProfile('home');
    assert.deepEqual(titles(), ['HomeA']);
  });

  it('a new device takes a synced profile over its own default', async () => {
    await pm.setActiveProfileId('default');
    assert.ok(['work', 'home'].includes(await pm.getActiveProfileId()));
    assert.notEqual(await pm.getActiveProfile(), null);
  });

  it('settings for it are refused instead of dropped', async () => {
    await assert.rejects(pm.saveProfile('gone', { owner: 'x' }));
  });
});

it('counts bookmarks of a parked profile that were never uploaded', () => {
  const a = bookmarkFile('A');
  const files = { 'bookmarks/toolbar/a_1.json': a, 'bookmarks/toolbar/b_2.json': bookmarkFile('B'), 'bookmarks/toolbar/_order.json': '["a_1.json","b_2.json"]' };
  assert.equal(countParkedChanges(null), 0);
  assert.equal(countParkedChanges({ files, base: null }), 2);
  assert.equal(countParkedChanges({ files, base: { 'bookmarks/toolbar/a_1.json': { sha: 's', content: a } } }), 1);
});

describe('tokens stay with their server', () => {
  const mirror = { id: 'm1', gitProvider: 'gitea', serverUrl: 'https://git.example', owner: 'a', repo: 'b', branch: 'main' };

  beforeEach(async () => {
    browser.sync.profiles.work.mirrors = [mirror];
    await pm.setEncryptedProfileToken('work', 'MIRROR', 'm1');
  });

  it('when an imported profile points to another server', async () => {
    const moved = { ...browser.sync.profiles.work, gitProvider: 'gitea', serverUrl: 'https://other.example' };
    moved.mirrors = [{ ...mirror, serverUrl: 'https://other.example' }];
    await importSettingsJson(JSON.stringify({ profiles: { work: moved } }));
    assert.equal(await pm.getEncryptedProfileToken('work'), '');
    assert.equal(await pm.getEncryptedProfileToken('work', 'm1'), '');
  });

  it('but survive an import for the same server', async () => {
    const before = await pm.getEncryptedProfileToken('work');
    assert.ok(before);
    await importSettingsJson(JSON.stringify({ profiles: { work: { ...browser.sync.profiles.work, branch: 'next' } } }));
    assert.equal(await pm.getEncryptedProfileToken('work'), before);
    assert.equal(await pm.getEncryptedProfileToken('work', 'm1'), 'MIRROR');
  });

  it('when a profile is saved with another server', async () => {
    await pm.saveProfile('work', { gitProvider: 'gitea', serverUrl: 'https://other.example' });
    assert.equal(await pm.getEncryptedProfileToken('work'), '');
  });

  it('when a mirror with a changed server is tested', async () => {
    let requests = 0;
    globalThis.fetch = async () => { requests += 1; return new Response('{}', { status: 401 }); };
    const result = await testMirrorConnection('work', { ...mirror, serverUrl: 'https://other.example' });
    assert.equal(result.ok, false);
    assert.equal(requests, 0);
  });
});

describe('a branch that moved is not overwritten', () => {
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
  const setup = { token: 't', owner: 'a', repo: 'b', branch: 'main', serverUrl: 'https://git.example' };

  for (const [name, Api] of [['Gitea', GiteaAPI], ['GitLab', GitLabAPI]]) {
    it(`${name} refuses the commit`, async () => {
      const writes = [];
      const api = new Api(setup);
      api.getLatestCommitSha = async () => 'new-head';
      api.getCommit = async () => ({ sha: 'new-head', treeSha: 'tree' });
      api.getRecursiveTreeForCommit = async () => ({ tree: [] });
      globalThis.fetch = async (url, init) => {
        if (init?.method && init.method !== 'GET') writes.push(String(url));
        return json({});
      };
      await assert.rejects(
        commitBookmarkChanges(api, 'm', { a: '1', b: null }, null, { expectedParentSha: 'old-head' }),
        (err) => /** @type {any} */ (err).remoteMoved === true
      );
      assert.deepEqual(writes, []);
    });
  }

  it('the file-by-file fallback does not run either', async () => {
    let commits = 0;
    const api = /** @type {any} */ ({
      providerId: 'gitea',
      getLatestCommitSha: async () => 'new-head',
      atomicCommit: async () => { commits += 1; throw new GitHubError('modified in the meantime', 409); },
    });
    await assert.rejects(
      commitBookmarkChanges(api, 'm', { a: '1' }, null, { expectedParentSha: 'old-head' }),
      (err) => /** @type {any} */ (err).remoteMoved === true
    );
    assert.equal(commits, 1);
  });
});
