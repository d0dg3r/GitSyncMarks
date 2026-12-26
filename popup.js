/**
 * Popup: status, sync controls and profile switch. The logic lives in lib/sync-panel.js,
 * which the settings start page uses too.
 */

import { initI18n, applyI18n, getMessage } from './lib/i18n.js';
import { initTheme } from './lib/theme.js';
import { initUiDensity } from './lib/ui-density.js';
import { mountWhatsNewIfPending } from './lib/whats-new-ui.js';
import { createSyncPanel } from './lib/sync-panel.js';
import { providerLabelKey } from './lib/provider-ui.js';

const repoLine = document.getElementById('repo-line');

const panel = createSyncPanel({
  onStatus(status) {
    repoLine.hidden = !status.configured;
    repoLine.textContent = `${getMessage(providerLabelKey(status.gitProvider || 'github'))} · ${status.repoOwner}/${status.repoName}`;
  },
});

/** Sample data for store screenshots (popup.html?demo=1). */
const DEMO_STATUS = {
  configured: true,
  profiles: [{ id: 'home', name: 'Home' }, { id: 'work', name: 'Work' }],
  activeProfileId: 'home',
  autoSync: true,
  lastCommitSha: 'abc1234',
  gitProvider: 'github',
  repoOwner: 'example',
  repoName: 'my-bookmarks',
};

document.addEventListener('DOMContentLoaded', async () => {
  await initTheme();
  await initUiDensity();
  await initI18n();
  applyI18n();
  if (new URLSearchParams(location.search).get('demo') === '1') {
    panel.render({ ...DEMO_STATUS, lastSyncTime: new Date(Date.now() - 5 * 60000).toISOString() }, 412);
    return;
  }
  await panel.refresh();
  await mountWhatsNewIfPending(document.body, {
    getMessage,
    manifestVersion: chrome.runtime.getManifest().version,
  });
});

function openSettings() {
  chrome.runtime.openOptionsPage();
  window.close();
}

document.getElementById('open-settings-btn').addEventListener('click', openSettings);
document.getElementById('settings-link').addEventListener('click', openSettings);
document.getElementById('history-link').addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('options.html#safe') });
  window.close();
});
document.getElementById('search-link').addEventListener('click', () => {
  chrome.windows.create({ url: chrome.runtime.getURL('search.html'), type: 'popup', width: 760, height: 640 });
  window.close();
});
