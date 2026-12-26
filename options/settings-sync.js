/**
 * Options Page – encrypted copies of the settings in the repository, one per device.
 */

import { formatDateTime, getMessage } from '../lib/i18n.js';
import { clearElement } from '../lib/dom-utils.js';
import { LOCAL_STORAGE_KEYS } from '../lib/storage-keys.js';
import { askConfirm, askText } from '../lib/dialogs.js';

const PASSWORD_MASK = '********';

const enabledInput = /** @type {HTMLInputElement} */ (document.getElementById('sync-settings-to-git'));
const optionsGroup = document.getElementById('settings-sync-options-group');
const passwordInput = /** @type {HTMLInputElement} */ (document.getElementById('settings-sync-password'));
const savePasswordBtn = /** @type {HTMLButtonElement} */ (document.getElementById('settings-sync-save-pw-btn'));
const passwordResult = document.getElementById('settings-sync-result');
const nameInput = /** @type {HTMLInputElement} */ (document.getElementById('settings-sync-client-name'));
const createBtn = /** @type {HTMLButtonElement} */ (document.getElementById('settings-sync-create-btn'));
const deviceList = /** @type {HTMLSelectElement} */ (document.getElementById('settings-sync-device-list'));
const importBtn = /** @type {HTMLButtonElement} */ (document.getElementById('settings-sync-import-btn'));
const pushBtn = /** @type {HTMLButtonElement} */ (document.getElementById('settings-sync-push-selected-btn'));
const loadBtn = /** @type {HTMLButtonElement} */ (document.getElementById('settings-sync-load-btn'));
const actionResult = document.getElementById('settings-sync-import-result');

let copies = [];
let busy = false;

function showResult(el, message, type) {
  el.textContent = message;
  el.className = `validation-result ${type}`;
}

function ownAlias() {
  return nameInput.value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
}

function updateButtons() {
  const usable = !busy && !!ownAlias() && copies.length > 0;
  deviceList.disabled = !usable;
  importBtn.disabled = !usable;
  pushBtn.disabled = !usable;
  createBtn.disabled = busy || !ownAlias();
  loadBtn.disabled = busy;
}

const refOf = (copy) => copy.path || copy.filename;
const nameOf = (copy) => copy.alias || copy.name || copy.filename;
const selectedCopy = () => copies.find((copy) => refOf(copy) === deviceList.value) || null;

function renderCopies(next) {
  copies = next;
  clearElement(deviceList);
  for (const copy of copies) {
    const option = document.createElement('option');
    option.value = refOf(copy);
    option.textContent = nameOf(copy) + (copy.updatedAt ? ` · ${formatDateTime(copy.updatedAt)}` : '');
    deviceList.append(option);
  }
  if (!copies.length) {
    const option = document.createElement('option');
    option.textContent = getMessage('options_settingsSyncImportEmpty');
    deviceList.append(option);
  }
  const own = `profiles/${ownAlias()}/settings.enc`;
  if (copies.some((copy) => refOf(copy) === own)) deviceList.value = own;
  updateButtons();
}

/** Run one repository action; the buttons are locked meanwhile and always released again. */
async function run(job) {
  if (busy) return;
  busy = true;
  updateButtons();
  showResult(actionResult, '', '');
  try {
    await job();
  } catch (err) {
    showResult(actionResult, getMessage('options_error', [err.message]), 'error');
  } finally {
    busy = false;
    updateButtons();
  }
}

async function send(message) {
  const response = await chrome.runtime.sendMessage(message);
  if (response?.success) return response;
  throw Object.assign(new Error(response?.message || ''), { code: response?.code });
}

async function fetchCopies() {
  renderCopies((await send({ action: 'listSettingsProfiles' })).configs || []);
}

/** Load the copies when the area opens or the user asks for it. */
export async function refreshSettingsCopies() {
  if (enabledInput.checked) await run(fetchCopies);
}

const askPassword = (confirmKey) => askText(getMessage('options_settingsRegistryActionPasswordPrompt'), {
  label: getMessage('options_settingsSyncPasswordLabel'),
  confirmLabel: getMessage(confirmKey),
  password: true,
});

function showStoredPassword(stored) {
  passwordInput.value = stored ? PASSWORD_MASK : '';
}

async function rememberPassword(password) {
  const response = await chrome.runtime.sendMessage({ action: 'setSettingsSyncPassword', password });
  if (!response?.ok) throw new Error(response?.message || '');
  showStoredPassword(true);
}

async function applyCopy() {
  const copy = selectedCopy();
  if (!copy) return;
  const confirmed = await askConfirm(getMessage('options_settingsRegistryApplyConfirm', [nameOf(copy)]), {
    confirmLabel: getMessage('options_settingsRegistryImportApplyBtn'),
    danger: true,
  });
  const password = confirmed && await askPassword('options_settingsRegistryImportApplyBtn');
  if (!password) return;
  await send({ action: 'importSettingsProfile', filename: refOf(copy), password });
  await rememberPassword(password);
  await chrome.runtime.sendMessage({ action: 'settingsChanged' });
  showResult(actionResult, getMessage('options_settingsRegistryImportSuccess'), 'success');
  // Language, theme and every form may have changed.
  setTimeout(() => location.reload(), 800);
}

async function overwriteCopy() {
  const copy = selectedCopy();
  if (!copy) return;
  const confirmed = await askConfirm(getMessage('options_settingsRegistryOverwriteConfirm', [nameOf(copy)]), {
    confirmLabel: getMessage('options_settingsRegistrySyncSelectedBtn'),
    danger: true,
  });
  const password = confirmed && await askPassword('options_settingsRegistrySyncSelectedBtn');
  if (!password) return;
  await send({ action: 'syncSettingsToProfile', filename: refOf(copy), name: copy.alias || copy.name || '', password });
  await rememberPassword(password);
  await fetchCopies();
  showResult(actionResult, getMessage('options_settingsRegistrySyncSuccess'), 'success');
}

async function saveName() {
  await chrome.storage.local.set({ [LOCAL_STORAGE_KEYS.SETTINGS_SYNC_CLIENT_NAME]: nameInput.value.trim() });
}

async function createCopy() {
  const name = nameInput.value.trim();
  const password = await askPassword('options_settingsSyncCreateOwnBtn');
  if (!password) return;
  await saveName();
  let response;
  try {
    response = await send({ action: 'createSettingsProfile', name, password });
  } catch (err) {
    if (err.code === 'CLIENT_NAME_CONFLICT') {
      showResult(actionResult, getMessage('options_settingsSyncClientNameConflict', [name]), 'error');
      return;
    }
    throw err;
  }
  await rememberPassword(password);
  await fetchCopies();
  showResult(actionResult, response.alias && response.normalizedFrom
    ? getMessage('options_settingsRegistryAliasNormalized', [response.alias])
    : getMessage('options_settingsRegistryCreateSuccess'), 'success');
}

async function savePassword() {
  const password = passwordInput.value.trim();
  if (!password || password === PASSWORD_MASK) {
    showResult(passwordResult, getMessage('options_settingsSyncPasswordMissing'), 'error');
    return;
  }
  savePasswordBtn.disabled = true;
  showResult(passwordResult, getMessage('popup_syncing'), '');
  try {
    // Stores the password and syncs, so a problem with the repository shows up here.
    const result = await chrome.runtime.sendMessage({ action: 'setSettingsSyncPassword', password, triggerPush: true });
    if (!result?.success) throw new Error(result?.message || '');
    showStoredPassword(true);
    showResult(passwordResult, getMessage('options_settingsSyncActive'), 'success');
  } catch (err) {
    showResult(passwordResult, getMessage('options_error', [err.message]), 'error');
  } finally {
    savePasswordBtn.disabled = false;
  }
}

function updateVisibility() {
  optionsGroup.style.display = enabledInput.checked ? '' : 'none';
}

export async function loadSettingsSync() {
  const nameKey = LOCAL_STORAGE_KEYS.SETTINGS_SYNC_CLIENT_NAME;
  const local = await chrome.storage.local.get({ settingsSyncPassword: '', [nameKey]: '' });
  showStoredPassword(!!local.settingsSyncPassword);
  nameInput.value = local[nameKey];
  updateVisibility();
  renderCopies([]);
}

/** Called after the "store settings in the repository" switch was saved. */
export async function onSettingsSyncToggled() {
  updateVisibility();
  if (enabledInput.checked) {
    await refreshSettingsCopies();
    return;
  }
  await chrome.runtime.sendMessage({ action: 'clearSettingsSyncPassword' });
  showStoredPassword(false);
  showResult(passwordResult, '', '');
  renderCopies([]);
}

export function initSettingsSync() {
  nameInput.addEventListener('input', updateButtons);
  nameInput.addEventListener('change', saveName);
  savePasswordBtn.addEventListener('click', savePassword);
  loadBtn.addEventListener('click', refreshSettingsCopies);
  createBtn.addEventListener('click', () => run(createCopy));
  importBtn.addEventListener('click', () => run(applyCopy));
  pushBtn.addEventListener('click', () => run(overwriteCopy));
}
