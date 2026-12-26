/**
 * Dialogs and save feedback for all extension pages.
 * Native <dialog> elements: focus stays inside, Escape cancels, focus returns to the opener.
 */

import { getMessage } from './i18n.js';

function button(className, text, value) {
  const el = document.createElement('button');
  el.type = value === 'cancel' ? 'button' : 'submit';
  el.className = `btn ${className}`;
  el.textContent = text;
  el.value = value;
  return el;
}

/** Only one dialog at a time: a second question cancels the first instead of answering it. */
let cancelOpenDialog = null;

/**
 * @param {{ message: string, confirmLabel: string, danger?: boolean, field?: HTMLElement[], read: () => any }} options
 * @returns {Promise<any>} what `read` returns on confirm, undefined on cancel
 */
function openDialog({ message, confirmLabel, danger, field = [], read }) {
  cancelOpenDialog?.();
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'dialog';
    dialog.id = 'app-dialog';
    dialog.setAttribute('aria-labelledby', 'app-dialog-text');

    const form = document.createElement('form');
    form.method = 'dialog';
    const text = document.createElement('p');
    text.id = 'app-dialog-text';
    text.textContent = message;

    const actions = document.createElement('div');
    actions.className = 'dialog-actions';
    const no = button('btn-secondary', getMessage('options_cancel'), 'cancel');
    no.id = 'app-dialog-cancel';
    const yes = button(danger ? 'btn-danger' : 'btn-primary', confirmLabel, 'confirm');
    yes.id = 'app-dialog-confirm';
    actions.append(no, yes);
    form.append(text, ...field, actions);
    dialog.append(form);

    const cancel = () => dialog.close('cancel');
    const finish = (answer) => {
      if (cancelOpenDialog === cancel) cancelOpenDialog = null;
      dialog.remove();
      resolve(answer);
    };
    cancelOpenDialog = cancel;
    no.addEventListener('click', cancel);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const answer = read();
      if (answer !== undefined) {
        dialog.dataset.confirmed = 'true';
        dialog.close('confirm');
        finish(answer);
      }
    });
    dialog.addEventListener('close', () => {
      if (dialog.dataset.confirmed !== 'true') finish(undefined);
    });

    document.body.append(dialog);
    dialog.showModal();
    // Enter must not confirm something destructive by accident.
    if (field.length === 0) no.focus();
  });
}

/**
 * Ask a yes/no question.
 * @param {string} message
 * @param {{ confirmLabel?: string, danger?: boolean }} [options]
 * @returns {Promise<boolean>}
 */
export async function askConfirm(message, { confirmLabel, danger = false } = {}) {
  const answer = await openDialog({
    message,
    danger,
    confirmLabel: confirmLabel || getMessage('popup_confirmBtn'),
    read: () => true,
  });
  return answer === true;
}

/**
 * Ask for one line of text or a password.
 * @param {string} message
 * @param {{ label: string, confirmLabel: string, value?: string, password?: boolean }} options
 * @returns {Promise<string|null>} trimmed text (passwords unchanged), null when cancelled
 */
export async function askText(message, { label, confirmLabel, value = '', password = false }) {
  const input = document.createElement('input');
  input.type = password ? 'password' : 'text';
  input.id = 'app-dialog-input';
  input.autocomplete = 'off';
  input.value = value;
  const labelEl = document.createElement('label');
  labelEl.htmlFor = input.id;
  labelEl.textContent = label;
  const answer = await openDialog({
    message,
    confirmLabel,
    field: [labelEl, input],
    read: () => (input.value.trim() ? (password ? input.value : input.value.trim()) : undefined),
  });
  return answer ?? null;
}

let toastTimer = null;

/**
 * Short message at the bottom of the page, read out by screen readers.
 * @param {string} message
 * @param {'success' | 'error'} [type]
 */
export function showToast(message, type = 'success') {
  // Everything outside an open modal dialog is inert, so the message has to live inside it.
  const host = document.querySelector('dialog.drawer[open]') || document.body;
  let toast = host.querySelector(':scope > .toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'toast';
    toast.setAttribute('role', 'status');
    host.append(toast);
  }
  for (const other of document.querySelectorAll('.toast')) other.classList.remove('visible');
  clearTimeout(toastTimer);
  requestAnimationFrame(() => {
    toast.textContent = message;
    toast.className = `toast visible ${type}`;
  });
  toastTimer = setTimeout(() => toast.classList.remove('visible'), type === 'error' ? 8000 : 2500);
}
