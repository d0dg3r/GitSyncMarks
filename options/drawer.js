/**
 * Options Page – side drawer that shows one settings area at a time.
 * The address keeps the open area (options.html#safe), so other pages can link to it.
 */

import { getMessage } from '../lib/i18n.js';

/** Area id → title key. The panels are the #area-<id> elements in options.html. */
export const AREA_TITLES = {
  conn: 'options_areaConn',
  auto: 'options_areaAuto',
  safe: 'options_areaSafe',
  prof: 'options_areaProf',
  files: 'options_areaFiles',
  int: 'options_areaInt',
  menu: 'options_areaMenu',
  dev: 'options_areaDev',
  app: 'options_areaApp',
  help: 'options_areaHelp',
};

const drawer = /** @type {HTMLDialogElement} */ (document.getElementById('drawer'));
const title = document.getElementById('drawer-title');
let current = null;
let onOpenArea = () => {};

function setHash(area) {
  history.replaceState(null, '', area ? `#${area}` : location.pathname + location.search);
}

export function updateDrawerTitle() {
  if (current) title.textContent = getMessage(AREA_TITLES[current]);
}

export function openArea(area) {
  if (!AREA_TITLES[area]) return;
  current = area;
  for (const panel of drawer.querySelectorAll('.area')) panel.hidden = panel.id !== `area-${area}`;
  updateDrawerTitle();
  if (!drawer.open) drawer.showModal();
  document.getElementById('drawer-body').scrollTop = 0;
  title.focus();
  setHash(area);
  onOpenArea(area);
}

export function closeDrawer() {
  // Leaving a text field first makes it fire "change", so a half-finished edit is saved.
  if (drawer.contains(document.activeElement)) /** @type {HTMLElement} */ (document.activeElement).blur();
  if (drawer.open) drawer.close();
}

function openFromHash() {
  const area = location.hash.slice(1);
  if (AREA_TITLES[area]) openArea(area);
}

/** @param {{ onOpen: (area: string) => void }} callbacks */
export function initDrawer({ onOpen }) {
  onOpenArea = onOpen;
  document.addEventListener('click', (e) => {
    const opener = /** @type {Element} */ (e.target).closest?.('[data-area]');
    if (opener) openArea(/** @type {HTMLElement} */ (opener).dataset.area);
  });
  document.getElementById('drawer-close').addEventListener('click', closeDrawer);
  drawer.addEventListener('click', (e) => {
    // The dialog itself is only hit on its backdrop; the content fills the rest.
    if (e.target === drawer) closeDrawer();
  });
  drawer.addEventListener('cancel', (e) => {
    if (e.target !== drawer) return;
    e.preventDefault();
    closeDrawer();
  });
  drawer.addEventListener('close', (e) => {
    if (e.target !== drawer) return;
    current = null;
    setHash('');
  });
  window.addEventListener('hashchange', openFromHash);
  openFromHash();
}
