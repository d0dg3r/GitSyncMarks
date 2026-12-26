/**
 * Playwright fixtures for testing the GitSyncMarks Chrome extension.
 * Loads the extension via launchPersistentContext and provides extensionId.
 *
 * Requires: npm run build:chrome (build/chrome/ must exist)
 */

require('dotenv').config({ path: require('path').join(__dirname, '../..', '.env') });

const path = require('path');
const fs = require('fs');
const { test: base, chromium } = require('@playwright/test');

const ROOT = path.resolve(__dirname, '../..');
const EXTENSION_PATH = path.join(ROOT, 'build', 'chrome');

if (!fs.existsSync(EXTENSION_PATH)) {
  throw new Error(
    `Extension not found at ${EXTENSION_PATH}. Run "npm run build:chrome" first.`
  );
}

/**
 * Wait for the MV3 service worker to start. CI runners can be slow to activate
 * the extension background worker on a fresh profile.
 */
async function waitForExtensionServiceWorker(context, timeoutMs = 60000) {
  const existing = context.serviceWorkers()[0];
  if (existing) return existing;

  const triggerPage = await context.newPage();
  try {
    await triggerPage.goto('about:blank', { waitUntil: 'domcontentloaded' });

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const active = context.serviceWorkers()[0];
      if (active) return active;

      const remaining = deadline - Date.now();
      try {
        return await context.waitForEvent('serviceworker', {
          timeout: Math.min(2000, remaining),
        });
      } catch {
        // Keep polling until the overall deadline.
      }
    }

    throw new Error(`Extension service worker did not start within ${timeoutMs}ms`);
  } finally {
    await triggerPage.close().catch(() => {});
  }
}

/** Copy of the extension that may already access the given servers. */
function copyWithServers(dir, servers) {
  fs.cpSync(EXTENSION_PATH, dir, { recursive: true });
  const file = path.join(dir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  manifest.host_permissions.push(...servers.map((server) => `${new URL(server).origin}/*`));
  fs.writeFileSync(file, JSON.stringify(manifest));
  return dir;
}

/**
 * Custom test with extension-loaded context and extensionId.
 * Use in tests: test('...', async ({ page, extensionId }) => { ... })
 */
const test = base.extend({
  allowedServers: [[], { option: true }],
  context: [
    async ({ allowedServers }, use) => {
      const userDataDir = path.join(
        require('os').tmpdir(),
        `gitsyncmarks-e2e-${Date.now()}`
      );
      const extension = allowedServers.length > 0
        ? copyWithServers(`${userDataDir}-extension`, allowedServers)
        : EXTENSION_PATH;
      const args = [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`];
      // Self-hosted test servers often use a private CA the test browser does not know.
      if (allowedServers.length > 0) args.push('--ignore-certificate-errors');
      if (process.env.CI) {
        // Xvfb + extension: avoid /dev/shm OOM and GPU flakiness that close the browser mid-click.
        args.push(
          '--no-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
          '--disable-software-rasterizer'
        );
      }
      // No windows by default. E2E_HEADED=1 shows the browser, for debugging.
      const context = await chromium.launchPersistentContext(userDataDir, {
        channel: 'chromium',
        headless: process.env.E2E_HEADED !== '1',
        args,
      });
      await use(context);
      await context.close();
    },
    { timeout: 120000 },
  ],
  extensionId: [
    async ({ context }, use) => {
      const serviceWorker = await waitForExtensionServiceWorker(context);
      const extensionId = serviceWorker.url().split('/')[2];
      await use(extensionId);
    },
    { timeout: 120000 },
  ],
});

module.exports = { test };
