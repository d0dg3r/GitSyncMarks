/**
 * Options Page – start page: the sync flow (browser → repository → mirrors) and the tile summaries.
 * Reads what is stored, not what the forms show.
 */

import { getMessage, getLanguage, SUPPORTED_LANGUAGES } from '../lib/i18n.js';
import { getProfiles, getActiveProfileId, MAX_PROFILES } from '../lib/profile-manager.js';
import { providerLabelKey } from '../lib/provider-ui.js';
import { DEFAULT_CONTEXT_MENU_ITEMS, ensureContextMenuItemDefaults, isContextMenuItemEnabled } from '../lib/context-menu-defaults.js';

const DENSITY_KEYS = { compact: 'options_densityCompact', medium: 'options_densityMedium', large: 'options_densityLarge' };

const setText = (id, text) => { document.getElementById(id).textContent = text; };

function renderFlow(profile, globals, state) {
  setText('flow-profile', getMessage('options_flowProfile', [profile.name || '']));
  setText('flow-provider', getMessage(providerLabelKey(profile.gitProvider || 'github')));
  setText('flow-repo', `${profile.owner}/${profile.repo}`);
  setText('flow-interval', globals.autoSync === false
    ? getMessage('options_flowManual')
    : getMessage('options_flowEvery', [globals.syncInterval]));
  document.getElementById('wire-remote').dataset.state = state;

  const mirrors = (profile.mirrors || []).filter((m) => !m.paused);
  const hasMirrors = mirrors.length > 0;
  setText('flow-mirror-title', hasMirrors
    ? getMessage('options_flowMirrors', [mirrors.length])
    : getMessage('options_flowNoMirror'));
  setText('flow-mirror', hasMirrors
    ? mirrors.map((m) => m.label || `${m.owner}/${m.repo}`).join(', ')
    : getMessage('options_flowMirrorHint'));
  setText('flow-copy', hasMirrors ? getMessage('options_flowCopy') : '');
  document.getElementById('wire-mirror').dataset.state = hasMirrors ? 'copy' : 'none';
}

function renderTiles(profile, profileCount, globals) {
  setText('tile-conn', profile.owner && profile.repo
    ? `${getMessage(providerLabelKey(profile.gitProvider || 'github'))} · ${profile.owner}/${profile.repo}`
    : getMessage('options_profileNotSetUp'));
  setText('tile-auto', globals.autoSync === false
    ? getMessage('options_tileAutoOff')
    : getMessage('options_tileEveryMinutes', [globals.syncInterval]));
  setText('tile-safe', profile.deleteGuardEnabled === false
    ? getMessage('options_tileGuardOff')
    : getMessage('options_tileGuardOn', [Math.round((profile.deleteGuardMaxFraction ?? 0.15) * 100)]));
  setText('tile-prof', `${profile.name || ''} · ${getMessage('options_profilesLimit', [String(profileCount), String(MAX_PROFILES)])}`);

  const generated = [globals.generateReadmeMd, globals.generateBookmarksHtml, globals.generateFeedXml, globals.generateDashyYml];
  setText('tile-files', getMessage('options_tileFilesAuto', [generated.filter((mode) => mode === 'auto' || mode === true).length]));

  const integrations = [
    globals.linkwardenEnabled && 'Linkwarden',
    profile.githubReposEnabled && getMessage('options_githubReposEnabled'),
  ].filter(Boolean);
  setText('tile-int', integrations.join(', ') || getMessage('options_tileNone'));

  const items = ensureContextMenuItemDefaults([...globals.contextMenuItems]);
  const visible = items.filter((item) => isContextMenuItemEnabled(items, item.id)).length;
  setText('tile-menu', getMessage('options_tileMenuCount', [visible, items.length]));
  setText('tile-dev', getMessage(globals.syncSettingsToGit ? 'options_tileSettingsInRepo' : 'options_tileSettingsLocal'));

  const language = SUPPORTED_LANGUAGES.find((lang) => lang.code === getLanguage())?.name || getLanguage();
  setText('tile-app', `${language} · ${getMessage(DENSITY_KEYS[globals.uiDensity] || DENSITY_KEYS.medium)}`);
}

/** @param {string} [state] - state of the last sync: ok, warning or error */
export async function refreshOverview(state = document.getElementById('status-area').dataset.state) {
  const [profiles, activeId, globals] = await Promise.all([
    getProfiles(),
    getActiveProfileId(),
    chrome.storage.sync.get({
      autoSync: true,
      syncInterval: 15,
      generateReadmeMd: 'auto',
      generateBookmarksHtml: 'auto',
      generateFeedXml: 'auto',
      generateDashyYml: 'off',
      linkwardenEnabled: false,
      contextMenuItems: DEFAULT_CONTEXT_MENU_ITEMS,
      syncSettingsToGit: false,
      uiDensity: 'medium',
    }),
  ]);
  const profile = profiles[activeId];
  if (!profile) return;
  renderFlow(profile, globals, state);
  renderTiles(profile, Object.keys(profiles).length, globals);
}
