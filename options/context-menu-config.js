/**
 * Options Page – which context menu entries exist, in which order, and which groups are submenus.
 */

import { getMessage } from '../lib/i18n.js';
import { clearElement } from '../lib/dom-utils.js';
import {
  DEFAULT_CONTEXT_MENU_ITEMS,
  DEFAULT_CONTEXT_MENU_SUBMENUS,
  ITEM_CATEGORY_MAP,
  ensureContextMenuItemDefaults,
  isContextMenuItemEnabled,
  moveWithinCategory,
} from '../lib/context-menu-defaults.js';
import { STORAGE_KEYS } from '../lib/storage-keys.js';
import { askConfirm, showToast } from '../lib/dialogs.js';

const list = document.getElementById('context-menu-items-list');

/** Current order and submenu flags; the page is the only place that edits them. */
let items = [];
let submenus = {};

async function save() {
  try {
    await chrome.storage.sync.set({
      [STORAGE_KEYS.CONTEXT_MENU_ITEMS]: items,
      [STORAGE_KEYS.CONTEXT_MENU_SUBMENUS]: submenus,
    });
    showToast(getMessage('options_settingsSaved'));
  } catch (err) {
    showToast(getMessage('options_error', [err.message]), 'error');
  }
}

function createSwitch(checked, label, onChange) {
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.className = 'switch';
  input.setAttribute('role', 'switch');
  input.setAttribute('aria-label', label);
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));
  return input;
}

function createMoveButton(id, name, direction, disabled) {
  const up = direction === -1;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn-icon context-menu-item-reorder-btn';
  button.dataset.direction = String(direction);
  button.textContent = up ? '↑' : '↓';
  button.disabled = disabled;
  button.setAttribute('aria-label', getMessage(up ? 'options_moveUp' : 'options_moveDown', [name]));
  button.addEventListener('click', () => {
    items = moveWithinCategory(items, id, direction);
    render();
    // The list was rebuilt: keep the focus on the moved entry.
    const row = list.querySelector(`[data-id="${id}"]`);
    const same = row.querySelector(`[data-direction="${direction}"]:not(:disabled)`);
    /** @type {HTMLElement} */ (same || row.querySelector('button:not(:disabled)')).focus();
    void save();
  });
  return button;
}

function createRow(item, index, count) {
  const name = getMessage(`options_contextMenuItem_${item.id}`);
  const row = document.createElement('div');
  row.className = 'context-menu-item-row';
  row.dataset.id = item.id;
  const label = document.createElement('span');
  label.className = 'context-menu-item-label';
  label.textContent = name;
  row.append(
    label,
    createMoveButton(item.id, name, -1, index === 0),
    createMoveButton(item.id, name, 1, index === count - 1),
    createSwitch(isContextMenuItemEnabled(items, item.id), name, (enabled) => {
      items = items.map((other) => (other.id === item.id ? { ...other, enabled } : other));
      void save();
    })
  );
  return row;
}

function render() {
  clearElement(list);
  const categories = [...new Set(items.map((item) => ITEM_CATEGORY_MAP[item.id]).filter(Boolean))];
  for (const category of categories) {
    const name = getMessage(`contextMenu_category_${category}`);
    const header = document.createElement('div');
    header.className = 'context-menu-category-header';
    const title = document.createElement('b');
    title.textContent = name;
    const hint = document.createElement('small');
    hint.textContent = getMessage('options_menu_showAsSubmenu');
    header.append(title, hint, createSwitch(
      submenus[category] !== false,
      `${getMessage('options_menu_showAsSubmenu')}: ${name}`,
      (enabled) => {
        submenus = { ...submenus, [category]: enabled };
        void save();
      }
    ));
    const rows = items.filter((item) => ITEM_CATEGORY_MAP[item.id] === category);
    list.append(header, ...rows.map((item, index) => createRow(item, index, rows.length)));
  }
}

export async function loadContextMenuConfig() {
  const stored = await chrome.storage.sync.get({
    [STORAGE_KEYS.CONTEXT_MENU_ITEMS]: DEFAULT_CONTEXT_MENU_ITEMS,
    [STORAGE_KEYS.CONTEXT_MENU_SUBMENUS]: DEFAULT_CONTEXT_MENU_SUBMENUS,
  });
  items = ensureContextMenuItemDefaults([...stored[STORAGE_KEYS.CONTEXT_MENU_ITEMS]]);
  submenus = stored[STORAGE_KEYS.CONTEXT_MENU_SUBMENUS];
  render();
}

export function initContextMenuConfig() {
  document.getElementById('context-menu-reset-btn').addEventListener('click', async () => {
    const confirmed = await askConfirm(getMessage('options_contextMenuResetConfirm'), {
      confirmLabel: getMessage('options_contextMenuResetBtn'),
    });
    if (!confirmed) return;
    items = DEFAULT_CONTEXT_MENU_ITEMS.map((item) => ({ ...item }));
    submenus = { ...DEFAULT_CONTEXT_MENU_SUBMENUS };
    render();
    await save();
  });
}
