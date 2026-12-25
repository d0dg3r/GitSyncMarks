/**
 * Firefox separators (type "separator", url "data:") are not bookmarks: they are never
 * serialized, and applying a remote tree leaves the local ones in place.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeBrowser } from './helpers/fake-browser.js';
import {
  bookmarkTreeToFileMap,
  collectBookmarkFilenames,
  serializeToJson,
} from '../lib/bookmark-serializer.js';
import { countBookmarksInTree } from '../lib/wizard-sync-choice.js';
import { reconcileChildren } from '../lib/bookmark-replace.js';

const SEP = '<sep>';
const url = (title) => `https://${title.toLowerCase()}.test/`;
const target = (...titles) => titles.map((title) => ({ type: 'bookmark', title, url: url(title) }));

/** Toolbar built from titles; SEP entries become separators. */
async function toolbarWith(moveSemantics, ...titles) {
  const browser = createFakeBrowser({ moveSemantics });
  globalThis.chrome = browser.chrome;
  for (const title of titles) {
    await browser.chrome.bookmarks.create(title === SEP
      ? { parentId: '1', type: 'separator' }
      : { parentId: '1', title, url: url(title) });
  }
  const folder = async () => (await browser.bookmarks.getTree())[0].children[0];
  const names = async () => (await folder()).children.map((n) => (n.type === 'separator' ? SEP : n.title));
  const separatorIds = async () => (await folder()).children.filter((n) => n.type === 'separator').map((n) => n.id);
  return { ...browser, folder, names, separatorIds };
}

describe('separators', () => {
  it('are not serialized', async () => {
    const { bookmarks } = await toolbarWith('firefox', 'A', SEP, 'B');
    const tree = await bookmarks.getTree();
    const files = bookmarkTreeToFileMap(tree, 'bookmarks');
    assert.equal(JSON.parse(files['bookmarks/toolbar/_order.json']).length, 2);
    assert.doesNotMatch(Object.values(files).join('\n'), /"data:"/);
    assert.equal(collectBookmarkFilenames(tree[0]).length, 2);
    assert.doesNotMatch(JSON.stringify(serializeToJson(tree, 'dev')), /"data:"/);
  });

  it('are not counted as bookmarks', async () => {
    const { bookmarks } = await toolbarWith('firefox', 'A', SEP, 'B');
    assert.equal(countBookmarksInTree(await bookmarks.getTree()), 2);
  });

  for (const semantics of ['firefox', 'chrome']) {
    const cases = [
      ['unchanged target', ['A', SEP, 'B'], ['A', 'B'], ['A', SEP, 'B']],
      ['leading, double and trailing', [SEP, 'A', SEP, SEP, 'B', SEP], ['A', 'B'], [SEP, 'A', SEP, SEP, 'B', SEP]],
      ['added bookmarks', ['A', SEP, 'B'], ['N', 'A', 'M', 'B'], ['N', 'A', SEP, 'M', 'B']],
      ['removed neighbour', ['A', 'X', SEP, 'B'], ['A', 'B'], ['A', SEP, 'B']],
      ['reorder', ['A', SEP, 'B', 'C'], ['C', 'B', 'A'], ['C', 'B', 'A', SEP]],
      ['moved pair', ['A', 'B', SEP, 'C'], ['B', 'C', 'A'], ['B', SEP, 'C', 'A']],
      ['everything removed', ['A', SEP, 'B'], [], [SEP]],
    ];
    for (const [name, before, after, expected] of cases) {
      it(`survive reconcile (${semantics}): ${name}`, async () => {
        const toolbar = await toolbarWith(semantics, ...before);
        const ids = await toolbar.separatorIds();
        await reconcileChildren(await toolbar.folder(), target(...after));
        assert.deepEqual(await toolbar.names(), expected);
        assert.deepEqual((await toolbar.separatorIds()).sort(), ids.sort());
      });
    }
  }

  it('are not duplicated as data: bookmarks by targets that stand for a separator', async () => {
    const toolbar = await toolbarWith('firefox', 'A', SEP, 'B');
    const junk = { type: 'bookmark', title: '', url: 'data:' };
    const [a, b] = target('A', 'B');
    await reconcileChildren(await toolbar.folder(), [a, junk, b]);
    assert.deepEqual(await toolbar.names(), ['A', SEP, 'B']);
  });
});
