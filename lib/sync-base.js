/**
 * The stored three-way base: what the remote held when both sides last agreed.
 *
 * The browser cannot always represent every remote file (a URL it rejects, a role it does not
 * have, a hand-written file name). Saving the browser's view as the base would make those files
 * look like a new remote change on every sync, or like a local deletion. Instead the base keeps
 * the remote content and marks the paths where the browser differs:
 *   unapplied     the browser has no counterpart; treat it as present and unchanged
 *   localContent  the browser holds this equivalent content instead of the remote's
 *
 * Leaf module without chrome APIs.
 */

import { contentEquals } from './sync-diff.js';

const ORDER_SUFFIX = '/_order.json';

/** @typedef {{ unapplied?: true, localContent?: string }} BaseMark */

/**
 * Identifies the repository location a base belongs to. A base recorded for another
 * server, repository, branch or folder must never be used as a merge base.
 * @param {Record<string, any>} settings
 * @returns {string}
 */
export function syncTargetKey(settings) {
  const clean = (value) => String(value || '').trim().replace(/\/+$/, '');
  return [
    settings?.gitProvider || 'github',
    clean(settings?.serverUrl).toLowerCase(),
    clean(settings?.repoOwner).toLowerCase(),
    clean(settings?.repoName).toLowerCase(),
    clean(settings?.branch) || 'main',
    clean(settings?.filePath) || 'bookmarks',
  ].join('|');
}

/**
 * Sync state without its base when that base was recorded for another target.
 * States written before the target was recorded are trusted.
 * @param {Record<string, any>} state
 * @param {string} target
 * @returns {Record<string, any>}
 */
export function stateForTarget(state, target) {
  if (!state?.target || state.target === target) return state || {};
  return { ...state, lastSyncFiles: null, lastCommitSha: null };
}

function dirOf(path) {
  return path.slice(0, path.lastIndexOf('/'));
}

function urlOf(content) {
  try {
    const { url } = JSON.parse(content);
    return url ? new URL(url).href : null;
  } catch {
    return null;
  }
}

function parseOrder(content) {
  try {
    const entries = JSON.parse(content);
    return Array.isArray(entries) ? entries : null;
  } catch {
    return null;
  }
}

/**
 * Build the base after remote files were applied to the browser.
 * @param {Object<string, string>} remoteFiles - Content the remote holds (or will hold after the commit)
 * @param {Object<string, string>} browserFiles - Browser state read back after the apply
 * @param {(path: string) => boolean} isIgnored - Generated, settings and backup files
 * @returns {{ files: Object<string, string>, marks: Object<string, BaseMark> }}
 */
export function buildAppliedBase(remoteFiles, browserFiles, isIgnored) {
  const files = {};
  /** @type {Object<string, BaseMark>} */
  const marks = {};

  // Bookmarks the browser stores under another file name than the remote does.
  const renamed = new Set();
  for (const [path, content] of Object.entries(browserFiles)) {
    if (path in remoteFiles || path.endsWith(ORDER_SUFFIX)) continue;
    const url = urlOf(content);
    if (url) renamed.add(`${dirOf(path)}\n${url}`);
  }

  const orderPaths = [];
  for (const [path, content] of Object.entries(remoteFiles)) {
    if (isIgnored(path)) continue;
    files[path] = content;
    if (path.endsWith(ORDER_SUFFIX)) {
      orderPaths.push(path);
    } else if (!(path in browserFiles)) {
      // A renamed bookmark is left unmarked: the next sync pushes the canonical file name.
      if (!renamed.has(`${dirOf(path)}\n${urlOf(content)}`)) marks[path] = { unapplied: true };
    } else if (!contentEquals(content, browserFiles[path])) {
      marks[path] = { localContent: browserFiles[path] };
    }
  }

  const browserPaths = Object.keys(browserFiles);
  for (const path of orderPaths) {
    if (!(path in browserFiles)) {
      marks[path] = { unapplied: true };
      continue;
    }
    if (contentEquals(files[path], browserFiles[path])) continue;
    const remoteOrder = parseOrder(files[path]);
    if (!remoteOrder) continue;
    const dir = dirOf(path);
    const applied = remoteOrder.filter((entry) => {
      if (typeof entry === 'string') return !marks[`${dir}/${entry}`]?.unapplied;
      return !entry?.dir || browserPaths.some((p) => p.startsWith(`${dir}/${entry.dir}/`));
    });
    if (contentEquals(JSON.stringify(applied), browserFiles[path])) {
      marks[path] = { localContent: browserFiles[path] };
    }
  }

  return { files, marks };
}

/**
 * The browser's file map as the sync should see it: marked paths that are still in the state
 * recorded at the last apply count as unchanged.
 * @param {Object<string, string>} browserFiles
 * @param {Object<string, {content: string, unapplied?: boolean, localContent?: string}>|null|undefined} base
 * @returns {{ files: Object<string, string>, marks: Object<string, BaseMark> }}
 */
export function applyBaseMarks(browserFiles, base) {
  const files = { ...browserFiles };
  /** @type {Object<string, BaseMark>} */
  const marks = {};
  for (const [path, info] of Object.entries(base || {})) {
    if (info.unapplied && !(path in browserFiles)) {
      files[path] = info.content;
      marks[path] = { unapplied: true };
    } else if (info.localContent !== undefined && browserFiles[path] === info.localContent) {
      files[path] = info.content;
      marks[path] = { localContent: info.localContent };
    }
  }
  return { files, marks };
}
