/**
 * "What's new" after extension update — storage key, per-version bullet copy, helpers.
 */

export const WHATS_NEW_STORAGE_KEY = 'showWhatsNewForVersion';

/**
 * `bulletKeys` are message keys (translated); `bullets` is the plain English text of older versions.
 * @type {Record<string, { bullets?: string[], bulletKeys?: string[] }>}
 */
const WHATS_NEW_BY_VERSION = {
  '3.2.0': {
    bulletKeys: ['whatsnew_v320_item1', 'whatsnew_v320_item2', 'whatsnew_v320_item3'],
  },
  '3.1.1': {
    bullets: [
      'Firefox store packaging: optional Chrome-only bookmark listeners no longer trigger AMO validation warnings. Sync behavior is unchanged.',
    ],
  },
  '3.1.0': {
    bullets: [
      'Choose per bookmark: when the same bookmark changed on both sides, the popup lists it and you keep this browser\'s version or the repository version.',
      'Pull and sync update bookmarks in place, so quick folders and other extensions keep working. Push and pull preview how many bookmarks would change.',
      'Local backup before a pull or merge, restorable from the popup. Passwords are encrypted on the device; new encrypted files need this version or later.',
    ],
  },
  '3.0.10': {
    bullets: [
      'Safer sync: new bookmarks from other devices are no longer treated as local deletions after a pull.',
      'Delete Guard now blocks large wipes in both directions (push and pull). Resolve in the popup with Local → Remote or Remote → Local.',
      'More reliable profile switch, history restore, GitHubRepos folder keep, and apply after a rejected bookmark URL or an interrupted replace.',
    ],
  },
  '3.0.9': {
    bullets: [
      'Safer sync: new bookmarks from other devices are no longer treated as local deletions after a pull.',
      'Delete Guard now blocks large wipes in both directions (push and pull). Resolve in the popup with Local → Remote or Remote → Local.',
      'More reliable profile switch, history restore, and apply after a rejected bookmark URL or an interrupted replace.',
    ],
  },
  '3.0.8': {
    bullets: [
      'Chrome/Edge: mirror push no longer logs a service-worker module error on every sync — dynamic module loading was removed from the background worker (also fixes profile-switch push from the popup and related handlers).',
      'Safer sync: large accidental bookmark deletions are blocked and shown as a conflict in the popup (Local → Remote / Remote → Local). Threshold is configurable under Settings → Sync.',
    ],
  },
  '3.0.7': {
    bullets: [
      'Settings import: after importing a backup from Files → Export/Import, the reload confirmation is visible again and the extension reloads so restored profiles apply.',
      'Settings import: full backup restore (profiles, mirrors, Linkwarden, onboarding flags) instead of a partial whitelist.',
      'Settings export: refuses to save a backup when configured profiles have no token, and includes mirror tokens in the file.',
    ],
  },
  '3.0.5': {
    bullets: [
      'Onboarding wizard: first sync (pull, push, or sync) no longer spins forever — the confirmation prompt is now visible inside the wizard before sync starts.',
    ],
  },
  '3.0.4': {
    bullets: [
      'Onboarding wizard: auto-created empty repositories no longer get stuck at step 7/8 — the initial bookmark folder structure is created automatically.',
      'Folder path validation: the setup wizard now rejects file-like paths (for example bookmarks.json) and asks for a folder name such as bookmarks.',
    ],
  },
  '3.0.3': {
    bullets: [
      'Multi-provider Git sync: each profile can connect to its own Git host (Connection tab).',
      'Bitwarden backup to Git: upload password-protected vault exports; list, download, or delete from Files → Bitwarden Backup.',
      'Profile transfer, push mirrors, clean remote orphans, and live sync step progress in popup and options.',
      'Nested card layout in Files, wizard, popup, and search for clearer grouped settings.',
      'Custom Bitwarden backup folders are excluded from bookmark sync and orphan cleanup.',
    ],
  },
  '3.0.0': {
    bullets: [
      'Multi-provider Git sync: GitHub, GitLab, Codeberg, Gitea, Forgejo, and Gogs — each profile can use its own host.',
      'Bitwarden backup to Git: upload password-protected vault exports, list remote backups, download or delete from Files → Bitwarden Backup.',
      'Profile transfer, push mirrors, clean remote orphans, and live sync step progress in popup and options.',
      'Nested card layout in Files, wizard, popup, and search for clearer grouped settings.',
      'Custom Bitwarden backup folders are excluded from bookmark sync and orphan cleanup.',
    ],
  },
  '2.8.0': {
    bullets: [
      'Reliable long syncs: large or slow syncs no longer get cut off with "Could not establish connection" — the background now stays alive until the sync finishes.',
      'Safer sync on large repos: GitSyncMarks now stops with a clear message instead of risking data loss when GitHub returns an incomplete file list.',
      'More resilient connection: automatic retry on network hiccups and GitHub rate limits.',
      'Fewer false conflicts: cosmetic differences (spacing, key order) no longer count as changes.',
      'Faster syncs: generated files (README, bookmarks.html, feed, Dashy) are only re-committed when their content really changed.',
      'Accessibility: keyboard navigation for settings tabs and search results, plus screen-reader announcements.',
    ],
  },
  '2.7.3': {
    bullets: [
      'Popup: after a successful sync, a stale “Failed to fetch” line no longer comes back when you reopen the toolbar menu (sync state cleanup).',
      'Maintenance: contributor documentation for optional Cursor MCP (Chrome / Firefox DevTools).',
    ],
  },
  '2.7.2': {
    bullets: [
      'Context menu: all items you enabled in Settings now show on right-click immediately — no need to toggle a switch to refresh the menu (service worker startup fix).',
      '“Add to folder” and other dynamic submenus: nested updates no longer break when the browser builds the menu in the background.',
      'Under the hood: more reliable options code layout and automated checks (typecheck, tests) for stability.',
    ],
  },
  '2.7.0': {
    bullets: [
      'Sync History: browse recent commits and restore any previous state.',
      'Diff preview before restore — see exactly what will change.',
      'Duplicate fix: same-name folders no longer multiply across syncs.',
      'UI density (S / M / L) and segmented theme controls in Settings.',
    ],
  },
};

/**
 * @param {string} version - manifest version string
 * @returns {{ bullets?: string[], bulletKeys?: string[] } | null}
 */
export function getWhatsNewContent(version) {
  return WHATS_NEW_BY_VERSION[version] ?? null;
}

/**
 * @param {string | null | undefined} pendingVersion - value from chrome.storage.local
 * @param {string} manifestVersion
 */
export function shouldDisplayWhatsNew(pendingVersion, manifestVersion) {
  return (
    typeof pendingVersion === 'string' &&
    pendingVersion.length > 0 &&
    pendingVersion === manifestVersion &&
    getWhatsNewContent(manifestVersion) !== null
  );
}

/**
 * @returns {Promise<string | null>}
 */
export async function getPendingWhatsNewVersion() {
  if (typeof chrome === 'undefined' || !chrome.storage?.local?.get) return null;
  const data = await chrome.storage.local.get(WHATS_NEW_STORAGE_KEY);
  const v = data[WHATS_NEW_STORAGE_KEY];
  return typeof v === 'string' && v.length > 0 ? v : null;
}

export async function clearPendingWhatsNew() {
  if (typeof chrome === 'undefined' || !chrome.storage?.local?.remove) return;
  await chrome.storage.local.remove(WHATS_NEW_STORAGE_KEY);
}
