/**
 * Tag entry: chosen tags as chips, known tags as suggestions below.
 * Used by the Linkwarden settings and the "Save to Linkwarden" window.
 */

import { getMessage } from './i18n.js';
import { clearElement } from './dom-utils.js';

function tagButton(className, text, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = text;
  button.addEventListener('click', onClick);
  return button;
}

/**
 * @param {{ input: HTMLInputElement, chips: HTMLElement, cloud: HTMLElement, onChange?: () => void }} options
 *   onChange runs only for changes made by the user.
 */
export function createTagField({ input, chips, cloud, onChange = () => {} }) {
  let selected = [];
  let known = [];

  function change(tags) {
    selected = tags;
    render();
    onChange();
  }

  function add(name) {
    const tag = name.trim();
    input.value = '';
    if (tag && !selected.includes(tag)) change([...selected, tag]);
    else render();
    input.focus();
  }

  function render() {
    clearElement(chips);
    for (const tag of selected) {
      const chip = document.createElement('span');
      chip.className = 'tag-chip';
      const remove = tagButton('tag-chip-remove', '×', () => {
        change(selected.filter((other) => other !== tag));
        input.focus();
      });
      remove.setAttribute('aria-label', getMessage('options_removeTag', [tag]));
      chip.append(tag, remove);
      chips.append(chip);
    }

    const query = input.value.trim();
    const isQuery = (tag) => tag.toLowerCase() === query.toLowerCase();
    clearElement(cloud);
    for (const tag of known) {
      if (selected.includes(tag) || !tag.toLowerCase().includes(query.toLowerCase())) continue;
      cloud.append(tagButton('tag-suggestion', tag, () => add(tag)));
    }
    if (query && !known.some(isQuery) && !selected.some(isQuery)) {
      cloud.append(tagButton('tag-suggestion', `+ "${query}"`, () => add(query)));
    }
  }

  input.addEventListener('input', render);
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if ((event.key === 'Enter' || event.key === ',') && input.value.trim()) {
      event.preventDefault();
      add(input.value);
    } else if (event.key === 'Backspace' && !input.value && selected.length > 0) {
      change(selected.slice(0, -1));
    }
  });

  return {
    /** Chosen tags. Text that was typed but not confirmed yet counts too. */
    getTags() {
      const pending = input.value.trim();
      return pending && !selected.includes(pending) ? [...selected, pending] : [...selected];
    },
    setTags(tags) {
      selected = [...new Set(tags.map((tag) => tag.trim()).filter(Boolean))];
      render();
    },
    setKnownTags(tags) {
      known = tags;
      render();
    },
  };
}
