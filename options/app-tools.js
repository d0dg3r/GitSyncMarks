/**
 * Options Page – debug log and full data reset.
 */

import { getMessage } from '../lib/i18n.js';
import { setDebugLogEnabled } from '../lib/debug-log.js';
import { askConfirm, showToast } from '../lib/dialogs.js';
import { downloadFile } from './files.js';

const debugLogInput = /** @type {HTMLInputElement} */ (document.getElementById('debug-log-enabled'));

async function exportDebugLog() {
  const response = await chrome.runtime.sendMessage({ action: 'getDebugLogExport' }).catch(() => null);
  if (!response?.content) {
    showToast(getMessage('options_debugLogExportEmpty'), 'error');
    return;
  }
  const date = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  downloadFile(`gitsyncmarks-debug-${date}.txt`, response.content, 'text/plain;charset=utf-8');
  showToast(getMessage('options_exportSuccess'));
}

async function resetExtension() {
  const confirmed = await askConfirm(getMessage('options_resetConfirm'), {
    confirmLabel: getMessage('options_resetConfirmBtn'),
    danger: true,
  });
  if (!confirmed) return;
  try {
    await chrome.storage.sync.clear();
    await chrome.storage.local.clear();
    location.replace(location.pathname);
  } catch (err) {
    showToast(getMessage('options_factoryResetFailed', [err.message]), 'error');
  }
}

export function initAppTools() {
  debugLogInput.addEventListener('change', async () => {
    await setDebugLogEnabled(debugLogInput.checked);
    showToast(getMessage('options_settingsSaved'));
  });
  document.getElementById('debug-log-export-btn').addEventListener('click', exportDebugLog);
  document.getElementById('btn-reset-extension').addEventListener('click', resetExtension);
}
