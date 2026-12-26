/** Importing bookmark and settings files. */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeBrowser } from './helpers/fake-browser.js';

/** Just enough IndexedDB to keep the token key in memory. */
const stored = new Map();
const request = (result) => {
  const req = { result };
  setTimeout(() => { req.onsuccess?.({ target: req }); req.oncomplete?.(); });
  return req;
};
globalThis.indexedDB = {
  open: () => request({
    objectStoreNames: { contains: () => true },
    createObjectStore() {},
    close() {},
    transaction: () => Object.assign(request(), {
      objectStore: () => ({
        get: (key) => request(stored.get(key)),
        put: (value, key) => request(stored.set(key, value)),
      }),
    }),
  }),
};

globalThis.chrome = createFakeBrowser().chrome;
const { deserializeFromJson } = await import('../lib/bookmark-serializer.js');
const { importSettingsJson } = await import('../lib/sync-settings.js');
const pm = await import('../lib/profile-manager.js');

describe('import', () => {
  beforeEach(() => {
    globalThis.chrome = createFakeBrowser().chrome;
  });

  it('bookmark files without node types keep every bookmark and folder', () => {
    const [root] = deserializeFromJson({
      version: 1,
      bookmarks: [{ role: 'toolbar', children: [{ title: 'A', url: 'https://a.test/' }, { title: 'F', children: [{ title: 'B', url: 'https://b.test/' }] }] }],
    });
    assert.equal(root.role, 'toolbar');
    assert.equal(root.children[0].type, 'bookmark');
    assert.equal(root.children[1].type, 'folder');
    assert.equal(root.children[1].children[0].type, 'bookmark');
  });

  it('a file that is not a bookmark export is refused', () => {
    assert.throws(() => deserializeFromJson({ version: 2, bookmarks: [] }));
    assert.throws(() => deserializeFromJson({}));
  });

  it('settings with profiles replace the profiles and restore their tokens', async () => {
    await importSettingsJson(JSON.stringify({
      activeProfileId: 'w',
      profiles: { w: { id: 'w', name: 'Work', owner: 'alice', repo: 'work', branch: 'main', token: 'secret' } },
    }));
    const profiles = await pm.getProfiles();
    assert.deepEqual(Object.keys(profiles), ['w']);
    assert.equal(profiles.w.token, undefined, 'the token is not stored in the synced profile');
    assert.equal(await pm.getActiveProfileId(), 'w');
    assert.equal(await pm.getProfileToken('w'), 'secret');
  });

  it('a file from before profiles becomes the default profile', async () => {
    await importSettingsJson(JSON.stringify({ repoOwner: 'alice', repoName: 'marks', branch: 'main', githubToken: 'old' }));
    const { default: profile } = await pm.getProfiles();
    assert.equal(profile.owner, 'alice');
    assert.equal(profile.repo, 'marks');
    assert.equal(await pm.getProfileToken('default'), 'old');
  });
});
