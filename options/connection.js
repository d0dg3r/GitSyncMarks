/**
 * Options Page – Connection form of the active profile: provider, server, token, repository.
 * Saved apart from all other settings, so a missing server URL or a denied host permission
 * never keeps unrelated settings from being stored.
 */

import { getMessage } from '../lib/i18n.js';
import { clearElement } from '../lib/dom-utils.js';
import {
  createConnectionApi,
  requestProviderHostPermission,
  normalizeGitProvider,
  DEFAULT_REPO_NAME,
} from '../lib/connection-settings.js';
import { getProviderCaps, tokenServerKey } from '../lib/git-provider-common.js';
import { applyProviderFormUi, providerNeedsHostPermission, renderProviderOptions } from '../lib/provider-ui.js';
import { getActiveProfileId, saveProfile } from '../lib/profile-manager.js';
import { showToast } from '../lib/dialogs.js';

const $ = (id) => document.getElementById(id);
const providerSelect = $('git-provider');
const gheInput = $('ghe-server-url-enabled');
const serverUrlInput = $('server-url');
const tokenInput = $('token');
const ownerInput = $('owner');
const repoInput = $('repo');
const branchInput = $('branch');
const filepathInput = $('filepath');
const hint = $('connection-hint');
const folderBrowser = $('folder-browser');

/** What is stored for the profile the form shows. */
let stored = { profileId: null, gitProvider: 'github', serverUrl: '', token: '', filePath: 'bookmarks' };
let onSaved = () => {};
/** Ends when the save before has ended; saves run one after the other. */
let lastSave = Promise.resolve();

export function getConnectionFields() {
  const gitProvider = normalizeGitProvider(providerSelect.value);
  const usesServer = gitProvider !== 'github' || gheInput.checked;
  return {
    token: tokenInput.value.trim(),
    owner: ownerInput.value.trim(),
    repo: repoInput.value.trim(),
    branch: branchInput.value.trim() || 'main',
    gitProvider,
    serverUrl: usesServer ? serverUrlInput.value.trim() : '',
  };
}

export function getFilePath() {
  return filepathInput.value.trim();
}

export function setFilePath(path) {
  filepathInput.value = path;
}

/** Write values into the form without saving (used by the setup wizard). */
export function setConnectionFields({ token, owner, repo, branch, gitProvider, serverUrl, filePath }) {
  providerSelect.value = gitProvider;
  gheInput.checked = gitProvider === 'github' && !!serverUrl;
  serverUrlInput.value = serverUrl || '';
  tokenInput.value = token;
  ownerInput.value = owner;
  repoInput.value = repo;
  branchInput.value = branch || 'main';
  filepathInput.value = filePath || 'bookmarks';
  updateConnectionUi();
}

/** Labels, hints and visible fields for the selected provider. Call again after a language change. */
export function updateConnectionUi() {
  applyProviderFormUi(
    {
      serverUrlGroup: $('server-url-group'),
      serverUrlInput,
      tokenHintEl: $('token-hint'),
      tokenInput,
      ownerInput,
      ownerHintEl: $('owner-hint'),
      gheDisclosureGroup: $('ghe-server-url-disclosure'),
    },
    normalizeGitProvider(providerSelect.value),
    { gheEnabled: gheInput.checked }
  );
}

/** Show the stored connection of a profile. */
export function fillConnectionForm(profileId, settings) {
  stored = {
    profileId,
    gitProvider: normalizeGitProvider(settings?.gitProvider),
    serverUrl: settings?.serverUrl || '',
    token: settings?.githubToken || '',
    filePath: settings?.filePath || 'bookmarks',
  };
  renderProviderOptions(providerSelect, stored.gitProvider);
  setConnectionFields({
    ...stored,
    owner: settings?.repoOwner || '',
    repo: settings?.repoName || DEFAULT_REPO_NAME,
    branch: settings?.branch,
  });
  setHint('');
}

function setHint(message, type = 'error') {
  hint.textContent = message;
  hint.className = `validation-result ${type}`;
}

/** Ask for access to the server's origin. Has to be the first await of a click or change handler. */
export async function requestConnectionPermission(fields = getConnectionFields()) {
  const serverUrl = fields.serverUrl || getProviderCaps(fields.gitProvider).defaultServerUrl || '';
  if (!providerNeedsHostPermission(fields.gitProvider, serverUrl)) return true;
  if (!serverUrl) return false;
  return (await requestProviderHostPermission(fields.gitProvider, serverUrl)).granted;
}

/** A token must never be sent to a server it was not created for. */
function refuseForeignToken(fields) {
  const serverChanged = tokenServerKey(fields) !== tokenServerKey(stored);
  if (!serverChanged || !stored.token || (fields.token && fields.token !== stored.token)) return false;
  tokenInput.value = '';
  setHint(getMessage('options_enterTokenForServer'), 'info');
  return true;
}

/**
 * Store the connection form.
 * @param {{ tokenChecked?: boolean, quiet?: boolean }} [options]
 *   tokenChecked: the token was just accepted by this server (setup wizard)
 *   quiet: no "saved" message, the caller reports its own result
 * @returns {Promise<boolean>} false when the form is incomplete and nothing was stored
 */
export async function saveConnection({ tokenChecked = false, quiet = false } = {}) {
  const fields = getConnectionFields();
  const { profileId } = stored;
  const filePath = (filepathInput.value.trim() || 'bookmarks').replace(/\/+$/, '');
  const caps = getProviderCaps(fields.gitProvider);

  if (caps.requireServerUrl && !fields.serverUrl) {
    setHint(getMessage('options_serverUrlRequired'));
    return false;
  }
  if (!tokenChecked && refuseForeignToken(fields)) return false;

  const permission = requestConnectionPermission(fields);
  const previousSave = lastSave;
  let finished = () => {};
  lastSave = new Promise((resolve) => { finished = () => resolve(undefined); });
  try {
    const granted = await permission;
    await previousSave;
    // The form may show another profile by now; these values belong to the one they were typed for.
    if (stored.profileId !== profileId || profileId !== await getActiveProfileId()) {
      showToast(getMessage('options_formProfileChanged'), 'error');
      return false;
    }
    // The save before may have stored the token of the previous server in the meantime.
    if (!tokenChecked && refuseForeignToken(fields)) return false;
    return await storeConnection(fields, filePath, granted, quiet);
  } finally {
    finished();
  }
}

async function storeConnection(fields, filePath, granted, quiet) {
  const { profileId } = stored;
  try {
    const pathChanged = filePath !== stored.filePath.replace(/\/+$/, '');
    await saveProfile(profileId, { ...fields, filePath });
    if (stored.profileId === profileId) {
      stored = {
        ...stored,
        gitProvider: fields.gitProvider,
        serverUrl: fields.serverUrl,
        token: fields.token || stored.token,
        filePath,
      };
    }
    setHint(granted ? '' : getMessage('options_hostPermissionDenied'));
    if (pathChanged) showToast(`${getMessage('options_settingsSaved')} ${getMessage('options_filePathChangeHint')}`);
    else if (!quiet) showToast(getMessage('options_settingsSaved'));
    await onSaved();
    return true;
  } catch (err) {
    showToast(getMessage('options_error', [err.message]), 'error');
    return false;
  }
}

/** Result line next to "Test Connection". */
export function showValidation(message, type) {
  const result = $('validation-result');
  result.textContent = message;
  result.className = `validation-result ${type}`;
  $('validation-spinner').style.display = type === 'loading' ? 'inline-block' : 'none';
}

/** Another provider starts with its own server and an empty token; going back restores what is stored. */
function onProviderChange() {
  const gitProvider = normalizeGitProvider(providerSelect.value);
  const back = gitProvider === stored.gitProvider;
  serverUrlInput.value = back ? stored.serverUrl : getProviderCaps(gitProvider).defaultServerUrl || '';
  gheInput.checked = back && gitProvider === 'github' && !!stored.serverUrl;
  tokenInput.value = back ? stored.token : '';
  updateConnectionUi();
  void saveConnection();
}

function onGheToggle() {
  updateConnectionUi();
  if (gheInput.checked && !serverUrlInput.value.trim()) {
    serverUrlInput.focus();
    return;
  }
  if (!gheInput.checked && !stored.serverUrl && stored.token) tokenInput.value = stored.token;
  void saveConnection();
}

// ---- Folder browser ----

let browserPath = '';

function closeFolderBrowser() {
  folderBrowser.classList.add('hidden');
}

function showBrowserMessage(message) {
  $('folder-browser-loading').classList.add('hidden');
  $('folder-browser-empty').textContent = message;
  $('folder-browser-empty').classList.remove('hidden');
}

function buildFolderRow(dir) {
  const li = document.createElement('li');
  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'folder-name';
  open.textContent = dir.name;
  open.addEventListener('click', () => loadFolder(dir.path));
  const select = document.createElement('button');
  select.type = 'button';
  select.className = 'btn btn-secondary btn-sm';
  select.textContent = getMessage('options_browseFolderSelect');
  select.addEventListener('click', () => {
    filepathInput.value = dir.path;
    closeFolderBrowser();
    void saveConnection();
  });
  li.append(open, select);
  return li;
}

async function loadFolder(path) {
  const list = $('folder-browser-list');
  browserPath = path;
  clearElement(list);
  $('folder-browser-path').textContent = `/${path}`;
  $('btn-folder-up').disabled = !path;
  $('folder-browser-empty').classList.add('hidden');
  $('folder-browser-loading').classList.remove('hidden');
  try {
    if (!(await requestConnectionPermission())) {
      showBrowserMessage(getMessage('options_hostPermissionDenied'));
      return;
    }
    const dirs = await createConnectionApi(getConnectionFields()).listContents(path);
    if (path !== browserPath) return;
    if (dirs.length === 0) showBrowserMessage(getMessage('options_browseFolderEmpty'));
    $('folder-browser-loading').classList.add('hidden');
    list.append(...dirs.map(buildFolderRow));
  } catch (err) {
    showBrowserMessage(getMessage('options_error', [err.message]));
  }
}

function toggleFolderBrowser() {
  if (!folderBrowser.classList.contains('hidden')) {
    closeFolderBrowser();
    return;
  }
  const fields = getConnectionFields();
  if (!fields.token || !fields.owner || !fields.repo) {
    showValidation(getMessage('options_browseFolderNotConfigured'), 'error');
    return;
  }
  if (getProviderCaps(fields.gitProvider).requireServerUrl && !fields.serverUrl) {
    showValidation(getMessage('options_serverUrlRequired'), 'error');
    return;
  }
  folderBrowser.classList.remove('hidden');
  void loadFolder('');
}

/** @param {{ afterSave: () => Promise<void> }} callbacks */
export function initConnection({ afterSave }) {
  onSaved = afterSave;
  providerSelect.addEventListener('change', onProviderChange);
  gheInput.addEventListener('change', onGheToggle);
  for (const input of [serverUrlInput, tokenInput, ownerInput, repoInput, branchInput, filepathInput]) {
    input.addEventListener('change', () => saveConnection());
  }
  $('toggle-token').addEventListener('click', () => {
    tokenInput.type = tokenInput.type === 'password' ? 'text' : 'password';
  });
  $('btn-browse-folder').addEventListener('click', toggleFolderBrowser);
  $('btn-folder-up').addEventListener('click', () => loadFolder(browserPath.split('/').slice(0, -1).join('/')));
  document.addEventListener('click', (e) => {
    const target = /** @type {Element} */ (e.target);
    if (target.isConnected && !target.closest('#folder-browser, #btn-browse-folder')) closeFolderBrowser();
  });
}
