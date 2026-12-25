/**
 * Chrome can have separate account and local root folders of the same type
 * (BookmarkTreeNode.folderType / syncing). Exactly one per role takes part in sync.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeBrowser } from './helpers/fake-browser.js';
import {
  bookmarkTreeToFileMap,
  detectRootFolderRole,
  selectRootFolders,
} from '../lib/bookmark-serializer.js';
import { replaceLocalBookmarks } from '../lib/bookmark-replace.js';
import { getRootFolderIdForRole, getRootRoleForBookmarkId } from '../lib/bookmark-helpers.js';

/** Local bar (id 1) and other (id 2) plus an account bar (id 50), all with a folderType. */
async function dualStorageBrowser() {
  const browser = createFakeBrowser();
  const { bookmarks } = browser;
  globalThis.chrome = browser.chrome;
  bookmarks.addRootFolder({ id: '50', title: 'Barre de favoris', folderType: 'bookmarks-bar', syncing: true });
  await bookmarks.create({ parentId: '1', title: 'Local', url: 'https://local.test/' });
  await bookmarks.create({ parentId: '50', title: 'Account', url: 'https://account.test/' });
  const tree = await bookmarks.getTree();
  Object.assign(tree[0].children[0], { folderType: 'bookmarks-bar', syncing: false });
  const getTree = async () => {
    const fresh = await bookmarks.getTree();
    Object.assign(fresh[0].children[0], { folderType: 'bookmarks-bar', syncing: false });
    return fresh;
  };
  browser.chrome.bookmarks.getTree = getTree;
  return { ...browser, getTree };
}

const childTitles = async (getTree, id) =>
  (await getTree())[0].children.find((n) => n.id === id).children.map((c) => c.title);

describe('root folder roles', () => {
  it('detects the role by folderType before id and title', () => {
    assert.equal(detectRootFolderRole({ id: '50', title: 'Barre de favoris', folderType: 'bookmarks-bar' }), 'toolbar');
    assert.equal(detectRootFolderRole({ id: '1', title: 'x', folderType: 'other' }), 'other');
    assert.equal(detectRootFolderRole({ id: '9', title: 'x', folderType: 'mobile' }), 'mobile');
    assert.equal(detectRootFolderRole({ id: '9', title: 'Other bookmarks', folderType: 'managed' }), 'managed');
    assert.equal(detectRootFolderRole({ id: '1', title: '' }), 'toolbar');
    assert.equal(detectRootFolderRole({ id: '9', title: 'Bookmarks bar' }), 'toolbar');
  });

  it('selects one folder per role: the syncing one, else the first; never managed', () => {
    const local = { id: '1', folderType: 'bookmarks-bar', syncing: false };
    const account = { id: '50', folderType: 'bookmarks-bar', syncing: true };
    const managed = { id: '4', folderType: 'managed', title: 'Managed bookmarks' };
    assert.equal(selectRootFolders([local, account, managed]).toolbar, account);
    assert.equal(selectRootFolders([local, { ...account, syncing: false }]).toolbar, local);
    assert.equal(selectRootFolders([managed]).other, undefined);
  });

  it('serializes only the selected folder', async () => {
    const { getTree } = await dualStorageBrowser();
    const files = bookmarkTreeToFileMap(await getTree(), 'bookmarks');
    const contents = Object.values(files).join('\n');
    assert.match(contents, /account\.test/);
    assert.doesNotMatch(contents, /local\.test/);
  });

  it('applies to the same folder and leaves the other one alone', async () => {
    const { getTree } = await dualStorageBrowser();
    await replaceLocalBookmarks({
      toolbar: { title: 'toolbar', children: [{ type: 'bookmark', title: 'Remote', url: 'https://remote.test/' }] },
    });
    assert.deepEqual(await childTitles(getTree, '50'), ['Remote']);
    assert.deepEqual(await childTitles(getTree, '1'), ['Local']);
  });

  it('resolves the root folder id for a role the same way', async () => {
    await dualStorageBrowser();
    assert.equal(await getRootFolderIdForRole('toolbar'), '50');
  });
});

describe('getRootRoleForBookmarkId', () => {
  it('reports the unselected folder of a role as not synced', async () => {
    const { chrome, getTree } = await dualStorageBrowser();
    chrome.bookmarks.get = async (id) => (await getTree())[0].children.filter((n) => n.id === id);
    assert.equal(await getRootRoleForBookmarkId('50'), 'toolbar');
    assert.equal(await getRootRoleForBookmarkId('1'), 'unknown');
  });
});
