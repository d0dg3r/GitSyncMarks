/**
 * Push mirror destinations – one-way copy of bookmark files to secondary Git remotes.
 * Each push is a diff against the mirror's own tree, so deletions and renames arrive too.
 */

import { createGitProvider } from './git-provider.js';
import { getProviderCaps, needsRuntimeHostPermission, normalizeServerUrl, tokenServerKey } from './git-provider-common.js';
import { ensureHostPermissionForServerUrl } from './host-permissions.js';
import { GitHubError } from './github-api.js';
import { getMessage } from './i18n.js';
import {
  getProfiles,
  getSyncState,
  setSyncState,
  getProfileToken,
} from './profile-manager.js';
import {
  addGeneratedFiles,
  buildEncryptedSettings,
  getSettingsForProfile,
  isBookmarkPayloadPath,
  isGeneratedOrSettingsPath,
  SETTINGS_ENC_PATTERN,
} from './sync-settings.js';
import { SYNC_ROLES } from './bookmark-serializer.js';
import { fetchRemoteShaMap } from './remote-fetch.js';
import { commitBookmarkChanges } from './commit-bookmarks.js';

const MIRROR_BACKOFF_MS = 5 * 60 * 1000;

/**
 * Filter file map for mirror push based on mirror options.
 * @param {Object<string, string>} fileMap
 * @param {{ pushGenerated?: boolean, pushSettings?: boolean }} mirror
 * @returns {Object<string, string>}
 */
export function filterFileMapForMirror(fileMap, mirror, bitwardenBackupPath) {
  const out = {};
  for (const [path, content] of Object.entries(fileMap)) {
    if (isGeneratedOrSettingsPath(path, bitwardenBackupPath)) {
      if (path.endsWith('/README.md') || path.endsWith('/bookmarks.html') ||
          path.endsWith('/feed.xml') || path.endsWith('/dashy-conf.yml') ||
          path.endsWith('/_index.json')) {
        if (!mirror.pushGenerated) continue;
      } else if (SETTINGS_ENC_PATTERN.test(path)) {
        if (!mirror.pushSettings) continue;
      } else {
        continue;
      }
    }
    out[path] = content;
  }
  return out;
}

/** The object id Git gives this content, comparable with the SHAs of a tree listing. */
async function gitBlobSha(content) {
  const body = new TextEncoder().encode(content);
  const header = new TextEncoder().encode(`blob ${body.length}\0`);
  const blob = new Uint8Array(header.length + body.length);
  blob.set(header);
  blob.set(body, header.length);
  const digest = await crypto.subtle.digest('SHA-1', blob);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** A bookmark or _order.json file in one of the synced folders: the only files a mirror may lose. */
function isMirrorBookmarkFile(path, basePath, bitwardenBackupPath) {
  return path.endsWith('.json')
    && SYNC_ROLES.some((role) => path.startsWith(`${basePath}/${role}/`))
    && !isGeneratedOrSettingsPath(path, bitwardenBackupPath);
}

/** Path → blob SHA of the mirror's branch under basePath; empty for a repository without commits. */
async function readMirrorTree(api, basePath) {
  let head;
  try {
    head = await api.getLatestCommitSha();
  } catch (err) {
    if (err instanceof GitHubError && (err.statusCode === 404 || err.statusCode === 409)) {
      return { head: null, shaMap: {} };
    }
    throw err;
  }
  return { head, shaMap: await fetchRemoteShaMap(api, basePath, head) };
}

/** Generated and settings files the mirror asks for; callers pass the bookmark payload only. */
async function buildMirrorExtras(profileId, mirror, fileMap, basePath) {
  const extras = {};
  if (!mirror.pushGenerated && !mirror.pushSettings) return extras;
  const settings = await getSettingsForProfile(profileId);
  if (mirror.pushGenerated) {
    addGeneratedFiles(extras, fileMap, basePath, settings, 'notOff');
  }
  if (mirror.pushSettings) {
    const encrypted = await buildEncryptedSettings(settings);
    if (encrypted) extras[`${basePath}/${encrypted.filename}`] = encrypted.content;
  }
  return extras;
}

/**
 * Changes that turn the mirror's tree into the primary's bookmarks. Files outside the synced
 * folders, generated files, settings and backups are never deleted.
 * @returns {Promise<Object<string, string|null>>}
 */
async function diffAgainstMirror(shaMap, files, basePath, bitwardenBackupPath) {
  const stale = Object.keys(shaMap).filter(
    (path) => !(path in files) && isMirrorBookmarkFile(path, basePath, bitwardenBackupPath)
  );
  if (!Object.keys(files).some(isBookmarkPayloadPath) && stale.some(isBookmarkPayloadPath)) {
    throw new Error('Mirror push skipped: the source has no bookmarks, the mirror was left unchanged');
  }
  const changes = Object.fromEntries(stale.map((path) => [path, null]));
  for (const [path, content] of Object.entries(files)) {
    if (shaMap[path] !== await gitBlobSha(content)) changes[path] = content;
  }
  return changes;
}

/**
 * Push bookmark files to all configured mirror remotes for a profile.
 * @param {string} profileId
 * @param {Object<string, string>} fileMap - bookmark payload (same as primary commit)
 * @param {string} primaryCommitSha
 * @param {string} commitMessage
 */
export async function pushToMirrors(profileId, fileMap, primaryCommitSha, commitMessage) {
  const profiles = await getProfiles();
  const profile = profiles[profileId];
  if (!profile) return;

  const mirrors = Array.isArray(profile.mirrors) ? profile.mirrors : [];
  if (mirrors.length === 0) return;

  const state = await getSyncState(profileId);
  const mirrorState = { ...(state.mirrors || {}) };

  for (const mirror of mirrors) {
    if (!mirror?.id || mirror.paused) continue;

    const prev = mirrorState[mirror.id] || {};
    if (prev.lastPushedCommitSha && prev.lastPushedCommitSha === primaryCommitSha) {
      continue;
    }
    if (prev.lastError && prev.lastPushTime) {
      const last = new Date(prev.lastPushTime).getTime();
      if (Date.now() - last < MIRROR_BACKOFF_MS) {
        continue;
      }
    }

    const token = await getProfileToken(profileId, mirror.id);
    if (!token || !mirror.owner || !mirror.repo) {
      mirrorState[mirror.id] = {
        ...prev,
        lastError: 'Mirror not configured (token, owner, or repo missing)',
        lastPushTime: new Date().toISOString(),
      };
      continue;
    }

    try {
      const provider = mirror.gitProvider || 'github';
      const caps = getProviderCaps(provider);
      const serverUrl = mirror.serverUrl || caps.defaultServerUrl || '';
      if (needsRuntimeHostPermission(provider, serverUrl)) {
        const normalized = normalizeServerUrl(serverUrl);
        if (!normalized) {
          throw new Error('Server URL required for mirror destination');
        }
        const perm = await ensureHostPermissionForServerUrl(normalized);
        if (!perm.granted) {
          throw new Error('Host permission denied for mirror server URL');
        }
      }

      const api = createGitProvider({
        provider,
        token,
        owner: mirror.owner,
        repo: mirror.repo,
        branch: mirror.branch || 'main',
        serverUrl,
      });

      const basePath = (profile.filePath || 'bookmarks').replace(/\/+$/, '');
      const backupPath = profile.bitwardenBackupPath || 'backups/bitwarden';
      const files = {
        ...filterFileMapForMirror(fileMap, mirror, backupPath),
        ...(await buildMirrorExtras(profileId, mirror, fileMap, basePath)),
      };
      const { head, shaMap } = await readMirrorTree(api, basePath);
      const fileChanges = await diffAgainstMirror(shaMap, files, basePath, backupPath);

      const commitSha = Object.keys(fileChanges).length === 0
        ? head
        : await commitBookmarkChanges(api, `[mirror] ${commitMessage}`, fileChanges);

      mirrorState[mirror.id] = {
        lastPushedCommitSha: primaryCommitSha,
        lastMirrorCommitSha: commitSha || null,
        lastPushTime: new Date().toISOString(),
        lastError: null,
      };
    } catch (err) {
      mirrorState[mirror.id] = {
        ...prev,
        lastError: err instanceof Error ? err.message : String(err),
        lastPushTime: new Date().toISOString(),
      };
      console.warn(`[GitSyncMarks] Mirror push failed (${mirror.id}):`, err);
    }
  }

  await setSyncState(profileId, { mirrors: mirrorState });
}

/**
 * Test mirror connection.
 * @param {string} profileId
 * @param {object} mirror
 * @returns {Promise<{ ok: boolean, message: string }>}
 */
export async function testMirrorConnection(profileId, mirror, tokenOverride = null) {
  let token = tokenOverride;
  if (!token) {
    const stored = (await getProfiles())[profileId]?.mirrors?.find((m) => m.id === mirror.id);
    if (stored && tokenServerKey(stored) !== tokenServerKey(mirror)) {
      return { ok: false, message: getMessage('options_mirrorTokenForServer') };
    }
    token = await getProfileToken(profileId, mirror.id);
  }
  if (!token) {
    return { ok: false, message: 'Token required' };
  }
  if (!mirror.owner || !mirror.repo) {
    return { ok: false, message: 'Owner and repository required' };
  }
  const provider = mirror.gitProvider || 'github';
  const caps = getProviderCaps(provider);
  const serverUrl = mirror.serverUrl || caps.defaultServerUrl || '';
  if (caps.requireServerUrl && !serverUrl) {
    return { ok: false, message: 'Server URL required for this provider' };
  }
  if (needsRuntimeHostPermission(provider, serverUrl)) {
    const normalized = normalizeServerUrl(serverUrl);
    if (!normalized) {
      return { ok: false, message: 'Server URL required for mirror destination' };
    }
    const perm = await ensureHostPermissionForServerUrl(normalized);
    if (!perm.granted) {
      return { ok: false, message: 'Host permission denied for mirror server URL' };
    }
  }
  try {
    const api = createGitProvider({
      provider,
      token,
      owner: mirror.owner,
      repo: mirror.repo,
      branch: mirror.branch || 'main',
      serverUrl,
    });
    const access = await api.validateToken();
    if (!access?.valid) {
      return { ok: false, message: 'Invalid token' };
    }
    if (!(await api.checkRepo())) {
      return { ok: false, message: `Repository ${mirror.owner}/${mirror.repo} not found or not accessible` };
    }
    return { ok: true, message: 'OK' };
  } catch (err) {
    const msg = err instanceof GitHubError || err instanceof Error ? err.message : String(err);
    return { ok: false, message: msg };
  }
}
