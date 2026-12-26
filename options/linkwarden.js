/**
 * Options Page – Linkwarden: connection, defaults for saved links, collection sync.
 * Loads and saves its own settings.
 */

import { getMessage } from '../lib/i18n.js';
import { clearElement } from '../lib/dom-utils.js';
import { updateLinkwardenCollectionsFolder } from '../lib/linkwarden-sync.js';
import { LinkwardenAPI } from '../lib/linkwarden-api.js';
import { decryptToken, encryptToken } from '../lib/crypto.js';
import { STORAGE_KEYS } from '../lib/storage-keys.js';
import { showToast } from '../lib/dialogs.js';
import { createTagField } from '../lib/tag-field.js';

const input = (id) => /** @type {HTMLInputElement} */ (document.getElementById(id));
const enabledInput = input('linkwarden-enabled');
const urlInput = input('linkwarden-url');
const tokenInput = input('linkwarden-token');
const collectionSelect = input('linkwarden-default-collection');
const screenshotInput = input('linkwarden-default-screenshot');
const syncEnabledInput = input('linkwarden-sync-enabled');
const syncParentSelect = input('linkwarden-sync-parent');
const syncPushInput = input('linkwarden-sync-push-to-git');
const syncBtn = input('linkwarden-sync-refresh-btn');
const syncResult = document.getElementById('linkwarden-sync-result');
const testBtn = input('linkwarden-test-btn');
const testResult = document.getElementById('linkwarden-test-result');
const tagField = createTagField({
  input: input('lw-options-tag-input'),
  chips: document.getElementById('lw-options-tag-chips'),
  cloud: document.getElementById('lw-options-tag-cloud'),
  onChange: () => void save(),
});

function showResult(el, message, type) {
  el.textContent = message;
  el.className = `validation-result ${type}`;
}

function setBusy(button, spinnerId, busy) {
  button.disabled = busy;
  document.getElementById(spinnerId).style.display = busy ? 'inline-block' : 'none';
}

function updateVisibility() {
  document.getElementById('linkwarden-settings').style.display = enabledInput.checked ? '' : 'none';
  document.getElementById('linkwarden-sync-options').style.display = syncEnabledInput.checked ? '' : 'none';
}

/**
 * @param {{ withToken?: boolean }} [options] - withToken: only when the key itself was edited. It is
 *   encrypted per device, so this device may not be able to read it and would store an empty one.
 */
async function save({ withToken = false } = {}) {
  const token = tokenInput.value.trim();
  try {
    await chrome.storage.sync.set({
      [STORAGE_KEYS.LINKWARDEN_ENABLED]: enabledInput.checked,
      [STORAGE_KEYS.LINKWARDEN_URL]: urlInput.value.trim(),
      ...(withToken && { [STORAGE_KEYS.LINKWARDEN_TOKEN]: token ? await encryptToken(token) : '' }),
      [STORAGE_KEYS.LINKWARDEN_DEFAULT_COLLECTION]: collectionSelect.value,
      [STORAGE_KEYS.LINKWARDEN_DEFAULT_TAGS]: tagField.getTags().join(', '),
      [STORAGE_KEYS.LINKWARDEN_DEFAULT_SCREENSHOT]: screenshotInput.checked,
      [STORAGE_KEYS.LINKWARDEN_SYNC_ENABLED]: syncEnabledInput.checked,
      [STORAGE_KEYS.LINKWARDEN_SYNC_PARENT]: syncParentSelect.value,
      [STORAGE_KEYS.LINKWARDEN_SYNC_PUSH_TO_GIT]: syncPushInput.checked,
    });
    showToast(getMessage('options_settingsSaved'));
  } catch (err) {
    showToast(getMessage('options_error', [err.message]), 'error');
  }
}

/**
 * The stored collection always stays selectable, even before the server was asked,
 * so saving another field cannot lose it.
 */
function fillCollections(collections, selectedId) {
  const entries = [{ id: '', name: getMessage('options_none') }, ...collections];
  if (selectedId && !collections.some((c) => String(c.id) === selectedId)) {
    entries.push({ id: selectedId, name: `#${selectedId}` });
  }
  clearElement(collectionSelect);
  for (const { id, name } of entries) {
    const option = document.createElement('option');
    option.value = String(id);
    option.textContent = name;
    collectionSelect.append(option);
  }
  collectionSelect.value = selectedId;
}

async function fetchCollectionsAndTags() {
  const api = new LinkwardenAPI(urlInput.value.trim(), tokenInput.value.trim());
  const collections = await api.getCollections();
  if (Array.isArray(collections?.response)) fillCollections(collections.response, collectionSelect.value);
  const tags = await api.getTags().catch(() => null);
  if (Array.isArray(tags?.response)) tagField.setKnownTags(tags.response.map((tag) => tag.name));
}

function originPattern() {
  try {
    return `${new URL(urlInput.value.trim()).origin}/*`;
  } catch {
    return null;
  }
}

/** Check the form and ask for access to the server. Has to be the first await of a click handler. */
async function requestAccess(resultEl) {
  if (!urlInput.value.trim() || !tokenInput.value.trim()) {
    showResult(resultEl, getMessage('options_linkwardenUrlTokenRequired'), 'error');
    return false;
  }
  const origin = originPattern();
  if (!origin) {
    showResult(resultEl, getMessage('options_linkwardenInvalidUrlFormat'), 'error');
    return false;
  }
  const granted = await chrome.permissions.request({ origins: [origin] }).catch(() => false);
  if (!granted) showResult(resultEl, getMessage('options_linkwardenHostPermissionDenied'), 'error');
  return granted;
}

// ---- Load and wire up ----

export async function loadLinkwarden() {
  const stored = await chrome.storage.sync.get({
    linkwardenEnabled: false,
    linkwardenUrl: '',
    linkwardenToken: '',
    linkwardenDefaultCollection: '',
    linkwardenDefaultTags: '',
    linkwardenDefaultScreenshot: false,
    linkwardenSyncEnabled: false,
    linkwardenSyncParent: 'other',
    linkwardenSyncPushToGit: false,
  });
  enabledInput.checked = stored.linkwardenEnabled === true;
  urlInput.value = stored.linkwardenUrl;
  tokenInput.value = stored.linkwardenToken ? await decryptToken(stored.linkwardenToken) : '';
  screenshotInput.checked = stored.linkwardenDefaultScreenshot === true;
  syncEnabledInput.checked = stored.linkwardenSyncEnabled === true;
  syncParentSelect.value = stored.linkwardenSyncParent;
  syncPushInput.checked = stored.linkwardenSyncPushToGit === true;
  fillCollections([], String(stored.linkwardenDefaultCollection || ''));
  tagField.setTags(stored.linkwardenDefaultTags.split(','));
  updateVisibility();
}

/** Load names of collections and tags when the area opens; without access it stays as stored. */
export async function refreshLinkwardenLists() {
  const origin = originPattern();
  if (!enabledInput.checked || !origin || !tokenInput.value) return;
  try {
    if (await chrome.permissions.contains({ origins: [origin] })) await fetchCollectionsAndTags();
  } catch (err) {
    console.warn('[GitSyncMarks] Could not load Linkwarden collections:', err);
  }
}

export function initLinkwarden() {
  for (const el of [enabledInput, urlInput, tokenInput, collectionSelect, screenshotInput, syncEnabledInput, syncParentSelect, syncPushInput]) {
    el.addEventListener('change', () => {
      updateVisibility();
      void save({ withToken: el === tokenInput });
    });
  }

  document.getElementById('toggle-linkwarden-token').addEventListener('click', () => {
    tokenInput.type = tokenInput.type === 'password' ? 'text' : 'password';
  });

  testBtn.addEventListener('click', async () => {
    if (!(await requestAccess(testResult))) return;
    showResult(testResult, '', '');
    setBusy(testBtn, 'linkwarden-test-spinner', true);
    try {
      await fetchCollectionsAndTags();
      showResult(testResult, getMessage('options_linkwardenConnectionOk'), 'success');
    } catch (err) {
      showResult(testResult, getMessage('options_linkwardenConnectionFailed', [err.message]), 'error');
    } finally {
      setBusy(testBtn, 'linkwarden-test-spinner', false);
    }
  });

  syncBtn.addEventListener('click', async () => {
    if (!(await requestAccess(syncResult))) return;
    showResult(syncResult, '', '');
    setBusy(syncBtn, 'linkwarden-sync-spinner', true);
    try {
      const { collections, links } = await updateLinkwardenCollectionsFolder(
        urlInput.value.trim(), tokenInput.value.trim(), syncParentSelect.value
      );
      showResult(syncResult, getMessage('options_linkwardenSyncSuccess', [String(collections), String(links)]), 'success');
    } catch (err) {
      showResult(syncResult, getMessage('options_error', [err.message]), 'error');
    } finally {
      setBusy(syncBtn, 'linkwarden-sync-spinner', false);
    }
  });
}
