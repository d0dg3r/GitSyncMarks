/**
 * Bookmark replacement – brings local bookmarks in line with a role map.
 * Extracted to avoid circular imports (profile-manager needs this without importing sync-engine).
 *
 * The local tree is reconciled, not rebuilt: nodes that match the target keep their IDs and are
 * only updated or moved; only what differs is created or removed. That keeps bookmark IDs stable
 * (quick folders, other extensions), keeps dateAdded, and avoids an event storm and churn in the
 * browser's own sync.
 */

import { isSeparatorNode, selectRootFolders, SYNC_ROLES } from './bookmark-serializer.js';
import { log as debugLog } from './debug-log.js';
import { LOCAL_STORAGE_KEYS } from './storage-keys.js';

const APPLY_IN_PROGRESS_KEY = LOCAL_STORAGE_KEYS.APPLY_IN_PROGRESS;

async function removeBookmarkTree(id) {
  try {
    await chrome.bookmarks.removeTree(id);
  } catch (err) {
    console.warn('[GitSyncMarks] Could not remove bookmark:', id, err);
  }
}

/** Record a node the browser rejected (e.g. a URL scheme only the other browser supports). */
function recordFailure(failures, node, err) {
  failures.push({
    title: node.title,
    ...(node.url ? { url: node.url } : {}),
    error: String(err?.message || err),
  });
}

/**
 * Create a node and its descendants. A node the browser rejects is recorded in `failures`
 * and skipped, so its siblings and the rest of the tree are still created.
 * @param {object} node
 * @param {string} parentId
 * @param {Array<{title?: string, url?: string, error: string}>} [failures]
 * @returns {Promise<number>} created bookmark count
 */
export async function createBookmarkTree(node, parentId, failures = []) {
  if (node.type !== 'bookmark' && node.type !== 'folder') return 0;
  try {
    return (await createSubtree(node, parentId, undefined, failures)).created;
  } catch (err) {
    recordFailure(failures, node, err);
    return 0;
  }
}

/**
 * Create one node (and, for a folder, its descendants) at an optional index.
 * Throws if the node itself is rejected; rejected descendants go to `failures`.
 * @returns {Promise<{id: string, created: number}>} created = bookmarks created (folders not counted)
 */
async function createSubtree(node, parentId, index, failures) {
  const createdNode = await chrome.bookmarks.create({
    parentId,
    ...(index === undefined ? {} : { index }),
    title: node.title,
    ...(node.type === 'bookmark' ? { url: node.url } : {}),
  });
  if (node.type === 'bookmark') return { id: createdNode.id, created: 1 };
  let created = 0;
  for (const child of node.children || []) {
    created += await createBookmarkTree(child, createdNode.id, failures);
  }
  return { id: createdNode.id, created };
}

/** A getTree() node is a folder when it has children and no URL (separators are neither). */
const isFolderNode = (node) => !node.url && Array.isArray(node.children);

/** created: bookmarks created; failed: nodes the browser rejected (see recordFailure). */
function newReconcileStats() {
  return { created: 0, removed: 0, updated: 0, moved: 0, failed: [] };
}

/**
 * Make the children of `folder` (a getTree() node) equal to `targetChildren`, in order.
 *
 * Local separators are never matched or removed; each stays behind the node it followed.
 *
 * Matching, each existing node used at most once:
 *   1. bookmark: same URL and title — folder: same title
 *   2. bookmark: same URL (title changed → update)
 *   3. bookmark: same title (URL changed → update)
 * Unmatched existing nodes are removed, unmatched targets are created. Nodes are only ever moved
 * up (to the current position): Chrome and Firefox read the index of a downward move inside the
 * same folder differently, an upward move means the same in both.
 *
 * @param {{id: string, children?: object[]}} folder
 * @param {Array<{type: string, title: string, url?: string, children?: object[]}>} targetChildren
 * @param {ReturnType<typeof newReconcileStats>} [stats]
 */
export async function reconcileChildren(folder, targetChildren, stats = newReconcileStats()) {
  const all = [...(folder.children || [])];
  const existing = all.filter((node) => !isSeparatorNode(node));
  // A repository written before separators were skipped holds them as empty "data:" bookmarks.
  if (existing.length < all.length) {
    targetChildren = targetChildren.filter((t) => !(t.type === 'bookmark' && t.url === 'data:' && !t.title));
  }
  const used = new Set();
  const matches = new Array(targetChildren.length).fill(null);

  const matchPass = (predicate) => {
    targetChildren.forEach((target, i) => {
      if (matches[i]) return;
      const found = existing.find((node) => !used.has(node.id) && predicate(target, node));
      if (found) {
        matches[i] = found;
        used.add(found.id);
      }
    });
  };
  matchPass((t, n) => (t.type === 'folder'
    ? isFolderNode(n) && n.title === t.title
    : !!n.url && n.url === t.url && n.title === t.title));
  matchPass((t, n) => t.type === 'bookmark' && !!n.url && n.url === t.url);
  matchPass((t, n) => t.type === 'bookmark' && !!n.url && n.title === t.title);

  for (const node of existing) {
    if (used.has(node.id)) continue;
    await removeBookmarkTree(node.id);
    stats.removed += 1;
  }

  // Separator ids by the surviving node they follow (null: start of the folder).
  const separatorsAfter = new Map();
  let anchor = null;
  for (const node of all) {
    if (used.has(node.id)) anchor = node.id;
    else if (isSeparatorNode(node)) {
      separatorsAfter.set(anchor, [...(separatorsAfter.get(anchor) || []), node.id]);
    }
  }

  // Current order of the surviving nodes; positions before `pos` are final.
  const order = all.filter((node) => used.has(node.id) || isSeparatorNode(node)).map((node) => node.id);
  let pos = 0;
  const moveToPos = async (id) => {
    const at = order.indexOf(id);
    if (at !== pos) {
      await chrome.bookmarks.move(id, { parentId: folder.id, index: pos });
      order.splice(at, 1);
      order.splice(pos, 0, id);
      stats.moved += 1;
    }
    pos += 1;
  };
  const placeSeparators = async (anchorId) => {
    for (const id of separatorsAfter.get(anchorId) || []) await moveToPos(id);
  };

  await placeSeparators(null);
  for (const [i, target] of targetChildren.entries()) {
    const match = matches[i];
    if (!match) {
      if (target.type !== 'bookmark' && target.type !== 'folder') continue;
      try {
        const created = await createSubtree(target, folder.id, pos, stats.failed);
        order.splice(pos, 0, created.id);
        pos += 1;
        stats.created += created.created;
      } catch (err) {
        recordFailure(stats.failed, target, err);
        console.warn('[GitSyncMarks] Skipped bookmark the browser rejected:', target.title, err?.message);
      }
      continue;
    }

    if (target.type === 'bookmark' && (match.title !== target.title || match.url !== target.url)) {
      try {
        await chrome.bookmarks.update(match.id, { title: target.title, url: target.url });
        stats.updated += 1;
      } catch (err) {
        recordFailure(stats.failed, target, err);
        console.warn('[GitSyncMarks] Could not update bookmark:', target.title, err?.message);
      }
    }

    await moveToPos(match.id);

    if (target.type === 'folder') {
      await reconcileChildren(match, target.children || [], stats);
    }
    await placeSeparators(match.id);
  }
  return stats;
}

/**
 * Convert a Chrome bookmark node to tree format for createBookmarkTree.
 * @param {object} node - Chrome bookmark node (from getTree)
 * @returns {{type: string, title: string, url?: string, children?: object[]}}
 */
function chromeNodeToTree(node) {
  if (node.url) {
    return { type: 'bookmark', title: node.title || '', url: node.url };
  }
  return {
    type: 'folder',
    title: node.title || '',
    children: (node.children || []).map(chromeNodeToTree),
  };
}

/** Check if a tree node is a GitHubRepos folder. */
function isGitHubReposFolder(node, username) {
  if (node.type !== 'folder') return false;
  const t = node.title || '';
  if (!t.startsWith('GitHubRepos (')) return false;
  if (username) return t === `GitHubRepos (${username})`;
  return true;
}

/** Check if Git data has a GitHubRepos folder. */
function gitHasGitHubReposFolder(children, username) {
  if (!children) return false;
  return children.some((c) => isGitHubReposFolder(c, username));
}

/** Check if a tree node is a Linkwarden folder. */
function isLinkwardenFolder(node) {
  return node.type === 'folder' && node.title === 'Linkwarden';
}

/** Check if Git data has a Linkwarden folder. */
function gitHasLinkwardenFolder(children) {
  if (!children) return false;
  return children.some(isLinkwardenFolder);
}

/**
 * Marker that exists only while an apply is rewriting the browser tree. If the service worker
 * dies in between, the next sync finds it and repairs the tree (recoverPartialApplyIfNeeded).
 * `recover` holds the files for that: the tree before the apply ('merge': the interrupted sync is
 * then run again) or the intended result ('exact').
 * @typedef {{ mode: 'merge'|'exact', files: Object<string, string>, basePath: string }} ApplyRecovery
 * @returns {Promise<{profileId: string, commitSha?: string|null, startedAt: number, recover?: ApplyRecovery|null}|null>}
 */
export async function getApplyInProgress() {
  const local = await chrome.storage.local.get({ [APPLY_IN_PROGRESS_KEY]: null });
  return local[APPLY_IN_PROGRESS_KEY] || null;
}

/**
 * @param {string} profileId
 * @param {string|null} [commitSha]
 * @param {ApplyRecovery|null} [recover]
 */
export async function markApplyInProgress(profileId, commitSha = null, recover = null) {
  await chrome.storage.local.set({
    [APPLY_IN_PROGRESS_KEY]: { profileId, commitSha, startedAt: Date.now(), recover },
  });
}

export async function clearApplyInProgress() {
  await chrome.storage.local.remove(APPLY_IN_PROGRESS_KEY);
}

/**
 * Bring local bookmarks in line with a role map (reconciled, see reconcileChildren).
 * @param {Object<string, {title: string, children: object[]}>} roleMap
 * @param {{githubReposEnabled?: boolean, githubReposParent?: string, githubReposUsername?: string, linkwardenSyncEnabled?: boolean, linkwardenSyncParent?: string, linkwardenSyncPushToGit?: boolean, profileId?: string|null, commitSha?: string|null, recover?: ApplyRecovery|null, emptyMissingRoles?: boolean}} [options]
 *   emptyMissingRoles: the role map is complete, so a root folder it lacks is emptied (profile switch)
 * @returns {Promise<{created: number, removed: number, updated: number, moved: number, failed: Array<{title?: string, url?: string, error: string}>}>}
 */
export async function replaceLocalBookmarks(roleMap, options = {}) {
  const {
    githubReposEnabled = false,
    githubReposParent = 'other',
    githubReposUsername = '',
    linkwardenSyncEnabled = false,
    linkwardenSyncParent = 'other',
    linkwardenSyncPushToGit = false,
    profileId = null,
    commitSha = null,
    recover = null,
    emptyMissingRoles = false,
  } = options;

  await debugLog(`replaceLocalBookmarks() roleMap roles: ${Object.keys(roleMap).join(', ')}; githubReposEnabled=${githubReposEnabled} githubReposParent=${githubReposParent}`);

  if (profileId) await markApplyInProgress(profileId, commitSha || null, recover);

  const tree = await chrome.bookmarks.getTree();
  const rootChildren = tree[0]?.children || [];

  const localByRole = selectRootFolders(rootChildren);

  const stats = newReconcileStats();
  for (const role of SYNC_ROLES) {
    const localFolder = localByRole[role];
    if (!localFolder) continue;

    // A role the remote does not provide is left untouched instead of being emptied.
    if (!roleMap[role] && !emptyMissingRoles) continue;
    let data = roleMap[role] || { title: role, children: [] };

    // Preserve GitHubRepos folder when feature is on and Git doesn't have it
    let preserveFolder = null;
    if (githubReposEnabled && role === githubReposParent && !gitHasGitHubReposFolder(data.children, githubReposUsername || undefined)) {
      const localChildren = localFolder.children || [];
      preserveFolder = localChildren.find((c) => {
        const t = c.title || '';
        if (!t.startsWith('GitHubRepos (')) return false;
        return githubReposUsername ? t === `GitHubRepos (${githubReposUsername})` : true;
      });
      if (preserveFolder) {
        data = {
          ...data,
          children: [...(data.children || []), chromeNodeToTree(preserveFolder)],
        };
      }
    }

    // Preserve Linkwarden folder when feature is on and it's NOT pushed to Git (and Git doesn't have it)
    if (linkwardenSyncEnabled && role === linkwardenSyncParent && !linkwardenSyncPushToGit && !gitHasLinkwardenFolder(data.children)) {
      const localChildren = localFolder.children || [];
      const lwFolder = localChildren.find((c) => isFolderNode(c) && c.title === 'Linkwarden');
      if (lwFolder) {
        data = {
          ...data,
          children: [...(data.children || []), chromeNodeToTree(lwFolder)],
        };
      }
    }

    await reconcileChildren(localFolder, data.children || [], stats);
  }

  await debugLog(
    `replaceLocalBookmarks() created=${stats.created} removed=${stats.removed} updated=${stats.updated} moved=${stats.moved} skipped=${stats.failed.length}`
  );
  // The tree is complete now. A later failure (e.g. of the commit) must not look like an
  // interrupted apply.
  if (profileId) await clearApplyInProgress();
  return stats;
}
