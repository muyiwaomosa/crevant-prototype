#!/usr/bin/env node
// SP-UX-002 v1.3 visual comparison (10-STAGING-READINESS.md section 3 step 8, section 4 row V): the approved baseline
// screenshots (docs/sp-ux-002/v1.3/baseline/screenshots) beside the same screens captured on hosted Staging by
// e2e/hosted/sp-ux-002-v13.hosted.cjs (its screens/ folder, named as the baseline names them), one screen per row,
// baseline left and Staging right, in one HTML page for the founder's and Claude's review.
//
//   node scripts/ux13-visual-compare.mjs --hosted <folder> [--baseline <folder>] --out <folder>
//
// --hosted   the folder with the Staging screenshots (the downloaded "staging-acceptance-browser" artifact, or its
//            screens/ folder); its results.md, if there, is shown at the top of the page
// --baseline default docs/sp-ux-002/v1.3/baseline/screenshots
// --out      where the report goes (created): index.html, layout.json and copies of both sets of images
//
// Pixel differences mean nothing here (the prototype draws shapes where the app shows real photos, names and
// numbers), so there is no pixel diff. A simple layout check is added as a hint only: each image is reduced to a grid
// of how much content each band holds (in the preinstalled Chromium, through Playwright: no new dependency), and the
// vertical and grid profiles of the two are correlated. A low score flags a screen to look at first; it decides
// nothing. Visual acceptance is the founder's (README.md, "How implementation is compared").
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { createRequire } from 'node:module'

const root = new URL('..', import.meta.url).pathname
const args = process.argv.slice(2)
const arg = (k, d) => {
  const i = args.indexOf(k)
  return i >= 0 && args[i + 1] ? args[i + 1] : d
}
if (args.includes('--help') || !arg('--hosted') || !arg('--out')) {
  console.error('Usage: node scripts/ux13-visual-compare.mjs --hosted <folder> [--baseline <folder>] --out <folder>')
  process.exit(args.includes('--help') ? 0 : 2)
}
let hosted = resolve(arg('--hosted'))
if (existsSync(join(hosted, 'screens'))) hosted = join(hosted, 'screens')
const baseline = resolve(arg('--baseline', join(root, 'docs/sp-ux-002/v1.3/baseline/screenshots')))
const out = resolve(arg('--out'))
if (!existsSync(baseline)) {
  console.error(`No baseline folder: ${baseline}`)
  process.exit(2)
}
if (!existsSync(hosted)) {
  console.error(`No Staging screenshots folder: ${hosted}`)
  process.exit(2)
}

// What each baseline screen shows, from the baseline README's table.
const readme = join(baseline, '..', 'README.md')
const shows = new Map()
if (existsSync(readme)) {
  for (const m of readFileSync(readme, 'utf8').matchAll(/^\| \[([a-z0-9-]+\.png)\]\([^)]*\) \| ([^|]+) \|/gm)) shows.set(m[1], m[2].trim())
}
const names = readdirSync(baseline).filter((n) => /^[md]\d\d-[a-z0-9-]+\.png$/.test(n)).sort((a, b) => (a[0] === b[0] ? a.localeCompare(b) : a[0] === 'm' ? -1 : 1))
const extra = readdirSync(hosted).filter((n) => n.endsWith('.png') && !names.includes(n)).sort()
mkdirSync(join(out, 'baseline'), { recursive: true })
mkdirSync(join(out, 'staging'), { recursive: true })
const rows = names.map((name) => {
  copyFileSync(join(baseline, name), join(out, 'baseline', name))
  const has = existsSync(join(hosted, name))
  if (has) copyFileSync(join(hosted, name), join(out, 'staging', name))
  return { name, shows: shows.get(name) ?? '', viewport: name.startsWith('m') ? 'mobile' : 'desktop', staging: has }
})

// The layout hint, in Chromium.
async function layoutScores() {
  let chromium
  try {
    ;({ chromium } = createRequire(import.meta.url)('playwright'))
  } catch {
    return { error: 'Playwright is not installed here, so there is no layout hint' }
  }
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.setContent('<!doctype html><title>layout</title>')
    const scores = {}
    for (const r of rows.filter((x) => x.staging)) {
      const a = `data:image/png;base64,${readFileSync(join(baseline, r.name)).toString('base64')}`
      const b = `data:image/png;base64,${readFileSync(join(hosted, r.name)).toString('base64')}`
      scores[r.name] = await page.evaluate(async ([srcA, srcB]) => {
        const COLS = 12
        const ROWS = 32
        const load = (src) => new Promise((ok, no) => {
          const i = new Image()
          i.onload = () => ok(i)
          i.onerror = no
          i.src = src
        })
        // How much of each cell is content: pixels away from the page's background (the commonest border colour).
        const grid = (img) => {
          const c = document.createElement('canvas')
          c.width = img.naturalWidth
          c.height = img.naturalHeight
          const x = c.getContext('2d', { willReadFrequently: true })
          x.drawImage(img, 0, 0)
          const d = x.getImageData(0, 0, c.width, c.height).data
          const lum = (i) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]
          const counts = new Map()
          for (let px = 0; px < c.width; px += 4) {
            for (const py of [0, c.height - 1]) {
              const k = Math.round(lum((py * c.width + px) * 4) / 8)
              counts.set(k, (counts.get(k) || 0) + 1)
            }
          }
          const bg = [...counts.entries()].sort((p, q) => q[1] - p[1])[0][0] * 8
          const g = new Array(COLS * ROWS).fill(0)
          const n = new Array(COLS * ROWS).fill(0)
          for (let py = 0; py < c.height; py += 2) {
            for (let px = 0; px < c.width; px += 2) {
              const cell = Math.min(ROWS - 1, Math.floor((py / c.height) * ROWS)) * COLS + Math.min(COLS - 1, Math.floor((px / c.width) * COLS))
              n[cell]++
              if (Math.abs(lum((py * c.width + px) * 4) - bg) > 24) g[cell]++
            }
          }
          return g.map((v, i) => v / Math.max(1, n[i]))
        }
        const corr = (p, q) => {
          const m = (v) => v.reduce((s, x) => s + x, 0) / v.length
          const mp = m(p)
          const mq = m(q)
          let num = 0
          let dp = 0
          let dq = 0
          for (let i = 0; i < p.length; i++) {
            num += (p[i] - mp) * (q[i] - mq)
            dp += (p[i] - mp) ** 2
            dq += (q[i] - mq) ** 2
          }
          return dp && dq ? num / Math.sqrt(dp * dq) : 0
        }
        const [ia, ib] = await Promise.all([load(srcA), load(srcB)])
        const ga = grid(ia)
        const gb = grid(ib)
        const rowsOf = (g) => Array.from({ length: ROWS }, (_, r) => g.slice(r * COLS, r * COLS + COLS).reduce((s, x) => s + x, 0) / COLS)
        return {
          vertical: Math.round(corr(rowsOf(ga), rowsOf(gb)) * 100) / 100,
          grid: Math.round(corr(ga, gb) * 100) / 100,
          baselineSize: `${ia.naturalWidth}x${ia.naturalHeight}`,
          stagingSize: `${ib.naturalWidth}x${ib.naturalHeight}`,
        }
      }, [a, b])
    }
    return { scores }
  } finally {
    await browser.close()
  }
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const verdict = (s) => (!s ? '' : s.vertical >= 0.75 && s.grid >= 0.5 ? 'similar layout' : s.vertical >= 0.45 ? 'look closely' : 'layout differs')
const { scores = {}, error } = await layoutScores()
const results = [join(hosted, 'results.md'), join(hosted, '..', 'results.md')].find((p) => existsSync(p))
const missing = rows.filter((r) => !r.staging).map((r) => r.name)

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SP-UX-002 v1.3: baseline and Staging, side by side</title>
<style>
  :root { color-scheme: light; --ink: #14213d; --muted: #5b6474; --line: #dde2ea; --tint: #f5f7fb; }
  body { margin: 0; font: 15px/1.5 system-ui, -apple-system, Segoe UI, sans-serif; color: var(--ink); background: #fff; }
  header, section, footer { max-width: 1640px; margin: 0 auto; padding: 16px 24px; }
  h1 { font-size: 22px; margin: 8px 0 4px; } h2 { font-size: 18px; margin: 0 0 2px; }
  p.lead, .muted { color: var(--muted); }
  table { border-collapse: collapse; margin: 8px 0; } td, th { border: 1px solid var(--line); padding: 4px 8px; text-align: left; vertical-align: top; }
  section.screen { border-top: 1px solid var(--line); }
  .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; align-items: start; margin-top: 10px; }
  .pair figure { margin: 0; background: var(--tint); border: 1px solid var(--line); border-radius: 8px; padding: 8px; }
  .pair figcaption { font-weight: 600; margin-bottom: 6px; }
  .pair img { display: block; max-width: 100%; height: auto; margin: 0 auto; border: 1px solid var(--line); }
  .mobile .pair img { max-height: 900px; width: auto; }
  .none { padding: 48px 12px; text-align: center; color: #9a3412; }
  .tag { display: inline-block; border-radius: 99px; padding: 0 8px; font-size: 13px; background: var(--tint); border: 1px solid var(--line); }
  details pre { white-space: pre-wrap; background: var(--tint); padding: 12px; border-radius: 8px; font-size: 13px; }
</style>
</head>
<body>
<header>
  <h1>SP-UX-002 v1.3: approved baseline and Staging, side by side</h1>
  <p class="lead">Baseline on the left (accepted December 9, 2026, docs/sp-ux-002/v1.3/baseline), Staging on the right (captured by the hosted acceptance at 390 × 844 and 1440 × 900). The prototype uses drawn shapes, fictional names and made-up numbers, so pixel differences are expected and are not deviations. Compare layout order and hierarchy, component placement, labels and wording, as the baseline README asks.</p>
  <p class="muted">Layout hint: each image reduced to a 12 × 32 grid of content density; "vertical" correlates the bands from top to bottom, "grid" the whole grid. It only suggests where to look first and decides nothing.${error ? ` ${esc(error)}.` : ''}</p>
  <table>
    <tr><th>Screen</th><th>Shows</th><th>Staging</th><th>Layout hint</th></tr>
    ${rows.map((r) => `<tr><td><a href="#${esc(r.name)}">${esc(r.name)}</a></td><td>${esc(r.shows)}</td><td>${r.staging ? 'captured' : '<strong>missing</strong>'}</td><td>${scores[r.name] ? `${esc(verdict(scores[r.name]))} (vertical ${scores[r.name].vertical}, grid ${scores[r.name].grid})` : ''}</td></tr>`).join('\n    ')}
  </table>
  ${missing.length ? `<p><strong>Not captured on Staging:</strong> ${missing.map(esc).join(', ')}.</p>` : '<p>Every baseline screen was captured on Staging.</p>'}
  ${extra.length ? `<p class="muted">Also in the Staging folder (not in the baseline): ${extra.map(esc).join(', ')}.</p>` : ''}
  ${results ? `<details><summary>Journey results from the same run (${esc(basename(results))})</summary><pre>${esc(readFileSync(results, 'utf8'))}</pre></details>` : ''}
</header>
${rows.map((r) => `<section class="screen ${r.viewport}" id="${esc(r.name)}">
  <h2>${esc(r.name)} <span class="tag">${r.viewport}</span>${scores[r.name] ? ` <span class="tag">${esc(verdict(scores[r.name]))}: vertical ${scores[r.name].vertical}, grid ${scores[r.name].grid}</span>` : ''}</h2>
  <p class="muted">${esc(r.shows)}${scores[r.name] ? ` Baseline ${scores[r.name].baselineSize}, Staging ${scores[r.name].stagingSize}.` : ''}</p>
  <div class="pair">
    <figure><figcaption>Baseline (approved)</figcaption><img src="baseline/${esc(r.name)}" alt="Baseline ${esc(r.name)}" loading="lazy"></figure>
    <figure><figcaption>Staging</figcaption>${r.staging ? `<img src="staging/${esc(r.name)}" alt="Staging ${esc(r.name)}" loading="lazy">` : '<div class="none">Not captured on Staging in this run.</div>'}</figure>
  </div>
</section>`).join('\n')}
<footer class="muted">Made by scripts/ux13-visual-compare.mjs from ${esc(hosted)} and ${esc(baseline)}.</footer>
</body>
</html>
`
writeFileSync(join(out, 'index.html'), html)
writeFileSync(join(out, 'layout.json'), JSON.stringify({ baseline, hosted, screens: rows.map((r) => ({ ...r, layout: scores[r.name] ?? null })), missing, error: error ?? null }, null, 2))
console.log(`Side-by-side report: ${join(out, 'index.html')} (${rows.length - missing.length} of ${rows.length} screens captured on Staging${missing.length ? `; missing ${missing.join(', ')}` : ''})`)
