/**
 * Sync Core – Push, Pull, Sync with Three-Way Merge
 * Core sync operations, diff computation, merge logic, and debounced auto-sync.
 */

import { commitBookmarkChanges } from './commit-bookmarks.js';
import { pushToMirrors } from './mirror-push.js';
import {
  fileMapToBookmarkTree,
  orderEntryKey,
} from './bookmark-serializer.js';
import { fetchRemoteFileMap, fetchRemoteShaMap } from './remote-fetch.js';
import { replaceLocalBookmarks, getApplyInProgress, clearApplyInProgress } from './bookmark-replace.js';
import { applyBaseMarks, buildAppliedBase, stateForTarget, syncTargetKey } from './sync-base.js';
import { forgetBasesIfRootsChanged } from './root-folder-guard.js';
import { decryptToken } from './crypto.js';
import { LinkwardenAPI } from './linkwarden-api.js';
import { getMessage } from './i18n.js';
import {
  getActiveProfileId,
  getProfiles,
  getSyncState,
  setSyncState,
  getPendingLocalDeletes,
  clearPendingLocalDeletes,
} from './profile-manager.js';
import { log as debugLog } from './debug-log.js';
import { computeDiff, contentEquals } from './sync-diff.js';
import { saveLocalBackup, getLocalBackup } from './local-backup.js';
import { summarizeBookmarkDifference } from './sync-preview.js';
import { applyConflictChoices } from './conflict-choices.js';
import { extractRenameConflicts } from './bookmark-renames.js';
import { isBookmarkPayloadPath } from './sync-settings.js';
import { startKeepAlive, stopKeepAlive } from './keep-alive.js';
export { computeDiff, contentEquals } from './sync-diff.js';
import { buildStaleBasePushChanges } from './profile-switch-logic.js';
import {
  assessFileChangesDeletionGuard,
  assessDeletionGuard,
  assessLocalShrink,
  DEFAULT_DELETE_GUARD_MAX_FRACTION,
  DEFAULT_DELETE_GUARD_MIN_FILES,
} from './deletion-guard.js';
import {
  STORAGE_KEYS,
  getDeviceId,
  getSettings,
  isConfigured,
  createApi,
  getLocalFileMap,
  filterForDiff,
  isGeneratedOrSettingsPath,
  addGeneratedFiles,
  hasBookmarkPayloadFiles,
  countBookmarkPayloadFiles,
  buildEncryptedSettings,
  applyEncryptedSettings,
  getRemoteEncryptedSettingsContent,
  applyConnectionOverride,
  getSettingsForProfile,
  managedFolderOptions,
} from './sync-settings.js';

let isSyncing = false;
let suppressAutoSyncUntil = 0;
let debounceTimer = null;

// Counts real user bookmark edits. Echoes of our own replace are filtered out by the
// auto-sync suppression window, so a sync that sees this change mid-run knows its local
// snapshot is stale and must not overwrite the edit with a full local replace.
let localEditGeneration = 0;

/** Delay before re-running a sync whose commit found the branch moved (err.remoteMoved). */
const REMOTE_MOVED_RETRY_MS = 3000;
/** Automatic re-runs in a row before giving up until the next normal trigger. */
const MAX_REMOTE_MOVED_RETRIES = 3;
let remoteMovedRetries = 0;
let maxWaitTimer = null;
let syncActivityListener = null;

/**
 * Register a listener notified when sync activity starts (true) or ends (false).
 * The background uses this to keep the event page / service worker alive for the
 * full duration of long operations (issue #143).
 * @param {((active: boolean) => void) | null} listener
 */
export function setSyncActivityListener(listener) {
  syncActivityListener = typeof listener === 'function' ? listener : null;
}

/**
 * Single entry point for toggling the sync lock so activity transitions are
 * reported exactly once (idempotent for nested push/pull-within-sync calls).
 * @param {boolean} value
 */
function setSyncing(value) {
  const next = Boolean(value);
  if (next === isSyncing) return;
  isSyncing = next;
  if (syncActivityListener) {
    try {
      syncActivityListener(next);
    } catch {
      /* listener must never break the sync flow */
    }
  }
}

export { commitBookmarkChanges } from './commit-bookmarks.js';

async function checkStorageQuota() {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local?.getBytesInUse) {
      const used = await chrome.storage.local.getBytesInUse(null);
      const quota = chrome.storage.local.QUOTA_BYTES || 10485760; // 10 MB default
      const pct = Math.round((used / quota) * 100);
      if (pct >= 80) {
        await debugLog(`[sync] Storage quota warning: ${pct}% used (${used} / ${quota} bytes)`);
      }
    }
  } catch (e) {
    // Non-fatal — quota check is best-effort
  }
}

async function mirrorToLinkwarden(toPushMap) {
  const globals = await chrome.storage.sync.get({
    linkwardenToken: '',
    linkwardenEnabled: false,
    linkwardenAutoSave: false,
    linkwardenUrl: '',
    linkwardenDefaultCollectionId: '',
    linkwardenDefaultTags: '',
  });

  if (!globals.linkwardenEnabled) return;
  if (!globals.linkwardenAutoSave) return;
  if (!globals.linkwardenUrl || !globals.linkwardenToken) return;

  try {
    const plainToken = await decryptToken(globals.linkwardenToken);
    const api = new LinkwardenAPI(globals.linkwardenUrl, plainToken);
    const defaultCollection = globals.linkwardenDefaultCollectionId;
    const defaultTagsInput = globals.linkwardenDefaultTags || '';
    const tags = defaultTagsInput.split(',').map(t => t.trim()).filter(t => t.length > 0).map(name => ({ name }));

    for (const [path, content] of Object.entries(toPushMap)) {
      if (!path.endsWith('.json') || path.endsWith('_order.json') || path.endsWith('_index.json')) continue;
      if (!content) continue; // Deleted

      try {
        const bookmark = JSON.parse(content);
        if (bookmark.url) {
          await debugLog(`[Linkwarden] Auto-saving: ${bookmark.url} (${bookmark.title})`);
          await api.saveLink({
            url: bookmark.url,
            name: bookmark.title || bookmark.url,
            collectionId: defaultCollection ? parseInt(defaultCollection, 10) : undefined,
            tags: tags.length > 0 ? tags : undefined
          });
        }
      } catch (parseErr) {
        // Ignored. Not a valid bookmark JSON or duplicate error from API.
      }
    }
  } catch (err) {
    await debugLog(`[Linkwarden] Failed to auto-save to Linkwarden: ${err.message}`);
  }
}

/**
 * Three-way merge for _order.json content.
 *
 * _order.json is an array of entries where each entry is either a bookmark
 * filename (string) or a folder descriptor ({ dir, title }).  When two devices
 * concurrently add/remove different bookmarks in the same folder, both produce
 * different _order.json content.  Instead of treating this as a conflict, we
 * merge the arrays: keep local order as the base, apply remote additions at the
 * end, and honour removals from both sides.
 *
 * @param {string|null} baseContent  - Base _order.json (null if newly created)
 * @param {string}      localContent - Local _order.json
 * @param {string}      remoteContent - Remote _order.json
 * @returns {string|null} Merged JSON string, or null if merge is not possible.
 */
export function mergeOrderJson(baseContent, localContent, remoteContent) {
  let base, local, remote;
  try {
    base = baseContent ? JSON.parse(baseContent) : [];
    local = JSON.parse(localContent);
    remote = JSON.parse(remoteContent);
  } catch {
    return null; // Malformed JSON → fall through to conflict
  }

  if (!Array.isArray(base) || !Array.isArray(local) || !Array.isArray(remote)) {
    return null;
  }

  const baseKeys = new Set(base.map(orderEntryKey));
  const localKeys = new Set(local.map(orderEntryKey));
  const remoteKeys = new Set(remote.map(orderEntryKey));

  // Determine what each side removed relative to base
  const remoteRemovedKeys = new Set(
    base.filter(e => !remoteKeys.has(orderEntryKey(e))).map(orderEntryKey)
  );
  const localRemovedKeys = new Set(
    base.filter(e => !localKeys.has(orderEntryKey(e))).map(orderEntryKey)
  );

  // Start with local order — remove entries that remote deleted
  const merged = local.filter(e => !remoteRemovedKeys.has(orderEntryKey(e)));

  // Append entries that remote added (entries in remote but not in base)
  // Skip any that are already present in merged (e.g. both sides added the same entry)
  const mergedKeys = new Set(merged.map(orderEntryKey));
  for (const entry of remote) {
    const key = orderEntryKey(entry);
    if (!baseKeys.has(key) && !mergedKeys.has(key) && !localRemovedKeys.has(key)) {
      merged.push(entry);
      mergedKeys.add(key);
    }
  }

  // Stable dedupe: if local itself contained duplicates, collapse them now
  const deduped = [];
  const finalKeys = new Set();
  for (const entry of merged) {
    const key = orderEntryKey(entry);
    if (!finalKeys.has(key)) {
      deduped.push(entry);
      finalKeys.add(key);
    }
  }

  return JSON.stringify(deduped, null, 2);
}

/**
 * Merge two diffs (local and remote) into a set of actions.
 * Implements the three-way merge rules from the plan.
 *
 * For _order.json files that both sides modified, a content-level merge is
 * attempted (combining additions/removals from both sides) instead of
 * immediately treating the change as a conflict.
 *
 * @param {object} localDiff - { added, removed, modified }
 * @param {object} remoteDiff - { added, removed, modified }
 * @param {Object<string, string>} localFiles - Full local file map
 * @param {Object<string, string>} remoteFiles - Full remote file map
 * @param {Object<string, string>} [baseFiles={}] - Base file map (for _order.json merging)
 * @returns {{
 *   toPush: Object<string, string|null>,
 *   toApplyLocal: Object<string, string|null>,
 *   conflicts: Array<{path: string, local: string|null, remote: string|null}>
 * }}
 */
export function mergeDiffs(localDiff, remoteDiff, localFiles, remoteFiles, baseFiles = {}) {
  const toPush = {};      // path → content (or null for delete) — changes to push to GitHub
  const toApplyLocal = {}; // path → content (or null for delete) — changes to apply locally
  const conflicts = [];

  // All paths that were changed on either side
  const localRemovedSet = new Set(localDiff.removed);
  const remoteRemovedSet = new Set(remoteDiff.removed);

  const allPaths = new Set([
    ...Object.keys(localDiff.added),
    ...localDiff.removed,
    ...Object.keys(localDiff.modified),
    ...Object.keys(remoteDiff.added),
    ...remoteDiff.removed,
    ...Object.keys(remoteDiff.modified),
  ]);

  for (const path of allPaths) {
    const localAdded = path in localDiff.added;
    const localRemoved = localRemovedSet.has(path);
    const localModified = path in localDiff.modified;
    const remoteAdded = path in remoteDiff.added;
    const remoteRemoved = remoteRemovedSet.has(path);
    const remoteModified = path in remoteDiff.modified;

    const localChanged = localAdded || localRemoved || localModified;
    const remoteChanged = remoteAdded || remoteRemoved || remoteModified;

    if (localChanged && !remoteChanged) {
      // Only local change → push to remote
      if (localRemoved) {
        toPush[path] = null;
      } else {
        toPush[path] = localFiles[path];
      }
    } else if (!localChanged && remoteChanged) {
      // Only remote change → apply locally
      if (remoteRemoved) {
        toApplyLocal[path] = null;
      } else {
        toApplyLocal[path] = remoteFiles[path];
      }
    } else if (localChanged && remoteChanged) {
      // Both changed — check if same change
      const localContent = localRemoved ? null : (localFiles[path] || null);
      const remoteContent = remoteRemoved ? null : (remoteFiles[path] || null);

      if (contentEquals(localContent, remoteContent)) {
        // Same change on both sides (semantically) → no conflict, no action needed
        continue;
      }

      // Attempt content-level merge for _order.json files
      if (path.endsWith('/_order.json') && localContent !== null && remoteContent !== null) {
        const baseContent = baseFiles[path] || null;
        const merged = mergeOrderJson(baseContent, localContent, remoteContent);
        if (merged !== null) {
          // Successfully merged — push merged version and apply locally
          toPush[path] = merged;
          toApplyLocal[path] = merged;
          continue;
        }
        // mergeOrderJson returned null → fall through to conflict
      }

      if (localAdded && remoteAdded) {
        // Both added different files at same path → conflict
        conflicts.push({ path, local: localContent, remote: remoteContent });
      } else if (localRemoved && remoteRemoved) {
        // Both deleted → nothing to do
        continue;
      } else {
        // One modified/added + other modified/removed → true conflict
        conflicts.push({ path, local: localContent, remote: remoteContent });
      }
    }
  }

  return { toPush, toApplyLocal, conflicts };
}

async function invokePushToMirrors(profileId, fileMap, commitSha, commitMessage) {
  try {
    const profiles = await getProfiles();
    const profile = profiles[profileId];
    const mirrors = Array.isArray(profile?.mirrors) ? profile.mirrors : [];
    if (mirrors.length === 0) {
      await debugLog('[mirror] skip: no mirror destinations configured');
      return;
    }
    await pushToMirrors(profileId, fileMap, commitSha, commitMessage);
  } catch (err) {
    console.warn('[GitSyncMarks] Mirror push failed:', err);
    await debugLog(`[mirror] push failed: ${err.message}`);
  }
}

function getDeleteGuardOptions(settings) {
  return {
    enabled: settings?.deleteGuardEnabled !== false,
    maxFraction:
      typeof settings?.deleteGuardMaxFraction === 'number'
        ? settings.deleteGuardMaxFraction
        : DEFAULT_DELETE_GUARD_MAX_FRACTION,
    minFiles: DEFAULT_DELETE_GUARD_MIN_FILES,
  };
}

function payloadReferenceCount(remoteFiles, baseContentMap) {
  const remoteCount = countBookmarkPayloadFiles(remoteFiles);
  if (remoteCount > 0) return remoteCount;
  return countBookmarkPayloadFiles(baseContentMap);
}

async function returnBulkDeleteConflict(profileId, deleteCount, total) {
  await setSyncState(profileId, {
    hasConflict: true,
    conflictReason: 'bulkDelete',
    pendingDelete: { count: deleteCount, total },
    lastError: null,
  });
  await debugLog(`sync() bulk-delete guard: blocked ${deleteCount}/${total} payload files`);
  return {
    success: false,
    conflict: true,
    message: getMessage('sync_bulkDeleteBlocked', [String(deleteCount), String(total)]),
  };
}

async function returnRemoteBulkDeleteConflict(profileId, deleteCount, total) {
  await setSyncState(profileId, {
    hasConflict: true,
    conflictReason: 'remoteBulkDelete',
    pendingDelete: { count: deleteCount, total },
    lastError: null,
  });
  await debugLog(`sync() remote bulk-delete guard: blocked ${deleteCount}/${total} payload files`);
  return {
    success: false,
    conflict: true,
    message: getMessage('sync_remoteBulkDeleteBlocked', [String(deleteCount), String(total)]),
  };
}

function blockIfRemoteBulkDeletion(profileId, remoteFiles, baseContentMap, settings) {
  const guardOpts = getDeleteGuardOptions(settings);
  const remotePayload = countBookmarkPayloadFiles(remoteFiles);
  const basePayload = countBookmarkPayloadFiles(baseContentMap);
  if (remotePayload === 0 && basePayload > 0) {
    return returnRemoteBulkDeleteConflict(profileId, basePayload, basePayload);
  }
  const deleteCount = Math.max(0, basePayload - remotePayload);
  const assessment = assessDeletionGuard({
    deleteCount,
    referenceCount: basePayload,
    minFiles: guardOpts.minFiles,
    maxFraction: guardOpts.maxFraction,
    enabled: guardOpts.enabled,
  });
  if (!assessment.blocked) return null;
  return returnRemoteBulkDeleteConflict(profileId, assessment.deleteCount, assessment.referenceCount);
}

function applyResultMessage(baseMessage, applyResult) {
  const failed = applyResult?.failed?.length || 0;
  if (!failed) return baseMessage;
  return `${baseMessage} ${getMessage('sync_applyPartialFailures', [String(failed)])}`;
}

async function blockIfBulkDeletion(
  profileId,
  fileChanges,
  referenceCount,
  settings,
  backupPath,
  contents = null
) {
  const guardOpts = { ...getDeleteGuardOptions(settings), contents };
  const assessment = assessFileChangesDeletionGuard(
    fileChanges,
    referenceCount,
    (p) => isGeneratedOrSettingsPath(p, backupPath),
    guardOpts
  );
  if (!assessment.blocked) return null;
  return returnBulkDeleteConflict(profileId, assessment.deleteCount, assessment.referenceCount);
}

/**
 * Remote bookmark paths present on the server but absent from the canonical local map.
 * @param {Object<string, string>} localFiles
 * @param {Object<string, string>} remoteFileMap
 * @param {string} basePath
 * @returns {string[]}
 */
export function listRemoteOrphanPaths(localFiles, remoteFileMap, basePath, bitwardenBackupPath) {
  const base = String(basePath || 'bookmarks').replace(/\/+$/, '');
  const prefix = `${base}/`;
  const orphans = [];
  for (const path of Object.keys(remoteFileMap || {})) {
    if (
      path.startsWith(prefix) &&
      !(path in localFiles) &&
      !isGeneratedOrSettingsPath(path, bitwardenBackupPath)
    ) {
      orphans.push(path);
    }
  }
  return orphans.sort();
}

/**
 * @param {string[]} orphanPaths
 * @param {string} basePath
 * @returns {{ orphanFileCount: number, orphanFolderCount: number, sampleFolders: string[] }}
 */
export function summarizeOrphanPaths(orphanPaths, basePath) {
  const base = String(basePath || 'bookmarks').replace(/\/+$/, '');
  const folders = new Set();
  for (const path of orphanPaths) {
    const rel = path.startsWith(`${base}/`) ? path.slice(base.length + 1) : path;
    const parts = rel.split('/').filter(Boolean);
    if (parts.length > 1) {
      folders.add(parts.slice(0, -1).join('/'));
    } else if (parts.length === 1) {
      folders.add(parts[0]);
    }
  }
  return {
    orphanFileCount: orphanPaths.length,
    orphanFolderCount: folders.size,
    sampleFolders: [...folders].sort().slice(0, 8),
  };
}

/**
 * Canonical bookmark file map for orphan cleanup (browser if active, else last sync cache).
 * @param {string} profileId
 * @param {object} settings
 * @returns {Promise<Object<string, string>>}
 */
async function getCanonicalFileMapForProfile(profileId, settings) {
  const basePath = settings[STORAGE_KEYS.FILE_PATH].replace(/\/+$/, '');
  const activeId = await getActiveProfileId();
  if (profileId === activeId) {
    return getLocalFileMap(basePath, settings);
  }
  const state = await getSyncState(profileId);
  if (!state.lastSyncFiles || Object.keys(state.lastSyncFiles).length === 0) {
    throw new Error(getMessage('cleanOrphans_noLocalBaseline'));
  }
  const fileMap = {};
  for (const [path, info] of Object.entries(state.lastSyncFiles)) {
    fileMap[path] = info.content;
  }
  return fileMap;
}

/**
 * Preview remote files/folders that would be removed by cleanRemoteOrphans().
 * @param {string} [profileId] - Defaults to active profile
 * @returns {Promise<object>}
 */
export async function previewRemoteOrphans(profileId) {
  const id = profileId || await getActiveProfileId();
  const settings = await getSettingsForProfile(id);
  if (!settings || !isConfigured(settings)) {
    return { success: false, message: getMessage('sync_notConfigured') };
  }

  const basePath = settings[STORAGE_KEYS.FILE_PATH].replace(/\/+$/, '');
  let localFiles;
  try {
    localFiles = await getCanonicalFileMapForProfile(id, settings);
  } catch (err) {
    return { success: false, message: err.message };
  }

  const api = createApi(settings);
  let remote;
  try {
    remote = await fetchRemoteFileMap(api, basePath, null);
  } catch (err) {
    return { success: false, message: getMessage('cleanOrphans_remoteFetchFailed', [err.message]) };
  }

  const orphanPaths = listRemoteOrphanPaths(
    localFiles,
    remote?.fileMap || {},
    basePath,
    settings.bitwardenBackupPath
  );
  const summary = summarizeOrphanPaths(orphanPaths, basePath);

  return {
    success: true,
    profileId: id,
    localFileCount: Object.keys(localFiles).length,
    remoteFileCount: Object.keys(remote?.fileMap || {}).length,
    ...summary,
  };
}

/**
 * Delete remote bookmark files not present in the canonical local map (replace push).
 * @param {string} [profileId] - Defaults to active profile
 * @returns {Promise<object>}
 */
export async function cleanRemoteOrphans(profileId) {
  const preview = await previewRemoteOrphans(profileId);
  if (!preview.success) return preview;
  if (preview.orphanFileCount === 0) {
    return {
      success: true,
      message: getMessage('cleanOrphans_none'),
      orphanFileCount: 0,
      orphanFolderCount: 0,
    };
  }

  const id = preview.profileId || profileId || await getActiveProfileId();
  const settings = await getSettingsForProfile(id);
  const localFiles = await getCanonicalFileMapForProfile(id, settings);

  const pushResult = await pushForProfile(id, localFiles, {
    replaceRemote: true,
    message: getMessage('cleanOrphans_commitMessage'),
  });

  if (!pushResult.success) return pushResult;

  return {
    ...pushResult,
    message: getMessage('cleanOrphans_success', [
      String(preview.orphanFileCount),
      String(preview.orphanFolderCount),
    ]),
    orphanFileCount: preview.orphanFileCount,
    orphanFolderCount: preview.orphanFolderCount,
  };
}

/**
 * Push a file map to a specific profile's primary remote (for profile transfer).
 * @param {string} profileId
 * @param {Object<string, string>} fileMap
 * @param {{ replaceRemote?: boolean, message?: string, onProgress?: CommitProgressCallback }} [options]
 * @returns {Promise<{ success: boolean, message: string, commitSha?: string|null }>}
 */
export async function pushForProfile(profileId, fileMap, options = {}) {
  const { replaceRemote = true, message, onProgress } = options;
  if (isSyncing) {
    return { success: false, message: getMessage('sync_alreadyInProgress'), alreadyInProgress: true };
  }
  setSyncing(true);
  try {
    const settings = await getSettingsForProfile(profileId);
    if (!settings || !isConfigured(settings)) {
      return { success: false, message: getMessage('sync_notConfigured') };
    }

    const api = createApi(settings);
    const basePath = settings[STORAGE_KEYS.FILE_PATH].replace(/\/+$/, '');
    const backupPath = settings.bitwardenBackupPath;

    onProgress?.({ phase: 'fetching', current: 0, total: 0 });

    let remote = null;
    try {
      remote = await fetchRemoteFileMap(api, basePath, null);
    } catch (err) {
      console.warn('[GitSyncMarks] pushForProfile: could not fetch remote:', err);
    }

    const fileChanges = {};
    for (const [path, content] of Object.entries(fileMap)) {
      if (!remote || !remote.fileMap[path] || remote.fileMap[path] !== content) {
        fileChanges[path] = content;
      }
    }
    if (replaceRemote && remote) {
      for (const path of Object.keys(remote.fileMap)) {
        if (
          path.startsWith(`${basePath}/`) &&
          !(path in fileMap) &&
          !isGeneratedOrSettingsPath(path, backupPath)
        ) {
          fileChanges[path] = null;
        }
      }
    }

    if (Object.keys(fileChanges).length === 0) {
      await saveSyncStateFromMaps(profileId, fileMap, remote?.shaMap || {}, remote?.commitSha || null);
      return { success: true, message: getMessage('sync_noChanges'), commitSha: remote?.commitSha || null };
    }

    const changeCount = Object.keys(fileChanges).length;
    onProgress?.({ phase: 'pushing', current: 0, total: changeCount });

    const deviceId = await getDeviceId();
    const commitMsg = message || `Bookmark sync from ${deviceId.substring(0, 8)} — ${new Date().toISOString()}`;
    const newCommitSha = await commitBookmarkChanges(api, commitMsg, fileChanges, onProgress);
    let finalCommitSha = newCommitSha;
    await saveSyncState(profileId, api, basePath, fileMap, newCommitSha);

    if (replaceRemote) {
      try {
        const verifyRemote = await fetchRemoteFileMap(api, basePath, null);
        const orphans = listRemoteOrphanPaths(
          fileMap,
          verifyRemote?.fileMap || {},
          basePath,
          backupPath
        );
        if (orphans.length > 0) {
          const orphanChanges = Object.fromEntries(orphans.map((path) => [path, null]));
          onProgress?.({ phase: 'pushing', current: 0, total: orphans.length });
          const cleanupSha = await commitBookmarkChanges(
            api,
            `${commitMsg} — remove orphan files`,
            orphanChanges,
            onProgress
          );
          finalCommitSha = cleanupSha || newCommitSha;
          await saveSyncState(profileId, api, basePath, fileMap, finalCommitSha);
        }
      } catch (err) {
        console.warn('[GitSyncMarks] pushForProfile orphan sweep failed:', err);
      }
    }

    await invokePushToMirrors(profileId, fileMap, finalCommitSha, commitMsg);
    await clearPendingLocalDeletes(profileId);

    return { success: true, message: getMessage('sync_pushSuccess'), commitSha: finalCommitSha };
  } catch (err) {
    console.error('[GitSyncMarks] pushForProfile error:', err);
    await setSyncState(profileId, { lastError: err.message });
    return { success: false, message: getMessage('sync_pushFailed', [err.message]) };
  } finally {
    setSyncing(false);
  }
}

/**
 * Full push: upload all local bookmarks as individual files.
 * Used for initial sync or force-push.
 * @param {{ fromSync?: boolean }} [options] - fromSync: true when called from sync() (skip lock to avoid race)
 * @returns {Promise<{success: boolean, message: string}>}
 */
export async function push(options = {}) {
  if (!options.fromSync) {
    if (isSyncing) return { success: false, message: getMessage('sync_alreadyInProgress'), alreadyInProgress: true };
    setSyncing(true);
  }

  await debugLog('push() start');

  try {
    const baseSettings = await getSettings();
    const settings = applyConnectionOverride(baseSettings, options.connectionOverride);
    if (!isConfigured(settings)) return { success: false, message: getMessage('sync_notConfigured') };

    const api = createApi(settings);
    const basePath = settings[STORAGE_KEYS.FILE_PATH].replace(/\/+$/, '');
    const backupPath = settings.bitwardenBackupPath;
    const target = syncTargetKey(settings);
    const profileId = settings.profileId || await getActiveProfileId();
    const { files: localFiles, marks } = applyBaseMarks(
      await getLocalFileMap(basePath, settings),
      stateForTarget(await getSyncState(profileId), target).lastSyncFiles
    );
    const deviceId = await getDeviceId();

    // Get current remote state to determine what to change
    options.onProgress?.({ phase: 'fetching', current: 0, total: 0 });
    let remote;
    try {
      remote = await fetchRemoteFileMap(api, basePath, null);
    } catch (err) {
      console.warn('[GitSyncMarks] Could not fetch remote state for push:', err);
      remote = null;
    }

    // Build file changes: add/update all local files, delete remote files not in local
    const fileChanges = {};
    for (const [path, content] of Object.entries(localFiles)) {
      if (!remote || !remote.fileMap[path] || remote.fileMap[path] !== content) {
        fileChanges[path] = content;
      }
    }
    if (remote) {
      for (const path of Object.keys(remote.fileMap)) {
        if (
          path.startsWith(basePath + '/') &&
          !(path in localFiles) &&
          !isGeneratedOrSettingsPath(path, backupPath)
        ) {
          fileChanges[path] = null; // delete
        }
      }
    }

    addGeneratedFiles(fileChanges, localFiles, basePath, settings, 'auto', remote?.fileMap || null);

    const encSettings = await buildEncryptedSettings(settings);
    if (encSettings) {
      fileChanges[`${basePath}/${encSettings.filename}`] = encSettings.content;
    }

    // Linkwarden Auto-Save (Mirroring)
    await mirrorToLinkwarden(fileChanges);

    await debugLog(`push() fileChanges count: ${Object.keys(fileChanges).length}`);

    if (Object.keys(fileChanges).length === 0) {
      return { success: true, message: getMessage('sync_noChanges') };
    }

    const commitMsg = `Bookmark sync (push) from ${deviceId.substring(0, 8)} — ${new Date().toISOString()}`;
    const t0 = performance.now();
    const newCommitSha = await commitBookmarkChanges(api, commitMsg, fileChanges, options.onProgress);
    const tCommit = performance.now() - t0;
    await debugLog(`push() committed: newCommitSha=${newCommitSha?.substring(0, 7)} [${tCommit.toFixed(2)}ms]`);

    await saveSyncState(profileId, api, basePath, localFiles, newCommitSha, { marks, target });
    await invokePushToMirrors(profileId, localFiles, newCommitSha, commitMsg);
    await clearPendingLocalDeletes(profileId);

    return { success: true, message: getMessage('sync_pushSuccess') };
  } catch (err) {
    console.error('[GitSyncMarks] Push error:', err);
    const profileId = await getActiveProfileId();
    await setSyncState(profileId, { lastError: err.message });
    return { success: false, message: getMessage('sync_pushFailed', [err.message]) };
  } finally {
    if (!options.fromSync) setSyncing(false);
  }
}

/**
 * Generate all enabled files (mode !== 'off') and push them to the repo.
 * Used for the "Generate now" button — generates files in both 'manual' and 'auto' modes.
 */
export async function generateFilesNow({ onProgress } = {}) {
  const settings = await getSettings();
  if (!isConfigured(settings)) {
    return { success: false, message: getMessage('sync_notConfigured') };
  }

  const basePath = settings[STORAGE_KEYS.FILE_PATH];
  const deviceId = await getDeviceId();
  const api = createApi(settings);
  onProgress?.({ phase: 'generating', current: 0, total: 0 });
  const localFiles = await getLocalFileMap(basePath, settings);
  const fileChanges = {};
  addGeneratedFiles(fileChanges, localFiles, basePath, settings, 'notOff');

  if (Object.keys(fileChanges).length === 0) {
    return { success: true, message: getMessage('sync_noChanges') };
  }

  try {
    const commitMsg = `Generate files from ${deviceId.substring(0, 8)} — ${new Date().toISOString()}`;
    await commitBookmarkChanges(api, commitMsg, fileChanges, onProgress);
    return { success: true, message: getMessage('sync_pushSuccess') };
  } catch (err) {
    console.error('[GitSyncMarks] Generate files error:', err);
    return { success: false, message: getMessage('sync_pushFailed', [err.message]) };
  }
}

/**
 * Full pull: replace all local bookmarks with remote data.
 * @param {{ fromSync?: boolean }} [options] - fromSync: true when called from sync() (skip lock to avoid race)
 * @returns {Promise<{success: boolean, message: string}>}
 */
export async function pull(options = {}) {
  if (!options.fromSync) {
    if (isSyncing) return { success: false, message: getMessage('sync_alreadyInProgress'), alreadyInProgress: true };
    setSyncing(true);
  }

  await debugLog('pull() start');

  let profileId;
  try {
    const baseSettings = await getSettings();
    const settings = applyConnectionOverride(baseSettings, options.connectionOverride);
    if (!isConfigured(settings)) return { success: false, message: getMessage('sync_notConfigured') };

    const api = createApi(settings);
    const basePath = settings[STORAGE_KEYS.FILE_PATH].replace(/\/+$/, '');
    profileId = settings.profileId || await getActiveProfileId();

    options.onProgress?.({ phase: 'fetching', current: 0, total: 0 });
    const tFetch = performance.now();
    // Reuse blobs whose SHA matches the stored base instead of downloading every file again.
    const storedBase = await getSyncState(profileId);
    const remote = await fetchRemoteFileMap(api, basePath, storedBase.lastSyncFiles || null);
    const fetchMs = performance.now() - tFetch;

    const remoteCount = remote ? Object.keys(remote.fileMap).length : 0;
    await debugLog(`pull() remote: fileCount=${remoteCount} commitSha=${remote?.commitSha?.substring(0, 7) ?? 'null'} [${fetchMs.toFixed(2)}ms]`);

    // Only metadata (_index.json, README, settings.enc) is not a reason to wipe local bookmarks.
    if (!remote || !hasBookmarkPayloadFiles(remote.fileMap)) {
      return { success: false, message: getMessage('sync_noBookmarksOnRemote') };
    }

    // Apply encrypted settings from remote (before bookmarks, so profile config is current)
    const remoteSettingsEnc = await getRemoteEncryptedSettingsContent(remote.fileMap, basePath);
    await applyEncryptedSettings(remoteSettingsEnc, settings);

    // Save previous commit SHA for undo
    const prevState = await getSyncState(profileId);
    if (prevState.lastCommitSha) {
      await setSyncState(profileId, { previousCommitSha: prevState.lastCommitSha });
    }

    const bookmarkCount = countBookmarkPayloadFiles(remote.fileMap);
    options.onProgress?.({ phase: 'applying', current: 0, total: bookmarkCount });

    // Convert remote files to bookmark tree and apply (keep a snapshot to undo with)
    await saveLocalBackup(await getLocalFileMap(basePath, settings), 'before-pull', { profileId, basePath });
    const roleMap = fileMapToBookmarkTree(remote.fileMap, basePath);
    suppressAutoSyncUntil = Date.now() + 30000;
    const applyResult = await replaceLocalBookmarks(roleMap, {
      ...managedFolderOptions(settings),
      profileId,
      commitSha: remote.commitSha,
      recover: { mode: 'exact', files: remote.fileMap, basePath },
    });

    options.onProgress?.({ phase: 'applying', current: bookmarkCount, total: bookmarkCount });

    const applied = buildAppliedBase(
      remote.fileMap,
      await getLocalFileMap(basePath, settings),
      (p) => isGeneratedOrSettingsPath(p, settings.bitwardenBackupPath)
    );
    await saveSyncStateFromMaps(profileId, applied.files, remote.shaMap, remote.commitSha, {
      marks: applied.marks,
      target: syncTargetKey(settings),
    });
    await clearPendingLocalDeletes(profileId);

    return { success: true, message: applyResultMessage(getMessage('sync_loadedFromRemote'), applyResult) };
  } catch (err) {
    console.error('[GitSyncMarks] Pull error:', err);
    if (profileId) await setSyncState(profileId, { lastError: err.message });
    return { success: false, message: getMessage('sync_pullFailed', [err.message]) };
  } finally {
    if (!options.fromSync) setSyncing(false);
  }
}

/**
 * Bidirectional sync with three-way merge.
 * @returns {Promise<{success: boolean, message: string}>}
 */
export async function sync(options = {}) {
  let result = await syncOnce(options);
  // Local deletions were pushed first; the other device's changes are still to be loaded.
  if (result?.remoteChangesLeft) result = await syncOnce(options);
  if (!result?.remoteMoved && !result?.alreadyInProgress) remoteMovedRetries = 0;
  return result;
}

async function syncOnce(options = {}) {
  if (isSyncing) return { success: false, message: getMessage('sync_alreadyInProgress'), alreadyInProgress: true };
  setSyncing(true);
  const editGeneration = localEditGeneration;

  let profileId;
  try {
    await debugLog('sync() start');
    await checkStorageQuota();
    const recovered = await recoverPartialApplyIfNeeded({ fromSync: true, onProgress: options.onProgress, connectionOverride: options.connectionOverride });
    if (recovered && !recovered.success) return recovered;
    await forgetBasesIfRootsChanged();
    const baseSettings = await getSettings();
    const settings = applyConnectionOverride(baseSettings, options.connectionOverride);
    if (!isConfigured(settings)) return { success: false, message: getMessage('sync_notConfigured') };

    const api = createApi(settings);
    const basePath = settings[STORAGE_KEYS.FILE_PATH].replace(/\/+$/, '');
    const deviceId = await getDeviceId();
    profileId = settings.profileId || await getActiveProfileId();

    // 1. Load base state
    const target = syncTargetKey(settings);
    const stored = stateForTarget(await getSyncState(profileId), target);
    const baseFiles = stored.lastSyncFiles || null;
    const baseCommitSha = stored.lastCommitSha || null;
    if (baseFiles) {
      await debugLog(`sync() loaded baseCount=${Object.keys(baseFiles).length} baseCommitSha=${baseCommitSha?.substring(0, 7) ?? 'null'}`);
    }

    // 2. Get local file map
    const { files: localFiles, marks } = applyBaseMarks(await getLocalFileMap(basePath, settings), baseFiles);

    // 3. Get remote file map (optimized: uses base SHAs to skip unchanged blobs)
    options.onProgress?.({ phase: 'fetching', current: 0, total: 0 });
    const tFetch = performance.now();
    const remote = await fetchRemoteFileMap(api, basePath, baseFiles);
    const fetchMs = performance.now() - tFetch;
    if (api.tokenExpiresAt) await setSyncState(profileId, { tokenExpiresAt: api.tokenExpiresAt });

    if (remote) {
      await debugLog(`sync() fetchRemote done: remoteCommitSha=${remote.commitSha?.substring(0, 7)} [${fetchMs.toFixed(2)}ms]`);
    }

    // 4. Handle special cases

    // 4a. No base state (first sync)
    if (!baseFiles) {
      const hasRemote = remote ? hasBookmarkPayloadFiles(remote.fileMap) : false;
      const hasLocal = hasBookmarkPayloadFiles(localFiles);

      if (!hasRemote && hasLocal) {
        // First sync, no remote data → push everything (hold lock to avoid concurrent sync)
        console.log('[GitSyncMarks] First sync: pushing local bookmarks');
        return await push({
          fromSync: true,
          connectionOverride: options.connectionOverride,
          onProgress: options.onProgress,
        });
      }
      if (hasRemote && !hasLocal) {
        // Remote has data, local is empty → pull (hold lock to avoid concurrent sync)
        console.log('[GitSyncMarks] First sync: pulling remote bookmarks');
        return await pull({
          fromSync: true,
          connectionOverride: options.connectionOverride,
          onProgress: options.onProgress,
        });
      }
      const firstDiff = remote && computeDiff(
        filterForDiff(remote.fileMap, settings.bitwardenBackupPath),
        filterForDiff(localFiles, settings.bitwardenBackupPath)
      );
      if (
        hasRemote && hasLocal && firstDiff.removed.length === 0 &&
        Object.keys(firstDiff.added).length === 0 && Object.keys(firstDiff.modified).length === 0
      ) {
        await saveSyncStateFromMaps(profileId, localFiles, remote.shaMap, remote.commitSha, { target });
        return { success: true, message: getMessage('sync_allInSync') };
      }
      if (hasRemote && hasLocal) {
        // Both have data, no base → can't merge, user must choose
        console.log('[GitSyncMarks] First sync: both sides have data, conflict');
        await setSyncState(profileId, { hasConflict: true });
        return { success: false, message: getMessage('sync_conflictBothModified'), conflict: true };
      }
      // Neither has data
      return { success: true, message: getMessage('sync_allInSync') };
    }

    // 4b. Extract base content map (path → content) from stored state
    const baseContentMap = {};
    for (const [path, info] of Object.entries(baseFiles)) {
      baseContentMap[path] = info.content;
    }

    const remoteFiles = remote ? remote.fileMap : {};
    if (!remote && Object.keys(baseContentMap).length > 0) {
      return { success: false, message: getMessage('sync_branchNotFound') };
    }
    const baseCount = Object.keys(baseContentMap).length;
    const localCount = Object.keys(localFiles).length;
    const remoteCount = Object.keys(remoteFiles).length;
    await debugLog(`sync() baseFiles: ${baseCount} localFiles: ${localCount} remoteFiles: ${remoteCount}`);

    const referencePayloadCount = payloadReferenceCount(remoteFiles, baseContentMap);
    const guardOpts = getDeleteGuardOptions(settings);

    // 5. Compute diffs (excluding generated files like README.md)
    const tDiff = performance.now();
    const backupPath = settings.bitwardenBackupPath;
    const localDiff = computeDiff(
      filterForDiff(baseContentMap, backupPath),
      filterForDiff(localFiles, backupPath)
    );
    const remoteDiff = computeDiff(
      filterForDiff(baseContentMap, backupPath),
      filterForDiff(remoteFiles, backupPath)
    );
    const diffMs = performance.now() - tDiff;

    await debugLog(`sync() localDiff: added=${Object.keys(localDiff.added).length} removed=${localDiff.removed.length} modified=${Object.keys(localDiff.modified).length} [${diffMs.toFixed(2)}ms]`);
    await debugLog(`sync() remoteDiff: added=${Object.keys(remoteDiff.added).length} removed=${remoteDiff.removed.length} modified=${Object.keys(remoteDiff.modified).length}`);

    const localHasChanges = Object.keys(localDiff.added).length > 0 ||
      localDiff.removed.length > 0 || Object.keys(localDiff.modified).length > 0;
    const remoteHasChanges = Object.keys(remoteDiff.added).length > 0 ||
      remoteDiff.removed.length > 0 || Object.keys(remoteDiff.modified).length > 0;

    console.log('[GitSyncMarks] Sync analysis:', {
      localChanges: {
        added: Object.keys(localDiff.added).length,
        removed: localDiff.removed.length,
        modified: Object.keys(localDiff.modified).length,
      },
      remoteChanges: {
        added: Object.keys(remoteDiff.added).length,
        removed: remoteDiff.removed.length,
        modified: Object.keys(remoteDiff.modified).length,
      },
    });

    // 6. No changes on either side
    if (!localHasChanges && !remoteHasChanges) {
      // Settled deletions must not apply to a bookmark another device adds later.
      await clearPendingLocalDeletes(profileId);
      // Refresh stored commit SHA when remote HEAD moved (e.g. after profile transfer push)
      // but three-way base still matches local/remote content.
      if (remote?.commitSha && remote.commitSha !== baseCommitSha) {
        await saveSyncStateFromMaps(profileId, localFiles, remote.shaMap, remote.commitSha, { marks, target });
      } else {
        // Both sides agree, so a conflict or a blocked deletion from an earlier run is settled.
        await setSyncState(profileId, {
          lastSyncTime: new Date().toISOString(),
          lastError: null,
          hasConflict: false,
          conflicts: [],
          conflictChoices: {},
          conflictReason: null,
          pendingDelete: null,
        });
      }
      return { success: true, message: getMessage('sync_allInSync') };
    }

    // 7. Only local changes → push
    if (localHasChanges && !remoteHasChanges) {
      const fileChanges = {};
      for (const [p, c] of Object.entries(localDiff.added)) fileChanges[p] = c;
      for (const [p, c] of Object.entries(localDiff.modified)) fileChanges[p] = c;
      for (const p of localDiff.removed) fileChanges[p] = null;

      addGeneratedFiles(fileChanges, localFiles, basePath, settings, 'auto', remoteFiles);

      const encSettings7 = await buildEncryptedSettings(settings);
      if (encSettings7) fileChanges[`${basePath}/${encSettings7.filename}`] = encSettings7.content;

      const bulkBlocked7 = await blockIfBulkDeletion(
        profileId,
        fileChanges,
        referencePayloadCount,
        settings,
        backupPath,
        { ...baseContentMap, ...remoteFiles }
      );
      if (bulkBlocked7) return bulkBlocked7;

      const msg = `Bookmark sync from ${deviceId.substring(0, 8)} — ${new Date().toISOString()}`;
      const tCommit = performance.now();
      const newCommitSha = await commitBookmarkChanges(api, msg, fileChanges, options.onProgress, { expectedParentSha: remote?.commitSha });
      const commitMs = performance.now() - tCommit;

      await debugLog(`sync() path7 push: newCommitSha=${newCommitSha?.substring(0, 7)} [${commitMs.toFixed(2)}ms]`);
      await saveSyncState(profileId, api, basePath, localFiles, newCommitSha, { marks, target });
      await clearPendingLocalDeletes(profileId);
      await invokePushToMirrors(profileId, localFiles, newCommitSha, msg);

      return { success: true, message: getMessage('sync_pushSuccess') };
    }

    // 8. Only remote changes → apply locally (or push explicit local deletes)
    if (!localHasChanges && remoteHasChanges) {
      const pendingDeletes = await getPendingLocalDeletes(profileId);
      if (pendingDeletes.length > 0) {
        const { fileChanges, shouldPush } = buildStaleBasePushChanges(
          remoteDiff,
          localFiles,
          remoteFiles,
          (p) => isGeneratedOrSettingsPath(p, backupPath),
          backupPath,
          pendingDeletes
        );
        if (shouldPush) {
          // The repository after this commit: other devices' changes stay as they are.
          const remaining = Object.fromEntries(Object.entries(remoteFiles).filter(
            ([p]) => !(p in fileChanges) && !isGeneratedOrSettingsPath(p, backupPath)
          ));
          const remoteChangesLeft = remoteDiff.removed.length > 0
            || Object.keys(remoteDiff.modified).length > 0
            || Object.keys(remoteDiff.added).some((p) => !(p in fileChanges));
          addGeneratedFiles(fileChanges, remaining, basePath, settings, 'auto', remoteFiles);

          const encSettings8 = await buildEncryptedSettings(settings);
          if (encSettings8) fileChanges[`${basePath}/${encSettings8.filename}`] = encSettings8.content;

          const bulkBlocked8 = await blockIfBulkDeletion(
            profileId,
            fileChanges,
            referencePayloadCount,
            settings,
            backupPath,
            { ...baseContentMap, ...remoteFiles }
          );
          if (bulkBlocked8) return bulkBlocked8;

          const msg = `Bookmark sync from ${deviceId.substring(0, 8)} — ${new Date().toISOString()}`;
          await debugLog(`sync() path8 stale-base push: deletes=${Object.values(fileChanges).filter((v) => v === null).length}`);
          const newCommitSha = await commitBookmarkChanges(api, msg, fileChanges, options.onProgress, { expectedParentSha: remote?.commitSha });
          await invokePushToMirrors(profileId, remaining, newCommitSha, msg);
          // With other changes still to load, the base stays: recording the new commit as synced
          // would hide them for good. The pending deletions stay until the next run has settled them.
          if (remoteChangesLeft) {
            return { success: true, message: getMessage('sync_pushSuccess'), remoteChangesLeft };
          }
          await saveSyncState(profileId, api, basePath, localFiles, newCommitSha, { marks, target });
          await clearPendingLocalDeletes(profileId);

          return { success: true, message: getMessage('sync_pushSuccess') };
        }
      }

      const remoteBlocked8 = await blockIfRemoteBulkDeletion(profileId, remoteFiles, baseContentMap, settings);
      if (remoteBlocked8) return remoteBlocked8;

      // Guard: our fetch may have returned stale data (e.g. right after our own push,
      // or the remote advanced mid-fetch). Obtain a STABLE remote snapshot before
      // overwriting local bookmarks. Since local has no changes vs base, applying the
      // latest remote is always safe — so we re-fetch instead of silently skipping.
      let effRemote = remote;
      if (!effRemote) {
        return { success: false, message: getMessage('sync_branchNotFound') };
      }
      for (let attempt = 0; attempt < 3; attempt++) {
        const verifySha = await api.getLatestCommitSha();
        if (verifySha === effRemote.commitSha) break;
        await debugLog(`sync() path8 guard: remote advanced (${effRemote.commitSha?.substring(0, 7)} -> ${verifySha?.substring(0, 7)}), re-fetching (attempt ${attempt + 1})`);
        const refetched = await fetchRemoteFileMap(api, basePath, baseFiles);
        if (!refetched) { effRemote = null; break; }
        effRemote = refetched;
      }

      if (!effRemote) {
        // Remote disappeared/emptied between fetches — do not claim in-sync.
        await debugLog('sync() path8: remote unavailable after re-fetch — asking for retry');
        return { success: false, message: getMessage('sync_remoteChangedRetry') };
      }

      const finalHead = await api.getLatestCommitSha();
      if (finalHead !== effRemote.commitSha) {
        // Remote is still moving. Don't silently report "all in sync" (which hid
        // pending remote changes before); ask the caller to retry shortly.
        await debugLog(`sync() path8: remote still changing (head=${finalHead?.substring(0, 7)}) — asking for retry`);
        await setSyncState(profileId, { lastSyncTime: new Date().toISOString() });
        return { success: false, message: getMessage('sync_remoteChangedRetry') };
      }

      // Save previous commit SHA for undo
      if (baseCommitSha) {
        await setSyncState(profileId, { previousCommitSha: baseCommitSha });
      }

      // Apply encrypted settings from remote
      const remoteSettingsEnc8 = await getRemoteEncryptedSettingsContent(effRemote.fileMap, basePath);
      await applyEncryptedSettings(remoteSettingsEnc8, settings);

      if (localEditGeneration !== editGeneration) {
        await debugLog('sync() path8: local bookmarks edited during sync — retrying before applying remote');
        return { success: false, message: getMessage('sync_remoteChangedRetry') };
      }

      await saveLocalBackup(localFiles, 'before-sync-pull', { profileId, basePath });
      const roleMap = fileMapToBookmarkTree(effRemote.fileMap, basePath);
      suppressAutoSyncUntil = Date.now() + 30000;
      const applyResult8 = await replaceLocalBookmarks(roleMap, {
        ...managedFolderOptions(settings),
        profileId,
        commitSha: effRemote.commitSha,
        recover: { mode: 'merge', files: localFiles, basePath },
      });

      const applied8 = buildAppliedBase(
        effRemote.fileMap,
        await getLocalFileMap(basePath, settings),
        (p) => isGeneratedOrSettingsPath(p, backupPath)
      );
      await debugLog(`sync() path8 pull: remoteCommitSha=${effRemote.commitSha?.substring(0, 7)}`);
      await saveSyncStateFromMaps(profileId, applied8.files, effRemote.shaMap, effRemote.commitSha, { marks: applied8.marks, target });
      await clearPendingLocalDeletes(profileId);

      return { success: true, message: applyResultMessage(getMessage('sync_loadedFromRemote'), applyResult8) };
    }

    // 9. Both changed → three-way merge
    const remoteBlocked9 = await blockIfRemoteBulkDeletion(profileId, remoteFiles, baseContentMap, settings);
    if (remoteBlocked9) return remoteBlocked9;

    const shrink = assessLocalShrink({
      localCount: countBookmarkPayloadFiles(localFiles),
      baseCount: countBookmarkPayloadFiles(baseContentMap),
      maxFraction: guardOpts.maxFraction,
      enabled: guardOpts.enabled,
    });
    if (shrink.blocked) {
      const deleteCount = shrink.baseCount - shrink.localCount;
      return await returnBulkDeleteConflict(profileId, deleteCount, shrink.baseCount);
    }

    // Renames of the same bookmark on both sides are one conflict; the rest goes through the path merge.
    const renames = extractRenameConflicts({
      localDiff,
      remoteDiff,
      baseFiles: baseContentMap,
      localFiles,
      remoteFiles,
      isBookmarkFile: isBookmarkPayloadPath,
    });
    const merged = mergeDiffs(renames.localDiff, renames.remoteDiff, localFiles, remoteFiles, baseContentMap);
    const { toPush, toApplyLocal } = merged;
    const conflicts = [...renames.conflicts, ...merged.conflicts];

    await debugLog(`sync() merge result: toPush=${Object.keys(toPush).length} toApplyLocal=${Object.keys(toApplyLocal).length} conflicts=${conflicts.length}`);

    // Per-file choices made in the popup ("this browser" / "repository") settle their conflicts.
    const { conflictChoices = {} } = await getSyncState(profileId);
    const unresolved = applyConflictChoices(conflicts, conflictChoices, toPush, toApplyLocal);

    if (unresolved.length > 0) {
      for (const c of unresolved) {
        const localPreview = c.local ? String(c.local).slice(0, 80) + (c.local.length > 80 ? '...' : '') : 'null';
        const remotePreview = c.remote ? String(c.remote).slice(0, 80) + (c.remote.length > 80 ? '...' : '') : 'null';
        await debugLog(`sync() conflict path=${c.path} local=${localPreview} remote=${remotePreview}`);
      }
      console.log('[GitSyncMarks] Merge conflicts:', unresolved.map(c => c.path));
      await setSyncState(profileId, {
        hasConflict: true,
        conflicts: unresolved.map((c) => ({ path: c.path, local: summarizeBookmarkContent(c.local), remote: summarizeBookmarkContent(c.remote) })),
      });
      return { success: false, message: getMessage('sync_conflictBothModified'), conflict: true };
    }

    // Apply remote encrypted settings if present
    const remoteSettingsEnc9 = await getRemoteEncryptedSettingsContent(remoteFiles, basePath);
    await applyEncryptedSettings(remoteSettingsEnc9, settings);

    // Apply non-conflicting changes

    // Build merged file map (local + toApplyLocal) — used for replace and push
    const mergedFiles = { ...localFiles };
    for (const [path, content] of Object.entries(toApplyLocal)) {
      if (content === null) {
        delete mergedFiles[path];
      } else {
        mergedFiles[path] = content;
      }
    }

    // Build the push set and run the bulk-delete guard BEFORE the local tree is replaced,
    // so a blocked push cannot leave local bookmarks already rewritten.
    let pushChanges = null;
    if (Object.keys(toPush).length > 0) {
      // Ensure remote matches merged state: delete paths on remote that are not in merged
      for (const path of Object.keys(remoteFiles)) {
        if (!(path in mergedFiles) && !isGeneratedOrSettingsPath(path, backupPath)) {
          toPush[path] = null;
        }
      }
      addGeneratedFiles(toPush, mergedFiles, basePath, settings, 'auto', remoteFiles);

      const encSettings9 = await buildEncryptedSettings(settings);
      if (encSettings9) toPush[`${basePath}/${encSettings9.filename}`] = encSettings9.content;

      const bulkBlocked9 = await blockIfBulkDeletion(
        profileId,
        toPush,
        referencePayloadCount,
        settings,
        backupPath,
        { ...baseContentMap, ...remoteFiles }
      );
      if (bulkBlocked9) return bulkBlocked9;
      pushChanges = toPush;
    }

    // A user edit made during the merge would be lost by the replace and by the base saved
    // afterwards. Nothing remote has been written yet, so bail out and let the next sync retry.
    if (localEditGeneration !== editGeneration) {
      await debugLog('sync() path9: local bookmarks edited during merge — retrying');
      return { success: false, message: getMessage('sync_remoteChangedRetry') };
    }

    // Save previous commit SHA for undo (before applying any changes)
    if (Object.keys(toApplyLocal).length > 0 && baseCommitSha) {
      await setSyncState(profileId, { previousCommitSha: baseCommitSha });
    }

    // Apply remote changes locally
    let applyResult9 = { created: 0, failed: [] };
    if (Object.keys(toApplyLocal).length > 0) {
      await saveLocalBackup(localFiles, 'before-merge', { profileId, basePath });
      const roleMap = fileMapToBookmarkTree(mergedFiles, basePath);
      suppressAutoSyncUntil = Date.now() + 30000;
      applyResult9 = await replaceLocalBookmarks(roleMap, {
        ...managedFolderOptions(settings),
        profileId,
        commitSha: remote?.commitSha,
        recover: { mode: 'merge', files: localFiles, basePath },
      });
    }

    // The base is what the remote holds after this sync, compared with the browser as it is right
    // now. Reading the browser after the commit instead would put a bookmark added meanwhile
    // into the base, and the next sync would take it for a remote deletion.
    const agreed = Object.keys(toApplyLocal).length > 0
      ? buildAppliedBase(
        mergedFiles,
        await getLocalFileMap(basePath, settings),
        (p) => isGeneratedOrSettingsPath(p, backupPath)
      )
      : { files: localFiles, marks };

    // Push local changes to remote
    if (pushChanges) {
      if (Object.keys(toApplyLocal).length > 0) {
        // The browser already holds the remote changes. Record that before the commit, so that
        // after a failed commit only the unpushed local edits are left to sync.
        const pendingMarks = Object.fromEntries(
          Object.entries(agreed.marks).filter(([p]) => remoteFiles[p] === mergedFiles[p])
        );
        await saveSyncStateFromMaps(profileId, remoteFiles, remote.shaMap, remote.commitSha, { marks: pendingMarks, target });
      }

      // Linkwarden Auto-Save (Mirroring)
      await mirrorToLinkwarden(pushChanges);

      const tCommit = performance.now();
      const msg = `Bookmark merge from ${deviceId.substring(0, 8)} — ${new Date().toISOString()}`;
      const newCommitSha = await commitBookmarkChanges(api, msg, pushChanges, options.onProgress, { expectedParentSha: remote?.commitSha });
      const commitMs = performance.now() - tCommit;

      await saveSyncState(profileId, api, basePath, agreed.files, newCommitSha, { marks: agreed.marks, target });
      await invokePushToMirrors(profileId, agreed.files, newCommitSha, msg);
      await debugLog(`sync() saved state: savedCount=${Object.keys(agreed.files).length} commitSha=${newCommitSha.substring(0, 7)} [${commitMs.toFixed(2)}ms push]`);
    } else {
      // Also when both sides made the same change: without a new base, deleting that bookmark
      // later would look like a remote addition and bring it back.
      await saveSyncStateFromMaps(profileId, agreed.files, remote.shaMap, remote.commitSha, { marks: agreed.marks, target });
      await debugLog(`sync() saved state: savedCount=${Object.keys(agreed.files).length} commitSha=${remote.commitSha?.substring(0, 7)} [no push]`);
    }
    await clearPendingLocalDeletes(profileId);

    // Every conflict is settled now (or there were none): clear the conflict state.
    await setSyncState(profileId, { hasConflict: false, conflicts: [], conflictChoices: {} });
    await debugLog('sync() done (merged successfully)');
    const resultMessage =
      Object.keys(toPush).length > 0
        ? getMessage('sync_pushSuccess')
        : Object.keys(toApplyLocal).length > 0
          ? applyResultMessage(getMessage('sync_loadedFromRemote'), applyResult9)
          : getMessage('sync_allInSync');
    return { success: true, message: resultMessage };

  } catch (err) {
    // The branch moved between our fetch and our commit (another device pushed). Nothing was
    // committed, so this is not an error: re-run the sync shortly instead.
    if (err?.remoteMoved === true) {
      if (remoteMovedRetries < MAX_REMOTE_MOVED_RETRIES) {
        remoteMovedRetries += 1;
        await debugLog(`sync() remote moved during sync — retry ${remoteMovedRetries}/${MAX_REMOTE_MOVED_RETRIES}`);
        debouncedSync(REMOTE_MOVED_RETRY_MS);
      } else {
        await debugLog('sync() remote moved during sync — retry limit reached, waiting for the next trigger');
      }
      return { success: false, message: getMessage('sync_remoteChangedRetry'), remoteMoved: true };
    }
    if (profileId) await setSyncState(profileId, { lastError: err.message });
    return { success: false, message: getMessage('sync_syncFailed', [err.message]) };
  } finally {
    setSyncing(false);
  }
}

/**
 * Save sync state after a push (fetches fresh SHAs from remote tree).
 */
/**
 * How many bookmarks a pull and a push would add or remove, without changing anything.
 * @returns {Promise<{success: boolean, pull?: {added: number, removed: number}, push?: {added: number, removed: number}, message?: string}>}
 */
export async function previewSync() {
  try {
    const settings = await getSettings();
    if (!isConfigured(settings)) return { success: false, message: getMessage('sync_notConfigured') };
    const api = createApi(settings);
    const basePath = settings[STORAGE_KEYS.FILE_PATH].replace(/\/+$/, '');
    // Reuse blobs whose SHA matches the stored base: a preview must not download every file.
    const profileId = settings.profileId || await getActiveProfileId();
    const { lastSyncFiles } = stateForTarget(await getSyncState(profileId), syncTargetKey(settings));
    const remote = await fetchRemoteFileMap(api, basePath, lastSyncFiles || null);
    const remoteFiles = remote?.fileMap || {};
    const { files: localFiles } = applyBaseMarks(await getLocalFileMap(basePath, settings), lastSyncFiles);
    // "from" is what the target currently holds, "to" is what it would hold after the action.
    return {
      success: true,
      pull: summarizeBookmarkDifference(localFiles, remoteFiles, isBookmarkPayloadPath),
      push: summarizeBookmarkDifference(remoteFiles, localFiles, isBookmarkPayloadPath),
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

/**
 * Restore the newest local backup. The current state is saved first, so the restore can be undone.
 * Restored bookmarks are local changes: the next sync treats them as such.
 * @returns {Promise<{success: boolean, message: string}>}
 */
export async function restoreLocalBackup() {
  if (!_acquireSyncLock()) return { success: false, message: getMessage('sync_alreadyInProgress'), alreadyInProgress: true };
  try {
    const settings = await getSettings();
    if (!settings) return { success: false, message: getMessage('popup_profileMissingTitle') };
    const { profileId } = settings;
    const backup = await getLocalBackup(0, profileId);
    if (!backup) return { success: false, message: getMessage('popup_noBackup') };
    const basePath = settings[STORAGE_KEYS.FILE_PATH].replace(/\/+$/, '');
    const backupBase = backup.basePath || basePath;
    await saveLocalBackup(await getLocalFileMap(basePath, settings), 'before-restore', { profileId, basePath });
    suppressAutoSyncUntil = Date.now() + 30000;
    await replaceLocalBookmarks(fileMapToBookmarkTree(backup.files, backupBase), {
      profileId,
      recover: { mode: 'exact', files: backup.files, basePath: backupBase },
      ...managedFolderOptions(settings),
    });
    return { success: true, message: getMessage('popup_backupRestored') };
  } catch (err) {
    return { success: false, message: getMessage('popup_error', [err.message]) };
  } finally {
    _releaseSyncLock();
  }
}

/**
 * Replace this browser's bookmarks with an imported file. The current state is backed up first.
 * Imported bookmarks are local changes: the next sync treats them as such.
 * @param {Object<string, {title: string, children: object[]}>} roleMap
 * @returns {Promise<{success: boolean, message: string}>}
 */
export async function importBookmarks(roleMap) {
  if (!_acquireSyncLock()) return { success: false, message: getMessage('sync_alreadyInProgress'), alreadyInProgress: true };
  try {
    const settings = await getSettings();
    if (!settings) return { success: false, message: getMessage('popup_profileMissingTitle') };
    const { profileId } = settings;
    const basePath = settings[STORAGE_KEYS.FILE_PATH].replace(/\/+$/, '');
    await saveLocalBackup(await getLocalFileMap(basePath, settings), 'before-import', { profileId, basePath });
    suppressAutoSyncUntil = Date.now() + 30000;
    const stats = await replaceLocalBookmarks(roleMap, managedFolderOptions(settings));
    const failed = stats?.failed?.length || 0;
    const message = failed
      ? `${getMessage('options_importSuccess')} ${getMessage('sync_applyPartialFailures', [String(failed)])}`
      : getMessage('options_importSuccess');
    return { success: true, message };
  } catch (err) {
    return { success: false, message: getMessage('options_importError', [err.message]) };
  } finally {
    _releaseSyncLock();
  }
}

export async function saveSyncState(profileId, api, basePath, localFiles, commitSha, options = {}) {
  const shaMap = await fetchRemoteShaMap(api, basePath, commitSha);
  await saveSyncStateFromMaps(profileId, localFiles, shaMap, commitSha, options);
}

/**
 * Save sync state from pre-computed maps.
 * @param {string} profileId
 * @param {Object<string, string>} localFiles
 * @param {Object<string, string>} shaMap
 * @param {string|null} commitSha
 * @param {{ marks?: Object<string, import('./sync-base.js').BaseMark>, target?: string }} [options]
 *   target: repository location the maps came from; defaults to the profile's stored settings
 */
export async function saveSyncStateFromMaps(profileId, localFiles, shaMap, commitSha, { marks = {}, target } = {}) {
  const settings = await getSettingsForProfile(profileId);
  const backupPath = settings?.bitwardenBackupPath;
  const syncFiles = {};
  for (const [path, content] of Object.entries(localFiles)) {
    // Base state only needs files that participate in diffs/merges. Generated and
    // settings files are excluded from diffing, so storing their content only wastes
    // local-storage quota (which is tight for very large bookmark sets).
    if (isGeneratedOrSettingsPath(path, backupPath)) continue;
    syncFiles[path] = {
      sha: shaMap[path] || null,
      content,
      ...marks[path],
    };
  }

  const now = new Date().toISOString();
  const baseState = {
    target: target || (settings ? syncTargetKey(settings) : null),
    lastCommitSha: commitSha,
    lastSyncTime: now,
    lastSyncWithChangesTime: now,
    hasConflict: false,
    conflicts: [],
    conflictChoices: {},
    conflictReason: null,
    pendingDelete: null,
    lastError: null,
  };

  try {
    await setSyncState(profileId, { ...baseState, lastSyncFiles: syncFiles });
  } catch (err) {
    // chrome.storage.local quota exceeded while persisting the base file map.
    // Save the lightweight state without it so we don't lose the commit pointer;
    // the next sync re-fetches the full remote (no data loss, just slower).
    await debugLog(`saveSyncState: persisting base file map failed (${err?.message}); saving without lastSyncFiles`);
    await setSyncState(profileId, { ...baseState, lastSyncFiles: null });
  }
}

export async function getSyncStatus() {
  const profileId = await getActiveProfileId();
  const state = await getSyncState(profileId);
  const settings = await getSettings();
  const mirrors = settings?.mirrors || [];
  const mirrorState = state.mirrors || {};
  const mirrorStatuses = mirrors.map((m) => ({
    id: m.id,
    label: m.label || m.repo || m.id,
    paused: !!m.paused,
    lastPushedCommitSha: mirrorState[m.id]?.lastPushedCommitSha || null,
    lastError: mirrorState[m.id]?.lastError || null,
    lastPushTime: mirrorState[m.id]?.lastPushTime || null,
  }));
  const mirrorOk = mirrorStatuses.filter((m) => !m.paused && !m.lastError).length;
  const mirrorActive = mirrorStatuses.filter((m) => !m.paused).length;
  return {
    configured: isConfigured(settings),
    // The active profile was deleted on another device: a different one has to be chosen.
    profileMissing: !settings,
    lastSyncTime: state.lastSyncTime || null,
    lastSyncWithChangesTime: state.lastSyncWithChangesTime || null,
    lastCommitSha: state.lastCommitSha || null,
    hasConflict: state.hasConflict || false,
    conflicts: state.conflicts || [],
    conflictChoices: state.conflictChoices || {},
    conflictReason: state.conflictReason || null,
    pendingDelete: state.pendingDelete || null,
    lastError: state.lastError || null,
    tokenExpiresAt: state.tokenExpiresAt || null,
    autoSync: settings?.[STORAGE_KEYS.AUTO_SYNC] ?? false,
    repoOwner: settings?.[STORAGE_KEYS.REPO_OWNER] || '',
    repoName: settings?.[STORAGE_KEYS.REPO_NAME] || '',
    gitProvider: settings?.[STORAGE_KEYS.GIT_PROVIDER] || 'github',
    serverUrl: settings?.[STORAGE_KEYS.SERVER_URL] || '',
    mirrorStatuses,
    mirrorSummary: mirrorActive > 0 ? `${mirrorOk}/${mirrorActive}` : null,
  };
}

export function isSyncInProgress() { return isSyncing; }

export function isAutoSyncSuppressed() { return Date.now() < suppressAutoSyncUntil; }

/** Title and URL of a bookmark file for the conflict list (null when the file is gone). */
function summarizeBookmarkContent(content) {
  if (content === null || content === undefined) return null;
  try {
    const parsed = JSON.parse(content);
    return { title: parsed.title || '', url: parsed.url || '' };
  } catch {
    return { title: '', url: '' };
  }
}

/**
 * Remember the popup's choice for one conflicting file. The next sync applies it.
 * @param {string} path - Conflicting file path
 * @param {'local'|'remote'} choice
 */
export async function resolveConflictFile(path, choice) {
  const profileId = await getActiveProfileId();
  const { conflictChoices = {} } = await getSyncState(profileId);
  await setSyncState(profileId, { conflictChoices: { ...conflictChoices, [path]: choice } });
}

/**
 * Count a user bookmark edit (called from the bookmark event listeners). In-memory only:
 * a sync compares the count before applying remote content. Pending deletes for the
 * stale-base push are recorded separately (addPendingLocalDeletes in background.js).
 * Ignored inside the suppression window, which covers our own replace echoes.
 */
export function noteLocalBookmarkEdit() {
  if (isAutoSyncSuppressed()) return;
  localEditGeneration += 1;
}

export function getLocalEditGeneration() { return localEditGeneration; }

export function _acquireSyncLock() {
  if (isSyncing) return false;
  setSyncing(true);
  return true;
}
export function _releaseSyncLock() { setSyncing(false); }
export function _suppressAutoSyncUntil(ts) { suppressAutoSyncUntil = ts; }

/**
 * Max wait: sync at latest after 30s or 6× debounce delay (prevents infinite deferral).
 */
const MAX_WAIT_MULTIPLIER = 6;
const MAX_WAIT_MIN_MS = 30000;

/**
 * True while a debounce timer is pending. The service worker can be stopped after ~30 s idle,
 * which would drop the timer, so a pending debounce holds a keep-alive until it fires.
 */
let debounceHoldsKeepAlive = false;

export function debouncedSync(delayMs = 5000, onComplete = null) {
  const maxWaitMs = Math.max(MAX_WAIT_MIN_MS, MAX_WAIT_MULTIPLIER * delayMs);
  if (!debounceHoldsKeepAlive) {
    startKeepAlive();
    debounceHoldsKeepAlive = true;
  }

  const runSync = async () => {
    // Coalesce: if a sync is already running, re-arm the debounce so changes made
    // during the in-flight sync are not lost. Keep the max-wait timer bounding total
    // deferral so we cannot starve indefinitely.
    if (isSyncing) {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(runSync, delayMs);
      if (!maxWaitTimer) maxWaitTimer = setTimeout(runSync, maxWaitMs);
      return;
    }

    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = null;
    if (maxWaitTimer) clearTimeout(maxWaitTimer);
    maxWaitTimer = null;
    if (debounceHoldsKeepAlive) {
      debounceHoldsKeepAlive = false;
      stopKeepAlive();
    }

    const settings = await getSettings();
    if (settings?.[STORAGE_KEYS.AUTO_SYNC]) {
      console.log('[GitSyncMarks] Auto-sync triggered');
      let result;
      try {
        result = await sync();
      } catch (err) {
        console.error('[GitSyncMarks] Auto-sync failed:', err);
        return;
      }
      console.log('[GitSyncMarks] Auto-sync result:', result.message);
      if (!result.alreadyInProgress && onComplete) onComplete(result);
    }
  };

  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(runSync, delayMs);

  if (!maxWaitTimer) {
    maxWaitTimer = setTimeout(runSync, maxWaitMs);
  }
}

// Legacy alias for backward compatibility
export const debouncedPush = debouncedSync;

/**
 * Deterministic bootstrap entry for onboarding first sync.
 * Uses the normal sync merge path (no dedicated push loop).
 * @param {import('./connection-settings.js').ConnectionFormFields|null|undefined} [connectionOverride]
 * @returns {Promise<{success: boolean, message: string}>}
 */
export async function bootstrapFirstSync(connectionOverride = null, { onProgress } = {}) {
  let result = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    result = await sync({ connectionOverride, onProgress });
    if (result?.success || !result?.remoteMoved) break;
  }
  return result;
}

export { replaceLocalBookmarks, createBookmarkTree } from './bookmark-replace.js';

/**
 * Repair the browser tree after an apply that was interrupted (service worker or browser stopped).
 * An interrupted sync is undone and then simply runs again, so unpushed local edits survive;
 * bookmarks added since the interruption are kept. A replace that the user asked for (pull,
 * restore, profile switch) is completed instead.
 * @param {{ fromSync?: boolean, onProgress?: Function, connectionOverride?: object }} [options]
 */
export async function recoverPartialApplyIfNeeded(options = {}) {
  const marker = await getApplyInProgress();
  if (!marker) return null;
  if (options.fromSync !== true && !_acquireSyncLock()) return null;
  try {
    const profileId = await getActiveProfileId();
    if (marker.profileId !== profileId) {
      // The switch stopped before the target profile became active: nothing was changed yet.
      await clearApplyInProgress();
      return null;
    }
    await debugLog(`recoverPartialApply: profile=${marker.profileId} mode=${marker.recover?.mode || 'pull'}`);
    const { recover } = marker;
    if (!recover) {
      // Marker of an older version: it does not say what the tree looked like.
      const result = await pull({
        fromSync: true,
        onProgress: options.onProgress,
        connectionOverride: options.connectionOverride,
      });
      if (result.success) await clearApplyInProgress();
      return result;
    }
    const settings = await getSettings();
    const files = recover.mode === 'merge'
      ? { ...await getLocalFileMap(recover.basePath, settings), ...recover.files }
      : recover.files;
    suppressAutoSyncUntil = Date.now() + 30000;
    await replaceLocalBookmarks(fileMapToBookmarkTree(files, recover.basePath), {
      ...managedFolderOptions(settings),
      profileId,
      commitSha: marker.commitSha,
      recover: { ...recover, files },
      emptyMissingRoles: recover.mode === 'exact' && marker.recover.complete === true,
    });
    return { success: true, message: getMessage('sync_allInSync') };
  } finally {
    if (options.fromSync !== true) _releaseSyncLock();
  }
}
