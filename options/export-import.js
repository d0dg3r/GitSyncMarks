/**
 * Options Page – export and import of bookmarks and settings as files.
 */

import { getMessage } from '../lib/i18n.js';
import { serializeToJson, deserializeFromJson, bookmarkTreeToFileMap, fileMapToDashyYaml } from '../lib/bookmark-serializer.js';
import { encryptWithPassword, decryptWithPassword, isPasswordEncrypted } from '../lib/crypto.js';
import { getActiveProfileId } from '../lib/profile-manager.js';
import { buildExportedProfileMap, listConfiguredProfilesMissingToken, stripExportTokens } from '../lib/settings-export.js';
import { countLocalBookmarks } from '../lib/wizard-sync-choice.js';
import { askConfirm, askText } from '../lib/dialogs.js';
import { downloadFile } from './files.js';

const exportTypeSelect = /** @type {HTMLSelectElement} */ (document.getElementById('export-type-select'));
const exportResult = document.getElementById('export-result');
const importTypeSelect = /** @type {HTMLSelectElement} */ (document.getElementById('import-type-select'));
const importWarning = document.getElementById('import-warning');
const importFile = /** @type {HTMLInputElement} */ (document.getElementById('import-file'));
const importFilename = document.getElementById('import-filename');
const importBtn = /** @type {HTMLButtonElement} */ (document.getElementById('import-btn'));
const importResult = document.getElementById('import-result');

function showResult(el, message, type) {
  el.textContent = message;
  el.className = `validation-result ${type}`;
}

const askPassword = (promptKey, confirmKey) => askText(getMessage(promptKey), {
  label: getMessage('options_settingsSyncPasswordLabel'),
  confirmLabel: getMessage(confirmKey),
  password: true,
});

// ---- Export ----

async function buildSettingsExport() {
  const settings = await chrome.storage.sync.get(null);
  return {
    ...settings,
    activeProfileId: await getActiveProfileId(),
    profiles: await buildExportedProfileMap(settings.profiles || {}),
  };
}

/** @returns {Promise<string|null>} success message, null when cancelled */
async function runExport(type) {
  const date = new Date().toISOString().slice(0, 10);
  if (type === 'bookmarks') {
    const data = serializeToJson(await chrome.bookmarks.getTree(), crypto.randomUUID());
    downloadFile(`bookmarks-export-${date}.json`, JSON.stringify(data, null, 2), 'application/json');
  } else if (type === 'dashy') {
    const files = bookmarkTreeToFileMap(await chrome.bookmarks.getTree(), 'bookmarks');
    downloadFile(`dashy-conf-${date}.yml`, fileMapToDashyYaml(files, 'bookmarks'), 'text/yaml');
  } else if (type === 'settings-plain') {
    // Unencrypted file: no tokens in it, so no missing-token check either.
    const data = stripExportTokens(await buildSettingsExport());
    downloadFile(`gitsyncmarks-settings-${date}.json`, JSON.stringify(data, null, 2), 'application/json');
  } else {
    const data = await buildSettingsExport();
    const missing = listConfiguredProfilesMissingToken(data.profiles);
    if (missing.length) throw new Error(getMessage('options_exportMissingTokens', [missing.join(', ')]));
    const password = await askPassword('options_exportPasswordPrompt', 'options_exportBtn');
    if (!password) return null;
    const encrypted = await encryptWithPassword(JSON.stringify(data, null, 2), password);
    downloadFile(`gitsyncmarks-settings-${date}.enc`, encrypted, 'application/octet-stream');
    return getMessage('options_exportEncryptedSuccess');
  }
  return getMessage('options_exportSuccess');
}

// ---- Import ----

function countBookmarks(nodes) {
  return nodes.reduce((sum, node) => sum + (node.url ? 1 : 0) + countBookmarks(node.children || []), 0);
}

function clearImportFile() {
  importFile.value = '';
  importFilename.textContent = '';
  importBtn.disabled = true;
}

/** @returns {Promise<string|null>} success message, null when cancelled */
async function importBookmarksFile(text) {
  const roots = deserializeFromJson(JSON.parse(text));
  const count = countBookmarks(roots);
  // An empty file would delete every bookmark in this browser.
  if (count === 0) throw new Error(getMessage('options_importEmptyFile'));
  const roles = {};
  for (const root of roots) {
    const role = root.role || 'other';
    roles[role] = { title: role, children: [...(roles[role]?.children || []), ...(root.children || [])] };
  }
  const confirmed = await askConfirm(
    getMessage('options_importBookmarksConfirm', [String(await countLocalBookmarks()), String(count)]),
    { confirmLabel: getMessage('options_importBtn'), danger: true }
  );
  if (!confirmed) return null;
  const result = await chrome.runtime.sendMessage({ action: 'importBookmarks', roles });
  if (!result?.success) throw new Error(result?.message || '');
  return result.message;
}

function parseSettings(text) {
  let settings;
  try {
    settings = JSON.parse(text);
  } catch {
    throw new Error(getMessage('options_importInvalidSettings'));
  }
  const isObject = settings && typeof settings === 'object' && !Array.isArray(settings);
  if (isObject && !settings.profiles && (Array.isArray(settings.bookmarks) || Array.isArray(settings.roots) || settings.toolbar)) {
    throw new Error(getMessage('options_importLooksLikeBookmarks'));
  }
  // Files from before profiles existed hold one connection at the top level.
  if (!isObject || !(settings.profiles || settings.owner || settings.repoOwner)) {
    throw new Error(getMessage('options_importInvalidSettings'));
  }
  return settings;
}

/** @returns {Promise<string|null>} success message, null when cancelled */
async function importSettingsFile(text) {
  let json = text;
  if (isPasswordEncrypted(text)) {
    const password = await askPassword('options_importPasswordPrompt', 'options_importBtn');
    if (!password) return null;
    json = await decryptWithPassword(text, password).catch(() => {
      throw new Error(getMessage('options_decryptError'));
    });
  }
  parseSettings(json);
  const confirmed = await askConfirm(getMessage('options_importSettingsConfirm'), {
    confirmLabel: getMessage('options_importBtn'),
    danger: true,
  });
  if (!confirmed) return null;
  const result = await chrome.runtime.sendMessage({ action: 'importSettings', json });
  if (!result?.success) throw new Error(result?.message || '');
  return getMessage('options_importSuccess');
}

async function runImport() {
  const file = importFile.files[0];
  if (!file) return;
  const isSettings = importTypeSelect.value === 'settings';
  importBtn.disabled = true;
  showResult(importResult, '', '');
  try {
    const text = await file.text();
    const message = await (isSettings ? importSettingsFile(text) : importBookmarksFile(text));
    if (message === null) return;
    clearImportFile();
    showResult(importResult, message, 'success');
    // Language, theme and every form may have changed.
    if (isSettings) setTimeout(() => location.reload(), 800);
  } catch (err) {
    showResult(importResult, getMessage('options_importError', [err.message]), 'error');
  } finally {
    importBtn.disabled = !importFile.files.length;
  }
}

function onImportTypeChange() {
  clearImportFile();
  const isSettings = importTypeSelect.value === 'settings';
  importFile.accept = isSettings ? '.json,.enc' : '.json';
  importWarning.dataset.i18n = isSettings ? 'options_importSettingsWarning' : 'options_importBookmarksWarning';
  importWarning.textContent = getMessage(importWarning.dataset.i18n);
}

export function initExportImport() {
  document.getElementById('export-btn').addEventListener('click', async () => {
    showResult(exportResult, '', '');
    try {
      const message = await runExport(exportTypeSelect.value);
      if (message) showResult(exportResult, message, 'success');
    } catch (err) {
      showResult(exportResult, getMessage('options_error', [err.message]), 'error');
    }
  });
  document.getElementById('import-file-trigger').addEventListener('click', () => importFile.click());
  importFile.addEventListener('change', () => {
    importFilename.textContent = importFile.files[0]?.name || '';
    importBtn.disabled = !importFile.files.length;
  });
  importTypeSelect.addEventListener('change', onImportTypeChange);
  importBtn.addEventListener('click', runImport);
}
