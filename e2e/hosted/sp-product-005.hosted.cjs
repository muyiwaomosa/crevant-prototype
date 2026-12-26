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
 * activity_feed (with activity_centre) is on, Activity's filter offers exactly "All", and "Conversations" too while
 * conversations is on (SP-PRODUCT-007H: the kind filters Mentions, Reactions, Comments and replies and Follows are retired).
 * SP-PRODUCT-007G: with design_v2 on, My Split leads with the snapshot (split-snapshot): no balance repeated under the
 * header's, a bar only toward a numeric milestone the header agrees with, an "N more qualified views" action only when
 * its figures multiply out, and today's breakdown rows that are Clique members' entries (each confirmed figure an integer).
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
 * only while the revised engine is not in force, its banner always on screen). Populated My Split states cannot be
 * reproduced by the run's accounts: they are proven by the vitest fixtures and the local fixture recording, never by a
 * hosted recording (this run records screenshots only).
 *
 * SP-PRODUCT-005 real video picture in picture (before the release approval request): before the screens, the run makes
 * one real video reaction through the app as its own seeded members (no new account, no further secret): Acceptance Nia
 * Desktop publishes the committed 3 second H.264 test clip (e2e/fixtures/video/h264-720p-3s.mp4) through the app's own
 * upload path (the post-media function's begin and server check, Storage's resumable upload with the signed token,
 * app_create_post), with the member's own session as the app sends it, to the staging project's API host only; and
 * Acceptance Nia Mobile records a reaction to it in the app's own recorder (Chromium's fake camera and microphone: a
 * generated test picture, nothing real), about 12 seconds while the original is paused at 0:01, and shares it. Every
 * text says it is test data, and it is removed with the accounts (their posts, uploads and files, queued for deletion
 * by the database). Each established member follows Nia Mobile (the seed, sp005 only), so the reaction reaches Home.
 * Each step of making it is named (videoStep): a failure names the step and what it waited for, and logs the page as
 * text (the reaction screen's parts, the recorder's phase and buttons, headings, alerts, the visible text), since the
 * run's artifact may not be reachable. Before opening the original, the run waits on the server's own readiness
 * answers as the reactor (app_post_reactions take_allowed, and a playback link from post-media video-links).
 * Made only while every switch it needs is on as the app reads it (VIDEO_NEEDS; never changed here): otherwise its row
 * and the reaction-pip rows are SKIP with the reason, as before; a failure to make it while they are on fails the run.
 * Then, on the reaction-pip screen at 320, 360, 390 and 430 px, light and dark, on that reaction only (reaction_identity
 * on): the media frame keeps to its cap (58% of the viewport height, less on a short phone, never under 180 px); before
 * playback the floating window is locked; Play plays it for real (the reaction's own video in the window advances its
 * currentTime); while playing the window is unlocked with a 44 px move handle, and a drag on the handle moves it to
 * another corner, inside the video, while playback carries on; a scroll that starts on the window itself (clear of its
 * handle; a mouse wheel there, as headless Chromium's synthesized touch scrolls no page at all) scrolls the feed, leaves
 * the window where it is (no drag, no swap) and playback carries on, and a touch there may pan the feed vertically
 * (touch-action on the window and its ancestors, as a phone reads it); scrolling past it earns nothing ("Simply
 * scrolling past a video must never automatically generate Connection Points": no viewing session, no "played" view,
 * and the member's points, app_my_points and app_connection_progress, unchanged); after a pause it is locked again. At
 * the end both creators' points are read again: unchanged since the reaction was made. Founder request (Dec 24): before
 * playback the reaction in the floating window is fitted with cover and fills the window, the main picture with
 * contain, and the clip has a poster or a first-frame fragment; while playing, the original-sound control (44 px,
 * from the keyboard) goes full, lowered, muted and back to full, changing the original only, never the reaction. Extra screenshots of those
 * states: pip-real/pip-real-<width>-<theme>-<ready|playing|scrolled|paused>.png (not in the plan's count).
 *
 * Not covered by this run, reported as SKIP rows with the reason, not failures: a reaction's video picture in picture
 * while a switch it needs is off (the run then makes no video reaction), the reaction card while the seed
 * could make no reaction (reactions off), a reaction card's original-state label (the seed deletes no original), the
 * founder dashboard (founder_intelligence: the founder's own Insights, which the run's member accounts cannot reach)
 * and @mentions in sequenced reactions (sequenced_mentions: the seed writes no sequenced reaction and the run publishes
 * nothing). Those are on the founder's own checklist.
 *
 * Optional: RESULTS_DIR (default e2e-hosted-results: screens/ one screenshot per screen, width and theme, pip-real/
 * the playback states above, results.json and results.md, nothing else), SP005_TIMEOUT_MS (default 20000, each wait), SP005_CHAMPIONS_NOTICE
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
 *     are printed or saved (console errors are counted by screen, never kept; the switch answer is reduced to on or off);
 *   - the member's own session, as the app sends it to the staging project, is kept in memory for that browser context
 *     only and sent to SUPABASE_HOST only (the same calls the app makes), never printed or saved.
 *
 * Changes on staging: only the one video reaction above (its original video post and the reaction), made as the run's
 * own new members through the app and removed with them. Otherwise it signs in as the run's accounts and looks: it
 * follows, likes and comments nothing; playing the reaction, choosing Activity's filter or a tab happens in the page. What the app itself records when a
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
// Read too, never required or changed: what a recorded video reaction needs (the run makes one only while all are on).
const VIDEO_SWITCHES = ['take_v2', 'take_capture', 'take_sequencing', 'live_camera', 'video_posts', 'video_playback']
// Each screen, the switch whose state names its screenshot (before off, after on), and what it shows.
const SCREENS = {
  home: { switch: 'reaction_identity', shows: 'Home feed, a reaction post near the top' },
  'reaction-card': { switch: 'reaction_identity', shows: 'a reaction post: the split card (after) or the embedded original (before)' },
  'reaction-pip': { switch: 'reaction_identity', shows: 'a video reaction with its picture in picture (only if Home shows one)' },
  'action-row': { switch: 'reaction_identity', shows: 'a post\'s action row (the reaction icon, after)' },
  profile: { switch: 'profile_reactions', shows: 'a creator\'s profile: header, stats and tabs' },
  'profile-grid': { switch: 'profile_reactions', shows: 'the profile grid' },
  activity: { switch: 'activity_feed', shows: 'Activity: the filter (after) or the tabs (before)' },
  'activity-conversation': { switch: 'activity_feed', shows: 'Activity: a conversation row (the Conversations view where conversations is on, else All, after; the Conversations tab, before)' },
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
// SP-PRODUCT-005 real video picture in picture: the run's two new members (seeded, signing in with the run's password;
// no new account) make one video reaction through the app before the screens are taken. Nia Desktop publishes the
// committed 3 second H.264 test clip through the app's own upload path (the post-media function's begin and check,
// Storage's resumable upload, app_create_post), and Nia Mobile records a reaction to it with Chromium's fake camera in
// the app's own recorder and shares it. Each established member follows Nia Mobile (the seed, sp005 only), so the
// reaction reaches Home as Maya's does. Every text says it is test data; all of it is removed with the accounts.
const VIDEO_CREATOR = { email: 'acceptance-ux13-new-desktop@staging-acceptance.invalid', name: 'Acceptance Nia Desktop' }
const VIDEO_REACTOR = { email: 'acceptance-ux13-new-mobile@staging-acceptance.invalid', name: 'Acceptance Nia Mobile', username: 'acceptance_ux13_nia_mobile' }
const VIDEO_FIXTURE = path.join(__dirname, '..', 'fixtures', 'video', 'h264-720p-3s.mp4')
const VIDEO_FIXTURE_MS = 3000
const TEST_DATA = '(Staging acceptance test data, removed after each run.)'
// What a recorded video reaction in the immersive presentation needs, as the app reads it.
const VIDEO_NEEDS = ['reactions', 'reaction_identity', ...VIDEO_SWITCHES]
// How long the reaction records while the original is paused (one 'pause' piece, played in the floating window).
const RECORD_MS = 12000
// The staging project's API host: the only host the member's own session is ever sent to by this script.
const SUPABASE_HOST = 'kpudeppgokpjhvaqrprn.supabase.co'
// The extra screenshots of the playback checks (not in the plan's count): pip-real-<width>-<theme>-<state>.png.
const PIP_DIR = path.join(OUT, 'pip-real')
fs.mkdirSync(PIP_DIR, { recursive: true })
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
// The signed-in member's own session as the app sends it to the staging project (kept in memory for that context only,
// never printed or saved), so the run can make the same calls the app makes as that member.
const memberAuth = new WeakMap()
async function guardedContext(browser, w, theme, extra = {}) {
  const ctx = await browser.newContext({ ...ALL_WIDTHS[w], colorScheme: theme, serviceWorkers: 'block', locale: 'en-CA', ...extra })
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
    if (url.protocol === 'https:' && url.host === SUPABASE_HOST) {
      const h = request.headers()
      if (h.authorization && h.apikey && h.authorization !== `Bearer ${h.apikey}`) memberAuth.set(ctx, { apikey: h.apikey, authorization: h.authorization })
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
  // video_playback reads as on when the answer leaves it out, as the app reads it (src/app/api.ts).
  return Object.fromEntries([...SP005_SWITCHES, ...CONTEXT_SWITCHES, ...VIDEO_SWITCHES].map((k) => [k, k === 'video_playback' ? f[k] !== false : f[k] === true]))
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
// Premium redesign (design_v3): the app marks the root while the switch is on, as it reads it (never changed here).
const designV3 = (page) => page.evaluate(() => document.documentElement.getAttribute('data-design-v3') === 'on').catch(() => false)
// My Split restructure (design_v3): every section below How you earn is one row of More, its exact content kept in the
// page but hidden until its row is opened. Opens the row (as a member taps it) and answers its panel, or null when the
// page has no such row; with design_v3 off this is never called, so My Split is read exactly as before.
async function openSplitMore(page, key) {
  const item = page.locator(`[data-testid="v3-split-more-item"][data-key="${key}"]`)
  if (!(await item.count())) return null
  const row = page.locator(`[data-testid="v3-split-more-row"][data-key="${key}"]`).first()
  if (!(await visible(row, TIMEOUT / 2))) return null
  if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click()
  const panel = page.locator(`[data-testid="v3-split-more-panel"][data-key="${key}"]`).first()
  await visible(panel, TIMEOUT / 2)
  return panel
}

// ---------------------------------------------------------------------------
// SP-PRODUCT-005 real video picture in picture: one video reaction made through the app, then played on Home.

// A call the app itself makes as the signed-in member, with that member's own session, to the staging project only.
// Answers are reduced by the caller; nothing of a request or an answer is printed but its status and an error code.
async function memberCall(ctx, p, body) {
  const auth = memberAuth.get(ctx)
  if (!auth) throw new Error('the app made no signed-in request to the staging project, so the member\'s session could not be used')
  const r = await ctx.request.post(`https://${SUPABASE_HOST}${p}`, {
    headers: { apikey: auth.apikey, authorization: auth.authorization, 'content-type': 'application/json' },
    data: body === undefined ? {} : body, maxRedirects: 0, timeout: TIMEOUT * 3, failOnStatusCode: false,
  })
  const text = await r.text().catch(() => '')
  let json = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {}
  const code = json && typeof json === 'object' && !Array.isArray(json) ? String(json.code ?? json.error ?? json.message ?? '').slice(0, 60) : ''
  return { status: r.status(), ok: r.ok(), json, code: code.replace(/[^A-Za-z0-9_ .:-]/g, '') }
}
// The member's own points as the app reads them (app_my_points and app_connection_progress), reduced to the totals.
async function readPoints(ctx) {
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0)
  const row = (j) => (Array.isArray(j) ? j[0] : j && typeof j === 'object' ? j : null)
  const a = await memberCall(ctx, '/rest/v1/rpc/app_my_points', {}).catch(() => null)
  const c = await memberCall(ctx, '/rest/v1/rpc/app_connection_progress', {}).catch(() => null)
  if (!a?.ok || !c?.ok) return null
  const p = row(a.json) || {}
  const q = row(c.json) || {}
  return { recognized: n(p.recognized), pending: n(p.redeemable_pending), approved: n(p.redeemable_approved), settled: n(p.settled),
    cpScore: n(q.score), cpToday: n(q.today), cpMonth: n(q.this_month), cpUnsettled: n(q.unsettled), cpSettled: n(q.settled) }
}
const POINT_KEYS = ['recognized', 'pending', 'approved', 'settled', 'cpScore', 'cpToday', 'cpMonth', 'cpUnsettled', 'cpSettled']
const pointsText = (p) => (p ? POINT_KEYS.map((k) => `${k} ${p[k]}`).join(', ') : 'not read')
const pointsDelta = (a, b) => (a && b ? POINT_KEYS.filter((k) => a[k] !== b[k]).map((k) => `${k} ${a[k]} to ${b[k]}`) : null)

// What the run made, for the screens and the closing rows: state 'created', 'not-possible' (a needed switch is off, as
// the app reads it) or 'failed'.
const videoReaction = { state: 'not-tried', reason: '', originalId: null, creatorPoints: null, reactorPoints: null }

// Nia Desktop's video post, through the app's own upload path as that member.
async function publishOriginalVideo(ctx) {
  const bytes = fs.readFileSync(VIDEO_FIXTURE)
  const status = await memberCall(ctx, '/rest/v1/rpc/app_video_status', {})
  const st = Array.isArray(status.json) ? status.json[0] : status.json
  if (!status.ok || !st || st.enabled !== true) {
    return { notPossible: `video posts are not open on Staging (app_video_status ${status.ok ? `enabled ${st?.enabled}` : `error ${status.status} ${status.code}`}: video_posts off or no video storage cap set)` }
  }
  const begin = await memberCall(ctx, '/functions/v1/post-media/video-begin', { bytes: bytes.length, durationMs: VIDEO_FIXTURE_MS, purpose: 'post' })
  const t = begin.json || {}
  if (!begin.ok || typeof t.uploadId !== 'string' || typeof t.token !== 'string' || typeof t.path !== 'string' || t.bucket !== 'post-videos') {
    throw new Error(`the upload could not begin (post-media video-begin ${begin.status} ${begin.code})`)
  }
  // Storage's resumable upload with the signed token, exactly as the app sends it (src/app/api.ts tusUpload).
  const endpoint = `https://${SUPABASE_HOST}/storage/v1/upload/resumable/sign`
  const md = (o) => Object.entries(o).map(([k, v]) => `${k} ${Buffer.from(v).toString('base64')}`).join(',')
  const create = await ctx.request.post(endpoint, {
    headers: { 'x-signature': t.token, 'tus-resumable': '1.0.0', 'upload-length': String(bytes.length),
      'upload-metadata': md({ bucketName: t.bucket, objectName: t.path, contentType: 'video/mp4', cacheControl: '3600' }) },
    maxRedirects: 0, timeout: TIMEOUT * 3, failOnStatusCode: false,
  })
  const loc = create.headers().location
  if (create.status() !== 201 || !loc) throw new Error(`the upload could not be created (Storage ${create.status()})`)
  const at = new URL(loc, endpoint)
  if (at.origin !== new URL(endpoint).origin) throw new Error('Storage answered with an upload address on another host; nothing was sent there')
  const patch = await ctx.request.patch(at.toString(), {
    headers: { 'x-signature': t.token, 'tus-resumable': '1.0.0', 'upload-offset': '0', 'content-type': 'application/offset+octet-stream' },
    data: bytes, maxRedirects: 0, timeout: TIMEOUT * 6, failOnStatusCode: false,
  })
  if (![200, 204].includes(patch.status())) throw new Error(`the upload did not complete (Storage ${patch.status()})`)
  const verify = await memberCall(ctx, '/functions/v1/post-media/video-verify', { uploadId: t.uploadId })
  if (!verify.ok || verify.json?.stored !== true) throw new Error(`the server did not accept the clip (post-media video-verify ${verify.status} ${verify.code})`)
  const post = await memberCall(ctx, '/rest/v1/rpc/app_create_post', {
    p_body: `Nia: a three second test clip for the reaction picture in picture ${TEST_DATA}`,
    p_request_id: require('node:crypto').randomUUID(), p_media: t.uploadId, p_media_description: null,
  })
  const id = typeof post.json === 'string' ? post.json : post.json?.id
  if (!post.ok || typeof id !== 'string') throw new Error(`the video post was not published (app_create_post ${post.status} ${post.code})`)
  return { id, verified: `${verify.json.width}x${verify.json.height}, ${Math.round(Number(verify.json.durationMs) / 100) / 10} s` }
}

// The page as text, for a step that failed (the run's artifact may not be reachable): where it is, which of the
// recorder flow's parts are on it (and whether each shows), the visible headings, alerts, the recorder's buttons and
// the start of the visible text. Test accounts and test data only.
async function pageState(page) {
  return page.evaluate(() => {
    const vis = (el) => !!el && el.getClientRects().length > 0
    const ids = ['post', 'react-icon', 'add-take', 'v8-react', 'v8-react-sheet', 'v8-react-record', 'take-unavailable', 'reaction-flow', 'reaction-modes', 'reaction-recorder', 'camera-help',
      'reaction-pip-video', 'reaction-record', 'reaction-done', 'reaction-preview', 'reaction-share', 'reaction-share-without', 'error-note', 'tour-overlay']
    const present = ids.map((id) => {
      const els = [...document.querySelectorAll(`[data-testid="${id}"]`)]
      return els.length ? `${id} x${els.length}${els.some(vis) ? '' : ' (not shown)'}` : null
    }).filter(Boolean)
    const rec = document.querySelector('[data-testid="reaction-recorder"]')
    const flow = document.querySelector('[data-testid="reaction-flow"]')
    const flat = (t) => String(t || '').replace(/\s+/g, ' ').trim()
    const heads = [...document.querySelectorAll('h1, h2, h3')].filter(vis).map((h) => flat(h.textContent)).filter(Boolean).slice(0, 8)
    const alerts = [...document.querySelectorAll('[role="alert"], [role="status"]')].filter(vis).map((a) => flat(a.textContent)).filter(Boolean).slice(0, 5)
    const buttons = [...(rec || document).querySelectorAll('button')].filter(vis).map((b) => flat(b.getAttribute('aria-label') || b.textContent)).filter(Boolean).slice(0, 14)
    const root = document.querySelector('[role="dialog"]') || document.querySelector('main') || document.body
    return `url ${location.pathname}${location.search}; parts: ${present.join(', ') || 'none'}; reaction screen ${flow ? flow.getAttribute('data-how') : 'none'}, recorder phase ${rec ? rec.getAttribute('data-phase') : 'none'}; headings: ${heads.join(' | ') || 'none'}; alerts: ${alerts.join(' | ') || 'none'}; buttons${rec ? ' in the recorder' : ''}: ${buttons.join(' | ') || 'none'}; text: ${flat(root.innerText).slice(0, 700)}`
  }).catch((e) => `the page could not be read (${String(e && e.message ? e.message : e).split('\n')[0]})`)
}
// One named step of making the video reaction: on failure the error names the step and what it waited for, and the
// page as text goes to the log in full (and, shortened, into the row).
async function videoStep(page, name, waitingFor, fn) {
  try {
    return await fn()
  } catch (e) {
    const msg = String(e && e.message ? e.message : e).split('\n')[0]
    const st = page ? await pageState(page) : 'no page'
    console.log(`VIDEO REACTION STEP FAILED: ${name}\n  waiting for: ${waitingFor}\n  error: ${msg}\n  page: ${st}`)
    throw new Error(`step "${name}" failed waiting for ${waitingFor}: ${msg}; page: ${st.slice(0, 220)}`)
  }
}
// Polls a real readiness answer until it holds or the wait ends (never a fixed pause).
async function untilReady(fn, ms) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const r = await fn()
    if (r.ok) return r
    await sleep(500)
  }
  return fn()
}

// Nia Mobile records a reaction to it in the app's own recorder (Chromium's fake camera) and shares it.
async function makeRecordedReaction(page, ctx, originalId) {
  // Ready as the server says, for the reactor: the post is live and visible, a take is allowed on it, and its video has
  // a playback link (the recorder plays the original).
  await videoStep(null, 'the original is ready for a reaction', `app_post_reactions take_allowed and post-media video-links for post ${originalId}`, async () => {
    const r = await untilReady(async () => {
      const a = await memberCall(ctx, '/rest/v1/rpc/app_post_reactions', { p_posts: [originalId] })
      const entry = a.json && typeof a.json === 'object' && !Array.isArray(a.json) ? a.json[originalId] : undefined
      const l = await memberCall(ctx, '/functions/v1/post-media/video-links', { ids: [originalId] })
      const src = l.json?.videos?.[originalId]?.src
      return { ok: a.ok && entry?.take_allowed === true && l.ok && typeof src === 'string',
        detail: `app_post_reactions ${a.status}${a.ok ? (entry ? `, take_allowed ${entry.take_allowed}` : ', the post is not in the answer (not live, or not visible to the reactor)') : ` ${a.code}`}; video-links ${l.status}${l.ok ? (typeof src === 'string' ? ', a playback link' : ', no playback link') : ` ${l.code}`}` }
    }, TIMEOUT * 3)
    if (!r.ok) throw new Error(r.detail)
  })
  const post = page.locator(`article[data-post-id="${originalId}"]`).first()
  await videoStep(page, 'open the original', `article[data-post-id="${originalId}"] on /app/post/${originalId}`, async () => {
    await page.goto(appUrl(`/app/post/${originalId}`))
    await settle(page)
    await post.waitFor({ timeout: TIMEOUT * 1.5 })
  })
  // v8 post page (design_v3, Dec 25): React is the white React pill ([data-testid="v8-react"]); with take_v2 on it opens
  // the React sheet of the ways that are open, where Record (open while take_capture, live_camera and video posts are)
  // opens the same reaction screen on Record, asking for the camera in that tap. Before v8: the React icon (or Add take).
  await videoStep(page, 'press React', `[data-testid="react-icon"], [data-testid="add-take"] or the v8 React pill [data-testid="v8-react"] (then Record in its sheet) in article[data-post-id="${originalId}"]`, async () => {
    const react = post.locator('[data-testid="react-icon"], [data-testid="add-take"], [data-testid="v8-react"]').first()
    await react.waitFor({ timeout: TIMEOUT * 1.5 })
    const v8 = (await react.getAttribute('data-testid')) === 'v8-react'
    await react.click()
    if (v8) {
      // The sheet (take_v2 on), or the reaction screen at once (take_v2 off, as before v8).
      const sheet = page.getByTestId('v8-react-sheet')
      const opened = await Promise.race([
        sheet.waitFor({ timeout: TIMEOUT * 1.5 }).then(() => 'sheet'),
        page.getByTestId('reaction-flow').waitFor({ state: 'attached', timeout: TIMEOUT * 1.5 }).then(() => 'flow'),
      ]).catch(() => null)
      if (!opened) throw new Error('the React pill opened neither the React sheet nor the reaction screen')
      if (opened === 'sheet') {
        const record = sheet.getByTestId('v8-react-record')
        if (!(await record.count())) throw new Error(`the React sheet offers no Record (it offers ${(await sheet.locator('[data-testid^="v8-react-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))).join(', ') || 'nothing'})`)
        await record.click()
      }
    }
  })
  // The reaction screen's wrapper holds no box of its own (the recorder is a full-screen dialog in a portal on the
  // body), so it is waited for in the DOM, never as "visible".
  const flow = page.getByTestId('reaction-flow')
  await videoStep(page, 'the reaction screen opens on Record', '[data-testid="reaction-flow"] attached, with data-how="record"', async () => {
    await flow.waitFor({ state: 'attached', timeout: TIMEOUT * 1.5 })
    const how = await flow.getAttribute('data-how')
    if (how !== 'record') throw new Error(`it opened on ${how || 'nothing'}, not Record (take_capture, live_camera and video posts must all be open)`)
  })
  const recorder = page.getByTestId('reaction-recorder')
  const phase = async () => recorder.getAttribute('data-phase').catch(() => null)
  const until = async (fn, ms) => {
    const end = Date.now() + ms
    while (Date.now() < end) {
      if (await fn()) return true
      await sleep(250)
    }
    return fn()
  }
  await videoStep(page, 'the recorder gets the (fake) camera ready', '[data-testid="reaction-recorder"] with data-phase="ready"', async () => {
    await recorder.waitFor({ timeout: TIMEOUT * 1.5 })
    if (!(await until(async () => (await phase()) === 'ready', TIMEOUT * 2))) throw new Error(`phase ${await phase()}`)
  })
  // The original to about 0:01, then paused: the reaction is recorded at that moment (a 'pause' piece).
  const pipVideo = recorder.getByTestId('reaction-pip-video')
  await videoStep(page, 'the original plays in the recorder', 'button "Play <name>\'s video", then [data-testid="reaction-pip-video"] at 1 s or more', async () => {
    await recorder.getByRole('button', { name: /^Play .+'s video$/ }).first().click({ timeout: TIMEOUT })
    if (!(await until(() => pipVideo.evaluate((v) => v.currentTime >= 1).catch(() => false), TIMEOUT))) {
      throw new Error(`the original is at ${await pipVideo.evaluate((v) => `${v.currentTime} s, readyState ${v.readyState}, error ${v.error ? v.error.code : 'none'}`).catch(() => 'an unreadable time')}`)
    }
  })
  await videoStep(page, 'recording starts with the original paused', 'button "Pause <name>\'s video", button "Start recording", then data-phase="recording"', async () => {
    await recorder.getByRole('button', { name: /^Pause .+'s video$/ }).first().click({ timeout: TIMEOUT })
    await recorder.getByRole('button', { name: 'Start recording' }).first().click({ timeout: TIMEOUT })
    if (!(await until(async () => (await phase()) === 'recording', TIMEOUT))) throw new Error(`phase ${await phase()}`)
  })
  // The length of the recording itself (the clip is this long), not a wait for anything.
  await sleep(RECORD_MS)
  await videoStep(page, 'recording ends and the preview opens', 'button "Pause recording" then "Done, preview your reaction" (or "Stop recording"), then [data-testid="reaction-preview"]', async () => {
    const pauseRec = recorder.getByRole('button', { name: 'Pause recording' })
    if (await pauseRec.isVisible().catch(() => false)) {
      await pauseRec.click()
      if (!(await until(async () => (await phase()) === 'paused', TIMEOUT))) throw new Error(`phase ${await phase()} after Pause recording`)
      await recorder.getByRole('button', { name: 'Done, preview your reaction' }).click({ timeout: TIMEOUT })
    } else {
      await recorder.getByRole('button', { name: 'Stop recording' }).click({ timeout: TIMEOUT })
    }
    await page.getByTestId('reaction-preview').waitFor({ timeout: TIMEOUT * 3 })
  })
  const preview = page.getByTestId('reaction-preview')
  await videoStep(page, 'share the reaction', 'Caption, [data-testid="reaction-share"] (or reaction-share-without), then the "Reaction shared" confirmation', async () => {
    await preview.getByLabel(/^Caption/).fill(`Nia: my test video reaction ${TEST_DATA}`)
    await preview.locator('[data-testid="reaction-share"], [data-testid="reaction-share-without"]').first().click({ timeout: TIMEOUT })
    // The app confirms only once the server has stored the reaction (its clip uploaded and checked).
    await page.getByText('Reaction shared', { exact: true }).waitFor({ timeout: TIMEOUT * 9 })
  })
}

// Made once, before the screens: the original by Nia Desktop, the recorded reaction by Nia Mobile.
async function createVideoReaction() {
  let creatorBrowser
  let reactorBrowser
  try {
    creatorBrowser = await chromium.launch()
    const cctx = await guardedContext(creatorBrowser, 390, 'light')
    const cpage = await cctx.newPage()
    cpage.setDefaultTimeout(TIMEOUT)
    watchPage(cpage, [])
    await videoStep(cpage, 'sign in as the creator', `${VIDEO_CREATOR.email} reaching /app`, () => signIn(cpage, VIDEO_CREATOR.email))
    const sw = await readSwitches(cpage)
    if (!sw) throw new Error('the app did not read its switches (app_features) for the creator')
    const off = VIDEO_NEEDS.filter((k) => !sw[k])
    if (off.length) {
      Object.assign(videoReaction, { state: 'not-possible', reason: `needed switch(es) off as the app reads them: ${off.join(', ')} (never changed here)` })
      return
    }
    const original = await videoStep(cpage, 'publish the original video', 'app_video_status, post-media video-begin, the Storage upload, video-verify and app_create_post', () => publishOriginalVideo(cctx))
    if (original.notPossible) {
      Object.assign(videoReaction, { state: 'not-possible', reason: original.notPossible })
      return
    }
    videoReaction.originalId = original.id
    // The fake camera and microphone, for the reactor's browser only (nothing real is recorded).
    reactorBrowser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
    const rctx = await guardedContext(reactorBrowser, 390, 'light', { permissions: ['camera', 'microphone'] })
    const rpage = await rctx.newPage()
    rpage.setDefaultTimeout(TIMEOUT)
    watchPage(rpage, [])
    await videoStep(rpage, 'sign in as the reactor', `${VIDEO_REACTOR.email} reaching /app with a signed-in request`, async () => {
      await signIn(rpage, VIDEO_REACTOR.email)
      await rpage.goto(appUrl('/app'))
      await settle(rpage)
      if (!memberAuth.get(rctx)) throw new Error('the app made no signed-in request to the staging project')
    })
    await makeRecordedReaction(rpage, rctx, original.id)
    // Both creators' points right after, to compare with the end of the run (playing and scrolling earn nothing).
    videoReaction.creatorPoints = await readPoints(cctx)
    videoReaction.reactorPoints = await readPoints(rctx)
    Object.assign(videoReaction, { state: 'created', reason: `${VIDEO_CREATOR.name} published the ${original.verified} test clip through the app's upload path (the server checked it); ${VIDEO_REACTOR.name} recorded a reaction to it with the app's recorder (fake camera, about ${RECORD_MS / 1000} s while the original was paused at 0:01) and shared it` })
  } catch (e) {
    Object.assign(videoReaction, { state: 'failed', reason: String(e && e.message ? e.message : e).split('\n')[0] })
  } finally {
    if (reactorBrowser) await reactorBrowser.close().catch(() => {})
    if (creatorBrowser) await creatorBrowser.close().catch(() => {})
  }
}

// At the end: neither creator's points moved while the reaction was played and scrolled past on Home.
async function creatorsUnchanged(browser) {
  if (videoReaction.state !== 'created') return
  const out = []
  let ok = true
  for (const [who, before] of [[VIDEO_CREATOR, videoReaction.creatorPoints], [VIDEO_REACTOR, videoReaction.reactorPoints]]) {
    const ctx = await guardedContext(browser, 390, 'light')
    try {
      const page = await ctx.newPage()
      page.setDefaultTimeout(TIMEOUT)
      await signIn(page, who.email)
      await page.goto(appUrl('/app'))
      await settle(page)
      const after = await readPoints(ctx)
      const d = pointsDelta(before, after)
      if (!d) {
        ok = false
        out.push(`${who.name}: points not read (${before ? 'after' : 'before'})`)
      } else {
        if (d.length) ok = false
        out.push(`${who.name}: ${d.length ? `CHANGED ${d.join(', ')}` : `unchanged (${pointsText(after)})`}`)
      }
    } finally {
      await ctx.close()
    }
  }
  record('video-reaction-points', 'all', ok ? 'pass' : 'fail', `after the reaction was played and scrolled past on Home at every width and theme: ${out.join('; ')}`)
}

// The real playback checks on the run's own video reaction in Home (reaction_identity on): it plays (each video's
// currentTime advances), the floating window is locked before playback and after a pause, moves only by its handle
// while playing, stays inside the video, a scroll that starts on it scrolls the feed with playback carrying on in the
// window, the media frame keeps to its cap (58% of the viewport height, less on a short phone, never under 180 px), and
// scrolling past earns nothing (no viewing session, no "played" view, the member's points unchanged).
async function pipPlayback(page, ctx, immersive, w, theme, notes, problems) {
  const player = immersive.getByTestId('reaction-player').first()
  const shot = (state) => page.screenshot({ path: path.join(PIP_DIR, `pip-real-${w}-${theme}-${state}.png`), fullPage: false }).catch(() => {})
  const times = () => player.evaluate((p) => {
    const t = (el) => (el ? Math.round(el.currentTime * 1000) : null)
    return { orig: t(p.querySelector('[data-testid="reaction-original-video"]')), clip: t(p.querySelector('[data-testid="reaction-clip"][data-active]') || p.querySelector('[data-testid="reaction-clip"]')),
      state: p.dataset.state, corner: p.dataset.corner, primary: p.dataset.primary, scrollY: Math.round(window.scrollY) }
  })
  const pipBox = () => player.evaluate((p) => {
    const r = (s) => p.querySelector(s)?.getBoundingClientRect() || null
    const f = r('[data-testid="reaction-frame"]')
    const h = r('[data-testid="reaction-pip-hit"]')
    const hit = p.querySelector('[data-testid="reaction-pip-hit"]')
    return { frame: f && { l: f.left, t: f.top, r: f.right, b: f.bottom, h: f.height }, pip: h && { l: h.left, t: h.top, r: h.right, b: h.bottom, cx: h.left + h.width / 2, cy: h.top + h.height / 2 },
      locked: hit ? hit.hasAttribute('data-locked') : null, dragging: hit ? hit.hasAttribute('data-dragging') : null }
  })
  // A scroll that starts at a point: a mouse wheel there, so the page's own hit testing decides whether whatever is at
  // that point lets the scroll through. Headless Chromium's synthesized touch scrolling moves no page at all (not even
  // a plain tall page), so a touch swipe cannot be used here; the window's touch behaviour is read from the page
  // instead (touchPan below).
  const wheel = async (x, y, dy) => {
    await page.mouse.move(x, y)
    await page.mouse.wheel(0, -dy)
  }
  // Whether a vertical touch pan may start at a point: touch-action on the element there and every ancestor (the
  // browser intersects them) allows vertical panning, as a phone would see it.
  const touchPan = (x, y) => page.evaluate(([px, py]) => {
    const chain = []
    for (let el = document.elementFromPoint(px, py); el && el !== document.documentElement; el = el.parentElement) {
      const v = getComputedStyle(el).touchAction
      if (v && v !== 'auto') chain.push(`${el.getAttribute('data-testid') || el.tagName.toLowerCase()}: ${v}`)
    }
    const blocked = chain.filter((c) => { const v = c.split(': ')[1]; return !(v === 'manipulation' || /pan-y|pan-up|pan-down/.test(v)) })
    return { allowed: blocked.length === 0, chain: chain.join(', ') || 'auto throughout', blocked: blocked.join(', ') }
  }, [Math.round(x), Math.round(y)])
  // A drag by touch (the handle is a touch target: touch-none, pointer capture), where a mouse drag did not move it.
  const touchDrag = async (x0, y0, x1, y1) => {
    const cdp = await ctx.newCDPSession(page)
    const pt = (x, y) => [{ x: Math.round(x), y: Math.round(y), id: 1 }]
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(x0, y0) })
    for (let k = 1; k <= 12; k++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(x0 + ((x1 - x0) * k) / 12, y0 + ((y1 - y0) * k) / 12) })
      await sleep(16)
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await cdp.detach().catch(() => {})
  }
  const inside = (b) => !!b.frame && !!b.pip && b.pip.l >= b.frame.l - 1 && b.pip.r <= b.frame.r + 1 && b.pip.t >= b.frame.t - 1 && b.pip.b <= b.frame.b + 1
  // The 58vh cap (src/index.css .reaction-media-frame): never taller than max(180px, min(58% of the viewport, the viewport less 290px)).
  const cap = await player.evaluate((p) => {
    const f = p.querySelector('[data-testid="reaction-frame"]')
    const vh = window.innerHeight
    return { h: f ? Math.round(f.getBoundingClientRect().height) : null, max: f ? getComputedStyle(f).maxHeight : null, limit: Math.max(180, Math.min(0.58 * vh, vh - 290)), vh }
  })
  notes.push(`media frame ${cap.h}px high, cap ${Math.round(cap.limit)}px (58% of ${cap.vh}px, less 290px on a short phone, at least 180px; max-height ${cap.max})`)
  if (cap.h === null) problems.push('the reaction has no media frame')
  else if (cap.h > cap.limit + 1) problems.push(`the media frame is ${cap.h}px high, over its cap of ${Math.round(cap.limit)}px (58vh)`)
  // Earning: every request the page makes from here on, by name only (and a view's basis), never its body otherwise.
  const calls = []
  const onRequest = (r) => {
    const u = new URL(r.url())
    if (u.host !== SUPABASE_HOST) return
    const m = u.pathname.match(/\/rest\/v1\/rpc\/([a-z0-9_]+)$/) || u.pathname.match(/\/functions\/v1\/([a-z0-9_/-]+)$/)
    if (!m) return
    let basis = ''
    if (m[1] === 'app_mark_viewed') {
      try {
        basis = String(JSON.parse(r.postData() || '{}').p_basis || '')
      } catch {}
    }
    calls.push(basis ? `${m[1]}:${basis}` : m[1])
  }
  const before = await readPoints(ctx)
  page.on('request', onRequest)
  try {
    const b0 = await pipBox()
    const t0 = await times()
    await shot('ready')
    // Play: the run presses Play as a member would.
    await player.getByTestId('reaction-play').click()
    const end = Date.now() + TIMEOUT
    let tA = await times()
    while (Date.now() < end && tA.state !== 'playing') {
      await sleep(200)
      tA = await times()
    }
    // Real playback: the reaction's own clip, in the floating window, advances (the original plays to 0:01 first).
    let clipStart = null
    let clipNow = null
    for (const stop = Date.now() + TIMEOUT; Date.now() < stop;) {
      const t = await times()
      if (t.clip !== null && t.clip > 0) {
        if (clipStart === null) clipStart = t.clip
        else if (t.clip >= clipStart + 600) {
          clipNow = t.clip
          break
        }
      }
      await sleep(250)
    }
    const tB = await times()
    notes.push(`before Play ${t0.state} (original ${t0.orig} ms, clip ${t0.clip} ms); playing: ${tA.state}, original ${tB.orig} ms, the window's clip ${clipStart ?? 'not started'} to ${clipNow ?? tB.clip} ms`)
    if (tA.state !== 'playing') problems.push(`Play did not start playback (state ${tA.state})`)
    if (clipNow === null) problems.push('the reaction\'s video in the floating window did not play (its currentTime did not advance)')
    // While playing: unlocked, with its move handle (a 44px target).
    const b1 = await pipBox()
    const handle = player.getByTestId('reaction-move').first()
    const hb = await handle.boundingBox().catch(() => null)
    notes.push(`while playing: locked ${b1.locked}, move handle ${hb ? `${Math.round(hb.width)}x${Math.round(hb.height)}px` : 'none'}`)
    if (b1.locked) problems.push('while playing the floating window is still locked')
    if (!hb) problems.push('while playing the floating window has no move handle')
    else if (hb.width < 43.5 || hb.height < 43.5) problems.push(`the move handle is ${Math.round(hb.width)}x${Math.round(hb.height)}px, under 44px`)
    // Founder request (Dec 24): the original's sound, while the reaction plays: one labelled 44px control in the bar,
    // full, then lowered, then muted; only the original changes (the reaction's own clip keeps its sound). Put back to
    // full at the end (the choice is kept on this device only; nothing is sent).
    const sound = player.getByTestId('reaction-original-sound').first()
    if (!(await sound.count())) problems.push("the reaction has no control for the original's sound")
    else {
      const levels = () => player.evaluate((p) => {
        const o = p.querySelector('[data-testid="reaction-original-video"]')
        const c = p.querySelector('[data-testid="reaction-clip"][data-active]') || p.querySelector('[data-testid="reaction-clip"]')
        return { o: o && { muted: o.muted, volume: Math.round(o.volume * 100) / 100 }, c: c && { muted: c.muted, volume: Math.round(c.volume * 100) / 100 } }
      })
      const sb = await sound.boundingBox().catch(() => null)
      const steps = []
      for (let k = 0; k < 3; k++) {
        const name = await sound.getAttribute('aria-label')
        steps.push({ name, ...(await levels()) })
        await sound.focus()
        await page.keyboard.press('Enter')
        await sleep(200)
      }
      const back = await sound.getAttribute('aria-label')
      notes.push(`original sound: ${sb ? `${Math.round(sb.width)}x${Math.round(sb.height)}px` : 'no box'}; ${steps.map((x) => `"${x.name}" original ${x.o ? `${x.o.muted ? 'muted' : 'on'} ${x.o.volume}` : 'none'}, reaction ${x.c ? `${x.c.muted ? 'muted' : 'on'} ${x.c.volume}` : 'none'}`).join('; ')}; then "${back}"`)
      if (!sb || sb.width < 43.5 || sb.height < 43.5) problems.push(`the original-sound control is ${sb ? `${Math.round(sb.width)}x${Math.round(sb.height)}px` : 'not laid out'}, under 44px`)
      const [full, lowered, muted] = steps
      if (full.name !== 'Original sound: full' || lowered.name !== 'Original sound: lowered' || muted.name !== 'Original sound: muted' || back !== 'Original sound: full')
        problems.push(`the original-sound control did not cycle full, lowered, muted, full (${steps.map((x) => x.name).join(', ')}, ${back})`)
      if (!full.o || full.o.muted || full.o.volume !== 1) problems.push('at full the original is not playing at full sound')
      // iOS Safari fixes the level; this run is Chromium, which applies it.
      if (!lowered.o || lowered.o.muted || !(lowered.o.volume > 0 && lowered.o.volume < 1)) problems.push('lowered did not lower the original')
      if (!muted.o || !muted.o.muted) problems.push('muted did not mute the original')
      if (steps.some((x) => !x.c || x.c.muted || x.c.volume !== 1)) problems.push("changing the original's sound changed the reaction's own sound")
    }
    // The drag: by the handle, toward the opposite corner; it settles in a corner, inside the video, still playing.
    if (hb && b1.frame && b1.pip) {
      const corner0 = (await times()).corner
      const goLeft = b1.pip.cx > (b1.frame.l + b1.frame.r) / 2
      const goUp = b1.pip.cy > (b1.frame.t + b1.frame.b) / 2
      const tx = goLeft ? b1.frame.l + 20 : b1.frame.r - 20
      const ty = goUp ? b1.frame.t + 20 : b1.frame.b - 20
      const hx = hb.x + hb.width / 2
      const hy = hb.y + hb.height / 2
      let by = 'mouse'
      await page.mouse.move(hx, hy)
      await page.mouse.down()
      await page.mouse.move(tx, ty, { steps: 12 })
      await page.mouse.up()
      await sleep(600)
      if ((await times()).corner === corner0) {
        by = 'touch'
        await touchDrag(hx, hy, tx, ty).catch(() => {})
        await sleep(600)
      }
      const tD = await times()
      const b2 = await pipBox()
      await sleep(800)
      const tE = await times()
      notes.push(`drag by the handle (${by}): corner ${corner0} to ${tD.corner}, inside the video ${inside(b2)}, clip ${tD.clip} to ${tE.clip} ms`)
      if (tD.corner === corner0) problems.push(`a drag on the move handle did not move the window (still ${corner0})`)
      if (!inside(b2)) problems.push('after the drag the floating window reaches outside the video')
      if (!(tE.clip > tD.clip) && !(tE.orig > tD.orig)) problems.push('playback stopped during the drag')
    }
    await shot('playing')
    // A scroll that starts on the window: the feed scrolls, the window stays put (no drag, no swap), playback carries
    // on; and a touch there may pan the feed vertically (touch-action), as on a phone.
    const b3 = await pipBox()
    const s0 = await times()
    if (b3.pip) {
      const vp = page.viewportSize()
      const dy = -Math.min(120, Math.max(40, Math.round((b3.frame ? b3.frame.t : vp.height / 2) - 60)))
      // A point on the window itself, clear of its move handle (which drags by design): its lower left quarter.
      const px = b3.pip.l + (b3.pip.r - b3.pip.l) * 0.25
      const py = b3.pip.t + (b3.pip.b - b3.pip.t) * 0.75
      const onHandle = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('[data-testid="reaction-move"]'), [Math.round(px), Math.round(py)])
      const room = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight - Math.round(window.scrollY))
      const pan = await touchPan(px, py)
      await wheel(px, py, dy)
      await sleep(900)
      const s1 = await times()
      const b4 = await pipBox()
      notes.push(`at ${Math.round(px)},${Math.round(py)} on the window (on its handle ${onHandle}; room to scroll ${room}px)`)
      if (onHandle) problems.push('the move handle covers the lower left of the floating window, so no point of the window itself was found to scroll from')
      if (room <= 10) problems.push(`the feed has no room left to scroll (${room}px), so the scroll over the window could not be shown`)
      notes.push(`touch on the window: vertical pan ${pan.allowed ? 'allowed' : 'BLOCKED'} (touch-action ${pan.chain}); a wheel scroll starting on the window: page ${s0.scrollY} to ${s1.scrollY}px, corner ${s0.corner} to ${s1.corner}, dragging ${b4.dragging}, ${s1.state}, clip ${s0.clip} to ${s1.clip} ms, original ${s0.orig} to ${s1.orig} ms`)
      if (!pan.allowed) problems.push(`a touch on the floating window cannot scroll the feed (touch-action ${pan.blocked})`)
      if (!(s1.scrollY > s0.scrollY + 10)) problems.push(`a scroll starting on the floating window did not scroll the feed (${s0.scrollY} to ${s1.scrollY}px)`)
      if (s1.corner !== s0.corner || b4.dragging) problems.push('a scroll starting on the floating window moved the window')
      if (s1.primary !== s0.primary) problems.push('a scroll starting on the floating window swapped the two videos (taken as a tap)')
      if (s1.state !== 'playing' || (!(s1.clip > s0.clip) && !(s1.orig > s0.orig))) problems.push(`scrolling over the window stopped playback (${s1.state})`)
    }
    await shot('scrolled')
    // Scrolling past: the reaction leaves the screen; nothing earns.
    const fb = await pipBox()
    const vpp = page.viewportSize()
    await wheel(vpp.width / 2, Math.round(vpp.height * 0.8), -Math.round((fb.frame ? fb.frame.b : 0) + 160))
    let pastBy = 'wheel'
    if (fb.frame && (await player.evaluate((p) => p.getBoundingClientRect().bottom > 0))) {
      // The page could not scroll that far by the wheel (the end of a short feed): the rest by the page itself.
      pastBy = 'wheel, then the page'
      await page.evaluate((y) => window.scrollBy(0, y), Math.round(fb.frame.b + 160))
    }
    await sleep(3500)
    const past = await times()
    const after = await readPoints(ctx)
    const d = pointsDelta(before, after)
    const earning = calls.filter((c) => /^app_video_session_(start|report)$/.test(c) || c === 'app_mark_viewed:played')
    notes.push(`scrolled past by ${pastBy} (page at ${past.scrollY}px, the reaction ${past.state}); earning calls ${earning.length ? earning.join(', ') : 'none'}; the member's points ${d ? (d.length ? `CHANGED ${d.join(', ')}` : 'unchanged') : 'not read'}`)
    notes.push(`requests while playing and scrolling: ${[...new Set(calls)].join(', ').slice(0, 300) || 'none'}`)
    if (earning.length) problems.push(`playing or scrolling past the reaction made an earning call: ${[...new Set(earning)].join(', ')}`)
    if (!d) problems.push('the member\'s points could not be read before and after')
    else if (d.length) problems.push(`simply scrolling past the video generated points: ${d.join(', ')}`)
    // Back to it, paused: locked again, no handle.
    await toTop(immersive)
    if ((await times()).state === 'playing') await player.getByTestId('reaction-toggle').click().catch(() => {})
    await sleep(500)
    const b5 = await pipBox()
    const handleAfter = await player.getByTestId('reaction-move').count()
    const st = (await times()).state
    notes.push(`after a pause: ${st}, locked ${b5.locked}, move handle ${handleAfter > 0}, inside the video ${inside(b5)}`)
    if (st === 'playing') problems.push('the reaction could not be paused')
    else if (!b5.locked || handleAfter) problems.push('after a pause the floating window is not locked again (or its move handle still shows)')
    if (!inside(b5)) problems.push('after a pause the floating window reaches outside the video')
    if (!b0.locked) problems.push('before playback the floating window was not locked')
    await shot('paused')
  } finally {
    page.off('request', onRequest)
  }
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
      // SP-PRODUCT-007 (Floating): words to a photo or video original are immersive now; the Split Card is for text originals.
      const floating = await post.locator('[data-testid="reaction-attribution-header"][data-style="floating"], [data-testid="reaction-attribution-header"][data-style="v3"]').count()
      notes.push(`split card ${split > 0}, embedded original ${embed > 0}, Floating identity ${floating > 0}`)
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
      // The run's own video reaction (made before the screens, createVideoReaction), by the member each established
      // member follows; any other video reaction on Home only while the run could not make one.
      const ours = page.locator('[data-testid="home-feed"] article[data-testid="post"]').filter({ hasText: VIDEO_REACTOR.name })
        .locator('[data-testid="reaction-immersive"]').first()
      const created = videoReaction.state === 'created'
      // v8.1 (design_v3): a reaction whose original is on Home too is not repeated as its own card: it is in the
      // original's reactions strip, and opens inline from its row (as a member taps it; nothing is played here).
      if (created && videoReaction.originalId && !(await visible(ours, TIMEOUT / 3))) {
        const strip = page.locator(`[data-testid="home-feed"] article[data-testid="post"][data-post-id="${videoReaction.originalId}"] [data-testid="v8-reaction-strip"]`).first()
        if (await visible(strip, TIMEOUT / 3)) {
          const opener = strip.getByTestId('v8-reaction-strip-toggle')
          if (await opener.count()) await opener.click()
          const row = strip.getByTestId('v8-reaction-row').filter({ hasText: VIDEO_REACTOR.name }).first()
          if (await visible(row, TIMEOUT / 3)) {
            if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click()
            notes.push(`the run's video reaction is in its original's reactions strip on Home (v8.1), opened inline from its row`)
          }
        }
      }
      const immersive = created ? ours : page.locator('[data-testid="home-feed"] [data-testid="reaction-immersive"]').first()
      if (!(await visible(immersive, created ? TIMEOUT : TIMEOUT / 4))) {
        if (created) {
          problems.push(`the run's video reaction (by ${VIDEO_REACTOR.name}, whom this member follows) is not on Home`)
          return null
        }
        if (videoReaction.state === 'failed') {
          problems.push(`no video reaction on Home: the run could not make one (${videoReaction.reason})`)
          return null
        }
        return `not covered: no video reaction on Home, and the run could not make one (${videoReaction.reason || 'not tried'}); on the founder's own checklist`
      }
      await toTop(immersive)
      notes.push(`layout ${await immersive.getAttribute('data-layout')}`)
      // SP-PRODUCT-007 refinements (Floating, founder approved Dec 23): the editorial "X reacted to Y" header with the
      // Splitpost reaction symbol, the window labelled "Reaction · X" on an ivory pill, the caption under the media.
      const fl = await immersive.evaluate((el) => {
        const head = el.querySelector('[data-testid="reaction-attribution-header"]')
        const own = el.querySelector('[data-testid="reaction-own"][data-position="small"] [data-testid="reaction-own-credit"]')
        const frame = el.querySelector('[data-testid="reaction-frame"], [data-testid="reaction-original-media"]')
        const cap = el.querySelector('[data-testid="post-caption"]')
        const line = head?.querySelector('[data-testid="reaction-identity"]')
        return {
          floating: head?.getAttribute('data-style') === 'floating',
          // Premium redesign (design_v3 on): the reaction-led header instead, one avatar and one line naming both.
          v3: head?.getAttribute('data-style') === 'v3' && document.documentElement.getAttribute('data-design-v3') === 'on',
          // v8.1: on Home's colour blocks the line wraps rather than cutting a name short (at most two lines, whole names).
          v3ok: !!head && head.querySelectorAll('[data-testid="member-avatar-link"]').length === 1 && !!line && / reacted to /.test(head.getAttribute('aria-label') || '') &&
            (el.closest('[data-v8="home"]')
              ? line.getBoundingClientRect().height <= 48.5 && [...line.querySelectorAll('.sp3-rxh-name')].every((n) => n.scrollWidth <= n.clientWidth + 1)
              : line.getBoundingClientRect().height <= 24.5),
          symbol: !!el.querySelector('[data-testid="reaction-symbol"] [data-testid="splitpost-reaction-icon"]'),
          label: own ? own.textContent : null,
          captionBelow: cap && frame ? cap.getBoundingClientRect().top >= frame.getBoundingClientRect().bottom - 1 : null,
        }
      })
      if (fl.v3) {
        notes.push(`design_v3: reaction-led header (one avatar, one line, named in full) ${fl.v3ok}, window label "${fl.label ?? 'none'}", caption under the media ${fl.captionBelow ?? 'no caption'}`)
        if (!fl.v3ok) problems.push('the reaction header is not the design_v3 reaction-led one (one avatar, one line, named in full)')
      } else {
        notes.push(`Floating: header ${fl.floating}, reaction symbol ${fl.symbol}, window label "${fl.label ?? 'none'}", caption under the media ${fl.captionBelow ?? 'no caption'}`)
        if (!fl.floating || !fl.symbol) problems.push('the reaction header is not the Floating identity (editorial attribution with the reaction symbol)')
      }
      if (fl.label !== null && !/^(Reaction · |Your reaction)/.test(fl.label)) problems.push(`the floating window is labelled "${fl.label}", not "Reaction · <name>"`)
      if (fl.captionBelow === false) problems.push('the reaction caption sits above the media')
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
      // Founder request (Dec 24): the floating window is filled (object-fit cover, no thin strip on navy), the main
      // picture whole (contain); a clip shows its poster, or its first frame (#t=0.1) where it has none.
      // Splitpost v8.3 (founder, Dec 26): with reaction_identity on the player opens stacked (the member's last choice is
      // remembered on the device; a fresh browser has none): the original and the reaction each in a frame of their own,
      // neither covering the other, the controls under both. Picture in picture is measured as before.
      const layout = await immersive.evaluate((el) => el.querySelector('[data-testid="reaction-player"]')?.getAttribute('data-layout') ?? null)
      if (sw.reaction_identity && layout === 'stacked') {
        const st = await immersive.evaluate((el) => {
          const r = (s) => el.querySelector(s)?.getBoundingClientRect() || null
          const a = r('[data-testid="reaction-original"]'), b = r('[data-testid="reaction-own"]'), c = r('[data-testid="reaction-controls"]')
          const over = (x, y) => !!x && !!y && x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 1 && y.top < x.bottom - 1
          const ov = el.querySelector('video[data-testid="reaction-original-video"]')
          return { overlap: over(a, b), controlsOver: over(c, a) || over(c, b), originalFit: ov ? getComputedStyle(ov).objectFit : null, toggle: !!el.querySelector('[data-testid="reaction-layout-pip"]') }
        })
        notes.push(`stacked: the two overlap ${st.overlap}, the controls cover a picture ${st.controlsOver}, the original fitted ${st.originalFit}, the PiP toggle ${st.toggle}`)
        if (st.overlap) problems.push('stacked: the original and the reaction overlap')
        if (st.controlsOver) problems.push('stacked: the controls cover a picture')
        if (st.originalFit !== null && st.originalFit !== 'contain') problems.push(`stacked: the original is fitted with ${st.originalFit}, not contain (it is cropped)`)
        if (!st.toggle) problems.push('stacked: no Picture in picture toggle')
      }
      if (sw.reaction_identity && created && layout !== 'stacked') {
        // Whichever leads: the reaction is the small window by default; with design_v3 on the reaction leads (the main
        // picture) and the original is the small window. The same properties are measured on whichever is where.
        const fit = await immersive.evaluate((el) => {
          const window_ = el.querySelector('[data-testid="reaction-own"][data-position="small"], [data-testid="reaction-original"][data-position="small"]')
          const small = window_ && (window_.querySelector('video[data-testid="reaction-clip"][data-active]') || window_.querySelector('video'))
          const mainBox = el.querySelector('[data-testid="reaction-own"][data-position="main"], [data-testid="reaction-original"][data-position="main"]')
          const main = mainBox && (mainBox.querySelector('video[data-testid="reaction-clip"][data-active]') || mainBox.querySelector('video'))
          const clip = el.querySelector('video[data-testid="reaction-clip"][data-active]') || el.querySelector('video[data-testid="reaction-clip"]')
          const box = (e) => e && e.getBoundingClientRect()
          const sb = box(small)
          const ob = box(window_)
          return { primary: window_ ? (window_.getAttribute('data-testid') === 'reaction-own' ? 'original' : 'reaction') : null,
            small: small ? getComputedStyle(small).objectFit : null, main: main ? getComputedStyle(main).objectFit : null,
            fills: sb && ob ? Math.abs(sb.width - ob.width) <= 8 && Math.abs(sb.height - ob.height) <= 8 : null,
            poster: clip ? clip.getAttribute('poster') !== null : null, firstFrame: clip ? /#t=/.test(clip.getAttribute('src') || '') : null }
        })
        notes.push(`${fit.primary === 'reaction' ? 'the reaction leads (the original in the floating window)' : 'the original leads (the reaction in the floating window)'}; floating window video fitted ${fit.small}, fills the window ${fit.fills}; the reaction clip's poster ${fit.poster}, first frame fragment ${fit.firstFrame}; main picture fitted ${fit.main}`)
        if (fit.small !== 'cover') problems.push(`the video in the floating window is fitted with ${fit.small}, not cover`)
        if (fit.fills === false) problems.push("the floating window's video box does not fill the window")
        if (fit.main !== null && fit.main !== 'contain') problems.push(`the main picture is fitted with ${fit.main}, not contain`)
        if (fit.poster === false && fit.firstFrame === false) problems.push('the reaction clip has neither a poster nor a first-frame fragment, so nothing shows before Play')
      }
      // SP-PRODUCT-005 real video picture in picture: played for real, on the run's own reaction only.
      if (created && sw.reaction_identity) {
        await pipPlayback(page, ctx, immersive, w, theme, notes, problems)
        await toTop(immersive)
      } else if (created) notes.push('reaction_identity off: the floating window is shown as before (the playback checks are for the switch on)')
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
    await screen('profile', openProfile, async (notes, problems) => {
      const tabs = await visible(page.getByTestId('profile-tabs'), TIMEOUT / 2)
      const reactionsTab = await page.locator('#profile-tab-reactions').count()
      notes.push(`tabs ${tabs}, Reactions tab ${reactionsTab > 0}`)
      // SP-PRODUCT-007 (Porcelain, 007E), design_v2 on: a visitor sees Posts and Reactions only (Maya has a repost, so a
      // Reposts tab would show if it were offered), the tabs never scroll sideways, and Support is the nonfinancial sheet.
      // v8.2 (design_v3): the counts are the number tiles only and the tabs hold content: Posts (posts and reactions
      // together) and Stories where some post has one; with no stories Posts is the only list (a heading, no tabs).
      const v8Profile = (await page.getByTestId('profile-header').getAttribute('data-design').catch(() => null)) === 'v8'
      if (sw.design_v2 && (tabs || v8Profile)) {
        const shownNames = tabs ? (await page.getByTestId('profile-tabs').getByRole('tab').allInnerTexts()).map((t) => t.trim()) : ['Posts']
        if (v8Profile) {
          if (shownNames.some((n) => /·\s*[\d.,]/.test(n))) problems.push(`v8 visitor tabs carry counts (${shownNames.join(', ')}); the tiles say them`)
          if (shownNames[0] !== 'Posts' || shownNames.some((n) => !['Posts', 'Stories'].includes(n))) problems.push(`v8 visitor tabs are ${shownNames.join(', ')}, not Posts (and Stories)`)
          const tiles = await page.locator('[data-testid="profile-header"] [data-testid="v8-own-stats"] [data-testid^="v8-stat-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))
          notes.push(`v8 visitor tiles ${tiles.join(', ')}`)
          if (!tiles.includes('v8-stat-posts') || tiles.includes('v8-stat-clique')) problems.push(`v8 visitor tiles are ${tiles.join(', ')}, not Posts (and Reactions)`)
        } else if (shownNames[0] !== 'Posts' || shownNames.some((n) => !['Posts', 'Reactions'].includes(n))) problems.push(`visitor tabs are ${shownNames.join(', ')}, not Posts and Reactions only`)
        const scrolls = tabs ? await page.getByTestId('profile-tabs').evaluate((el) => el.scrollWidth - el.clientWidth) : 0
        notes.push(`visitor tabs ${shownNames.join(', ')}; tab row overflow ${scrolls}px`)
        if (scrolls > 1) problems.push(`the profile tabs scroll sideways (${scrolls}px)`)
        const support = page.getByTestId('support-creator-button')
        // Premium redesign (design_v3, founder, Dec 24): the same Support button beside Follow and Clique (the words-only
        // card is gone); on a Staging build its sheet leads with the prototype's financial ideas (checked below).
        const v3on = await page.evaluate(() => document.documentElement.getAttribute('data-design-v3') === 'on')
        if (v3on && (await page.getByTestId('v3-support-card').count())) problems.push('the design_v3 Support card is still on the visitor profile')
        if (!(await support.count())) problems.push('no Support button on a visitor profile')
        else {
          await support.click()
          const sheet = page.getByTestId('support-creator-sheet')
          await sheet.waitFor({ timeout: TIMEOUT / 2 })
          // design_v3 on a Staging build: the prototype's financial ideas lead the sheet, words only, both "Coming later",
          // no prices, dates, controls or fields.
          const lead = sheet.getByTestId('support-prototype-lead')
          if (v3on && (await lead.waitFor({ timeout: 4000 }).then(() => true, () => false))) {
            const l = await lead.evaluate((el) => {
              const body = el.closest('[data-testid="support-creator-sheet"]').querySelector('.sig-tokens')
              // v8 (bucket profile-create, Dec 25): the sheet's head (the creator's portrait and @handle, under the title)
              // comes first; it names who the sheet is about and offers nothing. The prototype leads every way to support.
              const kids = [...body.children]
              const head = kids[0]?.getAttribute('data-testid') === 'v8-support-head' && !kids[0].querySelector('button, a, input, select, textarea, [role="button"]')
              return {
                first: (head ? kids[1] : kids[0]) === el,
                head,
                text: (el.textContent || '').replace(/\s+/g, ' ').trim(),
                later: [...el.querySelectorAll('[data-available="later"]')].map((n) => n.getAttribute('data-testid')),
                controls: el.querySelectorAll('button, a, input, select, textarea, [role="button"]').length,
              }
            })
            const price = l.text.match(/\$|€|£|\d+\s*(?:a|per)\s*month|card number|billing|checkout|\d{1,2}\s?(?:January|February|March|April|May|June|July|August|September|October|November|December)/i)
            notes.push(`design_v3 Support sheet leads with the Staging prototype ${l.first}${l.head ? ' (after the v8 head: portrait and @handle)' : ''}: ${l.later.join(', ')}; controls ${l.controls}; prices or dates ${price ? `"${price[0]}"` : 'none'}`)
            if (!l.first) problems.push('the Staging prototype does not lead the design_v3 Support sheet')
            if (l.later.join('|') !== 'support-option-one-time|support-option-membership' || (l.text.match(/Coming later/g) || []).length !== 2) problems.push('the leading prototype is not one-time support and monthly membership, both "Coming later"')
            if (l.controls) problems.push(`the leading prototype has ${l.controls} controls (it is words only)`)
            if (price) problems.push(`the leading prototype has a price, payment wording or a date ("${price[0]}")`)
          } else if (v3on) notes.push('design_v3 Support sheet: no Staging prototype in this build (the gate is closed)')
          // The nonfinancial part only (the Staging-only prototype, at its foot or leading it, is labelled as such).
          const text = flat(
            await sheet.evaluate((el) => {
              const c = el.cloneNode(true)
              c.querySelectorAll('[data-testid="support-prototype-button"], [data-testid="support-prototype-lead"]').forEach((n) => n.remove())
              return c.textContent || ''
            }),
          )
          const money = text.match(/\$|€|£|\bpay|paid|price|donat|subscri|membership|monthly|coming later|card number|billing|checkout/i)
          const actions = (await sheet.getByTestId('support-connect').count()) > 0 && (await sheet.getByTestId('support-share').count()) > 0 && (await sheet.getByTestId('support-see-posts').count()) > 0
          const fields = await sheet.locator('input, select, textarea').count()
          notes.push(`Support sheet: follow and Clique, share and browse ${actions}; money wording ${money ? `"${money[0]}"` : 'none'}; form fields ${fields}`)
          if (!actions) problems.push('the Support sheet is missing follow/Clique, share or browse actions')
          if (money) problems.push(`the Support sheet has money wording ("${money[0]}")`)
          if (fields) problems.push(`the Support sheet has ${fields} form fields`)
          await page.keyboard.press('Escape')
          await sheet.waitFor({ state: 'detached', timeout: TIMEOUT / 2 }).catch(() => {})
        }
      }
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
    // v8 (design_v3, Dec 25): the app reads app_activity_new_posts with the page; its New posts view is offered only
    // when that read answers (a page of items), never when it answers null or fails.
    let newPostsRead = null
    const openActivity = async () => {
      newPostsRead = answerOf(page, 'app_activity_new_posts', (j) => (j && typeof j === 'object' && Array.isArray(j.items) ? 'answered' : j === null ? 'null' : 'unreadable'))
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
    } else if (!sw.activity_feed) record('activity-filters', vp, 'skip', 'activity_feed is off: the filter is not asserted until the founder turns it on')
    else if (!sw.activity_centre) record('activity-filters', vp, 'skip', 'activity_feed is on but activity_centre is off, so the app shows no Activity feed; not asserted')
    else {
      // SP-PRODUCT-006A: with design_v2 the filter is a row of chips (buttons); without it, the select as before.
      // SP-PRODUCT-007H: exactly All, then Conversations while conversations is on; nothing else (the count on the
      // Conversations chip is read apart, so the label is its first line).
      const filter = page.getByTestId('activity-filter')
      const labels = (await filter.locator('option, button').allInnerTexts().catch(() => [])).map((l) => l.trim().split(/\s*\n|\s+\(/)[0].replace(/\s*\d+\+?$/, '').trim())
      // v8 (design_v3): New posts after All exactly when the app's own app_activity_new_posts read answered.
      const v3 = await designV3(page)
      const posts = v3 ? (newPostsRead ? await newPostsRead : 'not read') : 'not asked (design_v3 off)'
      const want = ['All', ...(posts === 'answered' ? ['New posts'] : []), ...(sw.conversations ? ['Conversations'] : [])]
      const exact = labels.length === want.length && want.every((w, i) => labels[i] === w)
      record('activity-filters', vp, exact ? 'pass' : 'fail', `filter options: ${labels.map((l) => `"${l}"`).join(', ') || 'none (no filter)'}; expected ${want.map((w) => `"${w}"`).join(', ')} (app_activity_new_posts: ${posts})`)
    }
    await screen('activity-conversation', null, async (notes, problems) => {
      if (feedOn && sw.conversations) {
        // SP-PRODUCT-007H: the Conversations view, each row with its title and a link to the post (at its newest unread
        // comment where the server names it).
        const chip = page.getByTestId('activity-filter-conversations')
        if (await chip.count()) await chip.click()
        else await page.getByTestId('activity-filter').selectOption('conversations')
        const row = page.getByTestId('activity-conversation').first()
        const has = await visible(row, TIMEOUT / 2)
        if (has) {
          await row.evaluate((el) => el.scrollIntoView({ block: 'center' }))
          const title = flat(await row.getByTestId('activity-conversation-title').innerText().catch(() => ''))
          const href = await row.getByTestId('activity-conversation-link').getAttribute('href').catch(() => null)
          const v2 = { replies: await row.getByTestId('activity-conversation-replies').count(), thumb: await row.getByTestId('activity-conversation-thumb').count(), latest: await row.getByTestId('activity-conversation-reply').count() }
          notes.push(`Conversations chosen; a row "${title.slice(0, 60)}" opening ${href}; v2 fields: replies ${v2.replies > 0}, thumbnail ${v2.thumb > 0}, latest replies ${v2.latest}`)
          if (!title) problems.push('a conversation row has no title')
          if (!href || !/^\/app\/post\/[^/?]+(\?comment=[^&]+)?$/.test(href)) problems.push(`a conversation row links to ${href}`)
          if (v2.latest > 2) problems.push(`a conversation row shows ${v2.latest} replies (at most 2)`)
        } else notes.push('Conversations chosen; no conversation on this account (the empty state)')
      } else if (feedOn) {
        const row = page.getByTestId('activity-row').first()
        const has = await visible(row, TIMEOUT / 2)
        if (has) await row.evaluate((el) => el.scrollIntoView({ block: 'center' }))
        notes.push(`All (conversations off); a row ${has}${has ? ` (${await row.getAttribute('data-kind')})` : ''}`)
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
    // SP-PRODUCT-007G: the snapshot (design_v2), on the page just shown. Read-only: nothing is tapped.
    if (!uiOnly) {
      if (!sw.design_v2) record('my-split-snapshot', vp, 'skip', 'design_v2 is off: My Split shows no snapshot, as designed; not asserted')
      else {
        const notes = []
        const problems = []
        // design_v3: the snapshot is the first row of More (its milestone) and Today's breakdown is its own row; each is
        // opened before it is read. Off: read in place, as before.
        const v3 = await designV3(page)
        if (v3) await openSplitMore(page, 'connection')
        const snap = page.getByTestId('split-snapshot').first()
        if (!(await visible(snap, TIMEOUT / 2))) problems.push('design_v2 is on but My Split shows no snapshot')
        else {
          const headerBalance = await page.getByTestId('header-points-balance').count()
          const repeated = (await snap.getByTestId('split-snapshot-balance').count()) + (await page.getByTestId('split-journey-balance').count())
          if (headerBalance && repeated) problems.push('the balance shows in the header and again in the snapshot or hero')
          const goal = await snap.getAttribute('data-goal')
          const headerGoal = await page.getByTestId('header-points').first().getAttribute('data-goal').catch(() => null)
          if (headerGoal && headerGoal !== 'pending' && goal !== headerGoal) problems.push(`the snapshot's goal (${goal}) differs from the header's (${headerGoal})`)
          const bar = snap.getByTestId('split-snapshot-bar')
          const barPct = (await bar.count()) ? Number(await bar.first().getAttribute('data-pct')) : null
          const ring = await page.getByTestId('header-points-ring').first().getAttribute('data-progress').catch(() => null)
          if (barPct !== null && goal !== 'qualify' && goal !== 'level') problems.push(`a progress bar without a numeric milestone (goal ${goal})`)
          if (barPct !== null && ring !== null && Number(ring) !== barPct) problems.push(`the snapshot bar (${barPct}%) and the header ring (${ring}%) disagree`)
          const action = snap.getByTestId('split-snapshot-action').first()
          const kind = (await action.count()) ? await action.getAttribute('data-kind') : null
          if (kind === 'views') {
            const views = Number(await action.getAttribute('data-views'))
            const detail = flat(await action.getByTestId('split-snapshot-action-detail').innerText().catch(() => ''))
            const m = detail.match(/^([\d,]+) CP each · ([\d,]+) CP total$/)
            const each = m ? Number(m[1].replace(/,/g, '')) : NaN
            const total = m ? Number(m[2].replace(/,/g, '')) : NaN
            if (!(views > 0) || !m || each * views !== total) problems.push(`"N more qualified views" does not multiply out ("${views}", "${detail}")`)
            if (sw.live_points) problems.push('"N more qualified views" shows while live_points is on (multipliers or the progression decide what a view earns)')
          }
          const todayZone = v3 ? ((await openSplitMore(page, 'today')) ?? page.locator('[data-testid="v3-split-more-panel"][data-key="today"]')) : snap
          const rows = await todayZone.getByTestId('split-snapshot-today-row').evaluateAll((els) => els.map((e) => [e.getAttribute('data-member'), e.getAttribute('data-confirmed'), e.getAttribute('data-pending')]))
          for (const [member, confirmed, pending] of rows) {
            if (!member || !Number.isInteger(Number(confirmed)) || !Number.isInteger(Number(pending))) problems.push(`a breakdown row reads "${member}", ${confirmed}, ${pending}`)
          }
          const day = flat(await todayZone.getByTestId('split-snapshot-day').innerText().catch(() => ''))
          notes.push(`${v3 ? 'design_v3: read from its More rows; ' : ''}goal ${goal} (header ${headerGoal}); bar ${barPct === null ? 'none' : `${barPct}%`} (header ring ${ring ?? 'none'}); action ${kind ?? 'none'}; today's rows ${rows.length}; day "${day.slice(0, 60)}"; balance in header ${headerBalance > 0}, repeated ${repeated > 0}`)
        }
        record('my-split-snapshot', vp, problems.length ? 'fail' : 'pass', [...notes, ...problems.map((x) => `FAIL: ${x}`)].join('; '))
      }
    }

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
    // design_v3: the goal is in the first row of More (the milestone), opened before it is read.
    const openGoal = async (notes) => {
      if (!(await designV3(page))) return
      notes.push(`design_v3: My Split's milestone row ${(await openSplitMore(page, 'connection')) ? 'opened' : 'not found'}`)
    }
    await screen('my-split-qualification', openSplit, async (notes, problems) => {
      await openGoal(notes)
      await splitRevised(notes, problems)
      const hero = page.getByTestId('split-journey-hero').first()
      if (await hero.count()) await toTop(hero)
      return null
    })
    let multipliersCovered = null
    await screen('my-split-connections', openSplit, async (notes, problems) => {
      await openGoal(notes)
      const r = await splitRevised(notes, problems)
      if (revisedOn) multipliersCovered = r.inForce
      // design_v3: Your connections is its own row of More (Your Clique), opened for the screenshot.
      if (r.hasConn && (await designV3(page))) notes.push(`design_v3: the Your Clique row ${(await openSplitMore(page, 'connections')) ? 'opened' : 'not found'}`)
      const conn = page.getByTestId('split-connections').first()
      if (r.hasConn) await toTop(conn)
      return null
    })
    // SP-PRODUCT-005 UI corrections: Earn more points, as the member's own My Split shows it.
    await screen('my-split-earn', openSplit, async (notes, problems) => {
      if (!sw.split_journey) return 'not covered: split_journey is off, so My Split shows no Earn more points section (today\'s My Split)'
      // design_v3: Earn more points is How you earn, the same cards as compact rows (title and the card's own words),
      // each opening its full card in a sheet. The section is the rows' list (absent, as before, when paused or with no
      // card); the text read is the section's and every sheet's, each opened in turn as a member taps it.
      const v3 = await designV3(page)
      if (v3) await page.getByTestId('v3-split-earn').first().waitFor({ timeout: TIMEOUT / 2 }).catch(() => {})
      const earn = page.getByTestId(v3 ? 'v3-split-earn-list' : 'split-earn-more').first()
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
      let keys
      let text
      if (v3) {
        const rows = earn.getByTestId('v3-split-earn-row')
        keys = await rows.evaluateAll((els) => els.map((e) => e.getAttribute('data-card')))
        const sheets = []
        for (let i = 0; i < keys.length; i++) {
          await rows.nth(i).click()
          const sheet = page.getByTestId('v3-split-earn-sheet').first()
          if (!(await visible(sheet, TIMEOUT / 2))) {
            problems.push(`the ${keys[i]} row does not open its card`)
            continue
          }
          const card = await sheet.getByTestId('split-earn-card').first().getAttribute('data-card').catch(() => null)
          if (card !== keys[i]) problems.push(`the ${keys[i]} row opens the ${card} card`)
          sheets.push(flat(await sheet.innerText().catch(() => '')))
          await sheet.getByRole('button', { name: 'Close' }).first().click()
          await sheet.waitFor({ state: 'detached', timeout: TIMEOUT / 2 }).catch(() => {})
        }
        text = flat([await page.getByTestId('v3-split-earn').first().innerText().catch(() => ''), ...sheets].join(' '))
        await toTop(earn)
      } else {
        keys = await earn.getByTestId('split-earn-card').evaluateAll((els) => els.map((e) => e.getAttribute('data-card')))
        text = flat(await earn.innerText().catch(() => ''))
      }
      notes.push(`${v3 ? 'design_v3 rows, each sheet opened: ' : ''}cards ${keys.join(', ')}`)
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
    // SP-PRODUCT-005 real video picture in picture: one video reaction, made through the app by the run's own members.
    await createVideoReaction()
    record('video-reaction', 'all', videoReaction.state === 'created' ? 'pass' : videoReaction.state === 'failed' ? 'fail' : 'skip',
      videoReaction.state === 'created' ? videoReaction.reason : `${videoReaction.state === 'failed' ? 'FAIL: could not make the video reaction' : 'not covered'}: ${videoReaction.reason}`)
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
    await creatorsUnchanged(browser).catch((e) => record('video-reaction-points', 'all', 'fail', String(e && e.message ? e.message : e).split('\n')[0]))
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
  record('sequenced-mentions', 'all', 'skip', `not covered: sequenced_mentions ${state('sequenced_mentions')}; it needs a sequenced reaction with an @mention in a line of text, which the seed does not write and the run does not publish (its one video reaction carries no line of text); on the founder's checklist`)
  const missing = [...planned].filter((n) => !captured.has(n))
  record('screens', 'all', missing.length || !planned.size ? 'fail' : 'pass', missing.length ? `not captured: ${missing.join(', ')}`
    : `all ${planned.size} planned screenshots captured in screens/ (of ${PLANNED_SCREENSHOTS} in the plan; the rest are the SKIP rows, not covered)`)
  if (switchWrites.length) record('switches-untouched', 'all', 'fail', `a request to change a switch was refused locally: ${[...new Set(switchWrites)].join(', ')}`)
  else record('switches-untouched', 'all', 'pass', 'no request to change a switch was made')
  if (offHost.length) record('host', 'all', 'fail', [...new Set(offHost)].join('; '))
  else record('host', 'all', 'pass', `every page stayed on ${STAGING_HOST}; the bypass header went to it only`)

  const areas = Object.keys(SCREENS)
  // Rows that belong beside a screen.
  const BESIDE = { 'video-reaction': 'reaction-card', 'video-reaction-points': 'reaction-pip', 'activity-filters': 'activity', 'my-split-snapshot': 'my-split', 'split-multipliers': 'my-split-connections', 'champions-notice': 'champions-supporters', 'permanence-labels': 'reaction-original-state' }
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
