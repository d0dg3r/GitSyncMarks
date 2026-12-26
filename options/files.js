/** Options Page – small helpers for downloads and copy buttons. */

export function downloadFile(filename, content, mimeType) {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 100);
}

/** Copy the text of a code block; the button shows a check mark for a moment. */
export function initCopyButton(buttonId, blockId) {
  const button = document.getElementById(buttonId);
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(document.getElementById(blockId).textContent.trim());
      const label = button.textContent;
      button.textContent = '✓';
      setTimeout(() => { button.textContent = label; }, 1200);
    } catch (err) {
      console.warn('[GitSyncMarks] Clipboard copy failed:', err);
    }
  });
}
