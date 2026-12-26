/**
 * Sync Settings & Configuration
 * Storage keys, presets, settings access, file map filtering,
 * and encrypted settings sync to Git.
 */

import { createGitProvider } from './git-provider.js';
import { getProviderCaps } from './git-provider-common.js';
import {
  bookmarkTreeToFileMap,
  fileMapToMarkdown,
  fileMapToNetscapeHtml,
  fileMapToRssFeed,
  fileMapToDashyYaml,
} from './bookmark-serializer.js';
import { fetchRemoteFileMap } from './remote-fetch.js';
import { encryptWithPassword, decryptWithPassword, encryptToken, decryptToken } from './crypto.js';
import {
  getActiveProfileId,
  getProfiles,
  getProfileSettings,
  dropForeignTokens,
  reconcileActiveProfileAfterImport,
  setEncryptedProfileToken,
} from './profile-manager.js';
import {
  buildExportedProfileMap,
  listConfiguredProfilesMissingToken,
  restoreProfileTokensFromExport,
} from './settings-export.js';
import {
  DIFF_IGNORE_SUFFIXES,
  SETTINGS_ENC_PATTERN,
  BITWARDEN_BACKUP_DEFAULT_PATTERN,
  isBitwardenBackupDiffPath,
  filterForDiff,
} from './sync-diff.js';

export {
  DIFF_IGNORE_SUFFIXES,
  SETTINGS_ENC_PATTERN,
  BITWARDEN_BACKUP_DEFAULT_PATTERN,
  isBitwardenBackupDiffPath,
  filterForDiff,
} from './sync-diff.js';
import { log as debugLog } from './debug-log.js';
import { DEFAULT_DELETE_GUARD_MAX_FRACTION } from './deletion-guard.js';
import { STORAGE_KEYS, LOCAL_STORAGE_KEYS } from './storage-keys.js';

export { STORAGE_KEYS, LOCAL_STORAGE_KEYS };

// ---- Sync profile presets ----

/** Preset definitions: { interval (minutes), debounceMs } */
export const SYNC_PRESETS = {
  realtime: { interval: 1, debounceMs: 2000 },
  frequent: { interval: 5, debounceMs: 3000 },
  normal: { interval: 15, debounceMs: 5000 },
  powersave: { interval: 60, debounceMs: 10000 },
  custom: { interval: null, debounceMs: null },
};

// ---- Settings & configuration ----

export async function getDeviceId() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.DEVICE_ID);
  if (result[STORAGE_KEYS.DEVICE_ID]) return result[STORAGE_KEYS.DEVICE_ID];
  const id = crypto.randomUUID();
  await chrome.storage.local.set({ [STORAGE_KEYS.DEVICE_ID]: id });
  return id;
}

export function normalizeGenMode(val) {
  if (val === true) return 'auto';
  if (val === false) return 'off';
  if (val === 'off' || val === 'manual' || val === 'auto') return val;
  return 'auto';
}

export async function getSettings() {
  return getSettingsForProfile(null);
}

/**
 * Build sync settings object for a specific profile (or active when profileId is null).
 * @param {string|null} profileId
 * @returns {Promise<Record<string, unknown>|null>}
 */
export async function getSettingsForProfile(profileId) {
  const result = await getProfileSettings(profileId);
  if (!result) return null;
  return {
    [STORAGE_KEYS.REPO_OWNER]: result.repoOwner || '',
    [STORAGE_KEYS.REPO_NAME]: result.repoName || '',
    [STORAGE_KEYS.BRANCH]: result.branch || 'main',
    [STORAGE_KEYS.FILE_PATH]: result.filePath || 'bookmarks',
    [STORAGE_KEYS.GITHUB_TOKEN]: result.githubToken || '',
    [STORAGE_KEYS.GIT_PROVIDER]: result.gitProvider || 'github',
    [STORAGE_KEYS.SERVER_URL]: result.serverUrl || '',
    [STORAGE_KEYS.AUTO_SYNC]: result.autoSync !== false,
    [STORAGE_KEYS.SYNC_INTERVAL]: result.syncInterval ?? 15,
    [STORAGE_KEYS.SYNC_ON_STARTUP]: result.syncOnStartup || false,
    [STORAGE_KEYS.SYNC_ON_FOCUS]: result.syncOnFocus || false,
    [STORAGE_KEYS.SYNC_PROFILE]: result.syncProfile || 'normal',
    [STORAGE_KEYS.DEBOUNCE_DELAY]: result.debounceDelay ?? 5000,
    [STORAGE_KEYS.NOTIFICATIONS_MODE]: result.notificationsMode || 'all',
    profileId: result.profileId,
    githubReposEnabled: result.githubReposEnabled || false,
    githubReposParent: result.githubReposParent || 'other',
    githubReposUsername: result.githubReposUsername || '',
    generateReadmeMd: normalizeGenMode(result.generateReadmeMd),
    generateBookmarksHtml: normalizeGenMode(result.generateBookmarksHtml),
    generateFeedXml: normalizeGenMode(result.generateFeedXml),
    generateDashyYml: normalizeGenMode(result.generateDashyYml ?? 'off'),
    syncSettingsToGit: result.syncSettingsToGit || false,
    settingsSyncMode: 'individual',
    settingsSyncGlobalWriteEnabled: false,
    mirrors: Array.isArray(result.mirrors) ? result.mirrors : [],
    bitwardenBackupPath: result.bitwardenBackupPath || 'backups/bitwarden',
    linkwardenSyncEnabled: result.linkwardenSyncEnabled === true,
    linkwardenSyncParent: result.linkwardenSyncParent || 'other',
    linkwardenSyncPushToGit: result.linkwardenSyncPushToGit === true,
    deleteGuardEnabled: result.deleteGuardEnabled !== false,
    deleteGuardMaxFraction:
      typeof result.deleteGuardMaxFraction === 'number'
        ? result.deleteGuardMaxFraction
        : DEFAULT_DELETE_GUARD_MAX_FRACTION,
  };
}

/**
 * The replaceLocalBookmarks options that protect extension-managed folders.
 * @param {Record<string, any>} settings
 * @returns {object}
 */
export function managedFolderOptions(settings) {
  return {
    githubReposEnabled: settings.githubReposEnabled,
    githubReposParent: settings.githubReposParent,
    githubReposUsername: settings.githubReposUsername,
    linkwardenSyncEnabled: settings.linkwardenSyncEnabled,
    linkwardenSyncParent: settings.linkwardenSyncParent,
    linkwardenSyncPushToGit: settings.linkwardenSyncPushToGit,
  };
}

export function isConfigured(settings) {
  if (!settings) return false;
  const provider = settings[STORAGE_KEYS.GIT_PROVIDER] || 'github';
  const caps = getProviderCaps(provider);
  const hasCore = !!(
    settings[STORAGE_KEYS.GITHUB_TOKEN] &&
    settings[STORAGE_KEYS.REPO_OWNER] &&
    settings[STORAGE_KEYS.REPO_NAME]
  );
  if (caps.requireServerUrl) {
    const serverUrl = settings[STORAGE_KEYS.SERVER_URL] || caps.defaultServerUrl || '';
    return !!(hasCore && serverUrl);
  }
  return hasCore;
}

export function createApi(settings) {
  return createGitProvider({
    provider: settings[STORAGE_KEYS.GIT_PROVIDER] || 'github',
    token: settings[STORAGE_KEYS.GITHUB_TOKEN],
    owner: settings[STORAGE_KEYS.REPO_OWNER],
    repo: settings[STORAGE_KEYS.REPO_NAME],
    branch: settings[STORAGE_KEYS.BRANCH] || 'main',
    serverUrl: settings[STORAGE_KEYS.SERVER_URL] || '',
  });
}

/**
 * Merge optional connection form fields over persisted settings (used when the
 * background sync starts immediately after options save).
 * @param {Record<string, unknown>} settings
 * @param {import('./connection-settings.js').ConnectionFormFields|null|undefined} override
 * @returns {Record<string, unknown>}
 */
export function applyConnectionOverride(settings, override) {
  if (!override?.token) return settings;
  return {
    ...settings,
    [STORAGE_KEYS.GITHUB_TOKEN]: override.token,
    [STORAGE_KEYS.REPO_OWNER]: override.owner || settings[STORAGE_KEYS.REPO_OWNER],
    [STORAGE_KEYS.REPO_NAME]: override.repo || settings[STORAGE_KEYS.REPO_NAME],
    [STORAGE_KEYS.BRANCH]: override.branch || settings[STORAGE_KEYS.BRANCH] || 'main',
    [STORAGE_KEYS.GIT_PROVIDER]: override.gitProvider || settings[STORAGE_KEYS.GIT_PROVIDER] || 'github',
    [STORAGE_KEYS.SERVER_URL]: override.serverUrl ?? settings[STORAGE_KEYS.SERVER_URL] ?? '',
  };
}

// ---- Local bookmark access ----

/**
 * Get current browser bookmarks as a file map.
 * @param {string} basePath
 * @returns {Promise<Object<string, string>>}
 */
export async function getLocalFileMap(basePath, settings = {}) {
  const tree = await chrome.bookmarks.getTree();
  const excludeFolders = [];
  if (settings.linkwardenSyncEnabled && !settings.linkwardenSyncPushToGit) {
    excludeFolders.push('Linkwarden');
  }
  return bookmarkTreeToFileMap(tree, basePath, { excludeFolders });
}

// ---- File map filtering ----

/**
 * Files to exclude from diff calculations.
 * These are either metadata or generated files that should not trigger sync actions.
 */
const LEGACY_SETTINGS_FILENAME_PATTERN = /^settings(?:-[^/]+)?\.enc$/;
const PROFILE_SETTINGS_RELATIVE_PATH_PATTERN = /^profiles\/([^/]+)\/settings\.enc$/;
const SETTINGS_PROFILES_DIR = 'profiles';
const LOCAL_SETTINGS_SYNC_CLIENT_NAME_KEY = 'settingsSyncClientName';

/**
 * Check whether a path belongs to a generated or settings-enc file
 * that should not be deleted during push/sync cleanup.
 */
export function isGeneratedOrSettingsPath(path, bitwardenBackupPath) {
  if (DIFF_IGNORE_SUFFIXES.some((suffix) => path.endsWith(suffix))) return true;
  if (SETTINGS_ENC_PATTERN.test(path)) return true;
  if (isBitwardenBackupDiffPath(path, bitwardenBackupPath)) return true;
  return false;
}

/**
 * Strip volatile, regeneration-only timestamps from generated files so two
 * outputs that only differ by "now" compare as equal. Used to avoid committing
 * generated files on every sync when their meaningful content is unchanged.
 * @param {string} path
 * @param {string} content
 * @returns {string}
 */
function normalizeGeneratedContent(path, content) {
  if (typeof content !== 'string') return content;
  if (path.endsWith('/README.md')) {
    return content.replace(/^> Last synced: .*$/m, '> Last synced:');
  }
  if (path.endsWith('/bookmarks.html')) {
    return content.replace(/ ADD_DATE="\d+"/g, '').replace(/ LAST_MODIFIED="\d+"/g, '');
  }
  if (path.endsWith('/feed.xml')) {
    return content
      .replace(/<lastBuildDate>[\s\S]*?<\/lastBuildDate>/g, '')
      .replace(/<pubDate>[\s\S]*?<\/pubDate>/g, '');
  }
  if (path.endsWith('/dashy-conf.yml')) {
    return content.replace(/^\s*exportedAt:.*$/m, '');
  }
  return content;
}

/**
 * Whether a freshly generated file differs meaningfully from the existing one.
 * @param {string} path
 * @param {string} newContent
 * @param {string|undefined|null} existingContent
 * @returns {boolean}
 */
function generatedContentChanged(path, newContent, existingContent) {
  if (existingContent === undefined || existingContent === null) return true;
  return normalizeGeneratedContent(path, newContent) !== normalizeGeneratedContent(path, existingContent);
}

/**
 * Add generated overview files to a file-changes map based on settings mode.
 * When `existingFiles` is provided, a generated file is only added if it changed
 * (ignoring volatile timestamps), avoiding needless commits/blob churn on sync.
 * @param {Object} fileChanges - Mutable map of path → content
 * @param {Object} sourceFiles - Source file map to generate from
 * @param {string} basePath
 * @param {Object} settings
 * @param {'auto'|'off'} threshold - Only add if setting >= threshold ('auto' for push/sync, anything != 'off' for generateFilesNow)
 * @param {Object<string, string>|null} [existingFiles] - Current remote/known files to diff against
 */
export function addGeneratedFiles(fileChanges, sourceFiles, basePath, settings, threshold = 'auto', existingFiles = null) {
  const check = threshold === 'auto' ? (v) => v === 'auto' : (v) => v !== 'off';
  const maybeAdd = (relPath, content) => {
    const path = `${basePath}/${relPath}`;
    if (existingFiles && !generatedContentChanged(path, content, existingFiles[path])) return;
    fileChanges[path] = content;
  };
  if (check(settings.generateReadmeMd)) {
    maybeAdd('README.md', fileMapToMarkdown(sourceFiles, basePath));
  }
  if (check(settings.generateBookmarksHtml)) {
    maybeAdd('bookmarks.html', fileMapToNetscapeHtml(sourceFiles, basePath));
  }
  if (check(settings.generateFeedXml)) {
    maybeAdd('feed.xml', fileMapToRssFeed(sourceFiles, basePath));
  }
  if (check(settings.generateDashyYml)) {
    maybeAdd('dashy-conf.yml', fileMapToDashyYaml(sourceFiles, basePath));
  }
}

export function isBookmarkPayloadPath(path) {
  if (!path.endsWith('.json')) return false;
  if (path.endsWith('/_index.json')) return false;
  if (path.endsWith('/_order.json')) return false;
  if (DIFF_IGNORE_SUFFIXES.some((suffix) => path.endsWith(suffix))) return false;
  if (SETTINGS_ENC_PATTERN.test(path)) return false;
  return true;
}

export function hasBookmarkPayloadFiles(files = {}) {
  return Object.keys(files).some(isBookmarkPayloadPath);
}

export function countBookmarkPayloadFiles(files = {}) {
  return Object.keys(files).filter(isBookmarkPayloadPath).length;
}

// ---- Encrypted settings sync ----

let suppressSettingsSyncUntil = 0;

async function getSettingsSyncPassword() {
  const local = await chrome.storage.local.get({ settingsSyncPassword: '' });
  return decryptToken(local.settingsSyncPassword || '');
}

async function getSettingsSyncClientName() {
  const local = await chrome.storage.local.get({ [LOCAL_SETTINGS_SYNC_CLIENT_NAME_KEY]: '' });
  return String(local[LOCAL_SETTINGS_SYNC_CLIENT_NAME_KEY] || '').trim();
}

/**
 * Build a JSON payload of all extension settings (profiles + globals).
 * Runs in the service-worker context; mirrors buildSettingsExport() from options/export-import.js.
 * @returns {Promise<string|null>} JSON string, or null when configured profiles lack tokens
 */
async function buildSettingsPayload() {
  const syncSettings = await chrome.storage.sync.get(null);
  const profiles = syncSettings.profiles || {};
  const exportedProfiles = await buildExportedProfileMap(profiles);
  const missing = listConfiguredProfilesMissingToken(exportedProfiles);
  if (missing.length) {
    await debugLog(`settings-sync: skipped push (missing tokens for: ${missing.join(', ')})`);
    return null;
  }

  const { profiles: _p, ...rest } = syncSettings;
  return JSON.stringify({ ...rest, activeProfileId: await getActiveProfileId(), profiles: exportedProfiles }, null, 2);
}

/**
 * Apply a settings JSON payload received from the repo.
 * Runs in the service-worker context.
 */
async function applyRemoteSettings(json) {
  const settings = JSON.parse(json);
  if (!settings.profiles || Object.keys(settings.profiles).length === 0) return;

  const normalizedProfiles = {};
  for (const [id, p] of Object.entries(settings.profiles)) {
    const {
      token: _profileToken,
      githubToken: _profileGithubToken,
      mirrorTokens: _mirrorTokens,
      repoOwner: _repoOwner,
      repoName: _repoName,
      ...profileFields
    } = p;
    normalizedProfiles[id] = {
      ...profileFields,
      id: p.id || id,
      name: p.name || 'Default',
      gitProvider: p.gitProvider || 'github',
      serverUrl: p.serverUrl || '',
      owner: p.owner || p.repoOwner || '',
      repo: p.repo || p.repoName || '',
      branch: p.branch || 'main',
      filePath: p.filePath || 'bookmarks',
      githubReposEnabled: p.githubReposEnabled ?? false,
      githubReposParent: p.githubReposParent ?? 'other',
      githubReposUsername: p.githubReposUsername ?? '',
      mirrors: Array.isArray(p.mirrors) ? p.mirrors : [],
      contextQuickFolderIds: Array.isArray(p.contextQuickFolderIds)
        ? p.contextQuickFolderIds.slice(0, 3)
        : [],
    };
  }

  const {
    profiles: _ignoredProfiles,
    token: _topToken,
    githubToken: _topGithubToken,
    activeProfileId: importedActiveId,
    ...rest
  } = settings;
  const previousProfiles = await getProfiles();
  for (const [id, profile] of Object.entries(normalizedProfiles)) {
    await dropForeignTokens(id, previousProfiles[id], profile);
  }
  const hasConfiguredProfile = Object.values(normalizedProfiles).some((p) => p.owner && p.repo);
  await chrome.storage.sync.set({
    ...rest,
    profiles: normalizedProfiles,
    autoSync: settings.autoSync !== false,
    syncInterval: settings.syncInterval ?? 15,
    syncOnStartup: settings.syncOnStartup || false,
    syncOnFocus: settings.syncOnFocus || false,
    syncProfile: settings.syncProfile || 'normal',
    debounceDelay: settings.debounceDelay ?? 5000,
    notificationsMode: settings.notificationsMode || 'all',
    language: settings.language || 'auto',
    theme: settings.theme || 'auto',
    profileSwitchWithoutConfirm: settings.profileSwitchWithoutConfirm || false,
    generateReadmeMd: settings.generateReadmeMd ?? 'auto',
    generateBookmarksHtml: settings.generateBookmarksHtml ?? 'auto',
    generateFeedXml: settings.generateFeedXml ?? 'auto',
    generateDashyYml: settings.generateDashyYml ?? 'off',
    syncSettingsToGit: settings.syncSettingsToGit || false,
    settingsSyncMode: 'individual',
    settingsSyncGlobalWriteEnabled: false,
    onboardingWizardCompleted: settings.onboardingWizardCompleted === true || hasConfiguredProfile,
    onboardingWizardDismissed: settings.onboardingWizardDismissed === true,
  });
  for (const [id, p] of Object.entries(settings.profiles)) {
    await restoreProfileTokensFromExport(id, p, encryptToken, setEncryptedProfileToken);
  }
  await reconcileActiveProfileAfterImport(importedActiveId, previousProfiles, normalizedProfiles);

  suppressSettingsSyncUntil = Date.now() + 30000;
}

/**
 * Apply a settings file the user picked on the options page.
 * Files from before profiles existed hold a single connection at the top level.
 * @param {string} json
 */
export async function importSettingsJson(json) {
  const { profiles, githubToken, token, mirrorTokens, ...settings } = JSON.parse(json);
  if (profiles && Object.keys(profiles).length > 0) {
    await applyRemoteSettings(json);
    return;
  }
  const {
    repoOwner, repoName, owner, repo, branch, filePath, gitProvider, serverUrl, mirrors,
    githubReposEnabled, githubReposParent, githubReposUsername, contextQuickFolderIds,
    ...globals
  } = settings;
  await applyRemoteSettings(JSON.stringify({
    ...globals,
    activeProfileId: 'default',
    profiles: {
      default: {
        token: githubToken || token || '',
        mirrorTokens,
        owner: owner || repoOwner,
        repo: repo || repoName,
        branch, filePath, gitProvider, serverUrl, mirrors,
        githubReposEnabled, githubReposParent, githubReposUsername, contextQuickFolderIds,
      },
    },
  }));
}

/**
 * Push encrypted settings to repo if the feature is enabled and a password is set.
 * @returns {{ filename: string, content: string } | null}
 */
export async function buildEncryptedSettings(settings) {
  if (!settings.syncSettingsToGit) return null;
  if (Date.now() < suppressSettingsSyncUntil) {
    await debugLog('settings-sync: suppressed (recently applied remote)');
    return null;
  }
  const password = await getSettingsSyncPassword();
  if (!password) {
    await debugLog('settings-sync: skipped push (no password set)');
    return null;
  }
  const payload = await buildSettingsPayload();
  if (!payload) return null;
  const content = await encryptWithPassword(payload, password);
  const mode = settings.settingsSyncMode || 'individual';
  if (mode === 'global') {
    await debugLog('settings-sync: global mode temporarily disabled');
    return null;
  }
  const clientName = await getSettingsSyncClientName();
  if (!clientName) {
    await debugLog('settings-sync: skipped push (missing client name)');
    return null;
  }
  const alias = slugifySettingName(clientName);
  const filename = `${SETTINGS_PROFILES_DIR}/${alias}/settings.enc`;
  return { filename, content };
}

/**
 * Apply encrypted settings from remote if the feature is enabled.
 * In individual mode the device's own file is authoritative — remote settings are not applied.
 * @param {string} encryptedContent - Raw content of settings.enc (global)
 * @param {object} settings - Current settings object
 */
export async function applyEncryptedSettings(encryptedContent, settings) {
  if (!settings.syncSettingsToGit || !encryptedContent) return;
  if ((settings.settingsSyncMode || 'individual') === 'individual') {
    await debugLog('settings-sync: individual mode — skipping remote apply');
    return;
  }
  const password = await getSettingsSyncPassword();
  if (!password) {
    await debugLog('settings-sync: skipped pull (no password set)');
    return;
  }
  try {
    const json = await decryptWithPassword(encryptedContent, password);
    await applyRemoteSettings(json);
    await debugLog('settings-sync: applied remote settings');
  } catch (err) {
    await debugLog(`settings-sync: decrypt failed — ${err.message}`);
    console.warn('[GitSyncMarks] settings profile decrypt failed:', err.message);
  }
}

function settingsFilePath(basePath, relativePath) {
  return `${basePath}/${relativePath}`;
}

function slugifySettingName(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'client';
}

function ensureUniqueAlias(baseAlias, usedAliases) {
  let alias = baseAlias;
  let i = 2;
  while (usedAliases.has(alias)) {
    alias = `${baseAlias}-${i++}`;
  }
  usedAliases.add(alias);
  return alias;
}

function parseLegacyAliasFromFilename(filename) {
  if (filename === 'settings.enc') return 'global-legacy';
  const raw = filename.replace(/^settings-/, '').replace(/\.enc$/, '');
  return slugifySettingName(raw || 'legacy');
}

function isHashLikeAlias(alias) {
  if (!alias) return false;
  return /^device-[a-f0-9]{6,}$/i.test(alias) || /^[a-f0-9]{8,}$/i.test(alias);
}

function readableClientAlias(existingAliases) {
  let i = 1;
  let candidate = `client-${i}`;
  while (existingAliases.has(candidate)) {
    i += 1;
    candidate = `client-${i}`;
  }
  existingAliases.add(candidate);
  return candidate;
}

function buildProfilesFromRemote(remoteMap, basePath) {
  const usedAliases = new Set();
  const out = [];
  for (const path of Object.keys(remoteMap || {})) {
    if (!path.startsWith(`${basePath}/`)) continue;
    const relativePath = path.slice(basePath.length + 1);
    const profileMatch = relativePath.match(PROFILE_SETTINGS_RELATIVE_PATH_PATTERN);
    if (profileMatch) {
      const alias = profileMatch[1];
      usedAliases.add(alias);
      out.push({
        id: alias,
        alias,
        name: alias,
        filename: relativePath,
        path: relativePath,
        createdAt: null,
        updatedAt: null,
        scope: 'client',
      });
      continue;
    }
    if (LEGACY_SETTINGS_FILENAME_PATTERN.test(relativePath)) {
      const legacyAlias = ensureUniqueAlias(parseLegacyAliasFromFilename(relativePath), usedAliases);
      out.push({
        id: legacyAlias,
        alias: legacyAlias,
        name: legacyAlias,
        filename: relativePath,
        path: relativePath,
        createdAt: null,
        updatedAt: null,
        scope: 'legacy',
      });
    }
  }

  out.sort((a, b) => {
    const ag = a.scope === 'client' ? 0 : 1;
    const bg = b.scope === 'client' ? 0 : 1;
    if (ag !== bg) return ag - bg;
    return String(a.alias || a.name || '').localeCompare(String(b.alias || b.name || ''));
  });
  return out;
}

function isValidSettingsReference(ref) {
  return LEGACY_SETTINGS_FILENAME_PATTERN.test(ref || '') || PROFILE_SETTINGS_RELATIVE_PATH_PATTERN.test(ref || '');
}

function toSettingsProfilePath(alias) {
  return `${SETTINGS_PROFILES_DIR}/${alias}/settings.enc`;
}

function resolveSettingsReference(ref, availableProfiles) {
  const normalized = String(ref || '').trim();
  if (!normalized) return '';
  const byPath = availableProfiles.find((p) => p.path === normalized || p.filename === normalized);
  if (byPath) return byPath.path || byPath.filename;
  const byAlias = availableProfiles.find((p) => p.alias === normalized);
  if (byAlias) return byAlias.path || byAlias.filename;
  return normalized;
}

async function resolveOwnProfileReference(basePath, availableProfiles) {
  const clientName = await getSettingsSyncClientName();
  const trimmed = String(clientName || '').trim();
  if (!trimmed) {
    return { ok: false, message: 'Client name is required', code: 'CLIENT_NAME_REQUIRED' };
  }

  const ownAlias = slugifySettingName(trimmed);
  const ownReference = toSettingsProfilePath(ownAlias);
  const exists = availableProfiles.some((p) => (p.path || p.filename) === ownReference);
  return {
    ok: true,
    clientName: trimmed,
    ownAlias,
    ownReference,
    exists,
  };
}

async function ensureSettingsProfilesMigrated(api, basePath, remoteMap) {
  const map = remoteMap || {};
  const legacyFiles = [];
  const existingAliases = new Set();

  for (const path of Object.keys(map)) {
    if (!path.startsWith(`${basePath}/`)) continue;
    const relativePath = path.slice(basePath.length + 1);
    const profileMatch = relativePath.match(PROFILE_SETTINGS_RELATIVE_PATH_PATTERN);
    if (profileMatch) {
      existingAliases.add(profileMatch[1]);
      continue;
    }
    if (LEGACY_SETTINGS_FILENAME_PATTERN.test(relativePath)) {
      legacyFiles.push(relativePath);
    }
  }

  const fileChanges = {};
  const migratedMap = { ...map };
  const usedAliases = new Set(existingAliases);
  for (const legacyFilename of legacyFiles) {
    const oldPath = settingsFilePath(basePath, legacyFilename);
    const content = map[oldPath];
    if (typeof content !== 'string' || !content) continue;
    const alias = ensureUniqueAlias(parseLegacyAliasFromFilename(legacyFilename), usedAliases);
    const profilePath = toSettingsProfilePath(alias);
    const newPath = settingsFilePath(basePath, profilePath);
    fileChanges[newPath] = content;
    fileChanges[oldPath] = null;
    migratedMap[newPath] = content;
    delete migratedMap[oldPath];
  }

  for (const path of Object.keys(map)) {
    if (!path.startsWith(`${basePath}/`)) continue;
    const relativePath = path.slice(basePath.length + 1);
    const profileMatch = relativePath.match(PROFILE_SETTINGS_RELATIVE_PATH_PATTERN);
    if (!profileMatch) continue;
    const currentAlias = profileMatch[1];
    if (!isHashLikeAlias(currentAlias)) continue;
    const content = map[path];
    if (typeof content !== 'string' || !content) continue;
    const newAlias = readableClientAlias(usedAliases);
    const newProfilePath = settingsFilePath(basePath, toSettingsProfilePath(newAlias));
    fileChanges[newProfilePath] = content;
    fileChanges[path] = null;
    migratedMap[newProfilePath] = content;
    delete migratedMap[path];
  }

  if (Object.keys(fileChanges).length === 0) {
    return { migrated: false, fileMap: map };
  }

  const deviceId = await getDeviceId();
  const msg = `Migrate settings profiles from ${deviceId.substring(0, 8)} — ${new Date().toISOString()}`;
  await api.atomicCommit(msg, fileChanges);
  await debugLog(`settings-sync: migrated legacy settings files (${legacyFiles.length}) to profiles/*`);
  return { migrated: true, fileMap: migratedMap };
}

async function fetchSettingsProfilesMap(settings) {
  const api = createApi(settings);
  const basePath = settings[STORAGE_KEYS.FILE_PATH].replace(/\/+$/, '');
  // Only the settings files: reading every bookmark would cost one request each.
  const remote = await fetchRemoteFileMap(api, basePath, null,
    (path) => isValidSettingsReference(path.slice(basePath.length + 1)));
  const initialMap = remote?.fileMap || {};
  const migration = await ensureSettingsProfilesMigrated(api, basePath, initialMap);
  return { api, basePath, fileMap: migration.fileMap, migrated: migration.migrated };
}

export async function getRemoteEncryptedSettingsContent(remoteMap, basePath) {
  const clientName = await getSettingsSyncClientName();
  const alias = clientName ? slugifySettingName(clientName) : '';
  const preferredPaths = [
    alias ? settingsFilePath(basePath, `${SETTINGS_PROFILES_DIR}/${alias}/settings.enc`) : '',
    settingsFilePath(basePath, 'settings.enc'),
  ];
  for (const path of preferredPaths) {
    if (path && remoteMap[path]) return remoteMap[path];
  }
  return null;
}

export async function listSettingsProfilesFromRepo() {
  const settings = await getSettings();
  if (!isConfigured(settings)) return [];
  const { fileMap, basePath } = await fetchSettingsProfilesMap(settings);
  return buildProfilesFromRemote(fileMap, basePath);
}

// Legacy adapter
export async function listRemoteDeviceConfigs() {
  const profiles = await listSettingsProfilesFromRepo();
  return profiles.map((p) => ({
    filename: p.path || p.filename,
    deviceId: p.alias || p.id || 'profile',
  }));
}

export async function importSettingsProfile(filename, passwordOverride = '') {
  if (!isValidSettingsReference(filename)) return { success: false, message: 'Invalid settings profile reference' };
  const settings = await getSettings();
  if (!isConfigured(settings)) return { success: false, message: 'Not configured' };
  const { fileMap, basePath } = await fetchSettingsProfilesMap(settings);
  const profiles = buildProfilesFromRemote(fileMap, basePath);
  const reference = resolveSettingsReference(filename, profiles);
  const encContent = fileMap[settingsFilePath(basePath, reference)];
  if (!encContent) return { success: false, message: 'Profile not found in repository' };

  const password = passwordOverride || await getSettingsSyncPassword();
  if (!password) return { success: false, message: 'No password set' };

  try {
    const json = await decryptWithPassword(encContent, password);
    await applyRemoteSettings(json);
    suppressSettingsSyncUntil = Date.now() + 30000;
    await debugLog(`settings-sync: imported profile ${reference}`);
    return { success: true, message: 'Settings imported' };
  } catch (err) {
    await debugLog(`settings-sync: import decrypt failed — ${err.message}`);
    return { success: false, message: `Decrypt failed: ${err.message}` };
  }
}

export async function syncCurrentSettingsToProfile({ filename, password } = {}) {
  if (!filename || !isValidSettingsReference(filename)) return { success: false, message: 'Invalid settings profile reference' };
  if (!password) return { success: false, message: 'Password required' };

  const settings = await getSettings();
  if (!isConfigured(settings)) return { success: false, message: 'Not configured' };
  const { api, basePath, fileMap } = await fetchSettingsProfilesMap(settings);
  const profiles = buildProfilesFromRemote(fileMap, basePath);
  const own = await resolveOwnProfileReference(basePath, profiles);
  if (!own.ok) {
    return { success: false, message: own.message, code: own.code };
  }

  const selectedReference = resolveSettingsReference(filename, profiles);
  if (selectedReference !== own.ownReference) {
    return {
      success: false,
      message: `Selected profile does not match this client name (${own.clientName}).`,
      code: 'CLIENT_NAME_MISMATCH',
    };
  }

  const payload = await buildSettingsPayload();
  if (!payload) {
    return { success: false, message: 'Cannot sync settings: one or more configured profiles are missing a token' };
  }
  const encrypted = await encryptWithPassword(payload, password);
  const fileChanges = { [settingsFilePath(basePath, own.ownReference)]: encrypted };

  const deviceId = await getDeviceId();
  const msg = `Settings sync profile from ${deviceId.substring(0, 8)} — ${new Date().toISOString()}`;
  await api.atomicCommit(msg, fileChanges);
  return { success: true, message: 'Settings profile synced' };
}

export async function createSettingsProfile({ name, password } = {}) {
  const cleanName = String(name || '').trim();
  if (!cleanName) return { success: false, message: 'Client name is required', code: 'CLIENT_NAME_REQUIRED' };
  if (!password) return { success: false, message: 'Password required' };

  const settings = await getSettings();
  if (!isConfigured(settings)) return { success: false, message: 'Not configured' };
  const { api, basePath, fileMap } = await fetchSettingsProfilesMap(settings);
  const profiles = buildProfilesFromRemote(fileMap, basePath).filter((p) => p.scope === 'client');
  const alias = slugifySettingName(cleanName);
  const path = toSettingsProfilePath(alias);
  const pathExists = profiles.some((p) => (p.path || p.filename) === path);
  if (pathExists) {
    return {
      success: false,
      message: `Client name already exists in repository: ${cleanName}`,
      code: 'CLIENT_NAME_CONFLICT',
    };
  }

  const payload = await buildSettingsPayload();
  if (!payload) {
    return { success: false, message: 'Cannot create settings profile: one or more configured profiles are missing a token' };
  }
  const encrypted = await encryptWithPassword(payload, password);

  const fileChanges = { [settingsFilePath(basePath, path)]: encrypted };
  const deviceId = await getDeviceId();
  const msg = `Create settings profile from ${deviceId.substring(0, 8)} — ${new Date().toISOString()}`;
  await api.atomicCommit(msg, fileChanges);
  return {
    success: true,
    message: 'Settings profile created',
    filename: path,
    alias,
    normalizedFrom: cleanName !== alias ? cleanName : '',
  };
}

export async function deleteSettingsProfile(filename = '') {
  const settings = await getSettings();
  if (!isConfigured(settings)) return { success: false, message: 'Not configured' };

  const { api, basePath, fileMap } = await fetchSettingsProfilesMap(settings);
  const profiles = buildProfilesFromRemote(fileMap, basePath);
  const reference = resolveSettingsReference(filename, profiles);
  if (!isValidSettingsReference(reference)) {
    return { success: false, message: 'Invalid settings profile reference' };
  }

  const fullPath = settingsFilePath(basePath, reference);
  if (!fileMap[fullPath]) {
    return { success: false, message: 'Profile not found in repository', code: 'PROFILE_NOT_FOUND' };
  }

  const deviceId = await getDeviceId();
  const msg = `Delete settings profile from ${deviceId.substring(0, 8)} — ${new Date().toISOString()}`;
  await api.atomicCommit(msg, { [fullPath]: null });
  return { success: true, message: 'Settings profile deleted', filename: reference };
}

export async function readSettingsIndex() {
  const profiles = await listSettingsProfilesFromRepo();
  return {
    version: 2,
    entries: profiles
      .filter((p) => p.scope === 'client')
      .map((p) => ({ id: p.alias, name: p.alias, filename: p.path || p.filename, scope: 'client' })),
  };
}

export async function writeSettingsIndex() {
  return { success: false, message: 'settings-index is not used in profiles-folder mode' };
}

// Backward compatibility signature
export async function importDeviceConfig(filename, passwordOverride = '') {
  return importSettingsProfile(filename, passwordOverride);
}
