/**
 * Options – push mirror destinations.
 * Every change is saved at once. A mirror that is still incomplete stays in the form only.
 */

import { getMessage } from '../lib/i18n.js';
import { clearElement } from '../lib/dom-utils.js';
import { normalizeGitProvider, requestProviderHostPermission } from '../lib/connection-settings.js';
import { getProviderCaps, normalizeServerUrl, SUPPORTED_PROVIDER_IDS } from '../lib/git-provider-common.js';
import { mirrorShowsServerUrl, providerLabelKey } from '../lib/provider-ui.js';
import { encryptToken } from '../lib/crypto.js';
import {
  getActiveProfileId,
  getProfiles,
  getProfileToken,
  saveProfile,
  setEncryptedProfileToken,
} from '../lib/profile-manager.js';
import { askConfirm, showToast } from '../lib/dialogs.js';

const mirrorsList = document.getElementById('mirrors-list');
const mirrorsAddBtn = document.getElementById('mirrors-add-btn');

let profileId = null;
/** Mirrors as stored, by id. */
let stored = new Map();
/** @type {{ element: HTMLElement, read: () => object, hasStoredToken: boolean }[]} */
let rows = [];

function emptyMirror() {
  return { id: crypto.randomUUID().slice(0, 8), gitProvider: 'github', branch: 'main' };
}

function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function field(id, labelKey, control) {
  const row = el('div', 'row');
  const label = document.createElement('label');
  label.htmlFor = id;
  label.append(el('b', '', getMessage(labelKey)));
  control.id = id;
  row.append(label, control);
  return row;
}

function textInput(className, value = '', type = 'text') {
  const input = /** @type {HTMLInputElement} */ (el('input', className));
  input.type = type;
  input.value = value;
  return input;
}

function toggle(className, checked) {
  const input = /** @type {HTMLInputElement} */ (el('input', `switch ${className}`));
  input.type = 'checkbox';
  input.setAttribute('role', 'switch');
  input.checked = !!checked;
  return input;
}

function serverOf(mirror) {
  const url = mirror.serverUrl || getProviderCaps(mirror.gitProvider).defaultServerUrl || '';
  return `${mirror.gitProvider}|${normalizeServerUrl(url) || ''}`;
}

/** A stored token only counts for the server it was entered for. */
function isComplete(mirror, token, hasStoredToken) {
  const before = stored.get(mirror.id);
  const tokenReady = !!token || (hasStoredToken && !!before && serverOf(before) === serverOf(mirror));
  const serverReady = !getProviderCaps(mirror.gitProvider).requireServerUrl || !!mirror.serverUrl;
  return !!(mirror.owner && mirror.repo && tokenReady && serverReady);
}

function buildRow(mirror, hasStoredToken) {
  const id = `mirror-${mirror.id}`;
  const element = el('details', 'mirror');
  element.dataset.id = mirror.id;
  const summary = el('summary');

  const label = textInput('mirror-label', mirror.label);
  const provider = /** @type {HTMLSelectElement} */ (el('select', 'mirror-provider'));
  for (const providerId of SUPPORTED_PROVIDER_IDS) {
    const option = document.createElement('option');
    option.value = providerId;
    option.textContent = getMessage(providerLabelKey(providerId));
    provider.append(option);
  }
  provider.value = normalizeGitProvider(mirror.gitProvider);
  const server = textInput('mirror-server', mirror.serverUrl, 'url');
  server.placeholder = 'https://git.example.com';
  const token = textInput('mirror-token', '', 'password');
  token.autocomplete = 'off';
  token.placeholder = hasStoredToken ? '••••••••' : '';
  const owner = textInput('mirror-owner', mirror.owner);
  const repo = textInput('mirror-repo', mirror.repo);
  const branch = textInput('mirror-branch', mirror.branch || 'main');
  const pushGenerated = toggle('mirror-push-generated', mirror.pushGenerated);
  const pushSettings = toggle('mirror-push-settings', mirror.pushSettings);
  const paused = toggle('mirror-paused', mirror.paused);
  const serverRow = field(`${id}-server`, 'options_serverUrl', server);

  const testBtn = /** @type {HTMLButtonElement} */ (el('button', 'btn btn-secondary mirror-test-btn', getMessage('options_mirrorsTest')));
  const removeBtn = /** @type {HTMLButtonElement} */ (el('button', 'btn btn-secondary btn-danger mirror-remove-btn', getMessage('options_mirrorsRemove')));
  testBtn.type = 'button';
  removeBtn.type = 'button';
  const result = el('p', 'validation-result mirror-test-result');
  result.setAttribute('role', 'status');
  const actions = el('div', 'actions');
  actions.append(testBtn, removeBtn);

  element.append(
    summary,
    field(`${id}-label`, 'options_mirrorsLabel', label),
    field(`${id}-provider`, 'options_gitProvider', provider),
    serverRow,
    field(`${id}-token`, 'options_patLabel', token),
    field(`${id}-owner`, 'options_repoOwner', owner),
    field(`${id}-repo`, 'options_repoName', repo),
    field(`${id}-branch`, 'options_branch', branch),
    field(`${id}-generated`, 'options_mirrorsPushGenerated', pushGenerated),
    field(`${id}-settings`, 'options_mirrorsPushSettings', pushSettings),
    field(`${id}-paused`, 'options_mirrorsPaused', paused),
    actions,
    result
  );

  const read = () => {
    const gitProvider = normalizeGitProvider(provider.value);
    return {
      id: mirror.id,
      label: label.value.trim(),
      gitProvider,
      serverUrl: mirrorShowsServerUrl(gitProvider)
        ? server.value.trim()
        : getProviderCaps(gitProvider).defaultServerUrl || '',
      owner: owner.value.trim(),
      repo: repo.value.trim(),
      branch: branch.value.trim() || 'main',
      pushGenerated: pushGenerated.checked,
      pushSettings: pushSettings.checked,
      paused: paused.checked,
    };
  };
  const describe = () => {
    const now = read();
    summary.textContent = now.label
      || (now.owner && now.repo ? `${getMessage(providerLabelKey(now.gitProvider))} · ${now.owner}/${now.repo}` : getMessage('options_mirrorsAdd').replace(/^\+\s*/, ''));
    serverRow.hidden = !mirrorShowsServerUrl(now.gitProvider);
  };
  const row = { element, read, hasStoredToken };

  provider.addEventListener('change', () => {
    server.value = getProviderCaps(provider.value).defaultServerUrl || '';
  });

  element.addEventListener('change', async () => {
    describe();
    const now = read();
    const newToken = token.value.trim();
    if (!isComplete(now, newToken, row.hasStoredToken)) {
      result.textContent = getMessage('options_mirrorIncomplete');
      result.className = 'validation-result info mirror-test-result';
      return;
    }
    result.textContent = '';
    try {
      const { granted } = await requestProviderHostPermission(now.gitProvider, now.serverUrl);
      if (newToken) {
        await setEncryptedProfileToken(profileId, await encryptToken(newToken), mirror.id);
        row.hasStoredToken = true;
        token.value = '';
        token.placeholder = '••••••••';
      }
      stored.set(mirror.id, now);
      await persist();
      if (granted) showToast(getMessage('options_settingsSaved'));
      else showToast(getMessage('options_hostPermissionDenied'), 'error');
    } catch (err) {
      showToast(getMessage('options_error', [err.message]), 'error');
    }
  });

  testBtn.addEventListener('click', async () => {
    const now = read();
    testBtn.disabled = true;
    result.className = 'validation-result mirror-test-result';
    result.textContent = getMessage('options_checking');
    try {
      const { granted } = await requestProviderHostPermission(now.gitProvider, now.serverUrl);
      const response = granted
        ? await chrome.runtime.sendMessage({
          action: 'testMirror',
          profileId,
          mirror: now,
          token: token.value.trim() || undefined,
        })
        : { ok: false, message: getMessage('options_hostPermissionDenied') };
      result.textContent = response?.ok ? '✓ OK' : response?.message || getMessage('options_mirrorsTestFailed');
      result.classList.add(response?.ok ? 'success' : 'error');
    } catch (err) {
      result.textContent = getMessage('options_error', [err.message]);
      result.classList.add('error');
    } finally {
      testBtn.disabled = false;
    }
  });

  removeBtn.addEventListener('click', async () => {
    if (stored.has(mirror.id)) {
      const confirmed = await askConfirm(getMessage('options_mirrorRemoveConfirm', [summary.textContent]), {
        confirmLabel: getMessage('options_mirrorsRemove'),
        danger: true,
      });
      if (!confirmed) return;
      stored.delete(mirror.id);
      await persist();
      await setEncryptedProfileToken(profileId, '', mirror.id);
      showToast(getMessage('options_settingsSaved'));
    }
    rows = rows.filter((other) => other !== row);
    element.remove();
    mirrorsAddBtn.focus();
  });

  describe();
  return row;
}

/** Store all complete mirrors in the order shown. */
async function persist() {
  if (profileId !== await getActiveProfileId()) throw new Error(getMessage('options_formProfileChanged'));
  const mirrors = rows.map((row) => stored.get(row.element.dataset.id)).filter(Boolean);
  await saveProfile(profileId, { mirrors });
}

function addRow(mirror, hasStoredToken) {
  const row = buildRow(mirror, hasStoredToken);
  rows.push(row);
  mirrorsList.append(row.element);
  return row;
}

/** Show the stored mirrors of the active profile. */
export async function loadMirrors() {
  profileId = await getActiveProfileId();
  const mirrors = (await getProfiles())[profileId]?.mirrors || [];
  const tokens = await Promise.all(mirrors.map((m) => getProfileToken(profileId, m.id).catch(() => '')));
  stored = new Map(mirrors.map((m) => [m.id, m]));
  rows = [];
  clearElement(mirrorsList);
  mirrors.forEach((mirror, i) => addRow(mirror, !!tokens[i]));
}

export function initMirrors() {
  mirrorsAddBtn.addEventListener('click', () => {
    const { element } = addRow(emptyMirror(), false);
    /** @type {HTMLDetailsElement} */ (element).open = true;
    /** @type {HTMLElement} */ (element.querySelector('.mirror-provider')).focus();
  });
}
