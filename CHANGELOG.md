# Changelog

All notable changes to GitSyncMarks are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed
- **Store deployment runbook**: `docs/RELEASE.md` now describes the Chrome Web Store and Firefox AMO upload, listing, and submit steps for agents. Screenshot checklists in `store-assets/chrome-meta.md` and `firefox-meta.md` match the current `1-start` … `11-wizard-repo` files.

## [3.2.0] - 2026-12-27

### Upgrade note
- **Chrome with two bookmark bars** (one in the account, one on the device): only the bar that Chrome itself syncs takes part. If both were synced before, the first sync asks once which side to keep.
- **Push mirrors** now also receive deletions. The next upload removes bookmark files on a mirror that no longer exist in the main repository.
- The active profile is stored per device. Switching on one device no longer switches the others.

### Added
- **New start page in the settings**: status, the way from this browser to the repository and its mirrors, and nine areas as tiles. Each area opens in a side drawer and has its own address (`options.html#safe`). Every setting saves on change.
- **Profile switch in the popup**, visible as soon as there are two profiles. The popup also has direct links to search, history and settings.
- **Search window**: the first result is preselected, Enter opens it, matches are highlighted, and failures are shown.
- **Linkwarden window**: says when Linkwarden is not set up and links to the settings, asks before saving a link twice, and can add a collection.
- **Changes that cannot be uploaded before a profile switch** (offline, conflict, deletion guard) are kept on the device and synced when you switch back. Before, the switch was aborted or the changes were lost.
- **Restore local backup** is also in the settings under "Safety and history". Backups belong to a profile and are also made before a profile switch, an import and a restore from the history.
- Offline end-to-end tests of whole flows (connect, upload, conflict, profile switch, import) against an in-memory Git host: `npm run test:e2e:flows`.

### Changed
- Everything that overwrites bookmarks or settings asks first: importing bookmarks or settings, restoring from the history, undo, overwriting settings in the repository, removing a mirror.
- "Push" and "Pull" are now called "Upload only" and "Download only".
- Profiles are listed by name everywhere.
- Dates follow the language of the extension.
- All texts are translated in all 12 languages; the German texts use one form of address. Unused texts were removed.
- Store screenshots show the real pages with real data and are rendered with one browser per language.

### Fixed
- **Sync no longer loses bookmarks in these cases**: a commit that failed or was slow, a sync interrupted while bookmarks were being replaced, a bookmark the browser rejects, a remote without one of the root folders, and a base recorded for another server, repository, branch or folder.
- **Importing a file without node types no longer empties the bookmarks.**
- **Renaming a bookmark on one side and changing it on the other** is one conflict instead of two bookmarks.
- **A branch that moved during a sync** is retried instead of being overwritten file by file, on GitHub, GitLab and the Gitea family.
- **Deleting a bookmark that another device's change overlaps with** no longer hides that change, and an old deletion no longer removes a bookmark another device adds again later.
- **A profile deleted on another device or missing from an imported settings file**: the popup and the settings ask for another profile and back up the bookmarks, instead of failing or writing them to another profile's repository.
- **Deleting a profile** names the bookmark changes that were never uploaded.
- **A token is never sent to another server**: changing the provider or server clears it, also while the previous change is still being saved, in the setup wizard, when testing a mirror and when importing settings.
- **Chrome with several bookmark bars**: account and device bars are no longer mixed; managed bookmarks are ignored.
- **Firefox separators** stay where they are and no longer become broken bookmarks.
- **Gitea, Forgejo, Codeberg and Gogs**: repositories with more than 1000 files are read completely; an old commit that cannot be read is an error instead of showing the latest state.
- **Mirrors**: optional generated files and settings arrive, "Test" really checks token and repository, and an empty source never empties a mirror.
- **Linkwarden**: two addresses that differ only in the query are different links; screenshots are taken of the saved tab; the Linkwarden folder stays local when pushing it to Git is off.
- **Linkwarden key**: changing another Linkwarden setting on a second device no longer erases it.
- **A reached rate limit or a lost connection** is no longer reported as "Invalid token".
- **Settings profiles** load only the settings files instead of every bookmark, which took long and used up the request limit in large repositories.
- The number of links that open without asking is shown as saved.
- Saving other settings no longer fails when the connection is incomplete.

## [3.1.1] - 2026-11-03

### Fixed
- **AMO scan warnings for Chrome-only bookmark events**: `onImportBegan` / `onImportEnded` / `onChildrenReordered` are registered via optional computed lookup so Firefox addons-linter no longer reports UNSUPPORTED_API; behavior unchanged (listeners still no-ops when missing).

## [3.1.0] - 2026-11-02

### Upgrade note
- **Update every device before syncing settings or Bitwarden backups.** `settings.enc` and Bitwarden backups are now written in the encrypted format v2 (PBKDF2-SHA256, 600,000 iterations). Version 3.0.10 and older cannot read v2: on a device that is not updated yet, settings sync and backup restore fail until it is updated. This version still reads v1 files.

### Added
- **Forgejo Actions SoT** (`.forgejo/workflows/`): CI, full E2E + dual-host onboarding, screenshots, and tag release build on forgejo.lan; GitHub receives copied release ZIPs via `GITSYNCMARKS_RELEASE_PAT` (`scripts/publish-release.sh`).
- **Wizard bootstrap E2E matrix A–D**: documents and covers structure-ready (C), empty path on fixture (B), autoCreate (A), and zero-commit existing repo via `createEmptyRepo` + manual flow (D) in `connection.spec` / `onboarding-hosts`. Connection wizard helpers advance through the provider step.
- **Dual-host onboarding E2E harness** (GitHub + Homelab Forgejo): stable `GitSyncMarks-test-sync` fixtures, ephemeral `gitsyncmarks-e2e-*` repos with random suffixes, `npm run test:e2e:onboarding`, `npm run create:test-repo -- --host=github|forgejo|all`, and dual-host `cleanup:e2e-repos`.
- Pre-releases: `v3.1.0-beta.1`, `v3.1.0-beta.2`.

### Changed
- E2E env vars renamed: `GITSYNCMARKS_TEST_PAT` / `REPO_OWNER` / `REPO` → `GITSYNCMARKS_GITHUB_PAT` / `OWNER` / `REPO` (`.env.example`, helpers, docs). Tokens are Forgejo Actions Secrets; owner/repo/URL are Variables.
- GitHub workflows for CI, E2E, release, and screenshots removed (were disabled stubs); build SoT is forgejo.lan. GitHub keeps CodeQL, Pages, Dependabot/dependency-review, and `add-bookmark.yml`.
- Wizard progress/error fallbacks for path check, auto-seed, and push use i18n keys (English source; other locales fall back). Follow-up: Bitwarden/`crypto.js`/settings-import/profile-manager still have some English-only throws.
- **Wizard copy distinguishes create vs existing repository**: auto-create uses «Create and prepare» and prepare-oriented errors; existing-repo flow keeps «Check connection». Seed failures no longer show the low-level empty-repo API text.

### Fixed
- **CI options-ui E2E no longer times out on tab clicks under Xvfb**: force-click helpers skip Playwright CSS-transition stability waits; Help/shortcuts tests close `target=_blank` / `chrome.tabs.create` pages; Chromium gets `--disable-gpu` in CI.
- Removed unused GitHub Actions stubs (`ci`, `test-e2e`, `release`, `screenshots`); those jobs live only under `.forgejo/workflows/`.
- **Empty existing repos (manual create, no first commit) can be used in the wizard and Push**: environment check seeds the bookmarks folder for empty remotes in both create and existing-repo flows; Push falls back to the Contents API after empty-repo 409 on GitHub; provider errors no longer dump stack traces into the UI message.
- **Auto-created empty repos no longer fail the first push with a fake conflict**: wizard autoCreate always seeds the minimal bookmark folder structure (even when local bookmarks exist), waits for a remote baseline before push, and maps empty-repo HTTP 409 to a clear “repository has no commits” message instead of “modified in the meantime”. Initial seed retries git-data writes on empty-repo 409 and falls back to the Contents API when needed.
- **Onboarding wizard / Test Connection no longer look filled with grey placeholders** ([#267](https://github.com/d0dg3r/GitSyncMarks/issues/267)): Repository Name is prefilled with `my-bookmarks` (same pattern as branch and folder path). Check connection keeps error messages instead of clearing them after the spinner. Test Connection treats a missing owner or repo as an error, not a green success.
- Ephemeral E2E cleanup now deletes all `gitsyncmarks-e2e-*` repos (not only `…-bootstrap-…`), so autoseed/mismatch leftovers are removed.
- **Sync no longer overwrites concurrent changes**: a commit is refused (and the sync re-runs) when the remote branch moved after the sync planned it, instead of re-applying full file contents on top of another device's commit (GitHub).
- **Local edits made during a sync are kept**: a sync that sees a bookmark edit mid-run retries before replacing the local tree; auto-sync is no longer skipped while a sync runs, so such edits schedule a follow-up sync.
- **Pull does not wipe local bookmarks** when the remote holds only metadata, or lacks a root folder.
- **Bookmarks with colliding file names are kept** (numeric suffix) instead of being dropped; affects empty and non-Latin titles.
- Bulk-delete guard runs before the local tree is replaced during a merge.
- **Password-triggered settings push runs a sync** instead of a plain push, so it no longer overwrites files another device added.
- **Periodic alarm is no longer reset** on every service-worker start.
- **Pending auto-sync debounce keeps the service worker alive**, so a delayed sync is not lost when the browser idles.
- **Bulk imports and reorders** are handled: a bulk import triggers one sync at its end; reordering bookmarks syncs.
- **Startup migration runs under the sync lock** and can no longer overlap a sync.
- **GitLab and Gitea honour short rate-limit waits** (Retry-After) like GitHub.
- Pull reuses unchanged blobs from the stored base, so large repositories need fewer requests.
- Runtime messages are accepted only from the extension itself; a failing sync always answers the caller.
- **Popup asks before Push, Pull and profile switch** (inline confirmation, respects "switch without confirmation"). Sync Now still runs directly.
- **Popup updates live** while a background sync changes the state, and shows "Sync already in progress" as information, not as an error.
- **History Undo asks for a second click**, like row restore.
- **Context menu** shows the correct "Bookmarks Bar" / "Other Bookmarks" label (it showed a raw message key).
- Missing UI texts (None, Cancel, Linkwarden hints, Bookmarks Bar / Other Bookmarks) are translated in all locales.
- **Popup shows when you are offline** and disables the sync buttons until the connection is back.
- **Popup warns when a GitHub token expires within 14 days** (or has expired), using GitHub's expiry header.
- **Firefox AMO lint runs in CI.** Bookmark reorder listener is optional, so Firefox no longer fails to load it.
- **Push and pull preview the changes**: the confirmation says how many bookmarks would be added and removed (compared by URL, so moves are not counted as changes). Costs one extra read of the remote before each push or pull.
- **Moved folders do not trigger the bulk-delete guard**: a bookmark whose URL is written at a new path in the same sync counts as a move, not a deletion.
- **Diagnostics**: "Copy diagnostics" in the popup footer copies a plain-text summary (versions, last sync, error, token expiry, mirrors, backup). It contains no tokens and no repository names.
- **Pull and sync no longer delete and recreate all bookmarks.** The local tree is reconciled: unchanged bookmarks are left alone and keep their IDs (quick folders and other extensions keep working), renamed ones are updated in place, reordering uses moves. Only real additions and removals create or delete bookmarks. Moving a bookmark into another folder is still a remove plus a create.
- A retry after "remote moved during sync" happens only for that case (not for every HTTP 409) and at most three times in a row.
- The push/pull preview reuses unchanged files from the stored base instead of downloading every bookmark.
- The popup reads only backup metadata; the restore question names the backup's date; the sync buttons stay locked while a preview loads.
- Diagnostics number mirrors instead of printing their names.
- **Renamed bookmarks conflict by URL**: when the same bookmark (same URL) got different new titles on both sides, sync reports one conflict instead of keeping two bookmarks. Choosing one side removes the other side's copy.
- **Per-file conflict choice**: when the same bookmark changed on both sides, the popup lists it with "Keep this browser's version" or "Keep repository version". The choice is applied on the next sync; other conflicts stay open.
- **Local backups before a remote is applied**: the last three local snapshots are kept (pull, sync merge, remote-only sync). The popup offers "Restore local backup" to undo the last replace; the state being replaced is kept as well.

### Security
- Dependency overrides updated (fast-uri, undici, js-yaml, brace-expansion, source-map-js, @humanfs/node, image-size) and sharp bumped; resolves the open Dependabot alerts. `npm audit`: 0 vulnerabilities.
- **Settings-sync and Bitwarden backup passwords are encrypted at rest** with the device key (they were plain text in local storage). Existing values are still read.
- **Password-encrypted exports use format v2**: PBKDF2-SHA256 with 600,000 iterations, and the iteration count is stored in the file. v1 files (100,000 iterations) still import.
- **Plain-JSON settings export contains no tokens.** Use the password-encrypted export to move PATs between devices.
- **`http://` server URLs are upgraded to `https://`** for public hosts, so a PAT is never sent in clear text. Loopback, private-network and `.lan`/`.local` hosts keep `http://`.
- **Debug log masks tokens** (GitHub, GitLab, bearer tokens and `token=`/`password=` values).

## [3.0.10] - 2026-09-18

### Fixed
- **Release CI lint gate**: `replaceLocalBookmarks` no longer references an undefined `username` when preserving the GitHubRepos folder. Options folder browser and GitHub Repos refresh call `requestConnectionHostPermission` instead of a missing `ensureConnectionHostPermission` helper (both were `no-undef` errors that skipped the GitHub ZIP/release job).

## [3.0.9] - 2026-09-18

### Fixed
- **Silent remote deletes from a stale-base heuristic**: Bookmark create/change events (including the extension's own `replaceLocalBookmarks`) no longer flip a boolean that treated every remote-only file as a local deletion. Sync now tracks explicit `pendingLocalDeletes` filenames from user `onRemoved` / move-out events and only pushes those deletes.
- **Pull-side bulk-deletion guard**: An emptied or heavily shrunken remote is no longer applied locally on sync paths 8/9. Bidirectional sync sets `conflictReason: remoteBulkDelete`; explicit Pull stays unguarded. A missing remote branch with an existing base returns `sync_branchNotFound` instead of throwing.
- **Restore / switch / apply races**: `restoreFromCommit()` saves the three-way base against remote HEAD so the restored tree is a local change. `switchProfile()` takes the sync lock, suppresses auto-sync, and sets the active profile id before replacing bookmarks. `createBookmarkTree` continues after a rejected URL; an `applyInProgress` marker recovers a partial tree via pull.
- **Firefox Android + options integrity**: Optional `contextMenus` / `windows` / `action` APIs are guarded. The options form binds to the profile loaded at `loadSettings()` and reloads on `storage.onChanged`. Deleting the active profile is blocked. Host permission requests run synchronously from the click/Next handler. Missing i18n keys (including Delete Guard UI) are present in all 12 locales.

### Changed
- **Post-push SHA map**: `saveSyncState()` uses a tree-only `fetchRemoteShaMap()` and no longer re-downloads every blob after a push.
- **Sync-state writes**: `setSyncState` / `setSyncFlags` are serialized; pending deletes live in `syncFlags` so event writes never touch `lastSyncFiles`.
- **Delete Guard**: Bidirectional — push-side mass deletes and pull-side remote wipes both surface in the popup.
- **Dev hygiene**: `.gitignore` covers `tmp/` and generated portfolio PDFs; npm overrides pin patched `fast-uri` / `js-yaml` and `sharp` 0.35.4.

## [3.0.8] - 2026-08-31

### Security
- **Transitive npm CVEs**: Cleared Dependabot alerts for `fast-uri` (→ 3.1.5) and `undici` (→ 7.29.0) via `package.json` overrides. Dev-only (`addons-linter` / `ajv` / `cheerio`); no change to extension runtime behavior. Bumped `addons-linter` to ^10.10.0.

### Fixed
- **Mirror push `import()` error with zero mirrors ([#214](https://github.com/d0dg3r/GitSyncMarks/issues/214))**: Removed illegal dynamic `import()` from the MV3 service worker. Mirror fan-out uses static imports; empty mirror lists skip quietly. The same pattern also broke profile-switch push from the popup/context menu, profile transfer “apply to browser”, and the Bitwarden backup password handler in Chrome/Edge — all now use static module graph (`lib/commit-bookmarks.js`, `lib/profile-switch.js`). ESLint and a unit test block regressions.
- **Three-way merge bulk deletions ([#210](https://github.com/d0dg3r/GitSyncMarks/issues/210))**: Bidirectional sync no longer silently pushes large bookmark deletions when the local browser tree looks incomplete vs its own sync base. A per-profile bulk-deletion guard (default 15%, minimum 10 files, Settings → Sync) blocks the commit, sets `hasConflict`, and shows a popup warning with Local → Remote / Remote → Local. Explicit Push and Pull remain unguarded.

## [3.0.7] - 2026-08-04

### Fixed
- **Settings import reload confirmation invisible on Files tab**: After a successful encrypted settings import (Files → Export/Import or Files → Settings Sync), the "reload now?" prompt used the shared `#onboarding-confirm` dialog that lives inside the hidden Git Connection sub-tab. Yes/No were invisible, the awaited confirmation never resolved, and `chrome.runtime.reload()` never ran — so imported settings appeared not to apply. The dialog is now temporarily relocated into the active tab/sub-tab (same pattern as the v3.0.5 wizard fix). Auto-reload after 2.5s if the prompt is not answered. Password prompt is relocated into the active sub-tab; Import without a file or cancelling the password now shows an error instead of failing silently.
- **Settings import dropped most backup fields**: Local `.enc`/JSON settings import only restored a small whitelist (and coerced Generated-file modes to booleans), so profiles lost mirrors/quick-folders and globals like Linkwarden, sync-to-Git, and onboarding flags. Import now restores the full payload (plus profile mirrors), tolerates already-encrypted tokens, and marks onboarding complete when a configured profile is restored.
- **Settings export could silently omit profile tokens**: Pre-`9f32c86` export passed object-shaped `profileTokens[id]` (`{ primary, mirrors }`) into `decryptToken()`, which threw and produced empty `token: ""` fields (seen in 2026-06-06 backups). Primary tokens already use `getProfileToken()`; export now also includes mirror tokens, blocks download / settings-sync push when configured profiles lack a primary token, and has a regression test for the nested token layout. June-era backups without tokens cannot recreate PATs — re-enter tokens after importing structure, then re-export.

## [3.0.6] - 2026-08-03

### Security
- **Transitive npm CVEs**: Cleared Dependabot alerts for `fast-uri` (→ 3.1.4), `js-yaml` (→ 4.3.1), and `brace-expansion` (1.1.18 / 5.0.9) via `package.json` overrides. No change to extension runtime behavior.

### Changed
- **Dev dependencies**: Bumped `sharp` to 0.35.3, `@types/chrome` to 0.2.2, `marked` to 18.0.6, and `addons-linter` to ^10.8.1 (supersedes Dependabot PRs [#191](https://github.com/d0dg3r/GitSyncMarks/pull/191)–[#195](https://github.com/d0dg3r/GitSyncMarks/pull/195), [#198](https://github.com/d0dg3r/GitSyncMarks/pull/198)).
- **CI / release Actions**: `actions/setup-node` v7 and `softprops/action-gh-release` 3.0.2 (supersedes [#196](https://github.com/d0dg3r/GitSyncMarks/pull/196)–[#197](https://github.com/d0dg3r/GitSyncMarks/pull/197)).

## [3.0.5] - 2026-07-01

### Fixed
- **Onboarding wizard first-sync hang**: The wizard's first sync (pull/push/sync) no longer spins forever with no error. The confirmation prompt was rendered by the shared `#onboarding-confirm` element, which lives inside `#settings-shell` — hidden while the wizard is active — so its Yes/No buttons were invisible and the awaited confirmation promise never resolved. `confirmWizardSyncAction()` now hides the busy spinner and temporarily moves the confirm dialog into the visible wizard screen while prompting, then restores it for the Git-tab flow.

### Changed
- **Developer tooling**: Added `.tools/` to `.gitignore` for local Node/npm installs used during development.
- **Dev dependencies**: Bumped `eslint` to 10.6.0, `playwright` and `@playwright/test` to 1.61.1, `@types/chrome` to 0.2.0, and `globals` to 17.7.0 (supersedes Dependabot PRs [#183](https://github.com/d0dg3r/GitSyncMarks/pull/183)–[#187](https://github.com/d0dg3r/GitSyncMarks/pull/187)).

## [3.0.4] - 2026-06-24

### Fixed
- **Onboarding wizard empty-repo flow** ([#173](https://github.com/d0dg3r/GitSyncMarks/issues/173)): Auto-created repositories with no commits no longer get stuck on step 7/8. The wizard now treats zero-commit repositories as empty, auto-creates the initial bookmark folder structure for greenfield auto-create setups, and recognizes structure-only remotes as ready (`structureReady`). Connection/path validation now blocks file-like base paths such as `bookmarks.json` and requires a folder path (for example `bookmarks`).

## [3.0.3] - 2026-06-17

### Added
- **What's new overlay for 3.0 catch-up**: Added 3.0.3 release-notes copy (`lib/whats-new.js`) so users updating from 2.8.x — who never received the 3.0.0 store release Google rejected — see the 3.0 highlights (multi-provider Git sync, Bitwarden backup to Git, profile transfer, push mirrors, nested-card UI) in the popup or Settings after updating.

### Fixed
- **Chrome Web Store listing**: Reworded store descriptions in all 12 locales and the developer-dashboard permission justifications so that no field lists more than five platform names (Google rejection: Keyword Stuffing / supported platform name limit). The full list of supported Git hosts now links to [docs/PROVIDERS.md](docs/PROVIDERS.md) instead of being enumerated; named browsers and operating systems were replaced with generic wording. No functional change.
- **Add-bookmark automation for fresh repos**: The `add-bookmark.yml` GitHub Action now runs [`scripts/add-bookmark-to-repo.py`](scripts/add-bookmark-to-repo.py), which creates `_index.json`, role `_order.json`, and any target subfolder entry alongside the bookmark JSON. Previously it wrote a lone JSON file with no `_order.json`, so externally added bookmarks were never imported in greenfield repositories (folders without an `_order.json` are skipped by the tree builder). Filenames now match the extension's `generateFilename`, avoiding rename churn on the next push.
- **README and website hero image**: Replaced broken reference to removed `marquee_promo_tile_linkwarden.png` with existing `store-assets/promo-marquee.png` (README header, website hero, OG/Twitter meta, `prepare-website.sh`).

### Changed
- **Automation docs and copy**: Aligned the automation wording across the Git Add tab, in-app Help, README, store listings (12 locales), and developer docs (`DATA-FLOW.md`, `ARCHITECTURE.md`) so it accurately describes adding bookmark JSON via git on any host or the included GitHub Action template, and the `_order.json` prerequisite for import. Non-English store/Help copy falls back to English for the new strings.

## [3.0.2] - 2026-06-12

### Fixed
- **Chrome Web Store listing**: Rewrote store descriptions and manifest `extDescription` / `extDescriptionFirefox` in all 12 locales to remove excessive provider keyword repetition (Google rejection: Spam and Placement / Yellow Argon). Multi-provider support described generically; no functional change.

## [3.0.1] - 2026-06-08

### Fixed
- **AMO validation**: Replaced all `innerHTML` assignments in extension code with safe DOM APIs (`lib/dom-utils.js`: `clearElement`, `setTrustedHtml`; mirrors UI rebuilt with `createElement`). No functional change. Local gate: `npm run lint:amo` (Mozilla `addons-linter`).

## [3.0.0] - 2026-06-08 (*GLaDOS*)

Major release: multi-provider Git sync (GitHub, GitLab, Codeberg, Gitea family), Bitwarden / Vaultwarden backup to Git, nested-card UI, profile transfer, push mirrors, live sync progress, and full 12-language store listings. Builds on the 2.x foundation (three-way merge, Linkwarden, Smart Search, sync history, context menu, settings sync). Pre-releases: `v3.0.0-beta.1` … `v3.0.0-beta.7`.

### Added
- **Multi-provider support**: Provider capability map (`lib/git-provider-common.js`). Separate UI entries for **Forgejo**, **Codeberg**, and **Gogs** (shared Gitea-family adapter). **GitLab** adapter (`lib/providers/gitlab-api.js`) for gitlab.com, self-managed instances, and subgroup project paths. Shared provider UI (`lib/provider-ui.js`). See [docs/PROVIDERS.md](docs/PROVIDERS.md).
- **Profile bookmark transfer**: Copy bookmarks between profiles (full replace or folder merge) from the Profile tab. Supports push to target repository and sync-state update (`lib/profile-transfer.js`, `pushForProfile()`).
- **Push mirror destinations**: Optional secondary Git remotes receive a push-only copy after each successful primary commit (`lib/mirror-push.js`, `mirrors[]` on profiles, per-mirror tokens).
- **Clean remote orphans**: Sync sub-tab action to preview and delete remote bookmark files not present in local bookmarks (`previewRemoteOrphans()`, `cleanRemoteOrphans()` in `lib/sync-core.js`).
- **Bitwarden / Vaultwarden backup to Git**: Files → Bitwarden Backup — upload a password-protected encrypted JSON export, optional additional `gitsyncmarks-enc:v1` wrap, push to `backups/bitwarden/` (configurable), list, download, and delete remote backups. CLI/Git workflow guide and example workflow [`docs/bitwarden-backup.example.yml`](docs/bitwarden-backup.example.yml). Plaintext JSON/CSV rejected; no Bitwarden API or vault decryption. See [`docs/IDEAS-BITWARDEN-BACKUP.md`](docs/IDEAS-BITWARDEN-BACKUP.md).
- **Gitea sync performance analysis**: [`docs/GITEA-PERFORMANCE.md`](docs/GITEA-PERFORMANCE.md) (Contents vs Git Data API, compatibility matrix, try-first recommendation). Benchmark script [`scripts/benchmark-gitea-sync.js`](scripts/benchmark-gitea-sync.js) — `npm run test:gitea-benchmark:estimate` / `npm run test:gitea-benchmark` (env: `GITSYNCMARKS_GITEA_*` in [`.env.example`](.env.example)).

### Changed
- **Unified nested-card UI**: Feature subsections use `.card-nested` (inset surface with title, description, and action row) across Options, setup wizard panels, popup conflict/status boxes, search results, and Linkwarden save metadata. Replaces flat `automation-block` dividers. Shared tokens in `shared.css`: `--color-surface-nested`, `.panel-compact`.
- **Bitwarden Git backup password**: Stored per profile on this device (`bitwardenBackupPassword:{profileId}`); legacy device-wide key migrates on first load.
- **Bitwarden backup list**: Each remote backup row has **Delete** next to **Download** (commits removal from the repository after confirmation). Action buttons use a dedicated table layout so Download/Delete are not squashed beside long paths.
- **Bitwarden backup delete**: Inline confirmation dialog (consistent with profile delete) instead of `window.confirm`.
- **Fast profile switch**: `switchProfile()` skips no-op commits, avoids post-commit full refetch, and loads the target profile from `lastSyncFiles` when remote HEAD matches `lastCommitSha`; otherwise delta-pulls via `fetchRemoteFileMap()` with cached blob SHAs (`lib/profile-switch-logic.js`, `lib/sync-diff.js`).
- **Profile switch progress**: Options page shows step progress (`Switching profile — 1 of 3`) and per-file push progress during step 1 on Gitea-family providers.
- **Transfer progress**: Profile transfer dialog shows spinner plus step text (e.g. `$1 of $2 files` during push). Progress uses a dedicated runtime port so updates are not lost to a connect/message race.
- **Sync progress**: Popup, onboarding wizard, connection-tab first push, pull, and **Generate now** show live step text (e.g. `$1 / $2 files` during push, `$1 / $2 bookmarks` during pull, generating files before commit). Uses a `syncProgress` runtime port (`lib/sync-progress.js`).
- **Gitea-family remote reads**: `buildRemoteMaps()` tries git tree + batched blob GETs before Contents API fallback (~18× faster full pull on Codeberg in benchmarks; see [GITEA-PERFORMANCE.md](docs/GITEA-PERFORMANCE.md)).
- **Gitea-family writes**: `GiteaAPI.atomicCommit()` tries batched `POST /git/blobs` + layered `POST /git/trees` (SHA refs, one commit) before Contents API sequential fallback. Console warning when git-data write falls back to Contents API (one commit per file).
- Connection tab and onboarding wizard show provider-specific token and owner placeholders and hints (Gitea tokens are not `ghp_…` GitHub-style strings).
- Git repos bookmark folder adapts folder prefix per provider (`GitHubRepos`, `GiteaRepos`, etc.).
- Provider-neutral UI copy where all Git providers are meant (push/pull labels, connection tab title).
- **Search results**: Single border per result row (removed redundant panel wrapper border).
- **Profile inline dialogs**: Aligned with `panel-compact` surface tokens.
- **What's new**: Popup shows 3.0 highlights (multi-provider, Bitwarden backup, nested UI) after update.
- **i18n**: Completed 3.0 strings (multi-provider UI, mirrors, transfer, sync history, wizard sync choice, clean orphans, Bitwarden backup) in all 12 locales. Apply script: `node scripts/apply-3.0-i18n.mjs`.
- **Store listings**: Full 3.0 feature descriptions in all 12 Chrome Web Store and Firefox Add-ons locales.

### Fixed
- **Setup wizard overwrote remote bookmarks** ([#146](https://github.com/d0dg3r/GitSyncMarks/issues/146)): Connection test no longer pushes to the repository. After check, user chooses pull, merge/sync, push, initialize structure, or skip — with confirm dialogs and push warnings when remote bookmarks exist.
- **Codeberg / Gitea connection test falsely reported “Invalid token”** when the PAT lacked `read:user` but had repository access (403 on `GET /api/v1/user`). `GiteaAPI` now uses a non-throwing `_fetch` and treats 403 on `/user` as ambiguous-valid, then verifies via repo endpoints.
- **Settings export/import and Git settings sync**: Token read/write now uses `getProfileToken()` / `setEncryptedProfileToken()` from `profile-manager.js` (supports mirror token layout and legacy `profileTokens` migration). Import restores `gitProvider`, `serverUrl`, and legacy `repoOwner` / `githubToken` fields.
- **Codeberg sync/push failed with CORS / “Network error”**: `https://codeberg.org/*` was missing from manifest `host_permissions`. Codeberg is a fixed public host (like GitLab.com) and does not request optional runtime permission, so API calls were blocked by the browser.
- **Bitwarden backup download with Git encryption**: Decrypting `.gitsyncmarks.enc` files no longer fails with a false “Wrong password” error (caused by reassigning a `const` blob). Download also uses the password field when typed, retries with a fresh prompt on mismatch, and auto-saves the password after a successful encrypted upload.
- **Custom Bitwarden backup folder sync isolation**: `filterForDiff()`, orphan cleanup, mirror filter, profile transfer, profile-switch push, and sync base state now respect each profile's `bitwardenBackupPath` (not only the default `backups/bitwarden/` prefix).
- **GitLab connection test on empty repo**: Repos with commits but no `bookmarks/` folder (e.g. README-only) no longer fail with “Git tree listing empty under base path”; connection test reports success and offers path initialization.
- **Deleted bookmark reappears after sync**: Profile switch cached local bookmarks into `lastSyncFiles` without keeping removed paths, so the three-way base no longer recorded the deletion. The next sync took path 8 (remote-only change) and pulled the bookmark back from the remote. `mergeLocalIntoSyncFiles()` now keeps removed paths in the base until a successful push; successful switch pushes use `saveSyncState()`. When the base is already stale and the user edited bookmarks locally, sync path 8 pushes remote deletes instead of pulling (`localModifiedSinceSync`, `buildStaleBasePushChanges()`).
- **Gitea replace push left orphan folders**: The Contents-API commit fallback skipped file deletions (`content === null`), so profile transfer or replace push could add new folders while old ones remained on the remote. Fallback now commits one path at a time via `atomicCommit`, including deletes.
- **Stale “Last commit” in popup after Gitea sync**: When sync found no content changes (path 6), the stored commit SHA was not refreshed from the remote HEAD. Sync now updates `lastCommitSha` from the fetched remote when it differs from the stored base.
- **Popup conflict buttons said “GitHub” for non-GitHub profiles**: Push/pull labels and push-success message are provider-neutral (“Remote”).
- **Transfer merge mode**: Merge hint, preview warnings, and confirm dialog when the target already has remote data (duplicate-folder risk). Preview warns when the transfer result contains slug-collision folder pairs. Replace push runs a post-commit orphan sweep on the target remote. Connection test used form values while background sync read persisted settings (race/mismatch). First sync now passes connection fields to `bootstrapFirstSync`. Gitea writes use the Contents API instead of the batch Change Files endpoint. Sync/push paths share a Gitea Contents-API fallback when a write still fails.
- **Gitea push crash (`reading 'sha'`)**: Normalize Gitea API responses (`sha` / `id` / commit tree metadata) in `getLatestCommitSha`, `getCommit`, and `createOrUpdateFile`; cache commit tree SHA after Contents API writes so post-push state save does not fail on missing `tree.sha`.
- **Gitea sync in MV3 service worker**: Replaced dynamic `import()` of `debug-log.js` with static imports (dynamic import is blocked in ServiceWorkerGlobalScope).
- **Gitea sync after successful push (`Commit … has no tree SHA`)**: Gitea remote reads use the Contents API via `buildRemoteMaps()` with a ref cascade, bypassing unreliable git/trees metadata on self-hosted instances.
- **CI E2E**: Playwright extension fixture waits longer for the MV3 service worker and uses a 60s CI test timeout, fixing flaky `main tabs activate matching panels` setup failures.

## [2.8.0] - 2026-05-31 (*TARS*)

Reliability, performance and quality release (code-analysis Tiers 1–3). First published as a `2.8.0-beta` pre-release.

### Fixed
- **Sync aborted with "Receiving end does not exist"** ([#143](https://github.com/d0dg3r/GitSyncMarks/issues/143)): On Firefox (MV3 event page) and Chrome (MV3 service worker) the non-persistent background is terminated after ~30s of idle time. A `sync`/`push`/`pull`/`restore` that ran longer was killed mid-operation — the work was aborted (status stayed *"Not synced yet"*) and the popup's pending message rejected with **"Could not establish connection. Receiving end does not exist."**. New [`lib/keep-alive.js`](lib/keep-alive.js) periodically touches a lightweight extension API (`runtime.getPlatformInfo`) to reset the idle timer; the background ([`background.js`](background.js)) starts/stops it via a sync-activity listener ([`lib/sync-core.js`](lib/sync-core.js) `setSyncActivityListener`) for the full duration of every long operation, so syncs run to completion.
- **Large repos — truncated tree guard (data-loss prevention)**: [`lib/github-api.js`](lib/github-api.js) `getTree()` now reports GitHub's `truncated` flag, and [`lib/remote-fetch.js`](lib/remote-fetch.js) aborts the sync with a clear error instead of treating a partially-listed tree as if remote files were deleted (which could wipe remote data during cleanup).
- **Network and rate-limit handling**: `_fetch()` wraps connectivity failures into a typed `GitHubError` (`api_networkError`) and retries transient secondary rate limits with a bounded backoff driven by `Retry-After` / `x-ratelimit-reset` (`api_rateLimitExceeded`).
- **Stale-fetch guard no longer hides remote changes**: In [`lib/sync-core.js`](lib/sync-core.js) the remote-only path re-fetches a stable remote snapshot instead of silently returning **"Everything in sync"** when the branch HEAD advanced mid-fetch; if the remote keeps moving it asks the user to retry (`sync_remoteChangedRetry`).
- **Fewer false conflicts**: diffs and merge equality now compare bookmark JSON by canonical form (`contentEquals`), so cosmetic differences (key order, whitespace) no longer register as changes or conflicts. Array order (e.g. `_order.json`) stays significant.
- **Linkwarden auto-save tags**: `saveLink()` accepts both string and `{ name }` tag shapes, fixing a silent failure when auto-save mirrored bookmarks with default tags.

### Changed
- **`lib/github-repos.js`** now routes the `/user` and `/user/repos` calls through `GitHubAPI` (`getAuthenticatedUser()`, `listUserRepos()`) for shared error handling and rate-limit backoff.
- **Performance**: generated files (`README.md`, `bookmarks.html`, `feed.xml`, `dashy-conf.yml`) are only committed when their meaningful content changes (timestamps normalized); a push reuses the tree SHA produced by `atomicCommit` to skip a redundant `getCommit`; auto-sync coalesces overlapping runs so edits made during an in-flight sync are not dropped.
- **Storage**: `lastSyncFiles` no longer stores generated/settings files (smaller base state), and persisting it is quota-aware — on `QUOTA_BYTES` overflow the lightweight state is saved without the base map (next sync re-fetches; no data loss).
- **Accessibility**: settings tabs expose `tablist`/`tab`/`tabpanel` roles with arrow/Home/End keyboard navigation; the popup status area is an `aria-live` region; confirm/inline dialogs use `dialog`/`alertdialog` + `aria-modal`; the search popup adds `listbox`/`option` semantics with Up/Down/Enter selection.
- **i18n**: `applyI18n()` supports `data-i18n-aria-label`; search sync messages and header density/theme ARIA labels are localized (new `_locales/en` keys).
- **Tooling**: added `engines.node >= 20` and `.nvmrc`; release workflow gained a lint/typecheck/unit-test gate before building.

### Added
- **Unit tests**: `test/crypto.test.js`, `test/github-tree-batch.test.js`, `test/profile-manager.test.js`, `test/linkwarden-api.test.js`, plus canonical-diff/`contentEquals` and `mergeOrderJson` edge-case coverage (104 → 110 cases).

## [2.7.3] - 2026-05-15 (*Spock*)

### Fixed
- **Popup status after sync** ([#128](https://github.com/d0dg3r/GitSyncMarks/issues/128)): clear `lastError` when `sync()` completes successfully on no-change paths so a stale **“Failed to fetch”** line does not reappear after **“Everything in sync”** until the next failed request ([PR #129](https://github.com/d0dg3r/GitSyncMarks/pull/129), thanks [@katiras](https://github.com/katiras)).

### Changed
- **Developer documentation (Cursor MCP)**: Committed [`.cursor/mcp.json`](.cursor/mcp.json) ships an empty `mcpServers` object; copy-paste **reference JSON** for [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp) and [Firefox DevTools MCP](https://github.com/mozilla/firefox-devtools-mcp) is in [docs/TESTING.md](docs/TESTING.md). Document **user-wide** `~/.cursor/mcp.json` (Linux/macOS) or `%USERPROFILE%\.cursor\mcp.json` (Windows) versus a **per-project** `.cursor/mcp.json`, and avoid registering the same MCP server names in both. [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) updated accordingly.

### Added
- **What's new** (`lib/whats-new.js`): [2.7.3] overlay copy (popup sync-status fix + Cursor MCP contributor note).

## [2.7.2] - 2026-04-26 (*Spock*)

### Added
- **`lib/storage-keys.js`**: single source for `STORAGE_KEYS` and `LOCAL_STORAGE_KEYS`; `lib/context-menu-defaults.js` for default context menu data and `ensureContextMenuItemDefaults()`.
- **`jsconfig.json`** + `npm run typecheck`: TypeScript `checkJs` on selected `lib` modules; `global-extension-ambient.d.ts` for the `browser` name when typechecking; `@types/chrome` as a dev dependency.
- **Unit tests**: `test/storage-keys.test.js`, `test/context-menu-defaults.test.js`.
- **ESLint** (app code only): `no-empty` and `no-useless-catch` as **errors** for `lib/`, `options/`, and root page scripts; CI runs `npm run typecheck` after lint.
- **Developer tooling**: Optional [`.cursor/mcp.json`](.cursor/mcp.json) for [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp) and [Firefox DevTools MCP](https://github.com/mozilla/firefox-devtools-mcp) in Cursor; docs in [docs/TESTING.md](docs/TESTING.md), [CONTRIBUTING.md](CONTRIBUTING.md), and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (MCP is additive; Playwright E2E remains the regression suite).

### Changed
- **Options page**: `options/help-shortcuts.js` (Help tab shortcuts) and `options/factory-reset.js` (data reset) extracted from `options.js`.
- **Context menu**: `setupContextMenus` is `async` and uses `contextMenus.removeAll` via a Promise wrapper; duplicate default-menu merge logic removed in favor of `ensureContextMenuItemDefaults()`.

### Fixed
- **Context menu (MV3)**: The full static context menu (visibility and order) is rebuilt on every service worker start and on browser `runtime.onStartup`, not only on `onInstalled` or when `contextMenuItems` changes. Previously, right‑click could show an incomplete menu until a toggle in options forced `setupContextMenus()`; options UI already merged missing items for display, which did not persist a rebuild by itself. Storage `onChanged` now also reacts to `contextMenuSubmenus` and `linkwardenEnabled` so those updates stay in sync without relying only on the options message.
- **Context menu: dynamic “Cannot find menu item” / uncaught `update`**: Dynamic submenus (open-all, quick folders, folder tree, profiles) can run while static items are being rebuilt, or can target parents the user has turned off in **Menu → Visibility and order** — both caused Chrome console spam and a rejected `contextMenus.update` on `gitsyncmarks-sep-quick`. Fixes: a `staticContextMenuReady` flag until static `create` is complete, coalesced `setupContextMenus` runs, skipping dynamic work per disabled `contextMenuItems` id, and promise-safe `contextMenus.update` for the quick-folder separator.
- **Context menu — “Add to folder” tree (MV3)**: In Manifest V3, `contextMenus.create` is not synchronous; the dynamic bookmark-folder tree previously created children in the same turn as a parent, so Chrome often reported "Cannot find menu item with id" for the parent id. Dynamic `create` now goes through a shared `contextMenuCreateAsync` helper with depth-first `async/await` so every parent is registered before its submenus, separators, and "add here" entries.
- **Context menu — static tree (MV3)**: The same `contextMenuCreateAsync` helper is used for the static right-click menu. `setStaticContextMenuReady(true)` runs only after each `create` has completed, so the dynamic pass does not attach to parents that are not registered yet. `setupContextMenus()` uses one `try/catch` for `removeAll`, `storage.sync.get`, defaults merge, and all `create` calls, so a rejected read or a thrown merge does not become an unhandled promise rejection; failures leave the static ready flag `false` and are logged.
- **CodeQL / Code Scanning**: Pinned third-party actions in [`.github/workflows/release.yml`](.github/workflows/release.yml) to full commit SHAs (`actions/unpinned-tag`). Hardened [`e2e/helpers/repo-reset.js`](e2e/helpers/repo-reset.js) with `fs.mkdtempSync` for the clone directory, `execFileSync('git', …)` instead of shell `execSync`, and validation of test repo owner/name (`js/insecure-temporary-file`, `js/indirect-command-line-injection`).

## [2.7.1] - 2026-03-28 (*Spock*)

### Improved
- **Onboarding / large-repo diagnostic**: `scripts/test-onboarding-rate-limit.js` adds `--parallel-only` and `--sequential-only` (single API pass). Default two-pass mode warns when simulating very large bookmark counts. New `npm run test:onboarding-scale` entry point; `e2e/README.md` documents simulating ~5000 bookmarks against a disposable GitHub repo.
- **`npm run test:onboarding-scale` provisions the repo**: passes `--ensure-repo` — **DELETE** `GITSYNCMARKS_GITHUB_REPO` if it exists, then **POST /user/repos** (or org equivalent) to recreate it. Override with `--no-ensure-repo`. Classic PATs need **`delete_repo`**; see `.env.example` and `e2e/README.md`.
- **`npm run verify-test-repo`**: reads `main`’s recursive git tree via the GitHub API, prints blob count, checks required `bookmarks/` layout, optional `--min-bookmarks N` and `--verbose` (`scripts/verify-test-repo.js`, `e2e/README.md`).

### Fixed
- **`test-onboarding-rate-limit.js --reset`**: Repo reset uses a single commit whose tree is Git’s canonical empty tree (`4b825dc642cb6eb9a060e54bf8d69288fbee4904`), avoiding `422 GitRPC::BadObjectState` and failed chunked deletes on large bookmark trees.
- **Large pushes / onboarding speed & secondary rate limits**: `atomicCommit` no longer issues one `POST /git/blobs` per file. New/changed files are sent as **`content` on `POST /git/trees`** in layered batches (`lib/github-tree-batch.js`, max ~400 entries or ~28 MiB per request). GitHub creates blobs server-side, so a ~5000-file first push is ~13 tree calls plus commit/ref instead of ~5000 blob calls — much faster and far less likely to hit secondary limits. The onboarding diagnostic script’s `--parallel-only` path matches this behavior (`docs/SYNC-LOGIC.md`, `e2e/README.md`, `docs/ARCHITECTURE.md`).

## [2.7.0] - 2026-03-28 (*Spock*)

### Changed
- **CI**: CodeQL workflow uses `github/codeql-action` v4, runs JavaScript actions on Node 24 (`FORCE_JAVASCRIPT_ACTIONS_TO_NODE24`), and sets `CODEQL_ACTION_FILE_COVERAGE_ON_PRS` so PR analyses keep file coverage after GitHub’s April 2026 default change. The main CI workflow sets the same Node 24 opt-in for checkout/setup-node; optional Playwright jobs run smoke and options UI tests on push/PR to `main`.
- **Extension short description (`extDescription`)**: Matches the ≤132-character Chrome Web Store summary from `store-assets/chrome-*.md` in all 12 locales; `package.json` `description` uses the English line so npm metadata stays aligned. Spanish and Polish store summaries were tightened by one word each (“Sinergia Linkwarden…”, “…i app…”) so the string stays within the 132-character store limit.
- **Firefox manifest description**: `manifest.firefox.json` uses `__MSG_extDescriptionFirefox__`; each locale adds `extDescriptionFirefox` with the AMO summary from `store-assets/firefox-*.md` (up to 250 characters), separate from the Chrome-oriented `extDescription`.

### Fixed
- **Duplicate folders (GitHub / toolbar)**: When the repo or browser had multiple sibling folders with the same display title (e.g. several “GitHubRepos (user)” or “Development” trees), serialization and `fileMapToBookmarkTree` now merge them into one logical folder so suffix paths (`development-2`, `githubrepos-user-3`, …) stop multiplying across syncs.
- **Duplicate bookmark prevention**: Hardened `_order.json` deserialization, three-way merge, and serialization to prevent doubled bookmark entries when the order file contains repeated keys — addresses intermittent "whole tree doubled" issue.
- **GitHub API rate limits on large repos**: Blob downloads for pull, history preview, and restore now run in batches of five concurrent `getBlob` calls (instead of unbounded parallelism) to avoid secondary rate-limit errors. `fetchRemoteFileMapAtCommit` also caches the result briefly when the same commit is requested again. HTTP **429** responses map to the same user-facing rate-limit message as **403** rate limits.
- **Linkwarden auto-mirroring**: `mirrorToLinkwarden` was never executing because it referenced undefined `STORAGE_KEYS` constants. Rewrote to fetch Linkwarden settings directly from storage.
- **Duplicate event listeners in options**: Eight controls had their `change` listeners registered twice, causing `saveSettings()` to fire redundantly on every change. Removed duplicate registrations.
- **Options page**: Sub-tab clicks no longer throw when the target has no `data-subtab` (Help quick links and “Customize shortcuts” reused `sub-tab-btn` without a matching `subtab-*` panel). `applyI18n()` skips `<select>` nodes for plain `data-i18n` text updates so option lists are never cleared by mistake.
- **Options page robustness**: Main tab switching guards missing `#tab-*` panels. The document-level folder-browser dismiss listener and folder UI no longer assume non-null nodes. Module-level `change`/`click` listeners use optional chaining so a missing control does not abort the rest of the options script.
- **Build**: Unpacked Chrome/Firefox packages copy the `options/` directory so modular Settings scripts load correctly.
- **push() / sync() error handling**: Removed dead `settings` reference in `push()` `catch`; hoisted `profileId` in `pull()`/`sync()` so `catch` can call `setSyncState` without `ReferenceError`.
- **Firefox — Sync History layout**: History rows use a single-row four-column grid (date, SHA, message, and an actions column with Preview + Restore or the “current” badge, right-aligned). A previous layout attempt let the actions column’s min-content width exceed the card so the Restore button could paint outside the card; card and list still use horizontal overflow containment as a safeguard.
- **Options — Sync History SVG icons**: Preview, Restore, and current-commit SVG icons are now mounted via `DOMParser` + `replaceChildren` instead of `innerHTML`, eliminating security-linter warnings.

### Improved
- **Debug log performance**: Cached the debug-log enable flag in memory with a `storage.onChanged` listener, eliminating an async storage read on every `log()` call.
- **Code deduplication**: Extracted shared `getRootFolderIdForRole` and `findOrCreateFolder` into `lib/bookmark-helpers.js` (previously duplicated in `github-repos.js` and `linkwarden-sync.js`). Consolidated repeated orphan-subfolder scanning and generated-file filter logic in the serializer and sync engine.
- **Architecture modularization**: Split large modules into focused files — `sync-engine.js`, `context-menu.js`, and `options.js` use barrel re-exports; options UI logic lives under `options/` (wizard, profiles, Linkwarden, history, settings, context-menu config). See `docs/ARCHITECTURE.md`.
- **Linkwarden screenshot delay**: Reduced the fixed 10-second screenshot upload delay to 5 seconds; now configurable via `screenshotDelayMs` constructor option.
- **Theme listener cleanup**: Replaced deprecated `MediaQueryList.removeListener` with standard `removeEventListener`.
- **CSS cleanup**: Removed dead `#tab-sync` selectors, merged duplicate `.context-menu-item-row` and `.btn-danger` rule blocks.
- **CSS architecture**: New root-level [`shared.css`](shared.css) holds the shared light/dark color palette (`--color-*`), universal reset, base `body` typography, `.btn` / `.btn-primary` / `.btn-secondary`, `@keyframes spin`, and `--focus-ring`. Extension pages load `ui-density.css` → `shared.css` → their page stylesheet to avoid duplicating theme tokens and button rules across options, popup, search, and Linkwarden save.
- **Options header**: Language dropdown uses short codes (EN, DE, …) with full names on hover; density (S/M/L) and theme (Auto / Dark / Light) use matching segmented controls and uniform control height; theme uses inline SVG icons instead of a single cycle letter.
- **Menu tab (visibility & order)**: Tighter list layout — smaller row padding, reduced gaps between rows and category headers, no extra row margin stacking with flex `gap`, slightly smaller labels/toggles/reorder buttons, and a smaller reset button top margin.
- **Sync History (Settings)**: Column headers for date, commit hash, **Client** (device id parsed from GitSyncMarks commit subjects; full subject on hover), and a screen-reader **Actions** column. One grid row per commit so values align under headers; preview/restore icons sit in the last column. The active commit shows a checkmark icon plus the “current” label.
- **What’s new (toolbar popup)**: Detects popup context (`whats-new-overlay--popup`), uses compact typography and four short bullets so the dialog usually fits without scrolling; Settings page keeps the larger panel.
- **What’s new copy**: v2.7.0 bullets now focus on user-visible improvements (Sync History, restore/diff preview, duplicate fix, UI density & theme) and no longer mention CI internals.
- **Store listings & screenshots**: All 12-language Chrome and Firefox store descriptions highlight Sync History, restore, and the duplicate fix. Screenshots regenerated with a new Sync History panel (slot 5, renumbering search through wizard to 6–11); meta checklists and README Visual Tour updated to match.

### Removed
- **Debug telemetry**: Removed `postAgentDebugLog` function and all call sites from `background.js` (hardcoded localhost POST leftover from debugging).
- **Dead code**: Removed unused `debounce` from the context-menu handler path, unused `getLanguage` import from `options.js`, and redundant `catch(err) { throw err }` in `bootstrapFirstSync`.

### Added
- **What's new after update**: After an extension update, a dismissible “What’s new” panel appears once when you open the toolbar popup or Settings (skipped on brand-new install so onboarding stays first).
- **Sync history / rollback**: Browse recent sync commits in the Backup tab and restore bookmarks from any previous version. One-click "Undo last sync" reverts to the pre-sync state without navigating commit history.
- **Diff preview**: "Preview" button on each history entry shows a structured diff (added, removed, changed bookmarks) before restoring, so users can make informed decisions. The preview opens inline under that commit; Added and Removed are shown side by side with collapsed sections by default. Each row also offers **Restore** using a two-click confirmation on the same button (label switches to “Click again to confirm”) instead of a browser dialog.
- **Unit tests**: Expanded `test/` directory with `serializer.test.js` (slugify, shortHash, generateFilename, contentHash, bookmarkTreeToFileMap, fileMapToBookmarkTree, fileMapToMarkdown, fileMapToNetscapeHtml) and `sync-diff.test.js` (computeDiff, mergeDiffs), plus additional suites (`sync-commit-message`, `merge-order`, `dedupe`, `whats-new`). Total 65 tests covering serialization, deserialization, export, diff, merge, and related helpers.
- **UI Density**: Three-level density setting (Compact / Medium / Large) via S / M / L selector in the options header. Applies to all extension surfaces (options, popup, search, Linkwarden save). Stored in `chrome.storage.sync` and synced across devices. CSS tokens in `ui-density.css` control typography, spacing, and control sizes globally.

## [2.6.2] - 2026-03-08 (*Link*)

### Fixed
- **Context Menu stability**: Implemented a rebuilding lockout and debouncing mechanism (`refreshContextMenuDynamicItemsDebounced`) to prevent "duplicate id" errors during high-frequency bookmark events.
- **Context Menu reliability**: Fixed unhandled promise rejections in context menu action handlers by adding proper error boundaries and debug logging.

### Improved
- **Enhanced Sync Visibility**: Replaced the red `!` badge with an orange one and added a descriptive tooltip on hover (e.g., "Sync Error: [message]") to avoid confusion with browser permission warnings ("Wants access to this site").

## [2.6.1] - 2026-03-07 (*Link*)

### Fixed
- **Firefox Linkwarden permissions**: Resolved "Host permission denied" error in Firefox Manifest V3 by fixing lost user gesture context during permission requests and adding missing host patterns to `manifest.firefox.json`.
- **Website Banner**: Updated website promo banner and meta tags to use the Linkwarden-branded marquee tile, matching the project README.

### Improved
- **Store Descriptions**: Standardized and synchronized feature descriptions (Linkwarden, Smart Search, Wizard) across all 12 supported languages for Chrome and Firefox.
- **Chrome Marquee Tile**: Added dedicated 1400x560 promo marquee asset (no alpha) for Chrome Web Store compliance.

## [2.6.0] - 2026-03-07 (*Link*)

### Migration
- **No breaking changes**: Core bookmark sync remains fully compatible with existing v2.5.x repositories.
- **Linkwarden**: New integration requires manual configuration in the Linkwarden settings tab (URL & API Key).

### Added
- Linkwarden integration — context menu Save to Linkwarden, options tab, tags, screenshots
- Smart Search — lightning-fast search interface with theme support and keyboard navigation
- Setup Wizard — guided onboarding for tokens and repository configuration
- Enhanced README.md — comprehensive feature documentation and visual tour

## [2.5.4] - 2026-03-06 (*Cortana*)


### Fixed

- **Onboarding rate limiting** ([#51](https://github.com/d0dg3r/GitSyncMarks/issues/51)): Initial sync blob uploads are now created in parallel batches of 5 instead of sequentially. This is ~3× faster and prevents hitting GitHub secondary rate limits during first sync.
- **Sync lock stuck after error**: `checkStorageQuota()` was called before the `try` block in `sync()`, so any error it threw left `isSyncing = true` permanently, blocking all future syncs with "Sync already in progress". The call is now inside the `try/finally` block.
- **`checkStorageQuota` undefined**: The function was called but never defined in `sync-engine.js`. Added the missing implementation (checks Chrome storage quota and logs a warning when below 20%).
- **Stale sync state after repo change**: `saveProfile()` only cleared `lastCommitSha` / `lastSyncFiles` when the file *path* changed, not when the repo owner or name changed. Reconnecting to a new or recreated repo with the same name would carry over old commit SHAs, breaking the wizard. State is now cleared whenever owner, repo name, or path changes.

### Improved

- **Wizard sync progress**: The onboarding wizard now shows a unified status area (below the action buttons) for all states — loading (spinner + animated phase messages + elapsed seconds counter), success, and error — in a single consistent box instead of two separate areas.
- **Onboarding sync timing**: Bookmark count and both estimated and actual sync duration are logged to the extension debug log after first sync completes (visible in Service Worker DevTools).
- **Internationalization (i18n)**: Added full localization for all 12 supported languages to the onboarding wizard phases and the new "Restart Wizard" card in the Help tab.
- **Wizard discoverability**: The Setup Wizard can now be easily restarted from the Help tab via a prominent restart card, making it easier for users to reconfigure their connection.

### Added

- **Wizard Restart Card**: A new interactive card in the Help tab that displays the current connection status and allows one-click access to the Setup Wizard for reconfiguration.

## [2.5.3] - 2026-03-02 (*Cortana*)

### Added

- **Dynamic Folders (context menu)**: New "Add to Folder..." recursive submenu in the context menu lets you add a bookmark directly to any folder. Added an "Add to this folder" entry at the top of submenus to allow direct parent selection.
- **Browser-Native Naming**: Synced root folders ("Toolbar" and "Other") now automatically use browser-native names (e.g., "Bookmarks Bar" vs. "Bookmarks Toolbar") based on whether you are using Chrome or Firefox.
- **Improved Context Menu Filtering**: The "Add to Folder..." menu is now filtered to only show sync-active root folders, providing a more focused user experience.
- **Sync Now in Search**: New "Sync Now" button in the search popup header allows triggering a sync directly without opening the main popup.
- **Search UI Redesign**: Redesigned the search popup header with unified styling for Sync and Close buttons, improved spacing, and better visual alignment.
- **Full Translation**: The context menu and search UI are now fully translated into all 12 supported languages.
- **Mobile App Info**: Added an explicit note in the Options -> About tab for Android users, clarifying that Firefox for Android does not support direct bookmark integration and directing them to the companion app.
- **Pinned Quick Folders (context menu)**: Up to 3 profile-specific folders can now be pinned in Files -> Settings and used as one-click `Add to ...` entries in the right-click context menu.
- **Open All from Folder (context menu)**: New submenu to open bookmark folders directly; safety guard requires a second click within 15 seconds when folder tab count exceeds the configured threshold.
- **Bookmark search shortcut from context menu**: New `Search Bookmarks` entry opens a dedicated search popup window with local bookmark search and clickable result list.
- **Files -> Settings tools card**: New UI block for context-menu quick-folder setup and open-all threshold configuration.

### Changed

- **Search highlighting**: The search text is now visually highlighted within titles and URLs in the search popup results.
- **Context menu refresh behavior**: Dynamic sections (quick folders, open-all folder list, profile entries) now refresh when bookmarks or active profile data changes.
- **Bookmark search popup polish**: Search popup now follows the extension theme (`auto/light/dark`), uses improved dark-mode button contrast, moves close to a compact top-right icon control, closes via both button and `Esc`, and replaces the old clear button with an inline `X` control in the search field.
- **E2E smoke test robustness**: Settings-sync smoke test now validates disabled/enabled button states around client-name requirement instead of clicking disabled actions

## [2.5.2] - 2026-02-27 (*Cortana*)

### Fixed

- **Orphan subfolders in generated files**: README.md, bookmarks.html, feed.xml, and dashy-conf.yml now include subfolders that exist in the file map but are not listed in the parent folder's `_order.json`. Previously only the tree builder handled such orphans; all generators now scan for and include them (handles manually created folders, corrupted `_order.json`, or migration from older formats)

### Changed

- **Extension icon**: Toolbar icon uses sync logo (assets/sync_logo.png) with transparent background, no border, max size; app UI keeps original logo (logo-source.png)
- **Website layout**: Extension and App tabs unified — intro removed; menu first; badges and ZIP/APK text below; layout matches across both tabs
- **Website navigation**: Docs link removed from quick-nav (still in footer); download buttons no longer duplicated in extension tab
- **README**: "Load from source" section added — load unpacked from `build/chrome/` (not project root) because Chrome rejects directories containing `_site/`
- **Settings sync UI**: Import & Apply, Sync current to selected, and Create my client setting buttons are disabled until a client name is set; password entered for Import/Sync/Create is automatically saved as the encryption password; layout: Client name + Create in one row, Refresh + Dropdown + Import + Sync in one row under "Available settings in repository"
- **Help tab**: "Start setup wizard" button added to Getting Started section — launches the onboarding wizard from Help

## [2.5.1] - 2026-02-25 (*Cortana*)

### Fixed

- **Password dialog placement**: Password prompt for Settings sync actions (Import & Apply, Sync current to selected, Create my client setting) now appears in the Settings sub-tab instead of the Export/Import sub-tab

## [2.5.0] - 2026-02-23 (*Cortana*)

### Added

- **Context menu**: Right-click on any page or link — Add to Toolbar, Add to Other Bookmarks, Sync Now, Switch Profile, Copy Favicon URL, Download Favicon; auto-syncs after adding; new permissions: `contextMenus`, `activeTab`, `scripting`, `downloads`
- **Profile switching via context menu**: Switch between profiles directly from the right-click menu — active profile shown with radio check; submenu updates dynamically when profiles are added, renamed, or deleted
- **Favicon tools**: Copy any site's favicon URL to clipboard or download it as PNG — uses the browser's `tab.favIconUrl` with Google favicon service fallback (`s2/favicons`)
- **8 new languages**: Portuguese (Brazil), Italian, Japanese, Chinese (Simplified), Korean, Russian, Turkish, Polish — extension now supports 12 languages total; auto-detection improved for regional locales (pt_BR, zh_CN)
- **Dynamic keyboard shortcuts**: Shortcut keys displayed from `chrome.commands.getAll()` instead of hardcoded; "Customize shortcuts" button opens the browser's native shortcut settings
- **Factory reset**: "Reset all data" button in Files → Settings — clears all profiles, tokens, and settings (browser bookmarks are preserved); two-step confirmation dialog
- **Folder browser**: Browse repository folders to select the sync path — no more manual typing; available in GitHub → Connection next to the File Path input; navigate into subfolders or select with one click
- **CI screenshot workflow**: GitHub Actions workflow (`screenshots.yml`) to auto-generate store screenshots for all 12 languages; manual trigger via `workflow_dispatch`; commits updated images back to the repo

### Changed

- **Feature lists reordered**: README and store listings now sorted by user interest — leading with unique selling points (No middleman, per-file storage, three-way merge)
- **"No server needed" renamed to "No middleman"**: More precise wording — the extension communicates directly with the GitHub API, no third-party server or backend involved

## [2.4.0] - 2026-02-19 (*R2-D2*)

### Added

- **RSS feed export**: New generated file `feed.xml` (RSS 2.0) — each bookmark becomes an `<item>` with title, URL, and folder as category; subscribable in any RSS reader; enables automations (Slack, IFTTT, n8n); works as live feed via GitHub Pages or raw URL
- **Generated files mode selector**: Each generated file (README.md, bookmarks.html, feed.xml) can be set to **Off**, **Manual**, or **Auto** individually; "Generate now" button triggers manual generation and push; backward-compatible with existing boolean settings
- **Settings sync to Git**: Optional encrypted settings file in the repo — syncs extension settings (profiles, tokens, preferences) across devices; AES-256-GCM encrypted with user password; password stored locally per device; auto-push on every sync, auto-pull on pull/sync; supports **Global** mode (shared `settings.enc`) and **Individual** mode (device-specific `settings-{id}.enc`); import settings from other devices in individual mode
- **Backlog voting awareness**: "Vote on backlog" button in Help tab quick links; poll link in README

### Changed

- **Options reorganized**: Reduced from 6 tabs to 5 — Backup and Automation merged into new **Files** tab; sub-tab navigation for GitHub (Profile, Connection, Repos) and Files (Generated, Settings, Export/Import, Git Add); Help quick links restyled as pill buttons
- **Debug Log moved**: Debug Log section moved from Help tab to Sync tab (where sync diagnostics belong)
- **Generated files UI**: Checkbox toggles replaced by dropdown selectors (Off / Manual / Auto) with per-file control; dashy-conf.yml added as fourth generated file
- **GitHub Repos Folder**: Moved to GitHub tab → Repos sub-tab

## [2.3.0] - 2026-02-19 (*Data*)

### Added

- **Encrypted settings export**: Password-protected export for secure backup; PBKDF2 + AES-256-GCM; two buttons (plain JSON / encrypted .enc); import supports both formats and prompts for password when needed

### Changed

- **Options tab label**: "Synchronization" tab shortened to "Sync" in all languages (en, de, fr, es)
- **Store screenshots**: Popup uses crop method (left-half only) to avoid stretching; Options tabs use default resize; light/dark mode displayed correctly side by side (1280×800)
- **Import hints**: Bookmark import clarifies it affects the active profile; Settings import clarifies it affects all profiles
- **Popup**: Force push/pull buttons disabled during sync; conflict detection uses `result.conflict` (language-independent)
- **Options**: Profile buttons DRY helper `setProfileButtonsEnabled()`
- **Automation tab**: Copy buttons (JSON, gh command); "Create file in repo" block; parameter table; subfolder example; Raw workflow link; section/folder terminology
- **Help tab**: Quick Links (Documentation, Discussions, Report Issue) as button row at top; removed redundant Links accordion; aligned card styling with other tabs
- **Theme selector**: Single cycle button (A → Dark → Light → A) replaces three separate buttons; icon and tooltip reflect current mode; A and moon icon in white for dark mode
- **Auto-save**: GitHub tab (token, owner, repo, branch, filepath, profile switch) and Sync tab (all dropdowns, toggles, generated files) save automatically on change; Save buttons removed
- **GitHub Repos Folder**: Moved from GitHub tab to Sync tab (later moved to GitHub → Repos sub-tab in v2.4.0)
- **Save feedback layout**: Save result integrated into cards with top border instead of standalone area

## [2.2.1] - 2026-02-19

### Added

- **Debug Log commit hashes**: Sync diagnostics now include 7-char commit SHAs (base, remote, saved) at key points for easier troubleshooting of state-regression and stale-fetch issues

### Changed

- **Profile dialogs**: Add, Rename, Delete use inline dialogs instead of native `prompt()` / `confirm()`
- **Onboarding**: Create folder and Pull use inline dialogs instead of `confirm()`
- **Error messages**: Inline message area instead of `alert()` for validation and other errors
- **Path change hint**: When saving a changed File Path, a hint is shown: "On next sync a conflict may occur. Use GitHub → Local to adopt the remote state."

### Fixed

- **Sync feedback message**: After a merge with push or pull, the popup now shows "Push success" or "Pull success" instead of "All in sync"
- **State regression**: Prevented overwriting local state with stale cached remote data; added verification before path-8 pull and `cache: no-store` for GitHub API requests

## [2.2.0] - 2025-02-15

### Added

- **Auto-save on switches**: Toggles (GitHub Repos, auto-sync, sync on startup/focus, profile switch without confirm) save automatically on change; no need to click Save for switch changes
- **Auto-save before actions**: "Update GitHub Repos" and "Test Connection" save current settings before running, so state is never lost
- **GitHub Repos folder**: Auto-generated folder with all user repos as bookmarks (public/private); toggle, configurable position (toolbar/other), manual refresh; folder preserved on pull when not in Git; changes synced via normal bookmark sync
- **Multiple profiles**: Work and personal bookmark sets with separate GitHub repos; up to 10 profiles; switching replaces local bookmarks with the selected profile's data
- **Onboarding**: Test Connection checks the target path; offers to create the folder structure when empty, or to pull existing bookmarks when found
- **Profile Add**: When adding a new profile, automatically switch to it for immediate configuration
- **Spinner**: Loading indicators during profile switch and Test Connection
- **Keyboard shortcuts**: Quick sync (Ctrl+Shift+.), open options (Ctrl+Shift+,); customizable in browser extension settings
- **Help tab**: New tab in options with keyboard shortcuts and main features overview (popup, profiles, auto-sync, conflicts)
- **French and Spanish**: New languages (Français, Español) in the language selector
- **Profile limit display**: Shows current/max profiles (e.g. 3/10) in the Profile card; Add button disabled when limit reached

### Fixed

- **Settings import**: Restores `profileSwitchWithoutConfirm` and per-profile GitHub Repos fields (`githubReposEnabled`, `githubReposParent`, `githubReposUsername`) on round-trip

### Changed

- **Backup tab**: Compact design matching Automation (single card, automation-block style); shorter i18n texts (EN/DE/FR/ES); equal spacing for Import/Export buttons
- **Help tab**: Collapsible accordion sections; "Why does sync sometimes take long?" moved to position 2; only Getting Started and Links open by default; compact styling
- **Options tabs**: All tabs (GitHub, Sync, Backup, Automation, Help, About) use consistent compact styling — reduced padding, margins, font sizes
- **Contributors**: Updated Special Thanks to Patrick W., Gernot B.
- **Profile switch**: Inline confirmation instead of `confirm()`; optional toggle "Switch without confirmation"
- **Profile layout**: Redesigned Profile card (label, dropdown, actions, toggle, inline confirmation)
- **Popup**: Restructured layout — profile dropdown in header; simplified status area (status line + meta); theme-aware spinner; compact footer; auto-sync and countdown on one line
- **Pull success message**: Shortened to "Loaded from GitHub." / "Von GitHub geladen."
- **Options header**: Language label removed; dropdown only

## [2.1.2] - 2025-02-13

### Added

- **Store buttons in README**: Chrome Web Store and Firefox Add-on badges with direct links
- **Testing guide** ([docs/TESTING.md](docs/TESTING.md)): Instructions for Chrome, Firefox desktop, and Firefox Android

### Changed

- **Responsive mobile layout** for Firefox Android: Popup and options page adapt to narrow viewports; tab bar scrolls horizontally; header stacks on small screens

## [2.1.1] - TBD

### Changed

- **New icon**: Updated logo (blue bookmark + green sync arrow on black background) across extension, store assets, and favicons

## [2.1.0] - 2025-02-10

### Added

- **Sync profiles**: Presets for real-time (1 min), frequent (5 min), normal (15 min), and power-save (60 min) sync — each with tuned debounce delay
- **Custom sync profile**: Manual interval and debounce settings
- **Sync on browser start**: Optional automatic sync when the browser starts
- **Sync when browser gains focus**: Optional sync when switching back to the browser (with 60s cooldown)
- **Commit link in popup**: Last commit hash shown as a clickable link to GitHub
- **Next sync countdown**: Countdown timer until the next periodic sync (when auto-sync is on)
- **Theme selector**: Light, dark, or auto (system) — applies to options page and popup
- **Pre-release workflow**: Tags like `v2.1.0-pre.1`, `v2.1.0-alpha.1`, `v2.1.0-beta.1`, `v2.1.0-rc.1` create GitHub Pre-releases
- **Language selector** in options header (moved from Settings tab)

### Changed

- **Project renamed**: BookHub → GitSyncMarks
- **Firefox**: New extension ID `gitsyncmarks@d0dg3r` — existing Firefox users must uninstall the old extension and install the new one
- **IndexedDB migration**: Automatic migration from `bookhub-keys` to `gitsyncmarks-keys` — existing users keep their token without re-entering it
- **Options tabs**: Reorganized into GitHub, Synchronization, Backup, Automation, About
- **Backup tab**: Redesigned with clearer block layout, descriptions per action, file picker with chosen filename display
- **Last data change**: Popup shows "Last data change" instead of "Last sync" when changes were pushed
- **Debounce**: Configurable per profile; max-wait cap prevents indefinite deferral (30s or 6× debounce)
- **package.json**: Version kept in sync with manifest for releases

## [2.0.1] - TBD

### Fixed

- False merge conflicts when two devices edit the same folder concurrently (`_order.json` content-level merge)
- Hardened GitHub Action inputs for automation workflow
- Updated Firefox manifest and i18n
- Updated store screenshots

## [2.0.0] - TBD

### Added

- Per-file bookmark storage (one JSON file per bookmark)
- Three-way merge sync
- Firefox support
- Automation via GitHub Actions
- Cross-browser build system

## [1.5.0] - TBD

### Added

- Token encryption at rest (AES-256-GCM)
- Token moved to local storage

## [1.4.0] - TBD

### Added

- Tabbed options page
- Import/export of bookmarks
- GitHub project links
- Improved description

## [1.3.0] - TBD

### Added

- Multilanguage support (i18n) with manual language selection

## [1.2.0] - TBD

### Added

- Chrome Web Store preparation
- Privacy policy

## [1.1.0] - TBD

### Added

- Open source (MIT license)
- English translation

## [1.0.0] - TBD

### Added

- Initial release: bookmark sync with GitHub

[Unreleased]: https://github.com/d0dg3r/GitSyncMarks/compare/v3.2.0...HEAD
[3.2.0]: https://github.com/d0dg3r/GitSyncMarks/compare/v3.1.1...v3.2.0
[3.1.1]: https://github.com/d0dg3r/GitSyncMarks/compare/v3.1.0...v3.1.1
[3.1.0]: https://github.com/d0dg3r/GitSyncMarks/compare/v3.0.10...v3.1.0
[2.7.0]: https://github.com/d0dg3r/GitSyncMarks/compare/v2.6.2...v2.7.0
[2.6.2]: https://github.com/d0dg3r/GitSyncMarks/compare/v2.6.1...v2.6.2
[2.6.1]: https://github.com/d0dg3r/GitSyncMarks/compare/v2.6.0...v2.6.1
[2.6.0]: https://github.com/d0dg3r/GitSyncMarks/compare/v2.5.4...v2.6.0
[2.5.4]: https://github.com/d0dg3r/GitSyncMarks/compare/v2.5.3...v2.5.4

[2.5.3]: https://github.com/d0dg3r/GitSyncMarks/compare/v2.5.2...v2.5.3
[2.5.2]: https://github.com/d0dg3r/GitSyncMarks/compare/v2.5.1...v2.5.2
[2.5.1]: https://github.com/d0dg3r/GitSyncMarks/compare/v2.5.0...v2.5.1
[2.5.0]: https://github.com/d0dg3r/GitSyncMarks/compare/v2.4.0...v2.5.0
[2.4.0]: https://github.com/d0dg3r/GitSyncMarks/compare/v2.3.0...v2.4.0
[2.3.0]: https://github.com/d0dg3r/GitSyncMarks/compare/v2.2.1...v2.3.0
[2.2.1]: https://github.com/d0dg3r/GitSyncMarks/compare/v2.2.0...v2.2.1
[2.2.0]: https://github.com/d0dg3r/GitSyncMarks/compare/v2.1.2...v2.2.0
[2.1.1]: https://github.com/d0dg3r/GitSyncMarks/compare/v2.1.0...v2.1.1
[2.1.0]: https://github.com/d0dg3r/GitSyncMarks/compare/v2.0.1...v2.1.0
[2.0.1]: https://github.com/d0dg3r/GitSyncMarks/compare/v2.0.0...v2.0.1
[2.0.0]: https://github.com/d0dg3r/GitSyncMarks/compare/v1.5.0...v2.0.0
[1.5.0]: https://github.com/d0dg3r/GitSyncMarks/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/d0dg3r/GitSyncMarks/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/d0dg3r/GitSyncMarks/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/d0dg3r/GitSyncMarks/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/d0dg3r/GitSyncMarks/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/d0dg3r/GitSyncMarks/releases/tag/v1.0.0
