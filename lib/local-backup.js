/**
 * Local backups of the browser's bookmark files, taken right before a sync, pull, profile switch,
 * history restore or import replaces local bookmarks. Keeps the last few snapshots per profile in
 * chrome.storage.local, so a bad state can be undone on this device without Git history.
 */

import { getActiveProfileId, getProfiles } from './profile-manager.js';

const BACKUP_KEY = 'localBackups';
/** Metadata of the snapshots (newest first), kept apart so status reads stay small. */
export const BACKUP_INFO_KEY = 'localBackupsInfo';
/** Snapshots kept per profile; older ones are dropped. */
export const MAX_LOCAL_BACKUPS = 3;

/** @typedef {{ createdAt: string, reason: string, profileId?: string, basePath?: string, files: Object<string, string> }} LocalBackup */

async function readBackups() {
  const stored = await chrome.storage.local.get({ [BACKUP_KEY]: [] });
  return Array.isArray(stored[BACKUP_KEY]) ? stored[BACKUP_KEY] : [];
}

/**
 * Snapshots written before 3.2 do not say which profile they belong to. They are only
 * offered while there is a single profile, because restoring one into the wrong profile
 * would push its bookmarks to the wrong repository.
 */
async function profileFilter(profileId) {
  const id = profileId || (await getActiveProfileId());
  const single = Object.keys(await getProfiles()).length <= 1;
  return (entry) => (entry.profileId ? entry.profileId === id : single);
}

function sameFiles(a, b) {
  const keys = Object.keys(a || {});
  return keys.length === Object.keys(b || {}).length && keys.every((key) => a[key] === b[key]);
}

/**
 * Store a snapshot of the local bookmark file map (newest first).
 * A snapshot identical to the newest one of the same profile is skipped, so repeated
 * operations cannot push the useful older snapshots out.
 * @param {Object<string, string>} files - Local file map (path → content)
 * @param {string} reason - Why the snapshot was taken (e.g. 'before-pull')
 * @param {{ profileId?: string|null, basePath?: string }} [owner] - Defaults to the active profile
 */
export async function saveLocalBackup(files, reason, { profileId = null, basePath } = {}) {
  const id = profileId || (await getActiveProfileId());
  const existing = await readBackups();
  const latest = existing.find((b) => b.profileId === id);
  if (latest && sameFiles(latest.files, files)) return;

  const kept = new Map();
  const backups = [
    { createdAt: new Date().toISOString(), reason, profileId: id, basePath, files },
    ...existing,
  ].filter((backup) => {
    const count = (kept.get(backup.profileId) || 0) + 1;
    kept.set(backup.profileId, count);
    return count <= MAX_LOCAL_BACKUPS;
  });
  const info = backups.map((b) => ({
    createdAt: b.createdAt,
    reason: b.reason,
    profileId: b.profileId,
    fileCount: Object.keys(b.files || {}).length,
  }));
  await chrome.storage.local.set({ [BACKUP_KEY]: backups, [BACKUP_INFO_KEY]: info });
}

/**
 * Newest snapshot of a profile without its file contents (for UI).
 * @param {string|null} [profileId] - Defaults to the active profile
 * @returns {Promise<{createdAt: string, reason: string, fileCount: number}|null>}
 */
export async function getLatestLocalBackupInfo(profileId = null) {
  const stored = await chrome.storage.local.get({ [BACKUP_INFO_KEY]: [] });
  const info = Array.isArray(stored[BACKUP_INFO_KEY]) ? stored[BACKUP_INFO_KEY] : [];
  if (info.length === 0) return null;
  return info.find(await profileFilter(profileId)) || null;
}

/**
 * Snapshot of a profile at the given position (0 = newest), including its file map.
 * @param {number} [index=0]
 * @param {string|null} [profileId] - Defaults to the active profile
 * @returns {Promise<LocalBackup|null>}
 */
export async function getLocalBackup(index = 0, profileId = null) {
  const backups = await readBackups();
  if (backups.length === 0) return null;
  return backups.filter(await profileFilter(profileId))[index] || null;
}
