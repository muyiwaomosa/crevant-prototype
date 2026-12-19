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
 * Not covered by this run, reported as SKIP rows with the reason, not failures: a reaction's video picture in picture
 * (the seed writes no video; it is captured if Home shows a video reaction), the reaction card while the seed
 * could make no reaction (reactions off), a reaction card's original-state label (the seed deletes no original), the
 * founder dashboard (founder_intelligence: the founder's own Insights, which the run's member accounts cannot reach)
 * and @mentions in sequenced reactions (sequenced_mentions: the seed writes no sequenced reaction and the run publishes
 * nothing). Those are on the founder's own checklist.
 *
 * The review member's screens (review-*: Champions, My Split's qualification and connections, a recorded video reaction's
 * picture in picture, a reaction whose original was deleted, and a sequenced reaction's line with an @mention), only
 * while the SP-PRODUCT-005 review data is present on Staging (scripts/db/staging-review-data.sql, the workflow "Staging
 * review data"): the readiness check reads it without changing it (SP005_REVIEW_DATA, SP005_REVIEW_MEDIA), and the
 * workflow gives the review member Gita Raman (review-07@sp005-review.invalid, an ordinary member, not a tester) this
 * run's password for the run only. Signed in as her, the boards are populated by the review members who opted in
 * (and never show one who did not), My Split shows her relationships at different multipliers and her progress toward
 * qualification, and the reactions show as a member sees them. When the review data is absent the run is as before,
 * and each review screen is one SKIP row saying so; with it present, sequenced mentions are covered by
 * review-sequenced-mention. The founder dashboard is reviewed by the founder himself (founder-only; never a test account).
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
 * Changes on staging: none of its own (the review member's password is given and cleared by the workflow). It only signs in as the run's accounts and looks: it publishes, follows, likes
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
const THEMES = ['light', 'dark']
// The SP-PRODUCT-005 switches, recorded as the app reads them; never changed.
const SP005_SWITCHES = ['reaction_identity', 'profile_reactions', 'activity_feed', 'split_journey', 'guide_v2', 'community_champions',
  'champions_periods', 'live_points', 'reaction_permanence', 'founder_intelligence', 'sequenced_mentions']
// Read too, to explain what is shown (never required): dark mode needs design_v2; the Activity feed needs activity_centre.
const CONTEXT_SWITCHES = ['design_v2', 'activity_centre', 'reactions', 'conversations', 'mentions']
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
  guide: { switch: 'guide_v2', shows: 'the guide (after) or Help and getting started (before)' },
  champions: { switch: 'champions_periods', shows: 'Community Champions, the leaderboard (Overall)' },
  'champions-creators': { switch: 'champions_periods', shows: 'Community Champions: Top Creators, or its empty state' },
  'champions-supporters': { switch: 'champions_periods', shows: 'Community Champions: Top Supporters, or its empty state' },
  'permanence-setting': { switch: 'reaction_permanence', shows: 'the creator\'s privacy settings: "Keep reactions if you delete a post"' },
  'reaction-original-state': { switch: 'reaction_permanence', shows: 'a reaction card\'s original-state label (only if Home shows one)' },
  // As the review member Gita Raman (scripts/db/staging-review-data.sql), only while the review data is present.
  'review-champions': { switch: 'champions_periods', review: true, shows: 'as the review member Gita: Community Champions, Overall, with the review members who opted in' },
  'review-my-split-qualification': { switch: 'live_points', also: ['split_journey'], review: true, shows: 'as Gita: qualification progress, partway to the threshold' },
  'review-my-split-connections': { switch: 'live_points', also: ['split_journey'], review: true, shows: 'as Gita: Your connections, one relationship at each multiplier tier' },
  'review-reaction-pip': { switch: 'reaction_identity', review: true, shows: 'as Gita: Dayo\'s recorded video reaction to Ada\'s video post, its picture in picture' },
  'review-reaction-original-state': { switch: 'reaction_permanence', review: true, shows: 'as Gita: Bola\'s reaction whose original Dayo deleted' },
  'review-sequenced-mention': { switch: 'sequenced_mentions', review: true, shows: 'as Gita: Bola\'s sequenced reaction, its line mentioning @gita_reads' },
}
const shotName = (area, w, theme, label) => `${area}-${w}-${theme}-${label}.png`
// A screen is "after" only while its switch and every switch it also names are on.
const screenOn = (area, sw) => [SCREENS[area].switch, ...(SCREENS[area].also || [])].every((k) => sw[k] === true)
// Every screenshot the plan holds: each screen at each width and theme (those a run cannot show are SKIP rows).
const PLANNED_SCREENSHOTS = Object.keys(WIDTHS).length * THEMES.length * Object.keys(SCREENS).length
// The leaderboard categories, in the order the app offers them (src/app/champions.tsx CATEGORIES).
const CHAMPIONS_CATEGORIES = { overall: 'Overall', creators: 'Top Creators', supporters: 'Top Supporters' }
// The creator's permanence setting and its notice version (src/app/reactionPermanence.tsx).
const PERMANENCE_LABEL = 'Keep reactions if you delete a post'
const PERMANENCE_NOTICE_VERSION = 'permanence-draft-1'
// A reaction card's original-state labels (reaction_permanence): kept original, its note, or the neutral removed line.
const ORIGINAL_STATE_MARKS = '[data-testid="reaction-permanence-note"], [data-testid="reaction-original-gone"], [data-testid="reaction-kept-original"]'
// The founder's notice version for the leaderboard, as the readiness check read it (never the versions themselves).
const CHAMPIONS_NOTICE = ['awaiting', 'recorded', 'not-applied'].includes(process.env.SP005_CHAMPIONS_NOTICE) ? process.env.SP005_CHAMPIONS_NOTICE : null
// The review data (scripts/db/staging-review-data.sql), as its read-only check reported it (set by the workflow):
// present (every review account and application), partial or absent; and its pictures and videos.
const REVIEW_STATES = ['present', 'partial', 'absent']
const REVIEW_DATA = REVIEW_STATES.includes(process.env.SP005_REVIEW_DATA) ? process.env.SP005_REVIEW_DATA : null
const REVIEW_MEDIA = REVIEW_STATES.includes(process.env.SP005_REVIEW_MEDIA) ? process.env.SP005_REVIEW_MEDIA : null
// Gita Raman, the review member the hosted run signs in as (the workflow gives her this run's password and clears it).
const REVIEW_ACCOUNT = 'review-07@sp005-review.invalid'
// What the review data writes, found on Gita's Home by its words.
const REVIEW_TEXT = {
  recorded: 'That stir at 0:03 is the whole secret.',
  deleted: 'Did this between sessions and my legs are still shaking. Respect.',
  sequenced: 'Cooking-session soundtrack, take two.',
  mention: '@gita_reads',
}
// The review members who do not opt in to Champions: never on a board.
const REVIEW_NOT_SHOWN = ['Femi Cole', 'Kemi Adeyemi', 'Musa Ibrahim', 'Omar Tahir', 'Pia Laine']
// While live_points is off nothing may claim a 50/50 split or earning on a reaction or the creator side.
const LIVE_ONLY_TEXT = [/\b50\s*\/\s*50\b/, /\b50\s*[-\u2013]\s*50\b/, /\bfifty[- ]fifty\b/i, /\bcreator side\b/i,
  /\bpoints from this reaction\b/i, /\breaction (?:authors?|creators?) earns?\b/i, /\bearn(?:s|ed|ings)?\b[^.]{0,40}\bfrom (?:this |your |a |each )?reactions?\b/i]
const LIVE_ONLY_TESTIDS = ['reaction-split-badge', 'reaction-split-explanation', 'reaction-points-note']

if (process.argv.includes('--list')) {
  const files = Object.keys(WIDTHS).flatMap((w) => THEMES.flatMap((t) => Object.keys(SCREENS).map((a) => shotName(a, w, t, '{before|after}'))))
  console.log(JSON.stringify({ widths: WIDTHS, themes: THEMES, switches: SP005_SWITCHES, screens: SCREENS, planned: PLANNED_SCREENSHOTS, files }, null, 2))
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
  const ctx = await browser.newContext({ ...WIDTHS[w], colorScheme: theme, serviceWorkers: 'block', locale: 'en-CA' })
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

// One screen, for one signed-in page at one width and theme.
function makeScreen({ page, w, theme, sw, errors, vp, dark }) {
  // One screen: open it, look, check, capture. prepare returns a skip reason, or nothing once the screen is ready;
  // what it finds wrong it adds to problems (the screen is still captured, and its row fails).
  return async (area, open, prepare) => {
    const label = screenOn(area, sw) ? 'after' : 'before'
    const file = shotName(area, w, theme, label)
    const notes = [[SCREENS[area].switch, ...(SCREENS[area].also || [])].map((k) => `${k} ${sw[k] ? 'on' : 'off'}`).join(', ')]
    if (theme === 'dark') notes.push(dark ? 'dark applied' : 'dark not applied by the app (design_v2 off): shown as the app shows it')
    errors.screen = area
    const problems = []
    try {
      if (open) await open()
      const skip = prepare ? await prepare(notes, problems) : null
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
}
// My Split revised (live_points with split_journey) for one page: opening it while reading the app's own answers,
// and what it shows of the revised engine. Used by the run's member and by the review member.
function splitTools(page, sw) {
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
    if (!revisedOn) return { hasConn, c, inForce: false, answer: answers.connections }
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
    return { hasConn, c, inForce, answer: answers.connections }
  }
  return { revisedOn, openSplit, splitRevised }
}
// Community Champions for one page: opening it, and one category's board checked.
function championsTools(page, sw) {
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
  return { openChampions, championsBoard }
}

// ---------------------------------------------------------------------------
async function run(browser, w, theme) {
  const vp = `${w}-${theme}`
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

    const screen = makeScreen({ page, w, theme, sw, errors, vp, dark })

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
    await screen('reaction-card', openHome, async (notes) => {
      const post = reactionPost.filter({ hasText: REACTOR.name }).first()
      if (!(await visible(post, TIMEOUT / 2))) return 'not covered: no reaction post on Home to show (reactions off, so the seed could make none)'
      await toTop(post)
      const split = await post.getByTestId('reaction-split-card').count()
      const embed = await post.getByTestId('reaction-embed').count()
      notes.push(`split card ${split > 0}, embedded original ${embed > 0}`)
      return null
    })
    await screen('reaction-pip', openHome, async (notes) => {
      const immersive = page.locator('[data-testid="home-feed"] [data-testid="reaction-immersive"]').first()
      if (!(await visible(immersive, TIMEOUT / 4))) return 'not covered: no video reaction on Home (the seed writes no video); the picture in picture is on the founder\'s own checklist'
      await toTop(immersive)
      notes.push(`layout ${await immersive.getAttribute('data-layout')}`)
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
    if (!sw.activity_feed) record('comments-filter', vp, 'skip', 'activity_feed is off: the filter is not asserted until the founder turns it on')
    else if (!sw.activity_centre) record('comments-filter', vp, 'skip', 'activity_feed is on but activity_centre is off, so the app shows no Activity feed; not asserted')
    else {
      const labels = await page.getByTestId('activity-filter').locator('option').allInnerTexts().catch(() => [])
      const exact = labels.map((l) => l.trim()).includes('Comments and replies')
      record('comments-filter', vp, exact ? 'pass' : 'fail', `filter options: ${labels.map((l) => `"${l.trim()}"`).join(', ') || 'none (no filter)'}`)
    }
    await screen('activity-conversation', null, async (notes) => {
      if (feedOn) {
        await page.getByTestId('activity-filter').selectOption('comments')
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

    // My Split revised (live_points with split_journey), shared with the review member's screens (splitTools).
    const { revisedOn, openSplit, splitRevised } = splitTools(page, sw)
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
    const { openChampions, championsBoard } = championsTools(page, sw)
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
// The review member's screens (only while the review data is present): signed in as Gita Raman, an ordinary member
// of the review data, so the boards, the qualification progress, the relationships and the reactions show as a real
// member sees them. Looks only: it opens a sequenced reaction's player, as reading it does, and changes nothing.
async function findOnHome(page, text) {
  const post = page.locator('[data-testid="home-feed"] article[data-testid="post"]').filter({ hasText: text }).first()
  for (let i = 0; i < 8 && !(await post.count()); i++) {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await sleep(1200)
  }
  return (await post.count()) ? post : null
}
async function runReview(browser, w, theme) {
  const vp = `${w}-${theme}`
  const ctx = await guardedContext(browser, w, theme)
  const page = await ctx.newPage()
  page.setDefaultTimeout(TIMEOUT)
  const errors = []
  errors.screen = 'review-sign-in'
  watchPage(page, errors)
  try {
    await signIn(page, REVIEW_ACCOUNT)
    const sw = await readSwitches(page)
    if (!sw) {
      record('review-sign-in', vp, 'fail', 'signed in as the review member, but the app did not read its switches (app_features); no review screen was taken here')
      return
    }
    switchesRead[`review-${vp}`] = sw
    const signInErrors = errors.filter((e) => e.screen === 'review-sign-in').length
    record('review-sign-in', vp, signInErrors ? 'fail' : 'pass', `signed in as the review member Gita Raman; app console errors ${signInErrors}`)
    const dark = theme === 'dark' ? await page.evaluate(() => document.documentElement.getAttribute('data-theme') === 'dark') : false
    const screen = makeScreen({ page, w, theme, sw, errors, vp, dark })

    // Champions: the Overall board, populated by the review members who opted in, and never one who did not.
    const { openChampions, championsBoard } = championsTools(page, sw)
    await screen('review-champions', openChampions, async (notes, problems) => {
      const skip = await championsBoard('overall')(notes, problems)
      if (skip) return skip
      const rows = await page.getByTestId('champions-list').first().locator('li').count()
      const text = flat(await page.getByTestId('champions-page').first().innerText().catch(() => ''))
      const shownAnyway = REVIEW_NOT_SHOWN.filter((n) => text.includes(n))
      notes.push(`review board rows ${rows}; members who did not opt in shown: ${shownAnyway.join(', ') || 'none'}`)
      if (shownAnyway.length) problems.push(`members who did not opt in show on the board: ${shownAnyway.join(', ')}`)
      if (sw.community_champions && CHAMPIONS_NOTICE === 'recorded' && rows === 0) problems.push('the review data is present and the notice version is recorded, but the Overall board is empty')
      if (CHAMPIONS_NOTICE !== 'recorded') notes.push('not asserted populated: no notice version covering the leaderboard is recorded, so nobody can read a board yet')
      return null
    })

    // My Split revised: Gita has five relationships, one at each multiplier tier, and is partway to qualification.
    const { revisedOn, openSplit, splitRevised } = splitTools(page, sw)
    const reviewSplit = async (notes, problems) => {
      const r = await splitRevised(notes, problems)
      if (!revisedOn) return r
      if (typeof r.answer === 'object' && r.answer.rows < 5) problems.push(`the review data gives Gita five relationships, but app_my_connections answered ${r.answer.rows}`)
      const tiers = [...new Set((await page.getByTestId('split-connection-multiplier').allInnerTexts().catch(() => [])).map(flat))]
      notes.push(`multipliers shown: ${tiers.join(', ') || 'none'}`)
      if (r.inForce && tiers.length < 2) problems.push('the revised engine is in force but Gita\'s relationships do not show different multipliers')
      return r
    }
    await screen('review-my-split-qualification', openSplit, async (notes, problems) => {
      await reviewSplit(notes, problems)
      const hero = page.getByTestId('split-journey-hero').first()
      if (await hero.count()) await toTop(hero)
      return null
    })
    await screen('review-my-split-connections', openSplit, async (notes, problems) => {
      const r = await reviewSplit(notes, problems)
      if (r.hasConn) await toTop(page.getByTestId('split-connections').first())
      return null
    })

    // The reactions, found on Gita's Home by their words.
    const openHome = async () => {
      await page.goto(appUrl('/app'))
      await homeLoaded(page)
      await settle(page)
      await page.evaluate(() => window.scrollTo(0, 0))
    }
    await screen('review-reaction-pip', openHome, async (notes, problems) => {
      const post = await findOnHome(page, REVIEW_TEXT.recorded)
      if (!post) {
        if (REVIEW_MEDIA !== 'present') return `not covered: the review data's pictures and videos are ${REVIEW_MEDIA || 'not reported'} (the workflow "Staging review data" uploads them with seed, once Staging's publishable key is in the staging environment and videos are open), so there is no recorded video reaction`
        return 'not covered: Dayo\'s recorded video reaction is not on Gita\'s Home within eight pages'
      }
      await toTop(post)
      const immersive = post.getByTestId('reaction-immersive')
      const layout = (await immersive.count()) ? await immersive.first().getAttribute('data-layout') : null
      notes.push(`Dayo's recorded reaction found; ${layout ? `immersive, layout ${layout}` : 'not immersive'}`)
      if (sw.reaction_identity && !layout) problems.push('reaction_identity is on but the video reaction is not shown immersive (picture in picture)')
      return null
    })
    await screen('review-reaction-original-state', openHome, async (notes, problems) => {
      const post = await findOnHome(page, REVIEW_TEXT.deleted)
      if (!post) return 'not covered: Bola\'s reaction to Dayo\'s deleted post is not on Gita\'s Home within eight pages (the seed reports a refusal if reactions were off when it first ran)'
      await toTop(post)
      const marks = post.locator(ORIGINAL_STATE_MARKS)
      const n = await marks.count()
      notes.push(`Bola's reaction found; original-state labels ${n}${n ? ` (${await marks.first().getAttribute('data-testid')}, ${await marks.first().getAttribute('data-permanence')})` : ''}`)
      if (sw.reaction_permanence && !n) problems.push('reaction_permanence is on but the reaction to a deleted original shows no original-state label')
      if (!sw.reaction_permanence && n) problems.push(`reaction_permanence is off but ${n} original-state label(s) show`)
      return null
    })
    await screen('review-sequenced-mention', openHome, async (notes, problems) => {
      const post = await findOnHome(page, REVIEW_TEXT.sequenced)
      if (!post) return 'not covered: Bola\'s sequenced reaction is not on Gita\'s Home within eight pages (the seed reports a refusal if reactions or take sequencing were off when it first ran)'
      await toTop(post)
      const play = post.getByTestId('sequenced-take-play').first()
      if (await play.count()) await play.click()
      const line = await visible(post.getByText(REVIEW_TEXT.mention, { exact: false }), TIMEOUT / 2)
      const links = await post.locator('[data-testid="mention-link"][href="/app/u/gita_reads"]').count()
      const linking = sw.mentions && sw.sequenced_mentions
      notes.push(`Bola's sequenced reaction found; the line with ${REVIEW_TEXT.mention} ${line ? 'shown' : 'not shown within the wait'}; mention links to Gita ${links} (mentions ${sw.mentions ? 'on' : 'off'})`)
      if (linking && line && !links) problems.push('mentions and sequenced_mentions are on but @gita_reads in the line is not a link to her profile')
      if (!linking && links) problems.push('sequenced_mentions (or mentions) is off but the line links @gita_reads')
      if (linking && !line) problems.push('the line with @gita_reads did not show when the reaction played')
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
    for (const w of Object.keys(WIDTHS)) {
      for (const theme of THEMES) {
        try {
          await run(browser, w, theme)
        } catch (e) {
          record('run', `${w}-${theme}`, 'fail', String(e && e.message ? e.message : e).split('\n')[0])
        }
        if (REVIEW_DATA !== 'present') continue
        try {
          await runReview(browser, w, theme)
        } catch (e) {
          record('review-run', `${w}-${theme}`, 'fail', String(e && e.message ? e.message : e).split('\n')[0])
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
  if (REVIEW_DATA !== 'present') {
    record('sequenced-mentions', 'all', 'skip', `not covered: sequenced_mentions ${state('sequenced_mentions')}; it needs a sequenced reaction with an @mention in a line of text, which the seed does not write and this read-only run cannot publish; on the founder's checklist`)
    // The review member's screens: only with the review data (the workflow "Staging review data", seed).
    for (const area of Object.keys(SCREENS).filter((a) => SCREENS[a].review)) {
      record(area, 'all', 'skip', `not covered: the SP-PRODUCT-005 review data is ${REVIEW_DATA || 'not reported'} on Staging (run the workflow "Staging review data" with seed), so the review member's screens were not taken`)
    }
  }
  const missing = [...planned].filter((n) => !captured.has(n))
  record('screens', 'all', missing.length || !planned.size ? 'fail' : 'pass', missing.length ? `not captured: ${missing.join(', ')}`
    : `all ${planned.size} planned screenshots captured in screens/ (of ${PLANNED_SCREENSHOTS} in the plan; the rest are the SKIP rows, not covered)`)
  if (switchWrites.length) record('switches-untouched', 'all', 'fail', `a request to change a switch was refused locally: ${[...new Set(switchWrites)].join(', ')}`)
  else record('switches-untouched', 'all', 'pass', 'no request to change a switch was made')
  if (offHost.length) record('host', 'all', 'fail', [...new Set(offHost)].join('; '))
  else record('host', 'all', 'pass', `every page stayed on ${STAGING_HOST}; the bypass header went to it only`)

  const areas = Object.keys(SCREENS)
  // Rows that belong beside a screen.
  const BESIDE = { 'comments-filter': 'activity', 'split-multipliers': 'my-split-connections', 'champions-notice': 'champions-supporters', 'permanence-labels': 'reaction-original-state',
    'review-sign-in': 'review-champions', 'review-run': 'review-champions', 'sequenced-mentions': 'review-sequenced-mention' }
  const order = (r) => (r === 'bypass' ? -3 : r === 'switches' ? -2 : r === 'sign-in' ? -1 : areas.includes(r) ? areas.indexOf(r) : BESIDE[r] ? areas.indexOf(BESIDE[r]) - (/^review-(sign-in|run)$/.test(r) ? 0.5 : -0.5) : 99)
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
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ switches: first || null, championsNotice: CHAMPIONS_NOTICE, reviewData: REVIEW_DATA, reviewMedia: REVIEW_MEDIA, planned: PLANNED_SCREENSHOTS, screenshots: [...captured].sort(), results }, null, 2))
  fs.writeFileSync(path.join(OUT, 'results.md'), `#### SP-PRODUCT-005 switches (read only; only the founder changes them)\n\n${switchMd}\n\n#### Checks and screenshots\n\n${md}\n`)
  console.log(`\n${switchMd}\n\n${md}\n`)
  console.log(failed ? `SP-PRODUCT-005 HOSTED SCREENSHOTS AND CHECKS: FAIL (${failed} failed${skipped ? `, ${skipped} not covered` : ''})`
    : `SP-PRODUCT-005 HOSTED SCREENSHOTS AND CHECKS: PASS${skipped ? ` (${skipped} not covered)` : ''}`)
  process.exit(failed ? 1 : 0)
})()
