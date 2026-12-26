/**
 * "Save to Linkwarden" window, opened from the context menu.
 * Collection, tags, description and screenshot can be changed before saving.
 */

import { initI18n, applyI18n, getMessage } from './lib/i18n.js';
import { initTheme } from './lib/theme.js';
import { initUiDensity } from './lib/ui-density.js';
import { LinkwardenAPI } from './lib/linkwarden-api.js';
import { decryptToken } from './lib/crypto.js';
import { askConfirm, askText } from './lib/dialogs.js';
import { createTagField } from './lib/tag-field.js';

const $ = (id) => document.getElementById(id);
const input = (id) => /** @type {HTMLInputElement} */ ($(id));

const params = new URLSearchParams(window.location.search);
const url = params.get('url') || '';
const sourceTabId = Number(params.get('tabId')) || null;
const sourceWindowId = Number(params.get('windowId')) || null;

const form = $('lw-form');
const titleInput = input('lw-title');
const descriptionInput = input('lw-description');
const collectionSelect = input('lw-collection');
const screenshotInput = input('lw-screenshot');
const saveButtons = [input('lw-save-btn'), input('lw-quick-save-btn')];
const statusEl = $('lw-status');
const duplicateBadge = $('lw-duplicate-badge');
const deleteBtn = input('lw-delete-btn');
const tagField = createTagField({ input: input('lw-tag-input'), chips: $('lw-tag-chips'), cloud: $('lw-tag-cloud') });

/** @type {LinkwardenAPI} */
let api;
let existingLinkId = null;

function setStatus(message, type = '') {
  statusEl.textContent = message;
  statusEl.className = `lw-status ${type}`.trim();
}

function addCollection(id, name) {
  const option = document.createElement('option');
  option.value = String(id);
  option.textContent = name;
  collectionSelect.append(option);
}

function showDuplicate(link) {
  existingLinkId = link?.id ?? null;
  duplicateBadge.classList.toggle('hidden', existingLinkId === null);
}

async function loadLists(collectionId) {
  // A stored collection stays selected even when the list cannot be loaded.
  if (collectionId) addCollection(collectionId, `#${collectionId}`);
  collectionSelect.value = collectionId;
  const [collections, tags] = await Promise.allSettled([api.getCollections(), api.getTags()]);
  if (collections.status === 'fulfilled') {
    const chosen = collectionSelect.value;
    const all = collections.value?.response || [];
    collectionSelect.length = 1;
    for (const { id, name } of all) addCollection(id, name);
    collectionSelect.value = all.some(({ id }) => String(id) === chosen) ? chosen : '';
  }
  if (tags.status === 'fulfilled') tagField.setKnownTags((tags.value?.response || []).map((tag) => tag.name));
  const failed = [collections, tags].find((result) => result.status === 'rejected');
  if (failed) setStatus(getMessage('linkwardenSave_loadFailed', [failed.reason.message]), 'error');
}

/** @returns {Promise<boolean>} false when the page could not be captured or uploaded */
async function uploadScreenshot(linkId) {
  try {
    const dataUrl = await chrome.runtime.sendMessage({
      action: 'captureScreenshot',
      tabId: sourceTabId,
      windowId: sourceWindowId,
    });
    if (!dataUrl) return false;
    const bytes = Uint8Array.from(atob(dataUrl.split(',')[1]), (char) => char.charCodeAt(0));
    await api.uploadScreenshot(linkId, new Blob([bytes], { type: 'image/png' }));
    return true;
  } catch (err) {
    console.warn('[GitSyncMarks] Linkwarden screenshot failed:', err);
    return false;
  }
}

/** @param {{ quick: boolean }} options quick: without description and screenshot */
async function save({ quick }) {
  if (existingLinkId !== null) {
    const confirmed = await askConfirm(getMessage('linkwardenSave_duplicateConfirm'), {
      confirmLabel: getMessage('linkwardenSave_saveBtn'),
    });
    if (!confirmed) return;
  }
  for (const button of saveButtons) button.disabled = true;
  setStatus(getMessage('linkwardenSave_statusSaving'));
  try {
    const collectionId = collectionSelect.value;
    const tags = tagField.getTags();
    const saved = await api.saveLink({
      url,
      name: titleInput.value.trim() || url,
      description: quick ? '' : descriptionInput.value.trim(),
      collectionId: collectionId || undefined,
      tags,
    });
    if (saved?.__isDuplicate) {
      // The server kept the old entry and ignored the input, so do not claim it was saved.
      showDuplicate(saved.response);
      setStatus(getMessage('linkwardenSave_statusDuplicate'), 'error');
      for (const button of saveButtons) button.disabled = false;
      return;
    }
    await chrome.storage.local.set({ linkwardenLastCollection: collectionId, linkwardenLastTags: tags });

    const linkId = saved?.response?.id || saved?.id;
    const wantsScreenshot = !quick && screenshotInput.checked && linkId && sourceTabId;
    if (wantsScreenshot && !(await uploadScreenshot(linkId))) {
      setStatus(getMessage('linkwardenSave_savedNoScreenshot'), 'error');
      return;
    }
    setStatus(getMessage('linkwardenSave_statusSaved'), 'success');
    setTimeout(() => window.close(), 800);
  } catch (err) {
    setStatus(getMessage('linkwardenSave_saveFailed', [err.message]), 'error');
    for (const button of saveButtons) button.disabled = false;
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  save({ quick: false });
});
$('lw-quick-save-btn').addEventListener('click', () => save({ quick: true }));
$('lw-cancel-btn').addEventListener('click', () => window.close());
$('lw-settings-btn').addEventListener('click', async () => {
  await chrome.tabs.create({ url: chrome.runtime.getURL('options.html#int') });
  window.close();
});

$('lw-collection-new-btn').addEventListener('click', async () => {
  const name = await askText(getMessage('linkwardenSave_collectionNew'), {
    label: getMessage('linkwardenSave_collectionNewPlaceholder'),
    confirmLabel: getMessage('linkwardenSave_saveBtn'),
  });
  if (!name) return;
  try {
    const id = (await api.createCollection(name))?.response?.id;
    if (!id) throw new Error(getMessage('search_unknownError'));
    addCollection(id, name);
    collectionSelect.value = String(id);
  } catch (err) {
    setStatus(getMessage('linkwardenSave_createFailed', [err.message]), 'error');
  }
});

deleteBtn.addEventListener('click', async () => {
  const confirmed = await askConfirm(getMessage('linkwardenSave_deleteConfirm'), {
    confirmLabel: getMessage('linkwardenSave_deleteBtn'),
    danger: true,
  });
  if (!confirmed) return;
  deleteBtn.disabled = true;
  try {
    await api.deleteLink(existingLinkId);
    showDuplicate(null);
    setStatus(getMessage('linkwardenSave_statusDeleted'), 'success');
  } catch (err) {
    setStatus(getMessage('linkwardenSave_deleteFailed', [err.message]), 'error');
  } finally {
    deleteBtn.disabled = false;
  }
});

document.addEventListener('keydown', (event) => {
  // In an open dialog Escape only closes that dialog.
  if (event.key === 'Escape' && !event.isComposing && !document.querySelector('dialog[open]')) {
    event.preventDefault();
    window.close();
  }
});

async function init() {
  await Promise.all([initTheme(), initUiDensity(), initI18n()]);
  applyI18n();
  document.title = getMessage('linkwardenSave_title');
  titleInput.value = params.get('title') || '';
  $('lw-url').textContent = url;
  $('lw-url').title = url;
  addCollection('', getMessage('linkwardenSave_collectionNone'));

  const settings = await chrome.storage.sync.get({
    linkwardenUrl: '',
    linkwardenToken: '',
    linkwardenDefaultCollection: '',
    linkwardenDefaultTags: '',
    linkwardenDefaultScreenshot: false,
  });
  if (!settings.linkwardenUrl || !settings.linkwardenToken) {
    form.classList.add('hidden');
    $('lw-setup').classList.remove('hidden');
    $('lw-settings-btn').focus();
    return;
  }

  api = new LinkwardenAPI(settings.linkwardenUrl, await decryptToken(settings.linkwardenToken));
  screenshotInput.checked = settings.linkwardenDefaultScreenshot === true;
  const last = await chrome.storage.local.get({ linkwardenLastCollection: '', linkwardenLastTags: [] });
  const defaultTags = settings.linkwardenDefaultTags.split(',').filter((tag) => tag.trim());
  tagField.setTags(defaultTags.length > 0 ? defaultTags : last.linkwardenLastTags);
  titleInput.focus();
  titleInput.select();

  const [, existing] = await Promise.all([
    loadLists(String(settings.linkwardenDefaultCollection || last.linkwardenLastCollection || '')),
    url ? api.getLinkByUrl(url) : null,
  ]);
  showDuplicate(existing);
}

init().catch((err) => setStatus(getMessage('options_error', [err.message]), 'error'));
