/**
 * Options Page – README, HTML, RSS and Dashy files written into the repository.
 */

import { getMessage } from '../lib/i18n.js';
import { formatSyncProgress, runSyncPortAction } from '../lib/sync-progress.js';
import { STORAGE_KEYS } from '../lib/storage-keys.js';
import { showToast } from '../lib/dialogs.js';
import { initCopyButton } from './files.js';

const GENERATE_DELAY_MS = 2000;

const select = (id) => /** @type {HTMLSelectElement} */ (document.getElementById(id));
const SELECTS = {
  [STORAGE_KEYS.GENERATE_README_MD]: select('generate-readme-md'),
  [STORAGE_KEYS.GENERATE_BOOKMARKS_HTML]: select('generate-bookmarks-html'),
  [STORAGE_KEYS.GENERATE_FEED_XML]: select('generate-feed-xml'),
  [STORAGE_KEYS.GENERATE_DASHY_YML]: select('generate-dashy-yml'),
};
const generateBtn = /** @type {HTMLButtonElement} */ (document.getElementById('generate-files-btn'));

let timer = null;
let running = false;

/** Old versions stored booleans. */
function normalizeMode(value) {
  if (value === false) return 'off';
  return ['off', 'manual', 'auto'].includes(value) ? value : 'auto';
}

function updateButton() {
  generateBtn.hidden = Object.values(SELECTS).every((el) => el.value === 'off');
}

async function generateNow() {
  clearTimeout(timer);
  if (running) return;
  running = true;
  generateBtn.disabled = true;
  try {
    const result = await runSyncPortAction('generateFilesNow', {}, (payload) => {
      generateBtn.textContent = formatSyncProgress(payload);
    });
    if (result?.message) showToast(result.message, result.success ? 'success' : 'error');
  } catch (err) {
    showToast(getMessage('options_error', [err.message]), 'error');
  } finally {
    running = false;
    generateBtn.disabled = false;
    generateBtn.textContent = getMessage('options_generateNowBtn');
  }
}

export async function loadGeneratedFiles() {
  const stored = await chrome.storage.sync.get({
    [STORAGE_KEYS.GENERATE_README_MD]: 'auto',
    [STORAGE_KEYS.GENERATE_BOOKMARKS_HTML]: 'auto',
    [STORAGE_KEYS.GENERATE_FEED_XML]: 'auto',
    [STORAGE_KEYS.GENERATE_DASHY_YML]: 'off',
  });
  for (const [key, el] of Object.entries(SELECTS)) el.value = normalizeMode(stored[key]);
  updateButton();
}

/** @param {{ isConfigured: () => boolean }} callbacks */
export function initGeneratedFiles({ isConfigured }) {
  for (const [key, el] of Object.entries(SELECTS)) {
    el.addEventListener('change', async () => {
      updateButton();
      await chrome.storage.sync.set({ [key]: el.value });
      showToast(getMessage('options_settingsSaved'));
      clearTimeout(timer);
      // Several changes in a row become one commit.
      if (el.value === 'auto' && isConfigured()) timer = setTimeout(generateNow, GENERATE_DELAY_MS);
    });
  }
  generateBtn.addEventListener('click', generateNow);
  initCopyButton('automation-copy-json-btn', 'automation-json-block');
  initCopyButton('automation-copy-gh-btn', 'automation-gh-block');
}
