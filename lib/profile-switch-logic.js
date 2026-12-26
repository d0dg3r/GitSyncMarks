/**
 * Profile switch helpers — diff push, target cache/HEAD resolution (testable, no circular imports).
 */

import { computeDiff, filterForDiff } from './sync-diff.js';
import { assessLocalShrink } from './deletion-guard.js';

/**
 * Build file changes for push-before-switch from local tree vs stored sync base.
 * @param {Object<string, string>} localFiles
 * @param {Object<string, { sha?: string|null, content: string }>|null|undefined} lastSyncFiles
 * @returns {{ fileChanges: Object<string, string|null>, hasChanges: boolean }}
 */
export function buildSwitchPushChanges(localFiles, lastSyncFiles, bitwardenBackupPath) {
  const baseContentMap = {};
  for (const [path, info] of Object.entries(lastSyncFiles || {})) {
    baseContentMap[path] = info.content;
  }

  const diff = computeDiff(
    filterForDiff(baseContentMap, bitwardenBackupPath),
    filterForDiff(localFiles, bitwardenBackupPath)
  );
  const fileChanges = {};
  for (const [path, content] of Object.entries(diff.added)) fileChanges[path] = content;
  for (const [path, content] of Object.entries(diff.modified)) fileChanges[path] = content;
  for (const path of diff.removed) fileChanges[path] = null;

  const hasChanges =
    Object.keys(diff.added).length > 0 ||
    Object.keys(diff.modified).length > 0 ||
    diff.removed.length > 0;

  return { fileChanges, hasChanges };
}

/**
 * Bookmarks of an inactive profile that differ from its repository and exist only on this device.
 * @param {{ files: Object<string, string>, base?: object|null }|null|undefined} parked
 * @returns {number}
 */
export function countParkedChanges(parked) {
  return parked ? countPayload(buildSwitchPushChanges(parked.files, parked.base).fileChanges) : 0;
}

/**
 * Build push payload when sync base is stale (matches local) but remote still has
 * files the user explicitly deleted locally (pending filenames).
 * @param {object} remoteDiff - from computeDiff(base, remote)
 * @param {Object<string, string>} localFiles
 * @param {Object<string, string>} remoteFiles
 * @param {(path: string) => boolean} isIgnoredPath
 * @param {string} [bitwardenBackupPath]
 * @param {string[]} [pendingLocalDeletes] - bookmark filenames (e.g. github_1chl.json)
 * @returns {{ fileChanges: Object<string, string|null>, shouldPush: boolean }}
 */
export function buildStaleBasePushChanges(
  remoteDiff,
  localFiles,
  remoteFiles,
  isIgnoredPath,
  bitwardenBackupPath,
  pendingLocalDeletes = []
) {
  const pending = new Set(pendingLocalDeletes || []);
  const staleDeletes = Object.keys(remoteDiff.added).filter((p) => {
    if (p in localFiles || isIgnoredPath(p)) return false;
    const basename = p.split('/').pop();
    return pending.has(basename);
  });
  if (staleDeletes.length === 0) {
    return { fileChanges: {}, shouldPush: false };
  }

  // Only the explicit deletes: every other difference is another device's change, which the next
  // sync applies here. Pushing the local content would undo it.
  const fileChanges = {};
  for (const p of staleDeletes) fileChanges[p] = null;

  return { fileChanges, shouldPush: true };
}

/**
 * @param {object} targetSettings
 * @returns {boolean}
 */
function isProfileConfigured(targetSettings) {
  return !!(
    targetSettings?.githubToken &&
    targetSettings.repoOwner &&
    targetSettings.repoName
  );
}

/**
 * @param {object} targetSettings
 * @returns {object}
 */
function createProviderOptions(targetSettings) {
  return {
    provider: targetSettings.gitProvider || 'github',
    token: targetSettings.githubToken,
    owner: targetSettings.repoOwner,
    repo: targetSettings.repoName,
    branch: targetSettings.branch,
    serverUrl: targetSettings.serverUrl || '',
  };
}

/**
 * Resolve target profile bookmark file map for switch (cache, HEAD check, delta pull).
 * @param {object} params
 * @param {object} params.targetState
 * @param {object|null} params.targetSettings
 * @param {string} params.targetBasePath
 * @param {Function} params.createGitProvider
 * @param {Function} params.fetchRemoteFileMap
 * @param {Function} [params.log]
 * @returns {Promise<{ fileMap: Object<string, string>, remote?: { fileMap: Object<string, string>, shaMap?: Object<string, string>, commitSha: string }, error?: Error }>}
 *   remote: set when the files were just fetched, so they are the new sync base
 *   error: the repository could not be read and there is no copy on this device
 */
export async function loadTargetFileMapForSwitch({
  targetState,
  targetSettings,
  targetBasePath,
  createGitProvider,
  fetchRemoteFileMap,
  log,
}) {
  const cached = targetState.lastSyncFiles && Object.keys(targetState.lastSyncFiles).length > 0
    ? targetState.lastSyncFiles
    : null;
  const cachedMap = {};
  for (const [path, info] of Object.entries(cached || {})) cachedMap[path] = info.content;

  if (!isProfileConfigured(targetSettings) || (cached && !targetState.lastCommitSha)) {
    return { fileMap: cachedMap };
  }

  try {
    const api = createGitProvider(createProviderOptions(targetSettings));
    if (cached && (await api.getLatestCommitSha()) === targetState.lastCommitSha) {
      return { fileMap: cachedMap };
    }
    const remote = await fetchRemoteFileMap(api, targetBasePath, cached);
    const remoteCount = countPayload(remote?.fileMap);
    const shrink = assessLocalShrink({
      localCount: remoteCount,
      baseCount: countPayload(cachedMap),
      enabled: targetSettings.deleteGuardEnabled !== false,
      maxFraction: targetSettings.deleteGuardMaxFraction,
    });
    if (remoteCount > 0 && !shrink.blocked) return { fileMap: remote.fileMap, remote };
    // Nothing there, or far less than before: show the known state. The next sync asks.
    return { fileMap: cachedMap };
  } catch (err) {
    log?.(`Loading the target profile failed: ${err?.message || err}`);
    return cached ? { fileMap: cachedMap } : { fileMap: {}, error: err };
  }
}

function countPayload(fileMap) {
  return Object.keys(fileMap || {}).filter(
    (p) => p.endsWith('.json') && !p.endsWith('/_order.json') && !p.endsWith('/_index.json')
  ).length;
}
