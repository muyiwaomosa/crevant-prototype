#!/usr/bin/env node
// Builds public/media/brand/share-card.jpg (1200 x 630): the picture a shared Splitpost link shows in WhatsApp, Messages
// and so on (index.html, og:image). The logo and the approved headline beside a homepage photo, with the split between.
// Run with: node scripts/brand/build-share-card.mjs (uses the preinstalled Playwright Chromium)
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const uri = (type, ...path) => `data:image/${type};base64,${readFileSync(join(ROOT, ...path)).toString('base64')}`
const { chromium } = createRequire(import.meta.url)('playwright')
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
await page.setContent(
  `<!doctype html><html><head><link href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..900&display=swap" rel="stylesheet"></head>
  <body style="margin:0"><div style="position:relative;width:1200px;height:630px;overflow:hidden;background:#f6b888;color:#faf7f1;font-family:Archivo,Arial,sans-serif">
    <img src="${uri('webp', 'public', 'media', 'landing', 'photos', 'community-table-1200.webp')}" style="position:absolute;right:0;top:0;width:640px;height:630px;object-fit:cover;clip-path:polygon(150px 0,100% 0,100% 100%,0 100%)">
    <div style="position:absolute;inset:0;background:#2447a6;clip-path:polygon(0 0,696px 0,546px 100%,0 100%)"></div>
    <div style="position:absolute;left:64px;top:64px;display:flex;align-items:center;gap:20px">
      <img src="${uri('svg+xml', 'src', 'logo', 'splitpost-logo.svg')}" style="width:92px;height:92px">
      <span style="font-weight:900;font-size:50px;letter-spacing:-0.02em;font-stretch:108%">splitpost</span>
    </div>
    <div style="position:absolute;left:64px;bottom:72px;font-weight:900;font-size:76px;line-height:1;letter-spacing:-0.02em;font-stretch:95%">
      <div>You Create<br>The Post.</div><div style="margin-top:14px;color:#f6b888">You Deserve<br>a Split.</div>
    </div>
  </div></body></html>`,
  { waitUntil: 'networkidle' },
)
await page.evaluate(() => document.fonts.ready)
writeFileSync(join(ROOT, 'public', 'media', 'brand', 'share-card.jpg'), await page.screenshot({ type: 'jpeg', quality: 84 }))
await browser.close()
