/**
 * Options Page – sync schedule, notifications, deletion guard, menu extras.
 * Every control saves on change; numbers outside their range are corrected in the field.
 */

import { getMessage } from '../lib/i18n.js';
import { clearElement } from '../lib/dom-utils.js';
import { SYNC_PRESETS } from '../lib/sync-engine.js';
import { getActiveProfileId, saveProfile } from '../lib/profile-manager.js';
import { STORAGE_KEYS } from '../lib/storage-keys.js';
import { showToast } from '../lib/dialogs.js';
import { onSettingsSyncToggled } from './settings-sync.js';

const input = (id) => /** @type {HTMLInputElement} */ (document.getElementById(id));
const autoSync = input('auto-sync');
const preset = input('sync-profile');
const interval = input('sync-interval');
const delay = input('debounce-delay');
const syncOnStartup = input('sync-on-startup');
const syncOnFocus = input('sync-on-focus');
const notifications = input('notifications-mode');
const switchWithoutConfirm = input('profile-switch-without-confirm');
const settingsToGit = input('sync-settings-to-git');
const threshold = input('open-all-threshold');
const guardEnabled = input('delete-guard-enabled');
const guardPercent = input('delete-guard-max-percent');
const quickFolders = [1, 2, 3].map((n) => input(`quick-folder-${n}`));

/** Read a number field and write the corrected value back. */
function readNumber(el, fallback) {
  const value = Math.round(Number(el.value));
  const valid = el.value.trim() !== '' && Number.isFinite(value) ? value : fallback;
  const clamped = Math.min(Number(el.max), Math.max(Number(el.min), valid));
  el.value = String(clamped);
  return clamped;
}

function presetFor(minutes, debounceMs) {
  const match = Object.entries(SYNC_PRESETS).find(([key, value]) =>
    key !== 'custom' && value.interval === minutes && value.debounceMs === debounceMs);
  return match ? match[0] : 'custom';
}

function updateCustomFields() {
  document.getElementById('sync-custom-fields').style.display = preset.value === 'custom' ? '' : 'none';
}

async function save(values) {
  try {
    await chrome.storage.sync.set(values);
    showToast(getMessage('options_settingsSaved'));
  } catch (err) {
    showToast(getMessage('options_error', [err.message]), 'error');
  }
}

async function saveToProfile(values) {
  try {
    await saveProfile(await getActiveProfileId(), values);
    showToast(getMessage('options_settingsSaved'));
  } catch (err) {
    showToast(getMessage('options_error', [err.message]), 'error');
  }
}

async function saveSchedule() {
  const chosen = SYNC_PRESETS[preset.value];
  if (preset.value !== 'custom' && chosen) {
    interval.value = String(chosen.interval);
    delay.value = String(Math.round(chosen.debounceMs / 1000));
  }
  updateCustomFields();
  await save({
    [STORAGE_KEYS.AUTO_SYNC]: autoSync.checked,
    [STORAGE_KEYS.SYNC_PROFILE]: preset.value,
    [STORAGE_KEYS.SYNC_INTERVAL]: readNumber(interval, 15),
    [STORAGE_KEYS.DEBOUNCE_DELAY]: readNumber(delay, 5) * 1000,
  });
  // Re-arms the alarm.
  await chrome.runtime.sendMessage({ action: 'settingsChanged' }).catch(() => {});
}

// ---- Quick folders ----

async function listBookmarkFolders() {
  const folders = [];
  const visit = (node, parents) => {
    if (node.url) return;
    const path = [...parents, node.title].filter(Boolean);
    folders.push({ id: node.id, label: path.join(' / ') || node.id });
    for (const child of node.children || []) visit(child, path);
  };
  for (const root of await chrome.bookmarks.getTree()) {
    for (const child of root.children || []) visit(child, []);
  }
  return folders;
}

async function renderQuickFolders(selectedIds) {
  const folders = await listBookmarkFolders();
  quickFolders.forEach((el, index) => {
    clearElement(el);
    for (const { id, label } of [{ id: '', label: getMessage('options_contextMenuQuickFolderNone') }, ...folders]) {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = label;
      el.append(option);
    }
    el.value = folders.some((folder) => folder.id === selectedIds[index]) ? selectedIds[index] : '';
  });
}

// ---- Load and wire up ----

/** @param {object} profile - active profile */
export async function loadGeneral(profile) {
  const stored = await chrome.storage.sync.get({
    autoSync: true,
    syncInterval: 15,
    debounceDelay: 5000,
    syncProfile: '',
    syncOnStartup: false,
    syncOnFocus: false,
    notificationsMode: '',
    notificationsEnabled: true,
    profileSwitchWithoutConfirm: false,
    syncSettingsToGit: false,
    [STORAGE_KEYS.CONTEXT_OPEN_ALL_THRESHOLD]: 15,
  });
  autoSync.checked = stored.autoSync !== false;
  interval.value = String(stored.syncInterval);
  delay.value = String(Math.round(stored.debounceDelay / 1000));
  preset.value = stored.syncProfile === 'custom' ? 'custom' : presetFor(stored.syncInterval, stored.debounceDelay);
  updateCustomFields();
  syncOnStartup.checked = stored.syncOnStartup === true;
  syncOnFocus.checked = stored.syncOnFocus === true;
  // Versions before the three-way choice only stored on/off.
  notifications.value = stored.notificationsMode || (stored.notificationsEnabled ? 'all' : 'off');
  switchWithoutConfirm.checked = stored.profileSwitchWithoutConfirm === true;
  settingsToGit.checked = stored.syncSettingsToGit === true;
  threshold.value = String(stored[STORAGE_KEYS.CONTEXT_OPEN_ALL_THRESHOLD]);
  guardEnabled.checked = profile?.deleteGuardEnabled !== false;
  guardPercent.value = String(Math.round((profile?.deleteGuardMaxFraction ?? 0.15) * 100));
  await renderQuickFolders(profile?.contextQuickFolderIds || []);
}

export function initGeneral() {
  for (const el of [autoSync, preset, interval, delay]) el.addEventListener('change', saveSchedule);
  syncOnStartup.addEventListener('change', () => save({ [STORAGE_KEYS.SYNC_ON_STARTUP]: syncOnStartup.checked }));
  syncOnFocus.addEventListener('change', () => save({ [STORAGE_KEYS.SYNC_ON_FOCUS]: syncOnFocus.checked }));
  notifications.addEventListener('change', () => save({ [STORAGE_KEYS.NOTIFICATIONS_MODE]: notifications.value }));
  switchWithoutConfirm.addEventListener('change', () =>
    save({ [STORAGE_KEYS.PROFILE_SWITCH_WITHOUT_CONFIRM]: switchWithoutConfirm.checked }));
  threshold.addEventListener('change', () =>
    save({ [STORAGE_KEYS.CONTEXT_OPEN_ALL_THRESHOLD]: readNumber(threshold, 15) }));
  settingsToGit.addEventListener('change', async () => {
    await save({ [STORAGE_KEYS.SYNC_SETTINGS_TO_GIT]: settingsToGit.checked });
    await onSettingsSyncToggled();
  });
  for (const el of [guardEnabled, guardPercent]) {
    el.addEventListener('change', () => saveToProfile({
      deleteGuardEnabled: guardEnabled.checked,
      deleteGuardMaxFraction: readNumber(guardPercent, 15) / 100,
    }));
  }
  for (const el of quickFolders) {
    el.addEventListener('change', () => saveToProfile({
      contextQuickFolderIds: quickFolders.map((other) => other.value).filter(Boolean),
    }));
  }
  document.getElementById('quick-folders-refresh-btn').addEventListener('click', async () => {
    await renderQuickFolders(quickFolders.map((el) => el.value));
    showToast(getMessage('options_contextMenuFoldersRefreshed'));
  });
}
