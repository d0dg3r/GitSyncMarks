/**
 * Options Page – folder with bookmarks to the user's own repositories (per profile).
 */

import { getMessage } from '../lib/i18n.js';
import { updateGitHubReposFolder } from '../lib/github-repos.js';
import { getActiveProfileId, getProfiles, saveProfile } from '../lib/profile-manager.js';
import { showToast } from '../lib/dialogs.js';
import { getConnectionFields, requestConnectionPermission } from './connection.js';

const enabledInput = /** @type {HTMLInputElement} */ (document.getElementById('github-repos-enabled'));
const parentSelect = /** @type {HTMLSelectElement} */ (document.getElementById('github-repos-parent'));
const refreshBtn = /** @type {HTMLButtonElement} */ (document.getElementById('github-repos-refresh-btn'));
const spinner = document.getElementById('github-repos-spinner');
const result = document.getElementById('github-repos-result');

function showResult(message, type) {
  result.textContent = message;
  result.className = `validation-result ${type}`;
}

function updateVisibility() {
  document.getElementById('github-repos-options').style.display = enabledInput.checked ? '' : 'none';
}

export function fillGithubRepos(profile) {
  const connected = !!(profile?.owner && profile?.repo);
  document.getElementById('github-repos-unavailable').hidden = connected;
  enabledInput.disabled = !connected;
  enabledInput.checked = connected && profile.githubReposEnabled === true;
  parentSelect.value = profile?.githubReposParent || 'other';
  updateVisibility();
}

async function save() {
  updateVisibility();
  try {
    await saveProfile(await getActiveProfileId(), {
      githubReposEnabled: enabledInput.checked,
      githubReposParent: parentSelect.value,
    });
    showToast(getMessage('options_settingsSaved'));
  } catch (err) {
    showToast(getMessage('options_error', [err.message]), 'error');
  }
}

async function refresh() {
  const fields = getConnectionFields();
  if (!(await requestConnectionPermission(fields))) {
    showResult(getMessage('options_hostPermissionDenied'), 'error');
    return;
  }
  if (!fields.token) {
    showResult(getMessage('options_pleaseEnterToken'), 'error');
    return;
  }
  refreshBtn.disabled = true;
  spinner.style.display = 'inline-block';
  showResult('', '');
  try {
    const profileId = await getActiveProfileId();
    const { count, username } = await updateGitHubReposFolder({
      token: fields.token,
      gitProvider: fields.gitProvider,
      serverUrl: fields.serverUrl,
      parentRole: parentSelect.value,
      username: (await getProfiles())[profileId]?.githubReposUsername || '',
      onUsername: (name) => saveProfile(profileId, { githubReposUsername: name }),
    });
    showResult(getMessage('options_githubReposRefreshSuccess', [String(count), username || '']), 'success');
  } catch (err) {
    showResult(getMessage('options_error', [err.message]), 'error');
  } finally {
    refreshBtn.disabled = false;
    spinner.style.display = 'none';
  }
}

export function initGithubRepos() {
  enabledInput.addEventListener('change', save);
  parentSelect.addEventListener('change', save);
  refreshBtn.addEventListener('click', refresh);
}
