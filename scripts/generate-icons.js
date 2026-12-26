#!/usr/bin/env node
/**
 * Generate all icons and favicons from the SVG brand sources.
 * Usage: node scripts/generate-icons.js [path-to-logo]
 *
 * Defaults:
 *   Primary logo (UI, store, apple-touch-icon, logo-source.png): assets/logo.svg
 *   Toolbar logo (icon48, icon128, favicon-32, favicon.ico 48): assets/logo-toolbar.svg
 *   16px logo (icon16, favicon-16):                              assets/logo-toolbar-16.svg
 *
 * NOTE: Custom marketing banners (store-assets/promo-marquee.png,
 * promo-small.png, promo-large.png) are intentionally NOT overwritten here.
 */

const fs = require("fs");
const path = require("path");
const sharp = require("sharp");
const pngToIcoModule = require("png-to-ico");
const pngToIco = pngToIcoModule.default || pngToIcoModule;

const ROOT = path.resolve(__dirname, "..");
const LOGO_SOURCE =
  process.argv[2] || path.join(ROOT, "assets", "logo.svg");
const TOOLBAR_SOURCE = path.join(ROOT, "assets", "logo-toolbar.svg");
const TOOLBAR_16_SOURCE = path.join(ROOT, "assets", "logo-toolbar-16.svg");

const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 };
const APPLE_TOUCH_BG = { r: 13, g: 17, b: 23, alpha: 1 }; // #0d1117

async function ensureDir(dir) {
  await fs.promises.mkdir(dir, { recursive: true });
}

function loadSource(inputPath) {
  const isSvg = path.extname(inputPath).toLowerCase() === ".svg";
  return isSvg ? sharp(inputPath, { density: 300 }) : sharp(inputPath);
}

async function renderPng(inputPath, size, outputPath, options = {}) {
  let pipeline = loadSource(inputPath).resize(size, size, {
    fit: "contain",
    background: options.flatten || TRANSPARENT,
  });

  if (options.flatten) {
    pipeline = pipeline.flatten({ background: options.flatten });
  }

  await pipeline.png().toFile(outputPath);
}

async function main() {
  if (!fs.existsSync(LOGO_SOURCE)) {
    console.error(`Logo not found: ${LOGO_SOURCE}`);
    process.exit(1);
  }

  const useCustomLogo = Boolean(process.argv[2]);
  const toolbarSource =
    !useCustomLogo && fs.existsSync(TOOLBAR_SOURCE)
      ? TOOLBAR_SOURCE
      : LOGO_SOURCE;
  const toolbar16Source =
    !useCustomLogo && fs.existsSync(TOOLBAR_16_SOURCE)
      ? TOOLBAR_16_SOURCE
      : toolbarSource;

  await ensureDir(path.join(ROOT, "icons"));
  await ensureDir(path.join(ROOT, "store-assets"));

  // Master raster copy for compatibility
  const logoSourcePng = path.join(ROOT, "assets", "logo-source.png");
  await renderPng(LOGO_SOURCE, 1024, logoSourcePng);
  console.log("  assets/logo-source.png (1024x1024)");

  // Extension toolbar icons (frameless ribbon, transparent bg)
  await renderPng(toolbar16Source, 16, path.join(ROOT, "icons", "icon16.png"));
  console.log("  icons/icon16.png (toolbar, 16x16)");
  await renderPng(toolbarSource, 48, path.join(ROOT, "icons", "icon48.png"));
  console.log("  icons/icon48.png (toolbar, 48x48)");
  await renderPng(toolbarSource, 128, path.join(ROOT, "icons", "icon128.png"));
  console.log("  icons/icon128.png (toolbar, 128x128)");

  // App UI icons (popup, options, search, linkwarden-save, notifications)
  await renderPng(LOGO_SOURCE, 48, path.join(ROOT, "icons", "icon48-plain.png"));
  console.log("  icons/icon48-plain.png (app, 48x48)");
  await renderPng(
    LOGO_SOURCE,
    128,
    path.join(ROOT, "icons", "icon128-plain.png")
  );
  console.log("  icons/icon128-plain.png (app, 128x128)");

  // Store icon
  await renderPng(
    LOGO_SOURCE,
    128,
    path.join(ROOT, "store-assets", "icon128-store.png")
  );
  console.log("  store-assets/icon128-store.png (128x128)");

  // Favicons (project root)
  const favicon16 = path.join(ROOT, "favicon-16x16.png");
  const favicon32 = path.join(ROOT, "favicon-32x32.png");
  const appleTouch = path.join(ROOT, "apple-touch-icon.png");
  const faviconIco = path.join(ROOT, "favicon.ico");
  const favicon48Tmp = path.join(ROOT, ".favicon-48-tmp.png");

  await renderPng(toolbar16Source, 16, favicon16);
  await renderPng(toolbarSource, 32, favicon32);
  await renderPng(LOGO_SOURCE, 180, appleTouch, { flatten: APPLE_TOUCH_BG });
  await renderPng(toolbarSource, 48, favicon48Tmp);
  console.log("  favicon-16x16.png");
  console.log("  favicon-32x32.png");
  console.log("  apple-touch-icon.png (180x180, flattened #0d1117)");

  const icoBuf = await pngToIco([favicon16, favicon32, favicon48Tmp]);
  fs.writeFileSync(faviconIco, icoBuf);
  fs.unlinkSync(favicon48Tmp);
  console.log("  favicon.ico (16, 32, 48)");

  console.log("\nDone.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
