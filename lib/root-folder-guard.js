/**
 * Notices when another root folder takes part in sync (Chrome keeps separate account and local
 * bookmark bars; signing in or out changes which one is used). The stored merge bases then
 * describe a different folder, and everything missing in the new one would look deleted.
 */

import { detectRootFolderRole, selectRootFolders, SYNC_ROLES } from './bookmark-serializer.js';
import { log as debugLog } from './debug-log.js';
import { SYNC_STATE } from './profile-manager.js';
import { LOCAL_STORAGE_KEYS } from './storage-keys.js';

const { SYNC_ROOT_IDS } = LOCAL_STORAGE_KEYS;

/**
 * Drop all merge bases when the synced root folders changed, so the next sync asks which side
 * to keep instead of deleting. Call while holding the sync lock.
 */
export async function forgetBasesIfRootsChanged() {
  const roots = (await chrome.bookmarks.getTree())[0]?.children || [];
  const selected = selectRootFolders(roots);
  const current = SYNC_ROLES.map((role) => selected[role]?.id ?? '').join('|');
  const local = await chrome.storage.local.get({ [SYNC_ROOT_IDS]: null, [SYNC_STATE]: {} });
  if (local[SYNC_ROOT_IDS] === current) return;

  // Before 3.2 nothing was recorded and folders sharing a role were synced as one.
  const recorded = local[SYNC_ROOT_IDS] !== null;
  const hadSeveral = SYNC_ROLES.some(
    (role) => roots.filter((folder) => detectRootFolderRole(folder) === role).length > 1
  );
  const update = { [SYNC_ROOT_IDS]: current };
  if (recorded || hadSeveral) {
    await debugLog(`sync roots changed: ${local[SYNC_ROOT_IDS]} -> ${current}; merge bases dropped`);
    update[SYNC_STATE] = Object.fromEntries(Object.entries(local[SYNC_STATE]).map(
      ([id, state]) => [id, { ...state, lastSyncFiles: null, lastCommitSha: null }]
    ));
  }
  await chrome.storage.local.set(update);
}
