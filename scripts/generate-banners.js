#!/usr/bin/env node
/**
 * Generate all promotional banners from assets/logo.svg using Playwright Chromium.
 * Usage: node scripts/generate-banners.js
 *
 * Outputs (exact pixel dimensions, PNG):
 *   - store-assets/promo-marquee.png                           (1400x560)
 *   - store-assets/marquee_promo_tile_chromestore_1400x560.png (1400x560 copy)
 *   - store-assets/promo-small.png                             (440x280)
 *   - store-assets/small_promo_tile_chromestore_440x280.png    (440x280 copy)
 *   - store-assets/promo-large.png                             (920x680)
 *   - store-assets/promo-1280-640.png                          (1280x640)
 *   - store-assets/marquee_promo_tille-chromestore_1280x800.png (1280x800)
 */

const fs = require("fs");
const path = require("path");
const { chromium } = require("@playwright/test");

const ROOT = path.resolve(__dirname, "..");
const LOGO_SVG_PATH = path.join(ROOT, "assets", "logo.svg");
const STORE_ASSETS = path.join(ROOT, "store-assets");

function loadLogoDataUri() {
  if (!fs.existsSync(LOGO_SVG_PATH)) {
    throw new Error(`Logo SVG not found: ${LOGO_SVG_PATH}`);
  }
  const svg = fs.readFileSync(LOGO_SVG_PATH);
  return `data:image/svg+xml;base64,${svg.toString("base64")}`;
}

/* ---- Accurate inline vector brand marks ---- */

const PROVIDER_ICONS = {
  github: `<svg viewBox="0 0 24 24" width="16" height="16" fill="#e6edf3" aria-hidden="true">
    <path d="M12 .5C5.65.5.5 5.65.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.16-1.18 3.16-1.18.63 1.59.23 2.76.12 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.69 5.4-5.25 5.68.41.36.78 1.06.78 2.13v3.16c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z"/>
  </svg>`,

  gitlab: `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
    <path fill="#e24329" d="M22.65 14.39 12 22.13 1.35 14.39a.84.84 0 0 1-.3-.94l1.22-3.78 2.44-7.51A.42.42 0 0 1 5.5 2.1l2.44 7.51h8.12l2.44-7.51a.42.42 0 0 1 .79.06l2.44 7.51 1.22 3.78a.84.84 0 0 1-.3.94Z"/>
    <path fill="#fc6d26" d="M12 22.13 7.94 9.61H2.27L12 22.13ZM12 22.13l4.06-12.52h5.67L12 22.13Z"/>
    <path fill="#fca326" d="M2.27 9.61 1.05 13.45a.84.84 0 0 0 .3.94L12 22.13 2.27 9.61ZM21.73 9.61l1.22 3.84a.84.84 0 0 1-.3.94L12 22.13l9.73-12.52Z"/>
  </svg>`,

  // Authentic Codeberg circle-with-iceberg-ray mark
  codeberg: `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="none" stroke="#2185d0" stroke-width="1.6" opacity="0.35"/>
    <path fill="#2185d0" d="M12.22 6.84a.24.24 0 0 0-.44 0l-.16.43L5.6 19.65A10.5 10.5 0 0 0 12 22.5a10.5 10.5 0 0 0 6.4-2.85L12.38 7.27l-.16-.43Z" opacity="0.45"/>
    <path fill="#3da4f5" d="M12.28 6.84 18.4 19.65a10.48 10.48 0 0 0 4.1-8.33A10.5 10.5 0 0 0 12 1.5a10.5 10.5 0 0 0-10.5 10.5c0 3.06 1.31 5.82 3.41 7.73l6.87-12.89a.28.28 0 0 1 .5 0Zm-.28.86-2.9 14.37A10.5 10.5 0 0 0 12 22.5a10.5 10.5 0 0 0 5.3-1.44L12 7.7Z"/>
  </svg>`,

  gitea: `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
    <path fill="#609926" d="M4.2 6.8c-.5 0-.9.1-1.3.3-.9.5-1.5 1.5-1.4 2.8.1 2.2 1.8 4.4 4.1 4.6.5 2.4 1.6 4.4 3 5.2h6.8c2-.9 3.6-4.7 3.6-8.4V6.8H4.2Zm.2 5.9c-1.2-.2-2-1.4-2.1-2.8 0-.6.2-1.1.6-1.3.3-.2.7-.2 1.2-.2v4.3h.3Z"/>
    <rect x="10.2" y="10.5" width="4.8" height="4.8" rx="0.9" transform="rotate(24 12.6 12.9)" fill="#f0fdf4"/>
    <path d="M12 6.8v3.9" stroke="#f0fdf4" stroke-width="1.3"/>
    <circle cx="12.5" cy="11.9" r="0.6" fill="#609926"/>
    <circle cx="12.1" cy="13.8" r="0.6" fill="#609926"/>
    <circle cx="13.8" cy="13.1" r="0.6" fill="#609926"/>
  </svg>`,

  // Authentic Forgejo branch-loop mark
  forgejo: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
    <path d="M6.5 18V12.5C6.5 9.2 9.2 6.5 12.5 6.5H15.5" stroke="#f97316" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M6.5 18V14.5C6.5 12.5 8.5 11.5 11 11.5H15.5" stroke="#fb923c" stroke-width="2.4" stroke-linecap="round"/>
    <circle cx="6.5" cy="18.5" r="2.2" fill="#0d1117" stroke="#f97316" stroke-width="2"/>
    <circle cx="17.5" cy="6.5" r="2.2" fill="#0d1117" stroke="#f97316" stroke-width="2"/>
    <circle cx="17.5" cy="11.5" r="2.2" fill="#0d1117" stroke="#fb923c" stroke-width="2"/>
  </svg>`,

  gogs: `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
    <path fill="#e5534b" d="M10.6 2h2.8l.5 2.4c.6.2 1.2.4 1.7.7l2.1-1.3 2 2-1.3 2.1c.3.5.6 1.1.7 1.7l2.4.5v2.8l-2.4.5c-.2.6-.4 1.2-.7 1.7l1.3 2.1-2 2-2.1-1.3c-.5.3-1.1.6-1.7.7l-.5 2.4h-2.8l-.5-2.4c-.6-.2-1.2-.4-1.7-.7l-2.1 1.3-2-2 1.3-2.1a7.4 7.4 0 0 1-.7-1.7l-2.4-.5v-2.8l2.4-.5c.2-.6.4-1.2.7-1.7L4.3 5.8l2-2 2.1 1.3c.5-.3 1.1-.6 1.7-.7L10.6 2Z"/>
    <path fill="none" stroke="#fff5f5" stroke-width="2.1" stroke-linecap="round" d="M15 9.8A3.8 3.8 0 1 0 15.8 12h-3.1"/>
  </svg>`,

  linkwarden: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
    <path d="M13.2 2.5 5 13.4h6.1l-.9 8.1L19 10.6h-6.2l.4-8.1Z" fill="#38bdf8" stroke="#7dd3fc" stroke-width="1" stroke-linejoin="round"/>
  </svg>`,
};

/* ---- Lucide-style stroke icons for feature pills & cards ---- */

const FEATURE_ICONS = {
  merge: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/>
    <path d="M6 21V9a9 9 0 0 0 9 9"/>
  </svg>`,
  shield: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/>
    <path d="m9 12 2 2 4-4"/>
  </svg>`,
  layers: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/>
    <path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/>
    <path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>
  </svg>`,
  key: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="7.5" cy="15.5" r="5.5"/>
    <path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/>
  </svg>`,
  gitBranch: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <line x1="6" x2="6" y1="3" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/>
    <path d="M18 9a9 9 0 0 1-9 9"/>
  </svg>`,
  lock: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect width="18" height="11" x="3" y="11" rx="2" ry="2"/>
    <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
  </svg>`,
  zap: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>
  </svg>`,
};

const PROVIDERS = [
  { key: "github", label: "GitHub" },
  { key: "gitlab", label: "GitLab" },
  { key: "codeberg", label: "Codeberg" },
  { key: "gitea", label: "Gitea" },
  { key: "forgejo", label: "Forgejo" },
  { key: "gogs", label: "Gogs" },
  { key: "linkwarden", label: "Linkwarden" },
];

function providerChipsHtml(compact = false) {
  return PROVIDERS.map(
    (p) => `<span class="provider-chip${compact ? " compact" : ""}">${PROVIDER_ICONS[p.key]}<span>${p.label}</span></span>`
  ).join("\n");
}

function backgroundDecorSvg(width, height) {
  return `<svg class="bg-lines" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M ${Math.round(width * 0.72)} -20 C ${Math.round(width * 0.72)} ${Math.round(height * 0.34)}, ${Math.round(width * 0.90)} ${Math.round(height * 0.28)}, ${Math.round(width * 0.93)} ${height + 20}" stroke="rgba(56,189,248,0.085)" stroke-width="2"/>
    <path d="M ${Math.round(width * 0.78)} -20 C ${Math.round(width * 0.78)} ${Math.round(height * 0.50)}, ${Math.round(width * 0.96)} ${Math.round(height * 0.44)}, ${Math.round(width * 1.02)} ${Math.round(height * 0.85)}" stroke="rgba(16,208,132,0.08)" stroke-width="2"/>
    <circle cx="${Math.round(width * 0.835)}" cy="${Math.round(height * 0.275)}" r="4.5" fill="#0d1117" stroke="rgba(56,189,248,0.28)" stroke-width="2"/>
    <circle cx="${Math.round(width * 0.892)}" cy="${Math.round(height * 0.52)}" r="4.5" fill="#0d1117" stroke="rgba(16,208,132,0.26)" stroke-width="2"/>
    <path d="M -20 ${Math.round(height * 0.82)} C ${Math.round(width * 0.14)} ${Math.round(height * 0.76)}, ${Math.round(width * 0.22)} ${Math.round(height * 0.94)}, ${Math.round(width * 0.34)} ${height + 20}" stroke="rgba(37,99,235,0.09)" stroke-width="1.5"/>
  </svg>`;
}

const BASE_CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: #090d14;
    color: #f8fafc;
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .canvas {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background:
      radial-gradient(ellipse 58% 68% at 22% 50%, rgba(37, 99, 235, 0.20), transparent 70%),
      radial-gradient(ellipse 54% 62% at 86% 84%, rgba(16, 185, 129, 0.14), transparent 72%),
      linear-gradient(135deg, #090d14 0%, #0d1117 55%, #0a1019 100%);
  }
  .dot-grid {
    position: absolute;
    inset: 0;
    background-image: radial-gradient(rgba(255, 255, 255, 0.048) 1px, transparent 1px);
    background-size: 28px 28px;
    -webkit-mask-image: radial-gradient(ellipse 88% 84% at 50% 50%, #000 35%, transparent 100%);
    mask-image: radial-gradient(ellipse 88% 84% at 50% 50%, #000 35%, transparent 100%);
    pointer-events: none;
  }
  .bg-lines {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    padding: 6px 14px;
    border-radius: 999px;
    border: 1px solid rgba(148, 163, 184, 0.18);
    background: rgba(15, 23, 42, 0.65);
    color: #cbd5e1;
    font-family: 'Fira Code', monospace;
    font-size: 12px;
    font-weight: 500;
    letter-spacing: 0.09em;
    white-space: nowrap;
  }
  .eyebrow-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #10d084;
    box-shadow: 0 0 10px rgba(16, 208, 132, 0.85);
    flex-shrink: 0;
  }
  .headline {
    font-family: 'Inter Display', 'Inter', -apple-system, sans-serif;
    font-weight: 800;
    letter-spacing: -0.04em;
    line-height: 1.02;
    color: #f8fafc;
  }
  .subtitle {
    color: #94a3b8;
    font-weight: 450;
    line-height: 1.35;
    letter-spacing: -0.01em;
  }
  .subtitle strong {
    color: #e2e8f0;
    font-weight: 600;
  }
  .provider-row {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 9px;
  }
  .provider-chip {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 7px 12px;
    border-radius: 10px;
    background: rgba(22, 29, 41, 0.78);
    border: 1px solid rgba(255, 255, 255, 0.085);
    color: #e2e8f0;
    font-size: 13.5px;
    font-weight: 550;
    white-space: nowrap;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.2);
  }
  .provider-chip svg {
    width: 16px;
    height: 16px;
    flex-shrink: 0;
  }
  .provider-chip.compact {
    padding: 6px 10px;
    gap: 6px;
    font-size: 12.5px;
    border-radius: 9px;
  }
  .provider-chip.compact svg {
    width: 14px;
    height: 14px;
  }
  .feature-row {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 10px;
  }
  .feature-pill {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 7px 13px;
    border-radius: 999px;
    background: rgba(16, 208, 132, 0.07);
    border: 1px solid rgba(56, 189, 248, 0.18);
    color: #cbd5e1;
    font-size: 13.5px;
    font-weight: 500;
    white-space: nowrap;
  }
  .feature-pill svg {
    width: 15px;
    height: 15px;
    color: #38bdf8;
    flex-shrink: 0;
  }
  .feature-pill.emerald svg {
    color: #34d399;
  }
  .logo-stage {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .logo-halo {
    position: absolute;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(37, 99, 235, 0.34) 0%, rgba(16, 185, 129, 0.18) 46%, transparent 72%);
    filter: blur(26px);
    pointer-events: none;
  }
  .logo-ring {
    position: absolute;
    border-radius: 50%;
    border: 1px solid rgba(255, 255, 255, 0.065);
    pointer-events: none;
  }
  .logo-img {
    position: relative;
    z-index: 2;
    display: block;
    filter: drop-shadow(0 22px 42px rgba(0, 0, 0, 0.52));
  }
`;

/* ---- Template 1 & 2: Horizontal Hero (1400x560 Marquee & 1280x640 Social) ---- */

function renderHorizontalHero({ width, height, logoUri, isSocial = false }) {
  const padX = isSocial ? 68 : 76;
  const gap = isSocial ? 54 : 64;
  const logoSize = isSocial ? 248 : 264;
  const ringSize = isSocial ? 324 : 348;
  const haloSize = isSocial ? 340 : 370;
  const titleSize = isSocial ? 74 : 82;
  const subtitleSize = isSocial ? 25 : 27;
  const chipCompact = isSocial;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  ${BASE_CSS}
  .canvas {
    display: flex;
    align-items: center;
    padding: 0 ${padX}px;
    gap: ${gap}px;
  }
  .logo-stage {
    width: ${ringSize}px;
    height: ${ringSize}px;
  }
  .logo-halo {
    width: ${haloSize}px;
    height: ${haloSize}px;
  }
  .logo-ring {
    width: ${ringSize}px;
    height: ${ringSize}px;
  }
  .logo-ring.outer {
    width: ${ringSize + 58}px;
    height: ${ringSize + 58}px;
    border-color: rgba(255, 255, 255, 0.035);
  }
  .logo-img {
    width: ${logoSize}px;
    height: ${logoSize}px;
  }
  .content {
    position: relative;
    z-index: 2;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    min-width: 0;
  }
  .headline {
    font-size: ${titleSize}px;
    margin-top: ${isSocial ? 18 : 20}px;
  }
  .subtitle {
    font-size: ${subtitleSize}px;
    margin-top: 12px;
  }
  .provider-row {
    margin-top: ${isSocial ? 28 : 30}px;
  }
  .feature-row {
    margin-top: 16px;
  }
  ${
    isSocial
      ? `.feature-pill { font-size: 12.5px; padding: 6px 12px; }
         .eyebrow { font-size: 11px; }`
      : ""
  }
</style>
</head>
<body>
  <div class="canvas">
    <div class="dot-grid"></div>
    ${backgroundDecorSvg(width, height)}
    <div class="logo-stage">
      <div class="logo-halo"></div>
      <div class="logo-ring outer"></div>
      <div class="logo-ring"></div>
      <img class="logo-img" src="${logoUri}" alt="GitSyncMarks logo">
    </div>
    <div class="content">
      <span class="eyebrow"><span class="eyebrow-dot"></span>OPEN SOURCE · CHROME · FIREFOX · COMPANION APP</span>
      <h1 class="headline">GitSyncMarks</h1>
      <p class="subtitle">Your bookmarks, safe in your <strong>Git repo</strong>.</p>
      <div class="provider-row">
        ${providerChipsHtml(chipCompact)}
      </div>
      <div class="feature-row">
        <span class="feature-pill">${FEATURE_ICONS.merge}Three-Way Merge</span>
        <span class="feature-pill emerald">${FEATURE_ICONS.shield}Private &amp; Encrypted</span>
        <span class="feature-pill">${FEATURE_ICONS.layers}Multi-Profile</span>
        <span class="feature-pill emerald">${FEATURE_ICONS.key}Bitwarden Backup</span>
      </div>
    </div>
  </div>
</body>
</html>`;
}

/* ---- Template 3: Small Promo Tile (440x280) ---- */

function renderSmallTile({ width, height, logoUri }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  ${BASE_CSS}
  .canvas {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    padding: 20px 22px;
    background:
      radial-gradient(ellipse 68% 60% at 50% 34%, rgba(37, 99, 235, 0.24), transparent 72%),
      radial-gradient(ellipse 56% 52% at 80% 88%, rgba(16, 185, 129, 0.16), transparent 72%),
      linear-gradient(150deg, #090d14 0%, #0d1117 58%, #0a111a 100%);
  }
  .dot-grid {
    background-size: 20px 20px;
  }
  .logo-stage {
    width: 96px;
    height: 96px;
  }
  .logo-halo {
    width: 136px;
    height: 136px;
    filter: blur(20px);
  }
  .logo-img {
    width: 88px;
    height: 88px;
    filter: drop-shadow(0 12px 24px rgba(0, 0, 0, 0.55));
  }
  .headline {
    position: relative;
    z-index: 2;
    font-size: 34px;
    letter-spacing: -0.03em;
    margin-top: 12px;
  }
  .subtitle {
    position: relative;
    z-index: 2;
    font-size: 14.5px;
    margin-top: 6px;
    color: #94a3b8;
  }
  .pill-row {
    position: relative;
    z-index: 2;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    margin-top: 18px;
  }
  .mini-pill {
    padding: 5px 11px;
    border-radius: 999px;
    border: 1px solid rgba(56, 189, 248, 0.22);
    background: rgba(15, 23, 42, 0.78);
    color: #dbeafe;
    font-size: 11.5px;
    font-weight: 600;
    letter-spacing: 0.01em;
    white-space: nowrap;
  }
  .mini-pill.emerald {
    border-color: rgba(16, 208, 132, 0.26);
    color: #d1fae5;
  }
</style>
</head>
<body>
  <div class="canvas">
    <div class="dot-grid"></div>
    ${backgroundDecorSvg(width, height)}
    <div class="logo-stage">
      <div class="logo-halo"></div>
      <img class="logo-img" src="${logoUri}" alt="GitSyncMarks logo">
    </div>
    <h1 class="headline">GitSyncMarks</h1>
    <p class="subtitle">Your bookmarks, safe in your <strong>Git repo</strong>.</p>
    <div class="pill-row">
      <span class="mini-pill">Multi-Provider Git</span>
      <span class="mini-pill emerald">3-Way Merge</span>
      <span class="mini-pill">Private</span>
    </div>
  </div>
</body>
</html>`;
}

/* ---- Template 4: Editorial Showcase (920x680 & 1280x800) ---- */

function renderShowcase({ width, height, logoUri }) {
  const isLarge = width >= 1200;
  const padX = isLarge ? 76 : 44;
  const padY = isLarge ? 62 : 48;
  const logoSize = isLarge ? 124 : 108;
  const titleSize = isLarge ? 72 : 56;
  const subtitleSize = isLarge ? 25 : 21;
  const cardPad = isLarge ? "26px 28px" : "20px 20px";
  const cardTitle = isLarge ? 20 : 17;
  const cardDesc = isLarge ? 15 : 13;
  const gridGap = isLarge ? 20 : 14;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  ${BASE_CSS}
  .canvas {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    padding: ${padY}px ${padX}px;
    background:
      radial-gradient(ellipse 64% 48% at 50% 18%, rgba(37, 99, 235, 0.19), transparent 72%),
      radial-gradient(ellipse 52% 48% at 86% 88%, rgba(16, 185, 129, 0.14), transparent 72%),
      linear-gradient(155deg, #090d14 0%, #0d1117 52%, #0a1019 100%);
  }
  .top-section {
    position: relative;
    z-index: 2;
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 100%;
  }
  .eyebrow {
    font-size: ${isLarge ? 12 : 11}px;
    padding: ${isLarge ? "7px 16px" : "6px 14px"};
  }
  .hero-lockup {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: ${isLarge ? 32 : 24}px;
    margin-top: ${isLarge ? 34 : 26}px;
  }
  .logo-stage {
    width: ${logoSize}px;
    height: ${logoSize}px;
  }
  .logo-halo {
    width: ${logoSize + 72}px;
    height: ${logoSize + 72}px;
  }
  .logo-img {
    width: ${logoSize}px;
    height: ${logoSize}px;
    filter: drop-shadow(0 16px 32px rgba(0, 0, 0, 0.55));
  }
  .hero-copy {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
  }
  .headline {
    font-size: ${titleSize}px;
  }
  .subtitle {
    font-size: ${subtitleSize}px;
    margin-top: 8px;
  }
  .provider-band {
    position: relative;
    z-index: 2;
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 100%;
    gap: ${isLarge ? 18 : 14}px;
  }
  .branch-divider {
    display: flex;
    align-items: center;
    width: 100%;
    max-width: ${isLarge ? 920 : 760}px;
    gap: 10px;
  }
  .branch-line {
    flex: 1;
    height: 1px;
    background: linear-gradient(90deg, transparent, rgba(56, 189, 248, 0.35), rgba(16, 208, 132, 0.35), transparent);
  }
  .commit-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #0d1117;
    border: 2px solid #38bdf8;
    box-shadow: 0 0 8px rgba(56, 189, 248, 0.45);
  }
  .commit-dot.emerald {
    border-color: #10d084;
    box-shadow: 0 0 8px rgba(16, 208, 132, 0.45);
  }
  .provider-row {
    justify-content: center;
    gap: ${isLarge ? 11 : 8}px;
  }
  .provider-chip {
    ${isLarge ? "padding: 9px 15px; font-size: 14.5px; gap: 8px;" : "padding: 7px 11px; font-size: 12.5px; gap: 6px;"}
  }
  .provider-chip svg {
    ${isLarge ? "width: 18px; height: 18px;" : "width: 15px; height: 15px;"}
  }
  .feature-grid {
    position: relative;
    z-index: 2;
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: ${gridGap}px;
    width: 100%;
  }
  .feature-card {
    display: flex;
    align-items: flex-start;
    gap: ${isLarge ? 18 : 14}px;
    padding: ${cardPad};
    border-radius: 16px;
    background: rgba(22, 29, 41, 0.72);
    border: 1px solid rgba(255, 255, 255, 0.08);
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.24);
  }
  .card-icon {
    width: ${isLarge ? 44 : 38}px;
    height: ${isLarge ? 44 : 38}px;
    border-radius: 11px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    background: rgba(37, 99, 235, 0.14);
    border: 1px solid rgba(56, 189, 248, 0.26);
    color: #60a5fa;
  }
  .card-icon.emerald {
    background: rgba(16, 185, 129, 0.14);
    border-color: rgba(16, 208, 132, 0.28);
    color: #34d399;
  }
  .card-icon svg {
    width: ${isLarge ? 21 : 18}px;
    height: ${isLarge ? 21 : 18}px;
  }
  .card-title {
    font-family: 'Inter Display', 'Inter', sans-serif;
    font-size: ${cardTitle}px;
    font-weight: 700;
    color: #f1f5f9;
    letter-spacing: -0.02em;
    line-height: 1.25;
  }
  .card-desc {
    font-size: ${cardDesc}px;
    color: #94a3b8;
    line-height: 1.45;
    margin-top: 5px;
  }
</style>
</head>
<body>
  <div class="canvas">
    <div class="dot-grid"></div>
    ${backgroundDecorSvg(width, height)}

    <div class="top-section">
      <span class="eyebrow"><span class="eyebrow-dot"></span>OPEN SOURCE · CHROME · FIREFOX · COMPANION APP</span>
      <div class="hero-lockup">
        <div class="logo-stage">
          <div class="logo-halo"></div>
          <img class="logo-img" src="${logoUri}" alt="GitSyncMarks logo">
        </div>
        <div class="hero-copy">
          <h1 class="headline">GitSyncMarks</h1>
          <p class="subtitle">Your bookmarks, safe in your <strong>Git repo</strong>.</p>
        </div>
      </div>
    </div>

    <div class="provider-band">
      <div class="branch-divider">
        <div class="branch-line"></div>
        <span class="commit-dot"></span>
        <span class="commit-dot emerald"></span>
        <span class="commit-dot"></span>
        <div class="branch-line"></div>
      </div>
      <div class="provider-row">
        ${providerChipsHtml(false)}
      </div>
    </div>

    <div class="feature-grid">
      <div class="feature-card">
        <div class="card-icon">${FEATURE_ICONS.gitBranch}</div>
        <div>
          <div class="card-title">Multi-Provider Git Sync</div>
          <div class="card-desc">GitHub, GitLab, Codeberg, Gitea, Forgejo &amp; Gogs</div>
        </div>
      </div>
      <div class="feature-card">
        <div class="card-icon emerald">${FEATURE_ICONS.merge}</div>
        <div>
          <div class="card-title">Three-Way Merge &amp; History</div>
          <div class="card-desc">Conflict resolution, diff preview &amp; one-click restore</div>
        </div>
      </div>
      <div class="feature-card">
        <div class="card-icon emerald">${FEATURE_ICONS.lock}</div>
        <div>
          <div class="card-title">Private by Design</div>
          <div class="card-desc">Direct API sync, zero middleman, encrypted backups</div>
        </div>
      </div>
      <div class="feature-card">
        <div class="card-icon">${FEATURE_ICONS.zap}</div>
        <div>
          <div class="card-title">Linkwarden &amp; Bitwarden</div>
          <div class="card-desc">Page archiving, collection sync &amp; versioned vault backup</div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

async function renderBanner(browser, { width, height, html, outputPath, copies = [] }) {
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: 1,
  });
  try {
    await page.setContent(html, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: outputPath, type: "png" });
    console.log(`  ${path.relative(ROOT, outputPath)} (${width}x${height})`);
    for (const copyPath of copies) {
      fs.copyFileSync(outputPath, copyPath);
      console.log(`  ${path.relative(ROOT, copyPath)} (${width}x${height}, copy)`);
    }
  } finally {
    await page.close();
  }
}

async function main() {
  const logoUri = loadLogoDataUri();
  fs.mkdirSync(STORE_ASSETS, { recursive: true });

  const browser = await chromium.launch();
  try {
    // 1. Marquee 1400x560 + Chrome Web Store copy
    await renderBanner(browser, {
      width: 1400,
      height: 560,
      html: renderHorizontalHero({ width: 1400, height: 560, logoUri, isSocial: false }),
      outputPath: path.join(STORE_ASSETS, "promo-marquee.png"),
      copies: [path.join(STORE_ASSETS, "marquee_promo_tile_chromestore_1400x560.png")],
    });

    // 2. Social 2:1 1280x640 (GitHub Social Preview / OG)
    await renderBanner(browser, {
      width: 1280,
      height: 640,
      html: renderHorizontalHero({ width: 1280, height: 640, logoUri, isSocial: true }),
      outputPath: path.join(STORE_ASSETS, "promo-1280-640.png"),
    });

    // 3. Small Promo Tile 440x280 + Chrome Web Store copy
    await renderBanner(browser, {
      width: 440,
      height: 280,
      html: renderSmallTile({ width: 440, height: 280, logoUri }),
      outputPath: path.join(STORE_ASSETS, "promo-small.png"),
      copies: [path.join(STORE_ASSETS, "small_promo_tile_chromestore_440x280.png")],
    });

    // 4. Showcase 920x680
    await renderBanner(browser, {
      width: 920,
      height: 680,
      html: renderShowcase({ width: 920, height: 680, logoUri }),
      outputPath: path.join(STORE_ASSETS, "promo-large.png"),
    });

    // 5. Chrome Web Store Feature Graphic 1280x800
    await renderBanner(browser, {
      width: 1280,
      height: 800,
      html: renderShowcase({ width: 1280, height: 800, logoUri }),
      outputPath: path.join(STORE_ASSETS, "marquee_promo_tille-chromestore_1280x800.png"),
    });
  } finally {
    await browser.close();
  }

  console.log("\nDone.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
