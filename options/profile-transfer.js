/**
 * Options – profile bookmark transfer UI
 */

import { getMessage } from '../lib/i18n.js';
import { clearElement } from '../lib/dom-utils.js';
import { getProfiles, sortedProfileEntries, getActiveProfileId } from '../lib/profile-manager.js';
import { askConfirm, showToast } from '../lib/dialogs.js';

const transferSourceSelect = document.getElementById('profile-transfer-source');
const transferTargetSelect = document.getElementById('profile-transfer-target');
const transferModeSelect = document.getElementById('profile-transfer-mode');
const transferFolderInput = document.getElementById('profile-transfer-folder');
const transferPushInput = document.getElementById('profile-transfer-push');
const transferApplyInput = document.getElementById('profile-transfer-apply');
const transferPreviewBtn = document.getElementById('profile-transfer-preview-btn');
const transferRunBtn = document.getElementById('profile-transfer-run-btn');
const transferResultEl = document.getElementById('profile-transfer-result');
const transferWarningEl = document.getElementById('profile-transfer-warning');
const transferMergeHintEl = document.getElementById('profile-transfer-merge-hint');
const transferStatusEl = document.getElementById('profile-transfer-status');
const transferProgressEl = document.getElementById('profile-transfer-progress');

function progressText(key, substitutions, fallback) {
  const msg = getMessage(key, substitutions);
  return !msg || msg === key ? fallback : msg;
}

function sourceLabel(key) {
  switch (key) {
    case 'browser': return getMessage('options_transferSourceBrowser');
    case 'remote': return getMessage('options_transferSourceRemote');
    case 'cache': return getMessage('options_transferSourceCache');
    default: return key;
  }
}

function isMergeMode() {
  return transferModeSelect?.value === 'merge';
}

function updateMergeHintVisibility() {
  transferMergeHintEl.hidden = !isMergeMode();
}

function formatTransferProgress({ phase, current = 0, total = 0 }) {
  const cur = String(current);
  const tot = String(total);

  if (phase === 'pushing' && total > 0) {
    return progressText(
      'options_transferProgressFiles',
      [cur, tot],
      `${cur} / ${tot} files`
    );
  }
  if (phase === 'loading' && total > 1) {
    return progressText(
      'options_transferProgressLoadingStep',
      [cur, tot],
      `${cur} / ${tot}`
    );
  }
  if (phase === 'fetching') {
    return progressText('options_transferProgressFetching', [], 'Reading remote repository…');
  }
  if (phase === 'applying') {
    return progressText('options_transferProgressApplying', [], 'Applying to browser…');
  }
  if (phase === 'preparing') {
    return progressText('options_transferProgressPreparing', [], 'Preparing transfer…');
  }
  return progressText('options_transferProgressLoading', [], 'Loading bookmarks…');
}

function updateTransferProgress(payload) {
  if (!transferProgressEl) return;
  transferProgressEl.textContent = formatTransferProgress(payload || { phase: 'loading' });
}

function setTransferBusy(busy, initialPhase = 'loading', initialProgress = {}) {
  if (transferPreviewBtn) transferPreviewBtn.disabled = busy;
  if (transferRunBtn) transferRunBtn.disabled = busy;
  if (transferStatusEl) transferStatusEl.hidden = !busy;
  if (busy) {
    updateTransferProgress({ phase: initialPhase, current: 0, total: 0, ...initialProgress });
  } else if (transferProgressEl) {
    transferProgressEl.textContent = '';
  }
}

/**
 * Run preview/transfer on a dedicated port so progress events are not lost to a connect race.
 * @param {string} action
 * @param {object} params
 * @returns {Promise<object>}
 */
function runTransferPortAction(action, params) {
  return new Promise((resolve, reject) => {
    let port;
    try {
      port = chrome.runtime.connect({ name: 'profileTransfer' });
    } catch (err) {
      reject(err);
      return;
    }

    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      try {
        port.disconnect();
      } catch {
        /* ignore */
      }
      fn(value);
    };

    port.onMessage.addListener((msg) => {
      if (msg?.type === 'transferProgress') {
        updateTransferProgress(msg);
        return;
      }
      if (msg?.type === 'transferDone') {
        if (msg.error) finish(reject, new Error(msg.error));
        else finish(resolve, msg.result);
      }
    });

    port.onDisconnect.addListener(() => {
      if (!settled) {
        finish(reject, new Error(getMessage('transfer_connectionLost') || 'Connection lost'));
      }
    });

    port.postMessage({ action, params });
  });
}

async function populateTransferSelects() {
  const profiles = await getProfiles();
  const activeId = await getActiveProfileId();
  // A single profile has nothing to transfer to.
  document.getElementById('profile-transfer').hidden = Object.keys(profiles).length < 2;
  const chosen = [transferSourceSelect.value, transferTargetSelect.value];
  const fill = (select) => {
    clearElement(select);
    for (const [id, p] of sortedProfileEntries(profiles)) {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = p.name || id;
      select.appendChild(opt);
    }
  };
  fill(transferSourceSelect);
  fill(transferTargetSelect);
  const ids = sortedProfileEntries(profiles).map(([id]) => id);
  transferSourceSelect.value = profiles[chosen[0]] ? chosen[0] : activeId;
  transferTargetSelect.value = profiles[chosen[1]] ? chosen[1] : ids.find((id) => id !== activeId) || ids[0] || '';
}

function getTransferParams() {
  return {
    sourceId: transferSourceSelect?.value,
    targetId: transferTargetSelect?.value,
    mode: isMergeMode() ? 'merge' : 'replace',
    folderPrefix: transferFolderInput?.value?.trim() || null,
    push: transferPushInput?.checked !== false,
    applyToBrowser: transferApplyInput?.checked === true,
  };
}

/** What the transfer would do to the target, or an empty string when nothing is at risk. */
function describeRisk(preview) {
  if (preview.mode === 'merge' && preview.targetHasExistingData) {
    return getMessage('options_transferMergeWarning', [String(preview.targetExistingCount)]);
  }
  if (preview.duplicateFolderPairs?.length) {
    const more = preview.duplicateFolderPairs.length - 5;
    const sample = preview.duplicateFolderPairs.slice(0, 5).join(', ') + (more > 0 ? ` (+${more})` : '');
    return getMessage('options_transferDuplicateFoldersWarning', [sample]);
  }
  if (preview.mode === 'replace' && preview.remoteOnlyCount > 0) {
    return getMessage('options_transferReplaceWarning', [String(preview.remoteOnlyCount)]);
  }
  return preview.mode === 'replace' && preview.targetHasExistingData ? getMessage('options_transferTargetWarning') : '';
}

function showResult(message, type = '') {
  transferResultEl.textContent = message;
  transferResultEl.className = `validation-result ${type}`;
}

function showWarning(message) {
  transferWarningEl.textContent = message;
  transferWarningEl.hidden = !message;
}

/** @returns {Promise<object|null>} the preview, null after an error (already shown) */
async function loadPreview() {
  showResult('');
  showWarning('');
  setTransferBusy(true, 'loading');
  try {
    const preview = await runTransferPortAction('previewTransfer', getTransferParams());
    if (!preview || preview.error) {
      showResult(preview?.error || getMessage('options_transferFailed'), 'error');
      return null;
    }
    return preview;
  } catch (err) {
    showResult(err.message, 'error');
    return null;
  } finally {
    setTransferBusy(false);
  }
}

async function runPreview() {
  const preview = await loadPreview();
  if (!preview) return;
  showResult(getMessage('options_transferPreviewResult', [
    sourceLabel(preview.source),
    String(preview.sourceFileCount),
    String(preview.targetExistingCount),
    String(preview.resultFileCount),
  ]));
  if (preview.conflicts?.length) {
    transferResultEl.textContent += ` (${getMessage('options_transferConflicts', [preview.conflicts.length])})`;
  }
  showWarning(describeRisk(preview));
}

async function runTransfer() {
  const preview = await loadPreview();
  if (!preview) return;
  const risk = describeRisk(preview);
  if (risk) {
    const message = isMergeMode() && preview.targetHasExistingData
      ? getMessage('options_transferMergeConfirm', [String(preview.targetExistingCount)])
      : risk;
    const confirmed = await askConfirm(message, { confirmLabel: getMessage('options_transferRun'), danger: true });
    if (!confirmed) return;
  }

  setTransferBusy(true, 'preparing');
  try {
    const result = await runTransferPortAction('transferBookmarks', getTransferParams());
    showResult(result?.message || getMessage('options_transferFailed'), result?.success ? 'success' : 'error');
    if (result?.success) showToast(result.message);
  } catch (err) {
    showResult(err.message, 'error');
  } finally {
    setTransferBusy(false);
  }
}

/** Fill the profile lists; called whenever the profiles area opens or profiles change. */
export async function refreshTransferForm() {
  await populateTransferSelects();
  updateMergeHintVisibility();
}

export function initProfileTransfer() {
  transferModeSelect.addEventListener('change', updateMergeHintVisibility);
  transferPreviewBtn.addEventListener('click', runPreview);
  transferRunBtn.addEventListener('click', runTransfer);
}
