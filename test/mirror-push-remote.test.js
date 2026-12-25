/**
 * Push mirrors against a fake remote: a mirror follows the primary's additions, renames and
 * deletions, never touches foreign files, and the connection test really checks the access.
 */

import { describe, it, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeBrowser } from './helpers/fake-browser.js';
import { createFakeGitHub } from './helpers/fake-github.js';

let pushToMirrors, testMirrorConnection, createGitProvider;
const realFetch = globalThis.fetch;

before(async () => {
  globalThis.chrome = createFakeBrowser().chrome;
  ({ pushToMirrors, testMirrorConnection } = await import('../lib/mirror-push.js'));
  ({ createGitProvider } = await import('../lib/git-provider.js'));
});

after(() => {
  globalThis.fetch = realFetch;
});

let browser, mirrorRepo;

/** Profile with one mirror (alice/mir); options override the mirror's settings. */
function setup(mirrorOptions = {}) {
  browser = createFakeBrowser();
  globalThis.chrome = browser.chrome;
  browser.sync.profiles = {
    default: {
      name: 'Test', owner: 'alice', repo: 'marks', branch: 'main', filePath: 'bookmarks', gitProvider: 'github',
      mirrors: [{ id: 'm1', owner: 'alice', repo: 'mir', branch: 'main', gitProvider: 'github', ...mirrorOptions }],
    },
  };
  browser.sync.activeProfileId = 'default';
  browser.local.profileTokens = { default: { primary: 'p', mirrors: { m1: 'tok' } } };
  mirrorRepo = createFakeGitHub({ repo: 'mir' });
  globalThis.fetch = mirrorRepo.fetch;
}

/** What a mirror without pushGenerated holds: _index.json counts as a generated file. */
const mirrored = (...titles) => Object.keys(payload(...titles)).filter((p) => !p.endsWith('/_index.json')).sort();

const bookmark = (title) => JSON.stringify({ title, url: `https://${title}.test/` });

/** Primary file map with the given toolbar bookmarks. */
function payload(...titles) {
  const files = {
    'bookmarks/_index.json': '{"version":2}',
    'bookmarks/toolbar/_order.json': JSON.stringify(titles.map((t) => `${t}.json`)),
  };
  for (const t of titles) files[`bookmarks/toolbar/${t}.json`] = bookmark(t);
  return files;
}

const mirrorState = () => browser.local.syncState.default.mirrors.m1;

/** Files somebody else put into the mirror repository. */
async function seedMirror(files) {
  const api = createGitProvider({ provider: 'github', token: 't', owner: 'alice', repo: 'mir', branch: 'main' });
  await api.atomicCommit('seed', files);
}

describe('pushToMirrors', () => {
  beforeEach(() => setup());

  it('sends deletions and renames', async () => {
    await pushToMirrors('default', payload('keep', 'old'), 'c1', 'msg');
    await pushToMirrors('default', payload('keep', 'new'), 'c2', 'msg');
    assert.equal(mirrorState().lastError, null);
    assert.deepEqual(Object.keys(mirrorRepo.files()).sort(), mirrored('keep', 'new'));
  });

  it('removes a deleted folder including its _order.json', async () => {
    const withFolder = {
      ...payload('keep'),
      'bookmarks/other/dir/_order.json': '["x.json"]',
      'bookmarks/other/dir/x.json': bookmark('x'),
    };
    await pushToMirrors('default', withFolder, 'c1', 'msg');
    await pushToMirrors('default', payload('keep'), 'c2', 'msg');
    assert.deepEqual(Object.keys(mirrorRepo.files()).sort(), mirrored('keep'));
  });

  it('never deletes files outside the bookmarks, generated, settings or backup files', async () => {
    const foreign = {
      'notes.json': '{}',
      'bookmarks-old/toolbar/a.json': '{}',
      'bookmarks/notes.json': '{}',
      'bookmarks/toolbar/readme.txt': 'x',
      'bookmarks/README.md': '# r',
      'bookmarks/profiles/pc/settings.enc': 'enc',
      'backups/bitwarden/vault.json.enc': 'enc',
    };
    await seedMirror(foreign);
    await pushToMirrors('default', payload('keep'), 'c1', 'msg');
    const files = mirrorRepo.files();
    for (const path of Object.keys(foreign)) assert.equal(files[path], foreign[path], path);
  });

  it('refuses to empty the mirror when the source has no bookmarks', async () => {
    await pushToMirrors('default', payload('a', 'b'), 'c1', 'msg');
    await pushToMirrors('default', payload(), 'c2', 'msg');
    assert.match(mirrorState().lastError, /no bookmarks/);
    assert.ok(mirrorRepo.files()['bookmarks/toolbar/a.json']);
    assert.equal(mirrorState().lastPushedCommitSha, 'c1');
  });

  it('builds the generated files when the option is on', async () => {
    setup({ pushGenerated: true });
    await pushToMirrors('default', payload('a'), 'c1', 'msg');
    assert.match(mirrorRepo.files()['bookmarks/README.md'], /a\.test/);
    assert.ok(mirrorRepo.files()['bookmarks/bookmarks.html']);
  });

  it('adds the encrypted settings when the option is on', async () => {
    setup({ pushSettings: true });
    browser.sync.syncSettingsToGit = true;
    browser.local.settingsSyncPassword = 'pw';
    browser.local.settingsSyncClientName = 'pc';
    await pushToMirrors('default', payload('a'), 'c1', 'msg');
    assert.ok(mirrorRepo.files()['bookmarks/profiles/pc/settings.enc']);
  });

  it('writes neither generated nor settings files with the options off', async () => {
    browser.sync.syncSettingsToGit = true;
    browser.local.settingsSyncPassword = 'pw';
    browser.local.settingsSyncClientName = 'pc';
    await pushToMirrors('default', payload('a'), 'c1', 'msg');
    assert.deepEqual(Object.keys(mirrorRepo.files()).sort(), mirrored('a'));
  });
});

describe('testMirrorConnection', () => {
  const mirror = { id: 'm1', owner: 'alice', repo: 'mir' };
  beforeEach(() => setup());

  it('accepts a valid token and an existing repository', async () => {
    assert.deepEqual(await testMirrorConnection('default', mirror, 'tok'), { ok: true, message: 'OK' });
  });

  it('rejects an invalid token', async () => {
    globalThis.fetch = async () => new Response('{"message":"Bad credentials"}', { status: 401 });
    const result = await testMirrorConnection('default', mirror, 'bad');
    assert.equal(result.ok, false);
  });

  it('rejects a repository that cannot be read', async () => {
    const result = await testMirrorConnection('default', { ...mirror, repo: 'nope' }, 'tok');
    assert.equal(result.ok, false);
    assert.match(result.message, /alice\/nope/);
  });
});
