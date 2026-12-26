/**
 * Options Page – entry point.
 * Start page (status, flow, tiles) plus a side drawer with one settings area at a time.
 * Every module under options/ loads and saves its own settings.
 */

import { getAppVersion } from './lib/display-version.js';
import { initI18n, applyI18n, getMessage } from './lib/i18n.js';
import { initTheme } from './lib/theme.js';
import { initUiDensity } from './lib/ui-density.js';
import { migrateTokenIfNeeded } from './lib/crypto.js';
import {
  getActiveProfileId,
  getProfiles,
  getProfileSettings,
  migrateToProfiles,
} from './lib/profile-manager.js';
import { createSyncPanel, formatRelativeTime } from './lib/sync-panel.js';
import { mountWhatsNewIfPending } from './lib/whats-new-ui.js';
import { initAppearance } from './options/appearance.js';
import { initAppTools } from './options/app-tools.js';
import { initBitwardenBackup, loadBitwardenBackup } from './options/bitwarden-backup.js';
import { fillConnectionForm, initConnection, updateConnectionUi } from './options/connection.js';
import { initContextMenuConfig, loadContextMenuConfig } from './options/context-menu-config.js';
import { initDrawer, updateDrawerTitle } from './options/drawer.js';
import { initExportImport } from './options/export-import.js';
import { initGeneral, loadGeneral } from './options/general.js';
import { initGeneratedFiles, loadGeneratedFiles } from './options/generated-files.js';
import { fillGithubRepos, initGithubRepos } from './options/github-repos.js';
import { initHelpTabShortcuts, loadShortcuts } from './options/help-shortcuts.js';
import { clearHistory, initHistory, loadHistory } from './options/history.js';
import { initLinkwarden, loadLinkwarden, refreshLinkwardenLists } from './options/linkwarden.js';
import { initMirrors, loadMirrors } from './options/mirrors.js';
import { refreshOverview } from './options/overview.js';
import { initProfiles, renderProfileList } from './options/profiles.js';
import { initProfileTransfer, refreshTransferForm } from './options/profile-transfer.js';
import { initRemoteCleanup } from './options/remote-cleanup.js';
import { initSettingsSync, loadSettingsSync, refreshSettingsCopies } from './options/settings-sync.js';
import {
  hideConnectionPathInitAction,
  initWizard,
  renderOnboardingWizardStep,
  startOnboardingWizard,
  WIZARD_STEPS,
  wizardState,
} from './options/wizard.js';

let syncPanel = null;
let configured = false;
let shownProfileId = null;

function setPageTitle() {
  document.title = `GitSyncMarks – ${getMessage('options_subtitle')}`;
}

/** Status-dependent parts outside the hero. */
function onStatus(status) {
  configured = !!status.configured;
  const backup = status.localBackup;
  document.getElementById('local-backup-info').textContent = backup
    ? `${getMessage('options_restoreLocalBackupHint')} ${formatRelativeTime(new Date(backup.createdAt))}`
    : getMessage('popup_noBackup');
  document.getElementById('restore-backup-btn').hidden = !backup;
  void refreshOverview();
}

/** Fill every form from storage. */
async function loadForms() {
  const [profiles, activeId] = await Promise.all([getProfiles(), getActiveProfileId()]);
  const profile = profiles[activeId];
  if (shownProfileId !== activeId) {
    clearHistory();
    hideConnectionPathInitAction();
    shownProfileId = activeId;
  }
  fillConnectionForm(activeId, await getProfileSettings(activeId));
  fillGithubRepos(profile);
  await Promise.all([
    loadMirrors(),
    loadGeneral(profile),
    loadGeneratedFiles(),
    loadContextMenuConfig(),
    loadLinkwarden(),
    loadBitwardenBackup(),
    loadSettingsSync(),
    renderProfileList(),
    refreshTransferForm(),
  ]);
}

/** Lists that need the network are only loaded when their area opens. */
function onOpenArea(area) {
  if (area === 'safe' && configured) void loadHistory();
  if (area === 'dev' && configured) void refreshSettingsCopies();
  if (area === 'int') void refreshLinkwardenLists();
  if (area === 'menu') loadShortcuts();
}

/** Texts built in JS do not follow applyI18n(). */
async function onLanguageChange() {
  applyI18n();
  setPageTitle();
  updateConnectionUi();
  updateDrawerTitle();
  loadShortcuts();
  await loadForms();
  await syncPanel.refresh();
  document.getElementById('language-select').focus();
}

/** Keep this page in step with the popup, other windows and background work. */
function watchStorage() {
  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area === 'local' && changes.activeProfileId) {
      await loadForms();
      return;
    }
    if (area !== 'sync') return;
    void refreshOverview();
    if (!changes.profiles) return;
    if (document.hasFocus()) {
      // Changed on this page: the forms are current, only derived lists need an update.
      fillGithubRepos((await getProfiles())[shownProfileId]);
      await renderProfileList();
      await refreshTransferForm();
    } else {
      await loadForms();
    }
  });
}

/** Show "What's new" once the setup wizard is out of the way. */
function scheduleWhatsNew() {
  const wizard = document.getElementById('onboarding-wizard-screen');
  const manifestVersion = chrome.runtime.getManifest().version;
  const mount = () => mountWhatsNewIfPending(document.body, { getMessage, manifestVersion });
  if (wizard.style.display === 'none') return mount();
  const observer = new MutationObserver(() => {
    if (wizard.style.display !== 'none') return;
    observer.disconnect();
    mount().catch(() => {});
  });
  observer.observe(wizard, { attributes: true, attributeFilter: ['style'] });
  return null;
}

/** options.html?screenshot=wizard&step=N shows one wizard step for the store screenshots. */
function showWizardScreenshot(params) {
  const step = parseInt(params.get('step'), 10) || 0;
  wizardState.active = true;
  wizardState.stepIndex = Math.min(WIZARD_STEPS.length - 1, Math.max(0, step));
  document.getElementById('onboarding-wizard-screen').style.display = '';
  document.getElementById('settings-shell').style.display = 'none';
  renderOnboardingWizardStep();
}

async function init() {
  await Promise.all([initTheme(), initUiDensity(), initI18n()]);
  applyI18n();
  setPageTitle();
  document.getElementById('app-version').textContent = getAppVersion(chrome.runtime.getManifest().version);

  initWizard();
  const params = new URLSearchParams(location.search);
  if (params.get('screenshot') === 'wizard') {
    showWizardScreenshot(params);
    return;
  }

  await migrateTokenIfNeeded();
  await migrateToProfiles();

  syncPanel = createSyncPanel({ onStatus });
  initConnection({ afterSave: () => syncPanel.refresh() });
  initMirrors();
  initGeneral();
  initHistory();
  initRemoteCleanup();
  initProfiles({ onSwitch: syncPanel.switchTo });
  initProfileTransfer();
  initGeneratedFiles({ isConfigured: () => configured });
  initLinkwarden();
  initGithubRepos();
  initBitwardenBackup();
  initContextMenuConfig();
  initHelpTabShortcuts();
  initSettingsSync();
  initExportImport();
  initAppTools();
  await initAppearance({ onLanguageChange });

  const { debugLogEnabled } = await chrome.storage.sync.get({ debugLogEnabled: false });
  /** @type {HTMLInputElement} */ (document.getElementById('debug-log-enabled')).checked = debugLogEnabled;
  document.getElementById('hero-setup-btn').addEventListener('click', () => startOnboardingWizard({ manual: true }));

  await loadForms();
  await syncPanel.refresh();
  watchStorage();
  initDrawer({ onOpen: onOpenArea });

  const wizard = await chrome.storage.sync.get({ onboardingWizardCompleted: false, onboardingWizardDismissed: false });
  if (!configured && !wizard.onboardingWizardCompleted && !wizard.onboardingWizardDismissed) {
    await startOnboardingWizard();
  }
  await scheduleWhatsNew();
}

init().catch((err) => console.error('[GitSyncMarks] options init failed:', err));
