'use strict'
/**
 * SP-UX-002 v1.3 hosted acceptance (docs/sp-ux-002/v1.3/10-STAGING-READINESS.md section 3 step 8 and section 4):
 * the twelve journeys of docs/sp-ux-002/v1.3/02-PROTOTYPE.md, each with its expected result, at mobile (390x844) and
 * desktop (1440x900), against the hosted staging app only, plus a screenshot of every screen of the approved visual
 * baseline (docs/sp-ux-002/v1.3/baseline/screenshots), named as the baseline names it, at the same viewport, for the
 * side-by-side comparison (scripts/ux13-visual-compare.mjs). Run by the workflow "Staging acceptance" (suite ux13)
 * after scripts/db/staging-acceptance-ux13-accounts.sql has checked that every v1.3 switch is on and tx-0.3 is active
 * and seeded the run's accounts and content, which scripts/db/staging-acceptance-accounts.sql removes afterwards:
 *
 *   STAGING_VERCEL_BYPASS_SECRET=... STAGING_ACCEPTANCE_PASSWORD=... node e2e/hosted/sp-ux-002-v13.hosted.cjs
 *   node e2e/hosted/sp-ux-002-v13.hosted.cjs --list      (the plan: journeys and screenshot names; no secret, no network)
 *
 * Not covered by this run: the recognition display (a recognised feedback item, the My Split recognition note). The
 * seed awards no recognition, as an award records the founder as its approver and an automated run never writes an
 * approval the founder did not give; the founder's own review seed covers it. Reported as a SKIP row, not a failure.
 *
 * Optional: RESULTS_DIR (default e2e-hosted-results: screens/ named as the baseline, steps/ one per journey step that matters,
 * results.json and results.md, nothing else), UX13_TIMEOUT_MS (default 20000, each wait).
 *
 * First, before any journey, it checks what the app itself reads: every v1.3 switch on (the app's own app_features
 * answer) and the active taxonomy tx-0.3 (Football (Soccer) under Sports in the app's topic catalog). If not, it
 * fails at once, saying what is off, and runs nothing else.
 *
 * The Vercel protection bypass secret is project-wide, so it goes to the approved staging host only, exactly as in
 * e2e/hosted/sp-act-001.hosted.cjs:
 *   - the app's address is the constant STAGING_HOST below (https); STAGING_URL, if set, must name exactly it;
 *   - the header is added per request by context.route, and only when the request's host is exactly STAGING_HOST; the
 *     request is fetched without following redirects (maxRedirects 0), so the header never follows a redirect, and the
 *     answer must come from STAGING_HOST; the Supabase API, fonts and every other host get the request untouched;
 *   - no context-wide headers, no bypass cookie, no service workers (every request passes the route);
 *   - a main-frame navigation to any other host fails the run;
 *   - nothing is recorded but screenshots: no recording of the session (no HAR file and no video), and no request headers, bodies or console output
 *     are printed or saved (the app's own switch and catalog answers are read, never kept).
 * A first check (before any browser) proves the bypass works: the staging root with the header is 200 and the app's
 * page; without it, Vercel's protection answers. Only the two status codes are reported.
 *
 * Changes on staging: only as the run's own accounts, all removed with them (interests changed and restored, a
 * photo post published and deleted again, a feedback item, follows, the Champions choice, views). The funnel
 * recording call is answered locally, so no funnel row is written.
 *
 * Results: one row per journey (J1 to J12) and viewport, pass, fail, skip (with the reason) or review (works, but
 * differs from the prototype by an earlier founder decision, named, for the visual acceptance), and "screens" (every
 * baseline screenshot captured). Exit 1 if any row fails.
 */
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { execFileSync } = require('node:child_process')
const crypto = require('node:crypto')
const zlib = require('node:zlib')
// A small PNG reader for screenshot pixel checks (8-bit RGB or RGBA, not interlaced, as Chromium writes them).
function decodePng(buf) {
  let pos = 8
  let width = 0
  let height = 0
  let channels = 4
  const idat = []
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos)
    const type = buf.toString('ascii', pos + 4, pos + 8)
    const data = buf.subarray(pos + 8, pos + 8 + len)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      if (data[8] !== 8 || data[12] !== 0) throw new Error('unsupported PNG')
      channels = data[9] === 6 ? 4 : data[9] === 2 ? 3 : 0
      if (!channels) throw new Error('unsupported PNG colour type')
    } else if (type === 'IDAT') idat.push(data)
    else if (type === 'IEND') break
    pos += 12 + len
  }
  const raw = zlib.inflateSync(Buffer.concat(idat))
  const stride = width * channels
  const out = Buffer.alloc(width * height * 3)
  let prev = Buffer.alloc(stride)
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)]
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)))
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? line[x - channels] : 0
      const b = prev[x]
      const c = x >= channels ? prev[x - channels] : 0
      const p = a + b - c
      const pa = Math.abs(p - a)
      const pb = Math.abs(p - b)
      const pc = Math.abs(p - c)
      const add = f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0
      line[x] = (line[x] + add) & 255
    }
    for (let x = 0; x < width; x++) line.copy(out, (y * width + x) * 3, x * channels, x * channels + 3)
    prev = line
  }
  return { width, height, px: (x, y) => { const i = (y * width + x) * 3; return [out[i], out[i + 1], out[i + 2]] } }
}

const STAGING_HOST = 'splitpost-app-git-staging-crevant.vercel.app'
const APP = `https://${STAGING_HOST}`
const BYPASS_HEADER = 'x-vercel-protection-bypass'

// The viewports of the approved baseline (02-PROTOTYPE.md: the 390 x 844 and 1440 x 900 boards).
const VIEWPORTS = {
  mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
}
// Every baseline screenshot (docs/sp-ux-002/v1.3/baseline/screenshots), by the screen it shows.
const SCREENS = {
  mobile: {
    home: 'm01-home.png', suggested: 'm02-home-suggested-post.png', discover: 'm03-discover.png', profile: 'm04-profile.png',
    composer: 'm05-composer-topics.png', split: 'm06-my-split.png', champions: 'm07-champions.png',
    feedback: 'm08-help-shape-splitpost.png', cold: 'm09-cold-start-home.png', afterFollow: 'm10-cold-start-after-follow.png',
  },
  desktop: {
    home: 'd01-home.png', suggested: 'd02-home-suggested-post.png', discover: 'd03-discover.png', profile: 'd04-profile.png',
    composer: 'd05-composer-topics.png', champions: 'd06-champions.png', cold: 'd07-cold-start-home.png',
  },
}
const JOURNEYS = {
  J1: 'Discover › Sports › Football (Soccer) › Back › Back: on Discover, scrolled where you were, rows where they were',
  J2: 'Discover › search "foot" › open a creator › Back: the query and results are still there',
  J3: 'Profile › open a post › Back: back on the profile at the same place',
  J4: 'Profile › Settings › My Interests › Back: back on Settings',
  J5: 'My Interests: remove Football (Soccer), the Football suggestion leaves Home; Suggested posts on Home off, all suggestions go',
  J6: 'My Interests: a Health & wellness topic asks once, in plain words, before it is used',
  J7: 'Create: add a photo (or, with photos closed, a run-time video) above the caption, write the caption, up to 3 topics (categories added), Publish; no caption-only post; the caption on the posted card; no view count under 5 views',
  J8: 'Help Shape Splitpost › send an idea › Track it in My feedback; the "dark mode" duplicate is handled',
  J9: 'My Split › Community Champions › Weekly, Monthly, All-time; Show me off: hidden at once, no reload',
  J10: 'Own post › the eye: explains what the public count means (Post insights)',
  J11: 'New member Home: welcome line, empty Clique hint, labelled Picked for you posts with Follow; following moves that creator above the suggestions',
  J12: 'Established member Home: unseen Clique first, followed creators and reposts, at most one labelled suggestion in five, never inside the Clique block',
  V3: 'Premium redesign PR A and PR B (design_v3, Dec 24): Home under the white header (wordmark, quiet points, Insights, Settings and the bell; v8 Dec 25: no Today title, the header lifts on scroll), Your Clique as v8 portrait tiles that fold into a capsule on scroll and unfold from it, colour-block cards with the counts pill and React, the Reactions and Top reactions rails and each card’s reactions strip where Staging has them, one ground on every screen and every picture a circle, Discover simplified (For you | Interests | Reactions: one For you stream with Creators you may like, the interests as colour tiles, Reactions where Staging has them), your own profile (the username once, Help & support), another profile (Follow, Clique and Support; the sheet leads with the Staging prototype’s financial ideas, checked by sp005), My Split (the ring, no tick), quiet top comments, and the floating tab bar with the split + Create; skipped while design_v3 is off (Home as before: P7 and J12)',
  V8O: 'v8 redesign, the other screens (design_v3): a post’s own page in the v8 layout (its picture, the headline, the counts pill), Top reactions (the large title, Today, This week and All-time, a list, the designed empty state or not available, never an error), Settings with Appearance first (Light, Dark and Match device kept), Insights and Your Clique under the v8 back bar (Add to Clique to Discover creators); read-only; skipped while design_v3 is off',
  BK: 'v8.3 Back (founder, Dec 26): Home scrolled › a Trending card › Back (the post’s own Back, then the browser’s): Home at the same place, the carousel at the same card; Discover › a category › New › a post › Back: the category’s page on New, at the same place; Back again: Discover; read-only; skipped while design_v3 is off',
  P7: 'SP-PRODUCT-007B-C Porcelain Home (design_v2): Fine Frame Clique strip (framed portraits, names beneath), no heading, newest post first, Manage Clique last (Dec 23 second review); text posts in three sizes (superseded once Home shows no text post: every card leads with its photo or video, the caption beneath); tags above and loyalty below the actions; Home again returns to the top in place',
}
const V13_SWITCHES = ['ux13_navigation', 'ux13_post_layout', 'ux13_layout', 'ux13_three_topics', 'ux13_my_interests', 'ux13_discover',
  'ux13_feedback', 'ux13_home_suggestions', 'feedback_recognition', 'community_champions']

if (process.argv.includes('--list')) {
  console.log(JSON.stringify({ viewports: VIEWPORTS, journeys: JOURNEYS, screens: SCREENS }, null, 2))
  process.exit(0)
}
const { chromium } = require('playwright')

if (process.env.STAGING_URL && new URL(process.env.STAGING_URL).host !== STAGING_HOST) {
  console.error(`Refusing: STAGING_URL is not https://${STAGING_HOST}`)
  process.exit(1)
}
if (process.env.STAGING_URL && new URL(process.env.STAGING_URL).protocol !== 'https:') {
  console.error('Refusing: STAGING_URL is not https')
  process.exit(1)
}
const need = (k) => {
  const v = process.env[k]
  if (!v) {
    console.error(`Missing ${k}`)
    process.exit(1)
  }
  return v
}
const SECRET = need('STAGING_VERCEL_BYPASS_SECRET')
const PASSWORD = need('STAGING_ACCEPTANCE_PASSWORD')
// Not passed on to anything this script starts.
delete process.env.STAGING_VERCEL_BYPASS_SECRET
delete process.env.STAGING_ACCEPTANCE_PASSWORD
const TIMEOUT = Math.max(2000, Number(process.env.UX13_TIMEOUT_MS) || 20000)
const OUT = path.resolve(process.env.RESULTS_DIR || 'e2e-hosted-results')
const SCREEN_DIR = path.join(OUT, 'screens')
const STEP_DIR = path.join(OUT, 'steps')
fs.mkdirSync(SCREEN_DIR, { recursive: true })
fs.mkdirSync(STEP_DIR, { recursive: true })

const ACCOUNT = {
  established: (vp) => `acceptance-ux13-established-${vp}@staging-acceptance.invalid`,
  fresh: (vp) => `acceptance-ux13-new-${vp}@staging-acceptance.invalid`,
}
const KOFI = { name: 'Acceptance Kofi Footwork', username: 'acceptance_ux13_kofi_foot' }
const CLIQUE_NAME = 'Acceptance Grace'
const REPOSTER_NAME = 'Acceptance Maya'
const WELLNESS = ['Sleep', 'Stress & rest']
const RUN = crypto.randomBytes(3).toString('hex')
const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---------------------------------------------------------------------------
// Results: one entry per journey and viewport.
const results = []
const offHost = []
const captured = new Set()
function record(row, viewport, outcome, detail) {
  results.push({ row: String(row), viewport, outcome, detail: flat(detail).slice(0, 400) })
  console.log(`${outcome.toUpperCase().padEnd(6)}  ${row} (${viewport})${detail ? `: ${flat(detail).slice(0, 400)}` : ''}`)
}
// A step of a journey: one screenshot in steps/.
async function step(page, vp, row, what) {
  const file = path.join(STEP_DIR, `${vp}-${row}-${what}.png`.replace(/[^a-z0-9.-]+/gi, '-').toLowerCase())
  await page.screenshot({ path: file, fullPage: false }).catch(() => {})
}
// A baseline screen: named as the baseline names it, at the same viewport.
async function screen(page, vp, key) {
  const name = SCREENS[vp][key]
  if (!name) return
  await sleep(600)
  await page.screenshot({ path: path.join(SCREEN_DIR, name), fullPage: false }).then(() => captured.add(name), () => {})
}
// A journey: its own checks; an exception is a fail with its message (never headers or bodies).
async function journey(n, vp, page, fn) {
  const notes = []
  try {
    const r = await fn(notes)
    const [outcome, detail] = Array.isArray(r) ? r : [r ? 'pass' : 'fail', '']
    if (page) await step(page, vp, n, 'end')
    record(n, vp, outcome, [detail, ...notes].filter(Boolean).join('; '))
  } catch (e) {
    if (page) await step(page, vp, n, 'error')
    record(n, vp, 'fail', [...notes, String(e && e.message ? e.message : e).split('\n')[0]].join('; '))
  }
}

// ---------------------------------------------------------------------------
// The bypass, to the approved host only.
async function guardedContext(browser, viewport) {
  const ctx = await browser.newContext({ ...VIEWPORTS[viewport], serviceWorkers: 'block', locale: 'en-CA' })
  await ctx.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    // R1.8: the funnel recording call is answered here, so the acceptance writes no funnel row.
    if (url.pathname.endsWith('/rest/v1/rpc/app_record_funnel_event')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: 'false' })
    }
    if (url.protocol === 'https:' && url.host === STAGING_HOST) {
      const response = await route.fetch({ headers: { ...request.headers(), [BYPASS_HEADER]: SECRET }, maxRedirects: 0 })
      if (new URL(response.url()).host !== STAGING_HOST) {
        offHost.push('a response with the bypass header came from another host')
        return route.abort()
      }
      return route.fulfill({ response })
    }
    return route.continue()
  })
  ctx.on('page', (p) => watchPage(p))
  return ctx
}
function watchPage(page) {
  page.on('framenavigated', (frame) => {
    if (frame !== page.mainFrame()) return
    const u = frame.url()
    if (u === 'about:blank') return
    const url = new URL(u)
    if (url.host !== STAGING_HOST || url.protocol !== 'https:') offHost.push(`the page went to another host (${url.host})`)
  })
}
async function newPage(ctx) {
  const page = await ctx.newPage()
  page.setDefaultTimeout(TIMEOUT)
  return page
}

async function bypassWorks() {
  const withHeader = await fetch(`${APP}/`, { headers: { [BYPASS_HEADER]: SECRET }, redirect: 'manual' })
  const html = withHeader.status === 200 ? await withHeader.text() : ''
  const appPage = /<!doctype html>/i.test(html) && html.includes('<div id="root"></div>')
  const without = await fetch(`${APP}/`, { redirect: 'manual' })
  await without.arrayBuffer().catch(() => {})
  const loc = without.headers.get('location') || ''
  const protectedAnswer = [401, 403].includes(without.status) ||
    (without.status >= 300 && without.status < 400 && /^https:\/\/vercel\.com\//.test(loc))
  const detail = `with the header ${withHeader.status}${appPage ? ' (the app)' : ''}; without it ${without.status}`
  return [withHeader.status === 200 && appPage && protectedAnswer ? 'pass' : 'fail', detail]
}

// ---------------------------------------------------------------------------
// Helpers on the app's pages.
const appUrl = (p) => `${APP}${p}`
const here = (page) => new URL(page.url()).pathname + new URL(page.url()).search
const visible = (loc, timeout = TIMEOUT / 2) => loc.first().waitFor({ timeout }).then(() => true, () => false)
// Premium redesign (design_v3): the app marks the root while the switch is on, as it reads it (never changed here).
const designV3 = (page) => page.evaluate(() => document.documentElement.getAttribute('data-design-v3') === 'on').catch(() => false)
const backButton = (page) => page.locator('[data-testid="nav-back"]:visible').first()
// A posted caption as the member reads it. v8 post page (design_v3): the headline is set in capitals by CSS (innerText
// reports the capitals) and the whole caption is in the heading's text for screen readers; the heading must be visible.
// Elsewhere: the caption's text as shown.
async function captionText(el) {
  const v8 = await el.evaluate((n) => !!n.closest('article[data-variant="v8-detail"], article[data-variant="reaction"][data-v8="reaction"]')).catch(() => false)
  if (!v8) return flat(await el.innerText())
  return (await el.isVisible()) ? flat((await el.textContent()) || '') : ''
}
async function signIn(page, email) {
  await page.goto(appUrl('/sign-in?next=%2Fapp'))
  await page.getByLabel('Email address', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(new RegExp(`^${APP.replace(/\./g, '\\.')}/app`), { timeout: TIMEOUT * 1.5 })
}
// Education moments and tips that may open over a page: closed, so they never cover what is checked.
async function closeMoments(page) {
  for (const id of ['education-first-follow', 'education-first-points']) {
    const m = page.getByTestId(id)
    if (await m.isVisible().catch(() => false)) await m.getByRole('button', { name: /^Close: / }).click().catch(() => {})
  }
}
async function openHome(page) {
  await page.goto(appUrl('/app'))
  await homeLoaded(page)
  await sleep(800)
  await closeMoments(page)
  await page.evaluate(() => window.scrollTo(0, 0))
}
// Home loaded, or the app's error note: then the failure names the SQLSTATE the note carries (an attribute the app
// sets for unknown errors; no response is read here).
async function homeLoaded(page) {
  const loaded = page.locator('[data-testid="home-feed"][data-loaded="true"]')
  const note = page.locator('main [data-testid="error-note"]')
  await loaded.or(note).first().waitFor()
  if (await loaded.count()) return
  const code = await note.first().getAttribute('data-error-code').catch(() => null)
  throw new Error(`Home showed "Something went wrong" (error code ${code || 'not given'})`)
}
// Home as shown: every post in order, with its author, whether it is a labelled suggestion (and its label), in the
// unseen Clique block, or a repost.
async function homeRows(page) {
  return page.locator('[data-testid="home-feed"]').evaluate((feed) =>
    [...feed.querySelectorAll('article[data-testid="post"]')].map((a) => {
      const label = a.querySelector('[data-testid="suggestion-label"]')
      return {
        author: (a.getAttribute('aria-label') || '').replace(/^Post by /, ''),
        suggestion: !!label,
        label: label ? label.textContent.replace(/\s+/g, ' ').replace(/Follow(ing)?$/, '').trim() : null,
        follow: label ? !!label.querySelector('button') : false,
        clique: !!a.closest('[data-testid="clique-first-group"]'),
        repostBy: (a.querySelector('[data-testid="reposted-by"] a')?.textContent || '').trim() || null,
        divider: (a.closest('[data-testid="suggestions-divider-group"]')?.querySelector('[role="separator"]')?.textContent || '').trim() || null,
      }
    }))
}
// My Interests saves a moment after the last change (and when the screen closes).
async function saveInterests(page) {
  await sleep(1500)
  await page.getByRole('button', { name: 'Done', exact: true }).click().catch(() => {})
  await sleep(800)
}
async function selectedCount(page) {
  const t = flat(await page.getByText(/^Selected · \d+$/).first().innerText())
  return Number(t.replace(/\D+/g, ''))
}
// A test photo made in the page (a drawn picture, 1200 x 900), as a file for the composer.
async function testPhoto(page) {
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 1200
    c.height = 900
    const x = c.getContext('2d')
    const g = x.createLinearGradient(0, 0, 1200, 900)
    g.addColorStop(0, '#2f6fde')
    g.addColorStop(1, '#3fc1a5')
    x.fillStyle = g
    x.fillRect(0, 0, 1200, 900)
    x.fillStyle = '#ffffff'
    x.font = 'bold 64px sans-serif'
    x.fillText('Staging acceptance test photo', 120, 470)
    return c.toDataURL('image/jpeg', 0.9).split(',')[1]
  })
  return { name: `ux13-acceptance-${RUN}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') }
}
// SP-PRODUCT-007 (visual first): a two second H.264 test pattern made at run time with ffmpeg, for J7 when photos are not
// open to members. Written to the system's temporary folder, never to the repository.
// MW passes a portrait size (9:16) so a real portrait video is measured on Staging every run.
function testVideo(size = '640x360', tag = '') {
  const file = path.join(os.tmpdir(), `ux13-acceptance-${RUN}${tag}.mp4`)
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=30`, '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100',
    '-t', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-profile:v', 'main', '-c:a', 'aac', '-movflags', '+faststart', file])
  return file
}
const near = (a, b, tol = 6) => Math.abs(a - b) <= tol
// SP-PRODUCT-007 (poster backfill): how many times this document asked for the owner's posterless videos and uploaded a
// poster, from the page's own resource timing (addresses only).
const backfillRequests = (page) => page.evaluate(() => {
  const names = performance.getEntriesByType('resource').map((e) => e.name)
  return { lists: names.filter((n) => /\/rpc\/app_my_videos_without_poster/.test(n)).length, posters: names.filter((n) => /\/post-media\/video-poster/.test(n)).length }
})
// Whether an element is wholly on screen, with no scrolling (SP-PRODUCT-007F: Publish and the capture controls).
async function onScreen(page, loc) {
  const b = await loc.boundingBox().catch(() => null)
  const v = page.viewportSize()
  return !!b && b.x >= 0 && b.y >= 0 && b.x + b.width <= v.width + 0.5 && b.y + b.height <= v.height + 0.5
}
// SP-PRODUCT-006A (design_v2): the Signature Discover, now SP-PRODUCT-007 Porcelain. The page renders once the switches
// are read, so this is settled as soon as it shows. Posts, Topics and Creators are always-visible tabs (?tab=).
async function signatureDiscover(page) {
  await page.getByTestId('discover13').waitFor()
  return (await page.locator('[data-testid="discover13"][data-design="signature"]').count()) > 0
}
// SP-PRODUCT-007: the Topics tab (the topics grid, in place); choosing it replaces the history entry. v8.3 (design_v3,
// founder Dec 25: "combine all 3 tabs into Interests"): no tabs; Discover itself is the interests grid (the same test ids).
async function openDiscoverTopics(page) {
  const tab = page.getByTestId('discover-tab-topics')
  const v8 = page.locator('[data-testid="discover13"][data-design-v3="on"] [data-testid="discover-panel-topics"] [data-testid="topics-grid"]')
  await tab.or(v8).first().waitFor()
  if ((await v8.count()) === 0) {
    if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click()
    await page.waitForURL(/\/app\/discover\?(.*&)?tab=topics/)
  }
  await page.getByTestId('topics-grid').getByTestId('topic-tile').first().waitFor()
}
// A post on your own profile: a grid tile while profile_grid is on (SP-PRODUCT-004), else the card's permalink.
async function profilePostLink(page) {
  const tile = page.locator('main [data-testid="grid-tile"]:visible')
  const permalink = page.locator('main [data-testid="post-permalink"]:visible')
  await tile.or(permalink).first().waitFor()
  return { grid: (await tile.count()) > 0, link: (await tile.count()) > 0 ? tile.first() : permalink.first() }
}
// Create: the universal composer (ux13_three_topics), or the simple composer (composer_v2, SP-PRODUCT-004 v1.1): its
// text is "Write a post" ("Caption" once media is added), Post at the top, one media input (Library) for a photo or a
// video, and Topic opens the same topic picker.
// The post page opened from "View post": the router changes the address first and draws the page in a React
// transition, so Home (which also shows the new post, with its tags) can still be on screen when the address already
// names the post. Wait for Home to go, then return this post's own article (by its id), never Home's card.
async function openedPost(page) {
  await page.waitForURL(/\/app\/post\/[0-9a-f-]+$/)
  const id = new URL(page.url()).pathname.split('/').pop()
  await page.locator('[data-testid="home-feed"]').waitFor({ state: 'detached' })
  const post = page.locator(`article[data-testid="post"][data-post-id="${id}"]`).first()
  await post.waitFor()
  return { post, id }
}
async function openComposer(page) {
  await page.goto(appUrl('/app/new'))
  const simpleForm = page.locator('[data-testid="post-composer"][data-variant="simple"]')
  await page.getByTestId('composer-format').or(simpleForm).first().waitFor()
  const simple = (await simpleForm.count()) > 0
  return {
    simple,
    text: simple ? page.getByLabel('Write a post', { exact: true }) : page.getByLabel('Post text'),
    publish: simple ? page.getByTestId('composer-publish') : page.getByTestId('composer-bar').getByRole('button', { name: 'Publish' }),
    // Simple composer: whether its media input takes this kind (image/ or video/), which follows the app's photo and
    // video status (read separately): waited for, up to ms.
    accepts: async (kind, ms) => {
      const input = page.getByTestId('media-input')
      const until = Date.now() + ms
      for (;;) {
        const accept = (await input.count()) ? (await input.first().getAttribute('accept')) || '' : ''
        if (accept.split(',').some((a) => a.trim().startsWith(`${kind}/`))) return true
        if (Date.now() >= until) return false
        await sleep(250)
      }
    },
  }
}

// ---------------------------------------------------------------------------
// Ready: what the app itself reads, once signed in. Every v1.3 switch on, tx-0.3 active.
// The switches the app read at the last ready() (visual_first is read from here; it is not a v1.3 switch).
let appSwitches = {}
async function ready(page) {
  // A fresh load, so the reads seen are this page's own (a read left from the page before has no body to read).
  await page.goto('about:blank')
  const body = (r) => Promise.race([r.json(), sleep(TIMEOUT).then(() => null)])
  const features = page.waitForResponse((r) => r.url().endsWith('/rest/v1/rpc/app_features') && r.request().method() === 'POST', { timeout: TIMEOUT * 1.5 })
    .then(body).catch(() => null)
  const catalog = page.waitForResponse((r) => r.url().endsWith('/rest/v1/rpc/app_topic_catalog'), { timeout: TIMEOUT * 1.5 })
    .then(body).catch(() => null)
  await page.goto(appUrl('/app/discover'))
  const f = await features
  if (f) appSwitches = f
  const off = f ? V13_SWITCHES.filter((k) => f[k] !== true) : V13_SWITCHES
  const c = await catalog
  const interests = c && Array.isArray(c.interests) ? c.interests : []
  const sports = interests.find((i) => i.id === 'int.sports')
  const football = !!sports && Array.isArray(sports.topics) && sports.topics.some((t) => t.id === 'top.football' && /Football \(Soccer\)/.test(t.label))
  const problems = []
  if (!f) problems.push('the app did not read its switches (app_features)')
  else if (off.length) problems.push(`switches off: ${off.join(', ')}`)
  if (!c) problems.push('the app did not read its topic catalog (app_topic_catalog)')
  else if (!football || interests.length !== 22) problems.push(`the active taxonomy is not tx-0.3 (${interests.length} interests; Football (Soccer) under Sports: ${football})`)
  return problems
}

// ---------------------------------------------------------------------------
// The established review member: J12, J5, J1, J2, J3, J10, J4, J6, J7, J8, J9, and the baseline screens.
async function established(browser, vp) {
  const ctx = await guardedContext(browser, vp)
  const page = await newPage(ctx)
  try {
    await signIn(page, ACCOUNT.established(vp))
    const problems = await ready(page)
    if (problems.length) {
      record('ready', vp, 'fail', `not ready for the v1.3 acceptance, nothing else was run: ${problems.join('; ')}`)
      return false
    }
    record('ready', vp, 'pass', 'every v1.3 switch on in the app; tx-0.3 active (22 interests, Football (Soccer) under Sports)')

    // Home (m01, d01), then J12 and the suggested post (m02, d02).
    await journey('J12', vp, page, async (notes) => {
      await openHome(page)
      await screen(page, vp, 'home')
      const rows = await homeRows(page)
      const clique = rows.filter((r) => r.clique)
      const after = rows.filter((r) => !r.clique)
      const firstNonClique = rows.findIndex((r) => !r.clique)
      const cliqueFirst = clique.length >= 1 && rows.slice(0, clique.length).every((r) => r.clique) && clique.every((r) => r.author === CLIQUE_NAME && !r.suggestion)
      const sugg = after.filter((r) => r.suggestion)
      let windowOk = true
      for (let i = 0; i + 5 <= after.length; i++) if (after.slice(i, i + 5).filter((r) => r.suggestion).length > 1) windowOk = false
      const labelled = sugg.every((r) => /^(Suggested for you · |Popular on Splitpost)/.test(r.label || '') && r.follow)
      // The repost credits both people: Maya (who reposted) and the post's author.
      const repost = after.some((r) => r.repostBy === REPOSTER_NAME && r.author && r.author !== REPOSTER_NAME && !r.suggestion)
      const followedFirst = firstNonClique >= 0 && !rows[firstNonClique].suggestion
      notes.push(`${rows.length} posts: Clique block ${clique.length} (${cliqueFirst ? 'first, all Acceptance Grace' : 'NOT first or not the Clique'}), ${sugg.length} suggestions (${labelled ? 'labelled, with Follow' : 'NOT all labelled'}), at most 1 in 5 ${windowOk}, repost credit ${repost}`)
      await step(page, vp, 'J12', 'top')
      // The first suggestion (m02, d02).
      const first = page.locator('[data-testid="home-feed"] [data-testid="suggestion-label"]').first()
      if (await first.count()) {
        await first.evaluate((el) => el.scrollIntoView({ block: 'start' }))
        await page.evaluate(() => window.scrollBy(0, -72))
        await screen(page, vp, 'suggested')
      }
      return cliqueFirst && followedFirst && sugg.length >= 1 && labelled && windowOk && repost
    })

    // SP-PRODUCT-007B-C (Porcelain, design_v2 only): the Clique strip, text post sizes, the placement of tags and the
    // loyalty line, and Home tapped again. Skipped, with the reason, where design_v2 is off on Staging.
    await journey('P7', vp, page, async (notes) => {
      await openHome(page)
      if (await designV3(page)) return ['skip', 'design_v3 is on on Staging: the Clique strip is folded into the capsule and Home is the premium one (checked by V3)']
      const strip = page.getByTestId('clique-row')
      await strip.waitFor({ timeout: TIMEOUT })
      if ((await strip.getAttribute('data-design')) !== 'porcelain') return ['skip', 'design_v2 is off on Staging (the Clique strip is not the Porcelain one)']
      // The strip (Fine Frame, Dec 23 second review; Cobalt, Dec 23 final): no heading; framed portraits (76 by 92 at default
      // text size, within 72-84 by 86-104), a fine cobalt frame (1 to 2px) with a white inset (at least 2px, the white
      // card surface), initials (no picture) on soft blue, the first name beneath the frame, each named in full,
      // newest post first; Manage Clique last (replacing Add to Clique), a tile of the same frame and size with a sliders
      // icon, opening the Clique management (/app/clique).
      const s = await strip.evaluate((el) => {
        const links = [...el.querySelectorAll('a')]
        const cards = links.filter((a) => a.getAttribute('data-testid') === 'clique-portrait')
        const last = links[links.length - 1]
        const frameOf = (a) => a && a.querySelector('[data-testid="clique-frame"]')
        const box = (n) => n.getBoundingClientRect()
        const sized = (f) => { if (!f) return false; const b = box(f); return b.width >= 72 && b.width <= 84 && b.height >= 86 && b.height <= 104 }
        const sheet = getComputedStyle(document.querySelector('[data-testid="member-column"]')).backgroundColor
        const framed = (f) => { if (!f) return false; const c = getComputedStyle(f); return parseFloat(c.borderTopWidth) >= 1 && parseFloat(c.borderTopWidth) <= 2 && c.borderTopStyle === 'solid' && c.borderTopColor === 'rgb(36, 71, 166)' && parseFloat(c.paddingTop) >= 2 && c.backgroundColor === 'rgb(255, 255, 255)' }
        const initials = [...el.querySelectorAll('[data-testid="clique-frame"] [data-avatar="initials"]')]
        const softBlue = initials.every((n) => getComputedStyle(n).backgroundColor === 'rgb(228, 234, 250)')
        const times = cards.map((a) => a.getAttribute('data-latest') || '')
        let ordered = true
        for (let i = 1; i < times.length; i++) {
          const a = times[i - 1] ? Date.parse(times[i - 1]) : -Infinity
          const b = times[i] ? Date.parse(times[i]) : -Infinity
          if (b > a) ordered = false
        }
        const beneath = cards.every((a) => { const f = frameOf(a); const n = f && f.nextElementSibling; return !!n && n.textContent.trim().length > 0 && box(n).top >= box(f).bottom - 1 })
        return {
          heading: el.querySelectorAll('h1,h2,h3,h4,[role="heading"]').length,
          cards: cards.length,
          sizes: cards.every((a) => sized(frameOf(a))),
          framed: cards.every((a) => framed(frameOf(a))),
          beneath,
          names: cards.map((a) => (a.querySelector('.sr-only')?.textContent || '').trim()),
          ordered,
          grace: cards.some((a) => (a.getAttribute('title') || '').startsWith('Acceptance Grace')),
          manageLast: !!last && last.getAttribute('data-testid') === 'clique-manage' && last.textContent.trim() === 'Manage Clique' && last.getAttribute('href') === '/app/clique' && !!last.querySelector('svg'),
          manageFramed: framed(frameOf(last)),
          manageSize: sized(frameOf(last)),
          initials: initials.length,
          softBlue,
          sheet,
          noAdd: !/Add to Clique/.test(el.textContent),
          scrolls: getComputedStyle(el.querySelector('ul')).overflowX === 'auto',
        }
      })
      const named = s.names.every((n) => / has (nothing new|\d+ new posts?|more than 9 new posts)$/.test(n))
      notes.push(`strip: heading ${s.heading}, ${s.cards} framed portraits (sized ${s.sizes}, fine cobalt frame and white inset ${s.framed}, ${s.initials} initials tiles on soft blue ${s.softBlue}, names beneath ${s.beneath}, named ${named}, newest first ${s.ordered}, Acceptance Grace ${s.grace}), Manage Clique last ${s.manageLast} (framed ${s.manageFramed}, sized ${s.manageSize}), no Add to Clique ${s.noAdd}, scrolls sideways ${s.scrolls}; sheet ${s.sheet}`)
      const stripOk = s.heading === 0 && s.cards >= 1 && s.sizes && s.framed && s.softBlue && s.beneath && named && s.ordered && s.grace && s.manageLast && s.manageFramed && s.manageSize && s.noAdd && s.scrolls
      // Text posts on Home: a size from the three tiers (computed font size within its tier's range at default zoom);
      // tags (where present) above the actions; the loyalty line (where shown) below them.
      const t = await page.locator('[data-testid="home-feed"]').evaluate((feed) => {
        const range = { short: [30, 36], medium: [20, 24], long: [17, 19] }
        const out = { text: 0, bad: [], tagsBelow: 0, loyaltyAbove: 0, folded: 0, foldOk: true, media: 0, captionAbove: 0 }
        const before = (a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
        for (const a of feed.querySelectorAll('article[data-testid="post"]')) {
          const bar = a.querySelector('[data-testid="post-actions"]')
          const tags = a.querySelector('[data-testid="post-tags"]')
          const loyalty = a.querySelector('[data-testid="loyalty-card-line"]')
          if (bar && tags && !before(tags, bar)) out.tagsBelow++
          if (bar && loyalty && !before(bar, loyalty)) out.loyaltyAbove++
          // Visual first: a card that leads with its photo or video, its caption (where written) beneath it.
          const m = a.querySelector('[data-testid="post-photo"], [data-testid="post-video"]')
          if (m) {
            out.media++
            const cap = a.querySelector('[data-testid="post-caption"]')
            if (cap && !before(m, cap)) out.captionAbove++
          }
          const c = a.querySelector('[data-testid="post-caption"][data-tier]')
          if (!c) continue
          out.text++
          const tier = c.getAttribute('data-tier')
          const px = parseFloat(getComputedStyle(c).fontSize)
          const r = range[tier]
          if (!r || px < r[0] - 0.5 || px > r[1] + 0.5) out.bad.push(`${tier}:${px}`)
          const more = a.querySelector('[data-testid="caption-more"]')
          if (more) {
            out.folded++
            if (tier !== 'long' || c.getAttribute('data-clamped') !== 'true') out.foldOk = false
          }
        }
        return out
      })
      notes.push(`media cards ${t.media} (caption above its photo or video: ${t.captionAbove}); text posts ${t.text} (sizes outside their tier: ${t.bad.join(', ') || 'none'}; folded ${t.folded}, only long prose ${t.foldOk}); tags below the actions ${t.tagsBelow}; loyalty line above the actions ${t.loyaltyAbove}`)
      // Visual first on (as the app reads it): Home lists no text post at all.
      const vfHome = appSwitches.visual_first === true
      const postsOk = t.bad.length === 0 && t.foldOk && t.tagsBelow === 0 && t.loyaltyAbove === 0 && t.captionAbove === 0 && (!vfHome || t.text === 0)
      // Home again, scrolled down: back at the top, the same address and history, the same posts once each.
      const ids = () => page.locator('[data-testid="home-feed"] article[data-testid="post"]').evaluateAll((as) => as.map((a) => a.getAttribute('data-post-id')))
      const beforeIds = await ids()
      const url = page.url()
      const hist = await page.evaluate(() => history.length)
      await page.evaluate(() => window.scrollTo(0, Math.min(1600, document.documentElement.scrollHeight)))
      await sleep(400)
      const down = await page.evaluate(() => window.scrollY)
      await page.locator('nav[aria-label="Main"] a[href="/app"]:visible').first().click()
      let top = false
      for (let i = 0; i < 20 && !top; i++) {
        await sleep(150)
        top = (await page.evaluate(() => window.scrollY)) <= 1
      }
      await sleep(600)
      const afterIds = await ids()
      const same = page.url() === url && (await page.evaluate(() => history.length)) === hist
      const unique = new Set(afterIds).size === afterIds.length
      const kept = afterIds.length === beforeIds.length && afterIds.every((id, i) => id === beforeIds[i])
      notes.push(`Home again from ${Math.round(down)}px: at the top ${top}, same address and history ${same}, the same ${afterIds.length} posts ${kept}, no duplicates ${unique}`)
      const retapOk = down > 50 && top && same && unique && kept
      await step(page, vp, 'P7', 'home-again')
      if (!(stripOk && postsOk && retapOk)) return false
      // Every check above passed. Text posts in three sizes is superseded by visual first (SP-PRODUCT-007, Dec 23: no
      // new text posts; with visual_first on Home lists none): with no text post on Home, the equivalent is that the
      // cards lead with their photo or video, the caption beneath (checked above). Only a Home with neither is a skip.
      if (t.text === 0 && t.media === 0) return ['skip', 'no post on Home to check (the strip, placement and Home again passed)']
      if (t.text === 0) notes.push(`text posts in three sizes: superseded by visual first; ${t.media} cards lead with their photo or video, captions beneath`)
      return true
    })

    // Premium redesign PR A (design_v3): Home, the header, the Clique capsule, cards, the reactions rail, top comments and
    // the floating tab bar. Read-only (the capsule is opened and closed; nothing is posted, liked or followed). Skipped,
    // with the reason, while design_v3 is off on Staging: then Home is exactly as before, which P7 and J12 check.
    await journey('V3', vp, page, async (notes) => {
      await openHome(page)
      if (!(await designV3(page))) return ['skip', 'design_v3 is off on Staging: Home as before (P7 and J12 check it)']
      const problems = []
      const header = page.getByTestId('member-header')
      // The header: ivory (light) or navy (dark), the badge with the wordmark, quiet points (where shown) and the bell.
      const h = await header.evaluate((el) => {
        const brand = el.querySelector('[data-testid="member-brand"]')
        const word = brand && brand.querySelector('span')
        const points = el.querySelector('[data-testid="header-points"]')
        const actions = [...el.querySelectorAll('[data-testid="header-actions"] a, [data-testid="header-actions"] button')].filter((n) => n.getBoundingClientRect().width > 0)
        return {
          design: el.getAttribute('data-design'),
          wordmark: !!word && getComputedStyle(word).display !== 'none' && word.textContent.trim() === 'splitpost',
          points: points ? points.getAttribute('data-design') : null,
          pointsHref: points ? points.getAttribute('href') : null,
          bell: actions.some((n) => /^\/app\/activity/.test(n.getAttribute('href') || '')),
          targets: actions.every((n) => n.getBoundingClientRect().width >= 43.5 && n.getBoundingClientRect().height >= 43.5) && (!points || points.getBoundingClientRect().height >= 43.5),
          bar: !!el.querySelector('[data-testid="header-points-bar"]'),
          // Founder, Dec 24: Insights and Settings back at the top on phones, before the bell; nothing overlaps.
          order: actions.map((n) => `${n.getAttribute('data-testid')}:${n.getAttribute('href')}:${n.getAttribute('aria-label') ? 'named' : 'unnamed'}`),
          overlap: (() => {
            const boxes = [brand, points, ...actions].filter((n) => n && n.getBoundingClientRect().width > 0).map((n) => n.getBoundingClientRect())
            return boxes.some((a, i) => boxes.some((b, j) => j > i && a.left < b.right - 0.5 && b.left < a.right - 0.5))
          })(),
        }
      })
      notes.push(`header ${h.design}: wordmark ${h.wordmark}, quiet points ${h.points ?? 'not shown'} (${h.pointsHref ?? '-'}), no points bar ${!h.bar}, bell ${h.bell}, 44px targets ${h.targets}, actions ${h.order.join(' ')}, overlap ${h.overlap}`)
      if (h.design !== 'v3' || !h.wordmark || !h.bell || !h.targets || h.bar) problems.push('the header is not the premium one (wordmark, quiet points, bell, 44px targets)')
      if (h.order.length !== 3 || h.order[0] !== 'header-insights:/app/insights:named' || h.order[1] !== 'header-settings:/app/settings:named' || !/^header-activity:\/app\/activity[^:]*:named$/.test(h.order[2])) problems.push(`the header actions are not Insights, Settings and the bell, named, in that order (${h.order.join(' ')})`)
      if (h.overlap) problems.push('header controls overlap')
      if (h.points !== null && (h.points !== 'v3' || h.pointsHref !== '/app/split')) problems.push('the points are not the quiet link to My Split')
      if (await header.getByTestId('header-lead').count()) problems.push('a band shows under the header on Home')
      // v8 (Dec 25, H1): no "Today" title; Home opens on Your Clique under the v8 header, the page's one heading for
      // screen readers ("Home").
      const h1 = await page.evaluate(() => [...document.querySelectorAll('main h1')].map((n) => n.textContent.trim()))
      const noToday = (await page.getByTestId('today-eyebrow').count()) === 0 && !h1.includes('Today')
      notes.push(`headings ${h1.join(', ')}; no Today title ${noToday}`)
      if (!noToday || !h1.includes('Home')) problems.push(`Home's heading is not the one "Home" with no Today title (${h1.join(', ')})`)
      // Your Clique (v8, H2 to H7): the section header ("Your Clique", what is new), tall portrait tiles with a coloured
      // ring, the first name on a chip and the unseen count, each opening that person's new posts (catch-up); Add or
      // Manage last. The established member has Acceptance Grace.
      const card = page.getByTestId('clique-card')
      await card.waitFor({ timeout: TIMEOUT })
      const cc = await card.evaluate((el) => {
        const tiles = [...el.querySelectorAll('[data-testid="clique-strip"] > li')]
        const portraits = [...el.querySelectorAll('a[data-testid="clique-portrait"]')]
        return {
          design: el.getAttribute('data-design'),
          title: (el.querySelector('h2')?.textContent || '').trim(),
          summary: (el.querySelector('[data-testid="clique-card-summary"]')?.textContent || '').trim(),
          portraits: portraits.length,
          // v8.2: circles of the tiles' size (founder: "the same size but use circle instead"), the name under them.
          tall: portraits.every((a) => { const d = a.querySelector('.v8h-cq-disc'); if (!d) return false; const r = d.getBoundingClientRect(); return r.width >= 96 && Math.abs(r.height - r.width) <= 1 && getComputedStyle(d).borderTopLeftRadius === '50%' }),
          ringed: portraits.every((a) => { const d = a.querySelector('.v8h-cq-disc'); return !!d && getComputedStyle(d, '::after').boxShadow.includes('inset') }),
          catchUp: portraits.every((a) => /^\/app\/catch-up\/[^/]+$/.test(a.getAttribute('href') || '')),
          named: portraits.every((a) => (a.querySelector('.v8h-cq-n b')?.textContent || '').trim().length > 0),
          manageLast: tiles.length > 0 && !!tiles[tiles.length - 1].querySelector('a[data-testid="clique-manage"][href="/app/clique"]'),
          targets: [...el.querySelectorAll('[data-testid="clique-strip"] a')].every((a) => a.getBoundingClientRect().height >= 43.5 && a.getBoundingClientRect().width >= 43.5),
        }
      })
      const grace = (await card.locator(`[data-testid="clique-strip"] a[title^="${CLIQUE_NAME}"]`).count()) > 0
      await step(page, vp, 'V3', 'clique-open')
      notes.push(`Clique ${cc.design}: "${cc.title}" (${cc.summary}), ${cc.portraits} Clique circles (104px circles ${cc.tall}, ringed ${cc.ringed}, named ${cc.named}, open catch-up ${cc.catchUp}), Add or Manage last ${cc.manageLast}, 44px ${cc.targets}, Acceptance Grace ${grace}`)
      if (cc.design !== 'v8' || cc.title !== 'Your Clique') problems.push('Your Clique is not the v8 section')
      if (!/^(\d+\+? new posts?|You’re all caught up)$/.test(cc.summary)) problems.push(`the Clique's summary is not "N new posts" or "You’re all caught up" (${cc.summary})`)
      if (!grace) problems.push('Your Clique does not show Acceptance Grace')
      if (!cc.portraits || !cc.tall || !cc.ringed || !cc.named) problems.push('the Clique pictures are not the large ringed circles with the name under them')
      if (!cc.catchUp) problems.push('a Clique tile does not open that person’s new posts (catch-up)')
      if (!cc.manageLast) problems.push('Add or Manage Clique is not the last tile')
      if (!cc.targets) problems.push('a Clique tile is under 44px')
      if (await page.getByTestId('clique-capsule').count()) problems.push('the old Clique capsule still shows')
      // Cards (v8, H10 to H13): each feed post a colour block, the caption on the colour and the picture inset (light),
      // the counts pill (Like, Comment, Repost, Save, Share) and the React pill where the member may react.
      const c = await page.locator('[data-testid="home-feed"]').evaluate((feed) => {
        const cards = [...feed.querySelectorAll('[data-variant="v8"]')]
        const pills = cards.map((a) => a.querySelector('[data-testid="post-actions"]'))
        const acts = pills.flatMap((p) => (p ? [...p.querySelectorAll('a, button')] : []))
        const comments = [...feed.querySelectorAll('[data-testid="top-comments"]')]
        const dark = document.documentElement.getAttribute('data-theme') === 'dark'
        return {
          cards: cards.length,
          blocks: cards.every((a) => { const b = a.querySelector('[data-testid="v8-block"]'); return !!b && parseFloat(getComputedStyle(b).borderTopLeftRadius) >= 24 && getComputedStyle(b).backgroundColor !== 'rgba(0, 0, 0, 0)' }),
          pills: pills.every((p) => !!p && !!p.querySelector('[data-testid="like-action"]') && !!p.querySelector('[data-testid="share-action"]')),
          actsOk: acts.every((n) => n.getBoundingClientRect().height >= 43.5),
          react: cards.filter((a) => a.querySelector('[data-testid="react-icon"], [data-testid="add-take"]')).length,
          captions: cards.every((a) => { const cap = a.querySelector('[data-testid="post-caption"]'); return !cap || cap.closest('[data-testid="v8-block"]') !== null }),
          lightOrder: dark || cards.every((a) => { const cap = a.querySelector('[data-testid="post-caption"]'); const m = a.querySelector('[data-media-frame]'); return !cap || !m || cap.getBoundingClientRect().bottom <= m.getBoundingClientRect().top + 1 }),
          comments: comments.length,
          commentsQuiet: comments.every((n) => n.getAttribute('data-design') === 'v3'),
        }
      })
      notes.push(`${c.cards} colour-block cards (rounded colour ${c.blocks}, counts pill with Like and Share ${c.pills}, 44px ${c.actsOk}, React on ${c.react}, caption on the colour ${c.captions}, light caption above the picture ${c.lightOrder}); ${c.comments} top comments, quiet ${c.commentsQuiet}`)
      if (c.cards === 0) problems.push('Home shows no v8 colour-block card')
      if (!c.blocks || !c.pills || !c.actsOk) problems.push('a card is not the colour block with the 44px counts pill (Like and Share)')
      if (!c.captions || !c.lightOrder) problems.push('a caption is not on the colour (above the picture in light)')
      if (!c.commentsQuiet) problems.push('top comments are not the quiet ones')
      // v8.2: no Reactions or Top reactions rail on Home (founder: "looks out of place"; they move to Discover). The
      // Trending carousel takes the Top reactions slot, where Staging has at least two popular posts to show.
      const rails = await page.evaluate(() => {
        const t = document.querySelector('[data-testid="v8-home-trending"]')
        const list = t?.querySelector('[data-testid="v8-home-trending-list"]')
        return {
          rx: !!document.querySelector('[data-testid="v8-reactions-rail"]'),
          top: !!document.querySelector('[data-testid="v8-home-top"]'),
          old: document.querySelectorAll('[data-testid="reactions-rail"]').length,
          trend: t && list ? { h2: (t.querySelector('h2')?.textContent || '').trim(), cards: list.querySelectorAll('[data-testid="v8-home-trending-card"][href^="/app/post/"]').length, snaps: getComputedStyle(list).scrollSnapType.startsWith('x'), scrolls: getComputedStyle(list).overflowX === 'auto', named: list.getAttribute('aria-label') === 'Trending posts' } : null,
        }
      })
      notes.push(`Reactions rails on Home: ${rails.rx || rails.top ? 'shown' : 'none (moved to Discover)'}; Trending ${rails.trend ? `"${rails.trend.h2}", ${rails.trend.cards} cards, snaps ${rails.trend.snaps}, swipes ${rails.trend.scrolls}, named list ${rails.trend.named}` : 'not shown (fewer than two popular posts, or Discover off)'}`)
      if (rails.rx || rails.top) problems.push('a reactions rail (Reactions or Top reactions) still shows on Home')
      if (rails.old) problems.push('the old per-original reactions rail still shows')
      if (rails.trend && (rails.trend.h2 !== 'Trending' || rails.trend.cards < 2 || !rails.trend.snaps || !rails.trend.scrolls || !rails.trend.named)) problems.push('the Trending carousel is not a titled, named, sideways-snapping list of at least two posts')
      if (rails.trend) {
        await page.getByTestId('v8-home-trending').evaluate((el) => el.scrollIntoView({ block: 'center' }))
        await step(page, vp, 'V3', 'trending')
      }
      // A card's reactions strip (H15, H16), where a post on Home has reactions: it opens into the list and closes.
      const strip = page.getByTestId('v8-reaction-strip-toggle').first()
      if (await strip.count()) {
        await strip.evaluate((el) => el.scrollIntoView({ block: 'center' }))
        const line = flat(await strip.textContent())
        await strip.click()
        const body = page.getByTestId('v8-reaction-strip').first()
        const opened = await visible(body.getByTestId('v8-reaction-strip-close'), TIMEOUT / 2)
        const rows = await body.getByTestId('v8-reaction-row').count()
        await step(page, vp, 'V3', 'reactions-strip')
        // v8.1: a row opens its reaction inline, under it, as the ordinary card (read-only: nothing is played or liked).
        let inline = true
        if (opened && rows) {
          const row = body.getByTestId('v8-reaction-row').first()
          const id = await row.getAttribute('data-post-id')
          await row.click()
          inline = (await row.getAttribute('aria-expanded')) === 'true' && (await visible(body.locator(`[data-testid="v8-reaction-inline"] [data-testid="post"][data-post-id="${id}"]`), TIMEOUT / 2))
          await step(page, vp, 'V3', 'reactions-strip-inline')
          await row.click()
        }
        if (opened) await body.getByTestId('v8-reaction-strip-close').click()
        const closed = await visible(body.getByTestId('v8-reaction-strip-toggle'), TIMEOUT / 2)
        notes.push(`reactions strip "${line}": opens ${opened} (${rows} rows), a row opens its reaction inline ${inline}, closes ${closed}`)
        if (!/reacted|reactions?$/.test(line) || !opened || !closed) problems.push('a card’s reactions strip does not name who reacted, open into the list and close')
        if (!inline) problems.push('a row of a card’s reactions strip does not open its reaction inline')
      } else notes.push('no post on Home has reactions to open in a strip')
      // A single reaction (where Home has one): the reaction-led header, one avatar and a line naming both, the full
      // sentence as its accessible name. v8.1: on Home's colour blocks the line wraps rather than cutting a name short,
      // so it is checked for whole names (at most two lines) instead of one line.
      const rx = await page.locator('[data-testid="home-feed"]').evaluate((feed) =>
        [...feed.querySelectorAll('[data-testid="reaction-immersive"] [data-testid="reaction-attribution-header"]')].map((h) => {
          const line = h.querySelector('[data-testid="reaction-identity"]')
          return {
            style: h.getAttribute('data-style'),
            avatars: h.querySelectorAll('[data-testid="member-avatar-link"]').length,
            oneLine: !!line && (h.closest('[data-v8="home"]')
              ? line.getBoundingClientRect().height <= 48.5 && [...line.querySelectorAll('.sp3-rxh-name')].every((n) => n.scrollWidth <= n.clientWidth + 1)
              : line.getBoundingClientRect().height <= 24.5 && getComputedStyle(line).whiteSpace === 'nowrap'),
            label: h.getAttribute('aria-label') || '',
            symbol: !!h.querySelector('[data-testid="reaction-symbol"]'),
          }
        }),
      )
      if (rx.length) {
        const bad = rx.filter((r) => r.style !== 'v3' || r.avatars !== 1 || !r.oneLine || !/ reacted to /.test(r.label) || r.symbol)
        notes.push(`${rx.length} single reaction headers, reaction-led (one avatar, one line, named in full) ${bad.length === 0}`)
        if (bad.length) problems.push(`a single reaction's header is not the reaction-led one: ${JSON.stringify(bad[0])}`)
      } else notes.push('no single reaction on Home to check its header')
      // The floating tab bar (phones): five destinations in order, Create is the split, 44px targets, inside the screen.
      if (vp === 'mobile') {
        const bar = await page.getByTestId('member-bar').evaluate((el) => {
          const links = [...el.querySelectorAll('a')]
          const r = el.getBoundingClientRect()
          return {
            design: el.getAttribute('data-design'),
            names: links.map((a) => (a.textContent || '').trim() || a.getAttribute('title') || ''),
            split: links.filter((a) => a.querySelector('[data-testid="split-shape"]')).map((a) => a.getAttribute('href')),
            ring: links.filter((a) => a.querySelector('[data-testid="tab-split-ring"]')).map((a) => a.getAttribute('href')),
            splitIcon: links.filter((a) => a.getAttribute('href') === '/app/split' && a.querySelector('svg rect')).length,
            targets: links.every((a) => a.getBoundingClientRect().height >= 43.5 && a.getBoundingClientRect().width >= 43.5),
            fixed: getComputedStyle(el).position === 'fixed',
            inside: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
          }
        })
        notes.push(`tab bar ${bar.design}: ${bar.names.join(', ')}; the split on ${bar.split.join(', ')}; My Split keeps the shell icon ${bar.splitIcon === 1 && bar.ring.length === 0}; 44px ${bar.targets}; floating ${bar.fixed} and inside the screen ${bar.inside}`)
        if (bar.design !== 'v3' || bar.names.join('|') !== 'Home|Discover|Create|My Split|Profile' || bar.split.join('|') !== '/app/new' || !bar.targets || !bar.fixed || !bar.inside) problems.push('the tab bar is not the floating one with the split + Create')
        if (bar.ring.length !== 0 || bar.splitIcon !== 1) problems.push('My Split in the tab bar is not the shell’s own icon')
        await step(page, vp, 'V3', 'home-top')
        // Scrolled (H6): the header lifts (the wordmark stays: no "Today"), Your Clique folds into the capsule under
        // it. v8.1: tapping the capsule drops Your Clique open in place under it (no jump), and Escape folds it again.
        await page.evaluate(() => window.scrollTo(0, 900))
        let folded = false
        for (let i = 0; i < 15 && !folded; i++) {
          await sleep(100)
          folded = (await page.getByTestId('clique-fold').getAttribute('data-folded').catch(() => null)) === 'true'
        }
        const capsule = page.getByTestId('clique-capsule-v8')
        const lifted = await header.evaluate((el) => {
          const word = el.querySelector('[data-testid="member-brand"] span')
          const title = el.querySelector('[data-testid="header-compact-title"]')
          const shown = (n) => !!n && getComputedStyle(n).display !== 'none' && n.getBoundingClientRect().width > 0
          return { compact: el.getAttribute('data-compact') === 'true', word: shown(word), today: shown(title) }
        })
        const cap = folded ? await capsule.evaluate((b) => ({ name: b.getAttribute('aria-label') || '', h: b.getBoundingClientRect().height, top: b.getBoundingClientRect().top, faces: b.querySelectorAll('[data-avatar]').length })) : null
        notes.push(`scrolled: header lifted ${lifted.compact}, wordmark ${lifted.word}, Today ${lifted.today}; Clique folded ${folded}${cap ? ` into "${cap.name}" (${cap.faces} faces, ${Math.round(cap.h)}px at ${Math.round(cap.top)}px)` : ''}`)
        if (!lifted.compact || !lifted.word || lifted.today) problems.push('the scrolled header is not the lifted one with the wordmark (and no Today)')
        if (!folded || !cap || !/^Your Clique/.test(cap.name) || cap.h < 43.5) problems.push('Your Clique does not fold into the named capsule under the header on scroll')
        await step(page, vp, 'V3', 'home-scrolled')
        if (folded) {
          const y = await page.evaluate(() => window.scrollY)
          await capsule.click()
          const dropped = (await visible(page.getByTestId('clique-panel'), TIMEOUT / 2)) && (await capsule.getAttribute('aria-expanded')) === 'true'
          const tiles = dropped ? await page.getByTestId('clique-panel-portrait').count() : 0
          const stayed = Math.abs((await page.evaluate(() => window.scrollY)) - y) <= 2
          await step(page, vp, 'V3', 'home-clique-dropped')
          await page.keyboard.press('Escape')
          let shut = false
          for (let i = 0; i < 15 && !shut; i++) {
            await sleep(100)
            shut = (await capsule.getAttribute('aria-expanded')) === 'false' && !(await page.getByTestId('clique-panel').isVisible())
          }
          notes.push(`capsule tap: Your Clique drops open in place ${dropped} (${tiles} portraits, no jump ${stayed}), Escape folds it ${shut}`)
          if (!dropped || !tiles || !stayed) problems.push('tapping the Clique capsule does not drop Your Clique open in place')
          if (!shut) problems.push('Escape does not fold the dropped-open Clique')
        }
        await step(page, vp, 'V3', 'home-scrolled')
        await page.evaluate(() => window.scrollTo(0, 0))
      }
      const fits = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
      if (!fits) problems.push('Home scrolls sideways')
      // PR B (design_v3): one ground on every screen (v8.1: the tinted porcelain, or navy in dark mode), every profile picture a circle,
      // then Discover's blend, your own profile (the username once, Help & support), someone else's (Followed by where
      // shown, the Support card with no button) and My Split (the ring with no tick). Read-only: Help & support is
      // opened and closed; nothing is followed, posted or sent.
      const ground = async (where) => {
        const g = await page.evaluate(() => ({ body: getComputedStyle(document.body).backgroundColor, dark: document.documentElement.getAttribute('data-theme') === 'dark',
          round: [...document.querySelectorAll('main [data-avatar]')].filter((a) => a.getBoundingClientRect().width > 0).every((a) => parseFloat(getComputedStyle(a).borderTopLeftRadius) >= a.getBoundingClientRect().width / 2 - 1),
          avatars: [...document.querySelectorAll('main [data-avatar]')].filter((a) => a.getBoundingClientRect().width > 0).length }))
        // v8 (Dec 25): the dark ground is the v8 navy (#123566). v8.1: the light ground is the tinted porcelain (#f3f6fc).
        const want = g.dark ? 'rgb(18, 53, 102)' : 'rgb(243, 246, 252)'
        notes.push(`${where}: ground ${g.body} (${g.dark ? 'dark' : 'light'}), ${g.avatars} pictures, all circles ${g.round}`)
        if (g.body !== want) problems.push(`${where}: the ground is ${g.body}, not ${want}`)
        if (!g.round) problems.push(`${where}: a profile picture is not a circle`)
      }
      await ground('Home')
      const someone = await page.getByTestId('clique-card').locator('a[data-testid="clique-portrait"]').first().getAttribute('href').catch(() => null)
      await page.goto(appUrl('/app/discover'))
      await page.getByTestId('discover13').waitFor({ timeout: TIMEOUT })
      // v8.3 (founder, Dec 25: "combine all 3 tabs into Interests"): the large title and search, then the interests
      // themselves (the member's own first, marked Yours), no views (no For you | Interests | Reactions), and two quiet
      // links under them: every post (?tab=posts) and Top reactions (while reactions is on). Read-only: nothing is
      // followed or opened here beyond the screens named.
      await page.getByTestId('discover-panel-topics').getByTestId('topic-tile').first().waitFor({ timeout: TIMEOUT }).catch(() => {})
      await sleep(1200)
      const d = await page.evaluate(() => {
        const q = (s) => document.querySelector(s)
        const title = q('[data-testid="discover-band"] h1')
        const old = ['discover-seg', 'discover-tab-posts', 'discover-tab-topics', 'discover-tab-reactions', 'discover-for-you', 'discover-grid', 'discover-creators-row', 'discover-reactions', 'discover-tabs', 'discover-hero', 'discover-pills', 'discover-trending', 'discover-browse-interests', 'discover-more-posts', 'discover-interest', 'discover-new-creators', 'discover-creators-rail'].filter((id) => q(`[data-testid="${id}"]`))
        const tilesI = [...document.querySelectorAll('[data-testid="discover-panel-topics"] [data-testid="topics-grid"] [data-testid="topic-tile"]')]
        const mine = tilesI.map((t) => t.hasAttribute('data-mine'))
        const firstOther = mine.indexOf(false)
        const links = [...document.querySelectorAll('[data-testid="discover-more-links"] a')]
        const small = [...tilesI, ...links, ...document.querySelectorAll('[data-testid="discover-edit-interests"], [data-testid="discover-choose-interests"]')].filter((n) => n.getBoundingClientRect().height > 0 && n.getBoundingClientRect().height < 43.5).length
        return { design: q('[data-testid="discover13"]')?.getAttribute('data-design-v3') === 'on' ? 'v3' : q('[data-testid="discover13"]')?.getAttribute('data-design'), band: !!q('[data-sig-band]'), title: title ? getComputedStyle(title).color : null,
          titleSize: title ? parseFloat(getComputedStyle(title).fontSize) : 0, upper: title ? getComputedStyle(title).textTransform : null, placeholder: q('[data-testid="discover-search-field"]')?.getAttribute('placeholder'),
          sub: q('[data-testid="discover-sub"]')?.textContent.trim() ?? null, old, tiles: tilesI.length, mine: mine.filter(Boolean).length, ordered: firstOther === -1 || mine.slice(firstOther).every((m) => !m),
          marked: tilesI.filter((t) => t.hasAttribute('data-mine')).every((t) => !!t.querySelector('[data-testid="discover-interest-mine"]')), pushed: q('[data-testid="discover13"]')?.hasAttribute('data-v8-push'),
          links: links.map((a) => a.getAttribute('href')), small, videos: document.querySelectorAll('main video').length,
          href: (tilesI.find((t) => t.hasAttribute('data-mine')) ?? tilesI[0])?.getAttribute('href') ?? null }
      })
      const subs = ['Your interests first. Choose one for its posts and creators', 'Choose an interest for its posts and creators']
      notes.push(`Discover ${d.design}: band ${d.band}, title colour ${d.title} at ${d.titleSize}px (${d.upper}), search "${d.placeholder}", subtitle "${d.sub}", ${d.tiles} interests (${d.mine} yours, first ${d.ordered}, marked ${d.marked}), pushed ${d.pushed}, links ${d.links.join(', ') || 'none'}, under 44px ${d.small}, old parts ${d.old.join(', ') || 'none'}; <video> ${d.videos}`)
      if (d.design !== 'v3' || d.band || d.placeholder !== 'Interests, creators, posts' || d.titleSize < 33 || d.upper !== 'uppercase' || !subs.includes(d.sub) || d.old.length || !d.tiles || !d.ordered || !d.marked || d.pushed || d.small || d.links[0] !== '/app/discover?tab=posts')
        problems.push('Discover is not the v8.3 design (the large title and search on the ground, then the interests with the member’s own first and marked, no views or For you, the quiet Browse all posts link, 44px controls)')
      if (d.videos) problems.push('Discover loads a video')
      await step(page, vp, 'V3', 'discover-top')
      await page.getByTestId('discover-more-links').scrollIntoViewIfNeeded().catch(() => {})
      await sleep(600)
      await step(page, vp, 'V3', 'discover-scrolled')
      // The posts screen (Browse all posts, ?tab=posts; v8.2's For you): one stream of colour tiles (each post once) with
      // at most one Creators you may like row, under a Back bar with Filters. PR B follow-up (founder, Dec 24: grey tiles
      // and broken pictures): no creator card or post tile is empty or broken; every tile named with its colour footer.
      await page.getByTestId('discover-all-posts').click().catch(() => {})
      await page.waitForURL(/\/app\/discover\?(.*&)?tab=posts/, { timeout: TIMEOUT }).catch(() => {})
      await page.getByTestId('discover-grid').getByTestId('mosaic-tile').first().waitFor({ timeout: TIMEOUT }).catch(() => {})
      await page.getByTestId('discover-creators-row').scrollIntoViewIfNeeded().catch(() => {})
      await sleep(2500)
      const tiles = await page.evaluate(() => {
        const q = (s) => document.querySelector(s)
        const forYou = q('[data-testid="discover-panel-posts"] [data-testid="discover-for-you"]')
        if (!forYou) return null
        const ids = [...forYou.querySelectorAll('[data-testid="mosaic-tile"]')].map((t) => t.getAttribute('data-post-id'))
        const tilesNow = [...forYou.querySelectorAll('[data-testid="mosaic-tile"]')]
        const cards = [...forYou.querySelectorAll('[data-testid="discover-creator"]')]
        const empty = cards.filter((c) => !c.querySelector('[data-avatar]')).length
        const small = [...document.querySelectorAll('[data-testid="discover-creators-see-all"], [data-testid="discover-creators-row"] button, [data-testid="discover-creator-link"], [data-testid="discover-for-you-more"], [data-testid="discover-filters"], [data-testid="discover-section-back"]')]
          .filter((n) => n.getBoundingClientRect().height > 0 && n.getBoundingClientRect().height < 43.5).length
        return { title: q('[data-testid="discover-band"] h1')?.textContent.trim() ?? null, pushed: q('[data-testid="discover13"]')?.hasAttribute('data-v8-push'), filters: !!q('[data-testid="discover-filters"]'),
          tiles: ids.length, unique: new Set(ids).size === ids.length, rows: document.querySelectorAll('[data-testid="discover-creators-row"]').length,
          footless: tilesNow.filter((t) => !t.querySelector('.v8d-tile-foot')).length, unlabelled: tilesNow.filter((t) => !(t.getAttribute('aria-label') || '').trim()).length,
          cards: cards.length, empty, broken: forYou.querySelectorAll('[data-testid="mosaic-missing"]').length,
          failed: [...forYou.querySelectorAll('img')].filter((i) => i.complete && i.naturalWidth === 0 && i.getAttribute('src')).length, small }
      })
      notes.push(`Discover posts: ${tiles ? `title "${tiles.title}", pushed ${tiles.pushed}, Filters ${tiles.filters}, ${tiles.tiles} tiles (each once ${tiles.unique}; without a colour footer ${tiles.footless}, unnamed ${tiles.unlabelled}), Creators you may like rows ${tiles.rows}, creators ${tiles.cards}, empty ${tiles.empty}, broken ${tiles.broken}, failed pictures shown ${tiles.failed}, under 44px ${tiles.small}` : 'no posts screen'}`)
      await step(page, vp, 'V3', 'discover-posts')
      if (!tiles || tiles.title !== 'Posts' || !tiles.pushed || !tiles.filters || !tiles.unique || tiles.rows > 1 || tiles.footless || tiles.unlabelled || tiles.small)
        problems.push('Discover’s posts screen is not the v8.3 design (a Back bar with Filters, one stream with each post once, named tiles with colour footers, at most one Creators you may like row, 44px controls)')
      if (tiles && (tiles.empty || tiles.broken || tiles.failed)) problems.push('Discover shows an empty or broken tile')
      await page.getByTestId('discover-section-back').click().catch(() => {})
      await page.waitForURL(/\/app\/discover$/, { timeout: TIMEOUT }).catch(() => {})
      // Reactions (Discover's former view): the old address opens the Top reactions page, whose ranked cards and latest
      // reactions each carry the reaction thumbnail (the founder's Stacked design: both posts, both people).
      if (d.links.includes('/app/top-reactions')) {
        await page.goto(appUrl('/app/discover?tab=reactions'))
        await page.waitForURL(/\/app\/top-reactions$/, { timeout: TIMEOUT }).catch(() => {})
        await page.getByTestId('v8-top-reactions').waitFor({ timeout: TIMEOUT }).catch(() => {})
        await sleep(2000)
        const rx = await page.evaluate(() => {
          const hero = document.querySelector('[data-testid="v8-top-hero"]')
          const rows = [...document.querySelectorAll('[data-testid="v8-top-row"]')]
          const latest = [...document.querySelectorAll('[data-testid="discover-latest-reactions"] [data-testid="mosaic-tile"]')]
          return { url: location.pathname, hero: !!hero, heroThumb: !!hero?.querySelector('[data-testid="v8-reaction-thumb"]'), rows: rows.length, rowThumbs: rows.filter((r) => r.querySelector('[data-testid="v8-reaction-thumb"]')).length,
            state: !!document.querySelector('[data-testid="v8-top-empty"], [data-testid="v8-top-unavailable"]'), latest: latest.length, latestThumbs: latest.filter((t) => t.querySelector('[data-testid="v8-reaction-thumb"]')).length,
            ribbons: latest.filter((t) => t.querySelector('[data-testid="v8-reaction-ribbon"]')).length }
        })
        notes.push(`Discover Reactions: ?tab=reactions opened ${rx.url}; Top reactions hero ${rx.hero} (thumbnail ${rx.heroThumb}), rows ${rx.rows} (with thumbnails ${rx.rowThumbs}), empty or unavailable state ${rx.state}; latest ${rx.latest} tiles (thumbnails ${rx.latestThumbs}, Reacted to ribbons ${rx.ribbons})`)
        await step(page, vp, 'V3', 'discover-reactions')
        if (rx.url !== '/app/top-reactions') problems.push('Discover’s old Reactions address does not open the Top reactions page')
        if (!rx.hero && !rx.state && !rx.latest) problems.push('Top reactions shows neither its ranking, its empty state nor the latest reactions')
        if ((rx.hero && !rx.heroThumb) || rx.rowThumbs !== rx.rows || rx.latestThumbs !== rx.latest) problems.push('a reaction card or tile has no reaction thumbnail')
        await page.goto(appUrl('/app/discover'))
        await page.getByTestId('discover13').waitFor({ timeout: TIMEOUT }).catch(() => {})
      } else notes.push('Discover Reactions: no Top reactions link (reactions off on Staging)')
      await ground('Discover')
      // v8 search: the filter pills (All, Creators, Posts, Interests: the prototype's names), one chosen; Back returns to Discover.
      await page.getByTestId('discover-search-field').fill('foot')
      await page.waitForURL(/\/app\/discover\?q=foot$/, { timeout: TIMEOUT }).catch(() => {})
      const filter = page.getByRole('group', { name: 'Show results' })
      const filtered = await filter.waitFor({ timeout: TIMEOUT }).then(() => true, () => false)
      const fp = filtered ? await filter.evaluate((el) => [...el.querySelectorAll('button')].map((b) => ({ t: b.textContent.trim(), on: b.getAttribute('aria-pressed') === 'true', h: b.getBoundingClientRect().height }))) : []
      const chromeHidden = vp === 'mobile' ? await page.evaluate(() => { const h = document.querySelector('header[data-testid="member-header"]'); return !h || getComputedStyle(h).display === 'none' }) : true
      notes.push(`v8 search: filters ${fp.map((b) => `${b.t}${b.on ? '*' : ''}`).join(', ') || 'none'}; app header hidden on a phone ${chromeHidden}`)
      await step(page, vp, 'V3', 'discover-search')
      if (fp.map((b) => b.t).join('|') !== 'All|Creators|Posts|Interests' || fp.filter((b) => b.on).length !== 1 || !fp[0]?.on || fp.some((b) => b.h < 43.5) || !chromeHidden)
        problems.push('Discover search is not the v8 results (All, Creators, Posts and Interests filters, All chosen, 44px; full screen on a phone)')
      await page.getByTestId('discover-search-back').click().catch(() => {})
      await page.waitForURL(/\/app\/discover$/, { timeout: TIMEOUT }).catch(() => {})
      // v8 interest page: an interest from Discover's interests (one of the member's own where they have some): its
      // hero (name, Follow, Share), Top and New, the colour grid; full screen on a phone with a clear Back bar. Follow is not pressed.
      const chosen = d.href
      if (chosen && /^\/app\/topics\//.test(chosen)) {
        await page.goto(appUrl(chosen))
        const thero = page.getByTestId('v8-topic-hero')
        const shown = await thero.waitFor({ timeout: TIMEOUT }).then(() => true, () => false)
        await page.getByTestId('v8-interest-grid').waitFor({ timeout: TIMEOUT }).catch(() => {})
        // Follow comes from its own My Interests read, which can answer after the hero and grid: wait for it (still required below).
        await page.locator('[data-testid="v8-topic-hero"] [data-testid="topic-interest"]').waitFor({ timeout: TIMEOUT }).catch(() => {})
        const ip = shown ? await page.evaluate(() => {
          const q = (s) => document.querySelector(s)
          const tabs = [...document.querySelectorAll('[data-testid="v8-interest-tabs"] [role="tab"]')].map((t) => `${t.textContent.trim()}${t.getAttribute('aria-selected') === 'true' ? '*' : ''}`)
          const h = document.querySelector('header[data-testid="member-header"]')
          return { name: q('[data-testid="v8-topic-hero"] h1')?.textContent.trim() ?? null, follow: !!q('[data-testid="v8-topic-hero"] [data-testid="topic-interest"]'),
            share: !!q('[data-testid="v8-topic-hero"] [data-testid="v8-topic-share"]'), back: !!q('[data-testid="v8-topic-bar"] [data-testid="nav-back"]'), tabs,
            tiles: document.querySelectorAll('[data-testid="v8-interest-grid"] [data-testid="mosaic-tile"]').length, empty: !!q('[data-testid="topic-empty"]'),
            headerHidden: !h || getComputedStyle(h).display === 'none', videos: document.querySelectorAll('main video').length,
            // Diagnostics only (what the page shows instead of the grid): an error note, or the loading grid.
            error: q('[data-testid="topic-page"] [data-testid="error-note"]') ? (q('[data-testid="topic-page"] [data-testid="error-note"]').getAttribute('data-error-code') || 'shown') : false,
            loading: !!q('[data-testid="topic-page"] [data-testid="v8-grid-skeleton"]'),
            // Posts read but every picture marked as failed (the list closes up around them): no grid and no empty card.
            failedPictures: document.querySelectorAll('[data-testid="topic-page"] [data-testid="mosaic-tile"]').length === 0 && !q('[data-testid="topic-empty"]') && !q('[data-testid="v8-grid-skeleton"]') }
        }) : null
        notes.push(`v8 interest page ${chosen}: ${ip ? `${ip.name}, Follow ${ip.follow}, Share ${ip.share}, Back ${ip.back}, tabs ${ip.tabs.join('/')}, ${ip.tiles} tiles${ip.empty ? ' (empty card)' : ''}, app header hidden ${ip.headerHidden}` : 'no v8 hero'}`)
        await step(page, vp, 'V3', 'interest')
        if (!ip || !ip.name || !ip.follow || !ip.share || !ip.back || ip.tabs.join('|') !== 'Top*|New' || (!ip.tiles && !ip.empty) || (vp === 'mobile' && !ip.headerHidden) || ip.videos)
          problems.push(`the interest page is not the v8 design (hero with the name, Follow and Share; Back; Top and New; the colour grid): ${chosen} ${ip ? `name ${ip.name ? 'shown' : 'missing'}, Follow ${ip.follow}, Share ${ip.share}, Back ${ip.back}, tabs ${ip.tabs.join('/') || 'none'}, ${ip.tiles} tiles, empty card ${ip.empty}, error ${ip.error}, loading ${ip.loading}, neither grid nor empty card ${ip.failedPictures}, app header hidden ${ip.headerHidden}, <video> ${ip.videos}` : `no v8 hero (${await page.evaluate(() => document.querySelector('main')?.innerText.replace(/\s+/g, ' ').slice(0, 80) || 'no main').catch(() => 'unreadable')})`}`)
      } else notes.push('no interest to open from Discover’s Interests view')
      await page.goto(appUrl('/app/profile'))
      await page.getByTestId('profile-header').waitFor({ timeout: TIMEOUT })
      // v8: the number tiles load from their own reads (post counts, relationships): wait for all three (still required below).
      if (await designV3(page)) for (const id of ['v8-stat-posts', 'v8-stat-reactions', 'v8-stat-clique']) await page.locator(`[data-testid="profile-header"] [data-testid="${id}"]`).waitFor({ timeout: TIMEOUT }).catch(() => {})
      const helpToggle = page.getByTestId('v3-help-toggle')
      await helpToggle.waitFor({ timeout: TIMEOUT }).catch(() => {})
      const own = await page.getByTestId('profile-header').evaluate((el) => {
        // v8 (data-design="v8"): the handle line is its own row under the name.
        const handle = (el.querySelector('[data-testid="profile-username"]')?.textContent || el.querySelector('[data-testid="profile-identity"] p')?.textContent || '').trim()
        const v8 = el.getAttribute('data-design') === 'v8'
        const nameEl = el.querySelector('h1')
        return {
          handle,
          times: handle ? (el.textContent.split(handle).length - 1) : 0,
          names: el.querySelectorAll('h1').length,
          v8,
          // v8: the name in capitals, the three number tiles, and Member since (month and year) when the read gives it.
          caps: v8 && nameEl ? getComputedStyle(nameEl).textTransform === 'uppercase' : null,
          tiles: v8 ? ['v8-stat-posts', 'v8-stat-reactions', 'v8-stat-clique'].map((id) => !!el.querySelector(`[data-testid="${id}"]`)).every(Boolean) : null,
          // v8.2: your Clique once (its tile); the "Your Clique" button only while that tile can't show.
          cliqueTwice: v8 ? !!el.querySelector('[data-testid="v8-stat-clique"]') && !!el.querySelector('[data-testid="v8-profile-clique-link"]') : null,
          since: (el.querySelector('[data-testid="profile-member-since"]')?.textContent || '').trim(),
        }
      })
      let helpOk = false
      if (await helpToggle.count()) {
        await helpToggle.click()
        const links = (await page.getByTestId('v3-help-list').getByRole('link').allInnerTexts()).map(flat)
        helpOk = (await helpToggle.getAttribute('aria-expanded')) === 'true' && links[0] === 'Help centre' && links.every((t) => ['Help centre', 'Contact support', 'Report a problem'].includes(t))
        notes.push(`own profile: ${own.handle} shown ${own.times} time(s), one name ${own.names === 1}; Help & support opens to ${links.join(', ')}`)
        await step(page, vp, 'V3', 'profile-help')
        await helpToggle.click()
      }
      if (own.times !== 1 || own.names !== 1) problems.push(`your own profile shows the username ${own.times} times or the name more than once`)
      // v8 Profile (bucket profile-create): the name in capitals, the three number tiles, Member since as month and year.
      if (own.v8) {
        notes.push(`own profile v8: name in capitals ${own.caps}, number tiles ${own.tiles}, ${own.since || 'no Member since line (read not there yet)'}`)
        if (!own.caps || !own.tiles) problems.push('your own v8 profile is missing the name in capitals or the Posts, Reactions and In your Clique tiles')
        if (own.cliqueTwice) problems.push('your own v8 profile shows your Clique twice (the tile and the Your Clique button)')
        if (own.since && !/^Member since (January|February|March|April|May|June|July|August|September|October|November|December) \d{4}$/.test(own.since)) problems.push(`Member since is not a month and year: ${own.since}`)
      }
      if (!helpOk) problems.push('your own profile has no Help & support row opening the Help centre, Contact support and Report a problem')
      // Founder, Dec 24: three tabs at most; no Reposts; full labels (never cut off). v8.2 (Dec 25: nothing twice): no
      // Reactions tab (the Reactions tile filters Posts) and no counts; Posts, Stories (where a post has one) and Saved.
      if (await page.getByTestId('profile-tabs').waitFor({ timeout: TIMEOUT / 2 }).then(() => true, () => false)) {
        const tabs = await page.getByTestId('profile-tabs').evaluate((el) =>
          [...el.querySelectorAll('[role="tab"]')].map((t) => {
            const label = t.querySelector('span') || t
            return { name: (t.textContent || '').trim(), cut: label.scrollWidth > label.clientWidth + 0.5 }
          }),
        )
        const names = tabs.map((t) => t.name).join('|')
        notes.push(`own profile tabs ${names}; cut off ${tabs.filter((t) => t.cut).map((t) => t.name).join(', ') || 'none'}`)
        const allowed = own.v8 ? ['Posts|Saved', 'Posts|Stories|Saved'] : ['Posts|Reactions|Saved', 'Posts|Saved']
        if (!allowed.includes(names)) problems.push(`your own profile's tabs are ${names}, not ${allowed.join(' or ')}`)
        if (tabs.some((t) => t.cut)) problems.push('a profile tab label is cut off')
      } else problems.push('your own profile has no tabs')
      await ground('Profile')
      const username = someone && /\/app\/catch-up\/([a-z0-9_]+)/.exec(someone)?.[1]
      if (username) {
        await page.goto(appUrl(`/app/u/${username}`))
        // Founder, Dec 24: no coming-soon card; the Support button beside Follow and Clique, in the new look.
        const support = page.getByTestId('signature-relationship-row').getByTestId('support-creator-button')
        const shown = await support.waitFor({ timeout: TIMEOUT }).then(() => true, () => false)
        // v8 (bucket profile-create): Support is the outline v8p-support button (sp3-support-btn before it).
        const row = shown ? await page.getByTestId('signature-relationship-row').evaluate((el) => [...el.querySelectorAll('button')].map((b) => ({ id: b.getAttribute('data-testid'), h: b.getBoundingClientRect().height, v3: b.classList.contains('sp3-support-btn') || b.classList.contains('v8p-support') }))) : []
        const card = await page.getByTestId('v3-support-card').count()
        notes.push(`${username}'s profile: actions ${row.map((b) => b.id).join(', ')}; Support in the new look ${row.some((b) => b.id === 'support-creator-button' && b.v3)}; Support card ${card > 0}; Followed by ${(await page.getByTestId('profile-followed-by').count()) > 0 ? 'shown' : 'not shown'}`)
        if (!shown || !row.some((b) => b.id === 'support-creator-button' && b.v3 && b.h >= 43.5) || row[0]?.id !== 'profile-follow') problems.push('someone else’s profile has no Support button beside Follow and Clique in the new look')
        if (card) problems.push('the coming-soon Support card is still on someone else’s profile')
        // v8 (bucket profile-create): the cover band and Add to Clique in words. v8.2: the counts as the number tiles
        // (Posts, and Reactions where they are listed apart; never a Clique tile), the tabs plain: Posts, and Stories where a
        // post has one (with no stories, Posts is the only list, a heading).
        const v8other = await page.getByTestId('profile-header').evaluate((el) => (el.getAttribute('data-design') === 'v8' ? {
          cover: !!el.querySelector('.v8p-cover'),
          clique: (el.querySelector('[data-testid="profile-clique"]')?.textContent || '').replace(/\s+/g, ' ').trim(),
          tiles: [...el.querySelectorAll('[data-testid="v8-own-stats"] [data-testid^="v8-stat-"]')].map((t) => t.getAttribute('data-testid')),
        } : null)).catch(() => null)
        if (v8other) {
          const tabbed = (await page.getByTestId('profile-tabs').count()) > 0
          const names = tabbed ? (await page.getByTestId('profile-tabs').getByRole('tab').allInnerTexts()).map(flat) : ['Posts']
          notes.push(`${username}'s v8 profile: cover ${v8other.cover}, tiles ${v8other.tiles.join(', ')}, ${tabbed ? `tabs ${names.join(', ')}` : 'Posts only (no tabs)'}, Clique button ${v8other.clique}`)
          if (!v8other.cover || !v8other.tiles.includes('v8-stat-posts') || v8other.tiles.includes('v8-stat-clique')) problems.push('someone else’s v8 profile has no cover band or not the Posts (and Reactions) number tiles')
          if (names[0] !== 'Posts' || names.some((t) => !['Posts', 'Stories'].includes(t))) problems.push(`someone else’s v8 profile tabs are ${names.join(', ')}, not Posts (and Stories) without counts`)
          if (!/^(Add to Clique|In Clique)/.test(v8other.clique)) problems.push('someone else’s v8 profile does not say Add to Clique in words')
        }
        await step(page, vp, 'V3', 'profile-other')
        await ground('Another profile')
      } else notes.push('no Clique member to open another profile')
      await page.goto(appUrl('/app/split'))
      const hero = page.getByTestId('v3-split-hero')
      const heroOn = await hero.waitFor({ timeout: TIMEOUT }).then(() => true, () => false)
      const sp = heroOn ? await hero.evaluate((el) => ({ tick: !!el.querySelector('.lucide-check'), simulated: /Simulated/.test(el.textContent || ''), claims: /\$|cash|guarantee|payout/i.test(el.textContent || '') })) : null
      notes.push(`My Split ring ${heroOn}${sp ? `, tick ${sp.tick}, simulated ${sp.simulated}, claims ${sp.claims}` : ''}`)
      if (!sp || sp.tick || !sp.simulated || sp.claims) problems.push('My Split does not lead with the ring (no tick, simulated, no claims)')
      await step(page, vp, 'V3', 'split')
      // My Split restructure (founder concept v6, Dec 24): the title and one line, +N this week from the member's own
      // points, How you earn as compact rows whose full card opens in a sheet, the disclaimer verbatim, the rest in More.
      const rs = await page.evaluate(() => {
        const q = (id) => document.querySelector(`[data-testid="${id}"]`)
        const rows = [...document.querySelectorAll('[data-testid="v3-split-earn-row"]')]
        const more = [...document.querySelectorAll('[data-testid="v3-split-more-item"]')].filter((n) => !n.hidden)
        const small = [...rows, ...more.map((n) => n.querySelector('button'))].filter((b) => b && b.getBoundingClientRect().height < 44).length
        return {
          title: q('v3-split-head')?.querySelector('h1')?.textContent || null,
          pill: q('v3-split-week-pill')?.textContent || null,
          rows: rows.length,
          oldCards: !!q('split-earn-more'),
          disclaimer: q('v3-split-disclaimer-simulated')?.textContent || null,
          more: more.map((n) => n.dataset.key),
          small,
        }
      })
      notes.push(`My Split restructure: title ${rs.title}, pill ${rs.pill}, earn rows ${rs.rows}, old cards ${rs.oldCards}, disclaimer ${rs.disclaimer === 'Simulated points. No cash value.'}, More ${rs.more.join('/')}, under 44px ${rs.small}`)
      if (rs.title !== 'My Split' || rs.oldCards || rs.disclaimer !== 'Simulated points. No cash value.' || !rs.more.includes('connection') || !rs.more.includes('how-points-work') || rs.small || (rs.pill !== null && !/^(\+[\d,.]+ this week|This week: 0)$/.test(rs.pill)))
        problems.push('My Split is not the restructured page (title, this week, How you earn rows, the disclaimer, More)')
      if (rs.rows) {
        const row = page.getByTestId('v3-split-earn-row').first()
        const line = (await row.locator('.sp3-earn-line').textContent()) || ''
        await row.click()
        const sheet = page.getByTestId('v3-split-earn-sheet')
        const opened = await sheet.waitFor({ timeout: TIMEOUT }).then(() => true, () => false)
        const detail = opened ? (await sheet.getByTestId('split-earn-detail').textContent()) || '' : ''
        notes.push(`How you earn row opens its card ${opened}, same words ${detail === line}`)
        if (!opened || detail !== line) problems.push('a How you earn row does not open its full card word for word')
        await step(page, vp, 'V3', 'split-earn-sheet')
        await page.keyboard.press('Escape')
        await sheet.waitFor({ state: 'detached', timeout: TIMEOUT }).catch(() => {})
      }
      // PR B follow-up (founder, Dec 24): below the ring every section is the redesign too: no mint panel, no cobalt slab;
      // the cards on the card colour with a hairline and rounded corners.
      const lower = await page.evaluate(() => {
        const root = document.querySelector('.sp3-split-page')
        if (!root) return null
        const cs = (n) => getComputedStyle(n)
        // The redesign's card colour, as the page resolves it (--sp3-card: #f6f6f4 / #13204a before v8; v8's surface,
        // --v8-surf, since the v8 foundation, Dec 25): a former mint panel must be that card colour (or open, transparent).
        const probe = document.createElement('div')
        probe.style.background = 'var(--sp3-card)'
        root.appendChild(probe)
        const card = cs(probe).backgroundColor
        // The mint itself (the token the panels were painted with): the card colour must never be it.
        probe.style.background = 'var(--color-sp-secondary-tint)'
        const mintTone = cs(probe).backgroundColor
        probe.remove()
        const allowed = card === mintTone ? ['rgba(0, 0, 0, 0)'] : [card, 'rgba(0, 0, 0, 0)']
        const mint = [...root.querySelectorAll('.bg-sp-secondary-tint:not(.rounded-full)')].filter((n) => n.getBoundingClientRect().height > 0 && !allowed.includes(cs(n).backgroundColor)).length
        const slabs = [...root.querySelectorAll('[data-testid="split-earn-card"], section.bg-brand-600')].filter((n) => cs(n).backgroundColor === 'rgb(36, 72, 171)').length
        const sections = ['split-earn-more', 'split-journey', 'split-disclosure'].filter((id) => root.querySelector(`[data-testid="${id}"]`)).length
        return { mint, slabs, sections }
      })
      notes.push(`My Split below the ring: in the redesign ${!!lower}${lower ? `, mint panels ${lower.mint}, cobalt slabs ${lower.slabs}, sections ${lower.sections}` : ''}`)
      if (!lower || lower.mint || lower.slabs) problems.push('My Split below the ring is not the redesign (mint panels or a cobalt slab)')
      // v8 redesign (design_v3, Dec 25): the balance as a colour card (two blobs, a saffron ring on a white track), the big
      // Archivo title, How you earn as colour rows (one colour per card), More's rows with icon tiles. Words unchanged.
      const v8 = await page.evaluate(() => {
        const cs = (n) => (n ? getComputedStyle(n) : null)
        const hero = document.querySelector('[data-testid="v3-split-hero"]')
        const h1 = document.querySelector('[data-testid="v3-split-head"] h1')
        const arc = hero?.querySelector('[data-testid="v3-split-ring-svg"] circle:nth-of-type(2)')
        const rows = [...document.querySelectorAll('[data-testid="v3-split-earn-row"]')]
        const more = [...document.querySelectorAll('[data-testid="v3-split-more-item"]')].filter((n) => !n.hidden)
        const bg = (n) => cs(n)?.backgroundColor || ''
        const clear = (c) => !c || c === 'rgba(0, 0, 0, 0)' || c === 'transparent'
        return {
          card: !!hero && (!clear(bg(hero)) || cs(hero).backgroundImage !== 'none'),
          blobs: hero ? hero.querySelectorAll('.v8s-blob[aria-hidden="true"]').length : 0,
          arc: cs(arc)?.stroke || null,
          title: h1 ? /Archivo/.test(cs(h1).fontFamily) && cs(h1).textTransform === 'uppercase' : false,
          rows: rows.length,
          cards: rows.filter((r) => r.dataset.card && !clear(bg(r))).length,
          colours: new Set(rows.map(bg)).size,
          tiles: more.filter((n) => n.querySelector('.v8s-tile svg')).length,
          more: more.length,
        }
      })
      notes.push(`v8 My Split: colour card ${v8.card}, blobs ${v8.blobs}, ring ${v8.arc}, Archivo title ${v8.title}, colour rows ${v8.cards}/${v8.rows} in ${v8.colours} colours, tiles ${v8.tiles}/${v8.more}`)
      if (!v8.card || v8.blobs !== 2 || v8.arc !== 'rgb(255, 194, 51)' || !v8.title || v8.cards !== v8.rows || (v8.rows > 1 && v8.colours < 2) || v8.tiles !== v8.more)
        problems.push('My Split is not the v8 look (colour card, saffron ring, Archivo title, colour rows, More tiles)')
      await page.mouse.wheel(0, 1600)
      await sleep(400)
      await step(page, vp, 'V3', 'split-lower')
      await ground('My Split')
      await openHome(page)
      // The problems lead the row's detail (a row is cut at 400 characters), the notes follow.
      return problems.length ? ['fail', problems.join('; ')] : true
    })

    // v8 redesign, the other screens (design_v3): read-only. A post's own page, Top reactions, Settings (Appearance),
    // Insights and Your Clique. Skipped, with the reason, while design_v3 is off: then every page is as before.
    await journey('V8O', vp, page, async (notes) => {
      await openHome(page)
      if (!(await designV3(page))) return ['skip', 'design_v3 is off on Staging: the post page, Settings, Insights and Your Clique as before']
      const problems = []
      // A post's own page: the first post on Home, opened by its address.
      const href = await page.locator('main a[href^="/app/post/"]').first().getAttribute('href', { timeout: TIMEOUT }).catch(() => null)
      if (href) {
        await page.goto(appUrl(href.split('?')[0]))
        const post = page.getByTestId('post').first()
        await post.waitFor({ timeout: TIMEOUT })
        const pp = await post.evaluate((el) => ({ variant: el.getAttribute('data-variant'), wrapped: !!el.closest('[data-v8-page="post"]'), back: !!document.querySelector('[data-testid="nav-back"][aria-label]') }))
        notes.push(`post page ${pp.variant}, in the v8 page ${pp.wrapped}, named Back ${pp.back}`)
        if (!['v8-detail', 'reaction'].includes(pp.variant) || !pp.wrapped || !pp.back) problems.push('a post’s own page is not the v8 layout (picture, headline, counts pill, named Back)')
        await step(page, vp, 'V8O', 'post')
      } else notes.push('no post on Home to open')
      // Top reactions: the large title, the three windows, and a list, the empty state or not available; never an error.
      await page.goto(appUrl('/app/top-reactions'))
      await page.getByRole('heading', { level: 1, name: 'Top reactions' }).waitFor({ timeout: TIMEOUT })
      const tabs = (await page.getByRole('tab').allTextContents()).map(flat)
      const state = await page.locator('[data-testid="v8-top-list"], [data-testid="v8-top-empty"], [data-testid="v8-top-unavailable"], [data-testid="v8-top-error"]').first().getAttribute('data-testid', { timeout: TIMEOUT }).catch(() => null)
      notes.push(`Top reactions tabs ${tabs.join('|')}, ${state}`)
      if (tabs.join('|') !== 'Today|This week|All-time') problems.push(`Top reactions tabs are ${tabs.join('|')}, not Today, This week and All-time`)
      if (!state || state === 'v8-top-error') problems.push(`Top reactions shows ${state || 'nothing'}, not a list, the empty state or not available`)
      await step(page, vp, 'V8O', 'top-reactions')
      // Settings: the v8 back bar, Appearance first with Light, Dark and Match device.
      await page.goto(appUrl('/app/settings'))
      await page.getByTestId('v8-settings-bar').waitFor({ timeout: TIMEOUT })
      const st = await page.evaluate(() => {
        const a = document.querySelector('[data-testid="settings-appearance"]')
        const list = document.querySelector('[data-testid="settings-list"]')
        return { themes: ['light', 'dark', 'system'].filter((k) => document.querySelector(`[data-testid="theme-${k}"]`)).length, first: !!a && !!list && !!(a.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING) }
      })
      notes.push(`Settings: ${st.themes} theme choices, Appearance first ${st.first}`)
      if (st.themes !== 3 || !st.first) problems.push('Settings does not lead with Appearance (Light, Dark and Match device)')
      await step(page, vp, 'V8O', 'settings')
      // Insights and Your Clique under the v8 back bar.
      await page.goto(appUrl('/app/insights'))
      const insights = await visible(page.getByTestId('v8-insights-bar'), TIMEOUT)
      // Insights trends (v8 small reads): where Staging answers, the four totals (Likes, Comments, Reactions, Saves).
      const trends = await page.getByTestId('v8-insights-trends').count()
      const trendTiles = trends ? await page.locator('[data-testid="v8-insights-trends"] [data-testid^="v8-trend-"]').count() : 0
      notes.push(`Insights trends ${trends ? `${trendTiles} totals` : 'not shown'}`)
      if (trends && trendTiles !== 4) problems.push(`Insights trends show ${trendTiles} totals, not Likes, Comments, Reactions and Saves`)
      await step(page, vp, 'V8O', 'insights')
      await page.goto(appUrl('/app/clique'))
      const clique = await visible(page.getByTestId('v8-clique-bar'), TIMEOUT)
      const add = clique ? await page.getByTestId('v8-clique-add').getAttribute('href', { timeout: TIMEOUT }).catch(() => null) : null
      notes.push(`Insights bar ${insights}, Clique bar ${clique}, Add to Clique ${add}`)
      if (!insights) problems.push('Insights is not under the v8 back bar')
      if (!clique || add !== '/app/discover?tab=creators&from=clique') problems.push('Your Clique is not under the v8 back bar with Add to Clique')
      await step(page, vp, 'V8O', 'clique')
      await openHome(page)
      return problems.length ? ['fail', problems.join('; ')] : true
    })

    // BK (v8.3 Back, founder Dec 26): Back returns to exactly where the member was: the screen, its segment (in the
    // address), the scroll position and a sideways row's card. Read-only (posts are opened and left; nothing is changed).
    await journey('BK', vp, page, async (notes) => {
      await openHome(page)
      if (!(await designV3(page))) return ['skip', 'design_v3 is off on Staging: Back as J1 and J3 check it']
      const problems = []
      // Polls until the page (and the row) are back where they were, for a few seconds (the feed may still be arriving).
      const settled = async (check) => {
        for (let i = 0; i < 25; i++) {
          const r = await check()
          if (r.ok) return r
          await sleep(200)
        }
        return check()
      }
      const homeBack = async (how) => {
        await openHome(page)
        const list = page.getByTestId('v8-home-trending-list')
        if (!(await visible(list, TIMEOUT / 2))) return null
        const cards = await list.locator('[data-testid="v8-home-trending-card"]').count()
        if (cards < 2) return null
        // Scrolled down to the carousel (a little below it, so the page itself has a place to keep), then the carousel
        // moved to its second card.
        await list.evaluate((el) => window.scrollTo(0, Math.max(0, el.getBoundingClientRect().top + window.scrollY - 200)))
        await sleep(400)
        await list.evaluate((el) => {
          const li = el.querySelectorAll('li')[1]
          if (li) el.scrollLeft += li.getBoundingClientRect().left - el.getBoundingClientRect().left
        })
        await sleep(700)
        const before = await list.evaluate((el) => ({ y: Math.round(window.scrollY), x: Math.round(el.scrollLeft) }))
        const card = list.locator('[data-testid="v8-home-trending-card"]').nth(1)
        const id = await card.getAttribute('data-post-id')
        await card.click()
        await page.waitForURL(/\/app\/post\//, { timeout: TIMEOUT })
        await backButton(page).waitFor({ timeout: TIMEOUT })
        await sleep(600)
        if (how === 'in-app') await backButton(page).click()
        else await page.goBack()
        await page.waitForURL((u) => new URL(u).pathname === '/app', { timeout: TIMEOUT })
        const after = await settled(async () => {
          const r = await page.evaluate((pid) => {
            const el = document.querySelector('[data-testid="v8-home-trending-list"]')
            const c = document.querySelector(`[data-testid="v8-home-trending-card"][data-post-id="${CSS.escape(pid || '')}"]`)
            const box = c ? c.getBoundingClientRect() : null
            return { y: Math.round(window.scrollY), x: el ? Math.round(el.scrollLeft) : -1, cardShown: !!box && box.left >= -2 && box.right <= window.innerWidth + 2 && box.bottom > 0 && box.top < window.innerHeight }
          }, id)
          return { ...r, ok: Math.abs(r.y - before.y) <= 2 && Math.abs(r.x - before.x) <= 2 && r.cardShown }
        })
        notes.push(`Home › Trending card › Back (${how}): page ${before.y} then ${after.y}, carousel ${before.x} then ${after.x}, the card shown ${after.cardShown}`)
        if (!after.ok) problems.push(`Back (${how}) from a Trending post did not return Home to the same place with the carousel at the same card`)
        await step(page, vp, 'BK', `home-back-${how}`)
        return true
      }
      const trending = await homeBack('in-app')
      if (trending) await homeBack('system')
      else notes.push('Home shows no Trending carousel (fewer than two popular posts): the Trending part is not applicable')
      // Discover › a category (v8.3: Discover is the categories) › New › a post › Back: the category's page on New, at
      // the same place; Back again: Discover, at the address it was left.
      await page.goto(appUrl('/app/discover'))
      const interest = page.locator('main a[href^="/app/topics/"]').first()
      const discoverAt = here(page)
      if (!(await visible(interest, TIMEOUT))) problems.push('Discover shows no category to open')
      else {
        await interest.click()
        await page.waitForURL(/\/app\/topics\//, { timeout: TIMEOUT })
        const tabs = page.getByTestId('v8-interest-tabs')
        const tiles = page.locator('main a[href^="/app/post/"]')
        if (!(await visible(tabs, TIMEOUT)) || !(await visible(tiles, TIMEOUT))) notes.push('the category has no posts yet: its Back part is not applicable')
        else {
          await tabs.getByRole('tab', { name: 'New' }).click()
          await page.waitForURL(/[?&]sort=new/, { timeout: TIMEOUT })
          const segment = here(page)
          const n = await tiles.count()
          const tile = tiles.nth(Math.min(n - 1, 3))
          await tile.evaluate((el) => el.scrollIntoView({ block: 'center' }))
          await sleep(500)
          const y0 = await page.evaluate(() => Math.round(window.scrollY))
          await tile.click()
          await page.waitForURL(/\/app\/post\//, { timeout: TIMEOUT })
          await backButton(page).click()
          await page.waitForURL((u) => new URL(u).pathname + new URL(u).search === segment, { timeout: TIMEOUT })
          const back = await settled(async () => {
            const r = await page.evaluate(() => ({ y: Math.round(window.scrollY), sel: document.querySelector('[data-testid="v8-interest-tab-new"]')?.getAttribute('aria-selected') === 'true' }))
            return { ...r, ok: Math.abs(r.y - y0) <= 2 && r.sel }
          })
          notes.push(`category ${segment} › post › Back: ${here(page)}, New chosen ${back.sel}, page ${y0} then ${back.y}`)
          if (!back.ok) problems.push('Back from a post did not return to the category’s page on the same tab at the same place')
          await step(page, vp, 'BK', 'interest-back')
          await backButton(page).click()
          await page.waitForURL((u) => new URL(u).pathname === '/app/discover', { timeout: TIMEOUT })
          notes.push(`Back again: ${here(page)}`)
          if (here(page) !== discoverAt) problems.push(`Back from the category’s page went to ${here(page)}, not Discover as it was left (${discoverAt})`)
        }
      }
      await openHome(page)
      return problems.length ? ['fail', problems.join('; ')] : true
    })

    // J5: My Interests: remove Football (Soccer), then Suggested posts on Home off.
    await journey('J5', vp, page, async (notes) => {
      await openHome(page)
      const before = (await homeRows(page)).filter((r) => r.suggestion && /Football \(Soccer\)/.test(r.label || '')).length
      await page.goto(appUrl('/app/interests'))
      await page.getByTestId('my-interests').waitFor()
      await page.getByRole('button', { name: 'Remove Football (Soccer)' }).click()
      await saveInterests(page)
      await openHome(page)
      const rowsAfter = await homeRows(page)
      const footballAfter = rowsAfter.filter((r) => r.suggestion && /Football \(Soccer\)/.test(r.label || '')).length
      await step(page, vp, 'J5', 'football-removed')
      await page.goto(appUrl('/app/interests'))
      const sw = page.getByRole('switch', { name: 'Suggested posts on Home' })
      await sw.waitFor()
      const wasOn = (await sw.getAttribute('aria-checked')) === 'true'
      if (wasOn) await sw.click()
      await saveInterests(page)
      await openHome(page)
      const none = (await homeRows(page)).filter((r) => r.suggestion).length
      await step(page, vp, 'J5', 'suggestions-off')
      // Put the member back as seeded: Football (Soccer) and suggestions on.
      await page.goto(appUrl('/app/interests'))
      await page.getByLabel('Search interests').fill('Football')
      await page.getByTestId('interests-results').getByRole('button', { name: /^Football \(Soccer\)/ }).click()
      await page.getByRole('switch', { name: 'Suggested posts on Home' }).click()
      await saveInterests(page)
      notes.push(`Football suggestions before ${before}, after removing Football (Soccer) ${footballAfter}; with Suggested posts on Home off ${none} suggestions; restored`)
      if (before === 0) return ['fail', 'no Football (Soccer) suggestion on Home to begin with']
      return footballAfter === 0 && wasOn && none === 0
    })

    // Discover (m03, d03) and J1.
    await journey('J1', vp, page, async (notes) => {
      await page.goto(appUrl('/app/discover'))
      await page.getByTestId('discover13').waitFor()
      // SP-PRODUCT-007 (Porcelain): the grid first; Topics is an always-visible tab, which Back returns to.
      const signature = await signatureDiscover(page)
      const v8Discover = signature && (await designV3(page))
      if (signature) {
        // v8.3 (design_v3): Discover is the interests grid itself; Porcelain opens on the posts grid.
        await (v8Discover ? page.getByTestId('topics-grid').getByTestId('topic-tile') : page.getByTestId('discover-grid').getByTestId('mosaic-tile')).first().waitFor().catch(() => {})
        await sleep(800)
        await screen(page, vp, 'discover')
        await openDiscoverTopics(page)
      } else {
        await page.getByTestId('topic-tile').first().waitFor()
        await page.getByTestId('popular-preview').first().waitFor().catch(() => {})
        await sleep(800)
        await screen(page, vp, 'discover')
      }
      const row = signature ? page.getByTestId('topics-grid') : page.getByRole('group', { name: 'Explore Topics' })
      const tile = row.getByRole('link', { name: /^Sports\b/ })
      await tile.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }))
      await sleep(500)
      const y0 = await page.evaluate(() => window.scrollY)
      // The topics grid does not scroll sideways (0 then 0); the classic Explore Topics row does.
      const x0 = await row.evaluate((el) => el.scrollLeft)
      await tile.click()
      await page.waitForURL(/\/app\/topics\/int\.sports$/)
      await step(page, vp, 'J1', 'sports')
      await page.getByRole('link', { name: 'Football (Soccer)', exact: true }).first().click()
      await page.waitForURL(/\/app\/topics\/int\.sports\/top\.football$/)
      // v8 (design_v3): a topic's posts are the colour grid's tiles (each names its creator); otherwise the post cards.
      const v8Topic = (await designV3(page)) && (await page.getByTestId('v8-interest-grid').waitFor({ timeout: TIMEOUT }).then(() => true, () => false))
      const posts = await visible(page.locator(v8Topic ? '[data-testid="v8-interest-grid"] a[data-testid="mosaic-tile"]' : 'article[data-testid="post"]').filter({ hasText: 'Kofi' }))
      // Diagnostics only: with design_v3 on and no v8 grid, what the topic page shows instead.
      const topicState = !v8Topic && (await designV3(page))
        ? await page.evaluate(() => {
          const q = (sel) => document.querySelector(sel)
          const note = q('[data-testid="topic-page"] [data-testid="error-note"]')
          return `; no v8 grid: hero ${!!q('[data-testid="v8-topic-hero"]')}, tiles ${document.querySelectorAll('[data-testid="topic-page"] [data-testid="mosaic-tile"]').length}, empty card ${!!q('[data-testid="topic-empty"]')}, loading ${!!q('[data-testid="v8-grid-skeleton"]')}, error ${note ? note.getAttribute('data-error-code') || 'shown' : 'none'}, page "${(q('main')?.innerText || '').replace(/\s+/g, ' ').slice(0, 60)}"`
        }).catch(() => '; no v8 grid (page unreadable)')
        : ''
      await step(page, vp, 'J1', 'football')
      await backButton(page).click()
      await page.waitForURL(/\/app\/topics\/int\.sports$/)
      await backButton(page).click()
      // Porcelain: Back returns to Discover on the Topics tab (the tab is in the address); v8.3: to Discover, the interests.
      await page.waitForURL(signature && !v8Discover ? /\/app\/discover\?tab=topics$/ : /\/app\/discover$/)
      let y1 = -1
      let x1 = -1
      const rowBack = () => (signature ? page.getByTestId('topics-grid') : page.getByRole('group', { name: 'Explore Topics' }))
      for (let i = 0; i < 12; i++) {
        y1 = await page.evaluate(() => window.scrollY)
        x1 = await rowBack().evaluate((el) => el.scrollLeft).catch(() => -1)
        if (near(y1, y0) && near(x1, x0)) break
        await sleep(250)
      }
      // v8.1 (design_v3): no tabs; the interests are shown again (v8.3: Discover itself).
      const tabbed = signature && (await page.getByTestId('discover-tab-topics').count()) > 0
      const topicsOn = !signature ? true : tabbed ? (await page.getByTestId('discover-tab-topics').getAttribute('aria-selected')) === 'true' : await page.getByTestId('discover-panel-topics').isVisible()
      const panel = signature ? `; ${tabbed ? 'Topics tab chosen' : 'All interests shown'} after Back ${topicsOn}` : ''
      notes.push(`Football (Soccer) lists Kofi's posts ${posts}${v8Topic ? ' (v8 grid)' : ''}${topicState}; page scroll ${y0} then ${y1}, topic row ${x0} then ${x1}${panel}`)
      return posts && near(y1, y0) && near(x1, x0) && topicsOn
    })

    // J2: search "foot", open Kofi, Back.
    await journey('J2', vp, page, async (notes) => {
      await page.goto(appUrl('/app/discover'))
      // SP-PRODUCT-006A (Signature): search is in place on Discover, the address following the field (?q=, replaced).
      const signature = await signatureDiscover(page)
      const field = signature ? page.getByTestId('discover-search-field') : page.getByLabel('Search Splitpost')
      const results = signature ? /\/app\/discover\?q=foot$/ : /\/app\/discover\/search\?q=foot$/
      if (!signature) {
        await page.getByTestId('discover-search-open').click()
        await page.waitForURL(/\/app\/discover\/search/)
      }
      await field.fill('foot')
      await page.waitForURL(results)
      const creator = page.getByRole('link', { name: new RegExp(KOFI.name) }).first()
      await creator.waitFor()
      const topic = await visible(page.getByRole('link', { name: /Football \(Soccer\)/ }))
      await step(page, vp, 'J2', 'results')
      // SP-PRODUCT-007 (poster backfill): a visitor's browser never asks for, or adds, another member's posters, however
      // long it stays on their profile (the owner's own profile waits about 4 seconds before it asks).
      // Read from the page's own resource timing (addresses only, nothing the requests carry).
      await page.evaluate(() => (performance.setResourceTimingBufferSize(2000), performance.clearResourceTimings()))
      await creator.click()
      await page.waitForURL(new RegExp(`/app/u/${KOFI.username}$`))
      await page.getByRole('heading', { name: KOFI.name }).first().waitFor()
      await sleep(5000)
      const backfill = await backfillRequests(page)
      await backButton(page).click()
      await page.waitForURL(results)
      const value = await field.inputValue()
      const still = await visible(page.getByRole('link', { name: new RegExp(KOFI.name) }), 1500)
      notes.push(`results: Kofi, Football (Soccer) topic ${topic}; after Back the query "${value}", results shown at once ${still}`)
      notes.push(`poster backfill requests during 5 s on Kofi's profile (a visitor): ${backfill.lists + backfill.posters}`)
      return value === 'foot' && still && topic && backfill.lists + backfill.posters === 0
    })

    // SP-PRODUCT-007 (posters for existing videos, 20270130700000): evidence at 390 px, light and dark. Discover, the
    // Discover video filter, a search, and the profile of the creator of the first video in Discover: how many video tiles
    // show their poster and how many the branded placeholder, each with its length badge, and no <video> in any grid.
    // Screenshots only: nothing is played or opened beyond the creator's profile.
    if (vp === 'mobile') {
      await journey('POSTERS', vp, page, async (notes) => {
        const tally = async () => page.locator('[data-testid="mosaic-tile"][data-kind="video"], [data-testid="grid-tile"][data-kind="video"]').evaluateAll((els) => ({
          videos: els.length,
          // A poster is an image in the tile; the profile grid keeps its placeholder under the image, so count images.
          posters: els.filter((e) => e.querySelector('[data-testid="mosaic-poster"], [data-testid="video-thumb-poster"]')).length,
          placeholders: els.filter((e) => !e.querySelector('[data-testid="mosaic-poster"], [data-testid="video-thumb-poster"]')).length,
          badges: els.filter((e) => e.querySelector('[data-testid="mosaic-video-badge"], [data-testid="mosaic-video-length"]') || /\d:\d\d/.test(e.textContent || '')).length,
        }))
        const both = async (name, settle) => {
          const out = {}
          for (const scheme of ['light', 'dark']) {
            await page.emulateMedia({ colorScheme: scheme })
            await page.reload()
            await settle()
            await sleep(1500)
            const first = page.locator('[data-testid="mosaic-tile"][data-kind="video"], [data-testid="grid-tile"][data-kind="video"]').first()
            await first.scrollIntoViewIfNeeded().catch(() => {})
            await sleep(800)
            await step(page, vp, 'POSTERS', `${name}-${scheme}`)
            out[scheme] = await tally()
          }
          await page.emulateMedia({ colorScheme: 'light' })
          const gridVideos = await page.locator('main video').count()
          notes.push(`${name}: ${out.light.videos} video tiles, ${out.light.posters} with a poster, ${out.light.placeholders} placeholders, ${out.light.badges} length badges (dark: ${out.dark.posters} posters of ${out.dark.videos}); <video> in the page ${gridVideos}`)
          return { ...out.light, gridVideos }
        }
        const gridReady = () => page.getByTestId('discover-grid').getByTestId('mosaic-tile').first().waitFor().catch(() => {})
        // v8.3 (design_v3): the posts grid is Discover's posts screen (?tab=posts; Porcelain's Posts tab, the same address);
        // ?kind=video opens it filtered.
        await page.goto(appUrl('/app/discover?tab=posts'))
        const discover = await both('discover', gridReady)
        await page.goto(appUrl('/app/discover?kind=video'))
        const filtered = await both('discover-videos', gridReady)
        await page.goto(appUrl('/app/discover?q=foot'))
        const search = await both('search', gridReady)
        // The creator of the first video in Discover: open its post, then the author's profile.
        let profile = { videos: 0, posters: 0, placeholders: 0, badges: 0, gridVideos: 0 }
        await page.goto(appUrl('/app/discover?kind=video'))
        await gridReady()
        const tile = page.getByTestId('discover-grid').locator('[data-testid="mosaic-tile"][data-kind="video"]').first()
        if (await visible(tile, 5000)) {
          await tile.locator('a').first().click().catch(() => tile.click())
          const { post } = await openedPost(page)
          const author = await post.locator('a[href^="/app/u/"]').first().getAttribute('href').catch(() => null)
          if (author) {
            await page.goto(appUrl(author))
            profile = await both('profile', () => page.locator('main [data-testid="grid-tile"]').first().waitFor().catch(() => {}))
          } else notes.push('no creator link on the first video post')
        } else notes.push('no video in Discover')
        const all = [discover, filtered, search, profile]
        const videos = all.reduce((s, x) => s + x.videos, 0)
        const placeholders = all.reduce((s, x) => s + x.placeholders, 0)
        // Discover's grids never hold a <video> (the profile grid may draw a posterless video's first frame, noted above).
        const noVideoEls = [discover, filtered, search].every((x) => x.gridVideos === 0)
        if (!noVideoEls) return false
        if (videos === 0) return ['skip', 'no video tiles on Discover, search or the profile']
        if (placeholders > 0) return ['review', `${placeholders} of ${videos} video tiles still show the placeholder (posters not yet added for those videos)`]
        return true
      })
    }

    // Profile (m04, d04), J3 and J10.
    await journey('J3', vp, page, async (notes) => {
      // SP-PRODUCT-007 (poster backfill): on the owner's own profile the app asks once, after it settles, for at most
      // three posterless videos and adds at most three posters (the owner's own; the server accepts each once).
      await page.goto(appUrl('/app/profile'))
      await page.evaluate(() => performance.setResourceTimingBufferSize(2000))
      await page.getByTestId('profile-edit').waitFor()
      await sleep(5000)
      const { lists, posters } = await backfillRequests(page)
      notes.push(`poster backfill on the owner's own profile: ${lists} list request(s), ${posters} poster upload(s)`)
      const backfillOk = lists <= 1 && posters <= 3
      await page.evaluate(() => window.scrollTo(0, 0))
      await screen(page, vp, 'profile')
      const { link } = await profilePostLink(page)
      await link.evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await sleep(400)
      const y0 = await page.evaluate(() => window.scrollY)
      await link.click()
      await page.waitForURL(/\/app\/post\/[0-9a-f-]+$/)
      await step(page, vp, 'J3', 'post')
      await backButton(page).click()
      await page.waitForURL(/\/app\/profile(\?.*)?$/)
      let y1 = -1
      for (let i = 0; i < 12; i++) {
        y1 = await page.evaluate(() => window.scrollY)
        if (near(y1, y0, 12)) break
        await sleep(250)
      }
      notes.push(`back on ${here(page)}; scroll ${y0} then ${y1}`)
      return near(y1, y0, 12) && backfillOk
    })
    await journey('J10', vp, page, async (notes) => {
      await page.goto(appUrl('/app/profile'))
      // profile_grid: the profile shows tiles, so the eye is on the post's own page.
      const own = await profilePostLink(page)
      if (own.grid) {
        await own.link.click()
        await page.waitForURL(/\/app\/post\/[0-9a-f-]+$/)
      }
      const eye = page.locator('main [data-testid="post-views"]:visible').first()
      await eye.waitFor()
      const number = /\d/.test(flat(await eye.innerText()))
      await eye.click()
      // The prototype: a sheet that explains the public number, then Open Insights.
      const sheet = page.getByTestId('views-sheet')
      const explained = await visible(sheet)
      const words = explained ? flat(await sheet.getByTestId('views-explained').innerText()) : ''
      if (explained) await step(page, vp, 'J10', 'sheet')
      let insights = false
      if (explained) {
        await sheet.getByRole('link', { name: 'Open Insights' }).or(sheet.getByRole('button', { name: 'Open Insights' })).first().click()
        insights = await page.waitForURL(/\/app\/post\/[0-9a-f-]+\/insights$/).then(() => page.getByTestId('post-insights').waitFor()).then(() => true, () => false)
      }
      notes.push(`eye ${number ? 'with a number' : 'without a number (under 5 viewers)'}: the sheet explains "${words.slice(0, 120) || 'not shown'}"; Open Insights opens Post insights ${insights}`)
      return explained && /counts each member once/.test(words) && /never shows who viewed/.test(words) && insights
    })

    // FA-01 to FA-04 (founder acceptance, Dec 10), on the established member's own pages.
    await journey('FA', vp, page, async (notes) => {
      // FA-04: the header has the brand, then Insights, Help Shape Splitpost and Settings; no Create.
      await page.goto(appUrl('/app/profile'))
      await page.getByTestId('profile-edit').waitFor()
      const header = page.getByTestId('member-header')
      // Help Shape Splitpost appears once the feedback access read returns, which can be after the profile has
      // loaded: wait for it (as for every other read here) before reading the header; still a fail if it never comes.
      // SP-PRODUCT-006A (Signature, design_v2 on): the header keeps the brand, the Connection Points control and the bell;
      // Creator Insights is an owner action on the Profile and Settings and Help Shape Splitpost are in its menu.
      const signature = (await header.locator('[data-testid="header-actions"][data-design="signature"]').count()) > 0
      // Premium redesign (design_v3): the header is checked by V3 on Home (Insights, Settings and the bell at the top on
      // phones too); here, that Insights and Settings are also on the Profile (its Insights action and menu) and nothing
      // else moved into the header.
      const v3Header = (await header.locator('[data-testid="header-actions"][data-design="v3"]').count()) > 0
      let headerOk
      if (v3Header) {
        const hrefs = await header.getByRole('link').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().width > 0).map((e) => e.getAttribute('href')))
        const moved = ['/app/feedback', '/app/messages', '/app/saved', '/app/discover', '/app/discover/search'].filter((x) => hrefs.includes(x))
        // v8 Profile (bucket profile-create, Dec 25; the approved prototype's own profile): no owner menu and no Insights
        // button on the Profile; Creator Insights is the Profile page's header action (the chart, /app/insights) and
        // Settings is the Profile's own Settings row. Before v8: the Insights action and the Profile menu's Settings.
        const v8Profile = (await page.locator('[data-testid="profile-header"][data-design="v8"]').count()) > 0
        let insights
        let settings
        if (v8Profile) {
          const chart = header.getByTestId('header-insights')
          insights = (await chart.isVisible()) && (await chart.getAttribute('href')) === '/app/insights'
          const row = page.getByTestId('v8-profile-settings')
          await row.waitFor({ timeout: TIMEOUT }).catch(() => {})
          settings = (await row.isVisible()) && (await row.getAttribute('href')) === '/app/settings'
        } else {
          insights = (await page.getByTestId('profile-insights').getAttribute('href')) === '/app/insights'
          await page.getByTestId('profile-owner-menu').click()
          const settingsLink = page.getByTestId('profile-menu-settings')
          settings = (await settingsLink.isVisible()) && (await settingsLink.getAttribute('href')) === '/app/settings'
          await page.keyboard.press('Escape')
        }
        const fits = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
        const atTop = hrefs.includes('/app/insights') && hrefs.includes('/app/settings')
        headerOk = moved.length === 0 && insights && settings && fits && atTop
        notes.push(`premium header (design_v3, checked on Home by V3): links ${hrefs.join(', ')}; Insights and Settings at the top ${atTop}; nothing moved in ${moved.length === 0}; Creator Insights on the Profile${v8Profile ? ' (v8: its header chart)' : ''} ${insights}; Settings ${v8Profile ? 'as the Profile’s Settings row (v8)' : 'in the Profile menu'} ${settings}; no sideways scroll ${fits}`)
      } else if (signature) {
        const hrefs = await header.getByRole('link').evaluateAll((els) => els.map((e) => e.getAttribute('href')))
        // Header Option A (Dec 23 second review, superseding section 2): Activity, Insights and Settings, in that order after
        // the points; no Search on the header (it stays in Discover); Help Shape Splitpost, Messages and Saved stay out
        // of the header (Saved stays in the Profile).
        const moved = ['/app/feedback', '/app/messages', '/app/saved', '/app/discover', '/app/discover/search'].filter((h) => hrefs.includes(h))
        const actions = await header.locator('[data-testid="header-actions"] a, [data-testid="header-actions"] button').evaluateAll((els) => els.map((e) => ({ id: e.getAttribute('data-testid') || '', href: e.getAttribute('href') || '', w: Math.round(e.getBoundingClientRect().width), h: Math.round(e.getBoundingClientRect().height) })))
        const order = JSON.stringify(actions.map((a) => a.id)) === JSON.stringify(['header-activity', 'header-insights', 'header-settings']) && /^\/app\/activity/.test(actions[0].href) && actions[1].href === '/app/insights' && actions[2].href === '/app/settings' && (await header.getByTestId('header-search').count()) === 0
        const targets = actions.every((a) => a.w >= 44 && a.h >= 44)
        const fits = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
        const brand = (await header.getByTestId('member-brand').count()) === 1
        // SP-PRODUCT-007 Porcelain: the official badge alone (no visible wordmark), and a thin bar, never a ring, under
        // the Connection Points balance when the balance shows.
        const badge = brand && (await header.locator('[data-testid="member-brand"] img').isVisible())
        const noWordmark = brand && !(await header.locator('[data-testid="member-brand"] span').isVisible())
        const pointsShown = (await header.getByTestId('header-points').count()) === 1
        const bar = !pointsShown || ((await header.getByTestId('header-points-bar').count()) === 1 && (await header.getByTestId('header-ring').count()) === 0)
        const bell = hrefs.some((h) => /^\/app\/activity/.test(h || ''))
        // SP-PRODUCT-007 Cobalt (Dec 23, final): the header is brand blue (#2448AB) with white type and icons, the badge
        // in a fine white ring, no "+N today" (My Split keeps it), and on phones a 4-5px rounded bar 32-34% of the screen
        // wide, mint on a translucent white track; white text on the band at AA.
        const cobalt = await header.evaluate((h) => {
          const cs = (n) => getComputedStyle(n)
          const rgb = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return null; const [r, g, b] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [r, g, b] }
          const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
          const ratio = (x, y) => { if (!x || !y) return 0; const [l1, l2] = [lum(x), lum(y)].sort((p, q) => q - p); return (l1 + 0.05) / (l2 + 0.05) }
          const bg = cs(h).backgroundColor
          const icons = [...h.querySelectorAll('[data-testid="header-actions"] svg')].map((n) => cs(n).color)
          const points = h.querySelector('[data-testid="header-points"]')
          const balance = h.querySelector('[data-testid="header-points-balance"]')
          const barEl = h.querySelector('[data-testid="header-points-bar"]')
          const fill = barEl && barEl.firstElementChild
          const logo = h.querySelector('[data-testid="member-brand"] img')
          const mobile = window.innerWidth < 700
          const share = barEl ? barEl.getBoundingClientRect().width / window.innerWidth : 0
          const barH = barEl ? barEl.getBoundingClientRect().height : 0
          return {
            bg,
            icons: icons.length === 3 && icons.every((c) => c === 'rgb(255, 255, 255)'),
            noToday: !points || (!/today/i.test(points.textContent) && !h.querySelector('[data-testid="header-points-today"]')),
            balanceRatio: balance ? Math.round(ratio(rgb(cs(balance).color), rgb(bg)) * 10) / 10 : null,
            share: Math.round(share * 1000) / 10,
            barH,
            barOk: !barEl || ((!mobile || (share >= 0.32 && share <= 0.34)) && barH >= 4 && barH <= 5 && parseFloat(cs(barEl).borderTopLeftRadius) >= 2 && cs(fill).backgroundColor === 'rgb(168, 217, 207)' && /^rgba\(255, 255, 255, 0\.[0-9]+\)$/.test(cs(barEl).backgroundColor)),
            ring: !!logo && /rgb\(255, 255, 255\)/.test(cs(logo).boxShadow),
          }
        })
        const cobaltOk = cobalt.bg === 'rgb(36, 72, 171)' && cobalt.icons && cobalt.noToday && (cobalt.balanceRatio === null || cobalt.balanceRatio >= 4.5) && cobalt.barOk && cobalt.ring
        notes.push(`Cobalt header: background ${cobalt.bg}, white icons ${cobalt.icons}, logo white ring ${cobalt.ring}, no "+N today" ${cobalt.noToday}, balance contrast ${cobalt.balanceRatio}:1, bar ${cobalt.share}% of the screen wide and ${cobalt.barH}px tall (mint on translucent white ${cobalt.barOk})`)
        const insights = (await page.getByTestId('profile-insights').getAttribute('href')) === '/app/insights'
        await page.getByTestId('profile-owner-menu').click()
        const settingsLink = page.getByTestId('profile-menu-settings')
        const settings = (await settingsLink.isVisible()) && (await settingsLink.getAttribute('href')) === '/app/settings'
        await page.keyboard.press('Escape')
        headerOk = moved.length === 0 && brand && badge && noWordmark && bar && cobaltOk && bell && order && targets && fits && insights && settings
        notes.push(`Porcelain header: badge ${badge}, no wordmark ${noWordmark}, bar not ring ${bar} (points shown ${pointsShown}). Activity, Insights, Settings in order and no Search ${order} (${actions.map((a) => `${a.id || a.href} ${a.w}x${a.h}`).join(', ')}), 44px targets ${targets}, no sideways scroll ${fits}. Header links ${hrefs.join(', ')}; feedback, messages, Saved and Search out of the header ${moved.length === 0}; Creator Insights on the Profile ${insights}; Settings in the Profile menu ${settings}`)
        // Activity (Dec 23 second review, the approved mockup): the app header stays the first row (badge, points, bell);
        // row two is Back, the full Activity title and Mark all as read (white on the cobalt band since Cobalt, Dec 23 final);
        // the filters follow. Back and the action
        // are readable on the band (3:1 for the icon, 4.5:1 for the enabled action's text), the title is not cut off, and
        // nothing overlaps.
        await page.goto(appUrl('/app/activity'))
        const actBand = page.getByTestId('activity-band')
        const hasBand = await actBand.waitFor({ timeout: TIMEOUT }).then(() => true, () => false)
        let activityOk = false
        if (hasBand) {
          await page.getByTestId('activity-filter').waitFor({ timeout: TIMEOUT }).catch(() => {})
          const a = await page.evaluate(() => {
            const rgb = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return null; const [r, g, b] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [r, g, b] }
            const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
            const ratio = (x, y) => { if (!x || !y) return 0; const [l1, l2] = [lum(x), lum(y)].sort((p, q) => q - p); return (l1 + 0.05) / (l2 + 0.05) }
            const q = (id) => document.querySelector(`[data-testid="${id}"]`)
            const band = q('activity-band'), back = q('activity-back'), title = q('activity-title'), mark = q('activity-mark-all'), filters = q('activity-filter')
            const bg = rgb(getComputedStyle(band).backgroundColor)
            const r = (n) => n.getBoundingClientRect()
            const overlap = (x, y) => { const p = r(x), o = r(y); return !(p.right <= o.left || o.right <= p.left || p.bottom <= o.top || o.bottom <= p.top) }
            const header = document.querySelector('[data-testid="member-header"]')
            const brand = header.querySelector('[data-testid="member-brand"]')
            return {
              backRatio: Math.round(ratio(rgb(getComputedStyle(back).color), bg) * 10) / 10,
              markRatio: Math.round(ratio(rgb(getComputedStyle(mark).color), bg) * 10) / 10,
              markEnabled: !mark.disabled,
              title: title.textContent.trim(),
              titleWhole: title.scrollWidth <= title.clientWidth + 1,
              rowOrder: [...q('activity-title-row').children].map((n) => n.getAttribute('data-testid')).join(','),
              noOverlap: !overlap(back, title) && !overlap(title, mark) && !overlap(back, mark),
              filtersBelow: r(filters).top >= r(title).bottom,
              targets: r(back).width >= 44 && r(back).height >= 44 && r(mark).height >= 44,
              brandShown: !!brand && brand.getBoundingClientRect().width > 0,
              bellInHeader: !!header.querySelector('[data-testid="header-activity"]'),
              fits: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
            }
          })
          await step(page, vp, 'FA', 'activity')
          activityOk = a.title === 'Activity' && a.titleWhole && a.rowOrder === 'activity-back,activity-title,activity-mark-all' && a.backRatio >= 3 && (!a.markEnabled || a.markRatio >= 4.5) && a.noOverlap && a.filtersBelow && a.targets && a.brandShown && a.bellInHeader && a.fits
          notes.push(`Activity: header keeps badge ${a.brandShown} and bell ${a.bellInHeader}; row ${a.rowOrder}; title "${a.title}" whole ${a.titleWhole}; Back contrast ${a.backRatio}:1; Mark all as read contrast ${a.markRatio}:1 (enabled ${a.markEnabled}); no overlap ${a.noOverlap}; filters below ${a.filtersBelow}; 44px targets ${a.targets}; no sideways scroll ${a.fits}`)
        } else {
          notes.push('Activity: the Porcelain Activity band did not show (activity_feed or design_v2 off on Staging)')
        }
        headerOk = headerOk && activityOk
        await page.goto(appUrl('/app/profile'))
        await page.getByTestId('profile-edit').waitFor()
      } else {
        await header.getByTestId('header-feedback').waitFor({ timeout: TIMEOUT }).catch(() => {})
        const labels = await header.getByRole('link').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))
        const sizes = await header.locator('[data-testid="header-actions"] a').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)))
        headerOk = JSON.stringify(labels) === JSON.stringify(['Splitpost home', 'Insights', 'Help Shape Splitpost', 'Settings']) && sizes.every((w) => w === 40)
        notes.push(`header ${labels.join(', ')}; icon boxes ${sizes.join('/')} px`)
      }
      // FA-01: no owner panel, no Add profile picture; Saved posts in the owner menu beside Edit profile; tabs kept.
      const panel = await page.getByText('Only you can see this', { exact: true }).count()
      const addPicture = await page.getByTestId('profile-add-picture').count()
      const camera = await page.getByTestId('profile-picture-camera').count()
      // The tabs appear once the reposts list has loaded: wait for them before counting.
      await visible(page.getByTestId('profile-tabs'), TIMEOUT)
      // design_v3 (founder, Dec 24): exactly Posts, Reactions (where profile_reactions lists them) and Saved; no Reposts.
      const tabNames = (await page.getByTestId('profile-tabs').getByRole('tab').allInnerTexts()).map((t) => t.trim()).join('|')
      const tabs = v3Header
        ? tabNames === 'Posts|Reactions|Saved' || tabNames === 'Posts|Saved'
        : (await page.getByRole('tab', { name: 'Posts' }).count()) > 0 && (await page.getByRole('tab', { name: 'Reposts' }).count()) > 0
      let savedOk
      if (signature || v3Header) {
        // Signature (and design_v3 on top of it): Saved is an owner-only tab beside Posts and Reactions (and Reposts,
        // Signature only).
        savedOk = (await page.getByRole('tab', { name: /Saved/ }).count()) === 1
        await step(page, vp, 'FA', 'profile-menu')
      } else {
        await page.getByRole('button', { name: 'More options for your profile' }).click()
        const saved = page.getByTestId('profile-owner-saved')
        savedOk = (await saved.isVisible()) && (await saved.getAttribute('href')) === '/app/saved'
        await step(page, vp, 'FA', 'profile-menu')
        await page.keyboard.press('Escape')
      }
      const profileOk = panel === 0 && addPicture === 0 && camera === 1 && tabs && savedOk
      notes.push(`profile: owner panel ${panel}, Add profile picture ${addPicture}, picture camera ${camera}, ${v3Header ? `tabs ${tabNames} (Posts, Reactions, Saved)` : 'Posts and Reposts'} ${tabs}, Saved ${signature || v3Header ? 'tab' : 'posts in the menu'} ${savedOk}`)
      // FA-02 and FA-03: Discover previews all one size; rows without a visible scrollbar; the page never wider than the screen.
      await page.goto(appUrl('/app/discover'))
      await page.getByTestId('discover13').waitFor().catch(() => {})
      // v8.3 (design_v3): Discover is the interests; its posts grid and the Creators you may like row are the posts screen.
      const v8D = await designV3(page)
      if (v8D) await page.goto(appUrl('/app/discover?tab=posts'))
      // SP-PRODUCT-006A (Signature): Discover is the approved masonry grid, whose tiles are not all one size by design, so
      // FA-02 "previews all one size" does not apply: the grid has its posts instead. SP-PRODUCT-007 (Porcelain): Discover
      // has no sideways rows any more (Topics and Creators are tabs), so FA-03 is checked on what is there: the tab list
      // and the chip rows show no scrollbar, and the keyboard moves between the tabs (the arrow keys, replacing the entry).
      const signatureD = await signatureDiscover(page)
      let cards = []
      let sameSize
      if (signatureD) {
        await page.getByTestId('discover-grid').getByTestId('mosaic-tile').first().waitFor()
        await sleep(800)
        const tiles = await page.getByTestId('discover-grid').getByTestId('mosaic-tile').count()
        // SP-PRODUCT-007 (thumbnails): every video tile shows its poster or the branded placeholder, never an empty tile,
        // and no grid tile holds a <video> element (nothing is downloaded to make a thumbnail).
        const vids = await page.getByTestId('discover-grid').locator('[data-testid="mosaic-tile"][data-kind="video"]').evaluateAll((els) =>
          els.map((e) => !!e.querySelector('[data-testid="mosaic-poster"], [data-testid="mosaic-video-neutral"], [data-testid="v8-tile-picture"], [data-testid="v8-video-neutral"]')))
        const gridVideos = await page.getByTestId('discover-grid').locator('video').count()
        const thumbsOk = vids.every(Boolean) && gridVideos === 0
        notes.push(`video tiles ${vids.length}, each with a poster or the branded placeholder ${vids.every(Boolean)}, <video> elements in the grid ${gridVideos}`)
        sameSize = tiles >= 1 && thumbsOk
        notes.push(`Porcelain Discover: FA-02 (previews all one size) does not apply to the approved masonry grid; ${tiles} mosaic tiles in the grid`)
      } else {
        await page.getByTestId('popular-preview').first().waitFor()
        await sleep(800)
        cards = await page.getByTestId('post-preview').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}` }))
        sameSize = cards.length > 0 && new Set(cards).size === 1
      }
      // v8.3 (design_v3): no tab list or views; the posts screen's sideways row (Creators you may like) and its groups.
      if (v8D) await page.getByTestId('discover-creators-row').waitFor().catch(() => {})
      const rows = v8D ? page.locator('[data-testid="discover-panel-posts"] [data-testid="discover-row"], [data-testid="discover-sheet"] [role="group"]') : signatureD ? page.locator('[data-testid="discover-tabs"], [data-testid="discover-sheet"] [role="group"]') : page.getByTestId('discover-row')
      // A scrollbar's height: the box less its inside and its borders (the Porcelain tab list has a bottom border).
      const bars = await rows.evaluateAll((els) => els.map((e) => { const c = getComputedStyle(e); return Math.round(e.offsetHeight - e.clientHeight - parseFloat(c.borderTopWidth) - parseFloat(c.borderBottomWidth)) }))
      const noBars = bars.length > 0 && bars.every((b) => b === 0)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      let moved
      if (signatureD && !v8D) {
        // The keyboard moves between the tabs: focus Posts, press the right arrow; Topics is chosen, focused, in the address.
        const entries = await page.evaluate(() => window.history.length)
        await page.getByTestId('discover-tab-posts').focus()
        await page.keyboard.press('ArrowRight')
        await page.waitForURL(/\/app\/discover\?(.*&)?tab=topics/).catch(() => {})
        await sleep(400)
        const chosen = (await page.getByTestId('discover-tab-topics').getAttribute('aria-selected')) === 'true'
        const focused = await page.getByTestId('discover-tab-topics').evaluate((el) => el === document.activeElement)
        const replaced = (await page.evaluate(() => window.history.length)) === entries
        moved = chosen && focused && replaced
        notes.push(`keyboard: Topics chosen ${chosen}, focused ${focused}, the entry replaced (no new history entry) ${replaced}`)
      } else {
        // The keyboard still moves a row: focus it, press the right arrow (v8.3: the posts screen's Creators you may like).
        const row = v8D ? page.getByTestId('discover-panel-posts').getByTestId('discover-row').first() : page.getByTestId('discover-row').nth(1)
        await row.focus()
        const before = await row.evaluate((e) => e.scrollLeft)
        await page.keyboard.press('ArrowRight')
        await sleep(400)
        moved = (await row.evaluate((e) => e.scrollLeft)) > before || (await row.evaluate((e) => e.scrollWidth <= e.clientWidth))
      }
      await step(page, vp, 'FA', 'discover')
      notes.push(`Discover previews ${signatureD ? 'not applicable (masonry grid)' : `${[...new Set(cards)].join(', ') || 'none'} (${cards.length})`}; scrollbar heights ${bars.join('/')}; page overflow ${overflow} px; keyboard moves ${signatureD && !v8D ? 'between the tabs' : 'a row'} ${moved}`)
      return headerOk && profileOk && sameSize && noBars && overflow <= 0 && moved
    })

    // J4: Profile › Settings › My Interests › Back (FA-04: Settings is in the header again).
    await journey('J4', vp, page, async () => {
      await page.goto(appUrl('/app/profile'))
      await page.getByTestId('profile-edit').waitFor()
      // Settings is on the header (design_v3 included, Dec 24); otherwise (Signature) it is in the Profile menu.
      if (await page.getByTestId('member-header').getByTestId('header-settings').isVisible().catch(() => false)) {
        await page.getByTestId('member-header').getByTestId('header-settings').click()
      } else {
        // SP-PRODUCT-006A (Signature): Settings is in the owner's Profile menu.
        await page.getByTestId('profile-owner-menu').click()
        await page.getByTestId('profile-menu-settings').click()
      }
      await page.waitForURL(/\/app\/settings$/)
      await page.getByTestId('settings-list').getByRole('link', { name: /My Interests/ }).click()
      await page.waitForURL(/\/app\/interests$/)
      await page.getByTestId('my-interests').waitFor()
      await step(page, vp, 'J4', 'my-interests')
      await backButton(page).click()
      await page.waitForURL(/\/app\/settings$/)
      return [here(page) === '/app/settings' ? 'pass' : 'fail', `Back from My Interests: ${here(page)}`]
    })

    // J6: a Health & wellness topic asks once, in plain words.
    await journey('J6', vp, page, async (notes) => {
      await page.goto(appUrl('/app/interests'))
      await page.getByTestId('my-interests').waitFor()
      const n0 = await selectedCount(page)
      const search = page.getByLabel('Search interests')
      const pick = async (label) => {
        await search.fill(label)
        await page.getByTestId('interests-results').getByRole('button', { name: new RegExp(`^${label.replace(/[&]/g, '\\$&')}`) }).first().click()
      }
      const sheet = page.getByTestId('interest-consent')
      await pick(WELLNESS[0])
      const asked = await visible(sheet, 5000)
      const words = asked ? flat(await sheet.innerText()) : ''
      const title = await visible(page.getByText('Use Health & wellness for your feed?'), 2000)
      await step(page, vp, 'J6', 'asked')
      if (asked) await sheet.getByRole('button', { name: 'Not now' }).click()
      const nNotNow = await selectedCount(page)
      await pick(WELLNESS[0])
      const again = await visible(sheet, 5000)
      if (again) await sheet.getByRole('button', { name: 'Yes, use it for my feed' }).click()
      const nYes = await selectedCount(page)
      await pick(WELLNESS[1])
      const third = await visible(sheet, 2500)
      const nSecond = await selectedCount(page)
      // Put the member back: the two topics removed.
      for (const w of WELLNESS) await page.getByRole('button', { name: `Remove ${w}` }).click().catch(() => {})
      await saveInterests(page)
      const plain = /sensitive interest/.test(words) && /only to pick posts for your feed/.test(words) && /never used for advertising/.test(words)
      notes.push(`asked ${asked} ("${title ? 'Use Health & wellness for your feed?' : 'no title'}", plain words ${plain}); Not now added nothing ${nNotNow === n0}; asked again until answered ${again}; Yes added it ${nYes === n0 + 1}; a second Health & wellness topic asked again ${third} (added ${nSecond === n0 + 2})`)
      return asked && title && plain && nNotNow === n0 && again && nYes === n0 + 1 && !third && nSecond === n0 + 2
    })

    // The composer (m05, d05) and J7.
    await journey('J7', vp, page, async (notes) => {
      // SP-PRODUCT-007 Quick Picks (founder amendment, Dec 23; composer_v2, design_v2 and live_camera on): a tap on Create
      // opens the Create a post sheet (Library, and Photo and Video as the app's photo and video status allow; never
      // Text) and nothing else: no camera, no picker. A camera tile then asks for the camera inside its own tap. This
      // browser has no camera (the fake camera runs only in the local journey, sp004b step 7), so staging shows the
      // fallback: Create's choices, explained, with Choose from library on screen, no text post, nothing opened by
      // itself. Phones only (the Create tab of the bar); with any of the three switches off, Create opens as before.
      let fallbackOk = true
      let fallbackSeen = null
      if (vp === 'mobile') {
        await page.goto(appUrl('/app'))
        await homeLoaded(page)
        let pickers = 0
        const onPicker = () => pickers++
        page.on('filechooser', onPicker)
        await page.getByTestId('member-bar').getByRole('link', { name: 'Create' }).click()
        const sheet = page.getByTestId('create-sheet')
        if (await visible(sheet, 8000)) {
          await sleep(600)
          // v8 (bucket profile-create): each colour tile names its pick in bold over a short line; Text is a "Text post" link.
          const v8Sheet = (await sheet.getByTestId('quick-picks-v8').count()) > 0
          const picks = v8Sheet
            ? (await sheet.locator('[data-testid^="quick-pick-"]').evaluateAll((els) => els.map((e) => (e.querySelector('b') || e).textContent || ''))).map(flat).map((t) => (t === 'Text post' ? 'Text' : t))
            : (await sheet.locator('[data-testid^="quick-pick-"]').allInnerTexts()).map(flat)
          if (v8Sheet) {
            const lines = (await sheet.locator('.v8c-tile small').allInnerTexts()).map(flat)
            notes.push(`v8 Create sheet: ${picks.join(', ')} (${lines.join(' / ')})`)
            if (lines.length !== picks.filter((t) => t !== 'Text').length || lines.some((l) => !/^(Photos, videos|Take one|Up to \d+ (min|s)|Up to \d+s|Record one)$/.test(l))) problems.push('a v8 Create tile is missing its short line')
          }
          // Founder decision B1 (Dec 23): Text is offered (last) only while visual_first is off; on, there is no Text.
          const vfSheet = appSwitches.visual_first === true
          const textOk = vfSheet ? !picks.includes('Text') && (await sheet.getByText(/text/i).count()) === 0 : picks[picks.length - 1] === 'Text'
          const sheetOk = picks[0] === 'Library' && textOk &&
            picks.every((t) => ['Library', 'Photo', 'Video', 'Text'].includes(t)) && (await page.getByTestId('live-camera').count()) === 0 && pickers === 0
          const tile = picks.includes('Photo') ? 'photo' : picks.includes('Video') ? 'video' : null
          let notice = 'no camera tile (photos and videos off for the camera)'
          let noticeOk = true
          if (tile) {
            await sheet.getByTestId(`quick-pick-${tile}`).click()
            const n = page.getByTestId('camera-notice')
            if (await visible(n, TIMEOUT)) {
              const problem = await n.getAttribute('data-problem')
              noticeOk = ['denied', 'no_camera'].includes(problem) && (await page.getByTestId('live-camera').count()) === 0 &&
                (await onScreen(page, page.getByTestId('camera-notice-library'))) && (await page.getByTestId('camera-notice-write').count()) === 0 &&
                (await page.getByText(/text post/i).count()) === 0 && pickers === 0
              notice = `${tile} with no camera: Create's choices, explained (${problem}), Choose from library on screen, no text post, no picker opened ${noticeOk}`
            } else {
              noticeOk = false
              notice = `${tile}: no explanation shown`
            }
          }
          fallbackOk = sheetOk && noticeOk
          fallbackSeen = `one tap on Create: the Create a post sheet offers ${picks.join(', ')}, ${vfSheet ? 'no Text' : 'Text last (visual first off)'}, nothing asked for or opened ${sheetOk}; ${notice}`
        } else {
          await page.locator('[data-testid="post-composer"]').first().waitFor({ timeout: TIMEOUT })
          fallbackOk = (await page.getByTestId('live-camera').count()) === 0
          fallbackSeen = `one tap on Create: no sheet and no camera asked for (composer_v2, design_v2 or live_camera off as the app reads them), no camera layer ${fallbackOk}`
        }
        page.off('filechooser', onPicker)
        notes.push(fallbackSeen)
      }
      const composer = await openComposer(page)
      const text = `Staging acceptance photo post ${vp} ${RUN} (test data, removed after each run)`
      // SP-PRODUCT-007 Quick Picks (Dec 23): Library, Photo and Video on Create (as photos and videos allow), each one
      // tap, no Text, with Publish on screen; a chosen photo opens the full-screen preview (header and navigation
      // hidden, Change and Publish on screen) and the header and navigation come back once it is published.
      const porcelain = composer.simple && (await page.getByTestId('create-modes').count()) > 0
      const porcelainSeen = []
      let porcelainOk = true
      if (porcelain) {
        // The camera and library choices follow the app's photo and video status, read after the form shows: wait for
        // that status (as the photo step below does) before reading what Create offers.
        await composer.accepts('video', TIMEOUT)
        const library = page.getByTestId('create-modes').getByTestId('quick-pick-library')
        await library.waitFor({ timeout: TIMEOUT }).catch(() => {})
        // v8 (bucket profile-create): each colour tile names its pick in bold over a short line ("Library" over "Photos,
        // videos"), and Text is a "Text post" link under the tiles (outside the group): the names are read from the bold
        // line, Text from that link, as on the Create sheet.
        const v8Modes = (await page.getByTestId('create-modes-v8').count()) > 0
        const offered = v8Modes
          ? [
              ...(await page.getByTestId('create-modes').locator('[data-testid^="quick-pick-"]').evaluateAll((els) => els.map((e) => (e.querySelector('b') || e).textContent || ''))).map(flat),
              ...((await page.getByTestId('create-modes-v8').getByTestId('quick-pick-text').count()) ? ['Text'] : []),
            ]
          : (await page.getByTestId('create-modes').getByRole('button').allInnerTexts()).map(flat)
        // Founder decision B1 (Dec 23): Text (last) only while visual_first is off.
        const vfCreate = appSwitches.visual_first === true
        const textRight = vfCreate ? !offered.includes('Text') : offered[offered.length - 1] === 'Text'
        const create = offered[0] === 'Library' && textRight && offered.every((t) => ['Library', 'Photo', 'Video', 'Text'].includes(t)) && (await onScreen(page, library)) && (await onScreen(page, composer.publish))
        porcelainSeen.push(`Create offers ${offered.join(', ')} (${vfCreate ? 'no Text' : 'Text, visual first off'}), Library and Publish on screen ${create}`)
        porcelainOk = porcelainOk && create
      }
      // design_v3 (founder, Dec 29 2026): while a post needs a photo or video, Create starts with that alone and the
      // caption comes with it, so it is written once the photo or video is in.
      const captionLater = (await composer.text.count()) === 0
      if (!captionLater) await composer.text.fill(text)
      // SP-PRODUCT-007: with visual_first on, Create has no text option and the server refuses a caption-only post, so
      // the caption alone cannot be published: Publish waits and says why. Founder decision B1 (Dec 23): with it off,
      // words alone post as before the release: no "needs a photo or video" line, Publish ready, and Text offered.
      const visualFirst = appSwitches.visual_first === true
      const hint = page.getByTestId('composer-needs-media')
      const needsMedia = (await visible(hint, visualFirst ? TIMEOUT : 3000))
      let vfOk = true
      if (!visualFirst) {
        const ready = !(await composer.publish.isDisabled())
        const textOffered = !porcelain || (await page.getByTestId('create-modes').getByTestId('quick-pick-text').count()) === 1
        vfOk = !needsMedia && ready && textOffered
        notes.push(`visual first off: no photo or video asked for ${!needsMedia}, Publish ready with words alone ${ready}${porcelain ? `, Text offered on Create ${textOffered}` : ''}`)
      } else {
        const said = needsMedia && flat(await hint.innerText()) === 'Add a photo or video to post. The caption is optional.'
        const waits = await composer.publish.isDisabled()
        const noText = (await page.getByRole('button', { name: /^Text$/ }).count()) === 0 && (await page.getByTestId('quick-pick-text').count()) === 0
        vfOk = said && waits && noText
        notes.push(`visual first ${visualFirst ? 'on' : 'off'}: no text option on Create ${noText}; the caption alone cannot be published (Publish waits ${waits}, says why ${said})`)
      }
      let photo = 'not offered (photos are off on staging)'
      let photoAbove = null
      let videoAbove = null
      const photosOn = composer.simple ? await composer.accepts('image', 5000) : await visible(page.getByRole('button', { name: 'Add photo' }), 5000)
      if (!photosOn && (needsMedia || visualFirst || porcelain)) {
        // Photos not open to members: the post goes out as a video (made at run time) through the same media input.
        const videosOn = composer.simple ? await composer.accepts('video', TIMEOUT) : await visible(page.getByRole('button', { name: 'Add video' }), TIMEOUT)
        if (videosOn) {
          await page.getByTestId('media-input').setInputFiles(testVideo())
          const readyVideo = await visible(page.getByTestId('video-attachment').getByText(/Ready to post/), 90_000)
          photo = `photos not open: a run-time test video, ready ${readyVideo}`
          vfOk = vfOk && readyVideo && !(await composer.publish.isDisabled())
          videoAbove = readyVideo
        } else {
          photo = 'neither photos nor videos open to members'
          vfOk = false
        }
      }
      if (photosOn) {
        await page.getByTestId('media-input').setInputFiles(await testPhoto(page))
        const att = page.getByTestId('photo-attachment')
        if (await visible(att, TIMEOUT)) {
          const a = await att.boundingBox()
          const c = await page.getByLabel('Caption').boundingBox().catch(() => null)
          photoAbove = !!(a && c && a.y + a.height <= c.y + 1)
          photo = `added, ${photoAbove ? 'above' : 'NOT above'} the caption`
          if (porcelain) {
            // v8 (bucket profile-create): the same full-screen layer, named New post (Review before it).
            const v8Review = (await page.locator('[data-testid="review-layer"][data-design="v8"]').count()) > 0
            const review = page.getByRole('dialog', { name: v8Review ? 'New post' : 'Review', exact: true })
            const layer = (await review.count()) > 0 && (await review.locator('[data-testid="post-composer"][data-layout="review"]').count()) > 0
            const hidden = !(await page.getByTestId('member-header').isVisible()) && !(await page.getByTestId('member-bar').isVisible())
            const reach = (await onScreen(page, composer.publish)) && (await onScreen(page, page.getByTestId('review-retake')))
            const change = layer && flat(await page.getByTestId('review-retake').innerText()) === 'Change'
            porcelainSeen.push(`the photo opens the full-screen preview ${layer}, header and navigation hidden ${hidden}, Change and Publish on screen ${reach && change}`)
            porcelainOk = porcelainOk && layer && hidden && reach && change
          }
        } else photo = 'did not attach'
      }
      if (captionLater) await page.getByLabel('Caption', { exact: true }).fill(text)
      const format = composer.simple ? 'none shown (simple composer)' : flat(await page.getByTestId('composer-format').innerText())
      // design_v3's Create: one category, then up to three topics under it (src/app/v8/topicField.tsx).
      const v8Topics = (await page.getByTestId('topic-quick').count()) > 0
      let topics
      let three
      let most
      let noMore
      let implied
      if (v8Topics) {
        await page.getByTestId('composer-topic').click()
        const sheet = page.getByTestId('topic-sheet')
        await sheet.getByRole('searchbox').fill('Football')
        // A result says which category it is in.
        implied = await visible(sheet.getByRole('button', { name: /^Football \(Soccer\)\s*In Sports/ }), 3000)
        await sheet.getByRole('button', { name: /^Football \(Soccer\)/ }).first().click()
        topics = page.getByTestId('composer-topic-panel')
        for (let i = 0; i < 2; i++) await topics.getByTestId('topic-option').first().click()
        three = (await topics.getByTestId('topic-chip').count()) === 3
        most = await visible(topics.getByText('Up to 3.'), 3000)
        noMore = await topics.getByTestId('topic-option').first().isDisabled()
      } else {
        const add = async (q, label) => {
          // Simple composer: Topic opens the topic picker in place (it stays open after a pick).
          if (composer.simple && !(await page.getByTestId('composer-topic-panel').count())) await page.getByTestId('composer-topic').click()
          // The list stays open after a pick, as in the prototype: open it only when it is closed.
          if (!(await page.getByTestId('topic-options').count())) await page.getByRole('button', { name: '+ Add topic' }).click()
          await page.getByPlaceholder('Find a topic, like Football (Soccer) or Gospel').fill(q)
          await page.getByTestId('topic-options').getByRole('button', { name: new RegExp(`^${label.replace(/[()&]/g, '\\$&')}`) }).first().click()
        }
        await add('Football', 'Football (Soccer)')
        await add('Home cooking', 'Home cooking & recipes')
        await add('Basketball', 'Basketball')
        topics = page.getByTestId('post-topics')
        await topics.evaluate((el) => el.scrollIntoView({ block: 'center' }))
        three = await visible(topics.getByText('3 of 3'), 3000)
        most = await visible(topics.getByText("That's 3 topics, the most a post can have. Remove one to choose another."), 3000)
        noMore = (await topics.getByRole('button', { name: '+ Add topic' }).count()) === 0
        implied = await visible(topics.getByText('Also listed under Sports and Food & cooking'), 3000)
      }
      await page.evaluate(() => window.scrollTo(0, 0))
      await screen(page, vp, 'composer')
      await topics.evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await step(page, vp, 'J7', 'topics')
      notes.push(`format "${format}"; photo ${photo}; 3 of 3 ${three}, the limit said ${most}, no fourth ${noMore}, categories added ${implied}`)
      // Publish.
      await composer.publish.click()
      await page.waitForURL(appUrl('/app'), { timeout: TIMEOUT * 3 })
      await homeLoaded(page)
      if (porcelain) {
        const back = (await page.getByTestId('member-header').isVisible()) && (await page.getByTestId('member-bar').isVisible().catch(() => false)) === (vp === 'mobile')
        porcelainSeen.push(`after Publish the header and navigation are back ${back}`)
        porcelainOk = porcelainOk && back
        notes.push(`Porcelain Create: ${porcelainSeen.join('; ')}`)
      }
      const top = (await homeRows(page))[0]
      const onTop = !!top && /Acceptance Ama/.test(top.author)
      await page.getByRole('button', { name: 'View post' }).click()
      const { post } = await openedPost(page)
      // The tags are read just after the post shows (one batched call): wait for all three before reading.
      await post.getByTestId('post-tag').nth(2).waitFor({ timeout: TIMEOUT }).catch(() => {})
      const tags = await post.getByTestId('post-tag').allInnerTexts()
      const views = post.getByTestId('post-views')
      const count = (await views.count()) ? /\d/.test(flat(await views.first().innerText())) : false
      let order = null
      // FA-05 on the post page under design_v3 (founder decision, Dec 25 2026): the photo fully above the caption.
      if (photoAbove !== null) {
        const ph = await post.getByTestId('post-photo').boundingBox().catch(() => null)
        const cap = await post.getByTestId('post-caption').boundingBox().catch(() => null)
        order = !!(ph && cap && ph.y + ph.height <= cap.y + 1)
      }
      // The caption shows on the posted card, under its picture or video.
      const captionEl = post.getByTestId('post-caption')
      const caption = (await captionEl.count()) > 0 && (await captionText(captionEl.first())).includes(text)
      if (videoAbove !== null) {
        const v = await post.getByTestId('post-video').boundingBox().catch(() => null)
        const cap = await captionEl.boundingBox().catch(() => null)
        videoAbove = !!(v && cap && v.y + v.height <= cap.y + 1)
      }
      notes.push(`the caption shows on the posted card ${caption}${videoAbove === null ? '' : `; the video above it ${videoAbove}`}`)
      await step(page, vp, 'J7', 'published')
      notes.push(`published: tags ${tags.map(flat).join(', ')}; ${order === null ? 'no photo' : `photo above the caption ${order}`}; a view count number ${count}; at the top of Home ${onTop}`)
      // The photo post is deleted again (its files are queued for deletion); the rest goes with the account.
      await post.getByRole('button', { name: 'More options for your post' }).click().catch(() => {})
      await page.getByRole('menuitem', { name: /Delete post/ }).or(page.getByRole('button', { name: /Delete post/ })).first().click().catch(() => {})
      await page.getByTestId('delete-post-confirm').or(page.getByRole('group', { name: 'Delete this post?' }).getByRole('button', { name: 'Delete', exact: true })).first().click().catch(() => {})
      // With photos open, a video post too (made at run time), when videos are open: caption written first, the video
      // ready, Publish, and on the posted card the video above the caption, which shows; then it is deleted again.
      let videoPost = null
      if (photoAbove !== null && (needsMedia || visualFirst || porcelain)) {
        const c2 = await openComposer(page)
        if (c2.simple && (await c2.accepts('video', TIMEOUT))) {
          const text2 = `Staging acceptance video post ${vp} ${RUN} (test data, removed after each run)`
          const later2 = (await c2.text.count()) === 0
          if (!later2) await c2.text.fill(text2)
          await page.getByTestId('media-input').setInputFiles(testVideo())
          if (later2) await page.getByLabel('Caption', { exact: true }).fill(text2)
          const ready2 = await visible(page.getByTestId('video-attachment').getByText(/Ready to post/), 90_000)
          let above2 = false
          let caption2 = false
          if (ready2 && !(await c2.publish.isDisabled())) {
            await c2.publish.click()
            await page.waitForURL(appUrl('/app'), { timeout: TIMEOUT * 3 })
            await homeLoaded(page)
            await page.getByRole('button', { name: 'View post' }).click()
            const { post: p2 } = await openedPost(page)
            const cap2 = p2.getByTestId('post-caption')
            await cap2.first().waitFor({ timeout: TIMEOUT }).catch(() => {})
            caption2 = (await cap2.count()) > 0 && (await captionText(cap2.first())).includes(text2)
            const v2 = await p2.getByTestId('post-video').boundingBox().catch(() => null)
            const b2 = await cap2.first().boundingBox().catch(() => null)
            above2 = !!(v2 && b2 && v2.y + v2.height <= b2.y + 1)
            await step(page, vp, 'J7', 'published-video')
            await p2.getByRole('button', { name: 'More options for your post' }).click().catch(() => {})
            await page.getByRole('menuitem', { name: /Delete post/ }).or(page.getByRole('button', { name: /Delete post/ })).first().click().catch(() => {})
            await page.getByTestId('delete-post-confirm').or(page.getByRole('group', { name: 'Delete this post?' }).getByRole('button', { name: 'Delete', exact: true })).first().click().catch(() => {})
          }
          videoPost = ready2 && above2 && caption2
          notes.push(`and a run-time video post: ready ${ready2}, the video above the caption ${above2}, the caption shows on the posted card ${caption2}`)
        } else notes.push('videos not open to members: the photo post stands for both')
      }
      const media = photoAbove !== null || videoAbove !== null
      const ok = three && most && noMore && implied && videoPost !== false && tags.length === 3 && !count && (photoAbove === null || (photoAbove && order)) && porcelainOk && fallbackOk
        && vfOk && (videoAbove === null || videoAbove) && (!media || caption)
      if (!ok) return false
      // Reached only by a composer that still takes words alone (no photos open there): the rest passed.
      if (!media) return ['skip', 'the photo step needs photos on (the rest passed)']
      // Home never shows the member's own posts (UX-43, founder decision); the prototype shows it at the top.
      if (!onTop) return ['review', 'the new post is not at the top of Home: the app never shows your own posts on Home (UX-43); the prototype does (journey 7). For the founder at visual acceptance']
      return true
    })

    // The video composer (founder acceptance step 5): only while video posts are on for Staging.
    // A synthetic 3 second H.264 test pattern from the repository; the post is deleted again.
    await journey('VIDEO', vp, page, async (notes) => {
      const composer = await openComposer(page)
      // Add video (or, in the simple composer, video in what its media input takes) appears once the app has read the
      // video status (a separate request): wait for it before deciding.
      const videoOn = composer.simple ? await composer.accepts('video', TIMEOUT) : await visible(page.getByRole('button', { name: 'Add video' }), TIMEOUT)
      if (!videoOn) return ['skip', 'not offered (video posts are off on staging)']
      await composer.text.fill(`Staging acceptance video post ${vp} ${RUN} (test data, removed after each run)`)
      await page.getByTestId('media-input').setInputFiles(path.join(__dirname, '..', 'fixtures', 'video', 'h264-720p-3s.mp4'))
      const ready = await visible(page.getByTestId('video-attachment').getByText(/Ready to post/), 90_000)
      await step(page, vp, 'VIDEO', 'attached')
      notes.push(`attached and ready ${ready}`)
      if (!ready) return false
      await composer.publish.click()
      await page.waitForURL(appUrl('/app'), { timeout: TIMEOUT * 3 })
      await page.getByRole('button', { name: 'View post' }).click()
      const { post, id: postId } = await openedPost(page)
      const postUrl = page.url()
      const shown = await visible(post.getByTestId('post-video'), TIMEOUT)
      // FA-05: the video above its caption, the caption above the bar (the post page, then your own profile). Under
      // design_v3, FA-05 applies to the post page (founder decision, Dec 25 2026, "Hybrid"): the media fully first, the
      // caption below its bottom edge with no overlap; the feed cards keep the approved v8 look (FA5 below).
      const above = async (card) => {
        const v = await card.getByTestId('post-video').boundingBox().catch(() => null)
        const c = await card.getByTestId('post-caption').boundingBox().catch(() => null)
        const b = await card.getByTestId('post-actions').boundingBox().catch(() => null)
        return !!(v && c && b && v.y + v.height <= c.y + 1 && c.y + c.height <= b.y + 1)
      }
      const onPage = shown && (await above(post))
      await step(page, vp, 'VIDEO', 'published')
      await page.goto(appUrl('/app/profile'))
      // profile_grid: the profile shows tiles, not cards, so the media order is checked on the post page (above) and
      // the profile has a video tile for the post; the post is then deleted from its own page.
      const grid = (await profilePostLink(page).catch(() => ({ grid: false }))).grid
      let mine = page.locator('article[data-testid="post"]').filter({ hasText: RUN }).first()
      let onProfile
      if (grid) {
        onProfile = await visible(page.locator(`main [data-testid="grid-tile"][data-kind="video"][data-post-id="${postId}"]`), TIMEOUT)
        notes.push(`published with the video shown ${shown}; video above the caption on the post page ${onPage}; a video tile for it on your profile ${onProfile}`)
        await page.goto(postUrl)
        mine = page.locator('article[data-testid="post"]').filter({ hasText: RUN }).first()
        await mine.waitFor().catch(() => {})
      } else {
        onProfile = (await visible(mine.getByTestId('post-video'), TIMEOUT)) && (await above(mine))
        notes.push(`published with the video shown ${shown}; video above the caption on the post page ${onPage}, on your profile ${onProfile}`)
      }
      await mine.getByRole('button', { name: 'More options for your post' }).click().catch(() => {})
      await page.getByRole('menuitem', { name: /Delete post/ }).or(page.getByRole('button', { name: /Delete post/ })).first().click().catch(() => {})
      await page.getByTestId('delete-post-confirm').or(page.getByRole('group', { name: 'Delete this post?' }).getByRole('button', { name: 'Delete', exact: true })).first().click().catch(() => {})
      return shown && onPage && onProfile
    })

    // FA-05 under design_v3 applies to the post page (founder decision, Dec 25 2026, "Hybrid"; checked by VIDEO, J7 and
    // MW there): on these feed screens a v8 card keeps the approved look, its caption on its colour block (FA5's v8 rule).
    // FA-05: every full-sized photo or video post on screen shows its media above the caption, the caption above
    // the bar; a post without words has no caption. Home, a Discover topic page and a creator's profile.
    await journey('FA5', vp, page, async (notes) => {
      const check = () =>
        page.evaluate(() => {
          const out = { photo: 0, video: 0, bad: 0, emptyCaption: 0 }
          for (const a of document.querySelectorAll('article[data-testid="post"]')) {
            const m = a.querySelector('[data-testid="post-photo"], [data-testid="post-video"]')
            if (!m) continue
            const kind = m.getAttribute('data-testid') === 'post-photo' ? 'photo' : 'video'
            out[kind]++
            const c = a.querySelector('[data-testid="post-caption"]')
            const b = a.querySelector('[data-testid="post-actions"]')
            if (c && !c.textContent.trim()) out.emptyCaption++
            const mr = m.getBoundingClientRect()
            // Premium redesign (design_v3, PR A, the approved concept): a photo post is the full-width media card with its
            // caption set on the picture, inside the card; the share row still sits below the picture.
            // v8 (Dec 25): a Home card is a colour block with its caption on the colour (above the picture in light, below
            // it in dark), inside the block; the counts pill still sits below the picture.
            const onCard = !!c && (!!a.querySelector('[data-testid="v3-media-card"]')?.contains(c) || !!a.querySelector('[data-testid="v8-block"]')?.contains(c))
            if (c && !onCard && mr.bottom > c.getBoundingClientRect().top + 1) out.bad++
            if (b && mr.bottom > b.getBoundingClientRect().top + 1) out.bad++
          }
          return out
        })
      const seen = { photo: 0, video: 0, bad: 0, emptyCaption: 0 }
      const add = (o) => Object.keys(seen).forEach((k) => (seen[k] += o[k]))
      for (const [label, url] of [['Home', '/app'], ['Football (Soccer)', null], ['Kofi', `/app/u/${KOFI.username}`]]) {
        if (url) await page.goto(appUrl(url))
        else if (label === 'Football (Soccer)') {
          await page.goto(appUrl('/app/discover'))
          // SP-PRODUCT-007 (Porcelain): topics are on the Topics tab.
          const sig = await signatureDiscover(page).catch(() => false)
          if (sig) await openDiscoverTopics(page).catch(() => {})
          await (sig ? page.getByTestId('topics-grid') : page.getByRole('group', { name: 'Explore Topics' })).getByRole('link', { name: /^Sports\b/ }).click().catch(() => {})
          await page.getByRole('link', { name: /^Football \(Soccer\)/ }).first().click().catch(() => {})
        }
        await page.locator('article[data-testid="post"]').first().waitFor({ timeout: TIMEOUT }).catch(() => {})
        await sleep(1200)
        for (let i = 0; i < 4; i++) {
          add(await check())
          await page.mouse.wheel(0, 1400)
          await sleep(600)
        }
      }
      notes.push(`photo cards ${seen.photo}, video cards ${seen.video} (counted per screen); media below its caption or the bar ${seen.bad}; empty caption areas ${seen.emptyCaption}`)
      if (seen.bad || seen.emptyCaption) return false
      if (!seen.photo && !seen.video) return ['skip', 'no photo or video post on these screens (the VIDEO row checks a published video)']
      return true
    })

    // SP-PRODUCT-007 media consistency (Dec 23 amendment): photo and video posts use one frame. On Home and a creator's
    // profile, every feed media frame fills its card's media column, and photo and video frames share the same left
    // edge, width and corner radius; a video is never stretched (object-fit contain inside the frame). Phones at 320,
    // 360, 390 and 430 px, light and dark; desktop at its own width.
    await journey('MW', vp, page, async (notes) => {
      const measure = () =>
        page.evaluate(() => {
          const out = []
          for (const a of document.querySelectorAll('article[data-testid="post"]')) {
            // v8 post page (design_v3): the media is the full-bleed hero, whose video frame is the player's own frame
            // (no data-media-frame, which marks feed frames): it is measured as a video frame too.
            const f = a.querySelector('[data-media-frame]') ?? a.querySelector('[data-testid="v8-post-hero"] [data-testid="post-video"] > [data-ratio]')
            if (!f) continue
            const r = f.getBoundingClientRect()
            if (r.width === 0 || r.bottom < 0 || r.top > window.innerHeight * 3) continue
            const col = (f.closest('[data-testid="post-video"]') ?? f).parentElement.getBoundingClientRect()
            const v = f.querySelector('video')
            const img = f.querySelector('img')
            const shown = v ?? img
            // A video frame without its player yet: still asking for the video's link (the pulse), or the link failed.
            const state = v ? 'player' : f.querySelector('.animate-pulse') ? 'loading' : /isn.t available/.test(f.textContent || '') ? 'unavailable' : 'no player'
            const sr = shown ? shown.getBoundingClientRect() : null
            const dur = a.querySelector('[data-testid="post-video-duration"]')
            out.push({
              kind: f.getAttribute('data-media-frame') ?? 'video',
              state,
              left: Math.round(r.left),
              width: Math.round(r.width),
              col: Math.round(col.width),
              radius: getComputedStyle(f).borderTopLeftRadius,
              fit: v ? getComputedStyle(v).objectFit : null,
              imgFit: img ? getComputedStyle(img).objectFit : null,
              // The visible media element's own box: it must be the frame's box (it fills the frame edge to edge).
              mediaBox: sr ? [Math.round(sr.left - r.left), Math.round(sr.top - r.top), Math.round(sr.width - r.width), Math.round(sr.height - r.height)] : null,
              durationShown: dur ? dur.getBoundingClientRect().height > 2 && getComputedStyle(dur).clip !== 'rect(0px, 0px, 0px, 0px)' && !/sr-only/.test(dur.className) : false,
              ratio: Number(f.getAttribute('data-ratio') || 0),
              overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
            })
          }
          return out
        })
      // Each video frame near the screen has its player (or says it is unavailable) before it is measured: a frame is
      // measured as the member sees it once the link has arrived, never mid-load. A frame still loading after 15 s is
      // reported as a problem below, not skipped.
      const settle = () =>
        page.waitForFunction(() => [...document.querySelectorAll('[data-media-frame="video"], [data-testid="v8-post-hero"] [data-testid="post-video"] > [data-ratio]')].every((f) => {
          const r = f.getBoundingClientRect()
          return r.width === 0 || r.bottom < 0 || r.top > window.innerHeight * 3 || !!f.querySelector('video') || !f.querySelector('.animate-pulse')
        }), null, { timeout: 15_000 }).catch(() => {})
      const problems = []
      // A real portrait (9:16) video, made at run time and published by the acceptance member, so every run measures
      // one on Staging (feed cards may hold none). Own posts are not on Home (UX-43): it is measured on its post page.
      // It is deleted again at the end of this journey.
      let portraitUrl = null
      let portraitNote = 'portrait run-time video: not offered (videos closed to members)'
      {
        const c = await openComposer(page)
        if (c.simple ? await c.accepts('video', TIMEOUT) : await visible(page.getByRole('button', { name: 'Add video' }), TIMEOUT)) {
          await c.text.fill(`Staging acceptance portrait video ${vp} ${RUN} (test data, removed after each run)`)
          await page.getByTestId('media-input').setInputFiles(testVideo('720x1280', '-portrait'))
          const ready = await visible(page.getByTestId('video-attachment').getByText(/Ready to post/), 90_000)
          if (ready && !(await c.publish.isDisabled())) {
            await c.publish.click()
            await page.waitForURL(appUrl('/app'), { timeout: TIMEOUT * 3 })
            await page.getByRole('button', { name: 'View post' }).click()
            await openedPost(page)
            portraitUrl = new URL(page.url()).pathname
            portraitNote = 'portrait run-time video published'
          } else {
            portraitNote = `portrait run-time video: not ready (${ready})`
            problems.push(portraitNote)
          }
        }
      }
      const screens = [['Home', '/app'], ['Kofi', `/app/u/${KOFI.username}`], ...(portraitUrl ? [['Portrait post', portraitUrl]] : [])]
      const widths = vp === 'mobile' ? [320, 360, 390, 430] : [null]
      let photos = 0
      let videos = 0
      for (const scheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: scheme })
        for (const w of widths) {
          if (w) await page.setViewportSize({ width: w, height: 844 })
          for (const [label, url] of screens) {
            await page.goto(appUrl(url))
            await page.locator('article[data-testid="post"]').first().waitFor({ timeout: TIMEOUT }).catch(() => {})
            await sleep(1000)
            const seen = []
            for (let i = 0; i < 4; i++) {
              await settle()
              seen.push(...(await measure()))
              await page.mouse.wheel(0, 1400)
              await sleep(500)
            }
            const where = `${label} ${w ?? 'desktop'}px ${scheme}`
            photos += seen.filter((m) => m.kind === 'photo').length
            videos += seen.filter((m) => m.kind === 'video').length
            for (const m of seen) {
              if (Math.abs(m.width - m.col) > 1) problems.push(`${where}: a ${m.kind} frame is ${m.width}px wide in a ${m.col}px column`)
              // SP-PRODUCT-007 correction (Dec 23): feed videos fill the frame (cover), like photos; no coloured bands.
              if (m.kind === 'video' && m.state !== 'player') problems.push(`${where}: a video frame has no player (${m.state === 'loading' ? 'still loading after 15 s' : m.state})`)
              else if (m.kind === 'video' && m.fit !== 'cover') problems.push(`${where}: a video is fitted with ${m.fit}, not cover`)
              if (m.kind === 'photo' && m.imgFit && m.imgFit !== 'cover') problems.push(`${where}: a photo is fitted with ${m.imgFit}, not cover`)
              if (m.mediaBox && m.mediaBox.some((d) => Math.abs(d) > 1)) problems.push(`${where}: the visible ${m.kind} does not fill its frame (offsets ${m.mediaBox.join(', ')})`)
              if (m.durationShown) problems.push(`${where}: the "Video, m:ss" line is shown under the player`)
              if (m.overflowX) problems.push(`${where}: the page scrolls sideways`)
            }
            const ph = seen.filter((m) => m.kind === 'photo')
            const vi = seen.filter((m) => m.kind === 'video')
            if (ph.length && vi.length) {
              const p0 = ph[0]
              for (const m of vi) {
                if (Math.abs(m.width - p0.width) > 1 || Math.abs(m.left - p0.left) > 1)
                  problems.push(`${where}: video frame ${m.left}+${m.width}px, photo frame ${p0.left}+${p0.width}px`)
                if (m.radius !== p0.radius) problems.push(`${where}: video corners ${m.radius}, photo corners ${p0.radius}`)
              }
            }
            if (w === 390 || !w) await step(page, vp, 'MW', `${label.toLowerCase()}-${scheme}`)
          }
        }
      }
      // The pixels themselves: a video frame's left and right edge columns are not one flat band of the frame's
      // background colour (no navy, black or white padding). Then full screen shows the whole original (contain).
      // A portrait video is photographed at 390 px (phones) or desktop, light and dark, for the before and after set.
      let sampled = 0
      const portraitSchemes = new Set()
      let fullscreen = 'not tried'
      for (const scheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: scheme })
        if (vp === 'mobile') await page.setViewportSize({ width: 390, height: 844 })
        for (const [, url] of screens) {
          await page.goto(appUrl(url))
          await page.locator('article[data-testid="post"]').first().waitFor({ timeout: TIMEOUT }).catch(() => {})
          const frames = page.locator('[data-media-frame="video"], [data-testid="v8-post-hero"] [data-testid="post-video"] > [data-ratio]')
          const n = Math.min(await frames.count(), 3)
          for (let i = 0; i < n; i++) {
            const f = frames.nth(i)
            await f.scrollIntoViewIfNeeded().catch(() => {})
            await sleep(1500)
            // Wait for this frame's player and its poster (the link arrives separately), then photograph it.
            await f.locator('video').waitFor({ timeout: 15_000 }).catch(() => {})
            const info = await f.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, ratio: Number(el.getAttribute('data-ratio') || 0), poster: !!el.querySelector('video[poster]') }))
            const shot = await f.screenshot().catch(() => null)
            if (!shot || !info.poster) continue
            const png = decodePng(shot)
            const bg = (info.bg.match(/\d+/g) || []).slice(0, 3).map(Number)
            const near = (c) => bg.length === 3 && Math.abs(c[0] - bg[0]) + Math.abs(c[1] - bg[1]) + Math.abs(c[2] - bg[2]) <= 24
            for (const x of [4, png.width - 5]) {
              let flat = 0
              let total = 0
              for (let y = Math.round(png.height * 0.15); y < png.height * 0.6; y += 4) {
                total++
                if (near(png.px(x, y))) flat++
              }
              sampled++
              if (total && flat / total > 0.9) problems.push(`${url} ${scheme}: video ${i + 1} has a flat ${info.bg} band at its ${x < 10 ? 'left' : 'right'} edge`)
            }
            if (info.ratio && info.ratio < 0.79 && !portraitSchemes.has(scheme)) {
              await step(page, vp, 'MW', `portrait-video-${scheme}`)
              portraitSchemes.add(scheme)
            }
            if (fullscreen === 'not tried') {
              fullscreen = await f.locator('video').evaluate(async (v) => {
                try {
                  await v.requestFullscreen()
                } catch {
                  // No user activation in this context: read the rule the app ships instead.
                  const rule = [...document.styleSheets].flatMap((sh) => { try { return [...sh.cssRules] } catch { return [] } })
                    .find((r) => r.selectorText && /:fullscreen/.test(r.selectorText) && r.style && r.style.objectFit === 'contain')
                  return rule ? 'rule contain' : 'no rule'
                }
                const fit = getComputedStyle(v).objectFit
                await document.exitFullscreen().catch(() => {})
                return `full screen ${fit}`
              }).catch((e) => `error ${String(e).slice(0, 80)}`)
              if (!/contain$/.test(fullscreen)) problems.push(`full screen does not show the whole video (${fullscreen})`)
            }
          }
        }
      }
      notes.push(`${portraitNote}; edge columns sampled ${sampled}; portrait video screens ${[...portraitSchemes].join(' and ') || 'none (no portrait video found)'}; ${fullscreen}`)
      await page.emulateMedia({ colorScheme: null })
      if (vp === 'mobile') await page.setViewportSize(VIEWPORTS.mobile.viewport)
      // With a portrait video published, it must have been photographed in both themes and its edges sampled.
      if (portraitUrl) {
        if (portraitSchemes.size < 2) problems.push(`the run-time portrait video was photographed in ${portraitSchemes.size} of 2 themes`)
        if (!sampled) problems.push('no video edge column was sampled')
        // The run-time post is deleted again from its own page.
        await page.goto(appUrl(portraitUrl))
        const mine = page.locator('article[data-testid="post"]').filter({ hasText: RUN }).first()
        await mine.waitFor().catch(() => {})
        await mine.getByRole('button', { name: 'More options for your post' }).click().catch(() => {})
        await page.getByRole('menuitem', { name: /Delete post/ }).or(page.getByRole('button', { name: /Delete post/ })).first().click().catch(() => {})
        await page.getByTestId('delete-post-confirm').or(page.getByRole('group', { name: 'Delete this post?' }).getByRole('button', { name: 'Delete', exact: true })).first().click().catch(() => {})
      }
      notes.push(`photo frames ${photos}, video frames ${videos} measured across widths and themes; ${problems.length} problem(s)`, ...problems.slice(0, 6))
      if (problems.length) return false
      if (!photos && !videos) return ['skip', 'no photo or video post on Home or the profile']
      return true
    })

    // Help Shape Splitpost (m08) and J8.
    await journey('J8', vp, page, async (notes) => {
      await openHome(page)
      // SP-PRODUCT-006A (Signature): Help Shape Splitpost is in the owner's Profile menu, not the header.
      const header = page.getByTestId('member-header')
      // Premium redesign (design_v3): the same Profile menu path as Signature.
      const signatureHeader = header.locator('[data-testid="header-actions"][data-design="signature"], [data-testid="header-actions"][data-design="v3"]')
      const headerLink = header.getByRole('link', { name: 'Help Shape Splitpost' })
      await headerLink.or(signatureHeader).first().waitFor()
      if ((await signatureHeader.count()) > 0) {
        await page.goto(appUrl('/app/profile'))
        await page.getByTestId('profile-owner-menu').click()
        await page.getByTestId('profile-menu-feedback').click()
      } else {
        await headerLink.click()
      }
      await page.waitForURL(/\/app\/feedback$/)
      const form = page.getByTestId('quick-feedback')
      await form.waitFor()
      await sleep(500)
      await screen(page, vp, 'feedback')
      const types = []
      for (const t of ['Feature suggestion', 'Experience idea', 'Bug report', 'General feedback']) if (await page.getByRole('radio', { name: t }).count()) types.push(t)
      await page.getByRole('radio', { name: 'Feature suggestion' }).check()
      await page.getByRole('textbox', { name: 'Your message' }).fill(`A dark mode for the whole app, please (staging acceptance ${RUN})`)
      await page.getByRole('button', { name: 'Send feedback' }).click()
      await page.getByText(/We've got it\./).waitFor()
      await step(page, vp, 'J8', 'sent')
      await page.getByRole('link', { name: 'Track it in My feedback' }).click()
      await page.waitForURL(/\/app\/feedback\/mine$/)
      const items = page.getByTestId('my-feedback-item')
      await items.first().waitFor()
      const texts = (await items.allInnerTexts()).map(flat)
      const mine = texts.find((t) => t.includes(RUN)) || ''
      const linked = texts.some((t) => /Dark mode would make evening reading easier/.test(t) && /Someone suggested this first/.test(t))
      await step(page, vp, 'J8', 'my-feedback')
      notes.push(`four types ${types.length === 4}; sent and tracked: ${/Submitted/.test(mine) ? 'Submitted' : mine.slice(0, 60) || 'not listed'}; the earlier dark mode idea linked as a duplicate ("Someone suggested this first") ${linked}; recognition not covered (see the recognition row)`)
      return types.length === 4 && /Submitted/.test(mine) && linked
    })

    // My Split (m06), Community Champions (m07, d06) and J9.
    await journey('J9', vp, page, async (notes) => {
      await page.goto(appUrl('/app/split'))
      // split_journey (SP-PRODUCT-005): My Split's journey links to Community Champions from its "alongside" card.
      const journeyOn = page.getByTestId('split-journey')
      // v8.2 (design_v3, founder Dec 25: "the champions leaderboard as a standalone in My Split"): "Your points" |
      // "Champions" at the top of My Split; the board opens there (?view=champions) and the entry card is gone.
      const views = page.getByTestId('split-views')
      await journeyOn.or(page.getByTestId('split-champions-entry')).or(views).first().waitFor()
      const viewsOn = (await designV3(page)) && (await views.waitFor({ timeout: 4000 }).then(() => true, () => false))
      const open = viewsOn ? page.getByTestId('split-view-tab-champions') : (await journeyOn.count()) > 0 ? page.getByTestId('split-alongside-link') : page.getByTestId('split-champions-entry')
      if (viewsOn) notes.push('design_v3: Champions is My Split’s own view (Your points | Champions)')
      // My Split restructure (design_v3): "Progressing alongside you" is a row of More, its exact content (the link to
      // Community Champions) hidden until the row is opened, as a member taps it. Off: the card is on the page, as before.
      if (!viewsOn && (await journeyOn.count()) > 0 && (await designV3(page))) {
        const row = page.locator('[data-testid="v3-split-more-row"][data-key="alongside"]').first()
        await row.waitFor()
        if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click()
        notes.push('design_v3: the Progressing alongside you row of More opened')
      }
      await open.first().waitFor()
      await sleep(800)
      await page.evaluate(() => window.scrollTo(0, 0))
      await screen(page, vp, 'split')
      await open.first().click()
      await page.waitForURL(viewsOn ? /\/app\/split\?view=champions$/ : /\/app\/split\/champions$/)
      const sw = page.getByRole('switch', { name: 'Show me on the Splitpost leaderboard' })
      await sw.waitFor()
      const reads = []
      for (const [tab, period] of [['Monthly', 'month'], ['All-time', 'all'], ['Weekly', 'week']]) {
        // champions_periods: the board is read from app_champions_period (the period in the request body), else app_champions.
        const read = page.waitForResponse((r) => /\/rest\/v1\/rpc\/app_champions(_period)?$/.test(r.url()) && (r.request().postData() || '').includes(`"${period}"`), { timeout: TIMEOUT })
          .then(() => true, () => false)
        await page.getByRole('tab', { name: tab }).click()
        reads.push(`${tab} ${(await read) && (await page.getByRole('tab', { name: tab }).getAttribute('aria-selected')) === 'true'}`)
      }
      // v8 redesign (design_v3, Dec 25): the big Archivo title, the v8 tabs, the first three on a podium (one pedestal
      // each) in the one list, other members' points still rounded ("≈", "Under 10 CP") and only the member's own exact.
      let v8ok = true
      if (await designV3(page)) {
        const c = await page.evaluate(() => {
          const pageEl = document.querySelector('[data-testid="champions-page"]')
          const h1 = pageEl?.querySelector('h1')
          const items = [...document.querySelectorAll('[data-testid="champions-list"] > li')]
          const pts = items.map((li) => li.querySelector('[data-testid="champions-row-points"]'))
          return {
            v8: !!pageEl?.classList.contains('v8-champs'),
            title: h1 ? /Archivo/.test(getComputedStyle(h1).fontFamily) && getComputedStyle(h1).textTransform === 'uppercase' : false,
            seg: !!document.querySelector('[role="tablist"][aria-label="Ranking period"].v8-seg'),
            rows: items.length,
            places: items.map((li) => li.dataset.place || '').join(','),
            peds: document.querySelectorAll('[data-testid="champions-list"] [data-testid="v8-champions-pedestal"]').length,
            loose: pts.filter((p) => p && p.dataset.exact !== 'true' && !/^(≈ [\d,]+ CP|Under 10 CP)$/.test((p.querySelector('[aria-hidden]')?.textContent || '').trim())).length,
          }
        })
        const want = ['1', '2', '3'].slice(0, Math.min(3, c.rows))
        v8ok = c.v8 && c.title && c.seg && c.peds === want.length && c.places.split(',').slice(0, want.length).join(',') === want.join(',') && !c.loose
        notes.push(`v8 Champions: page ${c.v8}, Archivo title ${c.title}, v8 tabs ${c.seg}, ${c.rows} row(s), podium ${c.peds} (${c.places || 'none'}), unrounded others ${c.loose}`)
      }
      await page.getByRole('button', { name: 'How rankings work' }).click()
      const how = await visible(page.getByTestId('champions-how'), 3000)
      const optedIn = (await sw.getAttribute('aria-checked')) === 'true'
      await screen(page, vp, 'champions')
      await sw.click()
      let hidden = false
      for (let i = 0; i < 12 && !hidden; i++) {
        hidden = (await sw.getAttribute('aria-checked')) === 'false' && /hidden from rankings/.test(flat(await page.getByTestId('champions-me').innerText()))
        if (!hidden) await sleep(250)
      }
      await step(page, vp, 'J9', 'hidden')
      await page.reload()
      await page.getByRole('switch', { name: 'Show me on the Splitpost leaderboard' }).waitFor()
      const kept = (await page.getByRole('switch', { name: 'Show me on the Splitpost leaderboard' }).getAttribute('aria-checked')) === 'false'
      notes.push(`periods read fresh: ${reads.join(', ')}; How rankings work ${how}; opted in at start ${optedIn}; off: hidden at once without a reload ${hidden}, still off after a reload ${kept}; test accounts are never ranked, by design, so "you" never appears in the list`)
      return reads.every((r) => r.endsWith('true')) && how && optedIn && hidden && kept && v8ok
    })
    return true
  } finally {
    await ctx.close()
  }
}

// ---------------------------------------------------------------------------
// The new member: the cold start (m09, d07), J11, and after following (m10).
async function coldStart(browser, vp) {
  const ctx = await guardedContext(browser, vp)
  const page = await newPage(ctx)
  try {
    await signIn(page, ACCOUNT.fresh(vp))
    await journey('J11', vp, page, async (notes) => {
      await openHome(page)
      const welcome = page.getByTestId('home-suggestions-welcome')
      await welcome.waitFor()
      const line = flat(await welcome.innerText())
      // design_v3 (PR B): the empty Clique card is open, with the hint inside it and Add to Clique, a link to the Clique.
      const hint = (await visible(page.getByTestId('clique-row').getByTestId('clique-hint'), 4000)) && (!(await designV3(page)) || (await page.locator('[data-testid="clique-card"] a[data-testid="clique-manage"][href="/app/clique"]').count()) === 1)
      const rows = await homeRows(page)
      const picked = rows.length > 0 && rows.every((r) => r.suggestion && r.follow) && rows[0].divider === 'Picked for you'
      await screen(page, vp, 'cold')
      notes.push(`welcome "${line.slice(0, 70)}…", empty Clique hint ${hint}, ${rows.length} labelled posts under "${rows[0] ? rows[0].divider : '-'}", each with Follow ${picked}`)
      if (!rows.length) return false
      const who = rows[0].author
      await page.locator('[data-testid="home-feed"] article[data-testid="post"]').first().getByTestId('suggestion-label').getByRole('button', { name: /^Follow / }).click()
      await closeMoments(page)
      // After one follow, Home has their posts first. With fewer than 4 relationship rows it is still a cold start: the
      // line asks for a few more follows and the suggestions stay below, under their divider. With 4 or more, suggestions
      // mix in (at most 1 in 5, no divider, no line). Either way their first post comes before any suggestion.
      let moved = false
      let line2 = ''
      let mode = ''
      for (let i = 0; i < 20 && !moved; i++) {
        await sleep(750)
        await closeMoments(page)
        const now = await homeRows(page)
        line2 = (await welcome.count()) ? flat(await welcome.innerText()) : ''
        const firstSuggestion = now.findIndex((r) => r.suggestion)
        const firstTheirs = now.findIndex((r) => r.author === who && !r.suggestion)
        const before = firstTheirs === 0 || (firstTheirs > 0 && (firstSuggestion === -1 || firstTheirs < firstSuggestion))
        const cold = /^Follow a few more creators/.test(line2) && now.slice(0, Math.max(firstSuggestion, 0)).every((r) => !r.suggestion)
        const shares = now.map((r) => r.suggestion)
        const mixed = !line2 && now.every((r) => !r.divider) && shares.every((x, j) => !x || !shares.slice(Math.max(0, j - 4), j).some(Boolean))
        mode = cold ? 'cold start (few follows)' : mixed ? 'mixed (4 or more relationship rows)' : 'neither'
        moved = before && (cold || mixed)
      }
      await page.evaluate(() => window.scrollTo(0, 0))
      await screen(page, vp, 'afterFollow')
      notes.push(`followed ${who}: their first post before any suggestion, ${mode} ${moved}; the line now "${line2.slice(0, 70)}"`)
      return /^Welcome to Splitpost\./.test(line) && hint && picked && moved
    })
  } finally {
    await ctx.close()
  }
}

// ---------------------------------------------------------------------------
;(async () => {
  let browser
  try {
    const [b, detail] = await bypassWorks()
    record('bypass', 'both', b, detail)
    if (b !== 'pass') throw new Error('the protection bypass does not work as expected; nothing else was run')
    browser = await chromium.launch()
    for (const vp of ['mobile', 'desktop']) {
      if (!(await established(browser, vp))) throw new Error('the staging app is not ready for the v1.3 acceptance (see the ready row); nothing else was run')
      await coldStart(browser, vp)
    }
  } catch (e) {
    record('run', 'both', 'fail', String(e && e.message ? e.message : e).split('\n')[0])
  } finally {
    if (browser) await browser.close().catch(() => {})
  }
  record('recognition', 'both', 'skip', 'not covered by this run: the seed awards no recognition (an award records the founder as its approver, and an automated run never writes an approval the founder did not give); the recognised feedback item and the My Split recognition note are reviewed with the founder\'s own review seed')
  const all = [...Object.values(SCREENS.mobile), ...Object.values(SCREENS.desktop)]
  const missing = all.filter((n) => !captured.has(n))
  record('screens', 'both', missing.length ? 'fail' : 'pass',
    missing.length ? `not captured: ${missing.join(', ')}` : `all ${all.length} baseline screens captured in screens/ (compare: node scripts/ux13-visual-compare.mjs)`)
  if (offHost.length) record('host', 'both', 'fail', [...new Set(offHost)].join('; '))
  else record('host', 'both', 'pass', `every page stayed on ${STAGING_HOST}; the bypass header went to it only`)

  const order = (r) => (r === 'bypass' ? -2 : r === 'ready' ? -1 : /^J\d+$/.test(r) ? Number(r.slice(1)) : 99)
  results.sort((a, b) => order(a.row) - order(b.row) || a.viewport.localeCompare(b.viewport))
  const failed = results.filter((r) => r.outcome === 'fail').length
  const review = results.filter((r) => r.outcome === 'review').length
  const skipped = results.filter((r) => r.outcome === 'skip').length
  const md = ['| Journey | Viewport | Result | What was checked and seen |', '|---|---|---|---|',
    ...results.map((r) => `| ${r.row}${JOURNEYS[r.row] ? `: ${JOURNEYS[r.row]}` : ''} | ${r.viewport} | ${r.outcome.toUpperCase()} | ${r.detail.replace(/\|/g, '\\|')} |`)].join('\n')
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2))
  fs.writeFileSync(path.join(OUT, 'results.md'), `${md}\n`)
  console.log(`\n${md}\n`)
  const also = [review ? `${review} for the founder's review` : '', skipped ? `${skipped} not covered` : ''].filter(Boolean).join(', ')
  console.log(failed ? `SP-UX-002 V1.3 HOSTED ACCEPTANCE: FAIL (${failed} failed${also ? `, ${also}` : ''})`
    : `SP-UX-002 V1.3 HOSTED ACCEPTANCE: PASS${also ? ` (${also})` : ''}`)
  process.exit(failed ? 1 : 0)
})()
