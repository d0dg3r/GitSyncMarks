# GitSyncMarks — Architecture Overview

## High-Level Architecture

GitSyncMarks is a browser extension (Manifest V3, Chrome + Firefox) that bidirectionally synchronizes bookmarks with a Git repository (GitHub, GitLab, Codeberg, Gitea, Forgejo, or Gogs). It stores each bookmark as an individual JSON file and uses a three-way merge algorithm for conflict-free synchronization.

```mermaid
flowchart TB
    subgraph Browser["Browser (Chrome / Firefox)"]
        BM["Bookmarks API"]
        Storage["chrome.storage"]
        Alarms["chrome.alarms"]
    end

    subgraph Extension["GitSyncMarks Extension"]
        BG["background.js"]
        Popup["popup.html / popup.js"]
        Options["options.html / options.js"]
        subgraph Lib["lib/"]
            SE["sync-engine.js"]
            GH["git-provider.js\n+ providers/"]
            GR["github-repos.js"]
            BS["bookmark-serializer.js"]
            PM["profile-manager.js"]
            OB["onboarding.js"]
            RF["remote-fetch.js"]
            I18N["i18n.js"]
            Theme["theme.js"]
            UiDensity["ui-density.js"]
            Crypto["crypto.js"]
            CM["context-menu.js"]
            LW["linkwarden-api.js"]
            Polyfill["browser-polyfill.js"]
        end
    end

    subgraph Remote["Git remote (GitHub / Gitea)"]
        GitAPI["Git REST + Git Data API"]
        Repo["Repository\n(per-file bookmarks)"]
    end

    Popup -- "sendMessage()" --> BG
    Options -- "sendMessage()" --> BG
    BG -- "import" --> CM
    BG -- "import" --> SE
    SE -- "import" --> GH
    SE -- "import" --> BS
    BG --> BM
    BG --> Storage
    BG --> Alarms
    SE --> Storage
    GH -- "fetch()" --> GitAPI
    GitAPI --> Repo
```

## Component Descriptions

### `manifest.json` / `manifest.firefox.json`

Extension metadata. Two manifests for browser-specific differences:

| Field | Chrome | Firefox |
|---|---|---|
| `description` | `__MSG_extDescription__` | `__MSG_extDescriptionFirefox__` |
| Background | `service_worker: "background.js"` | `scripts: ["background.js"]` |
| Browser-specific | — | `browser_specific_settings.gecko` |

Shared: Manifest V3, permissions (`bookmarks`, `storage`, `alarms`, `notifications`, `contextMenus`, `activeTab`, `scripting`, `downloads`), host permissions (`api.github.com`, `gitlab.com`, `codeberg.org`; self-hosted origins via optional permissions + runtime grant).

### `background.js` — Background Script

The central coordinator:

- **Bookmark event listeners** — `onCreated`, `onRemoved`, `onChanged`, `onMoved` trigger debounced auto-sync
- **Context menu** — `contextMenus.onClicked` listener (top-level for SW persistence); `setupContextMenus()` runs on service worker start (after migrations), `chrome.runtime.onStartup`, and `onInstalled` (and when sync storage for profiles, menu config, or Linkwarden visibility changes) so the menu matches `chrome.storage.sync` after every SW wake
- **Periodic sync alarm** — `chrome.alarms` for periodic three-way merge sync
- **Message handler** — Receives `sync`, `push`, `pull`, `generateFilesNow`, `getStatus`, `switchProfile`, `settingsChanged`, `setSettingsSyncPassword`, `clearSettingsSyncPassword`, `listDeviceConfigs`, `importDeviceConfig`, `getDebugLog` from popup/options
- **Badge & Error Visibility** — Uses a centralized `updateSyncStatusBadge` helper to set an orange `!` badge and a descriptive tooltip (via `chrome.action.setTitle`) on sync failure, ensuring it clears reliably on success across all triggers.
- **Migration** — Checks for and migrates legacy `bookmarks.json` format on startup

### `popup.html` / `popup.js` — Popup UI

Header with profile switch (2+ profiles), status with bookmark count, last sync and repository, **Sync Now**, **Upload only**, **Download only**, conflict list, deletion-guard question, **Restore local backup**, and links to search, history and settings. The logic is in `lib/sync-panel.js`.

### `options.html` / `options.js` — Settings Page

Full page with a start page (status, sync flow, tiles) and nine settings areas plus help. An area opens in a side drawer; the address keeps it (`options.html#safe`). `options.js` is the entry point; each area loads and saves its own settings on change.

| Area | Id | Content | Modules |
|---|---|---|---|
| Connection | `conn` | Provider, server, token, repository, folder; mirrors | `connection.js`, `mirrors.js` |
| Automatic sync | `auto` | Schedule, sync on start/focus, notifications | `general.js` |
| Safety and history | `safe` | Local backup, undo, history, deletion guard, remote clean-up | `history.js`, `general.js`, `remote-cleanup.js` |
| Profiles | `prof` | Switch, add, rename, delete, transfer | `profiles.js`, `profile-transfer.js` |
| Files in the repo | `files` | README, HTML, RSS, Dashy; adding bookmarks via Git | `generated-files.js` |
| Integrations | `int` | Linkwarden, Bitwarden backup, GitHub repos folder | `linkwarden.js`, `bitwarden-backup.js`, `github-repos.js` |
| Menu and shortcuts | `menu` | Context menu entries, quick folders, keyboard | `context-menu-config.js`, `general.js`, `help-shortcuts.js` |
| Devices and backup | `dev` | Encrypted settings in the repo, export, import | `settings-sync.js`, `export-import.js` |
| Appearance and app | `app` | Language, theme, density, debug log, reset | `appearance.js`, `app-tools.js` |
| Help and about | `help` | Help texts, links, version | – |

Further modules: `overview.js` (sync flow and tile summaries, reads what is stored), `drawer.js` (areas and address), `wizard.js` (setup wizard), `files.js` (download and copy helpers).

`connection.js` runs saves one after the other and clears the token when provider or server change, so a token is never sent to a server it was not created for.

### `lib/sync-panel.js` — Status and Sync Controls

`createSyncPanel({ onStatus })` drives the popup and the start page. Both pages use the same element ids; missing elements are skipped. It renders the status, asks before anything that overwrites, shows progress, resolves conflicts, switches profiles (in the background worker, so closing the page cannot interrupt it) and refreshes when the stored state changes.

### `lib/dialogs.js` — Dialogs and Feedback

`askConfirm()`, `askText()` and `showToast()` for all pages, built on native `<dialog>` (focus trap, Escape cancels).

### `lib/tag-field.js` — Tag Entry

Chips and suggestions, shared by the Linkwarden settings and the "Save to Linkwarden" window.

### `lib/sync-engine.js` — Sync Engine (barrel)

Barrel module re-exporting from focused sub-modules:

- **`lib/storage-keys.js`** — Single source for `STORAGE_KEYS` and `LOCAL_STORAGE_KEYS` string names; re-exported from `sync-settings.js` / `sync-engine.js` for the rest of the app
- **`lib/context-menu-defaults.js`** — Default context menu item list, submenu flags, and `ensureContextMenuItemDefaults()` (shared by options and `context-menu-setup.js`)
- **`lib/sync-settings.js`** — Re-exports `STORAGE_KEYS` and `LOCAL_STORAGE_KEYS` from `storage-keys.js`; `SYNC_PRESETS`, settings accessors (`getSettings`, `isConfigured`, `createApi`, `getDeviceId`), local bookmark access (`getLocalFileMap`), file map filtering (`filterForDiff`, `addGeneratedFiles`), and encrypted settings sync (`buildEncryptedSettings`, `applyEncryptedSettings`, profile CRUD)
- **`lib/settings-export.js`** — Shared settings backup helpers: build exported profile maps with primary + mirror tokens, detect configured profiles missing tokens, restore tokens on import (used by options Export/Import and Git settings sync)
- **`lib/sync-core.js`** — Core sync operations (`push`, `pull`, `sync`, `pushForProfile`, `previewRemoteOrphans`, `cleanRemoteOrphans`, `recoverPartialApplyIfNeeded`), three-way merge (`computeDiff`, `mergeDiffs`, `mergeOrderJson`), sync state management (`saveSyncState` via tree-only SHA map, `getSyncStatus`, `isSyncInProgress`), debounced auto-sync (`debouncedSync`, `bootstrapFirstSync`), Linkwarden mirroring, mirror fan-out hook (`invokePushToMirrors`), and a sync-activity listener (`setSyncActivityListener`) the background uses to keep the worker alive during long operations
- **`lib/sync-history.js`** — Commit history listing (`listSyncHistory`), bookmark restore (`restoreFromCommit`), undo support (`getPreviousCommitSha`), and diff preview (`getCommitDiffPreview`)
- **`lib/sync-commit-message.js`** — Parses standard GitSyncMarks commit subjects to extract the device/client id (`extractClientIdFromCommitMessage`) for Sync History display
- **`lib/sync-migration.js`** — Legacy single-file format migration (`migrateFromLegacyFormat`)
- **`lib/bitwarden-backup.js`** — Validates Bitwarden encrypted exports, pushes/lists/downloads/deletes under `backups/bitwarden/` (excluded from bookmark merge via `BITWARDEN_BACKUP_DEFAULT_PATTERN`)

State is stored as `LAST_SYNC_FILES` (path → {sha, content}) and `LAST_COMMIT_SHA`.

### `lib/git-provider.js` — Git Provider Factory

Selects GitHub, Gitea-family, or GitLab adapter via `createGitProvider()`. Provider capabilities (`PROVIDER_CAPS`) and shared URL helpers live in `lib/git-provider-common.js`. UI helpers in `lib/provider-ui.js`. See [PROVIDERS.md](PROVIDERS.md).

### `lib/providers/github-api.js` — GitHub API Wrapper

Wraps both the **Contents API** (legacy, used for migration/validation) and the **Git Data API** (for atomic multi-file commits on GitHub):

| Method | API | Description |
|---|---|---|
| `validateToken()` | REST | Check PAT validity |
| `checkRepo()` | REST | Verify repository access |
| `listContents(path)` | Contents | List directories at a given path (for folder browser) |
| `getFile()` / `createOrUpdateFile()` | Contents | Single-file operations (legacy) |
| `getLatestCommitSha()` | Git Data | Get current branch HEAD |
| `getCommit()` / `getTree()` / `getBlob()` | Git Data | Read commit, tree, file content. `getTree()` returns `{ tree, truncated }`; callers must abort on `truncated` to avoid acting on a partial listing |
| `getCommitTreeSha()` | Git Data | Resolve a commit's tree SHA, reusing the tree built by the last `atomicCommit` to skip a redundant `getCommit` |
| `getAuthenticatedUser()` / `listUserRepos()` | REST | `/user` and paginated `/user/repos` (used by `lib/github-repos.js`) |
| `createBlob()` / `createTree()` / `createCommit()` | Git Data | Build new commit |
| `updateRef()` / `createRef()` | Git Data | Update or create branch |
| `atomicCommit(message, fileChanges)` | Git Data | Atomic multi-file commit via layered `POST /git/trees` with inline `content` (`lib/github-tree-batch.js`) |
| `listCommits({ path, perPage })` | REST | List recent commits, optionally filtered by path |

### `lib/bookmark-serializer.js` — Serializer

Converts between browser bookmark trees and the per-file format. All generators (Markdown, Netscape HTML, RSS, Dashy YAML) and the tree builder include **orphan subfolders**: folders present in the file map with their own `_order.json` but not listed in the parent's `_order.json`. This handles manually created folders, corrupted `_order.json`, or migration from older formats.

| Function | Description |
|---|---|
| `bookmarkTreeToFileMap(tree, basePath)` | Browser tree → file map (path → content) |
| `fileMapToBookmarkTree(files, basePath)` | File map → bookmark tree (role → children) |
| `fileMapToMarkdown(files, basePath)` | File map → human-readable Markdown |
| `fileMapToNetscapeHtml(files, basePath)` | File map → Netscape bookmarks HTML (browser import) |
| `fileMapToRssFeed(files, basePath)` | File map → RSS 2.0 XML feed |
| `fileMapToDashyYaml(files, basePath)` | File map → Dashy dashboard YAML config |
| `generateFilename(title, url)` | Deterministic filename: `{slug}_{hash}.json` |
| `detectRootFolderRole(node)` | Root folder role by `folderType`, then browser ID, then title |
| `selectRootFolders(rootChildren)` | The one folder per role used for reading and applying (`syncing` one, else first; never `managed`) |
| `isSeparatorNode(node)` | Firefox separator; never serialized |
| `gitTreeToShaMap(entries, basePath)` | Git tree → SHA map for remote change detection |
| `serializeToJson()` / `deserializeFromJson()` | Legacy format (for import/export) |

### `lib/crypto.js` — Encryption

AES-256-GCM encryption for the GitHub PAT at rest (non-extractable CryptoKey in IndexedDB, token in `chrome.storage.local`). Also provides password-based encryption (`encryptWithPassword` / `decryptWithPassword` using PBKDF2 + AES-256-GCM) for settings export (.enc files) and settings sync to Git.

### `lib/linkwarden-api.js` — Linkwarden API

Minimal wrapper for the Linkwarden REST API:
- `saveLink(data)`: Create a new link in a collection with tags.
- `uploadScreenshot(linkId, blob)`: Upload a PNG screenshot to an existing link.

### `lib/keep-alive.js` — Background keep-alive

Keeps the non-persistent background (Firefox MV3 event page / Chrome MV3 service worker) alive while long operations run, so they are not terminated at the ~30s idle limit (issue [#143](https://github.com/d0dg3r/GitSyncMarks/issues/143)). `startKeepAlive()` / `stopKeepAlive()` are reference-counted; while held, a timer touches `runtime.getPlatformInfo()` every 20s to reset the idle timer. The background wires this to `sync-core`'s `setSyncActivityListener` so it covers every `sync`/`push`/`pull`/`restore`, and wraps `generateFilesNow` explicitly.

### `lib/i18n.js` — Internationalization

Custom runtime i18n with manual language selection. `SUPPORTED_LANGUAGES` in `lib/i18n.js` lists each locale with `code`, `name`, and `short` (e.g. `EN`, `DE`); the options language `<select>` shows `short` in the label and `name` in each option’s `title`. Loads `_locales/{lang}/messages.json`, translates DOM via `data-i18n` attributes. Plain `data-i18n` sets `textContent` on each match except `<select>` elements (so `<option data-i18n>` still translates; `<select data-i18n>` is not used). `data-i18n-html` uses `setTrustedHtml()` from `lib/dom-utils.js`. English fallback.

### `lib/dom-utils.js` — Safe DOM helpers

`clearElement(el)` removes children via `replaceChildren()`. `setTrustedHtml(el, htmlString)` inserts trusted HTML (bundled i18n) via `DOMParser` + `replaceChildren`, avoiding direct `innerHTML` assignment flagged by Firefox AMO `addons-linter`.

### `lib/theme.js` — Theme

Light, dark, or auto (system) theme. `initTheme()` / `applyTheme()` read `chrome.storage.sync` (`theme` key), resolve dark vs light (including `prefers-color-scheme` when `auto`), and toggle `html.dark` on `<html>`. On the options page, `#theme-selector` is a three-segment control (Auto / Dark / Light) with SVG icons; `options.js` persists the choice and calls `applyTheme()`. The toolbar popup uses the same storage key via `initTheme()` (no segment UI there).

### `lib/ui-density.js` — UI Density

Three density levels (compact / medium / large). Stores the choice in `chrome.storage.sync` (`uiDensity` key) and sets `data-ui-density` on `<html>`. CSS tokens in `ui-density.css` respond to the attribute; `initUiDensity()` is called early in every entry point (options, popup, search, linkwarden-save). The setting is under "Appearance and app".

### `ui-density.css` — Density Tokens

Root-level CSS custom properties for typography, spacing, padding, and control sizing across three density levels. Loaded before all page-specific stylesheets. Page CSS references these tokens instead of hard-coded values.

### `shared.css` — Shared Theme & Base Components

Loaded after `ui-density.css` and before each page stylesheet on options, popup, search, and Linkwarden save. Defines the extension-wide `--color-*` palette for light and `html.dark`, `*` box-sizing reset, default `body` font stack and `font-size` / `line-height` from density tokens, shared `.btn` variants, `.spinner` + `@keyframes spin`, and `--focus-ring`. Page CSS may override a small subset (e.g. popup `--color-bg` and `--radius`).

### `lib/whats-new.js` / `lib/whats-new-ui.js` — Post-update release notes

On `chrome.runtime.onInstalled` with `reason === 'update'`, [background.js](../background.js) writes `showWhatsNewForVersion` (manifest version string) to `chrome.storage.local`. [popup.js](../popup.js) and [options.js](../options.js) call `mountWhatsNewIfPending()` from `whats-new-ui.js`, which shows a dismissible overlay (styled by [whats-new.css](../whats-new.css)) when the pending version matches the manifest and `whats-new.js` has copy for that version. If `.popup` is present, the overlay gets `whats-new-overlay--popup` for a compact, no-scroll layout; the options page uses the default larger panel. Closing the overlay removes the storage key. New installs do not set the flag, so onboarding stays first. Options defers the overlay until the onboarding wizard is hidden (MutationObserver on `#onboarding-wizard-screen` style). Copy is keyed by exact version; `3.0.3` reuses the 3.0 feature highlights so users updating from 2.8.x (the Chrome Web Store rejected 3.0.0–3.0.2) still discover multi-provider sync and other 3.0 features in-app.

### `lib/profile-manager.js` — Profile Manager

Multiple bookmark profiles (Work/Personal) with separate GitHub repo config:

| Function | Description |
|---|---|
| `getProfiles()` / `getActiveProfileId()` | List profiles, get current active profile |
| `addProfile()` / `deleteProfile()` / `saveProfile()` | CRUD for profiles |
| `migrateToProfiles()` | Migrate legacy single-config to profiles format |

State stored in `chrome.storage.sync` (profiles, optional `mirrors[]` and delete-guard settings per profile) and `chrome.storage.local` (`activeProfileId`, per device; nested per-profile tokens `{ primary, mirrors: { id: enc } }`, `syncState` including `mirrors` push metadata and optional `conflictReason` / `pendingDelete`, `syncFlags.pendingLocalDeletes`, and `applyInProgress`). `setSyncState` / flag writes are serialized through a module-level promise chain. `deleteProfile()` refuses the active profile and removes that profile's tokens, sync state, flags, and Bitwarden wrap password.

**Missing active profile:** the active profile can disappear from `profiles` (deleted on another device, or not part of an imported settings file). The bookmarks in the browser then belong to no profile, so nothing is synced: `getSyncStatus()` reports `profileMissing`, the popup and the settings ask for another profile, and `switchProfile()` backs the bookmarks up first. Only a device that never synced takes over another profile by itself.

**Tokens and servers:** `dropForeignTokens()` removes the token of a profile or mirror whenever `tokenServerKey()` (provider and server) changes, in `saveProfile()` and in a settings import.

### `lib/profile-switch.js` — Profile Switch

| Function | Description |
|---|---|
| `switchProfile(targetId)` | Runs a normal guarded sync of the current profile if it has unsynced changes, loads the target, parks what could not be uploaded, then sets the active profile and replaces the bookmarks. Returns `alreadyInProgress` if a sync runs, and a `warning` when changes were parked or the target could not be loaded |

Uses static imports into `lib/commit-bookmarks.js` and `lib/sync-core.js` so profile switch works from the MV3 service worker (popup/context menu).

### `lib/commit-bookmarks.js` — Git Commits

Leaf module: `commitBookmarkChanges()` with Gitea Contents API fallback and empty-repo Contents `createOrUpdateFile` fallback (GitHub/GitLab when git-data createTree stays 409). Imported by `sync-core`, `mirror-push`, `bitwarden-backup`, and `profile-switch` without circular imports.

### `lib/deletion-guard.js` — Bulk-Deletion Safety

Pure helpers for the bidirectional sync bulk-deletion guard ([#210](https://github.com/d0dg3r/GitSyncMarks/issues/210)): `listPayloadDeletions()`, `assessDeletionGuard()`, `assessLocalShrink()`, `assessFileChangesDeletionGuard()`. Pull-side empty/shrink checks live in `sync-core` (`remoteBulkDelete`).

### `lib/local-backup.js` — Local Backups

`saveLocalBackup()` stores the local bookmark file map before remote content is applied (last three, `localBackups`), with metadata in `localBackupsInfo` so status reads stay small. `getLatestLocalBackupInfo()`, `getLocalBackup()`. Restore: `restoreLocalBackup()` in `sync-core`.

### `lib/sync-preview.js` — Push/Pull Preview

`summarizeBookmarkDifference(from, to, isBookmarkFile)`: bookmarks added and removed between two file maps, compared by URL. Used by `previewSync()` in `sync-core`.

### `lib/bookmark-renames.js` — Rename Detection

`findRenames()` and `extractRenameConflicts()`: detect renames by URL and turn different renames of the same bookmark on both sides into one conflict before the path-based merge.

### `lib/conflict-choices.js` — Per-File Conflict Choices

`applyConflictChoices()`: applies the popup's "keep this browser" / "keep repository" choices to the merge result, including rename conflicts with two paths.

### `lib/diagnostics.js` — Diagnostics Text

`buildDiagnosticsText()`: plain-text summary for bug reports (popup footer "Copy diagnostics"). It contains no tokens or repository names, and error text goes through `redactSecrets()` from `lib/debug-log.js`.

### `lib/profile-switch-logic.js` — Fast Profile Switch

Testable helpers used by `switchProfile()` and sync path 8: `buildSwitchPushChanges()`, `mergeLocalIntoSyncFiles()` (preserves removed paths in base until push), `buildStaleBasePushChanges()`, `loadTargetFileMapForSwitch()` (HEAD check + delta pull).

### `lib/sync-diff.js` — Diff Utilities

Shared `computeDiff()`, `contentEquals()`, `filterForDiff()` — no `profile-manager` dependency (avoids circular imports during profile switch).

### `lib/profile-transfer.js` — Cross-Profile Transfer

One-shot copy of bookmark file maps between profiles without switching:

| Function | Description |
|---|---|
| `loadProfileFileMap(profileId)` | Active profile → browser tree; inactive → remote fetch or `lastSyncFiles` cache |
| `rewriteFileMapPaths()` / `filterGeneratedAndAuto()` | Path rewrite and strip generated/auto folders |
| `previewTransfer()` / `transferBookmarks()` | Replace or merge mode; optional push via `pushForProfile()` |

### `lib/sync-progress.js` — Sync Progress UI

Formats `onProgress` payloads from `sync-core` (`phase`, `current`, `total`) and runs long sync actions over a `syncProgress` runtime port (popup sync/push/pull, wizard first sync and pull, connection-tab first push, Automation **Generate now**). Mirrors the profile-transfer port pattern so progress events are not lost to a connect/message race.

### `lib/mirror-push.js` — Push Mirror Destinations

After each successful primary commit, optional mirror remotes receive a push-only copy of bookmark files (not involved in merge/fetch). Loop guard skips when `lastPushedCommitSha === primaryCommitSha`.

Each push is a diff (git blob SHAs) against the mirror's own tree. Additions and changes are written; deletions only for `.json` files under `<basePath>/toolbar` and `<basePath>/other` that the primary no longer has. Other files, generated files, settings and Bitwarden backups are never deleted. A source without any bookmark file never empties a mirror (recorded as `lastError`). With `pushGenerated` the generated files are built here from the profile's generator settings (modes other than `off`); with `pushSettings` the encrypted settings file is added when Git settings sync is on. `testMirrorConnection()` checks the token and the repository.

### `lib/wizard-sync-choice.js` — Wizard First-Sync Choice

Pure helpers for setup-wizard first sync ([#146](https://github.com/d0dg3r/GitSyncMarks/issues/146)): `buildWizardSyncOptions()` (allowed modes + default from remote/local bookmark counts), `wizardSyncConfirmKey()`, `fetchRemoteBookmarkState()`, and `countLocalBookmarks()`. Used by [`options/wizard.js`](../options/wizard.js) so connection test and repository writes are separate steps.

### `lib/onboarding.js` — Onboarding

First-time and new-profile setup when configuring Git:

| Function | Description |
|---|---|
| `checkPathSetup(api, basePath)` | Check if path exists and has bookmarks (unreachable / empty / hasBookmarks) |
| `createMinimalBookmarkStructure(basePath)` | Build `_index.json` and role folders with `_order.json` |
| `initializeRemoteFolder(api, basePath)` | Create minimal structure via `atomicCommit` |

### `lib/providers/gitea-api.js` — Gitea-family Adapter

Shared adapter for Gitea, Forgejo, Codeberg, and Gogs (`providerId` preserved per profile). Extends the GitHub client for git data read/write; `atomicCommit` uses batched blobs + layered trees (one commit), with Contents API sequential fallback. Auth: `Authorization: token {PAT}`.

### `lib/providers/gitlab-api.js` — GitLab Adapter

Standalone client for gitlab.com and self-managed GitLab. `atomicCommit` uses `POST /repository/commits` with `actions[]`. Subgroup paths encoded in project URL. Auth: `Authorization: Bearer {PAT}`.

### `lib/github-api.js` — Compatibility Shim

Re-exports `GitHubAPI` / `GitHubError` from `lib/providers/github-api.js` and factory helpers from `lib/git-provider.js`.

### `lib/github-repos.js` — Git Repos Folder

Fetches the authenticated user's repos via GitHub REST API and maintains a "GitHubRepos (username)" folder:

| Function | Description |
|---|---|
| `fetchCurrentUser(token)` | `{ login }` for folder name; delegates to `GitHubAPI.getAuthenticatedUser()` |
| `fetchUserRepos(token)` | Paginated `{ full_name, html_url, private }`; delegates to `GitHubAPI.listUserRepos()` |
| `updateGitHubReposFolder(token, parentRole, username?, onUsername?)` | Find/create folder, diff existing bookmarks with API list, add/remove/update; optional callback to persist username on first run |

### `lib/bookmark-helpers.js` — Bookmark Folder Helpers

Shared root-role lookup (`getRootRoleForBookmarkId`) and find-or-create folder helpers used by `github-repos.js` and `linkwarden-sync.js`.

### `lib/linkwarden-sync.js` — Linkwarden Folder Sync

Maintains a local `Linkwarden` bookmark folder from collections/links (`updateLinkwardenCollectionsFolder`). Used when Linkwarden sync is enabled on a profile.

### `lib/display-version.js` — Display Version

`DISPLAY_VERSION` overlay plus `getAppVersion(manifestVersion)` for the About tab and debug exports. Release builds may overwrite the overlay via `scripts/build.sh`.

### `lib/remote-fetch.js` — Remote File Map

| Function | Description |
|---|---|
| `fetchRemoteFileMap(api, basePath, baseFiles)` | Fetch bookmark files via git tree + batched blobs; Gitea-family falls back to Contents API through `buildRemoteMaps()` |
| `fetchRemoteShaMap(api, basePath, commitSha)` | Tree-only path → blob SHA map (no blob downloads); used after push to persist `lastSyncFiles` SHAs |
| `buildRemoteMaps(api, basePath, baseFiles, commitSha)` | Tree+blob first for all providers with `getRecursiveTreeForCommit`; Contents API fallback for Gitea-family |
| `fetchRemoteFileMapAtCommit(api, basePath, commitSha, options?)` | Fetch file map at a specific commit SHA (history restore/preview); batched `getBlob` (concurrency 5); optional short-lived in-memory cache per owner/repo/path/commit |

Gitea-family performance analysis and benchmark script: [GITEA-PERFORMANCE.md](GITEA-PERFORMANCE.md) (`scripts/benchmark-gitea-sync.js`).

### `lib/context-menu.js` — Context Menu (barrel)

Barrel module re-exporting from focused sub-modules:

- **`lib/context-menu-constants.js`** — Menu IDs (`MENU_IDS`), categories (`CATEGORIES`), ID prefixes, popup dimensions, and other shared constants
- **`lib/context-menu-setup.js`** — Static menu creation (`setupContextMenus`), called from the background service worker on startup and `chrome.runtime.onInstalled`
- **`lib/context-menu-dynamic.js`** — Dynamic menu management: profile submenus, quick folders, folder tree, open-all-from-folder items; concurrency protection (`isRefreshing`/`refreshPending`) and debounced rebuild (`refreshContextMenuDynamicItemsDebounced`, 500ms delay, 5s max-wait)
- **`lib/context-menu-handlers.js`** — Click event dispatch (`handleContextMenuClick`) and all action handlers (add bookmark, sync, Linkwarden save, search, favicon, profile switch)

| Menu Item | Context | Action |
|---|---|---|
| Add to Toolbar | page, link | Creates bookmark in toolbar root via `chrome.bookmarks.create()` |
| Add to Other Bookmarks | page, link | Creates bookmark in other root |
| Save to Linkwarden | page, link | Saves URL to Linkwarden instance; supports auto-screenshots via `captureVisibleTab` |
| Sync Now | page, link | Calls `sync()` from sync-engine.js directly |
| Search Bookmarks | page, link | Opens dedicated search popup window |
| Copy Favicon URL | page | Copies `tab.favIconUrl` to clipboard via `chrome.scripting.executeScript()` |
| Download Favicon | page | Downloads favicon via `chrome.downloads.download()` |
| Switch Profile | page, link | Submenu with radio items for each profile; active profile checked |

`setupContextMenus()` is called on SW load, `onStartup`, and `onInstalled` (and when relevant sync keys change); it builds the static items with the same `contextMenuCreateAsync` (await per `contextMenus.create`) as the dynamic module, then sets the static ready flag and calls `refreshContextMenuDynamicItems()`. The whole run is in one `try/catch` (storage read, defaults, and `create` chain) so early failures are handled and the ready flag does not get stuck. `handleContextMenuClick()` is wired to a top-level `contextMenus.onClicked` listener for MV3 service worker persistence.

### `lib/browser-polyfill.js` — Browser Detection

Minimal shim: `isFirefox`, `isChrome`, `getBrowserName()`.

## File Structure

```
GitSyncMarks/
├── .cursor/mcp.json              # Empty by default: put MCP in ~/.cursor/mcp.json; see docs/TESTING.md for JSON
├── manifest.json                 # Chrome manifest
├── manifest.firefox.json         # Firefox manifest
├── background.js                 # Background script
├── popup.html / popup.js / popup.css
├── ui-density.css                # Density tokens (compact / medium / large)
├── shared.css                    # Shared --color-* palette, reset, .btn, spinner
├── whats-new.css                 # Shared overlay styles (popup + options)
├── search.html / search.js / search.css
├── linkwarden-save.html / .js / .css
├── options.html / options.js / options.css
├── options/                      # Options page sub-modules, one or more per area
│   ├── overview.js               # Start page: sync flow, tile summaries
│   ├── drawer.js                 # Side drawer, one area at a time
│   ├── connection.js             # Provider, server, token, repository
│   ├── mirrors.js                # Push-mirror destinations
│   ├── general.js                # Schedule, notifications, deletion guard, menu extras
│   ├── history.js                # Sync history, undo, restore
│   ├── remote-cleanup.js         # Remote orphan preview / clean
│   ├── profiles.js               # Profile list
│   ├── profile-transfer.js       # Cross-profile bookmark copy UI
│   ├── generated-files.js        # README / HTML / RSS / Dashy
│   ├── linkwarden.js             # Linkwarden connection, defaults, sync
│   ├── bitwarden-backup.js       # Bitwarden export upload / list / download
│   ├── github-repos.js           # GitHub repos folder
│   ├── context-menu-config.js    # Context menu configuration
│   ├── help-shortcuts.js         # Keyboard shortcuts
│   ├── settings-sync.js          # Encrypted settings in the repository
│   ├── export-import.js          # Export and import as files
│   ├── appearance.js             # Language, theme, density
│   ├── app-tools.js              # Debug log, full reset
│   ├── wizard.js                 # Setup wizard
│   └── files.js                  # Download and copy helpers
├── lib/
│   ├── sync-engine.js            # Barrel: re-exports sync sub-modules
│   ├── storage-keys.js           # STORAGE_KEYS / LOCAL_STORAGE_KEYS (source of truth)
│   ├── sync-settings.js          # Re-exports keys; settings, encrypted settings sync
│   ├── settings-export.js        # Settings backup profile/token helpers (export/import)
│   ├── sync-core.js              # Push/pull/sync, three-way merge, auto-sync
│   ├── commit-bookmarks.js       # commitBookmarkChanges (leaf, no sync-core cycle)
│   ├── deletion-guard.js         # Bulk-deletion safety checks
│   ├── sync-history.js           # Commit history, restore, diff preview
│   ├── sync-commit-message.js    # Parse commit subject → client id (history UI)
│   ├── sync-migration.js         # Legacy format migration
│   ├── git-provider.js           # Provider factory (GitHub / Gitea-family / GitLab)
│   ├── git-provider-common.js    # PROVIDER_CAPS + URL helpers
│   ├── provider-ui.js            # Shared provider dropdown / form UI
│   ├── dom-utils.js              # clearElement / setTrustedHtml (AMO-safe DOM)
│   ├── providers/
│   │   ├── github-api.js         # GitHub REST + Git Data API
│   │   ├── gitea-api.js          # Gitea-family adapter
│   │   └── gitlab-api.js         # GitLab adapter
│   ├── connection-settings.js    # Form → createGitProvider helpers
│   ├── host-permissions.js       # Runtime Gitea origin permission
│   ├── github-api.js             # Re-export shim
│   ├── github-tree-batch.js      # Chunk file changes for tree API (inline blob content)
│   ├── bookmark-serializer.js    # Per-file bookmark conversion
│   ├── bookmark-replace.js       # Reconcile local bookmarks with a role map (stable IDs)
│   ├── bookmark-renames.js       # Rename detection by URL, rename conflicts
│   ├── conflict-choices.js       # Apply per-file conflict choices
│   ├── local-backup.js           # Local snapshots before remote content is applied
│   ├── sync-preview.js           # Push/pull preview counts
│   ├── diagnostics.js            # Diagnostics text for bug reports
│   ├── bookmark-helpers.js       # Root-role lookup / find-or-create folder
│   ├── github-repos.js           # GitHub Repos folder
│   ├── linkwarden-sync.js        # Linkwarden collections folder sync
│   ├── display-version.js        # About/debug display version overlay
│   ├── profile-manager.js        # Multiple profiles, CRUD, tokens
│   ├── profile-switch.js         # switchProfile (service-worker-safe)
│   ├── profile-switch-logic.js   # Fast switch: diff push, HEAD check, delta pull
│   ├── sync-diff.js              # computeDiff, filterForDiff, isBitwardenBackupDiffPath (no profile-manager dep)
│   ├── profile-transfer.js       # Cross-profile bookmark copy
│   ├── sync-progress.js          # Sync progress formatting + runtime port helper
│   ├── mirror-push.js            # Push-only mirror destinations
│   ├── onboarding.js             # checkPathSetup, initializeRemoteFolder
│   ├── wizard-sync-choice.js     # Wizard sync mode matrix and push safety
│   ├── remote-fetch.js           # fetchRemoteFileMap / fetchRemoteShaMap (tree-only)
│   ├── crypto.js                 # Token encryption (AES-256-GCM)
│   ├── context-menu.js           # Barrel: re-exports context menu sub-modules
│   ├── context-menu-constants.js # Menu IDs, categories, prefixes
│   ├── context-menu-defaults.js  # Default context menu list & merge helper
│   ├── context-menu-setup.js     # Static menu creation (on SW start, onStartup, onInstalled)
│   ├── context-menu-dynamic.js   # Dynamic profile/folder menus
│   ├── context-menu-handlers.js  # Click event dispatch & actions
│   ├── linkwarden-api.js         # Linkwarden REST API wrapper
│   ├── keep-alive.js             # Keeps MV3 worker alive during long ops (#143)
│   ├── debug-log.js              # Debug log for sync diagnostics
│   ├── sync-panel.js             # Status and sync controls (popup + start page)
│   ├── dialogs.js                # Confirm / text dialogs, toasts
│   ├── tag-field.js              # Tag chips and suggestions
│   ├── sync-base.js              # Merge base per target, marks for unrepresentable files
│   ├── root-folder-guard.js      # Drops merge bases when other root folders take part
│   ├── i18n.js                   # Internationalization, date format
│   ├── theme.js                  # Light/dark/auto theme
│   ├── ui-density.js             # Compact/medium/large density
│   ├── whats-new.js              # Per-version bullets, storage helpers
│   ├── whats-new-ui.js           # Dismissible overlay DOM
│   └── browser-polyfill.js       # Browser detection
├── _locales/                     # 12 languages
│   ├── en/messages.json
│   ├── de/messages.json
│   └── .../messages.json
├── icons/
├── scripts/
│   ├── build.sh                  # Build Chrome + Firefox packages
│   ├── generate-screenshots.js   # Auto-generate store screenshots
│   ├── fetch-app-content.sh      # Fetch App README, assets
│   ├── build-docs.js             # Markdown → HTML for docs/
│   ├── build-index.js            # Build index.html
│   ├── add-bookmark-to-repo.py   # Add bookmark JSON + ensure structure (used by add-bookmark.yml)
│   └── verify-test-repo.js       # Verify bookmark files in GitHub test repo (API)
├── package.json                  # npm scripts for building
├── .forgejo/workflows/           # CI SoT (forgejo.lan)
│   ├── ci.yml                    # Lint, typecheck, unit, AMO, smoke E2E
│   ├── test-e2e.yml              # Full E2E + dual-host onboarding
│   ├── release.yml               # Build ZIPs; Forgejo release; copy ZIPs to GitHub
│   └── screenshots.yml           # Generate store screenshots
├── .github/workflows/            # GitHub-only (no CI/release duplicates)
│   ├── add-bookmark.yml          # Automation: add bookmark via dispatch (runs scripts/add-bookmark-to-repo.py)
│   ├── pages.yml                 # GitHub Pages site
│   ├── codeql.yml                # CodeQL analysis
│   ├── dependency-review.yml     # PR dependency review
│   └── dependabot-manual.yml     # Manual Dependabot helper
├── docs/                         # Architecture documentation
├── website/                      # GitHub Pages site
├── store-assets/                 # Store listings & screenshots (12 languages)
├── LICENSE
├── PRIVACY.md
└── README.md
```

## Developer Tooling (IDE / agents)

End-to-end regression is covered by **Playwright** (`npm run test:e2e*`, see [../e2e/README.md](../e2e/README.md)). **Cursor** can load [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp) and [Firefox DevTools MCP](https://github.com/mozilla/firefox-devtools-mcp) from your **user** `~/.cursor/mcp.json` (or from a per-project file); the **reference JSON** and duplicate-avoidance notes are in [TESTING.md](TESTING.md#chrome-devtools-mcp-optional-cursor) and [TESTING.md](TESTING.md#firefox-devtools-mcp-optional-cursor), not a replacement for the Playwright suite. The committed **`.cursor/mcp.json`** keeps an empty `mcpServers` so a global file can supply both servers without double registration in this clone.

## Technology Stack

| Layer | Technology |
|---|---|
| Extension Framework | Manifest V3 (Chrome + Firefox) |
| Background | Service Worker (Chrome) / Background Script (Firefox) |
| Browser APIs | `chrome.bookmarks`, `chrome.storage`, `chrome.alarms`, `chrome.contextMenus`, `chrome.scripting`, `chrome.downloads` |
| Remote Storage | GitHub/GitLab/Gitea-family Git Data API (Gitea Contents API fallback) |
| Authentication | Bearer (GitHub, GitLab) or `token` (Gitea-family); PAT per profile |
| Sync Algorithm | Three-way merge (base vs local vs remote, per-file diff) |
| i18n | Custom runtime system + Chrome `_locales/` |
| Build | Shell script (`build.sh`), separate Chrome/Firefox packages |
| CI/CD | GitHub Actions |
| JavaScript | Vanilla ES modules (no bundler) |
