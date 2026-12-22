'use strict'
/**
 * SP-PRODUCT-005 hosted screenshots and light checks, for the founder's single consolidated acceptance review: the
 * SP-PRODUCT-005 experience at two phone widths (360x800 and 390x844, device scale factor 2), in light and dark,
 * against the hosted staging app only. Run by the workflow "Staging acceptance" (suite sp005) after
 * scripts/db/staging-acceptance-ux13-accounts.sql -v purpose=sp005 has checked that the SP-PRODUCT-005 migrations are
 * applied (no SP-PRODUCT-005 switch is required) and seeded the run's accounts and content, which
 * scripts/db/staging-acceptance-accounts.sql removes afterwards:
 *
 *   STAGING_VERCEL_BYPASS_SECRET=... STAGING_ACCEPTANCE_PASSWORD=... node e2e/hosted/sp-product-005.hosted.cjs
 *   node e2e/hosted/sp-product-005.hosted.cjs --list      (the plan: switches, screens and file names; no secret, no network)
 *
 * Before and after from the same run: first it reads the switches as the app itself reads them (the app's own
 * app_features answer, through the signed-in session) and records which SP-PRODUCT-005 switches are on. Each screen
 * belongs to one switch (SCREENS below), and its screenshot is named <area>-<width>-<theme>-<label>.png, label
 * "before" while that switch is off and "after" while it is on. Run now, with the switches off, it takes the before
 * set; run again once the founder has turned them on, the after set. It never changes a switch (only the founder may):
 * it calls no founder function, and any request to a switch-changing endpoint is refused locally and fails the run.
 *
 * A screen may also name further switches (SCREENS[area].also): it is "after" only while every one of them is on
 * (My Split revised needs live_points and split_journey), "before" otherwise.
 *
 * Checks, true in both states (nothing is weakened when a switch is off): on every screen, no horizontal overflow at
 * 360 px; no console error from the app's own origin (and no uncaught page error); while live_points is off, no text
 * claiming a 50/50 split or reaction or creator-side earning (the 50/50 Split indicator, the points note, the live
 * guide). Gated on the recorded switches, never asserted while the founder has not turned them on: while
 * activity_feed (with activity_centre) is on, Activity's filter offers one labelled exactly "Comments and replies".
 *
 * The packages merged after this suite was first written, each asserted in both states:
 *   - My Split revised (my-split-qualification, my-split-connections; live_points with split_journey). On: the journey
 *     reads the revised engine (data-live-points on), "Your connections" lists the member's relationships as
 *     app_my_connections answered them (each with its multiplier and earn rate while the server says the revised
 *     engine is in force), and the ring's goal is qualification toward app_my_qualification's own threshold. While
 *     live_points is off: no multiplier, earn rate, member promise, revised rules or qualification active-day line, the
 *     journey and "Your connections" not in force (and while split_journey is off, neither shows at all).
 *   - Community Champions by category (champions, champions-creators, champions-supporters; champions_periods). On:
 *     the Overall / Top Creators / Top Supporters control, exactly those three, each board or its empty state when
 *     chosen. Off: no such control. Always: no referral points on any board. Since 20270129550000 nobody can read a
 *     board until the founder records an approved notice version (ops.champions_privacy_versions); the readiness check
 *     reads that (SP005_CHAMPIONS_NOTICE) and the run reports "awaiting the founder's notice version" as its own row,
 *     neither a pass nor a failure. The run's accounts are tester-cohort members, whom Champions always leaves out, so
 *     their boards show the empty state either way.
 *   - Reaction permanence (permanence-setting, reaction-original-state; reaction_permanence). On: "Keep reactions if
 *     you delete a post" on the creator's privacy settings (never changed here), and a reaction card's original-state
 *     label if Home shows one. Off: neither shows.
 *
 * SP-PRODUCT-005 UI corrections (founder review, Dec 19), on the run's existing accounts and content only (no review
 * data, no further secret). The UI screens (UI_SCREENS) are taken at four phone widths, 320, 360, 390 and 430 px, in
 * light and dark: the full plan at 360 and 390 as before, and the UI screens alone at 320 and 430 (UI_WIDTHS; 320 signs
 * in as the 360 account, 430 as the 390 one). Checked at every width: no horizontal overflow; on a reaction card, the
 * REACTION identifier and the 50/50 indicator never overlap and the name is not squeezed out; a video reaction's media
 * ends above the bottom navigation, and before playback its floating window is locked (no move handle) and inside the
 * video. My Split: the Earn more points section (my-split-earn; split_journey), and the Staging-only "Preview with
 * sample data" for each of the three examples (my-split-preview-new, -progressing, -established; split_journey; shown
 * only while the revised engine is not in force, its banner always on screen). Populated My Split states and a video
 * reaction's playback and handle drag cannot be reproduced by the run's accounts (the seed writes no video): they are
 * proven by the vitest fixtures and the local fixture recording, never by a hosted recording (this run records
 * screenshots only).
 *
 * Not covered by this run, reported as SKIP rows with the reason, not failures: a reaction's video picture in picture
 * (the seed writes no video; it is captured if Home shows a video reaction), the reaction card while the seed
 * could make no reaction (reactions off), a reaction card's original-state label (the seed deletes no original), the
 * founder dashboard (founder_intelligence: the founder's own Insights, which the run's member accounts cannot reach)
 * and @mentions in sequenced reactions (sequenced_mentions: the seed writes no sequenced reaction and the run publishes
 * nothing). Those are on the founder's own checklist.
 *
 * Optional: RESULTS_DIR (default e2e-hosted-results: screens/ one screenshot per screen, width and theme,
 * results.json and results.md, nothing else), SP005_TIMEOUT_MS (default 20000, each wait), SP005_CHAMPIONS_NOTICE
 * (awaiting, recorded or not-applied, as the readiness check read ops.champions_privacy_versions; set by the workflow).
 *
 * The Vercel protection bypass secret is project-wide, so it goes to the approved staging host only, exactly as in
 * e2e/hosted/sp-product-003-bf.hosted.cjs:
 *   - the app's address is the constant STAGING_HOST below (https); STAGING_URL, if set, must name exactly it;
 *   - the header is added per request by context.route, and only when the request's host is exactly STAGING_HOST; the
 *     request is fetched without following redirects (maxRedirects 0), so the header never follows a redirect, and the
 *     answer must come from STAGING_HOST; the Supabase API, fonts and every other host get the request untouched;
 *   - no context-wide headers, no bypass cookie, no service workers (every request passes the route);
 *   - a main-frame navigation to any other host fails the run;
 *   - nothing is recorded but screenshots: no HAR file and no video, and no request headers, bodies or console output
 *     are printed or saved (console errors are counted by screen, never kept; the switch answer is reduced to on or off).
 *
 * Changes on staging: none of its own. It only signs in as the run's accounts and looks: it publishes, follows, likes
 * and comments nothing; choosing Activity's filter or a tab happens in the page. What the app itself records when a
 * member looks (views, Activity seen, a tour or tip closed) is on the run's accounts and removed with them. The funnel
 * recording call is answered locally, so no funnel row is written.
 *
 * Results: one row per screen, width and theme, pass, fail or skip (with the reason), the switches as read, and
 * "screens" (every planned screenshot captured). Exit 1 if any row fails.
 */
const fs = require('node:fs')
const path = require('node:path')

const STAGING_HOST = 'splitpost-app-git-staging-crevant.vercel.app'
const APP = `https://${STAGING_HOST}`
const BYPASS_HEADER = 'x-vercel-protection-bypass'

const WIDTHS = {
  360: { viewport: { width: 360, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  390: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
}
// SP-PRODUCT-005 UI corrections: the further phone widths at which only the UI screens are taken.
const UI_WIDTHS = {
  320: { viewport: { width: 320, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  430: { viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
}
const ALL_WIDTHS = { ...WIDTHS, ...UI_WIDTHS }
const THEMES = ['light', 'dark']
// The SP-PRODUCT-005 switches, recorded as the app reads them; never changed.
const SP005_SWITCHES = ['reaction_identity', 'profile_reactions', 'activity_feed', 'split_journey', 'guide_v2', 'community_champions',
  'champions_periods', 'live_points', 'reaction_permanence', 'founder_intelligence', 'sequenced_mentions']
// Read too, to explain what is shown (never required): dark mode needs design_v2; the Activity feed needs activity_centre.
const CONTEXT_SWITCHES = ['design_v2', 'activity_centre', 'reactions', 'conversations']
// Each screen, the switch whose state names its screenshot (before off, after on), and what it shows.
const SCREENS = {
  home: { switch: 'reaction_identity', shows: 'Home feed, a reaction post near the top' },
  'reaction-card': { switch: 'reaction_identity', shows: 'a reaction post: the split card (after) or the embedded original (before)' },
  'reaction-pip': { switch: 'reaction_identity', shows: 'a video reaction with its picture in picture (only if Home shows one)' },
  'action-row': { switch: 'reaction_identity', shows: 'a post\'s action row (the reaction icon, after)' },
  profile: { switch: 'profile_reactions', shows: 'a creator\'s profile: header, stats and tabs' },
  'profile-grid': { switch: 'profile_reactions', shows: 'the profile grid' },
  activity: { switch: 'activity_feed', shows: 'Activity: the filter (after) or the tabs (before)' },
  'activity-conversation': { switch: 'activity_feed', shows: 'Activity: a conversation row (Comments and replies, after; Conversations, before)' },
  'my-split': { switch: 'split_journey', shows: 'My Split' },
  'my-split-qualification': { switch: 'live_points', also: ['split_journey'], shows: 'My Split revised: qualification progress (app_my_qualification)' },
  'my-split-connections': { switch: 'live_points', also: ['split_journey'], shows: 'My Split revised: Your connections, relationships and multipliers (app_my_connections)' },
  'my-split-earn': { switch: 'split_journey', shows: 'My Split: Earn more points (Connect, Engage, Stay connected, Create, Invite)' },
  'my-split-preview-new': { switch: 'split_journey', shows: 'My Split, Staging-only preview with sample data: a new member' },
  'my-split-preview-progressing': { switch: 'split_journey', shows: 'My Split, Staging-only preview with sample data: a progressing member' },
  'my-split-preview-established': { switch: 'split_journey', shows: 'My Split, Staging-only preview with sample data: an established member' },
  guide: { switch: 'guide_v2', shows: 'the guide (after) or Help and getting started (before)' },
  champions: { switch: 'champions_periods', shows: 'Community Champions, the leaderboard (Overall)' },
  'champions-creators': { switch: 'champions_periods', shows: 'Community Champions: Top Creators, or its empty state' },
  'champions-supporters': { switch: 'champions_periods', shows: 'Community Champions: Top Supporters, or its empty state' },
  'permanence-setting': { switch: 'reaction_permanence', shows: 'the creator\'s privacy settings: "Keep reactions if you delete a post"' },
  'reaction-original-state': { switch: 'reaction_permanence', shows: 'a reaction card\'s original-state label (only if Home shows one)' },
}
const shotName = (area, w, theme, label) => `${area}-${w}-${theme}-${label}.png`
// A screen is "after" only while its switch and every switch it also names are on.
const screenOn = (area, sw) => [SCREENS[area].switch, ...(SCREENS[area].also || [])].every((k) => sw[k] === true)
// The SP-PRODUCT-005 UI corrections screens: taken at every width in ALL_WIDTHS (the others at WIDTHS only).
const UI_SCREENS = ['reaction-card', 'reaction-pip', 'my-split', 'my-split-earn', 'my-split-connections', 'my-split-preview-new',
  'my-split-preview-progressing', 'my-split-preview-established']
// The Staging-only sample preview's banner (src/app/splitPreview.tsx PREVIEW_BANNER).
const PREVIEW_BANNER = 'Preview with sample data. Not your points. Simulated, no cash value.'
// Every screenshot the plan holds: each screen at each width and theme, and the UI screens at the further widths (those
// a run cannot show are SKIP rows).
const PLANNED_SCREENSHOTS = Object.keys(WIDTHS).length * THEMES.length * Object.keys(SCREENS).length +
  Object.keys(UI_WIDTHS).length * THEMES.length * UI_SCREENS.length
// The leaderboard categories, in the order the app offers them (src/app/champions.tsx CATEGORIES).
const CHAMPIONS_CATEGORIES = { overall: 'Overall', creators: 'Top Creators', supporters: 'Top Supporters' }
// The creator's permanence setting and its notice version (src/app/reactionPermanence.tsx).
const PERMANENCE_LABEL = 'Keep reactions if you delete a post'
const PERMANENCE_NOTICE_VERSION = 'permanence-draft-1'
// A reaction card's original-state labels (reaction_permanence): kept original, its note, or the neutral removed line.
const ORIGINAL_STATE_MARKS = '[data-testid="reaction-permanence-note"], [data-testid="reaction-original-gone"], [data-testid="reaction-kept-original"]'
// The founder's notice version for the leaderboard, as the readiness check read it (never the versions themselves).
const CHAMPIONS_NOTICE = ['awaiting', 'recorded', 'not-applied'].includes(process.env.SP005_CHAMPIONS_NOTICE) ? process.env.SP005_CHAMPIONS_NOTICE : null
// While live_points is off nothing may claim a 50/50 split or earning on a reaction or the creator side.
const LIVE_ONLY_TEXT = [/\b50\s*\/\s*50\b/, /\b50\s*[-\u2013]\s*50\b/, /\bfifty[- ]fifty\b/i, /\bcreator side\b/i,
  /\bpoints from this reaction\b/i, /\breaction (?:authors?|creators?) earns?\b/i, /\bearn(?:s|ed|ings)?\b[^.]{0,40}\bfrom (?:this |your |a |each )?reactions?\b/i]
const LIVE_ONLY_TESTIDS = ['reaction-split-badge', 'reaction-split-explanation', 'reaction-points-note']

if (process.argv.includes('--list')) {
  const files = [
    ...Object.keys(WIDTHS).flatMap((w) => THEMES.flatMap((t) => Object.keys(SCREENS).map((a) => shotName(a, w, t, '{before|after}')))),
    ...Object.keys(UI_WIDTHS).flatMap((w) => THEMES.flatMap((t) => UI_SCREENS.map((a) => shotName(a, w, t, '{before|after}')))),
  ]
  console.log(JSON.stringify({ widths: WIDTHS, uiWidths: UI_WIDTHS, themes: THEMES, switches: SP005_SWITCHES, screens: SCREENS, uiScreens: UI_SCREENS, planned: PLANNED_SCREENSHOTS, files }, null, 2))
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
const TIMEOUT = Math.max(2000, Number(process.env.SP005_TIMEOUT_MS) || 20000)
const OUT = path.resolve(process.env.RESULTS_DIR || 'e2e-hosted-results')
const SHOT_DIR = path.join(OUT, 'screens')
fs.mkdirSync(SHOT_DIR, { recursive: true })

// The seeded established members (scripts/db/staging-acceptance-ux13-accounts.sql), one per width.
const ACCOUNT = { 360: 'acceptance-ux13-established-mobile@staging-acceptance.invalid', 390: 'acceptance-ux13-established-desktop@staging-acceptance.invalid' }
// The further UI widths reuse those accounts (no new account or secret).
ACCOUNT[320] = ACCOUNT[360]
ACCOUNT[430] = ACCOUNT[390]
const REACTOR = { name: 'Acceptance Maya', username: 'acceptance_ux13_maya' }
// The app's own theme choice (src/app/theme.ts): kept on the device; dark applies only while design_v2 is on.
const THEME_KEY = 'splitpost.theme'
// Requests that could change a switch: refused locally whatever the account (a member cannot anyway).
const SWITCH_WRITE = /\/rest\/v1\/(?:rpc\/(?:app_founder_set_switch|[a-z_]*set_(?:feature|switch)[a-z_]*)|feature_switches)\b/
const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---------------------------------------------------------------------------
const results = []
const offHost = []
const switchWrites = []
const captured = new Set()
const planned = new Set()
const switchesRead = {}
function record(row, viewport, outcome, detail) {
  results.push({ row: String(row), viewport, outcome, detail: flat(detail).slice(0, 500) })
  console.log(`${outcome.toUpperCase().padEnd(6)}  ${row} (${viewport})${detail ? `: ${flat(detail).slice(0, 500)}` : ''}`)
}

// ---------------------------------------------------------------------------
// The bypass, to the approved host only.
async function guardedContext(browser, w, theme) {
  const ctx = await browser.newContext({ ...ALL_WIDTHS[w], colorScheme: theme, serviceWorkers: 'block', locale: 'en-CA' })
  // The member's own theme choice, as Settings, Appearance keeps it on the device (only colours change).
  await ctx.addInitScript(([k, v]) => {
    try {
      window.localStorage.setItem(k, v)
    } catch {}
  }, [THEME_KEY, theme])
  await ctx.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (SWITCH_WRITE.test(url.pathname)) {
      switchWrites.push(url.pathname)
      return route.abort()
    }
    // The funnel recording call is answered here, so the run writes no funnel row.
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
  return ctx
}
// Console errors from the app's own origin and uncaught page errors, counted by screen (their text is never kept).
function watchPage(page, errors) {
  page.on('framenavigated', (frame) => {
    if (frame !== page.mainFrame()) return
    const u = frame.url()
    if (u === 'about:blank') return
    const url = new URL(u)
    if (url.host !== STAGING_HOST || url.protocol !== 'https:') offHost.push(`the page went to another host (${url.host})`)
  })
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return
    const src = msg.location()?.url || ''
    let host = ''
    try {
      host = new URL(src).host
    } catch {}
    if (host === STAGING_HOST) errors.push({ screen: errors.screen, kind: 'console', source: new URL(src).pathname })
  })
  page.on('pageerror', () => errors.push({ screen: errors.screen, kind: 'uncaught', source: '' }))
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
const appUrl = (p) => `${APP}${p}`
async function signIn(page, email) {
  await page.goto(appUrl('/sign-in?next=%2Fapp'))
  await page.getByLabel('Email address', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(new RegExp(`^${APP.replace(/\./g, '\\.')}/app`), { timeout: TIMEOUT * 1.5 })
}
// What the app itself reads, once signed in, reduced to on or off (the answer is never kept).
async function readSwitches(page) {
  await page.goto('about:blank')
  const body = (r) => Promise.race([r.json(), sleep(TIMEOUT).then(() => null)])
  const features = page.waitForResponse((r) => r.url().endsWith('/rest/v1/rpc/app_features') && r.request().method() === 'POST', { timeout: TIMEOUT * 1.5 })
    .then(body).catch(() => null)
  await page.goto(appUrl('/app'))
  const f = await features
  if (!f || typeof f !== 'object') return null
  return Object.fromEntries([...SP005_SWITCHES, ...CONTEXT_SWITCHES].map((k) => [k, f[k] === true]))
}
// One answer the app itself reads while a page loads, reduced at once by `reduce` (the answer itself is never kept).
// Set up before the navigation; 'no answer' when the app did not ask within the wait.
function answerOf(page, rpc, reduce) {
  return page.waitForResponse((r) => r.url().endsWith(`/rest/v1/rpc/${rpc}`) && r.request().method() === 'POST', { timeout: TIMEOUT })
    .then(async (r) => {
      if (!r.ok()) return `error ${r.status()}`
      const j = await Promise.race([r.json(), sleep(TIMEOUT).then(() => undefined)]).catch(() => undefined)
      return j === undefined ? 'unreadable' : reduce(j)
    }, () => 'no answer')
}
const finite = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(Number(v)) ? Number(v) : null
// Moments, tips and the tour that would cover a screenshot: closed as a member would close them.
async function clearOverlays(page) {
  for (const id of ['education-first-follow', 'education-first-points']) {
    const m = page.getByTestId(id)
    if (await m.isVisible().catch(() => false)) await m.getByRole('button', { name: /^Close: / }).click().catch(() => {})
  }
  const tip = page.getByTestId('reaction-icon-tip-dismiss').first()
  if (await tip.isVisible().catch(() => false)) await tip.click().catch(() => {})
  if (await page.getByTestId('tour-overlay').isVisible().catch(() => false)) {
    await page.keyboard.press('Escape').catch(() => {})
    await sleep(300)
  }
}
async function settle(page) {
  await page.locator('main').first().waitFor().catch(() => {})
  await page.waitForLoadState('networkidle', { timeout: TIMEOUT }).catch(() => {})
  await sleep(800)
  await clearOverlays(page)
}
async function homeLoaded(page) {
  const loaded = page.locator('[data-testid="home-feed"][data-loaded="true"]')
  const note = page.locator('main [data-testid="error-note"]')
  await loaded.or(note).first().waitFor()
  if (await loaded.count()) return
  const code = await note.first().getAttribute('data-error-code').catch(() => null)
  throw new Error(`Home showed "Something went wrong" (error code ${code || 'not given'})`)
}
const visible = (loc, ms = TIMEOUT) => loc.first().waitFor({ timeout: ms }).then(() => true, () => false)
// Puts an element at the top of the screen, below the app's header.
async function toTop(loc) {
  await loc.evaluate((el) => {
    el.scrollIntoView({ block: 'start' })
    window.scrollBy(0, -72)
  })
  await sleep(400)
}

// The checks every screen gets, whatever the switches say.
async function screenChecks(page, w, sw, errors, screen, notes) {
  let ok = true
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  if (Number(w) === 360) {
    notes.push(`horizontal overflow ${overflow}px`)
    if (overflow > 1) ok = false
  }
  const errs = errors.filter((e) => e.screen === screen)
  notes.push(`app console errors ${errs.length}${errs.length ? ` (${[...new Set(errs.map((e) => e.kind + (e.source ? ' ' + e.source : '')))].join(', ').slice(0, 160)})` : ''}`)
  if (errs.length) ok = false
  if (!sw.live_points) {
    const text = flat(await page.locator('body').innerText().catch(() => ''))
    const claims = LIVE_ONLY_TEXT.map((re) => (text.match(re) || [])[0]).filter(Boolean)
    const marks = []
    for (const id of LIVE_ONLY_TESTIDS) if (await page.getByTestId(id).count()) marks.push(id)
    if (await page.locator('[data-engine="live_points"]').count()) marks.push('data-engine=live_points')
    notes.push(`live_points off: split or earning claims ${claims.length || marks.length ? [...claims.map((c) => `"${c}"`), ...marks].join(', ') : 'none'}`)
    if (claims.length || marks.length) ok = false
  }
  return ok
}

// SP-PRODUCT-005 UI corrections: what holds at every width (320 to 430), on the UI screens.
async function uiChecks(page, w, notes, problems) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  if (Number(w) !== 360) notes.push(`horizontal overflow ${overflow}px`)
  if (overflow > 1) problems.push(`horizontal overflow ${overflow}px at ${w}px`)
}
// The reaction card's header: REACTION and the 50/50 indicator apart, the name not squeezed out (read from the page).
async function reactionHeader(post) {
  return post.evaluate((el) => {
    const r = (s) => el.querySelector(s)?.getBoundingClientRect() || null
    const badge = r('[data-testid="reaction-badge"]')
    const chip = r('[data-testid="reaction-split-badge"]')
    const name = r('[data-testid="reaction-split-reaction"] [data-testid="reaction-name"]')
    const overlap = badge && chip ? !(badge.right <= chip.left || chip.right <= badge.left || badge.bottom <= chip.top || chip.bottom <= badge.top) : false
    return { badge: !!badge, chip: !!chip, overlap, chipRight: badge && chip ? chip.left >= badge.right : null, nameWidth: name ? Math.round(name.width) : null }
  })
}

// ---------------------------------------------------------------------------
async function run(browser, w, theme) {
  const vp = `${w}-${theme}`
  // At the further UI widths only the UI screens are taken.
  const uiOnly = !(w in WIDTHS)
  const ctx = await guardedContext(browser, w, theme)
  const page = await ctx.newPage()
  page.setDefaultTimeout(TIMEOUT)
  const errors = []
  errors.screen = 'sign-in'
  watchPage(page, errors)
  try {
    await signIn(page, ACCOUNT[w])
    const sw = await readSwitches(page)
    if (!sw) {
      record('switches', vp, 'fail', 'the app did not read its switches (app_features); nothing else was run here')
      return
    }
    switchesRead[vp] = sw
    const signInErrors = errors.filter((e) => e.screen === 'sign-in').length
    record('sign-in', vp, signInErrors ? 'fail' : 'pass', `signed in as the run's member; app console errors ${signInErrors}`)
    const on = SP005_SWITCHES.filter((k) => sw[k])
    record('switches', vp, 'pass', `on: ${on.join(', ') || 'none'}; off: ${SP005_SWITCHES.filter((k) => !sw[k]).join(', ') || 'none'}; ` +
      `also design_v2 ${sw.design_v2 ? 'on' : 'off'}, activity_centre ${sw.activity_centre ? 'on' : 'off'}, reactions ${sw.reactions ? 'on' : 'off'}, conversations ${sw.conversations ? 'on' : 'off'} (as the app reads them; never changed)`)
    const dark = theme === 'dark' ? await page.evaluate(() => document.documentElement.getAttribute('data-theme') === 'dark') : false

    // One screen: open it, look, check, capture. prepare returns a skip reason, or nothing once the screen is ready;
    // what it finds wrong it adds to problems (the screen is still captured, and its row fails).
    const screen = async (area, open, prepare) => {
      if (uiOnly && !UI_SCREENS.includes(area)) return
      const label = screenOn(area, sw) ? 'after' : 'before'
      const file = shotName(area, w, theme, label)
      const notes = [[SCREENS[area].switch, ...(SCREENS[area].also || [])].map((k) => `${k} ${sw[k] ? 'on' : 'off'}`).join(', ')]
      if (theme === 'dark') notes.push(dark ? 'dark applied' : 'dark not applied by the app (design_v2 off): shown as the app shows it')
      errors.screen = area
      const problems = []
      try {
        if (open) await open()
        const skip = prepare ? await prepare(notes, problems) : null
        if (!skip && UI_SCREENS.includes(area)) await uiChecks(page, w, notes, problems)
        if (skip) {
          record(area, vp, 'skip', [...notes, skip].join('; '))
          return
        }
        planned.add(file)
        const ok = (await screenChecks(page, w, sw, errors, area, notes)) && problems.length === 0
        await page.screenshot({ path: path.join(SHOT_DIR, file), fullPage: false }).then(() => captured.add(file), () => {})
        record(area, vp, ok ? 'pass' : 'fail', [`${file}`, ...notes, ...problems.map((p) => `FAIL: ${p}`)].join('; '))
      } catch (e) {
        planned.add(file)
        await page.screenshot({ path: path.join(SHOT_DIR, file), fullPage: false }).then(() => captured.add(file), () => {})
        record(area, vp, 'fail', [...notes, ...problems.map((p) => `FAIL: ${p}`), String(e && e.message ? e.message : e).split('\n')[0]].join('; '))
      }
    }

    // Home and the reaction.
    const openHome = async () => {
      await page.goto(appUrl('/app'))
      await homeLoaded(page)
      await settle(page)
      await page.evaluate(() => window.scrollTo(0, 0))
    }
    const feed = page.locator('[data-testid="home-feed"] article[data-testid="post"]')
    const reactionPost = feed.filter({ has: page.locator('[data-testid="reaction-split-card"], [data-testid="reaction-immersive"], [data-testid="reaction-embed"], [data-testid="reaction-identity"]') })
    await screen('home', openHome, async (notes) => {
      const found = await visible(reactionPost, TIMEOUT / 2)
      notes.push(found ? 'a reaction post is on Home' : 'no reaction post on Home (the seed makes one only while reactions is on)')
      await page.evaluate(() => window.scrollTo(0, 0))
      return null
    })
    await screen('reaction-card', openHome, async (notes, problems) => {
      const post = reactionPost.filter({ hasText: REACTOR.name }).first()
      if (!(await visible(post, TIMEOUT / 2))) return 'not covered: no reaction post on Home to show (reactions off, so the seed could make none)'
      await toTop(post)
      const split = await post.getByTestId('reaction-split-card').count()
      const embed = await post.getByTestId('reaction-embed').count()
      notes.push(`split card ${split > 0}, embedded original ${embed > 0}`)
      if (split) {
        const hd = await reactionHeader(post)
        notes.push(`header: REACTION ${hd.badge}, 50/50 ${hd.chip}${hd.chip ? `, apart ${!hd.overlap}, 50/50 to the right ${hd.chipRight}` : ''}, name width ${hd.nameWidth}px`)
        if (hd.overlap) problems.push('the REACTION identifier and the 50/50 indicator overlap')
        if (hd.chip && hd.chipRight === false) problems.push('the 50/50 indicator is not to the right of the REACTION identifier')
        if (hd.nameWidth !== null && hd.nameWidth < 24) problems.push(`the reaction creator's name is squeezed to ${hd.nameWidth}px`)
      }
      return null
    })
    await screen('reaction-pip', openHome, async (notes, problems) => {
      const immersive = page.locator('[data-testid="home-feed"] [data-testid="reaction-immersive"]').first()
      if (!(await visible(immersive, TIMEOUT / 4))) return 'not covered: no video reaction on Home (the seed writes no video); the picture in picture (locked before playback, scrolling over it, the handle drag, the bounds) is proven by the vitest tests and the local fixture recording, and is on the founder\'s own checklist'
      await toTop(immersive)
      notes.push(`layout ${await immersive.getAttribute('data-layout')}`)
      // SP-PRODUCT-005 UI corrections: the media ends above the bottom navigation; before playback the floating window
      // is locked (no move handle) and inside the video. Nothing is played or moved here (the run only looks).
      const g = await immersive.evaluate((el) => {
        const post = el.closest('article') || el
        const r = (root, s) => root.querySelector(s)?.getBoundingClientRect() || null
        const frame = r(post, '[data-testid="reaction-frame"]')
        const pip = r(post, '[data-testid="reaction-pip-hit"]')
        const bar = r(document, '[data-testid="member-bar"]')
        const hit = post.querySelector('[data-testid="reaction-pip-hit"]')
        return { frameBottom: frame ? Math.round(frame.bottom) : null, barTop: bar ? Math.round(bar.top) : null, vh: innerHeight,
          inside: frame && pip ? pip.left >= frame.left - 1 && pip.right <= frame.right + 1 && pip.top >= frame.top - 1 && pip.bottom <= frame.bottom + 1 : null,
          locked: hit ? hit.hasAttribute('data-locked') : null, handle: !!post.querySelector('[data-testid="reaction-move"]') }
      })
      const limit = g.barTop ?? g.vh
      notes.push(`media bottom ${g.frameBottom}px, bottom navigation ${g.barTop ?? 'none'}; window inside the video ${g.inside}, locked ${g.locked}, move handle ${g.handle}`)
      if (g.frameBottom !== null && g.frameBottom > limit) problems.push(`the reaction media runs under the bottom navigation (${g.frameBottom} > ${limit})`)
      if (g.inside === false) problems.push('the floating window reaches outside the video')
      if (sw.reaction_identity && (g.locked === false || g.handle)) problems.push('before playback the floating window is not locked (or a move handle shows)')
      return null
    })
    await screen('action-row', openHome, async (notes) => {
      const post = (await reactionPost.count()) ? reactionPost.first() : feed.first()
      const row = post.getByTestId('post-actions')
      await row.waitFor()
      await row.evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await sleep(400)
      const icon = await row.getByTestId('react-icon').count()
      notes.push(`reaction icon in the row ${icon > 0}`)
      return null
    })

    // A creator's profile (Maya: a post, a repost and, while reactions is on, a reaction).
    const openProfile = async () => {
      await page.goto(appUrl(`/app/u/${REACTOR.username}`))
      await settle(page)
      await page.evaluate(() => window.scrollTo(0, 0))
    }
    await screen('profile', openProfile, async (notes) => {
      const tabs = await visible(page.getByTestId('profile-tabs'), TIMEOUT / 2)
      const reactionsTab = await page.locator('#profile-tab-reactions').count()
      notes.push(`tabs ${tabs}, Reactions tab ${reactionsTab > 0}`)
      return null
    })
    await screen('profile-grid', openProfile, async (notes) => {
      const grid = page.getByTestId('profile-grid')
      const has = await visible(grid, TIMEOUT / 2)
      if (has) await toTop(grid)
      else await page.evaluate(() => window.scrollTo(0, Math.round(window.innerHeight * 0.6)))
      notes.push(has ? `grid tiles ${await grid.getByTestId('grid-tile').count()}` : 'no grid on this profile (the list as the app shows it)')
      return null
    })

    // Activity: the filter, and a conversation row.
    const feedOn = sw.activity_feed && sw.activity_centre
    const openActivity = async () => {
      await page.goto(appUrl('/app/activity'))
      await settle(page)
      await page.evaluate(() => window.scrollTo(0, 0))
    }
    await screen('activity', openActivity, async (notes) => {
      const f = await visible(page.getByTestId('activity-feed'), TIMEOUT / 2)
      notes.push(`the feed ${f}, the tabs ${await page.getByTestId('activity-tabs').count() > 0}`)
      return null
    })
    // Gated: only while the founder has turned the feed on.
    if (uiOnly) {
      // The further UI widths take no Activity screen.
    } else if (!sw.activity_feed) record('comments-filter', vp, 'skip', 'activity_feed is off: the filter is not asserted until the founder turns it on')
    else if (!sw.activity_centre) record('comments-filter', vp, 'skip', 'activity_feed is on but activity_centre is off, so the app shows no Activity feed; not asserted')
    else {
      // SP-PRODUCT-006A: with design_v2 the filter is a row of chips (buttons); without it, the select as before.
      const filter = page.getByTestId('activity-filter')
      const labels = await filter.locator('option, button').allInnerTexts().catch(() => [])
      const exact = labels.map((l) => l.trim()).includes('Comments and replies')
      record('comments-filter', vp, exact ? 'pass' : 'fail', `filter options: ${labels.map((l) => `"${l.trim()}"`).join(', ') || 'none (no filter)'}`)
    }
    await screen('activity-conversation', null, async (notes) => {
      if (feedOn) {
        const chip = page.getByTestId('activity-filter-comments')
        if (await chip.count()) await chip.click()
        else await page.getByTestId('activity-filter').selectOption('comments')
        const row = page.getByTestId('activity-row').first()
        const has = await visible(row, TIMEOUT / 2)
        if (has) await row.evaluate((el) => el.scrollIntoView({ block: 'center' }))
        notes.push(`Comments and replies chosen; a row ${has}${has ? ` (${await row.getAttribute('data-kind')})` : ''}`)
      } else {
        const tab = page.getByTestId('activity-tab-conversations')
        if (await tab.count()) {
          await tab.click()
          const row = page.getByTestId('activity-conversation').first()
          const has = await visible(row, TIMEOUT / 2)
          if (has) await row.evaluate((el) => el.scrollIntoView({ block: 'center' }))
          notes.push(`Conversations tab; a conversation row ${has}`)
        } else notes.push('no Conversations tab (conversations off): Activity as the app shows it')
      }
      await sleep(400)
      return null
    })

    // My Split, the guide (Help and getting started before guide_v2), Champions.
    await screen('my-split', async () => {
      await page.goto(appUrl('/app/split'))
      await settle(page)
      await page.evaluate(() => window.scrollTo(0, 0))
    })

    // My Split revised (live_points with split_journey): qualification progress and Your connections, read as the app
    // itself reads app_my_connections and app_my_qualification (reduced at once to a shape; nothing kept).
    const revisedOn = sw.live_points && sw.split_journey
    const answers = { connections: 'not read', qualification: 'not read' }
    const openSplit = async () => {
      const off = Promise.resolve('not asked (split_journey off)')
      const c = sw.split_journey
        ? answerOf(page, 'app_my_connections', (j) => (j && typeof j === 'object' && Array.isArray(j.relationships)
          ? { rows: j.relationships.length, inForce: j.in_force === true } : 'no relationships (null)'))
        : off
      const q = sw.split_journey
        ? answerOf(page, 'app_my_qualification', (j) => (j && typeof j === 'object' && finite(j.threshold) !== null && finite(j.threshold) > 0
          ? { threshold: finite(j.threshold), provisional: j.provisional === true } : 'no threshold (null)'))
        : off
      await page.goto(appUrl('/app/split'))
      await settle(page)
      answers.connections = await c
      answers.qualification = await q
      if (sw.split_journey) await visible(page.getByTestId('split-journey'), TIMEOUT / 2)
      await page.evaluate(() => window.scrollTo(0, 0))
    }
    const shape = (a) => (typeof a === 'string' ? a : JSON.stringify(a))
    // What My Split shows of the revised engine, and what must not show: the same in both screens.
    const splitRevised = async (notes, problems) => {
      const count = (id) => page.getByTestId(id).count()
      const journey = page.getByTestId('split-journey').first()
      const hasJourney = (await journey.count()) > 0
      const live = hasJourney ? await journey.getAttribute('data-live-points') : null
      const revised = hasJourney ? await journey.getAttribute('data-revised') : null
      const conn = page.getByTestId('split-connections').first()
      const hasConn = (await conn.count()) > 0
      const connInForce = hasConn ? await conn.getAttribute('data-in-force') : null
      const c = {
        rows: await count('split-connection'), empty: await count('split-connections-empty'), multipliers: await count('split-connection-multiplier'),
        earn: await count('split-connection-earn'), promise: await count('split-promise'), rules: await count('split-revised-rules'),
        activeDays: await count('split-journey-active-days'),
      }
      const goal = hasJourney ? flat(await page.getByTestId('split-journey-goal').first().innerText().catch(() => '')) : ''
      notes.push(`journey ${hasJourney ? `live points ${live}, revised ${revised}` : 'absent'}; Your connections ${hasConn ? `in force ${connInForce}, rows ${c.rows}${c.empty ? ' (empty state)' : ''}, multipliers ${c.multipliers}, earn rates ${c.earn}` : 'absent'}; ` +
        `promise ${c.promise > 0}, revised rules ${c.rules > 0}, active-day line ${c.activeDays > 0}; goal "${goal.slice(0, 80)}"; app_my_connections ${shape(answers.connections)}; app_my_qualification ${shape(answers.qualification)}`)
      if (!sw.split_journey && (hasJourney || hasConn)) problems.push('split_journey is off but the journey or Your connections shows')
      if (!sw.live_points) {
        const shown = [live === 'on' && 'the journey reads live points', revised === 'in-force' && 'the revised engine in force', connInForce === 'true' && 'Your connections in force',
          c.multipliers && 'multipliers', c.earn && 'earn rates', c.promise && 'the member promise', c.rules && 'the revised rules', c.activeDays && 'the qualification active-day line'].filter(Boolean)
        if (shown.length) problems.push(`live_points is off but My Split shows ${shown.join(', ')}`)
      }
      if (!revisedOn) return { hasConn, c, inForce: false }
      if (!hasJourney) problems.push('live_points and split_journey are on but My Split shows no journey')
      else if (live !== 'on') problems.push(`the journey does not read live points (data-live-points ${live})`)
      const a = answers.connections
      const inForce = typeof a === 'object' && a.inForce
      if (typeof a !== 'object') problems.push(`app_my_connections gave no relationships (${a})`)
      else if (!hasConn) problems.push('app_my_connections answered but Your connections does not show')
      else if (a.rows === 0 ? c.empty !== 1 : c.rows !== Math.min(a.rows, 5)) problems.push(`Your connections shows ${c.rows} row(s)${c.empty ? ' and its empty state' : ''} for ${a.rows} relationship(s)`)
      if (inForce && (revised !== 'in-force' || connInForce !== 'true' || c.multipliers !== c.rows || c.earn !== c.rows)) {
        problems.push(`the server says the revised engine is in force but My Split shows revised ${revised}, multipliers ${c.multipliers} and earn rates ${c.earn} for ${c.rows} row(s)`)
      }
      if (typeof a === 'object' && !inForce && (c.multipliers || c.earn)) problems.push('the server says the revised engine is not in force but multipliers show')
      const q = answers.qualification
      if (typeof q !== 'object') problems.push(`app_my_qualification gave no qualification progress (${q})`)
      else if (!/\bqualify\b/.test(goal) || !(goal.match(/\d[\d,]*(?:\.\d+)?/g) || []).map((n) => Number(n.replace(/,/g, ''))).includes(q.threshold)) {
        problems.push(`the goal is not qualification toward app_my_qualification's ${q.threshold} CP ("${goal.slice(0, 80)}")`)
      }
      return { hasConn, c, inForce }
    }
    await screen('my-split-qualification', openSplit, async (notes, problems) => {
      await splitRevised(notes, problems)
      const hero = page.getByTestId('split-journey-hero').first()
      if (await hero.count()) await toTop(hero)
      return null
    })
    let multipliersCovered = null
    await screen('my-split-connections', openSplit, async (notes, problems) => {
      const r = await splitRevised(notes, problems)
      if (revisedOn) multipliersCovered = r.inForce
      const conn = page.getByTestId('split-connections').first()
      if (r.hasConn) await toTop(conn)
      return null
    })
    // SP-PRODUCT-005 UI corrections: Earn more points, as the member's own My Split shows it.
    await screen('my-split-earn', openSplit, async (notes, problems) => {
      if (!sw.split_journey) return 'not covered: split_journey is off, so My Split shows no Earn more points section (today\'s My Split)'
      const earn = page.getByTestId('split-earn-more').first()
      const paused = await page.getByTestId('split-next-paused').count()
      if (!(await visible(earn, TIMEOUT / 2))) {
        if (paused) {
          notes.push('earning paused for this account: the paused note shows instead')
          return null
        }
        problems.push('split_journey is on but My Split shows no Earn more points section')
        return null
      }
      await toTop(earn)
      const keys = await earn.getByTestId('split-earn-card').evaluateAll((els) => els.map((e) => e.getAttribute('data-card')))
      const text = flat(await earn.innerText().catch(() => ''))
      notes.push(`cards ${keys.join(', ')}`)
      for (const k of ['connect', 'engage', 'invite']) if (!keys.includes(k)) problems.push(`no ${k} card`)
      if (!/\b10 CP per qualified referral\b/.test(text)) problems.push('the Invite card does not say 10 CP per qualified referral')
      const revised = await page.getByTestId('split-journey').first().getAttribute('data-revised').catch(() => null)
      if (revised !== 'in-force' && /\d(?:\.\d+)?x\b|multiplier/i.test(text)) problems.push('the revised engine is not in force but Earn more points names a multiplier')
      if (/CA\$|\$\d|cash value of/i.test(text)) problems.push('Earn more points names money')
      return null
    })
    // The Staging-only sample preview, each example: its banner always on screen, never the member's own points.
    const openPreview = (example) => async () => {
      await page.goto(appUrl(`/app/split?preview=${example}`))
      await settle(page)
      await page.evaluate(() => window.scrollTo(0, 0))
    }
    const previewShown = (example) => async (notes, problems) => {
      if (!sw.split_journey) return 'not covered: split_journey is off, so My Split shows no journey and no preview'
      const banner = page.getByTestId('split-preview-banner').first()
      const shown = await visible(banner, TIMEOUT / 2)
      const journey = page.getByTestId('split-journey').first()
      const revised = await journey.getAttribute('data-revised').catch(() => null)
      if (!shown) {
        if (revised === 'in-force') return 'not covered: the revised engine is in force for this account, so My Split shows the member\'s own points and no preview (as designed)'
        problems.push('the Staging build shows no "Preview with sample data" for ?preview= while the revised engine is not in force')
        return null
      }
      const text = flat(await banner.innerText().catch(() => ''))
      const ex = await journey.getAttribute('data-example').catch(() => null)
      const live = await journey.getAttribute('data-live-points').catch(() => null)
      notes.push(`banner shown, example ${ex}, data-live-points ${live}`)
      if (!text.includes(PREVIEW_BANNER)) problems.push('the preview banner does not say it is sample data with no cash value')
      if (ex !== example) problems.push(`the preview shows example ${ex}, not ${example}`)
      if (live !== 'preview') problems.push('the preview is not marked as a preview (data-live-points)')
      const box = await banner.boundingBox()
      if (!box || box.y < 0 || box.y > (await page.evaluate(() => innerHeight))) problems.push('the preview banner is not on screen')
      return null
    }
    await screen('my-split-preview-new', openPreview('new'), previewShown('new'))
    await screen('my-split-preview-progressing', openPreview('progressing'), previewShown('progressing'))
    await screen('my-split-preview-established', openPreview('established'), previewShown('established'))
    if (revisedOn && multipliersCovered === false) {
      record('split-multipliers', vp, 'skip', `not covered: live_points and split_journey are on, but app_my_connections says the revised engine is not in force (sim.loyalty_cp_settings.engine is not 'revised'), so no multiplier shows, as designed; the relationships were asserted`)
    }

    await screen('guide', async () => {
      await page.goto(appUrl(sw.guide_v2 ? '/app/guide' : '/app/help'))
      await settle(page)
      await page.evaluate(() => window.scrollTo(0, 0))
    }, async (notes) => {
      notes.push(sw.guide_v2 ? `the guide page ${await page.getByTestId('guide-page').count() > 0}` : 'guide_v2 off: Help and getting started, where the guidance is today')
      return null
    })
    // Community Champions, Overall (as before) and by category (champions_periods): the control, each board or its
    // empty state, and never referral points. Choosing a tab happens in the page; the opt-in is never touched.
    const openChampions = async () => {
      await page.goto(appUrl('/app/split/champions'))
      await settle(page)
      await page.evaluate(() => window.scrollTo(0, 0))
    }
    const noticeNote = CHAMPIONS_NOTICE === 'awaiting' ? 'notice: AWAITING THE FOUNDER\'S NOTICE VERSION (nobody can read a board yet)'
      : CHAMPIONS_NOTICE ? `notice: ${CHAMPIONS_NOTICE}` : 'notice: not read'
    const championsBoard = (category) => async (notes, problems) => {
      const p = page.getByTestId('champions-page').first()
      const shown = await visible(p, TIMEOUT / 2)
      if (!shown) {
        if (category !== 'overall') return `not covered: no Champions page (community_champions ${sw.community_champions ? 'on, but the page did not show' : 'off'})`
        notes.push('no Champions board (community_champions off): as the app shows it')
        if (sw.community_champions) problems.push('community_champions is on but the Champions page did not show')
        return null
      }
      notes.push(`the board${(await p.getAttribute('data-periods')) === 'true' ? ', with periods' : ''}`)
      const control = page.getByTestId('champions-categories')
      const hasControl = await visible(control, sw.champions_periods ? TIMEOUT / 2 : TIMEOUT / 8)
      const tabs = hasControl ? (await control.getByRole('tab').allInnerTexts()).map(flat) : []
      notes.push(`category control ${hasControl ? tabs.map((t) => `"${t}"`).join(' | ') : 'absent'}`)
      if (!sw.champions_periods) {
        if (hasControl) problems.push('champions_periods is off but the Overall / Top Creators / Top Supporters control shows')
        if (category !== 'overall') notes.push('champions_periods off: no categories, the board as today')
      } else if (!hasControl) {
        problems.push('champions_periods is on but there is no Overall / Top Creators / Top Supporters control (app_champions_category missing, or the period board fell back)')
      } else {
        if (JSON.stringify(tabs) !== JSON.stringify(Object.values(CHAMPIONS_CATEGORIES))) problems.push(`the control offers ${tabs.join(' | ')}, not ${Object.values(CHAMPIONS_CATEGORIES).join(' | ')}`)
        const tab = control.getByRole('tab', { name: CHAMPIONS_CATEGORIES[category], exact: true })
        if (category !== 'overall') await tab.click()
        const board = page.locator(`[data-testid="champions-board"][data-category="${category}"]`)
        if (!(await visible(board, TIMEOUT / 2))) problems.push(`${CHAMPIONS_CATEGORIES[category]} did not open (its board is unavailable here)`)
        else {
          if ((await tab.getAttribute('aria-selected')) !== 'true') problems.push(`${CHAMPIONS_CATEGORIES[category]} is not the chosen tab`)
          const list = board.getByTestId('champions-list')
          const empty = board.getByTestId('champions-empty')
          if (!(await visible(list.or(empty), TIMEOUT / 2))) problems.push(`${CHAMPIONS_CATEGORIES[category]} shows neither its board nor its empty state`)
          else if (await empty.count()) {
            notes.push(`${CHAMPIONS_CATEGORIES[category]}: the empty state "${flat(await empty.locator('p').first().innerText())}" (${await empty.getAttribute('data-reason')})`)
            if ((await empty.getAttribute('data-category')) !== category) problems.push(`the empty state is ${await empty.getAttribute('data-category')}'s, not ${category}'s`)
          } else notes.push(`${CHAMPIONS_CATEGORIES[category]}: ${await list.locator('li').count()} row(s)`)
        }
      }
      // Referral points count on no board (founder decision Dec 18): nothing on the board names them.
      const boardText = flat(await page.getByTestId('champions-board').first().innerText().catch(() => ''))
      const referral = (boardText.match(/[^.]{0,40}\breferr\w*[^.]{0,40}/i) || [])[0]
      notes.push(`referral points on the board: ${referral ? `"${referral}"` : 'none'}`)
      if (referral) problems.push('the board mentions referrals')
      if (sw.champions_periods) notes.push(noticeNote)
      await page.evaluate(() => window.scrollTo(0, 0))
      return null
    }
    await screen('champions', openChampions, championsBoard('overall'))
    await screen('champions-creators', openChampions, championsBoard('creators'))
    await screen('champions-supporters', openChampions, championsBoard('supporters'))

    // Reaction permanence: the creator's setting (shown, never changed) and a reaction card's original-state label.
    await screen('permanence-setting', async () => {
      await page.goto(appUrl('/app/settings/privacy'))
      await settle(page)
      await page.evaluate(() => window.scrollTo(0, 0))
    }, async (notes, problems) => {
      const panel = page.getByTestId('permanence-setting').first()
      const label = page.getByText(PERMANENCE_LABEL, { exact: true })
      if (!sw.reaction_permanence) {
        const n = (await panel.count()) + (await label.count())
        notes.push(`reaction_permanence off: "${PERMANENCE_LABEL}" ${n ? 'SHOWN' : 'not shown, as today'}`)
        if (n) problems.push(`reaction_permanence is off but "${PERMANENCE_LABEL}" shows`)
        return null
      }
      if (!(await visible(panel, TIMEOUT / 2))) {
        problems.push(`reaction_permanence is on but "${PERMANENCE_LABEL}" is not on the creator's privacy settings`)
        return null
      }
      const toggle = panel.getByTestId('permanence-setting-toggle')
      const version = await panel.getAttribute('data-notice-version')
      notes.push(`"${PERMANENCE_LABEL}" shown: ${await toggle.isChecked() ? 'on' : 'off'} (never changed here), can be changed ${await toggle.isEnabled()}, notice version ${version}`)
      if (!(await label.count())) problems.push(`the setting is not labelled exactly "${PERMANENCE_LABEL}"`)
      if (version !== PERMANENCE_NOTICE_VERSION) problems.push(`the setting's notice version is ${version}, not ${PERMANENCE_NOTICE_VERSION}`)
      await toTop(panel)
      return null
    })
    await screen('reaction-original-state', openHome, async (notes, problems) => {
      const marks = page.locator('[data-testid="home-feed"]').locator(ORIGINAL_STATE_MARKS)
      const n = await marks.count()
      if (!sw.reaction_permanence) {
        if (n) {
          problems.push(`reaction_permanence is off but ${n} original-state label(s) show on Home`)
          await toTop(marks.first())
          return null
        }
        record('permanence-labels', vp, 'pass', 'reaction_permanence off: no original-state label on Home (the reaction card as today)')
        return 'not covered: the seed has no reaction whose original was deleted or removed (it deletes nothing), so there is no card to show before'
      }
      if (!n) return 'not covered: the seed has no reaction whose original was deleted or removed (it deletes nothing), so no original-state label can show; on the founder\'s checklist'
      const m = marks.first()
      notes.push(`${n} label(s); the first ${await m.getAttribute('data-testid')} (${await m.getAttribute('data-permanence')}${(await m.getAttribute('data-reason')) ? `, ${await m.getAttribute('data-reason')}` : ''}): "${flat(await m.innerText()).slice(0, 120)}"`)
      await toTop(m)
      return null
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
    record('bypass', 'all', b, detail)
    if (b !== 'pass') throw new Error('the protection bypass does not work as expected; nothing else was run')
    browser = await chromium.launch()
    for (const w of Object.keys(ALL_WIDTHS).sort((a, b) => Number(a) - Number(b))) {
      for (const theme of THEMES) {
        try {
          await run(browser, w, theme)
        } catch (e) {
          record('run', `${w}-${theme}`, 'fail', String(e && e.message ? e.message : e).split('\n')[0])
        }
      }
    }
  } catch (e) {
    record('run', 'all', 'fail', String(e && e.message ? e.message : e).split('\n')[0])
  } finally {
    if (browser) await browser.close().catch(() => {})
  }
  // The switches must read the same throughout, or a set mixes before and after.
  const seen = [...new Set(Object.values(switchesRead).map((s) => JSON.stringify(s)))]
  if (seen.length > 1) record('switches-steady', 'all', 'fail', 'the switches changed during the run, so the set mixes before and after; run it again')
  const first = Object.values(switchesRead)[0]
  const state = (k) => (first ? (first[k] ? 'on' : 'off') : 'not read')
  // The leaderboard's notice version, as the readiness check read it: awaiting the founder is neither a pass nor a failure.
  if (CHAMPIONS_NOTICE === 'awaiting') {
    record('champions-notice', 'all', 'skip', 'AWAITING THE FOUNDER\'S NOTICE VERSION: no privacy notice version is recorded as covering the leaderboard (ops.champions_privacy_versions is empty; 20270129550000), so nobody can read a Champions board yet and each board can only show its empty state. Not a failure: the founder records the approved version')
  } else if (CHAMPIONS_NOTICE === 'recorded') {
    record('champions-notice', 'all', 'pass', 'the founder has recorded a notice version covering the leaderboard (ops.champions_privacy_versions); the run\'s accounts are tester-cohort members, whom Champions always leaves out, so their boards still show the empty state')
  } else if (CHAMPIONS_NOTICE === 'not-applied') {
    record('champions-notice', 'all', 'skip', 'not covered: 20270129550000 (ops.champions_privacy_versions) is not applied here')
  } else record('champions-notice', 'all', 'skip', 'not covered: the readiness check gave no notice state (SP005_CHAMPIONS_NOTICE), so whether the board awaits the founder\'s notice version is not known')
  // Not reachable by the run's accounts: on the founder's own checklist.
  record('founder-dashboard', 'all', 'skip', `not covered: founder_intelligence ${state('founder_intelligence')}; the founder dashboard is in the founder's own Insights (Operations) and app_founder_intelligence answers the founder only, so the run's tester-cohort member accounts cannot reach it; on the founder's checklist`)
  record('sequenced-mentions', 'all', 'skip', `not covered: sequenced_mentions ${state('sequenced_mentions')}; it needs a sequenced reaction with an @mention in a line of text, which the seed does not write and this read-only run cannot publish; on the founder's checklist`)
  const missing = [...planned].filter((n) => !captured.has(n))
  record('screens', 'all', missing.length || !planned.size ? 'fail' : 'pass', missing.length ? `not captured: ${missing.join(', ')}`
    : `all ${planned.size} planned screenshots captured in screens/ (of ${PLANNED_SCREENSHOTS} in the plan; the rest are the SKIP rows, not covered)`)
  if (switchWrites.length) record('switches-untouched', 'all', 'fail', `a request to change a switch was refused locally: ${[...new Set(switchWrites)].join(', ')}`)
  else record('switches-untouched', 'all', 'pass', 'no request to change a switch was made')
  if (offHost.length) record('host', 'all', 'fail', [...new Set(offHost)].join('; '))
  else record('host', 'all', 'pass', `every page stayed on ${STAGING_HOST}; the bypass header went to it only`)

  const areas = Object.keys(SCREENS)
  // Rows that belong beside a screen.
  const BESIDE = { 'comments-filter': 'activity', 'split-multipliers': 'my-split-connections', 'champions-notice': 'champions-supporters', 'permanence-labels': 'reaction-original-state' }
  const order = (r) => (r === 'bypass' ? -3 : r === 'switches' ? -2 : r === 'sign-in' ? -1 : areas.includes(r) ? areas.indexOf(r) : BESIDE[r] ? areas.indexOf(BESIDE[r]) + 0.5 : 99)
  results.sort((a, b) => order(a.row) - order(b.row) || a.viewport.localeCompare(b.viewport, 'en', { numeric: true }))
  const failed = results.filter((r) => r.outcome === 'fail').length
  const skipped = results.filter((r) => r.outcome === 'skip').length
  const switchMd = first
    ? ['| Switch | As the app reads it | Screens named |', '|---|---|---|',
        ...SP005_SWITCHES.map((k) => `| ${k} | ${first[k] ? 'ON' : 'off'} | ${areas.filter((a) => SCREENS[a].switch === k || (SCREENS[a].also || []).includes(k))
          .map((a) => `${a} (${screenOn(a, first) ? 'after' : 'before'}${SCREENS[a].also ? `; with ${[SCREENS[a].switch, ...SCREENS[a].also].filter((x) => x !== k).join(', ')}` : ''})`).join(', ') || '(none here)'} |`)].join('\n')
    : 'The switches could not be read.'
  const md = ['| Check | Width and theme | Result | What was checked and seen |', '|---|---|---|---|',
    ...results.map((r) => `| ${r.row}${SCREENS[r.row] ? `: ${SCREENS[r.row].shows}` : ''} | ${r.viewport} | ${r.outcome.toUpperCase()} | ${r.detail.replace(/\|/g, '\\|')} |`)].join('\n')
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ switches: first || null, championsNotice: CHAMPIONS_NOTICE, planned: PLANNED_SCREENSHOTS, screenshots: [...captured].sort(), results }, null, 2))
  fs.writeFileSync(path.join(OUT, 'results.md'), `#### SP-PRODUCT-005 switches (read only; only the founder changes them)\n\n${switchMd}\n\n#### Checks and screenshots\n\n${md}\n`)
  console.log(`\n${switchMd}\n\n${md}\n`)
  console.log(failed ? `SP-PRODUCT-005 HOSTED SCREENSHOTS AND CHECKS: FAIL (${failed} failed${skipped ? `, ${skipped} not covered` : ''})`
    : `SP-PRODUCT-005 HOSTED SCREENSHOTS AND CHECKS: PASS${skipped ? ` (${skipped} not covered)` : ''}`)
  process.exit(failed ? 1 : 0)
})()
