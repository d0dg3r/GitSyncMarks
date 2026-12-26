# GitSyncMarks — Sync Logic

## Overview

GitSyncMarks implements **bidirectional bookmark synchronization** using a **three-way merge** algorithm. Each bookmark is stored as an individual JSON file. The sync engine compares three states — base (last sync), local (browser), and remote (Git provider) — to automatically merge non-conflicting changes.

Transport is provider-specific ([`lib/git-provider.js`](../lib/git-provider.js): GitHub/GitLab tree API, Gitea-family Contents API, or GitLab atomic commits); merge logic in [`lib/sync-core.js`](../lib/sync-core.js) is provider-neutral. GitLab uses commit SHA instead of tree SHA as cache key.

## Core Concept: Three-Way Merge

```mermaid
flowchart TD
    subgraph inputs [Three States]
        Base["Base: Last sync snapshot\n(stored in chrome.storage.local)"]
        Local["Local: Current browser bookmarks\n(via chrome.bookmarks.getTree)"]
        Remote["Remote: Current GitHub tree\n(via Git Data API)"]
    end
    subgraph diff [Compute Diffs]
        LocalDiff["Local Diff:\nWhat changed locally since base?"]
        RemoteDiff["Remote Diff:\nWhat changed remotely since base?"]
    end
    subgraph merge [Merge]
        AutoMerge["Auto-merge non-conflicting changes"]
        Conflict["True conflicts:\nsame file changed differently on both sides"]
    end
    Base --> LocalDiff
    Local --> LocalDiff
    Base --> RemoteDiff
    Remote --> RemoteDiff
    LocalDiff --> AutoMerge
    RemoteDiff --> AutoMerge
    AutoMerge --> Conflict
```

## Sync Operations

### Push (Local → GitHub)

Full push of all local bookmarks as individual files using atomic commit.

```mermaid
sequenceDiagram
    participant UI as Popup_or_AutoSync
    participant SE as SyncEngine
    participant BM as Bookmarks_API
    participant GH as Git_Data_API

    UI->>SE: push()
    SE->>BM: getTree()
    SE->>SE: bookmarkTreeToFileMap()
    SE->>GH: fetchRemoteFileMap()
    SE->>SE: Compute file changes
    SE->>GH: atomicCommit(fileChanges)
    Note over GH: Creates blobs, tree, commit, updates ref
    SE->>SE: saveSyncState()
    SE-->>UI: success
```

### Pull (GitHub → Local)

Fetch remote file map, convert to bookmark tree, replace local bookmarks.

```mermaid
sequenceDiagram
    participant UI as Popup
    participant SE as SyncEngine
    participant BM as Bookmarks_API
    participant GH as Git_Data_API

    UI->>SE: pull()
    SE->>GH: fetchRemoteFileMap()
    SE->>SE: fileMapToBookmarkTree()
    SE->>BM: replaceLocalBookmarks(roleMap)
    Note over BM: Remove all children per role folder, recreate from remote
    SE->>BM: getTree() for fresh state
    SE->>SE: saveSyncState()
    SE-->>UI: success
```

### Sync (Bidirectional Three-Way Merge)

```mermaid
sequenceDiagram
    participant UI as Popup_or_Alarm
    participant SE as SyncEngine
    participant BM as Bookmarks_API
    participant GH as Git_Data_API
    participant Storage as chrome_storage

    UI->>SE: sync()
    SE->>Storage: Load base state (LAST_SYNC_FILES)
    SE->>BM: getTree() → bookmarkTreeToFileMap()
    SE->>GH: fetchRemoteFileMap()

    SE->>SE: computeDiff(base, local)
    SE->>SE: computeDiff(base, remote)

    alt No changes on either side
        SE-->>UI: "All in sync"
    else Only local changes
        SE->>GH: atomicCommit(localChanges)
    else Only remote changes
        SE->>GH: getLatestCommitSha() (verify fetch is stable)
        alt remote advanced mid-fetch
            SE->>GH: re-fetch stable remote snapshot (up to 3x)
            alt still moving
                SE-->>UI: "Remote changing, retry"
            else stable
                SE->>BM: replaceLocalBookmarks()
            end
        else Match
            SE->>BM: replaceLocalBookmarks()
        end
    else Both changed
        SE->>SE: mergeDiffs(localDiff, remoteDiff)
        alt No conflicts
            SE->>BM: Apply remote changes locally
            SE->>GH: Push local changes
        else Conflicts found
            SE->>Storage: Set hasConflict = true
            SE-->>UI: "Conflict: both modified"
        end
    end
```

## Diff Computation

`computeDiff(base, current)` compares two file maps (path → content) and produces:

| Category | Meaning |
|---|---|
| **added** | Files in `current` but not in `base` |
| **removed** | Files in `base` but not in `current` |
| **modified** | Files in both but with **semantically** different content |

Content comparison uses `contentEquals()`, which compares valid JSON by canonical form (recursively sorted object keys; array order preserved). Cosmetic differences (key order, whitespace) therefore do not register as modifications or conflicts. Non-JSON or unparseable content falls back to exact string comparison.

Generated/meta files (`README.md`, `_index.json`, `bookmarks.html`, `feed.xml`, `dashy-conf.yml`, `settings.enc`) are excluded from diff via `DIFF_IGNORE_SUFFIXES`. Individual settings files (`settings-{id}.enc`) are excluded via `SETTINGS_ENC_PATTERN`. Bitwarden backup files are excluded via `isBitwardenBackupDiffPath()` in `filterForDiff()` and `isGeneratedOrSettingsPath()` — default prefix `backups/bitwarden/` plus each profile's configured `bitwardenBackupPath`.

## Merge Rules

`mergeDiffs(localDiff, remoteDiff)` applies these rules per file path:

| Local | Remote | Action |
|---|---|---|
| Added | — | Push to GitHub |
| — | Added | Create locally |
| Modified | — | Push to GitHub |
| — | Modified | Apply locally |
| Removed | — | Delete on GitHub |
| — | Removed | Delete locally |
| Same change | Same change | No action needed |
| Different change | Different change | **Conflict** |
| Removed | Removed | No action needed |

## Duplicate Entry Prevention

Duplicate entries in `_order.json` (the same bookmark filename or folder key listed more than once) can cause the reconstructed bookmark tree to contain doubled siblings. Three layers prevent this:

1. **Deserialization** (`buildFolderChildren`): Tracks seen `orderEntryKey` values while walking `_order.json`. The first occurrence of a key is emitted; subsequent duplicates are silently skipped.

2. **Three-way merge** (`mergeOrderJson`): After merging local and remote additions/removals, a stable dedupe pass collapses any remaining duplicate keys in the result. This handles cases where the local `_order.json` itself already contained duplicates before the merge.

3. **Serialization** (`processFolder`): When converting the browser bookmark tree to files, a bookmark whose deterministic filename (`{slug}_{hash}.json`) was already emitted in the same folder is skipped. This guards against unusual browser states where the same URL appears as duplicate siblings.

Deduplication uses the `orderEntryKey` function: bookmark filenames are keyed by the string itself; folder entries are keyed by `dir:{name}`. Two different files with the same URL but different titles (producing different filenames) are **not** collapsed — they are distinct entries from the sync engine's perspective.

## Conflict Detection and Resolution

A conflict is one bookmark changed differently on both sides. There are two kinds:

- **Same path:** `mergeDiffs` finds the same file changed differently, for example a case-only title change ("Test" vs "test"), or edited on one side and deleted on the other.
- **Rename by URL:** a title change gives a bookmark a new file name, because the slug is part of it. `lib/bookmark-renames.js` (`extractRenameConflicts`) detects renames by URL: removed at one path, added at another, with exactly one match. If both sides renamed the same bookmark to different paths, that is **one** conflict (`path` = old path, `localPath`, `remotePath`) instead of two bookmarks. The involved paths are taken out of both diffs before `mergeDiffs`.

On a conflict:

1. The sync state stores `hasConflict: true` and `conflicts: [{ path, local: {title, url}, remote: {title, url} }]` (null = deleted).
2. The popup and the start page list each conflict with **Keep this browser's version** / **Keep repository version**. A click stores the choice in `conflictChoices[path]` (`resolveConflictFile`) and runs a sync.
3. The next sync applies the choices (`lib/conflict-choices.js`, `applyConflictChoices`): "local" pushes the local version, "remote" applies the remote version locally. For a rename conflict, the other side's renamed copy is removed. Conflicts without a choice stay open.
4. A sync without open conflicts clears `hasConflict`, `conflicts` and `conflictChoices`.
5. **Local → Remote** (force push) and **Remote → Local** (force pull) still resolve everything at once.

### First Sync Special Cases

When no base state exists (first sync ever):

| Local | Remote | Action |
|---|---|---|
| Has bookmarks | Empty repo | Push |
| Empty | Has data | Pull |
| Has bookmarks | Has data | Conflict (user must choose) |
| Empty | Empty | Nothing to do |

## Auto-Sync and Debounce

```
Bookmark event → triggerAutoSync() → debouncedSync(5000ms)
                                          ↓
                               clearTimeout (if pending)
                                          ↓
                               setTimeout(sync, 5000ms)
```

- Default delay: 5 seconds
- Each new event resets the timer
- Uses `sync()` (three-way merge), not just push
- Suppressed for 30 seconds after the extension applies remote changes (to ignore the bookmark events its own writes cause)
- A pending debounce holds a service-worker keep-alive, so a delayed sync is not lost when the browser idles
- **Edits during a sync:** `noteLocalBookmarkEdit()` counts user edits (outside the suppression window). A sync that sees the count change before it applies remote content stops and returns `sync_remoteChangedRetry`; the debounced follow-up sync picks the edit up.
- Bulk imports (`onImportBegan/Ended`, Chrome) hold auto-sync until the import ends; reordering (`onChildrenReordered`, not in Firefox) counts as a change
- **Overlap coalescing**: if the debounce fires while a sync is already running, the run is re-armed (bounded by the max-wait timer) instead of being dropped, so edits made during an in-flight sync are not lost

### Re-Entrancy Guard

A module-level `isSyncing` boolean prevents concurrent operations. `background.js` checks `isAutoSyncSuppressed()` before triggering auto-sync; a running sync does not drop the trigger (the debounce re-arms). The startup migration and `restoreLocalBackup()` take the same lock. Sync-state writes (`setSyncState`) are serialised in a promise queue so overlapping writes cannot roll the stored base back.

## The `replaceLocalBookmarks` Algorithm

Uses **role-based mapping** for cross-browser compatibility:

1. Get local bookmark tree via `chrome.bookmarks.getTree()`
2. Pick one root folder per role with `selectRootFolders()`, the same helper serialization uses. The role comes from `folderType` (Chrome 134+), then the browser-specific ID, then the title. With several folders of one role (Chrome account and local storage) the one with `syncing === true` wins, else the first; the others are neither read nor changed. `managed` folders are ignored
3. For each selected root folder, get its role and the corresponding remote data:
   a. Only roles in `SYNC_ROLES` (toolbar, other) are processed; menu and mobile are ignored.
   b. **GitHub Repos preservation**: When `githubReposEnabled` is on and the target role matches `githubReposParent`, and Git data does not contain a folder titled `GitHubRepos (username)` (or any `GitHubRepos (` prefix when username is unknown), the local GitHubRepos folder is preserved and merged into the data before replacement
   c. Set `applyInProgress` (`profileId`, `commitSha`, `startedAt`) in `chrome.storage.local` before changing anything
   d. **Reconcile** the folder with the target (`reconcileChildren`), instead of deleting and recreating everything:
      - Match existing nodes to target nodes, each used once: bookmark with the same URL and title (folder: same title), then same URL (title changed → `bookmarks.update`), then same title (URL changed → `bookmarks.update`)
      - Remove unmatched existing nodes; create unmatched targets at their index
      - Put matched nodes in order with `bookmarks.move`, **upward only**: Chrome and Firefox read the index of a downward move inside the same folder differently, an upward move means the same in both
      - Recurse into matched folders
      - A node the browser rejects (e.g. a `place:` URL in Chrome) is recorded in `failed[]` and skipped; the rest is still applied
      - Firefox separators are not synced (never serialized) and never removed: each stays behind the node it followed, or at the start of the folder. Removing a whole folder removes its separators with it
   e. A role the remote does not provide is left untouched (not emptied)
   f. The caller clears the marker after `saveSyncStateFromMaps`. If the worker dies mid-apply, the next `sync()` / SW init runs `recoverPartialApplyIfNeeded()` → `pull({ fromSync: true })`
4. Result: the local tree equals the remote. Unchanged bookmarks keep their IDs and `dateAdded`, so quick folders and other extensions keep working and the browser's own sync sees few changes. `replaceLocalBookmarks` returns `{ created, removed, updated, moved, failed[] }`; the debug log records the counts. Moving a bookmark into another folder is still a remove plus a create.

Before every apply that replaces local content (pull, sync path 8 and the path-9 merge), the local file map is saved as a **local backup** (`lib/local-backup.js`, last three snapshots). Backups belong to a profile and are also made before a profile switch, an import and a restore from the history. **Restore local backup** (popup, or Settings → Safety and history) applies the newest one and saves the current state first, so a restore can be undone.

## Stable-Snapshot Guard (Path 8)

When only remote changes exist (path 8), the API response may be cached or eventually consistent. To avoid overwriting local state with stale data (e.g. right after our own push), `getLatestCommitSha()` is re-checked before applying. If the branch HEAD advanced since our fetch, the engine re-fetches a fresh remote snapshot (up to 3 attempts). If the remote is still moving after the retries, the sync does **not** report "all in sync" (which previously hid pending remote changes); instead it returns `sync_remoteChangedRetry` so the user can retry.

**Stale-base guard (pending local deletes):** Path 8 only treats a remote-only path as a local deletion when that file's basename is in `syncFlags[profileId].pendingLocalDeletes`. The set is filled from user `bookmarks.onRemoved` (and moves out of a synced root) using `generateFilename(title, url)` on the removed subtree. Events fired while `isSyncInProgress()` or `isAutoSyncSuppressed()` are ignored. A successful `sync()`, `push()`, `pull()`, `pushForProfile()`, `restoreFromCommit()`, or `switchProfile()` clears the set. With an empty pending set, remote additions from other devices are applied locally. The push contains only those deletions. If the remote holds other changes too, the base is left as it was and `sync()` runs once more to load them; saving the new commit as the base would hide them. The set is cleared as soon as both sides agree.

Bookmark events call `noteLocalBookmarkEdit()` (in-memory edit count, see Auto-Sync) and, for removals and moves out of a synced root, `addPendingLocalDeletes()`.

If the remote snapshot is `null` (branch 404/409) and a base still exists, sync returns `sync_branchNotFound` and does not enter path 8/9.

## Remote-Moved Guard (GitHub)

A sync plans its commit against the remote head it fetched. `atomicCommit(…, { expectedParentSha })` refuses to commit if the branch has moved since. In that case it does not re-apply full file contents on top of another device's commit, which would overwrite that device's changes and corrupt the stored base. The error carries `remoteMoved: true`. `sync()` returns `sync_remoteChangedRetry` and schedules a new sync after 3 s, at most three times in a row. Other HTTP 409 errors are reported as errors and do not retry. All adapters check the head. GitHub and the Gitea family also refuse a non-fast-forward update; the GitLab commits API has no such condition, so there the head is compared right before the commit. The file-by-file fallback compares the head once more before it starts.

## Push/Pull Preview

Before Push or Pull, the popup calls `previewSync()`: it fetches the remote (reusing blobs from the stored base) and counts how many bookmarks each direction would add and remove, compared by URL (`lib/sync-preview.js`). The confirmation shows these counts.

## Bulk-Deletion Guard

Bidirectional. When sync would delete a large share of bookmark payload files — either **pushing** local deletes or **applying** a shrunken/empty remote — the engine blocks instead of wiping the other side (default **≥15%** and **≥10 files**, per profile in Settings → Safety and history). An empty remote with a non-empty base is always blocked on pull-side paths.

| Direction | `conflictReason` | Paths |
|---|---|---|
| Local → remote | `bulkDelete` | 7, 8 (stale-base push), 9 (merge + orphan sweep); local-shrink check before path 9 |
| Remote → local | `remoteBulkDelete` | 8 (apply), 9 |

The popup and the start page show the matching warning and **Local → Remote** / **Remote → Local**. Explicit **Push** and **Pull** are not guarded. Implementation: `lib/deletion-guard.js` plus `blockIfRemoteBulkDeletion()` in `lib/sync-core.js`.

Checks run on sync path 7 (local-only), path 8 (stale-base push), and path 9 (three-way merge, including the remote orphan sweep). In path 9 the check runs **before** the local tree is changed. Before path 9 merge, a local-shrink check compares the browser tree to `lastSyncFiles` (same threshold). A deletion whose URL is written at a new path in the same change set is a move (e.g. a renamed folder) and does not count (`listRealPayloadDeletions`). Implementation: `lib/deletion-guard.js`.

## Truncated-Tree Guard

GitHub truncates the recursive tree listing for very large repositories (>100k entries or >7 MB). `GitHubAPI.getTree()` surfaces the `truncated` flag and `fetchRemoteFileMap()` aborts with `api_treeTruncated` rather than acting on a partial tree, which would otherwise misread missing entries as deletions and risk wiping remote data during cleanup.

GitHub API requests use `cache: no-store` to reduce cache-related staleness.

## Optimized Remote Fetching

`fetchRemoteFileMap()` minimizes API calls:

1. `getLatestCommitSha()` — 1 call
2. `getCommit()` + `getTree(recursive=1)` — 2 calls → full file list with SHAs
3. For each file: compare blob SHA with stored base SHA
   - **SHA matches** → use cached content from base state (0 calls)
   - **SHA differs** → `getBlob()` (1 call per changed file)

In the common case (few files changed), this is 3 + N calls where N is the number of changed files.

After a successful push, `saveSyncState()` calls `fetchRemoteShaMap()` (tree listing only) so `lastSyncFiles` SHAs stay current without re-downloading every blob.

**Blob GET concurrency:** `getBlob` requests run in batches of five parallel calls (not all at once). Large repositories (hundreds of bookmarks) previously issued one concurrent request per file; GitHub’s secondary rate limits treat that as abusive.

**Blob POST (upload) via trees:** `atomicCommit` does **not** call `POST /git/blobs` per file. Each changed file is included in `POST /git/trees` with a `content` field; GitHub creates blobs server-side. Batches are split by entry count (~400) and approximate JSON size (`lib/github-tree-batch.js`) so each tree request stays within GitHub payload limits; multiple tree calls are chained with `base_tree` until the full change set is applied, then one commit and ref update.

**History / pinned commit:** `fetchRemoteFileMapAtCommit()` uses the same batched blob fetch. A small in-memory cache (few entries, short TTL) deduplicates work when preview and restore target the same commit SHA in quick succession.

## Gitea-family performance (Contents vs Git Data API)

Gitea / Forgejo / Codeberg / Gogs profiles use **git tree + batched blob GETs** for reads (`buildRemoteMaps` → `getRecursiveTreeForCommit` → `fetchBlobsBatched`, concurrency 5), with **Contents API fallback** when the tree path fails. Writes use `GiteaAPI.atomicCommit` → batched `POST /git/blobs` + layered `POST /git/trees` (**one commit** per push), with **Contents API sequential fallback** when git-data writes fail.

Reads on Codeberg (686 files, 2026-06-06 benchmark): ~223s Contents vs ~12s tree+blob full pull; ~0.8s for 5% delta with warm `lastSyncFiles` cache.

Benchmark and compatibility analysis: [GITEA-PERFORMANCE.md](GITEA-PERFORMANCE.md). Tooling: `npm run test:gitea-benchmark:estimate` (analytical) and `npm run test:gitea-benchmark` (live, requires `GITSYNCMARKS_GITEA_*` env).

At 5 000 files, analytical estimates show ~5 250 Contents read requests vs ~5 001 tree+blob reads (cold cache), but writes differ by **5 000 commits** (Contents) vs **1 commit** (~15 tree POSTs). Incremental sync with a warm `lastSyncFiles` cache reduces tree+blob reads to ~1 tree plus blob GETs for changed SHAs only.

## Sync History and Restore

### Commit History

`listSyncHistory()` calls `GitHubAPI.listCommits({ path })` (the REST [List Commits](https://docs.github.com/en/rest/commits/commits#list-commits) endpoint filtered by the bookmark base path). Returns the last 20 commits with SHA, message, date, and author. GitSyncMarks-generated subjects follow `… from <deviceId> — <ISO8601>` (em dash); `lib/sync-commit-message.js` extracts `<deviceId>` for the Settings **Client** column (full subject remains available on hover). Commits from other tools keep the raw message string but may not parse.

### Restore from Commit

`restoreFromCommit(commitSha)` fetches the full file map at a specific commit via `fetchRemoteFileMapAtCommit()` — the same tree-walking logic as regular pull but pinned to a chosen commit SHA instead of the branch tip. The result is applied locally via `replaceLocalBookmarks()`. This only changes local bookmarks; it does not force-push or rewrite the remote branch. The next sync will detect the divergence and push the restored state.

### Diff Preview

`getCommitDiffPreview(commitSha)` fetches both the target commit's file map and the current local bookmarks, filters out internal files (`_order.json`, `_index.json`, generated files, settings), then computes a structured diff. Each bookmark JSON file is parsed to extract `{ title, url }` for user-friendly display. Returns lists of added (in target but not local), removed (in local but not target), and changed entries. The options UI renders the preview inline under the selected history row: summary badges, then Added and Removed in two columns (collapsed `<details>` by default), then Changed full width below, then Restore/Close. The history table uses one grid row per commit: headers and cells share the same four columns (date, short SHA, client id, actions). Preview and restore are icon buttons in the last column; the row matching `lastCommitSha` shows a checkmark icon plus a “current” label. Restore uses a two-step confirmation on the same control (first click arms, second click runs `restoreFromCommit`) without a browser `confirm()` dialog. The same pattern applies to Restore inside an open diff preview (text buttons there).

### Undo Last Sync

Before any operation that applies remote changes locally (`pull()`, sync path 8, sync path 9 merge), the current `lastCommitSha` is saved as `previousCommitSha` in the profile's sync state. The "Undo last sync" button in the UI calls `restoreFromCommit(previousCommitSha)` to revert to the pre-sync state.

## Profile Switch

`switchProfile()` in `lib/profile-switch.js` uses helpers in `lib/profile-switch-logic.js` and diff utilities in `lib/sync-diff.js`. Optional `onProgress` reports three steps (save current profile, load target, apply to browser); step 1 also forwards per-file push progress on Gitea-family providers. The options page displays this as `Switching profile — $step of 3` (and `$current of $total files` during push).

**Leaving the current profile:**

1. The browser's bookmarks are compared with the stored base. Without differences nothing is uploaded.
2. With differences a normal `sync()` runs, including merge, conflicts and the bulk-deletion guard.
3. If that sync does not succeed (offline, conflict, blocked deletion), the bookmarks are **parked**: `parkedBookmarks` in the profile's sync state keeps the files together with the base and commit they were edited against. The switch goes on and returns a `warning`.
4. A local backup of the profile is saved in any case.

**Loading the target profile:**

1. Parked bookmarks exist → they are restored with their own base; the next sync merges them like any other local edit.
2. Otherwise a cached base with `lastCommitSha` → `getLatestCommitSha()` (cheap HEAD check). Same SHA → cache, no download. Different → `fetchRemoteFileMap()` with delta blob fetch.
3. HEAD check fails (offline) → cache. No cache → full `fetchRemoteFileMap()`.
4. Nothing can be loaded: with 401, 403 or 404 the switch still happens with empty folders, so the connection can be corrected; the first sync then pulls. Any other error cancels the switch before anything changes.

The recovery marker (`applyInProgress` with the target files) is written before the active profile changes, so an interrupted switch is completed on the next start. Bookmarks are reconciled with `replaceLocalBookmarks()`.

## Merge Base per Target

`lib/sync-base.js`: the base records what the **remote** held when both sides last agreed, plus marks for files the browser cannot represent (`unapplied`) or holds in an equivalent form (`localContent`). Without the marks such files would look like local deletions. The base also stores the target it belongs to (provider, server, repository, branch, folder); for another target it is ignored and the sync starts like a first sync.

`lib/root-folder-guard.js`: when other root folders take part in sync than last time (Chrome keeps separate account and device bars), all bases are dropped, so the next sync asks which side to keep instead of deleting.

## Profile Transfer (Cross-Profile Copy)

`lib/profile-transfer.js` copies bookmark file maps between profiles without switching. Source data: browser tree (if source is active), else remote fetch, else `lastSyncFiles` cache. Generated files and auto-managed folders (`GitHubRepos`, `GiteaRepos`, `Linkwarden`) are stripped. Modes: **replace** (overwrite target map; remote files not in the result are deleted on push) or **merge** (conflict if same path differs; existing target files are kept — duplicate folder names can result). UI shows merge/replace warnings and a confirm dialog for merge when the target already has data. Optional `pushForProfile()` commits to the target primary remote and updates sync state. The transfer dialog reports progress via a runtime port: loading steps (`1 of 2`), remote fetch, then push progress (`$current of $total files` during blob upload on Gitea-family providers, or `0` → `$total` for single-commit GitHub/GitLab pushes).

## Remote Orphan Cleanup

`previewRemoteOrphans()` / `cleanRemoteOrphans()` in `lib/sync-core.js` compare the canonical local file map (browser tree for the active profile, else `lastSyncFiles`) to the remote repository. Paths on the remote under the profile's `filePath` that are absent locally (excluding generated/settings files) are orphans. `cleanRemoteOrphans()` runs `pushForProfile()` with `replaceRemote: true` and a dedicated commit message, deleting orphan files without changing local bookmarks. Options UI: Safety and history.

## Push Mirror Destinations

Each profile may define `mirrors[]` — secondary Git remotes that receive a **push-only** copy after every successful primary commit (`push()`, sync path 7/9). Mirrors do not participate in fetch or three-way merge. `pushToMirrors()` adds generated and settings files per mirror option (`pushGenerated`, `pushSettings`), diffs against the mirror's own tree so deletions and renames arrive (limited to bookmark files under the base path), refuses to empty a mirror from a source without bookmarks, skips when `lastPushedCommitSha === primaryCommitSha` (server-side mirror loop guard), and records per-mirror errors in `syncState.mirrors` without rolling back the primary commit.
