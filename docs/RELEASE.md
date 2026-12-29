# GitSyncMarks — Release Process

For a detailed list of changes per version, see [CHANGELOG.md](../CHANGELOG.md).

## Versioning Strategy

GitSyncMarks follows **Semantic Versioning** (SemVer):

```
MAJOR.MINOR.PATCH
```

| Component | When to increment | Example |
|---|---|---|
| **MAJOR** | Breaking changes (e.g., new permission, data format change) | 1.0.0 → 2.0.0 |
| **MINOR** | New features (e.g., i18n support, new sync mode) | 1.2.0 → 1.3.0 |
| **PATCH** | Bug fixes, small improvements | 1.3.0 → 1.3.1 |

The version is declared in `manifest.json` → `"version"`. It must match `manifest.firefox.json` and `package.json`.

### Release Codenames (Cult Nerd Figures)

| Version | Codename | Rationale |
|---------|----------|-----------|
| 2.3.0 | **Data** | Star Trek — logical, reliable, all about data; fits auto-save and efficient sync |
| 2.4.0 | **R2-D2** | Star Wars — the helper droid that does everything; fits settings sync to Git, RSS feed, generated files, tab reorganization with sub-tabs |
| 2.5.0 | **Cortana** | Halo — AI assistant; fits context menu, favicon tools, 8 new languages, folder browser |
| 2.6.0 | **Link** | Zelda — wordplay with Linkwarden; hero who saves and collects |
| 2.7.0 | **Spock** | Star Trek — logical, precise; fits history/restore, diff preview, and maintainability refactor |
| 2.8.0 | **TARS** | Interstellar — dependable, honest mission robot; fits the reliability/safety-guard, performance and quality focus |
| 3.0 | **GLaDOS** | Portal — AI, cult, iconic; fits AI features; the irony of "murderous" AI as bookmark keeper is fun |

**Naming logic:**
- One codename per MINOR release (2.x.0); PATCH releases (2.3.1) keep the same codename
- Each from a different franchise (Trek → Wars → Gaming) for variety
- Name should fit the release theme: Data = data/sync, R2 = helper/tools, Link = Linkwarden, GLaDOS = AI
- Format: **R2-D2** with hyphen (not R2D2)
- Future candidates: Spock, Neo, Bender, Morpheus, TARS, HAL

### Version History

| Version | Codename | Description |
|---|---|---|
| `3.2.0` | — | **New interface and safer sync (2026-12-27).** Start page with nine settings areas, new popup with profile switch, new search and Linkwarden windows; no bookmark loss after failed or interrupted syncs; changes survive a profile switch without connection; mirrors receive deletions; see [CHANGELOG](../CHANGELOG.md). |
| `3.1.1` | — | **AMO packaging patch (2026-11-03).** Fixed: Firefox addons-linter UNSUPPORTED_API warnings for Chrome-only `bookmarks.onImport*` / `onChildrenReordered` (optional computed registration). No sync behavior change. |
| `3.1.0` | — | **GA release (2026-11-02).** Sync integrity and safety: per-bookmark conflict choice (incl. renames on both sides); push/pull preview; local backup with restore; incremental apply with stable bookmark IDs; passwords encrypted at rest; export format v2 (600k PBKDF2 iterations, v1 readable); plain export without tokens; `http://` upgraded to `https://` for public hosts; offline and token-expiry state; diagnostics copy. Empty existing-repo wizard/push fixes; Forgejo Actions SoT (CI/E2E/release). **Upgrade note:** devices on 3.0.10 or older cannot read the v2 `settings.enc` or Bitwarden backups. Pre-releases: `v3.1.0-beta.1`, `v3.1.0-beta.2`. |
| `3.0.10` | — | **Release-CI patch (2026-09-18).** Fixed: undefined `username` when preserving the GitHubRepos folder; options folder browser and GitHub Repos refresh now call the existing host-permission helper. Unblocks the GitHub `release.yml` lint gate (v3.0.9 tag had no GitHub Release artifacts). |
| `3.0.9` | — | **Stability patch (2026-09-18).** Fixed: silent remote deletes from the stale-base boolean heuristic (explicit `pendingLocalDeletes`); pull-side bulk-deletion guard for emptied/shrunken remotes; restore/switch/apply races; Firefox Android optional API guards; options form bound to the loaded profile; host permission request in the user-gesture path; missing i18n keys in 12 locales. **Changed:** tree-only post-push SHA map, serialized sync-state writes, bidirectional Delete Guard. |
| `3.0.8` | — | **GA release (2026-08-31).** Fixed: illegal dynamic `import()` in MV3 service worker ([#214](https://github.com/d0dg3r/GitSyncMarks/issues/214)) — mirror push, profile switch from popup, profile transfer apply-to-browser, Bitwarden password handler; bulk-deletion guard for three-way merge ([#210](https://github.com/d0dg3r/GitSyncMarks/issues/210)). Security: Dependabot lockfile cleanup (`fast-uri` 3.1.5, `undici` 7.29.0 overrides). Pre-release: `v3.0.8-beta.1`. |
| `3.0.7` | — | **Settings backup patch (2026-08-04).** Fixed: settings import reload confirmation was invisible on the Files tab (hang after import); import now restores the full settings payload including mirrors/onboarding flags; export no longer silently writes empty profile tokens (nested `profileTokens` layout), includes mirror tokens, and blocks export/settings-sync push when configured profiles lack a PAT. |
| `3.0.6` | — | **Security / tooling patch (2026-08-03).** Cleared Dependabot alerts for transitive `fast-uri`, `js-yaml`, and `brace-expansion` via npm overrides. **Changed:** bumped `sharp`, `@types/chrome`, `marked`, `addons-linter`; CI `setup-node` v7 and `action-gh-release` 3.0.2. No extension runtime change. |
| `3.0.5` | — | **Onboarding patch (2026-07-01).** Fixed: setup wizard first sync (pull/push/sync) no longer spins forever with no error — the confirmation dialog was inside hidden `#settings-shell` during the wizard and is now shown inside the visible wizard screen. **Changed:** `.tools/` gitignored for local dev Node installs. |
| `3.0.4` | — | **Onboarding patch (2026-06-24).** Fixed: setup wizard no longer gets stuck on step 7/8 for auto-created empty repositories ([#173](https://github.com/d0dg3r/GitSyncMarks/issues/173)) — zero-commit repos treated as empty, greenfield auto-create seeds minimal `bookmarks/` structure automatically, `structureReady` status for structure-only remotes, folder-path validation rejects file-like values such as `bookmarks.json`. |
| `3.0.3` | — | **Store copy patch (2026-06-17).** Fixed: Chrome Web Store rejection for listing more than five supported platform names — reworded all 12 Chrome/Firefox store locales and the dashboard permission justifications to drop browser/OS/Git-host enumerations and link the full provider list to [docs/PROVIDERS.md](PROVIDERS.md). No functional change. |
| `3.0.2` | — | **Store copy patch (2026-06-12).** Fixed: Chrome Web Store rejection for excessive provider keywords in listing and manifest descriptions — generic Git-repo wording in all 12 Chrome/Firefox store locales and `_locales` `extDescription` keys. No functional change. |
| `3.0.1` | — | **AMO patch (2026-06-08).** Fixed: removed unsafe `innerHTML` assignments for Firefox Add-ons linter compliance (`lib/dom-utils.js`, DOM APIs throughout options/popup/search UI). No functional change. |
| `3.0.0` | *GLaDOS* | **GA release (2026-06-08).** Multi-provider Git sync: GitHub, GitLab, Codeberg, Gitea, Forgejo, Gogs. **Added:** profile bookmark transfer, push mirror destinations, clean remote orphans, live sync progress, Bitwarden / Vaultwarden encrypted export backup to Git, Gitea performance benchmark tooling, full 12-language store listings. **Changed:** nested-card UI, per-profile Bitwarden Git backup password, fast profile switch, transfer/sync progress ports, Gitea-family git tree+blob reads and single-commit writes, provider-neutral copy, full 12-language i18n, What's new popup for 3.0. **Fixed:** setup wizard no longer auto-pushes on connection test ([#146](https://github.com/d0dg3r/GitSyncMarks/issues/146)), Codeberg/Gitea repo-scoped PAT connection test, settings export/import token API, Codeberg CORS, Bitwarden Git-encryption download, custom `bitwardenBackupPath` sync isolation, Gitea sync/push stability, CI E2E flake. Pre-releases: `v3.0.0-beta.1` … `v3.0.0-beta.7`. |
| `2.8.0` | *TARS* | Reliability, performance & quality (code-analysis Tiers 1–3). **Fixed:** long-running syncs no longer killed at the ~30s MV3 background idle limit ([#143](https://github.com/d0dg3r/GitSyncMarks/issues/143), `lib/keep-alive.js`); truncated-tree guard prevents data loss on large repos; network/rate-limit backoff (`api_networkError`, `Retry-After`); stale-fetch guard re-fetches a stable snapshot instead of silently reporting "in sync"; fewer false conflicts via canonical JSON compare (`contentEquals`); Linkwarden tag-shape fix. **Changed:** `github-repos.js` routes through `GitHubAPI`; generated files only committed on real change + tree-SHA reuse + auto-sync coalescing; leaner quota-aware `lastSyncFiles`; a11y (tablist/aria-live/dialog roles/search keyboard nav); i18n `data-i18n-aria-label`; `engines.node >= 20`, `.nvmrc`, release lint/typecheck/test gate. **Added:** unit tests (crypto, tree-batch, profile-manager, linkwarden, diff/order edges). First shipped as `2.8.0-beta`. |
| `2.7.3` | *Spock* | Fix: popup clears stale **“Failed to fetch”** after successful no-change sync ([#128](https://github.com/d0dg3r/GitSyncMarks/issues/128), [PR #129](https://github.com/d0dg3r/GitSyncMarks/pull/129)). Cursor MCP docs: empty committed [`.cursor/mcp.json`](.cursor/mcp.json); reference `mcpServers` JSON in [docs/TESTING.md](docs/TESTING.md); user-wide `~/.cursor/mcp.json` vs project file + duplicate-avoidance; [CONTRIBUTING.md](CONTRIBUTING.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| `2.7.2` | *Spock* | Code quality: unified storage keys & context menu defaults, `typecheck` in CI, stricter ESLint (empty / useless-catch) for app code; options modules (`help-shortcuts`, `factory-reset`); context menu: async `setupContextMenus` + full rebuild on SW `onStartup` + MV3 `create` ordering for “Add to folder” (fixes “Cannot find menu item with id”); `staticContextMenuReady` and disabled-item skips for dynamic updates; optional `.cursor/mcp.json` (DevTools MCP); CodeQL / E2E hardening (pinned actions, safer repo reset) |
| `2.7.1` | *Spock* | Fix: layered tree uploads with inline content for atomicCommit — avoids secondary rate limits on large first pushes (e.g. 5 000 bookmarks); onboarding diagnostic tooling (test:onboarding-scale, verify-test-repo) |
| `2.7.0` | *Spock* | Sync history & rollback + diff preview; duplicate folder merge; options modularization + Sync History layout/SVG hardening; UI density (S/M/L) + shared CSS; What’s new (popup + copy); store listings/screenshots refresh; `extDescription` aligned with Chrome store summaries (12 locales) and `extDescriptionFirefox` with AMO summaries; package.json description match; CI CodeQL v4 / Node 24; 65 unit tests |
| `2.6.0` | *Link* | Linkwarden integration; Smart Search; Onboarding Wizard; switched to Bearer authentication; support for Fine-grained PATs and GitHub Apps |
| `2.5.3` | *Cortana* | Context menu productivity update: pinned quick folders (up to 3), Search Bookmarks entry opens a dedicated search popup, Open All from Folder with safety confirmation threshold; Files -> Settings adds context-menu tools |
| `2.5.2` | *Cortana* | Fix: orphan subfolders in generated files (README, bookmarks.html, feed.xml, dashy-conf.yml); website layout unified; Docs removed from quick-nav; README load-from-source section; Settings sync UI: buttons disabled until client name set, password saved after Import/Sync/Create, layout (Client name + Create in one row; Refresh + Dropdown + Import + Sync in one row); Help Getting Started: Start setup wizard button |
| `2.5.1` | *Cortana* | Fix: password dialog for Settings sync actions (Import & Apply, etc.) now appears in Settings sub-tab instead of Export/Import |
| `2.5.0` | *Cortana* | Context menu (Add to Toolbar/Other, Sync Now, Switch Profile, Copy Favicon URL, Download Favicon); profile switching via context menu; favicon tools; 8 new languages (PT-BR, IT, JA, ZH-CN, KO, RU, TR, PL — 12 total); dynamic keyboard shortcuts; factory reset; folder browser; CI screenshot workflow; feature lists reordered; "No middleman" replaces "No server needed"; 9 store screenshots per language |
| `2.4.0` | *R2-D2* | Settings sync to Git (encrypted `settings.enc` in repo); RSS feed export (`feed.xml`); dashy-conf.yml; generated files mode selector (Off/Manual/Auto per file with "Generate now" button); backlog voting awareness; Debug Log moved to Sync tab; options reorganized to 5 tabs with sub-tabs (GitHub/Sync/Files/Help/About); 6 store screenshots per language |
| `2.3.0` | *Data* | Encrypted settings export (password-protected .enc); plain JSON and encrypted formats supported; import with password prompt for .enc files; Sync tab shortened to "Sync"; store screenshots (popup crop, options resize); import hints (active profile / all profiles); theme cycle button; full auto-save (no Save buttons); save feedback in cards |
| `2.2.1` | — | Sync feedback message fix (merge shows push/pull success); state regression fix (stale fetch guard, cache-busting); debug log extended with commit hashes |
| `2.2.0` | — | GitHub Repos folder, multiple profiles, onboarding, profile add auto-switch, profile limit display, spinner, profile switch UX, popup redesign, shorter pull message, keyboard shortcuts, Help tab (collapsible accordion), options header (language dropdown only), French and Spanish; settings import round-trip fix; auto-save on switches and before actions; compact Options UI (all tabs); Backup tab redesign; contributors Patrick W., Gernot B. |
| `2.1.2` | — | Store buttons in README, responsive mobile layout for Firefox Android, testing guide (docs/TESTING.md) |
| `2.1.1` | — | New icon (blue bookmark + green sync arrow) for extension, store assets, and favicons |
| `2.1.0` | — | Sync profiles, sync on startup/focus, theme (light/dark/auto), redesigned Backup tab, tabbed options (GitHub/Sync/Backup), commit link in popup, pre-release workflow — see [CHANGELOG.md](../CHANGELOG.md) |
| `2.0.1` | — | Fix: false merge conflicts when two devices edit the same folder concurrently (`_order.json` content-level merge); harden GitHub Action inputs; update Firefox manifest and i18n; update store screenshots |
| `2.0.0` | — | Per-file bookmark storage, three-way merge sync, Firefox support, automation (GitHub Actions), cross-browser build system |
| `1.5.0` | — | Token encryption at rest (AES-256-GCM), token moved to local storage |
| `1.4.0` | — | Tabbed options page, import/export, GitHub project links, improved description |
| `1.3.0` | — | Multilanguage support (i18n) with manual language selection |
| `1.2.0` | — | Chrome Web Store preparation, privacy policy |
| `1.1.0` | — | Open source (MIT license), English translation |
| `1.0.0` | — | Initial release: bookmark sync with GitHub |

## Branch Workflow

Two phases: development and release.

### Phase 1: Development

| Step | Action |
|------|--------|
| 1 | Create a feature branch from `main`: `feature/browser-notifications` or `develop/2.2.0` |
| 2 | Implement features, commit |
| 3 | Open PR from `feature/xxx` to `main` |
| 4 | Review, merge |
| 5 | For more features: create new feature branches from `main`, again PR → main |

**Naming:** Single feature `feature/xyz`; multiple features for a version `develop/2.2.0`; bugfixes `fix/description`.

### Before Release Planning

Create a **Poll** in [Discussions → Polls](https://github.com/d0dg3r/GitSyncMarks/discussions/new?category=polls) (e.g. "Backlog — Was interessiert euch?") and let it run before locking in the next release scope. Evaluate results and use them to prioritize the [ROADMAP](../ROADMAP.md). See [GITHUB-DISCUSSIONS.md](GITHUB-DISCUSSIONS.md#polls) for the poll template.

### Phase 2: Release

| Step | Action |
|------|--------|
| 1 | Create release branch from `main`: `release/v2.2.0` |
| 2 | Bump version in `manifest.json`, `manifest.firefox.json`, `package.json` to `2.2.0` |
| 3 | Update `CHANGELOG.md` with v2.2.0 entry |
| 4 | Update version history in `docs/RELEASE.md` |
| 5 | Open PR from `release/v2.2.0` to `main` |
| 6 | Merge (main now has the release version) |
| 7 | Tag and push to **forgejo.lan** SoT: `git tag v2.2.0 && git push origin v2.2.0` (`origin` = Forgejo) |
| 8 | Forgejo Actions (`.forgejo/workflows/release.yml`) builds ZIPs, creates the Forgejo release, then **copies** the same ZIPs to GitHub (`d0dg3r/GitSyncMarks`) via `GITSYNCMARKS_RELEASE_PAT` |

**CI SoT:** Builds, E2E, release, and screenshots run on **forgejo.lan** under `.forgejo/workflows/`. GitHub has no duplicate CI/release workflows (removed so a push mirror cannot double-build). GitHub still hosts CodeQL, Dependabot, dependency-review, Pages, and the user-facing `add-bookmark.yml` template.

**GitHub mirror health:** Forgejo push-mirrors `main` (and tags) to `github.com/d0dg3r/GitSyncMarks`. Dependabot and CodeQL only see what is on GitHub `main` — after a Forgejo push, confirm GitHub `main` tip matches Forgejo (repo → Settings → Mirror Settings → last sync / no `last_error`, or `gh api repos/d0dg3r/GitSyncMarks/commits/main --jq .sha`). If the mirror stalls on GitHub ruleset CodeQL waits, the repo ruleset **Basis** allows Repository Admin bypass; re-run **Synchronize Now** or one-shot push with an admin PAT. Open Dependabot alerts clear only after the patched `package-lock.json` is on GitHub `main`.

**Forgejo Actions secrets / variables** (release + E2E): see `.env.example`. Tokens are Secrets (`GITSYNCMARKS_GITHUB_PAT`, `GITSYNCMARKS_FORGEJO_TOKEN`, `GITSYNCMARKS_RELEASE_PAT`); owner/repo/URL are Variables. Secret names must not start with `GITHUB_`, `FORGEJO_`, or `GITEA_`.

### 3.1.0 Preparation Checklist

GA tagged `v3.1.0` (2026-11-02). Remaining store/dashboard follow-ups:

- [x] `lib/whats-new.js`: `3.1.0` entry added, covered by `test/whats-new.test.js`
- [x] `CHANGELOG.md`: `[3.1.0] - 2026-11-02`
- [x] Version History above: `3.1.0` row (GA)
- [x] New UI in English: README features, Help tab, `store-assets/chrome-en.md` / `firefox-en.md`
- [ ] New UI in the other 11 languages: store texts and new help keys (English fallback OK for GA)
- [x] New permission `unlimitedStorage`: justification in `store-assets/chrome-meta.md` and `firefox-meta.md`
- [ ] Paste `unlimitedStorage` justification in the Chrome Web Store and AMO developer dashboards
- [x] Forgejo CI smoke + options E2E green; `npm run test:unit`, `npm run build`, `npm run lint:amo`
- [ ] Optional: regenerate store screenshots if submitting updated listing images

### 3.0.0 Preparation Checklist

Use this sequence when preparing `3.0.0` (first beta: `v3.0.0-beta.1`):

1. **Version alignment**
   - `manifest.json` -> `3.0.0` (numeric only; Chrome forbids `-beta` in manifest)
   - `manifest.firefox.json` -> `3.0.0`
   - `package.json` + `package-lock.json` -> `3.0.0`
2. **Docs + listings sync**
   - `CHANGELOG.md` (`3.0.0` entry)
   - `README.md`
   - `store-assets/chrome-en.md`, `store-assets/firefox-en.md`
   - Help tab text (`options.html` + `_locales/en/messages.json`)
   - Provider-neutral copy in `_locales/en/messages.json`
3. **Screenshots**
   - `npm run screenshots` (all 12 languages, about two minutes)
4. **Local preflight**
   - `npm run test:unit`
   - `npm run build`
   - Optional: `npm run test:e2e:smoke`
5. **Release flow**
   - Commit on `develop/3.0` (or merge to `main` per workflow)
   - Tag and push: `git tag v3.0.0-beta.1 && git push origin v3.0.0-beta.1`
6. **Post-tag verification**
   - Check GitHub Pre-release assets + notes
   - Upload packages and listings using [Store deployment](#store-deployment)

### 2.6.0 Preparation Checklist

Use this sequence when preparing `2.6.0`:

1. **Version alignment**
   - `manifest.json` -> `2.6.0`
   - `manifest.firefox.json` -> `2.6.0`
   - `package.json` + `package-lock.json` -> `2.6.0`
2. **Docs + listings sync**
   - `CHANGELOG.md` (`2.6.0` entry)
   - `README.md`
   - `store-assets/chrome-en.md`, `store-assets/firefox-en.md`
   - Help tab text (`options.html` + `_locales/en/messages.json`)
3. **Local preflight**
   - `npm run build`
   - `npm run test:e2e`
   - `npm run build:firefox`
4. **Release flow**
   - Create `release/v2.6.0` branch from `main`
   - Open PR to `main` and merge
   - Tag and push: `git tag v2.6.0 && git push origin v2.6.0`
5. **Post-tag verification**
   - Check GitHub Release assets + notes
   - Upload packages and listings using [Store deployment](#store-deployment)

### 2.5.3 Preparation Checklist

Use this sequence when preparing `2.5.3`:

1. **Version alignment**
   - `manifest.json` -> `2.5.3`
   - `manifest.firefox.json` -> `2.5.3`
   - `package.json` + `package-lock.json` -> `2.5.3`
2. **Docs + listings sync**
   - `CHANGELOG.md` (`2.5.3` entry)
   - `README.md`
   - `store-assets/chrome-en.md`, `store-assets/firefox-en.md`
   - Help tab text (`options.html` + `_locales/en/messages.json`)
3. **Local preflight**
   - `npm run build`
   - `npm run test:e2e`
   - `npm run build:firefox`
4. **Release flow**
   - Create `release/v2.5.3` branch from `main`
   - Open PR to `main` and merge
   - Tag and push: `git tag v2.5.3 && git push origin v2.5.3`
5. **Post-tag verification**
   - Check GitHub Release assets + notes
   - Upload packages and listings using [Store deployment](#store-deployment)

## How to Create a New Release

### 1. Update the version

Edit `manifest.json`, `manifest.firefox.json`, and `package.json` — set the same `"version"` in all three files:

```json
{
  "version": "1.4.0"
}
```

### 2. Commit and push

```bash
git add -A
git commit -m "Bump version to v1.4.0"
git push origin main
```

### 3. Create and push a Git tag

```bash
git tag v1.4.0
git push origin v1.4.0
```

This triggers the **Forgejo Actions** workflow on forgejo.lan (push `origin` must be Forgejo).

### 4. Wait for the workflow

The Forgejo workflow (`.forgejo/workflows/release.yml`) will:
1. Check out the code and detect prerelease (Pre-tags: `-pre.N`, `-alpha.N`, etc.)
2. Extract changelog from `CHANGELOG.md` for the released version
3. Build both ZIPs (`GitSyncMarks-vX.X.X-chrome.zip`, `GitSyncMarks-vX.X.X-firefox.zip`)
4. Create the Forgejo release with those ZIPs
5. Copy the same ZIPs to the GitHub release (`d0dg3r/GitSyncMarks`) via `GITSYNCMARKS_RELEASE_PAT`

E2E tests and screenshot generation in CI are currently disabled (see [ROADMAP.md](../ROADMAP.md) backlog). Run them locally before tagging.

You can monitor progress at: `https://github.com/d0dg3r/GitSyncMarks/actions`

### 5. Verify the release

Go to `https://github.com/d0dg3r/GitSyncMarks/releases` and verify:
- The release name is correct (e.g., "GitSyncMarks v1.4.0")
- The ZIP file is attached and downloadable
- Installation instructions are included in the release notes

## Pre-Releases

Tags with a pre-release suffix (`-pre.N`, `-alpha.N`, `-beta.N`, `-rc.N`) trigger the same build but are published as **Pre-releases** on GitHub — downloadable but not marked as the latest release.

**Example workflow for `v2.1.0-pre.1`:**

1. Set version to `2.1.0-pre.1` in `manifest.json`, `manifest.firefox.json`, and `package.json`
2. Commit, push to main
3. Create and push the tag: `git tag v2.1.0-pre.1 && git push origin v2.1.0-pre.1`
4. The workflow runs and creates a Pre-release with both ZIPs attached

Supported suffixes: `-pre.N`, `-alpha.N`, `-beta.N`, `-rc.N` (e.g. `v2.1.0-rc.3`).

## Forgejo Actions Release Workflow

SoT: [`.forgejo/workflows/release.yml`](../.forgejo/workflows/release.yml) on forgejo.lan. There is no GitHub `release.yml` — Forgejo builds and copies ZIPs to GitHub.

### Trigger

```yaml
on:
  push:
    tags:
      - 'v*'
```

It runs **only** when a tag matching `v*` (e.g., `v1.3.0`) is pushed to Forgejo.

### What it does

1. **Quality:** Lint, typecheck, unit tests
2. **Build:** `build.sh` creates both ZIP packages (Chrome and Firefox)
3. **Forgejo release:** Attach ZIPs on forgejo.lan
4. **GitHub copy:** Same ZIPs via `scripts/publish-release.sh` + secret `GITSYNCMARKS_RELEASE_PAT`

E2E and screenshots are separate Forgejo workflows (`.forgejo/workflows/test-e2e.yml`, `screenshots.yml`).

```mermaid
flowchart TD
    Tag["Push tag v* to forgejo.lan"] --> Quality["Lint typecheck unit"]
    Quality --> Build["Build both ZIPs"]
    Build --> FjRel["Forgejo Release"]
    Build --> GhCopy["Copy ZIPs to GitHub"]
```

The Chrome package uses `manifest.json`, the Firefox package uses `manifest.firefox.json` (renamed to `manifest.json` during build).

### Files included in the ZIPs

```
manifest.json        (browser-specific)
background.js
popup.html / popup.js / popup.css
search.html / search.js / search.css
options.html / options.js / options.css
lib/                 (all JS modules)
icons/               (all icon sizes)
_locales/            (all language files)
LICENSE
PRIVACY.md
README.md
```

**Excluded** from the ZIP: `docs/`, `store-assets/`, `.github/`, `.gitignore`, `.git/`, `manifest.firefox.json`, `scripts/`, `package.json`

### Required permissions

The workflow needs `contents: write` permission to create releases (already configured).

## Store deployment

Store uploads are manual dashboard work. There is no store-publish workflow. The release workflow only builds the ZIPs.

### Identifiers

| Store | ID | Dashboard | Public listing |
|---|---|---|---|
| Chrome Web Store | `kogijidhfkoibgihpiaiippajhgdgmif` | [Developer Dashboard](https://chrome.google.com/webstore/devconsole) | [Listing](https://chromewebstore.google.com/detail/kogijidhfkoibgihpiaiippajhgdgmif) |
| Firefox AMO | add-on id `gitsyncmarks@d0dg3r`, slug `gitsyncmarks` | [Developer Hub](https://addons.mozilla.org/en-US/developers/addon/gitsyncmarks/) | [Listing](https://addons.mozilla.org/en-US/firefox/addon/gitsyncmarks/) |

### Gates

1. The human signs in to the store dashboard. The agent does not type passwords or complete 2FA.
2. Use the official GA packages from the [GitHub release](https://github.com/d0dg3r/GitSyncMarks/releases) for the tagged version: `GitSyncMarks-vX.Y.Z-chrome.zip` and `GitSyncMarks-vX.Y.Z-firefox.zip`. A local `npm run build` ZIP is acceptable only when its manifest version matches the tag. Do not upload a `*-beta*` package for a GA listing.
3. Confirm the ZIP before upload:

```bash
unzip -p GitSyncMarks-vX.Y.Z-firefox.zip manifest.json | python3 -c "import json,sys; m=json.load(sys.stdin); print(m['version'], m['browser_specific_settings']['gecko']['id'])"
unzip -p GitSyncMarks-vX.Y.Z-chrome.zip manifest.json | python3 -c "import json,sys; m=json.load(sys.stdin); print(m['version'])"
```

4. Prepare the package, listing text, icon, and screenshots first. Click **Submit for review** (Chrome) or **Submit Version** (AMO) only after the user explicitly confirms that submit in the current conversation.
5. Chrome listing drafts stay unpublished until Google approves the submitted draft. AMO product-page edits (summary, description, icon, screenshots) go live on the current public listing as soon as they are saved. The new AMO package becomes public only after **Submit Version** and approval.

### Listing sources

| Field | Source |
|---|---|
| Chrome summary, max 132 characters, and description | `store-assets/chrome-{lang}.md` |
| Chrome privacy, permission justifications, test instructions | `store-assets/chrome-meta.md` |
| AMO summary, max 250 characters, and description | `store-assets/firefox-{lang}.md` |
| AMO privacy and reviewer notes | `store-assets/firefox-meta.md` |
| Store icon | `store-assets/icon128-store.png` (128x128). This is separate from the packaged `icons/icon128.png`. |
| Screenshots | `store-assets/{lang}/chrome-*.png` and `firefox-*.png`, 11 images, 1280x800, order `1-start` through `11-wizard-repo` |
| Chrome promo tiles | `store-assets/promo-small.png` (440x280), `store-assets/promo-marquee.png` (1400x560). AMO has no promo tiles. |

Locales: `en`, `de`, `fr`, `es`, `pt_BR`, `it`, `ja`, `zh_CN`, `ko`, `ru`, `tr`, `pl`.

AMO locale codes differ for three languages: `es` → `es-es`, `pt_BR` → `pt-br`, `zh_CN` → `zh-cn`. English is `en-us`.

Chrome Web Store copy must follow the keyword rules in `.cursor/skills/gitsyncmarks-release-and-store/SKILL.md`: at most five platform names per field, no Git-host enumeration, no browser or OS names. Dashboard permission justifications count as listing fields.

AMO tags are a fixed checkbox list, maximum 10. Keep the current listing tags unless the user asks to change them. Categories stay **Bookmarks** and **Tabs** unless asked otherwise.

### Chrome Web Store

First listing only: register as a Chrome Web Store developer, create the item, then follow the update steps.

Update an existing listing:

1. Open the dashboard item for `kogijidhfkoibgihpiaiippajhgdgmif`.
2. **Package**: upload `GitSyncMarks-vX.Y.Z-chrome.zip`. Wait until the uploaded package version matches `X.Y.Z`.
3. **Store listing**: set the store icon, screenshots for each language, small promo tile, and marquee tile. Paste summary and description from `store-assets/chrome-{lang}.md`.
4. **Privacy**: paste single purpose, privacy policy URL, permission justifications, and data-use answers from `store-assets/chrome-meta.md`. Leave the reviewer username and password empty. Paste the test instructions.
5. Distribution stays public, all regions, unless the user asks otherwise.
6. Stop before **Submit for review**. After confirmation, submit and record the dashboard status. The public listing can remain on the previous published version while the new draft is **Pending review**.

Done when the dashboard shows the new package version and either a prepared draft or, after confirmation, **Pending review**.

### Firefox AMO

1. Open [Developer Hub](https://addons.mozilla.org/en-US/developers/addon/gitsyncmarks/) → **Upload New Version**.
2. Upload `GitSyncMarks-vX.Y.Z-firefox.zip`. Continue only when validation reports no errors. Select Firefox and Firefox for Android when those targets are offered.
3. If AMO asks for the distribution agreement on an already listed add-on, accept the existing agreement so the upload can continue.
4. On **Describe Version**, paste release notes from the matching `CHANGELOG.md` section, shortened to user-facing bullets. Paste reviewer notes from `store-assets/firefox-meta.md`, updated for this version. Do not click **Submit Version** yet.
5. **Edit Product Page**:
   - Summary and description for every existing locale, from `store-assets/firefox-{lang}.md`.
   - Listing icon: `store-assets/icon128-store.png`.
   - Screenshots: delete the previous set, then upload the 11 English `firefox-*.png` files in order. AMO listing screenshots are not maintained per locale.
6. Save the product page and reload it. Confirm the public listing shows the new summary. The listed package version stays on the previous release until submit and approval.
7. After the user confirms submit, return to the version form, refill release notes and reviewer notes if the page was reloaded, then click **Submit Version**.
8. If AMO asks whether source code is required, answer **No** when the uploaded package is readable JavaScript with no minifier, bundler, or template build. Answer **Yes** and attach source plus build steps only when the package is generated.
9. Record the result. A listed update can be approved immediately. Otherwise the versions page shows the review state. Confirm with the public listing or `https://addons.mozilla.org/api/v5/addons/addon/gitsyncmarks/`.

Done when the version is submitted and the versions page shows the new version as approved, awaiting review, or rejected. If it is approved, the public listing version and download file match `X.Y.Z`.

### Store assets

| File | Purpose | Dimensions |
|---|---|---|
| `icon128-store.png` | Store listing icon | 128 x 128 |
| `{lang}/chrome-*.png` | 11 Chrome screenshots per language | 1280 x 800 |
| `{lang}/firefox-*.png` | 11 Firefox screenshots per language, copied from Chrome | 1280 x 800 |
| `promo-small.png` | Chrome small promo tile | 440 x 280 |
| `promo-marquee.png` | Chrome marquee promo tile | 1400 x 560 |
| `chrome-{lang}.md` | Chrome listing texts | — |
| `chrome-meta.md` | Chrome privacy, justifications, screenshot list | — |
| `firefox-{lang}.md` | AMO listing texts | — |
| `firefox-meta.md` | AMO privacy, reviewer notes, screenshot list | — |
| `listing.md` | Index of store files | — |

## Troubleshooting

### Tag already exists

If you accidentally created a tag with the wrong version:

```bash
git tag -d v1.4.0              # Delete local tag
git push origin :refs/tags/v1.4.0   # Delete remote tag
```

Then create the correct tag and push again.

### Workflow failed

Check the Actions tab on GitHub for error logs. Common issues:
- Missing files referenced in the ZIP command
- Permission issues (ensure `contents: write` is set)

### ZIP doesn't include new files

The ZIPs are created by `scripts/build.sh`. If you added new top-level files or directories, add them to the `SHARED_FILES` or `SHARED_DIRS` arrays in `scripts/build.sh`.
