/**
 * Default context menu item list and submenu flags (chrome.storage.sync).
 * Single source: used by the background (context-menu-setup) and the options page.
 */

import { CATEGORIES } from './context-menu-constants.js';

export const DEFAULT_CONTEXT_MENU_ITEMS = [
  { id: 'ADD_TOOLBAR', enabled: true },
  { id: 'ADD_OTHER', enabled: true },
  { id: 'ADD_TO_FOLDER', enabled: true },
  { id: 'QUICK_FOLDERS', enabled: true },
  { id: 'LINKWARDEN_SAVE', enabled: true },
  { id: 'SYNC_NOW', enabled: true },
  { id: 'SEARCH_BOOKMARKS', enabled: true },
  { id: 'OPEN_ALL_FOLDER', enabled: true },
  { id: 'COPY_FAVICON', enabled: true },
  { id: 'DOWNLOAD_FAVICON', enabled: true },
  { id: 'SWITCH_PROFILE', enabled: true },
];

/** Menu group of every entry; groups can be shown as submenus. */
export const ITEM_CATEGORY_MAP = {
  ADD_TOOLBAR: CATEGORIES.ADD,
  ADD_OTHER: CATEGORIES.ADD,
  ADD_TO_FOLDER: CATEGORIES.ADD,
  QUICK_FOLDERS: CATEGORIES.ADD,
  LINKWARDEN_SAVE: CATEGORIES.LINKWARDEN,
  SYNC_NOW: CATEGORIES.TOOLS,
  SEARCH_BOOKMARKS: CATEGORIES.TOOLS,
  OPEN_ALL_FOLDER: CATEGORIES.TOOLS,
  SWITCH_PROFILE: CATEGORIES.TOOLS,
  COPY_FAVICON: CATEGORIES.FAVICONS,
  DOWNLOAD_FAVICON: CATEGORIES.FAVICONS,
};

export const DEFAULT_CONTEXT_MENU_SUBMENUS = {
  [CATEGORIES.ADD]: true,
  [CATEGORIES.LINKWARDEN]: true,
  [CATEGORIES.TOOLS]: true,
  [CATEGORIES.FAVICONS]: true,
};

/**
 * Append any missing default item ids (e.g. after a version adds new menu ids).
 * Mutates the passed array in place (same as prior behavior in options + setup).
 * @param {{ id: string, enabled?: boolean }[]} contextMenuItems
 */
export function ensureContextMenuItemDefaults(contextMenuItems) {
  const existingIds = new Set(contextMenuItems.map((i) => i.id));
  for (const defItem of DEFAULT_CONTEXT_MENU_ITEMS) {
    if (!existingIds.has(defItem.id)) {
      contextMenuItems.push({ ...defItem });
      existingIds.add(defItem.id);
    }
  }
  return contextMenuItems;
}

/**
 * @param {{ id: string, enabled?: boolean }[]} contextMenuItems
 * @param {string} id
 * @returns {boolean}
 */
export function isContextMenuItemEnabled(contextMenuItems, id) {
  const item = contextMenuItems.find((i) => i.id === id);
  return item == null || item.enabled !== false;
}

/**
 * Swap an entry with its neighbour of the same category.
 * @param {{ id: string }[]} current
 * @param {string} id
 * @param {-1 | 1} direction
 * @returns {{ id: string }[]} new list, or the same list when there is no neighbour
 */
export function moveWithinCategory(current, id, direction) {
  const from = current.findIndex((item) => item.id === id);
  const category = ITEM_CATEGORY_MAP[id];
  let to = from + direction;
  while (current[to] && ITEM_CATEGORY_MAP[current[to].id] !== category) to += direction;
  if (from < 0 || !current[to]) return current;
  const next = [...current];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}
