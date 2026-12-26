/**
 * Bookmark search window: type, choose with the arrow keys, open with Enter.
 */

import { initI18n, applyI18n, getMessage } from './lib/i18n.js';
import { clearElement } from './lib/dom-utils.js';
import { initTheme } from './lib/theme.js';
import { initUiDensity } from './lib/ui-density.js';

const MAX_RESULTS = 60;
const SEARCH_DELAY_MS = 120;

const input = document.getElementById('search-input');
const clearBtn = document.getElementById('search-clear-btn');
const closeBtn = document.getElementById('search-close-btn');
const syncBtn = document.getElementById('search-sync-btn');
const statusEl = document.getElementById('search-status');
const list = document.getElementById('search-results');

let timer = null;
let items = [];
let selected = -1;
/** Counts searches, so a slow answer never replaces the result of a newer one. */
let searchNo = 0;

function setStatus(message = '', type = '') {
  statusEl.textContent = message;
  statusEl.className = `search-status ${type}`.trim();
}

function select(index) {
  selected = index;
  [...list.children].forEach((el, i) => {
    el.classList.toggle('selected', i === index);
    el.setAttribute('aria-selected', String(i === index));
  });
  const active = list.children[index];
  if (active) {
    input.setAttribute('aria-activedescendant', active.id);
    active.scrollIntoView({ block: 'nearest' });
  } else {
    input.removeAttribute('aria-activedescendant');
  }
}

async function openItem(item) {
  try {
    await chrome.tabs.create({ url: item.url });
  } catch (err) {
    // Browsers refuse some addresses, for example javascript: bookmarks.
    setStatus(getMessage('search_openFailed', [err.message]), 'error');
  }
}

/** Text with every occurrence of the search term wrapped in <mark>. */
function highlighted(text, term) {
  const fragment = document.createDocumentFragment();
  const lower = text.toLowerCase();
  const needle = term.toLowerCase();
  let from = 0;
  // Lower-casing can change the length of some letters; then the positions would be wrong.
  if (lower.length === text.length) {
    for (let at = lower.indexOf(needle); at !== -1; at = lower.indexOf(needle, from)) {
      const mark = document.createElement('mark');
      mark.textContent = text.slice(at, at + needle.length);
      fragment.append(text.slice(from, at), mark);
      from = at + needle.length;
    }
  }
  fragment.append(text.slice(from));
  return fragment;
}

function render(results, term) {
  items = results;
  clearElement(list);
  results.forEach((item, index) => {
    const row = document.createElement('li');
    row.className = 'search-result-item';
    row.id = `search-result-${index}`;
    row.setAttribute('role', 'option');
    const title = document.createElement('span');
    title.className = 'search-result-title';
    title.append(highlighted(item.title || item.url, term));
    const url = document.createElement('span');
    url.className = 'search-result-url';
    url.append(highlighted(item.url, term));
    row.title = item.url;
    row.append(title, url);
    row.addEventListener('click', () => {
      select(index);
      openItem(item);
    });
    list.append(row);
  });
  input.setAttribute('aria-expanded', String(results.length > 0));
  select(results.length > 0 ? 0 : -1);
}

async function runSearch() {
  clearTimeout(timer);
  timer = null;
  const mine = ++searchNo;
  const term = input.value.trim();
  clearBtn.classList.toggle('hidden', !input.value);
  if (!term) {
    render([], '');
    setStatus('');
    return;
  }
  const found = await chrome.bookmarks.search(term);
  if (mine !== searchNo) return;
  const matches = found.filter((node) => node.url);
  render(matches.slice(0, MAX_RESULTS), term);
  if (matches.length === 0) setStatus(getMessage('search_statusNoResults'));
  else if (matches.length > MAX_RESULTS) {
    setStatus(getMessage('search_statusLimited', [String(MAX_RESULTS), String(matches.length)]));
  } else setStatus(getMessage('search_statusResultCount', [String(matches.length)]));
}

input.addEventListener('input', () => {
  clearBtn.classList.toggle('hidden', !input.value);
  clearTimeout(timer);
  timer = setTimeout(runSearch, SEARCH_DELAY_MS);
});

input.addEventListener('keydown', async (event) => {
  if (event.isComposing) return;
  if (event.key === 'Enter') {
    event.preventDefault();
    // Enter can be faster than the search: open what was typed, not the previous result.
    if (timer) await runSearch();
    if (items[selected]) await openItem(items[selected]);
  } else if (event.key === 'ArrowDown' && items.length > 0) {
    event.preventDefault();
    select((selected + 1) % items.length);
  } else if (event.key === 'ArrowUp' && items.length > 0) {
    event.preventDefault();
    select((selected - 1 + items.length) % items.length);
  }
});

clearBtn.addEventListener('click', () => {
  input.value = '';
  runSearch();
  input.focus();
});

closeBtn.addEventListener('click', () => window.close());

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !event.isComposing) {
    event.preventDefault();
    window.close();
  }
});

syncBtn.addEventListener('click', async () => {
  syncBtn.disabled = true;
  setStatus(getMessage('search_syncing'));
  let result;
  try {
    result = await chrome.runtime.sendMessage({ action: 'sync' });
  } catch (err) {
    result = { success: false, message: err.message };
  }
  syncBtn.disabled = false;
  if (result?.success) {
    if (input.value.trim()) await runSearch();
    setStatus(getMessage('search_syncComplete'));
  } else {
    setStatus(getMessage('search_syncFailed', [result?.message || getMessage('search_unknownError')]), 'error');
  }
});

async function init() {
  await Promise.all([initTheme(), initUiDensity(), initI18n()]);
  applyI18n();
  document.title = getMessage('search_windowTitle');
  const query = new URLSearchParams(window.location.search).get('q');
  if (query && !input.value) input.value = query;
  input.focus();
  if (input.value) await runSearch();
}

init();
