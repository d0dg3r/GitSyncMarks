<p align="center">
  <img src="store-assets/promo-marquee.png" width="960" alt="GitSyncMarks — bookmark sync to your Git repository">
</p>

<p align="center">
  <a href="https://github.com/d0dg3r/GitSyncMarks/releases"><img src="https://img.shields.io/github/v/release/d0dg3r/GitSyncMarks" alt="Release"></a>
  <a href="https://github.com/d0dg3r/GitSyncMarks/releases?q=pre"><img src="https://img.shields.io/github/v/release/d0dg3r/GitSyncMarks?include_prereleases&label=pre-release&logo=github&style=flat-square" alt="Pre-release"></a>
  <a href="https://chromewebstore.google.com/detail/kogijidhfkoibgihpiaiippajhgdgmif"><img src="https://img.shields.io/badge/Chrome_Web_Store-4285F4?style=flat-square&logo=googlechrome&logoColor=white" alt="Chrome Web Store"></a>
  <a href="https://addons.mozilla.org/en-US/firefox/addon/gitsyncmarks/"><img src="https://img.shields.io/badge/Firefox_Add-on-FF7139?style=flat-square&logo=firefoxbrowser&logoColor=white" alt="Firefox Add-on"></a>
  <a href="https://github.com/sponsors/d0dg3r"><img src="https://img.shields.io/badge/Sponsor-EA4AAA?style=flat-square&logo=githubsponsors&logoColor=white" alt="Sponsor"></a>
</p>

<p align="center">
  <strong>GitSyncMarks</strong> — Your bookmarks, safe in your Git repo. <br>
  Bidirectional, automatic sync for Chrome, Firefox, and the <strong>Companion App</strong>. <br>
  <em>No middleman. No privacy concerns. Total control.</em>
</p>

> [!NOTE]
> *"With a distributed tool, no single place is vital to your data."*
> — **Linus Torvalds** (Git creator)

> [!IMPORTANT]
> **GitSyncMarks 3.2.0** — new start page and popup, safer sync, one place to undo. See the [changelog](CHANGELOG.md) and [docs/PROVIDERS.md](docs/PROVIDERS.md) for Git hosts. **Upgrade note:** settings and Bitwarden backups are written in encrypted format v2 since 3.1.0; update every device that is still on 3.0.x before syncing them.

---

## Features

### Core Sync & Workflow
- **Bidirectional & Automatic**: Syncs bookmarks seamlessly with GitHub, GitLab, Codeberg, Gitea, Forgejo, or Gogs across Chrome, Firefox, Edge, and Brave.
- **Three-Way Merge**: Industrial-grade reliability. Handles concurrent changes across multiple devices automatically. A bidirectional Delete Guard blocks risky mass deletions in either direction until you choose Local → Remote or Remote → Local.
- **Multiple Profiles**: Manage up to 10 separate profiles (e.g., Work, Personal, Research) with individual repositories.
- **Native Integration**: Full support for native browser structures, including toolbars, menus, and context menus.
- **Multi-Provider Git Sync**: Each profile can use its own provider and server URL. See [docs/PROVIDERS.md](docs/PROVIDERS.md).
- **Live Sync Progress**: Popup, wizard, and options show step text during sync (e.g. `3 / 12 files` while pushing) and profile switch (`1 of 3` steps).
- **Profile Transfer**: Copy bookmarks between profiles (replace or merge) — ideal for migrating GitHub → Gitea or similar.
- **Push Mirrors**: Optional backup remotes receive a push-only copy after each successful primary commit.
- **Bitwarden Backup to Git**: Upload a password-protected Bitwarden/Vaultwarden export to your Git repo — versioned vault backup, optional extra Git encryption, list/download/delete remote backups.
- **Clean Remote Orphans**: Preview and delete remote bookmark files that no longer exist locally.
- **Guided Onboarding**: Step-by-step wizard from token to first sync. **Check connection** only validates access; you then choose pull, merge/sync, push, folder setup, or skip — with confirm dialogs before anything is written to the repo ([#146](https://github.com/d0dg3r/GitSyncMarks/issues/146)).
- **Sync History & Restore**: Browse past commits, preview diffs, and restore any previous bookmark state.
- **Per-Bookmark Conflicts**: When the same bookmark changed on both sides, the popup and the start page list it and you choose which version to keep, per bookmark. Renames of one bookmark on both sides count as one conflict.
- **Push/Pull Preview**: Before anything changes, the confirmation shows how many bookmarks would be added and removed.
- **Local Backups**: The last three local states per profile are kept on your device before a sync, download, profile switch, import or restore replaces them. Restore them from the popup or the settings; the restore itself can be undone.
- **Stable Bookmark IDs**: A pull changes only what differs, so quick folders and other extensions that point at your bookmarks keep working.
- **Offline & Token Awareness**: The popup shows when you are offline, and warns before a GitHub fine-grained token expires.
- **Copy Diagnostics**: A plain-text summary for bug reports, without tokens or repository names.

### Privacy & Security
- **Private-by-Design**: Direct communication with your Git provider's API. No third-party servers, no analytics, no tracking.
- **You Own the Data**: Your bookmarks are stored in *your* repository, under *your* control.
- **Human-Readable Storage**: Every bookmark is a separate, editable JSON file—perfect for versioning and manual audits.
- **Settings Sync to Git**: Encrypted settings backup (`settings.enc`) in your repository for cross-device configuration.

### Linkwarden Synergy
Save any page or link directly to your **[Linkwarden](https://linkwarden.app/)** instance.
- **Auto-Screenshots**: Automatically captures and uploads a viewport screenshot on save.
- **Collection Sync**: Seamlessly pull Linkwarden collections into your browser and push them to Git.
- **Tag Management**: Organize with pre-configured tags and collection targets.

### Smart Search Popup
A dedicated, lightning-fast search interface accessible from anywhere via the extension icon or keyboard.
- **Instant Results**: Supercharged search with immediate feedback.
- **Theme Support**: Beautifully crafted light and dark modes.
- **Keyboard Power**: Navigate and select results entirely from your keyboard.

### Companion App
Take your bookmarks everywhere with the **[GitSyncMarks-App](https://github.com/d0dg3r/GitSyncMarks-App)**.
- **Cross-Platform**: Native apps for **Android, iOS, Windows, macOS, and Linux**.
- **Direct Access**: Connects directly to your Git repository for mobile management.

### Developer & Power User Tools
- **Automation Ready**: Add bookmark JSON to your repo with `git` or the included GitHub Action template (`add-bookmark.yml`); the extension imports them on the next sync.
- **GitHub Repos Folder**: Automatically keep a folder of all your own repositories synced as bookmarks.
- **Auto-Generated Files**: Every sync can generate `README.md` (index), `bookmarks.html` (netscape), `feed.xml` (RSS), and `dashy-conf.yml`.
- **Context Menu**: Quick folders, Search Bookmarks popup, Open All from Folder, favicon copy/download, and profile actions.
- **Favicon Utilities**: Copy or download high-quality site favicons as PNGs directly from the context menu.
- **I18n**: Professionally translated into **12 languages** (EN, DE, FR, ES, JA, and more).
- **Appearance**: **Start page** with status, data flow and nine settings areas as tiles; **UI density** (compact / medium / large); **theme** light, dark, or system auto.

---

## Visual Tour

| **1. Start Page** | **2. Popup** | **3. Safety and History** |
| :---: | :---: | :---: |
| <img src="store-assets/en/chrome-1-start.png" width="280"> | <img src="store-assets/en/chrome-7-popup.png" width="280"> | <img src="store-assets/en/chrome-5-history.png" width="280"> |
| *Everything at a Glance* | *Status and Profile Switch* | *Undo, Restore, Deletion Guard* |

| **4. Connection** | **5. Smart Search** | **6. Save to Linkwarden** |
| :---: | :---: | :---: |
| <img src="store-assets/en/chrome-2-connection.png" width="280"> | <img src="store-assets/en/chrome-6-search.png" width="280"> | <img src="store-assets/en/chrome-8-linkwarden-save.png" width="280"> |
| *Your Own Repository* | *Lightning Fast Search* | *Context Menu Power* |

| **7. Guided Onboarding** | **8. Integrations** | **9. Menu and Shortcuts** |
| :---: | :---: | :---: |
| <img src="store-assets/en/chrome-9-wizard-welcome.png" width="280"> | <img src="store-assets/en/chrome-4-linkwarden.png" width="280"> | <img src="store-assets/en/chrome-3-menu.png" width="280"> |
| *Easy Step-by-Step* | *Linkwarden, Bitwarden, Repos* | *Your Own Right-Click Menu* |

---

## Upgrading

### To v3.2.0

- **New settings page**: the tabs are gone. The start page shows status and nine areas as tiles; everything you could set before is still there.
- **Chrome with two bookmark bars** (account and device): only the one Chrome syncs takes part. The first sync may ask once which side to keep.
- **Mirrors** now receive deletions too, so the next upload removes stale bookmark files there.

### From v2.x to v3.0.0

> [!IMPORTANT]
> **v3.0.0** adds multi-provider Git sync, Bitwarden backup to Git, profile transfer, push mirrors, live sync progress, and nested-card UI. **No breaking changes** to bookmark file format or existing GitHub profiles.

- **No action needed**: Existing GitHub profiles keep working without reconfiguration.
- **What's new popup**: After updating, the toolbar popup highlights 3.0 features once.
- **New providers**: **Settings → Connection** — choose GitLab, Codeberg, Gitea, etc. See [docs/PROVIDERS.md](docs/PROVIDERS.md).
- **Profile transfer**: **Settings → Profiles** (e.g. GitHub → Gitea migration).
- **Push mirrors**: Optional backup remotes under **Settings → Connection**.
- **Bitwarden backup**: **Settings → Integrations** — upload encrypted vault exports to your repo.
- **Wizard**: Connection test does not sync; pick your first action explicitly ([#146](https://github.com/d0dg3r/GitSyncMarks/issues/146)).

### v2.8 highlights (still included in 3.0)

- **Sync history and restore** under **Settings → Safety and history** — preview diffs and restore bookmarks.
- **Linkwarden**: Configure under **Settings → Integrations** (instance URL + API key).
- **Long-running sync fix** ([#143](https://github.com/d0dg3r/GitSyncMarks/issues/143)): background stays alive until sync completes.

---

## Setup & Installation

### 1. Browser extension

- **Chrome/Edge/Brave**: [Chrome Web Store](https://chromewebstore.google.com/detail/kogijidhfkoibgihpiaiippajhgdgmif) or download the [latest release](https://github.com/d0dg3r/GitSyncMarks/releases/latest) and **Load unpacked**
- **Firefox**: [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/gitsyncmarks/) or install from the release ZIP via **Install temporary add-on** in `about:debugging`

### 2. Git configuration

1. Open **Settings → Connection** and choose **Git provider** (GitHub, GitLab, Codeberg, Gitea, Forgejo, or Gogs).
2. For **self-hosted** providers, enter your server URL and allow host access when prompted. **Codeberg** presets `codeberg.org`; **GitLab.com** needs no server URL.
3. Create a **Personal Access Token** (GitHub / GitLab `api` / Gitea-family repo read+write).
4. Enter token, owner, repository, branch, and bookmark path. For **GitLab subgroup** projects, use `group/subgroup` as owner.
5. Use the **Setup Wizard** (Help → Getting Started) for a guided walkthrough.

See [docs/PROVIDERS.md](docs/PROVIDERS.md) for API details per provider.

### 3. Linkwarden Integration
1. Open **Settings → Integrations** and turn Linkwarden on.
2. Enter your Instance URL and API Key.
3. Enable features like **Auto-Screenshots** for the best experience.

---

## Community & Support

- **[Website](https://gitsyncmarks.com/)**: Official landing page.
- **[Discussions](https://github.com/d0dg3r/GitSyncMarks/discussions)**: Q&A, ideas, and show-and-tell.
- **[Backlog Voting](https://github.com/d0dg3r/GitSyncMarks/discussions/37)**: Vote on the next feature we build!
- **[Changelog](CHANGELOG.md)**: Stay up to date with the latest releases.

Licensed under [MIT](LICENSE). Made with heart by developers, for developers.

## Requirements

- Chrome, Chromium, Brave, Edge, or Firefox
- Git repository on **GitHub**, **GitLab**, **Codeberg**, **Gitea**, **Forgejo**, or **Gogs** (self-hosted supported) + provider-specific token

## License

[MIT](LICENSE)

---

## Support the Project

If you find **GitSyncMarks** helpful, consider supporting its development:

- **[Sponsor on GitHub](https://github.com/sponsors/d0dg3r)**: Directly support the developer.
- **Star the Repository**: Help others discover the project.
- **[Contribute](CONTRIBUTING.md)**: Submit bug reports, feature ideas, or pull requests.
