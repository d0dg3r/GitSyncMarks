/**
 * Gitea / Forgejo REST API adapter.
 * Uses GitHub-compatible git data APIs for reads and writes; Contents API is the write fallback.
 */

import { getMessage } from '../i18n.js';
import { log as debugLog } from '../debug-log.js';
import { chunkAtomicCommitShaTreeBatches } from '../github-tree-batch.js';
import { GitHubAPI, GitHubError, remoteMovedError } from './github-api.js';
import {
  GIT_PROVIDERS,
  getProviderCaps,
  resolveApiBase,
  resolveEffectiveServerUrl,
  resolveWebBaseUrl,
} from '../git-provider-common.js';

const RATE_LIMIT_MAX_RETRIES = 2;
const RATE_LIMIT_MAX_WAIT_MS = 8000;
const TREE_PAGE_SIZE = 1000;

/** Retry-After in ms when the server gives a short wait (CORS needs it exposed), else 0. */
function retryAfterMs(response) {
  const seconds = Number(response.headers.get('Retry-After'));
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0;
}

/** @param {number} ms */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Encode a string to base64 (handles Unicode).
 * @param {string} str
 * @returns {string}
 */
function encodeBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function decodeBase64Content(base64) {
  const cleaned = String(base64 || '').replace(/\n/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/** @param {Record<string, unknown>|null|undefined} meta */
function pickSha(meta) {
  if (!meta || typeof meta !== 'object') return '';
  const obj = /** @type {{ sha?: string, id?: string, SHA?: string }} */ (meta);
  return obj.sha || obj.id || obj.SHA || '';
}

/** @param {Record<string, unknown>|null|undefined} data */
function pickTreeShaFromCommitPayload(data) {
  if (!data || typeof data !== 'object') return '';
  const obj = /** @type {{ tree?: unknown, commit?: { tree?: unknown }, tree_sha?: string }} */ (data);
  const direct =
    pickSha(/** @type {Record<string, unknown>|null|undefined} */ (obj.tree)) ||
    pickSha(/** @type {Record<string, unknown>|null|undefined} */ (obj.commit?.tree)) ||
    (typeof obj.tree_sha === 'string' ? obj.tree_sha : '');
  if (direct) return direct;

  const treeMeta = obj.commit?.tree ?? obj.tree;
  if (treeMeta && typeof treeMeta === 'object') {
    const url = /** @type {{ url?: string }} */ (treeMeta).url;
    const fromUrl = extractShaFromGitTreeUrl(url);
    if (fromUrl) return fromUrl;
  }
  return '';
}

/** @param {string|undefined|null} url */
function extractShaFromGitTreeUrl(url) {
  if (typeof url !== 'string') return '';
  const match = url.match(/\/git\/trees\/([0-9a-f]{7,64})/i);
  return match ? match[1] : '';
}

/** Max parallel POST /git/blobs during Gitea-family atomic commits. */
const GITEA_BLOB_CREATE_CONCURRENCY = 5;

/** HTTP statuses that trigger Contents-API fallback after git-data write failure. */
const GITEA_WRITE_FALLBACK_STATUSES = new Set([401, 404, 405, 422, 501]);

/**
 * @param {unknown} err
 * @returns {boolean}
 */
function shouldFallbackContentsWrite(err) {
  const isModifiedConflict = /modified in the meantime/i.test(String(/** @type {{ message?: string }} */ (err)?.message || ''));
  return (
    err instanceof GitHubError &&
    (GITEA_WRITE_FALLBACK_STATUSES.has(err.statusCode) || isModifiedConflict)
  );
}

/**
 * @param {unknown} err
 * @param {number} fileCount
 */
function warnGiteaContentsWriteFallback(err, fileCount) {
  const detail =
    err instanceof GitHubError
      ? `HTTP ${err.statusCode}: ${err.message}`
      : String(/** @type {{ message?: string }} */ (err)?.message || err);
  console.warn(
    `[GitSyncMarks] Gitea git-data write failed (${detail}); ` +
      `using Contents API fallback for ${fileCount} file(s) — one commit per file. ` +
      'Reload the extension after updates if you expected a single commit.'
  );
  debugLog(
    `[gitea-write] git-data failed (${detail}); Contents API fallback, ${fileCount} file(s)`
  ).catch(() => {});
}

export { pickSha, pickTreeShaFromCommitPayload, extractShaFromGitTreeUrl };

export class GiteaAPI extends GitHubAPI {
  /**
   * @param {import('../git-provider.js').GitProviderOptions} options
   */
  constructor(options) {
    super(options);
    this.providerId = options.provider || GIT_PROVIDERS.GITEA;
    if (!this.serverUrl) {
      const caps = getProviderCaps(this.providerId);
      this.serverUrl = caps.defaultServerUrl || '';
    }
  }

  /** @returns {string} */
  _apiBase() {
    return resolveApiBase(this.providerId, this.serverUrl);
  }

  /** @returns {string} */
  webBaseUrl() {
    return resolveWebBaseUrl(this.providerId, this.serverUrl);
  }

  /** @returns {string} */
  effectiveServerUrl() {
    return resolveEffectiveServerUrl(this.providerId, this.serverUrl);
  }

  _headers() {
    return {
      Authorization: `token ${this.token}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
  }

  /**
   * Gitea/Codeberg: do not throw on 401/403 here — callers inspect response.ok.
   * Scoped tokens (e.g. read:repository without read:user) return 403 on /user
   * but still work for repo endpoints (Codeberg, Gitea ≥1.22).
   * @param {string} url
   * @param {RequestInit} [options]
   * @returns {Promise<Response>}
   */
  async _fetch(url, options = {}, _attempt = 0) {
    let response;
    try {
      response = await fetch(url, {
        ...options,
        cache: 'no-store',
        headers: {
          ...this._headers(),
          ...(options.headers || {}),
        },
      });
    } catch (err) {
      throw new GitHubError(getMessage('api_networkError'), 0, err instanceof Error ? err : null);
    }
    // Short Retry-After: wait and retry once or twice. Longer waits return the 429 to the caller.
    if (response.status === 429) {
      const waitMs = retryAfterMs(response);
      if (_attempt < RATE_LIMIT_MAX_RETRIES && waitMs <= RATE_LIMIT_MAX_WAIT_MS && waitMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        return this._fetch(url, options, _attempt + 1);
      }
    }
    return response;
  }

  /**
   * Validate token via /user. Gitea does not expose GitHub-style OAuth scopes.
   * @returns {Promise<{valid: boolean, username: string|null, scopes: string[], ambiguous?: boolean}>}
   */
  async validateToken() {
    try {
      const response = await this._fetch(`${this._apiBase()}/user`);
      if (!response.ok) {
        if (response.status === 401) {
          return { valid: false, username: null, scopes: [] };
        }
        // read:repository-only tokens (common on Codeberg) cannot call GET /user.
        if (response.status === 403) {
          return { valid: true, username: null, scopes: [], ambiguous: true };
        }
        return { valid: false, username: null, scopes: [] };
      }
      const data = await response.json();
      return {
        valid: true,
        username: data.login || data.username || null,
        scopes: [],
        ambiguous: true,
      };
    } catch (err) {
      // Only 401 says the token is wrong. A rate limit or a lost connection is reported as such.
      if (err?.statusCode !== 401) throw err;
      return { valid: false, username: null, scopes: [] };
    }
  }

  /**
   * @returns {Promise<boolean>}
   */
  async _isEmptyRepo() {
    try {
      await this.getLatestCommitSha();
      return false;
    } catch (err) {
      if (err instanceof GitHubError && (err.statusCode === 404 || err.statusCode === 409)) {
        return true;
      }
      throw err;
    }
  }

  /**
   * Encode a repository content path for use in URL segments.
   * @param {string} path
   * @returns {string}
   */
  _encodeContentPath(path) {
    return path.split('/').map((segment) => encodeURIComponent(segment)).join('/');
  }

  /**
   * Get a file from the repository (path segments URL-encoded for Gitea).
   * @param {string} path
   * @returns {Promise<{content: string, sha: string}|null>}
   */
  async getFile(path) {
    const url = `${this._apiBase()}/repos/${this.owner}/${this.repo}/contents/${this._encodeContentPath(path)}?ref=${encodeURIComponent(this.branch)}`;
    const response = await this._fetch(url);

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      throw new GitHubError(getMessage('api_errorReading', [response.status]), response.status);
    }

    const data = await response.json();
    return {
      content: decodeBase64Content(data.content),
      sha: pickSha(data),
    };
  }

  /**
   * @returns {Promise<string>}
   */
  async getLatestCommitSha() {
    const refUrl = `${this._apiBase()}/repos/${this.owner}/${this.repo}/git/ref/heads/${encodeURIComponent(this.branch)}`;
    const refResponse = await this._fetch(refUrl);
    if (refResponse.ok) {
      const refData = await refResponse.json();
      const sha = pickSha(refData.object) || pickSha(refData);
      if (sha) return sha;
    }

    const branchUrl = `${this._apiBase()}/repos/${this.owner}/${this.repo}/branches/${encodeURIComponent(this.branch)}`;
    const branchResponse = await this._fetch(branchUrl);
    if (!branchResponse.ok) {
      throw new GitHubError(getMessage('api_branchNotFound', [this.branch]), branchResponse.status);
    }
    const branchData = await branchResponse.json();
    const sha = pickSha(branchData.commit);
    if (!sha) {
      throw new GitHubError(getMessage('api_branchNotFound', [this.branch]), 404);
    }
    return sha;
  }

  /**
   * @param {string} url
   * @returns {Promise<Record<string, unknown>|null>}
   */
  async _fetchJsonOk(url) {
    const response = await this._fetch(url);
    if (!response.ok) return null;
    return response.json();
  }

  /**
   * Read a recursive tree listing, following Gitea's pages (server maximum, default 1000 entries).
   * `truncated` stays true when paging did not yield the whole tree.
   * @param {string} ref
   * @param {{ firstPageOnly?: boolean }} [options]
   * @returns {Promise<{ data: object|null, status: number }>} data is null when the first page fails
   */
  async _fetchRecursiveTree(ref, { firstPageOnly = false } = {}) {
    const url = `${this._apiBase()}/repos/${this.owner}/${this.repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`;
    const byPath = new Map();
    let treeSha = '';
    let truncated = false;

    for (let page = 1; ; page++) {
      const response = await this._fetch(`${url}&page=${page}&per_page=${TREE_PAGE_SIZE}`);
      const data = response.ok ? await response.json() : null;
      if (!data || !Array.isArray(data.tree)) {
        if (page === 1) return { data: null, status: response.status };
        truncated = true;
        break;
      }
      const before = byPath.size;
      for (const entry of data.tree) byPath.set(entry.path, entry);
      treeSha = treeSha || pickSha(data) || '';
      truncated = data.truncated === true;
      // A page without anything new means the server ignores paging; all entries read but still
      // truncated means it caps the listing itself.
      if (page > 1 && byPath.size === before) truncated = true;
      if (firstPageOnly || !truncated || byPath.size === before || byPath.size >= data.total_count) break;
    }
    return { data: { treeSha, tree: [...byPath.values()], truncated }, status: 200 };
  }

  /**
   * Fetch a recursive tree listing for a commit (or branch ref).
   * Gitea resolves commit SHAs and branch names via GET /git/trees/{ref}?recursive=1.
   * The branch is only used in place of the requested ref when both are the same commit.
   * @param {string} commitSha
   * @param {{ firstPageOnly?: boolean }} [options]
   * @returns {Promise<{ treeSha: string, tree: Array<{path: string, type: string, sha: string}>, truncated: boolean }|null>}
   */
  async getRecursiveTreeForCommit(commitSha, options = {}) {
    const first = await this._fetchRecursiveTree(commitSha, options);
    if (first.data) return first.data;

    if (!(await this._isBranchHead(commitSha))) {
      throw new GitHubError(getMessage('api_errorReading', [first.status]), first.status);
    }
    for (const ref of [this.branch, `refs/heads/${this.branch}`]) {
      const { data } = await this._fetchRecursiveTree(ref, options);
      if (data) return data;
    }
    return null;
  }

  /**
   * Whether a ref stands for the current state of the configured branch.
   * @param {string} ref
   * @returns {Promise<boolean>}
   */
  async _isBranchHead(ref) {
    if (!ref || ref === this.branch || ref === `refs/heads/${this.branch}`) return true;
    try {
      return (await this.getLatestCommitSha()) === ref;
    } catch {
      return false;
    }
  }

  /**
   * @param {string} treeSha
   * @returns {Promise<{tree: Array<{path: string, type: string, sha: string}>, truncated: boolean}>}
   */
  async getTree(treeSha) {
    const { data, status } = await this._fetchRecursiveTree(treeSha);
    if (!data) throw new GitHubError(`Failed to get tree ${treeSha}`, status);
    return { tree: data.tree, truncated: data.truncated };
  }

  /**
   * @param {string} shaOrRef
   * @returns {Promise<string>}
   */
  async _treeShaFromGitTreesEndpoint(shaOrRef) {
    const encoded = encodeURIComponent(shaOrRef);
    const data = await this._fetchJsonOk(
      `${this._apiBase()}/repos/${this.owner}/${this.repo}/git/trees/${encoded}?recursive=0`
    );
    return data ? pickSha(data) : '';
  }

  /**
   * Resolve a commit's tree SHA using several Gitea/Forgejo API shapes.
   * @param {string} commitSha
   * @returns {Promise<string>}
   */
  async getCommitTreeSha(commitSha) {
    if (this._lastCommit?.commitSha === commitSha && this._lastCommit?.treeSha) {
      return this._lastCommit.treeSha;
    }

    // Only the SHA is needed here; a failure leaves the commit endpoints below to answer.
    let recursive = null;
    try {
      recursive = await this.getRecursiveTreeForCommit(commitSha, { firstPageOnly: true });
    } catch (err) {
      if (!(err instanceof GitHubError)) throw err;
    }
    if (recursive?.treeSha) return recursive.treeSha;

    const gitCommit = await this._fetchJsonOk(
      `${this._apiBase()}/repos/${this.owner}/${this.repo}/git/commits/${commitSha}`
    );
    if (gitCommit) {
      const fromGitCommit = pickTreeShaFromCommitPayload(gitCommit);
      if (fromGitCommit) return fromGitCommit;
    }

    const repoCommit = await this._fetchJsonOk(
      `${this._apiBase()}/repos/${this.owner}/${this.repo}/commits/${commitSha}`
    );
    if (repoCommit) {
      const fromRepoCommit = pickTreeShaFromCommitPayload(repoCommit);
      if (fromRepoCommit) return fromRepoCommit;
    }

    const commitList = await this._fetchJsonOk(
      `${this._apiBase()}/repos/${this.owner}/${this.repo}/commits?sha=${encodeURIComponent(commitSha)}&limit=1`
    );
    if (Array.isArray(commitList) && commitList[0]) {
      const fromList = pickTreeShaFromCommitPayload(commitList[0]);
      if (fromList) return fromList;
    }

    const fromCommitTree = await this._treeShaFromGitTreesEndpoint(commitSha);
    if (fromCommitTree) return fromCommitTree;

    try {
      const headSha = await this.getLatestCommitSha();
      if (headSha === commitSha) {
        const fromBranch = await this._treeShaFromGitTreesEndpoint(this.branch);
        if (fromBranch) return fromBranch;
      }
    } catch {
      /* branch lookup optional */
    }

    if (recursive?.tree?.length) {
      const fromBranch = await this._treeShaFromGitTreesEndpoint(this.branch);
      if (fromBranch) return fromBranch;
    }

    throw new GitHubError(`Commit ${commitSha} has no tree SHA`, 422);
  }

  /**
   * @param {string} commitSha
   * @returns {Promise<{sha: string, treeSha: string}>}
   */
  async getCommit(commitSha) {
    // Legacy callers only — remote reads use fetchFileMapViaContents / buildRemoteMaps.
    const data = await this._fetchJsonOk(
      `${this._apiBase()}/repos/${this.owner}/${this.repo}/git/commits/${commitSha}`
    );
    const sha = (data && pickSha(data)) || commitSha;
    const treeSha = pickTreeShaFromCommitPayload(data || {}) || '';
    if (treeSha) return { sha, treeSha };
    try {
      const resolved = await this.getCommitTreeSha(commitSha);
      return { sha, treeSha: resolved };
    } catch {
      return { sha, treeSha: '' };
    }
  }

  /**
   * Create or update a single file via Gitea Contents API (POST create, PUT update).
   * @param {string} path
   * @param {string} content
   * @param {string} message
   * @param {string|null} [sha]
   * @returns {Promise<{sha: string, commitSha: string, treeSha: string|null}>}
   */
  async createOrUpdateFile(path, content, message, sha = null) {
    const url = `${this._apiBase()}/repos/${this.owner}/${this.repo}/contents/${this._encodeContentPath(path)}`;
    const body = {
      message,
      content: encodeBase64(content),
      branch: this.branch,
    };
    if (sha) {
      body.sha = sha;
    }
    const method = sha ? 'PUT' : 'POST';
    const response = await this._fetch(url, {
      method,
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new GitHubError(
        getMessage('api_errorWriting', [errorData.message || response.status]),
        response.status
      );
    }
    const data = await response.json();
    const commitSha = pickSha(data.commit) || data.commit_sha || '';
    const contentSha = data.content?.sha ? pickSha(data.content) : pickSha(data);
    const treeSha = pickTreeShaFromCommitPayload(data) || null;
    if (!commitSha) {
      throw new GitHubError(
        getMessage('api_errorWriting', ['missing commit SHA in response']),
        422
      );
    }
    this._lastCommit = { commitSha, treeSha };
    return {
      sha: contentSha,
      commitSha,
      treeSha,
    };
  }

  /**
   * Build path → blob SHA map from the latest remote tree.
   * @returns {Promise<{ pathToSha: Record<string, string>, latestCommitSha: string|null }>}
   */
  async _getPathShaMap() {
    try {
      const latestCommitSha = await this.getLatestCommitSha();
      const recursive = await this.getRecursiveTreeForCommit(latestCommitSha);
      if (recursive?.tree?.length) {
        const pathToSha = {};
        for (const entry of recursive.tree) {
          if (entry.type === 'blob' && entry.path) {
            pathToSha[entry.path] = entry.sha;
          }
        }
        return { pathToSha, latestCommitSha };
      }
      // Tree metadata unavailable — per-file SHA resolved via Contents API during commit.
      return { pathToSha: {}, latestCommitSha };
    } catch (err) {
      if (err instanceof GitHubError && (err.statusCode === 404 || err.statusCode === 409)) {
        return { pathToSha: {}, latestCommitSha: null };
      }
      throw err;
    }
  }

  /**
   * Commit file changes: try git data (batched blobs + layered trees, one commit), then Contents API fallback.
   *
   * @param {string} message
   * @param {Object<string, string|null>} fileChanges
   * @param {(current: number) => void} [onProgress]
   * @param {{ expectedParentSha?: string }} [options] - Refuse to commit when the branch has moved
   * @returns {Promise<string>}
   */
  async atomicCommit(message, fileChanges, onProgress, options = {}) {
    const entries = Object.entries(fileChanges);
    if (entries.length === 0) {
      try {
        return await this.getLatestCommitSha();
      } catch {
        return null;
      }
    }

    const total = entries.length;
    onProgress?.(0);
    try {
      const sha = await this._atomicCommitViaGitData(message, fileChanges, onProgress, total, options);
      onProgress?.(total);
      return sha;
    } catch (err) {
      if (err?.remoteMoved || !shouldFallbackContentsWrite(err)) throw err;
      if (options.expectedParentSha && (await this.getLatestCommitSha()) !== options.expectedParentSha) {
        throw remoteMovedError();
      }
      warnGiteaContentsWriteFallback(err, total);
      const { pathToSha } = await this._isEmptyRepo()
        ? { pathToSha: {} }
        : await this._getPathShaMap();
      return this._atomicCommitSequential(message, fileChanges, pathToSha, onProgress);
    }
  }

  /**
   * Single-commit write via POST /git/blobs + layered POST /git/trees (SHA refs, no inline content).
   * @param {string} message
   * @param {Object<string, string|null>} fileChanges
   * @param {(current: number) => void} [onProgress]
   * @param {number} total
   * @param {{ expectedParentSha?: string }} [options]
   * @returns {Promise<string>}
   */
  async _atomicCommitViaGitData(message, fileChanges, onProgress, total, options = {}) {
    const commitOnExistingBranch = async (baseTreeSha, parentSha, batches) => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const newTreeSha = await this.buildLayeredTree(baseTreeSha, batches);
        const newCommitSha = await this.createCommit(message, newTreeSha, parentSha);
        try {
          await this.updateRef(newCommitSha);
          this._lastCommit = { commitSha: newCommitSha, treeSha: newTreeSha };
          return newCommitSha;
        } catch (err) {
          const isRefUpdateConflict =
            err instanceof GitHubError &&
            (err.statusCode === 409 || err.statusCode === 422);
          const hasFastForwardHint =
            /fast.?forward|non-fast-forward|ref.*update/i.test(err.message) ||
            err.message?.includes('fast forward');
          const isNonFastForward =
            isRefUpdateConflict && (err.statusCode === 409 || hasFastForwardHint);

          if (!isNonFastForward || attempt >= 2) throw err;
          if (options.expectedParentSha) throw remoteMovedError();

          const freshCommit = await this.getCommit(await this.getLatestCommitSha());
          baseTreeSha = freshCommit.treeSha;
          parentSha = freshCommit.sha;
        }
      }
      throw new GitHubError('Failed to update ref after retries', 409);
    };

    let currentCommitSha = null;
    let currentTreeSha = null;
    let isEmptyRepo = false;

    try {
      currentCommitSha = await this.getLatestCommitSha();
      const commit = await this.getCommit(currentCommitSha);
      currentTreeSha = commit.treeSha;
    } catch (err) {
      if (err instanceof GitHubError && (err.statusCode === 404 || err.statusCode === 409)) {
        isEmptyRepo = true;
      } else {
        throw err;
      }
    }

    if (options.expectedParentSha && currentCommitSha !== options.expectedParentSha) {
      throw remoteMovedError();
    }

    const deletions = [];
    /** @type {Array<{ path: string, content: string }>} */
    const uploads = [];

    for (const [path, content] of Object.entries(fileChanges)) {
      if (content === null) {
        if (!isEmptyRepo) deletions.push(path);
      } else {
        uploads.push({ path, content });
      }
    }

    if (deletions.length === 0 && uploads.length === 0) {
      return currentCommitSha;
    }

    /** @type {Array<{ path: string, sha: string }>} */
    const uploadsWithSha = [];
    let blobsDone = 0;
    for (let i = 0; i < uploads.length; i += GITEA_BLOB_CREATE_CONCURRENCY) {
      const chunk = uploads.slice(i, i + GITEA_BLOB_CREATE_CONCURRENCY);
      const chunkResults = await Promise.all(
        chunk.map(async ({ path, content }) => {
          const sha = await this.createBlob(content);
          return { path, sha };
        })
      );
      uploadsWithSha.push(...chunkResults);
      blobsDone += chunk.length;
      onProgress?.(Math.min(blobsDone, total));
    }

    const batches = chunkAtomicCommitShaTreeBatches(deletions, uploadsWithSha);

    if (isEmptyRepo) {
      let lastEmptyErr = null;
      for (let attempt = 0; attempt < 6; attempt++) {
        try {
          const newTreeSha = await this.buildLayeredTree(null, batches);
          const newCommitSha = await this.createCommit(message, newTreeSha, null);
          try {
            await this.createRef(newCommitSha);
            this._lastCommit = { commitSha: newCommitSha, treeSha: newTreeSha };
            return newCommitSha;
          } catch (err) {
            const isRefCreateConflict =
              err instanceof GitHubError &&
              (err.statusCode === 409 || err.statusCode === 422);
            if (!isRefCreateConflict) throw err;

            try {
              const latestSha = await this.getLatestCommitSha();
              const freshCommit = await this.getCommit(latestSha);
              return await commitOnExistingBranch(freshCommit.treeSha, freshCommit.sha, batches);
            } catch (readErr) {
              const branchStillUnavailable =
                readErr instanceof GitHubError &&
                (readErr.statusCode === 404 || readErr.statusCode === 409);
              if (!branchStillUnavailable) throw err;
              lastEmptyErr = err;
            }
          }
        } catch (err) {
          const isEmptyConflict =
            err instanceof GitHubError &&
            (err.statusCode === 409 || err.statusCode === 422);
          if (!isEmptyConflict) throw err;
          lastEmptyErr = err;
        }
        if (attempt < 5) await sleep(500 * (attempt + 1));
      }
      throw lastEmptyErr instanceof GitHubError
        ? new GitHubError(getMessage('api_emptyRepoInitFailed'), 409, lastEmptyErr)
        : new GitHubError(getMessage('api_emptyRepoInitFailed'), 409);
    }

    return commitOnExistingBranch(currentTreeSha, currentCommitSha, batches);
  }

  /**
   * Resolve the Contents-API SHA for an existing path (prefer live file metadata over tree map).
   * @param {string} path
   * @param {Record<string, string>} pathToSha
   * @returns {Promise<string|null>}
   */
  async _resolveContentSha(path, pathToSha) {
    try {
      const existing = await this.getFile(path);
      if (existing?.sha) return existing.sha;
    } catch {
      /* fall back to tree map */
    }
    return pathToSha[path] || null;
  }

  /** @param {string} message @param {Object<string, string|null>} fileChanges @param {Record<string, string>} pathToSha @param {(current: number) => void} [onProgress] @returns {Promise<string>} */
  async _atomicCommitSequential(message, fileChanges, pathToSha, onProgress) {
    let lastCommitSha = null;
    const entries = Object.entries(fileChanges).sort(([a], [b]) => a.localeCompare(b));
    const total = entries.length;
    let current = 0;
    onProgress?.(0);
    for (const [path, content] of entries) {
      if (content === null) {
        const sha = await this._resolveContentSha(path, pathToSha);
        if (!sha) continue;
        const url = `${this._apiBase()}/repos/${this.owner}/${this.repo}/contents/${this._encodeContentPath(path)}`;
        const response = await this._fetch(url, {
          method: 'DELETE',
          body: JSON.stringify({
            message,
            branch: this.branch,
            sha,
          }),
        });
        if (!response.ok) {
          const err = await response.json().catch(() => ({}));
          throw new GitHubError(err.message || `Failed to delete ${path}`, response.status);
        }
        const data = await response.json();
        const deleteCommitSha = pickSha(data?.commit);
        if (deleteCommitSha) {
          lastCommitSha = deleteCommitSha;
          this._lastCommit = {
            commitSha: deleteCommitSha,
            treeSha: pickTreeShaFromCommitPayload(data) || null,
          };
        }
        delete pathToSha[path];
        current += 1;
        onProgress?.(current);
        continue;
      }

      const existingSha = await this._resolveContentSha(path, pathToSha);
      const result = await this.createOrUpdateFile(path, content, message, existingSha);
      lastCommitSha = result.commitSha;
      pathToSha[path] = result.sha;
      current += 1;
      onProgress?.(current);
    }
    if (!lastCommitSha) {
      lastCommitSha = await this.getLatestCommitSha();
    }
    return lastCommitSha;
  }

  /**
   * List contents entries at a path for a specific ref (commit SHA or branch).
   * @param {string} path
   * @param {string} ref
   * @returns {Promise<Array<{ path: string, type: string, sha?: string, content?: string }>>}
   */
  async _listContentsEntries(path, ref) {
    const suffix = path ? `/${this._encodeContentPath(path)}` : '';
    const url = `${this._apiBase()}/repos/${this.owner}/${this.repo}/contents${suffix}?ref=${encodeURIComponent(ref || this.branch)}`;
    const response = await this._fetch(url);
    if (response.status === 404) return [];
    if (!response.ok) {
      throw new GitHubError(getMessage('api_errorReading', [response.status]), response.status);
    }
    const data = await response.json();
    return Array.isArray(data) ? data : [data];
  }

  /**
   * @param {string} path
   * @param {string} ref
   * @returns {Promise<{ content: string, sha: string }|null>}
   */
  async _getFileAtRef(path, ref) {
    const url = `${this._apiBase()}/repos/${this.owner}/${this.repo}/contents/${this._encodeContentPath(path)}?ref=${encodeURIComponent(ref || this.branch)}`;
    const response = await this._fetch(url);
    if (response.status === 404) return null;
    if (!response.ok) {
      throw new GitHubError(getMessage('api_errorReading', [response.status]), response.status);
    }
    const data = await response.json();
    if (Array.isArray(data) || !data) return null;
    return {
      content: decodeBase64Content(data.content),
      sha: pickSha(data),
    };
  }

  /**
   * @param {string} dirPath
   * @param {string} ref
   * @param {Record<string, string>} shaMap
   * @param {Record<string, string>} fileMap
   */
  async _walkContentsForFileMap(dirPath, ref, shaMap, fileMap) {
    const entries = await this._listContentsEntries(dirPath, ref);
    for (const entry of entries) {
      const path = String(entry.path || '');
      if (!path) continue;
      const type = String(entry.type || '');
      if (type === 'file') {
        let content = '';
        let sha = pickSha(entry);
        if (typeof entry.content === 'string' && entry.content) {
          content = decodeBase64Content(entry.content);
        } else {
          const file = await this._getFileAtRef(path, ref);
          if (!file) continue;
          content = file.content;
          sha = file.sha || sha;
        }
        if (sha) shaMap[path] = sha;
        fileMap[path] = content;
      } else if (type === 'dir') {
        await this._walkContentsForFileMap(path, ref, shaMap, fileMap);
      }
    }
  }

  /**
   * Ref candidates for Contents API reads (commit SHA first, then branch refs).
   * @param {string} ref
   * @returns {string[]}
   */
  _resolveContentsRefs(ref) {
    const primary = String(ref || this.branch || 'main').trim();
    const refs = [primary];
    if (this.branch && primary !== this.branch) {
      refs.push(this.branch);
    }
    const branchRef = `refs/heads/${this.branch || 'main'}`;
    if (!refs.includes(branchRef)) {
      refs.push(branchRef);
    }
    return [...new Set(refs.filter(Boolean))];
  }

  /**
   * @param {string} basePath
   * @param {string} ref
   * @returns {Promise<{ shaMap: Record<string, string>, fileMap: Record<string, string> }>}
   */
  async _fetchFileMapViaContentsAtRef(basePath, ref) {
    const base = basePath.replace(/\/+$/, '');
    const shaMap = {};
    const fileMap = {};
    await this._walkContentsForFileMap(base, ref, shaMap, fileMap);
    return { shaMap, fileMap };
  }

  /**
   * Fetch bookmark files via Contents API when git/trees metadata is unavailable.
   * Tries commit SHA, branch name, and refs/heads/{branch}.
   * @param {string} basePath
   * @param {string} ref
   * @returns {Promise<{ shaMap: Record<string, string>, fileMap: Record<string, string> }>}
   */
  async fetchFileMapViaContents(basePath, ref) {
    // Branch refs may only stand in for the requested commit when it is the branch head.
    const isHead = await this._isBranchHead(ref);
    const refs = isHead ? this._resolveContentsRefs(ref) : [ref];
    let lastErr = null;

    for (const candidate of refs) {
      try {
        const result = await this._fetchFileMapViaContentsAtRef(basePath, candidate);
        if (Object.keys(result.fileMap).length > 0 || Object.keys(result.shaMap).length > 0) {
          return result;
        }
      } catch (err) {
        lastErr = err instanceof Error ? err : new Error(String(err));
      }
    }

    if (lastErr) {
      throw lastErr instanceof GitHubError
        ? lastErr
        : new GitHubError(lastErr.message, 422);
    }
    // Contents answers 404 both for a missing folder and for an unknown ref.
    if (!isHead && (await this._listContentsEntries('', ref)).length === 0) {
      throw new GitHubError(getMessage('api_errorReading', [404]), 404);
    }
    return { shaMap: {}, fileMap: {} };
  }
}
