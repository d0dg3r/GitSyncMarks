/**
 * Options Page – profile list: switch, rename, delete, add.
 * Switching runs in the background (see lib/sync-panel.js), so closing this page cannot interrupt it.
 */

import { getMessage } from '../lib/i18n.js';
import { clearElement } from '../lib/dom-utils.js';
import {
  getProfiles,
  sortedProfileEntries,
  getActiveProfileId,
  getSyncState,
  saveProfile,
  addProfile,
  deleteProfile,
  MAX_PROFILES,
} from '../lib/profile-manager.js';
import { countParkedChanges } from '../lib/profile-switch-logic.js';
import { providerLabelKey } from '../lib/provider-ui.js';
import { askConfirm, askText, showToast } from '../lib/dialogs.js';

const list = document.getElementById('profile-list');
const addBtn = /** @type {HTMLButtonElement} */ (document.getElementById('profile-add-btn'));

let switchTo = async () => {};

async function run(action) {
  try {
    await action();
  } catch (err) {
    showToast(getMessage('options_error', [err.message]), 'error');
  }
}

function button(className, labelKey, onClick) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `btn btn-sm ${className}`;
  el.textContent = getMessage(labelKey);
  el.addEventListener('click', () => run(onClick));
  return el;
}

async function renameProfile(id, name) {
  const newName = await askText(getMessage('options_profileRenamePrompt', [name]), {
    label: getMessage('options_profileRenameLabel'),
    confirmLabel: getMessage('options_profileRename'),
    value: name,
  });
  if (!newName || newName === name) return;
  await saveProfile(id, { name: newName });
  showToast(getMessage('options_settingsSaved'));
}

async function removeProfile(id, name) {
  const unsynced = countParkedChanges((await getSyncState(id)).parkedBookmarks);
  const question = unsynced > 0
    ? getMessage('options_profileDeleteUnsynced', [name, String(unsynced)])
    : getMessage('options_profileDeleteConfirm', [name]);
  const confirmed = await askConfirm(question, {
    confirmLabel: getMessage('options_profileDelete'),
    danger: true,
  });
  if (!confirmed) return;
  await deleteProfile(id);
  showToast(getMessage('options_settingsSaved'));
}

function buildRow(id, profile, isActive) {
  const name = profile.name || id;
  const row = document.createElement('li');
  row.className = 'profile-row';
  row.dataset.profileId = id;

  const text = document.createElement('div');
  const title = document.createElement('b');
  title.textContent = name;
  const target = document.createElement('small');
  target.textContent = profile.owner && profile.repo
    ? `${getMessage(providerLabelKey(profile.gitProvider || 'github'))} · ${profile.owner}/${profile.repo}`
    : getMessage('options_profileNotSetUp');
  text.append(title, target);

  const actions = document.createElement('div');
  actions.className = 'actions';
  if (isActive) {
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = getMessage('options_profileActive');
    actions.append(badge);
  } else {
    actions.append(button('btn-secondary profile-switch-btn', 'options_profileSwitchRow', () => switchTo(id)));
  }
  actions.append(button('btn-secondary profile-rename-btn', 'options_profileRename', () => renameProfile(id, name)));
  if (!isActive) {
    actions.append(button('btn-secondary btn-danger profile-delete-btn', 'options_profileDelete', () => removeProfile(id, name)));
  }
  for (const el of actions.querySelectorAll('button')) el.setAttribute('aria-label', `${el.textContent}: ${name}`);
  row.append(text, actions);
  return row;
}

export async function renderProfileList() {
  const [profiles, activeId] = await Promise.all([getProfiles(), getActiveProfileId()]);
  const entries = sortedProfileEntries(profiles);
  clearElement(list);
  list.append(...entries.map(([id, profile]) => buildRow(id, profile, id === activeId)));
  addBtn.disabled = entries.length >= MAX_PROFILES;
  document.getElementById('profile-limit').textContent =
    getMessage('options_profilesLimit', [String(entries.length), String(MAX_PROFILES)]);
}

/** @param {{ onSwitch: (id: string, options?: { ask?: boolean }) => Promise<void> }} callbacks */
export function initProfiles({ onSwitch }) {
  switchTo = onSwitch;
  addBtn.addEventListener('click', () => run(async () => {
    const name = await askText(getMessage('options_profileAddHint'), {
      label: getMessage('options_profileAddNameLabel'),
      confirmLabel: getMessage('options_profileAddConfirmBtn'),
    });
    if (!name) return;
    const id = await addProfile(name);
    await onSwitch(id, { ask: false });
  }));
}
