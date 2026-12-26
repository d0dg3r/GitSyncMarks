/**
 * Status and sync controls shared by the popup and the start page of the settings.
 * Both pages use the same element IDs; elements a page does not have are skipped.
 */

import { formatDateTime, getMessage } from './i18n.js';
import { clearElement } from './dom-utils.js';
import { formatSyncProgress, runSyncPortAction } from './sync-progress.js';
import { buildCommitUrl } from './git-provider.js';
import { countLocalBookmarks } from './wizard-sync-choice.js';
import { askConfirm, showToast } from './dialogs.js';
import { BACKUP_INFO_KEY } from './local-backup.js';

const ALARM_NAME = 'bookmarkSyncPull';
const SYNC_PORT_ACTIONS = new Set(['sync', 'push', 'pull', 'bootstrapFirstSync']);

const $ = (id) => document.getElementById(id);
const show = (el, visible) => { if (el) el.hidden = !visible; };
const setText = (el, text) => {
  if (!el) return;
  el.textContent = text;
  el.hidden = !text;
};

export function formatRelativeTime(date) {
  const minutes = Math.floor((Date.now() - date) / 60000);
  if (minutes < 1) return getMessage('popup_justNow');
  if (minutes < 60) return getMessage('popup_minAgo', [minutes]);
  if (minutes < 1440) return getMessage('popup_hoursAgo', [Math.floor(minutes / 60)]);
  return formatDateTime(date);
}

/**
 * @param {{ onStatus?: (status: object, bookmarkCount: number) => void }} [options]
 *   onStatus: page-specific extras, called after every status update
 */
export function createSyncPanel({ onStatus } = {}) {
  const profileSelect = /** @type {HTMLSelectElement} */ ($('profile-select'));
  const statusArea = $('status-area');
  const busyButtons = ['sync-btn', 'push-btn', 'pull-btn', 'force-push-btn', 'force-pull-btn', 'restore-backup-btn']
    .map($).filter(Boolean);
  let status = null;
  let busy = false;
  let countdown = null;

  function setState(state, title, message) {
    statusArea.dataset.state = state;
    setText($('status-title'), title);
    setText($('status-message'), message);
  }

  function updateControls() {
    const offline = navigator.onLine === false;
    for (const button of busyButtons) button.disabled = busy || offline;
    if (profileSelect) profileSelect.disabled = busy;
    show($('sync-spinner'), busy);
    show($('offline-status'), offline);
    if (!busy) $('sync-text').textContent = getMessage('popup_syncNow');
  }

  function setBusy(value, text = getMessage('popup_syncing')) {
    busy = value;
    if (busy) {
      setState('busy', getMessage('popup_syncing'), text);
      $('sync-text').textContent = text;
    }
    updateControls();
  }

  function onProgress(payload) {
    if (!busy) return;
    const text = formatSyncProgress(payload);
    $('sync-text').textContent = text;
    setText($('status-message'), text);
  }

  // ---- Rendering ----

  function renderProfiles() {
    if (!profileSelect) return;
    const profiles = status.profiles || [];
    clearElement(profileSelect);
    if (status.profileMissing) {
      const option = document.createElement('option');
      option.value = '';
      option.textContent = getMessage('popup_chooseProfile');
      profileSelect.append(option);
    }
    for (const profile of profiles) {
      const option = document.createElement('option');
      option.value = profile.id;
      option.textContent = profile.name || profile.id;
      option.selected = profile.id === status.activeProfileId;
      profileSelect.append(option);
    }
    show(profileSelect, profiles.length > 1 || !!status.profileMissing);
  }

  function conflictText() {
    const counts = status.pendingDelete && [String(status.pendingDelete.count), String(status.pendingDelete.total)];
    if (counts && status.conflictReason === 'remoteBulkDelete') return getMessage('popup_remoteBulkDeleteWarning', counts);
    if (counts && status.conflictReason === 'bulkDelete') return getMessage('popup_bulkDeleteWarning', counts);
    return getMessage('popup_conflictDescription');
  }

  function describeConflictSide(side) {
    return side ? side.url || side.title || '' : getMessage('popup_conflictDeleted');
  }

  /** One row per conflicting bookmark. A choice is stored and a sync runs at once. */
  function renderConflictFiles(conflicts, choices) {
    const list = $('conflict-files');
    clearElement(list);
    for (const conflict of conflicts) {
      const item = document.createElement('li');
      item.className = 'conflict-file';
      const title = document.createElement('strong');
      title.textContent = conflict.local?.title || conflict.remote?.title || conflict.path.split('/').pop();
      const versions = document.createElement('div');
      versions.className = 'conflict-file-versions';
      versions.textContent = [
        getMessage('popup_conflictThisBrowser', [describeConflictSide(conflict.local)]),
        getMessage('popup_conflictRepository', [describeConflictSide(conflict.remote)]),
      ].join(' · ');
      const actions = document.createElement('div');
      actions.className = 'actions';
      for (const [key, choice] of [['popup_keepLocal', 'local'], ['popup_keepRemote', 'remote']]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn-secondary btn-sm';
        button.setAttribute('aria-pressed', String(choices[conflict.path] === choice));
        button.textContent = getMessage(key);
        button.addEventListener('click', async () => {
          if (busy) return;
          await chrome.runtime.sendMessage({ action: 'resolveConflictFile', path: conflict.path, choice });
          await run('sync');
        });
        actions.append(button);
      }
      item.append(title, versions, actions);
      list.append(item);
    }
  }

  function renderCommit() {
    const wrap = $('last-commit-wrap');
    if (!wrap) return;
    clearElement(wrap);
    const known = !!(status.lastCommitSha && status.repoOwner && status.repoName);
    show(wrap, known);
    if (!known) return;
    const link = document.createElement('a');
    link.href = buildCommitUrl({
      provider: status.gitProvider || 'github',
      serverUrl: status.serverUrl || '',
      owner: status.repoOwner,
      repo: status.repoName,
      commitSha: status.lastCommitSha,
    });
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = status.lastCommitSha.slice(0, 7);
    wrap.append(`${getMessage('popup_lastCommit')} `, link);
  }

  function tokenText() {
    if (!status.tokenExpiresAt) return '';
    const days = Math.ceil((new Date(status.tokenExpiresAt).getTime() - Date.now()) / 86400000);
    if (days <= 0) return getMessage('popup_tokenExpired');
    return days <= 14 ? getMessage('popup_tokenExpiring', [String(days)]) : '';
  }

  function mirrorText() {
    if (!status.mirrorSummary) return '';
    const errors = (status.mirrorStatuses || []).filter((m) => !m.paused && m.lastError).map((m) => m.lastError);
    return [getMessage('popup_mirrorStatus', [status.mirrorSummary]), ...errors].join(' — ');
  }

  async function renderCountdown() {
    const el = $('next-sync');
    if (!el || !status?.configured) return;
    if (!status.autoSync) {
      setText(el, getMessage('popup_autoSyncDisabled'));
      return;
    }
    const alarm = await chrome.alarms.get(ALARM_NAME);
    if (!alarm?.scheduledTime) {
      setText(el, getMessage('popup_autoSyncActive'));
      return;
    }
    const seconds = Math.max(0, Math.floor((alarm.scheduledTime - Date.now()) / 1000));
    setText(el, getMessage('popup_nextSyncIn', [`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`]));
  }

  function render(next, bookmarkCount) {
    status = next || { configured: false };
    for (const el of document.querySelectorAll('[data-when]')) {
      el.hidden = !!status.profileMissing || (el.dataset.when === 'configured') !== !!status.configured;
    }
    renderProfiles();
    show($('conflict-box'), !!status.hasConflict);
    show($('trouble-links'), !!(status.hasConflict || status.lastError));

    if (status.profileMissing) {
      setState('warning', getMessage('popup_profileMissingTitle'), getMessage('popup_profileMissingText'));
    } else if (!status.configured) {
      setState('setup', getMessage('popup_setupTitle'), getMessage('popup_configureFirst'));
    } else {
      const count = getMessage('popup_bookmarkCount', [bookmarkCount.toLocaleString()]);
      const last = status.lastSyncTime
        ? getMessage('popup_lastSync', [formatRelativeTime(new Date(status.lastSyncTime))])
        : getMessage('popup_notSyncedYet');
      if (status.hasConflict) {
        setState('warning', getMessage('popup_conflictDetected'), `${count} · ${last}`);
        $('conflict-description').textContent = conflictText();
        renderConflictFiles(status.conflicts || [], status.conflictChoices || {});
      } else if (status.lastError) {
        setState('error', getMessage('popup_syncFailedTitle'), status.lastError);
      } else {
        setState('ok', getMessage(status.lastSyncTime ? 'popup_allSynced' : 'popup_readyTitle'), `${count} · ${last}`);
      }
      show($('restore-backup-btn'), !!status.localBackup);
      renderCommit();
      setText($('mirror-status'), mirrorText());
      setText($('token-expiry'), tokenText());
      clearInterval(countdown);
      renderCountdown();
      if (status.autoSync) countdown = setInterval(renderCountdown, 1000);
    }
    updateControls();
    onStatus?.(status, bookmarkCount);
  }

  async function refresh() {
    try {
      const [next, count] = await Promise.all([
        chrome.runtime.sendMessage({ action: 'getStatus' }),
        countLocalBookmarks().catch(() => 0),
      ]);
      if (!busy) render(next, count);
    } catch (err) {
      setState('error', getMessage('popup_syncFailedTitle'), getMessage('popup_error', [err.message]));
    }
  }

  // ---- Actions ----

  /** The settings drawer covers the status area, so results also show up inside the drawer. */
  function announce(message, type) {
    if (message && document.querySelector('dialog.drawer[open]')) showToast(message, type);
  }

  /** Lock the controls, run one background job, then show the fresh status plus its result. */
  async function perform(job, busyText) {
    if (busy) return;
    setBusy(true, busyText);
    announce(busyText || getMessage('popup_syncing'));
    let result;
    try {
      result = await job();
    } catch (err) {
      result = { success: false, message: getMessage('popup_error', [err.message]) };
    }
    setBusy(false);
    await refresh();
    announce(result?.message, result?.success ? 'success' : 'error');
    if (result?.success) {
      if (result.message) setText($('status-message'), result.message);
    } else if (result?.alreadyInProgress) {
      setState('warning', getMessage('popup_syncing'), result.message);
    } else if (!result?.conflict) {
      setState('error', getMessage('popup_syncFailedTitle'), result?.message || getMessage('popup_error', ['—']));
    }
  }

  const run = (action) => perform(() => (SYNC_PORT_ACTIONS.has(action)
    ? runSyncPortAction(action, {}, onProgress)
    : chrome.runtime.sendMessage({ action })));

  /** Push and pull replace the whole other side, so they ask first and say what would change. */
  async function runOverwrite(action) {
    if (busy) return;
    const isPush = action === 'push';
    setBusy(true, getMessage('popup_checkingChanges'));
    const preview = await chrome.runtime.sendMessage({ action: 'previewSync' }).catch(() => null);
    setBusy(false);
    await refresh();
    const counts = preview?.success ? preview[action] : null;
    const message = counts
      ? getMessage(isPush ? 'popup_previewPush' : 'popup_previewPull', [String(counts.added), String(counts.removed)])
      : getMessage(isPush ? 'popup_confirmPush' : 'popup_confirmPull');
    const confirmLabel = getMessage(isPush ? 'popup_pushOnly' : 'popup_pullOnly');
    if (await askConfirm(message, { confirmLabel, danger: true })) await run(action);
  }

  async function restoreBackup() {
    const latest = await chrome.runtime.sendMessage({ action: 'getStatus' }).catch(() => null);
    if (busy || !latest?.localBackup) return;
    const when = formatDateTime(latest.localBackup.createdAt);
    const confirmLabel = getMessage('popup_restoreBtn');
    if (await askConfirm(getMessage('popup_confirmRestoreBackup', [when]), { confirmLabel, danger: true })) {
      await run('restoreLocalBackup');
    }
  }

  /**
   * Switch the active profile; asks first unless the user turned that off.
   * @param {string} targetId
   * @param {{ ask?: boolean }} [options] - ask: false for a profile the user just created
   */
  async function switchTo(targetId, { ask = true } = {}) {
    const activeId = status?.activeProfileId;
    if (busy || targetId === activeId) return;
    if (ask && !status?.profileSwitchWithoutConfirm) {
      const name = status?.profiles?.find((p) => p.id === targetId)?.name || targetId;
      const confirmed = await askConfirm(getMessage('options_profileSwitchConfirm', [name]), {
        confirmLabel: getMessage('options_profileSwitchConfirmBtn'),
      });
      if (!confirmed) {
        if (profileSelect) profileSelect.value = status?.profileMissing ? '' : activeId;
        return;
      }
    }
    await perform(
      () => chrome.runtime.sendMessage({ action: 'switchProfile', targetId }),
      getMessage('popup_profileSwitching')
    );
  }

  async function copyDiagnostics(event) {
    event.preventDefault();
    try {
      const result = await chrome.runtime.sendMessage({ action: 'getDiagnostics' });
      if (!result?.success) throw new Error(result?.message || 'diagnostics');
      await navigator.clipboard.writeText(result.text);
      setText($('status-message'), getMessage('popup_diagnosticsCopied'));
    } catch (err) {
      setText($('status-message'), getMessage('popup_error', [err.message]));
    }
  }

  $('sync-btn').addEventListener('click', () => run('sync'));
  $('push-btn').addEventListener('click', () => runOverwrite('push'));
  $('pull-btn').addEventListener('click', () => runOverwrite('pull'));
  $('force-push-btn').addEventListener('click', () => runOverwrite('push'));
  $('force-pull-btn').addEventListener('click', () => runOverwrite('pull'));
  $('restore-backup-btn')?.addEventListener('click', restoreBackup);
  $('diagnostics-link')?.addEventListener('click', copyDiagnostics);
  profileSelect?.addEventListener('change', () => switchTo(profileSelect.value));
  window.addEventListener('online', updateControls);
  window.addEventListener('offline', updateControls);
  // Keep in step with background syncs and with a profile switch from elsewhere.
  chrome.storage.onChanged.addListener((changes, area) => {
    const relevant = area === 'local'
      ? changes.syncState || changes.activeProfileId || changes[BACKUP_INFO_KEY]
      : changes.profiles || changes.autoSync || changes.profileSwitchWithoutConfirm;
    if (relevant && !busy) refresh();
  });

  return { refresh, render, switchTo, isBusy: () => busy };
}
