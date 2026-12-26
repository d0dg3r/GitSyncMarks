/**
 * Profile switch: bring the current profile up to date, load the target's bookmarks, apply them.
 * Separate from profile-manager.js so switch can statically import commit/sync helpers
 * without creating sync-core ↔ profile-manager cycles in the MV3 service worker.
 *
 * Bookmarks that cannot be uploaded before the switch (offline, conflict, blocked bulk deletion)
 * are parked in the profile's sync state together with the base they were edited against, and
 * restored on the way back. The next sync then merges them like any other local edit.
 */

import { createGitProvider } from './git-provider.js';
import { fileMapToBookmarkTree } from './bookmark-serializer.js';
import { fetchRemoteFileMap } from './remote-fetch.js';
import { replaceLocalBookmarks, markApplyInProgress, clearApplyInProgress } from './bookmark-replace.js';
import {
  sync,
  isSyncInProgress,
  saveSyncStateFromMaps,
  recoverPartialApplyIfNeeded,
  _acquireSyncLock,
  _releaseSyncLock,
  _suppressAutoSyncUntil,
} from './sync-core.js';
import {
  getSettingsForProfile,
  getLocalFileMap,
  hasBookmarkPayloadFiles,
  isConfigured,
  isGeneratedOrSettingsPath,
  managedFolderOptions,
} from './sync-settings.js';
import { applyBaseMarks, buildAppliedBase, stateForTarget, syncTargetKey } from './sync-base.js';
import { forgetBasesIfRootsChanged } from './root-folder-guard.js';
import { saveLocalBackup } from './local-backup.js';
import { buildSwitchPushChanges, loadTargetFileMapForSwitch } from './profile-switch-logic.js';
import {
  getProfiles,
  getActiveProfileId,
  setActiveProfileId,
  getSyncState,
  setSyncState,
  clearPendingLocalDeletes,
} from './profile-manager.js';
import { getMessage } from './i18n.js';

/** @typedef {{ phase?: string, step?: number, totalSteps?: number, current?: number, total?: number }} ProfileSwitchProgress */

const PROFILE_SWITCH_STEPS = 3;

function basePathOf(settings) {
  return String(settings?.filePath || 'bookmarks').replace(/\/+$/, '');
}

/**
 * The browser's bookmarks of a profile and whether they differ from its last synced state.
 * @returns {Promise<{ files: Object<string, string>, unsynced: boolean }>}
 */
async function readCurrentBookmarks(profileId, settings) {
  const files = await getLocalFileMap(basePathOf(settings), settings);
  const { lastSyncFiles } = stateForTarget(await getSyncState(profileId), syncTargetKey(settings));
  if (!lastSyncFiles) return { files, unsynced: hasBookmarkPayloadFiles(files) };
  const { hasChanges } = buildSwitchPushChanges(
    applyBaseMarks(files, lastSyncFiles).files,
    lastSyncFiles,
    settings.bitwardenBackupPath
  );
  return { files, unsynced: hasChanges };
}

/**
 * Switch to another profile. Runs a normal (guarded) sync of the current profile first when it
 * has unsynced changes; whatever cannot be synced stays on this device for later.
 * @param {string} targetId - Profile ID to switch to
 * @param {{ onProgress?: (progress: ProfileSwitchProgress) => void }} options
 * @returns {Promise<{ success: boolean, message?: string, warning?: string, alreadyInProgress?: boolean }>}
 */
export async function switchProfile(targetId, options = {}) {
  const { onProgress } = options;
  const reportStep = (step, extra = {}) => {
    onProgress?.({ phase: 'switching', step, totalSteps: PROFILE_SWITCH_STEPS, ...extra });
  };
  const busy = () => ({ success: false, alreadyInProgress: true, message: getMessage('sync_alreadyInProgress') });
  if (isSyncInProgress()) return busy();

  const profiles = await getProfiles();
  if (!profiles[targetId]) throw new Error(getMessage('transfer_profileNotFound'));
  const currentId = await getActiveProfileId();
  if (currentId === targetId) return { success: true };

  await recoverPartialApplyIfNeeded();
  reportStep(1);

  let syncProblem = null;
  if (profiles[currentId]) {
    const settings = await getSettingsForProfile(currentId);
    if (isConfigured(settings) && (await readCurrentBookmarks(currentId, settings)).unsynced) {
      const result = await sync({
        onProgress: (payload) => onProgress?.({ ...payload, step: 1, totalSteps: PROFILE_SWITCH_STEPS }),
      });
      if (result.alreadyInProgress) return busy();
      if (!result.success) syncProblem = result.message;
    }
  }

  if (!_acquireSyncLock()) return busy();
  try {
    reportStep(2);
    await forgetBasesIfRootsChanged();
    const targetSettings = await getSettingsForProfile(targetId);
    const targetBasePath = basePathOf(targetSettings);
    const targetKey = syncTargetKey(targetSettings);
    const storedTarget = await getSyncState(targetId);
    const targetState = stateForTarget(storedTarget, targetKey);
    const parked = storedTarget.parkedBookmarks || null;

    let targetFiles;
    let sourceBasePath = targetBasePath;
    let remote = null;
    let loadProblem = null;
    if (parked) {
      targetFiles = parked.files;
      sourceBasePath = parked.basePath || targetBasePath;
    } else {
      const loaded = await loadTargetFileMapForSwitch({
        targetState,
        targetSettings,
        targetBasePath,
        createGitProvider,
        fetchRemoteFileMap,
        log: (message) => console.warn('[GitSyncMarks]', message),
      });
      if (loaded.error) {
        // With a rejected token or a missing repository the profile must stay reachable, or its
        // settings could never be corrected. It starts empty; the first sync then pulls.
        if (![401, 403, 404].includes(loaded.error.statusCode)) {
          return { success: false, message: getMessage('profileSwitch_targetUnavailable', [loaded.error.message]) };
        }
        loadProblem = loaded.error.message;
      }
      targetFiles = loaded.fileMap;
      remote = loaded.remote || null;
    }

    reportStep(3);

    let parkedCurrent = false;
    if (profiles[currentId]) {
      const settings = await getSettingsForProfile(currentId);
      const { files, unsynced } = await readCurrentBookmarks(currentId, settings);
      const state = stateForTarget(await getSyncState(currentId), syncTargetKey(settings));
      const basePath = basePathOf(settings);
      await saveLocalBackup(files, 'before-profile-switch', { profileId: currentId, basePath });
      parkedCurrent = unsynced;
      await setSyncState(currentId, {
        parkedBookmarks: unsynced
          ? {
            files,
            basePath,
            target: syncTargetKey(settings),
            base: state.lastSyncFiles || null,
            commitSha: state.lastCommitSha || null,
          }
          : null,
      });
    }

    if (!profiles[currentId]) {
      // Deleted on another device. The bookmarks go to the backups of the target profile, where
      // "restore backup" can reach them.
      const files = await getLocalFileMap(targetBasePath, targetSettings);
      await saveLocalBackup(files, 'before-profile-switch', { profileId: targetId, basePath: targetBasePath });
    }

    if (parked) {
      // The edits were made against this base, whatever happened to the stored one since.
      const usable = parked.target === targetKey;
      await setSyncState(targetId, {
        lastSyncFiles: usable ? parked.base : null,
        lastCommitSha: usable ? parked.commitSha : null,
        target: targetKey,
      });
    }

    // Written before the profile changes hands, so a stop in between is recognised.
    const recover = { mode: 'exact', complete: true, files: targetFiles, basePath: sourceBasePath };
    const commitSha = remote?.commitSha || targetState.lastCommitSha || null;
    await markApplyInProgress(targetId, commitSha, recover);
    _suppressAutoSyncUntil(Date.now() + 30000);
    await setActiveProfileId(targetId);
    await replaceLocalBookmarks(fileMapToBookmarkTree(targetFiles, sourceBasePath), {
      ...managedFolderOptions(targetSettings),
      profileId: targetId,
      commitSha,
      recover,
      emptyMissingRoles: true,
    });

    if (remote) {
      const applied = buildAppliedBase(
        remote.fileMap,
        await getLocalFileMap(targetBasePath, targetSettings),
        (p) => isGeneratedOrSettingsPath(p, targetSettings.bitwardenBackupPath)
      );
      await saveSyncStateFromMaps(targetId, applied.files, remote.shaMap || {}, remote.commitSha, {
        marks: applied.marks,
        target: targetKey,
      });
    }
    await setSyncState(targetId, { parkedBookmarks: null });
    await clearApplyInProgress();
    await clearPendingLocalDeletes(currentId);
    await clearPendingLocalDeletes(targetId);
    console.log('[GitSyncMarks] Switched to profile', targetId);

    const warning = loadProblem
      ? getMessage('profileSwitch_targetNotLoaded', [loadProblem])
      : parkedCurrent && syncProblem
        ? getMessage('profileSwitch_changesParked', [profiles[currentId].name || currentId, syncProblem])
        : undefined;
    return { success: true, warning };
  } finally {
    _releaseSyncLock();
  }
}
