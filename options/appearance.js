/**
 * Options Page – language, color theme and UI density.
 */

import { getMessage, reloadI18n, SUPPORTED_LANGUAGES } from '../lib/i18n.js';
import { clearElement } from '../lib/dom-utils.js';
import { applyTheme } from '../lib/theme.js';
import { applyUiDensity } from '../lib/ui-density.js';
import { STORAGE_KEYS } from '../lib/storage-keys.js';

const languageSelect = document.getElementById('language-select');

function renderLanguages(selected) {
  clearElement(languageSelect);
  for (const { code, name } of [{ code: 'auto', name: getMessage('options_langAuto') }, ...SUPPORTED_LANGUAGES]) {
    const option = document.createElement('option');
    option.value = code;
    option.textContent = name;
    option.selected = code === selected;
    languageSelect.append(option);
  }
}

/**
 * Radio group made of buttons: one tab stop, arrow keys move the choice.
 * @param {HTMLElement} group
 * @param {string} attribute - data attribute that holds the value
 * @param {(value: string) => void} onSelect
 */
function initSegmented(group, attribute, onSelect) {
  const buttons = Array.from(group.querySelectorAll('.seg-btn'));
  const show = (value) => {
    for (const button of buttons) {
      const active = button.dataset[attribute] === value;
      button.classList.toggle('active', active);
      button.setAttribute('aria-checked', String(active));
      button.tabIndex = active ? 0 : -1;
    }
  };
  const select = (button) => {
    show(button.dataset[attribute]);
    onSelect(button.dataset[attribute]);
  };
  buttons.forEach((button, index) => {
    button.addEventListener('click', () => select(button));
    button.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const next = buttons[(index + step + buttons.length) % buttons.length];
      next.focus();
      select(next);
    });
  });
  return show;
}

/** @param {{ onLanguageChange: () => Promise<void> }} callbacks - re-renders everything built in JS */
export async function initAppearance({ onLanguageChange }) {
  const { language, theme, uiDensity } = await chrome.storage.sync.get({
    [STORAGE_KEYS.LANGUAGE]: 'auto',
    [STORAGE_KEYS.THEME]: 'auto',
    [STORAGE_KEYS.UI_DENSITY]: 'medium',
  });
  renderLanguages(language || 'auto');
  languageSelect.addEventListener('change', async () => {
    const selected = languageSelect.value;
    await chrome.storage.sync.set({ [STORAGE_KEYS.LANGUAGE]: selected });
    await reloadI18n();
    renderLanguages(selected);
    await onLanguageChange();
  });

  initSegmented(document.getElementById('theme-selector'), 'theme', async (value) => {
    await chrome.storage.sync.set({ [STORAGE_KEYS.THEME]: value });
    applyTheme(value);
  })(theme || 'auto');
  initSegmented(document.getElementById('density-selector'), 'density', applyUiDensity)(uiDensity || 'medium');
}
