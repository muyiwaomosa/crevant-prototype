// SP-PRODUCT-004A, the release configuration in isolation: the twelve SP-PRODUCT-004 switches set exactly as the
// 004A release plan sets them, on a LOCAL Supabase with real Auth and the production security headers, and checked in
// a real browser. The hosted Staging switches are never read or changed: this refuses anything but a local Supabase.
//
//   On:  design_v2 (the new visual system), home_own_posts, mentions, profile_grid, video_autoplay, reactions
//   Off (004B): composer_v2, creator_styling, live_camera, take_v2, take_capture, take_sequencing
//   And activity_centre on, as on Staging (Package E), so a mention can be read where members read it.
//
// Each switch's state is recorded first, set through app_founder_set_switch as the local founder with the reason
// "Local e2e only: SP-PRODUCT-004A configuration", and ALWAYS put back as recorded at the end (finally); the run fails
// if any switch is not back.
//
//  a. app_features, as the app itself reads it, matches the configuration (light and dark).
//  b. Create is the existing composer (not composer_v2): no Camera button, no camera asked for. A text post published
//     there is on Home at once (home_own_posts) and still there after a reload.
//  c. React to this (reactions on, take_v2 off): from the card's own button, light and dark (the repost button opens no
//     menu since Dec 17), the
//     existing reaction screen ("Your reaction", "Share reaction", the original credited); a video reaction (founder
//     decision, Dec 27: a reaction is a video; words alone never share) publishes through the real upload path, and on
//     Home it embeds the original and credits its creator. Video posts are therefore open for this run (React is
//     offered only while they are).
//  d. No 004B UI is reachable: no Record / Upload a reaction sheet, ?how=record is ignored (no recorder, no camera),
//     no sequenced reactions, no creator styling, no stronger take screen.
//  e. Mentions: a post naming a member who accepted Member Privacy Notice 1.4-interim notifies them (Activity, in the
//     browser), and naming a member who has not accepted privacy 1.4 or later records no social.mentions row (once
//     migration 20270128900000 is applied; before that the check says it is not covered).
//  f. Every screen: WCAG 2.2 AA (axe), no sideways scrolling at 390 px; no CSP violations and no console errors.
//     390 px light and dark (the device's colour scheme, which design_v2 follows; the Settings choice is checked
//     too), and Home and Create at 1440 px.
// Run by scripts/e2e/auth-journey.sh.
const { chromium } = require('playwright')
const { execFileSync } = require('node:child_process')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const { openPhotos, closePhotos, attachPhoto } = require('./lib/visual-post.cjs')
const FIXTURES = path.join(__dirname, 'fixtures', 'video')

const env = (k) => {
  const v = process.env[k]
  if (!v) throw new Error(`Missing ${k}; run through scripts/e2e/auth-journey.sh`)
  return v
}
const APP = env('APP_URL')
const API = env('API_URL')
const DB = env('DB_URL')
const SERVICE = env('SERVICE_ROLE_KEY')
const PUB = env('PUBLISHABLE_KEY')
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(API)) throw new Error('Refusing: not a local Supabase')
if (!/^postgres(ql)?:\/\/[^@]*@(127\.0\.0\.1|localhost):/.test(DB)) throw new Error('Refusing: not a local database')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const vercel = JSON.parse(readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'))
const SECURITY_HEADERS = Object.fromEntries(
  vercel.headers.find((h) => h.source === '/(.*)').headers.map((h) => [h.key.toLowerCase(), h.value.replace(/https:\/\/[a-z0-9]+\.supabase\.co/g, API)]),
)
const RUN = String(Date.now()).slice(-7)
const PASSWORD = 'Sp004a-Config-Journey-42-pass'
const REASON = 'Local e2e only: SP-PRODUCT-004A configuration'

// The 004A release configuration (docs/sp-product-004/PRODUCT-DECISIONS.md), and Package E as on Staging.
const CONFIG = {
  design_v2: true,
  home_own_posts: true,
  mentions: true,
  profile_grid: true,
  video_autoplay: true,
  reactions: true,
  composer_v2: false,
  creator_styling: false,
  live_camera: false,
  take_v2: false,
  take_capture: false,
  take_sequencing: false,
  activity_centre: true,
  // Founder decision (Dec 27, "limit reactions to video"): a reaction is a video, so React to this is offered only while
  // video posts are open; open here so the reaction steps (c, d) still run, as the 004B journey opens them.
  video_posts: true,
}
const SWITCHES = Object.keys(CONFIG)
// A switch's state as text ('on' or 'off'): a boolean concatenated to text reads 'true' or 'false', not psql's 't' or 'f'.
const ON_OFF = "case when enabled then 'on' else 'off' end"

let failures = 0
const check = (name, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const notCovered = (name, why) => console.log(`SKIP  ${name}  (${why})`)
const sql = (q) => execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', q]).toString().trim()
const setDirectly = (feature, on, reason) =>
  sql(`update ops.feature_switches set enabled = ${on}, updated_at = now(), updated_by = 'journey' where feature = '${feature}';
       insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('${feature}', ${on}, '${reason}', 'journey')`)
const adminHeaders = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' }

const AXE = readFileSync(path.join(__dirname, '..', 'node_modules', 'axe-core', 'axe.min.js'), 'utf8')
async function axe(page) {
  // Scan the settled screen: web fonts in and animations done (text metrics and positions are final).
  await page.evaluate(() => document.fonts.ready.then(() => null))
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))))
  await page.evaluate(AXE)
  return page.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => `${v.id} x${v.nodes.length} [${v.nodes.map((n) => n.target.join(' ')).join('; ').slice(0, 160)}]`))
}
// WCAG 2.2 AA at the page's current size; at a phone size, also no sideways scrolling.
async function screenChecks(page, label) {
  const { width } = page.viewportSize()
  const v = await axe(page)
  check(`${label} (${width} px) has no WCAG 2.2 AA violations`, v.length === 0, v.join(', '))
  if (width <= 390) {
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    check(`${label} has no sideways scrolling at ${width} px`, sideways <= 0, `${sideways}px`)
  }
}

async function createMember(email, username, displayName) {
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }) })
  const body = await r.json()
  if (!r.ok) throw new Error(`could not create ${email}: ${JSON.stringify(body)}`)
  sql(`select ops.grant_member_access('${body.id}', 'tester', 'sp004a-config-journey')`)
  sql(`update public.profiles set username = '${username}', display_name = '${displayName}' where id = '${body.id}'`)
  return body.id
}
async function tokenFor(email) {
  const r = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: PUB, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD }) })
  const body = await r.json()
  if (!body.access_token) throw new Error(`no session for ${email}: ${JSON.stringify(body).slice(0, 200)}`)
  return body.access_token
}
async function rpc(token, fn, args = {}) {
  const r = await fetch(`${API}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: PUB, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  })
  const text = await r.text()
  let body = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = text
  }
  return { status: r.status, body, text }
}
const tokenOf = (page) =>
  page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => /^sb-.*-auth-token$/.test(x))
    return k ? JSON.parse(localStorage.getItem(k)).access_token : null
  })

// The founder: the launch founder if one is already pinned, otherwise a new account pinned now (as the ads journey).
async function founderAccount() {
  let id = sql("select coalesce(founder_user_id::text, '') from ops.member_launch_settings")
  let email
  if (!id) {
    email = `s4c-f-${RUN}@example.test`
    id = await createMember(email, `s4cf${RUN}`, 'Fay Founder')
    sql(`select ops.set_launch_founder('sp004a-config-journey', '${id}', 'SET THE LAUNCH FOUNDER')`)
  } else {
    email = sql(`select email from auth.users where id = '${id}'`)
    const r = await fetch(`${API}/auth/v1/admin/users/${id}`, { method: 'PUT', headers: adminHeaders, body: JSON.stringify({ password: PASSWORD }) })
    if (!r.ok) throw new Error('could not set the founder password')
  }
  sql(`select ops.grant_member_access('${id}', 'founder', 'sp004a-config-journey')`)
  sql(`insert into social.profile_details (user_id, onboarded_at) values ('${id}', now()) on conflict (user_id) do nothing`)
  return { id, email }
}

const csp = []
const consoleErrors = []
async function newContext(browser, { colorScheme, storageState } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', colorScheme, storageState })
  await ctx.route(`${APP}/**`, async (route) => {
    if (route.request().resourceType() !== 'document') return route.continue()
    try {
      const res = await route.fetch()
      const headers = { ...res.headers() }
      if ((headers['content-type'] || '').includes('text/html')) Object.assign(headers, SECURITY_HEADERS)
      await route.fulfill({ response: res, headers })
    } catch (e) {
      if (!/disposed|closed|Target page|Route is already handled/i.test(String(e && e.message))) throw e
    }
  })
  // Every request for the camera or microphone is counted (004B's recorder and live camera would ask; 004A never does).
  await ctx.addInitScript(() => {
    window.__cameraAsked = 0
    const md = navigator.mediaDevices
    if (md && typeof md.getUserMedia === 'function') {
      const ask = md.getUserMedia.bind(md)
      md.getUserMedia = (...a) => {
        window.__cameraAsked++
        return ask(...a)
      }
    }
  })
  ctx.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) csp.push(m.text())
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) consoleErrors.push(m.text())
  })
  return ctx
}
const cameraAsked = (page) => page.evaluate(() => window.__cameraAsked || 0)

// app_features as the app reads it on a page load (the first answer), while `go` loads the page.
async function appFeatures(page, go) {
  const answer = page
    .waitForResponse((r) => r.url().endsWith('/rest/v1/rpc/app_features') && r.request().method() === 'POST', { timeout: 30000 })
    .then((r) => r.json())
    .catch(() => null)
  await go()
  return answer
}
function featuresMatch(f) {
  if (!f) return ['the app did not read app_features']
  return SWITCHES.filter((k) => f[k] !== CONFIG[k]).map((k) => `${k} is ${f[k]}, expected ${CONFIG[k]}`)
}

async function homeLoaded(page) {
  await page.locator('[data-testid="home-feed"][data-loaded="true"]').waitFor({ timeout: 30000 })
}
async function signIn(page, email) {
  await page.goto(`${APP}/sign-in?next=%2Fapp`)
  await page.getByLabel('Email address', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${APP}/app`)
  // SP-ACT-001 R1.10: first run's optional interests step ("Skip for now" is shown twice; one tap) lands on Discover.
  const skip = page.getByRole('button', { name: 'Skip for now' }).first()
  const home = page.locator('[data-testid="home-feed"][data-loaded="true"]')
  await Promise.race([skip.waitFor({ timeout: 30000 }), home.waitFor({ timeout: 30000 })])
  if (await skip.isVisible().catch(() => false)) {
    await skip.click()
    await page.getByRole('heading', { name: 'Discover', level: 1 }).waitFor()
    await page.goto(`${APP}/app`)
  }
  await homeLoaded(page)
}
const rootTheme = (page) =>
  page.evaluate(() => ({ design: document.documentElement.getAttribute('data-design'), theme: document.documentElement.getAttribute('data-theme') }))
const cardFor = (page, postId) => page.getByTestId('post').filter({ has: page.locator(`[data-testid="post-permalink"][href="/app/post/${postId}"]`) })
// Brings a card into view with its header clear of the sticky member bar. scrollIntoViewIfNeeded can leave a tall
// card's top under the bar (its height settles as media loads), and axe then reads the card's partly covered
// "More options" button as a small target. Only the scroll position changes; the scan still covers the whole page.
async function showCard(page, card) {
  await card.scrollIntoViewIfNeeded()
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))))
  await card.evaluate((el) => {
    const bar = document.querySelector('[data-testid="member-header"]')
    const clear = bar ? bar.getBoundingClientRect().bottom : 0
    const top = el.getBoundingClientRect().top
    if (top < clear + 8) window.scrollBy(0, top - clear - 8)
  })
}
async function waitFor(fn, ms = 15000) {
  const until = Date.now() + ms
  for (;;) {
    const v = fn()
    if (v) return v
    if (Date.now() > until) return v
    await sleep(250)
  }
}
const noneOf = async (page, testIds) => {
  const found = []
  for (const id of testIds) if ((await page.getByTestId(id).count()) > 0) found.push(id)
  return found
}
// 004B's reaction surfaces (the React to this sheet, the recorder, the stronger take screen, sequencing, capture).
const B_REACTION_UI = ['reaction-choice-record', 'reaction-choice-upload', 'reaction-choice-write', 'reaction-flow', 'reaction-recorder', 'reaction-camera', 'live-camera', 'take-capture', 'take-yours-heading', 'take-original-hero', 'take-kind']
// composer_v2 and creator styling (the simplified composer's bar and its Aa panel).
// SP-PRODUCT-007F (Porcelain Create) lives in the simplified composer too: its Quick Picks (the Create sheet and Create's
// Library / Photo / Video tiles), the full-screen camera and preview, and Publish above the keyboard never show while
// composer_v2 and live_camera are off.
const B_COMPOSER_UI = ['composer-toolbar', 'composer-actions', 'composer-publish', 'composer-text', 'composer-topic-chip', 'composer-style-panel', 'live-camera', 'create-modes', 'create-sheet', 'quick-pick-library', 'review-layer', 'composer-publish-keyboard', 'capture-problem-actions']

// The reaction screen as 004A has it: the existing composer, the original credited, Share reaction, nothing of 004B.
async function reactionScreen(page, creatorName, label) {
  await page.getByTestId('take-original').waitFor()
  const original = page.getByTestId('take-original')
  const credited = (await original.innerText()).includes(`Your reaction to ${creatorName}'s post`)
  check(`${label}: the existing reaction screen, "Your reaction to ${creatorName}'s post", the original shown and credited`, credited, (await original.innerText()).slice(0, 120))
  const form = page.getByTestId('post-composer')
  check(`${label}: the existing composer ("Your reaction", Share reaction), not the simplified one`,
    (await form.getAttribute('data-variant')) !== 'simple' &&
      (await page.getByRole('heading', { name: 'Your reaction', exact: true }).count()) === 1 &&
      (await form.getByRole('button', { name: 'Share reaction', exact: true }).count()) === 1)
  const b = await noneOf(page, [...B_REACTION_UI, ...B_COMPOSER_UI])
  check(`${label}: no 004B surface (no recorder, camera, sequencing, stronger take screen or style panel)`, b.length === 0, b.join(', '))
  check(`${label}: no Camera button and no Record or Upload a reaction`,
    (await page.getByRole('button', { name: /camera/i }).count()) === 0 && (await page.getByText(/Record a reaction|Upload a reaction/).count()) === 0)
}
// A reaction is a video (founder decision, Dec 27): the caption alone never shares (Share reaction waits and says why);
// with a small H.264 clip attached (sent through the real upload path) it does.
async function shareReaction(page, text) {
  const form = page.getByTestId('post-composer')
  await form.locator('[data-composer-section="text"] textarea').fill(text)
  const share = form.getByRole('button', { name: 'Share reaction', exact: true })
  check('…words alone never share: Share reaction waits and says a reaction is a video',
    (await share.isDisabled()) && /A reaction is a video/.test(await page.getByTestId('composer-needs-media').innerText()) && (await form.getByRole('button', { name: 'Add photo' }).count()) === 0)
  await form.getByTestId('media-input').setInputFiles(path.join(FIXTURES, 'h264-720p-3s.mp4'))
  await page.getByTestId('composer-needs-media').waitFor({ state: 'detached', timeout: 60000 })
  await share.click()
  await page.getByTestId('toast-region').getByText('Your reaction is live!').waitFor({ timeout: 90000 })
}
// On Home: the member's reaction, embedding the original and crediting its creator.
async function reactionOnHome(page, label, text, originalId, creatorName) {
  await page.goto(`${APP}/app`)
  await homeLoaded(page)
  const card = page.getByTestId('post').filter({ hasText: text })
  await card.first().waitFor({ timeout: 20000 }).catch(() => {})
  const n = await card.count()
  const embed = card.first().getByTestId('reaction-embed')
  const embedded = n === 1 && (await embed.count()) === 1 && (await embed.locator(`a[href="/app/post/${originalId}"]`).count()) >= 1
  const credit = embedded ? (await card.first().getByTestId('reaction-attribution').innerText().catch(() => '')).replace(/\s+/g, ' ').trim() : ''
  check(`${label}: on Home once, embedding the original and crediting ${creatorName}`, embedded && credit.includes(creatorName), `${n} card(s), "${credit}"`)
  // As in showCard: with its header clear of the sticky member bar. A tall reaction card (it embeds the original)
  // can be left with its header under the bar, and axe then reads the partly covered name link as a small target.
  if (n === 1) await showCard(page, card.first())
}

;(async () => {
  const browser = await chromium.launch({
    args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights'],
  })
  const email = (k) => `s4c-${k}-${RUN}@example.test`
  const names = { a: 'Ada Author', c: 'Cyra Creator', m: 'Mo Accepted', n: 'Nia Unaccepted' }
  const user = (k) => `s4c${k}${RUN}`
  let recorded = null
  let recordedCap // the video storage cap before the run, as text ('null' when none)
  let tF = null
  try {
    // 1. Record each switch, then set the 004A configuration as the local founder.
    const rows = sql(`select feature || '=' || ${ON_OFF} from ops.feature_switches where feature in (${SWITCHES.map((s) => `'${s}'`).join(', ')})`).split('\n').filter(Boolean)
    const found = Object.fromEntries(rows.map((r) => r.split('=')).map(([k, v]) => [k, v === 'on']))
    const missing = SWITCHES.filter((s) => !(s in found))
    if (missing.length) throw new Error(`switches missing on this database: ${missing.join(', ')}`)
    recorded = found
    console.log(`Recorded: ${SWITCHES.map((s) => `${s}=${recorded[s] ? 'on' : 'off'}`).join(', ')}`)
    const f = await founderAccount()
    tF = await tokenFor(f.email)
    for (const s of SWITCHES) {
      if (recorded[s] === CONFIG[s]) continue
      const r = await rpc(tF, 'app_founder_set_switch', { p_feature: s, p_enabled: CONFIG[s], p_reason: REASON })
      if (r.status < 300) continue
      // video_posts turns on through the founder function only after the device tests: set and recorded directly, as
      // the 004B, video and publishing journeys do on this local database.
      if (s === 'video_posts') setDirectly(s, CONFIG[s], REASON)
      else throw new Error(`could not set ${s}: ${r.status} ${r.text.slice(0, 200)}`)
    }
    // Video posts are open only with the switch on AND a video storage cap set (ops.videos_open). A reaction is a video
    // (Dec 27), so React needs both: set a cap where this local database has none, as the publishing journey does, and
    // put it back afterwards.
    recordedCap = sql('select coalesce(video_storage_cap_bytes::text, \'null\') from ops.media_settings where id')
    if (recordedCap === 'null') sql('update ops.media_settings set video_storage_cap_bytes = 50::bigint * 1024 * 1024 * 1024 where id')
    const now = sql(`select string_agg(feature || '=' || ${ON_OFF}, ',' order by feature) from ops.feature_switches where feature in (${SWITCHES.map((s) => `'${s}'`).join(', ')})`)
    const set = Object.fromEntries(now.split(',').map((r) => r.split('=')).map(([k, v]) => [k, v === 'on']))
    check('the 004A configuration is set on the local database (founder, with the reason)', SWITCHES.every((s) => set[s] === CONFIG[s]), now)
    check('…each change recorded with the reason', Number(sql(`select count(*) from ops.feature_switch_events where reason = '${REASON}' and changed_at > now() - interval '5 minutes'`)) >= SWITCHES.filter((s) => recorded[s] !== CONFIG[s]).length)

    // The members: A writes and reacts; C is the creator A follows; M accepted privacy 1.4-interim, N did not.
    const id = {}
    for (const k of Object.keys(names)) id[k] = await createMember(email(k), user(k), names[k])
    sql(`insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source) values ('${id.m}', 'privacy', '1.4-interim', 'sp004a-e2e', now(), 'in_app')`)
    check('M has accepted Member Privacy Notice 1.4-interim; N has accepted no privacy version 1.4 or later',
      sql(`select count(*) from ops.policy_acceptances where user_id = '${id.m}' and document = 'privacy' and version = '1.4-interim'`) === '1' &&
        sql(`select count(*) from ops.policy_acceptances where user_id = '${id.n}' and document = 'privacy'`) === '0')
    const post1 = sql(`insert into social.posts (author_id, body, created_at) values ('${id.c}', 'Cyra on slow mornings ${RUN}', now() - interval '2 hours') returning id`).split('\n')[0]
    const post2 = sql(`insert into social.posts (author_id, body, created_at) values ('${id.c}', 'Cyra on long walks ${RUN}', now() - interval '1 hour') returning id`).split('\n')[0]

    // ---------------------------------------------------------------- Light, 390 px: A.
    const light = await newContext(browser, { colorScheme: 'light' })
    const page = await light.newPage()
    let features = await appFeatures(page, () => signIn(page, email('a')))
    const tokenA = await tokenOf(page)
    for (const target of [id.c]) {
      const r = await rpc(tokenA, 'app_follow', { p_creator: target })
      if (r.status >= 300) throw new Error(`app_follow failed: ${r.status} ${r.text.slice(0, 200)}`)
    }
    {
      const off = featuresMatch(features)
      check('a. app_features, as the app reads it (light), is the 004A configuration', off.length === 0, off.join('; ') || SWITCHES.map((s) => `${s}=${features[s]}`).join(', '))
    }
    features = await appFeatures(page, async () => {
      await page.goto(`${APP}/app`)
      await homeLoaded(page)
    })
    check('…and again on a fresh page load after following C', featuresMatch(features).length === 0, featuresMatch(features).join('; '))
    {
      const t = await rootTheme(page)
      check('design_v2: the new visual system is on (data-design="v2"), light by the device setting', t.design === 'v2' && t.theme !== 'dark', JSON.stringify(t))
    }
    await cardFor(page, post1).first().waitFor({ timeout: 20000 })
    await screenChecks(page, 'Home (light)')

    // b. Create: the existing composer. SP-PRODUCT-007 (visual first): the post below has a photo, so photos open for
    // members first (closed again after it), as Production has them.
    openPhotos(sql)
    await page.goto(`${APP}/app/new`)
    const form = page.locator('form[data-testid="post-composer"]')
    await form.waitFor()
    {
      const b = await noneOf(page, B_COMPOSER_UI)
      check('b. Create is the existing composer, not composer_v2 (no simplified bar, no style panel)', (await form.getAttribute('data-variant')) !== 'simple' && b.length === 0, b.join(', '))
      check('…with no Camera button and no live camera', (await page.getByRole('button', { name: /camera/i }).count()) === 0 && (await page.getByTestId('live-camera').count()) === 0)
    }
    await screenChecks(page, 'Create (light)')
    // A post whose caption names M (accepted 1.4-interim) and N (not); it ends on a plain word, so no suggestion list is
    // open. SP-PRODUCT-007: with a photo (text alone no longer publishes).
    const postText = `Config check ${RUN}: thanks @${user('m')} and @${user('n')} for the walk today`
    await form.locator('[data-composer-section="text"] textarea').fill(postText)
    await attachPhoto(page, 'walk.jpg')
    await form.locator('button[type="submit"]').click()
    const ownPost = await waitFor(() => sql(`select coalesce((select id::text from social.posts where author_id = '${id.a}' and body = '${postText.replace(/'/g, "''")}' and deleted_at is null), '')`), 20000)
    check('…publishing a post (a photo with its caption) from Create works', Boolean(ownPost))
    await page.waitForURL(`${APP}/app`, { timeout: 20000 }).catch(() => {})
    await homeLoaded(page)
    const atOnce = await cardFor(page, ownPost).first().waitFor({ timeout: 10000 }).then(() => true, () => false)
    check('home_own_posts: the new post is on Home at once, without a reload', atOnce && (await cardFor(page, ownPost).count()) === 1)
    await page.reload()
    await homeLoaded(page)
    const afterReload = await cardFor(page, ownPost).first().waitFor({ timeout: 15000 }).then(() => true, () => false)
    check('…and still there, once, after a reload', afterReload && (await cardFor(page, ownPost).count()) === 1)
    await screenChecks(page, 'Home with the member\'s own post (light)')
    check('the post records no camera request', (await cameraAsked(page)) === 0)
    closePhotos(sql)

    // e. Mentions: M (accepted) recorded and notified; N (not accepted) never recorded.
    const recordedFor = (who) => sql(`select count(*) from social.mentions where item_kind = 'post' and item_id = '${ownPost}' and mentioned_id = '${who}'`)
    check('e. mentions: M (accepted privacy 1.4-interim) is recorded for the post', (await waitFor(() => recordedFor(id.m) === '1', 5000)) === true, recordedFor(id.m))
    const has351 = sql("select count(*) from supabase_migrations.schema_migrations where version = '20270128900000'") === '1'
    if (has351) {
      check('…N (no privacy 1.4 or later accepted) has no social.mentions row (20270128900000)', recordedFor(id.n) === '0', recordedFor(id.n))
      const tN = await tokenFor(email('n'))
      const actN = await rpc(tN, 'app_activity', {})
      const items = (actN.body && actN.body.items) || []
      check('…and N is not notified', actN.status < 300 && !items.some((i) => i.kind === 'mention' && i.post_id === ownPost), `${actN.status} ${JSON.stringify(items).slice(0, 160)}`)
    } else {
      notCovered('…N (no privacy 1.4 or later accepted) has no social.mentions row', 'migration 20270128900000 (recipient acceptance, PR #351) is not on this branch; without it N is recorded')
    }

    // c and d. React to this is its own button beneath the action row; Repost is one tap (founder decision, Dec 17).
    await page.goto(`${APP}/app`)
    await homeLoaded(page)
    const card1 = cardFor(page, post1).first()
    await card1.waitFor({ timeout: 20000 })
    await card1.scrollIntoViewIfNeeded()
    const react1 = card1.getByTestId('add-take')
    await react1.waitFor({ timeout: 20000 })
    check('c. React to this is its own button, the repost button opens no menu, and nothing of 004B',
      (await react1.innerText()).includes('React to this') && (await card1.getByTestId('repost-action').getAttribute('aria-haspopup')) === null && (await card1.getByTestId('repost-menu').count()) === 0 && !/Record|Upload/.test(await react1.innerText()),
      (await react1.innerText()).replace(/\s+/g, ' '))
    await react1.click()
    await page.waitForURL(/\/app\/new\?take=/)
    check('d. React to this opens the reaction screen directly (no Record / Upload sheet, no ?how=)',
      !/[?&]how=/.test(page.url()) && (await page.getByTestId('reaction-choice-record').count()) === 0 && (await page.getByTestId('reaction-choice-upload').count()) === 0, page.url())
    await reactionScreen(page, names.c, 'React to this (light)')
    await screenChecks(page, 'the reaction screen (light)')
    const take1 = `My reaction to the slow mornings ${RUN}`
    await shareReaction(page, take1)
    check('…a video reaction is published (one reaction, to C\'s post, with A\'s own video)', (await waitFor(() => sql(`select count(*) from social.reactions r join social.posts p on p.id = r.post_id where r.reactor_id = '${id.a}' and r.original_post_id = '${post1}' and p.media_kind = 'video'`) === '1', 20000)) === true)
    await reactionOnHome(page, 'the reaction (light)', take1, post1, names.c)
    await screenChecks(page, 'Home with the member\'s reaction (light)')
    check('…no camera was asked for', (await cameraAsked(page)) === 0)

    // d. ?how=record is ignored: the same reaction screen, no recorder, no camera.
    await page.goto(`${APP}/app/new?take=${post2}&how=record`)
    await reactionScreen(page, names.c, '?how=record')
    await sleep(800)
    check('…?how=record is ignored: nothing records and the camera is never asked for', (await cameraAsked(page)) === 0)
    await screenChecks(page, 'the reaction screen opened with ?how=record (light)')
    await page.goto(`${APP}/app/new?how=record`)
    await form.waitFor()
    await sleep(800)
    {
      const b = await noneOf(page, [...B_REACTION_UI, ...B_COMPOSER_UI])
      check('…and on Create without a post: the existing composer, no recorder, no camera', b.length === 0 && (await cameraAsked(page)) === 0, b.join(', '))
    }

    // profile_grid: the member's own profile as tiles, the reaction marked.
    await page.goto(`${APP}/app/profile`)
    const grid = page.getByTestId('profile-grid')
    const gridShown = await grid.waitFor({ timeout: 20000 }).then(() => true, () => false)
    check('profile_grid: the profile\'s posts are tiles, the reaction marked as one', gridShown && (await grid.getByTestId('grid-tile').count()) >= 2 && (await grid.getByTestId('grid-tile-take').count()) >= 1)
    await screenChecks(page, 'the member\'s profile grid (light)')

    // Desktop, 1440 px: Home and Create.
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${APP}/app`)
    await homeLoaded(page)
    await cardFor(page, ownPost).first().waitFor({ timeout: 15000 }).catch(() => {})
    check('at 1440 px, Home shows the member\'s own post', (await cardFor(page, ownPost).count()) === 1)
    await screenChecks(page, 'Home (light, desktop)')
    await page.goto(`${APP}/app/new`)
    await form.waitFor()
    check('at 1440 px, Create is the existing composer with no Camera button', (await noneOf(page, B_COMPOSER_UI)).length === 0 && (await page.getByRole('button', { name: /camera/i }).count()) === 0)
    await screenChecks(page, 'Create (light, desktop)')
    await page.setViewportSize({ width: 390, height: 844 })

    // The Settings choice (Appearance: Dark) wins over a light device, and is put back.
    await page.goto(`${APP}/app`)
    await homeLoaded(page)
    await page.evaluate(() => localStorage.setItem('splitpost.theme', 'dark'))
    await page.reload()
    await homeLoaded(page)
    check('Appearance set to Dark in Settings gives the dark theme on a light device', (await rootTheme(page)).theme === 'dark', JSON.stringify(await rootTheme(page)))
    await page.evaluate(() => localStorage.removeItem('splitpost.theme'))
    const stateA = await light.storageState()
    await light.close()

    // ---------------------------------------------------------------- Dark, 390 px: A (the same session).
    const dark = await newContext(browser, { colorScheme: 'dark', storageState: stateA })
    const pd = await dark.newPage()
    features = await appFeatures(pd, async () => {
      await pd.goto(`${APP}/app`)
      await homeLoaded(pd)
    })
    check('a. app_features, as the app reads it (dark), is the 004A configuration', featuresMatch(features).length === 0, featuresMatch(features).join('; '))
    check('dark: the device\'s dark setting gives the dark theme (data-theme="dark", design v2)', JSON.stringify(await rootTheme(pd)) === JSON.stringify({ design: 'v2', theme: 'dark' }), JSON.stringify(await rootTheme(pd)))
    const card2 = cardFor(pd, post2).first()
    await card2.waitFor({ timeout: 20000 })
    await showCard(pd, card2)
    await screenChecks(pd, 'Home (dark)')
    // The card's own React to this (a full-width action below the row).
    const add = card2.getByTestId('add-take')
    check('c. the card offers React to this (dark)', (await add.count()) === 1 && (await add.innerText()).includes('React to this'))
    await add.click()
    await pd.waitForURL(/\/app\/new\?take=/)
    check('d. the card\'s React to this opens the reaction screen directly (no sheet, no ?how=)', !/[?&]how=/.test(pd.url()) && (await pd.getByTestId('reaction-choice-record').count()) === 0, pd.url())
    await reactionScreen(pd, names.c, 'React to this (dark)')
    await screenChecks(pd, 'the reaction screen (dark)')
    const take2 = `My reaction to the long walks ${RUN}`
    await shareReaction(pd, take2)
    check('…a video reaction is published (dark: one reaction, to C\'s second post, with A\'s own video)', (await waitFor(() => sql(`select count(*) from social.reactions r join social.posts p on p.id = r.post_id where r.reactor_id = '${id.a}' and r.original_post_id = '${post2}' and p.media_kind = 'video'`) === '1', 20000)) === true)
    await reactionOnHome(pd, 'the reaction (dark)', take2, post2, names.c)
    await screenChecks(pd, 'Home with the member\'s reaction (dark)')
    await pd.goto(`${APP}/app/new`)
    await pd.locator('form[data-testid="post-composer"]').waitFor()
    check('b. Create (dark): the existing composer, no Camera button', (await noneOf(pd, B_COMPOSER_UI)).length === 0 && (await pd.getByRole('button', { name: /camera/i }).count()) === 0)
    await screenChecks(pd, 'Create (dark)')
    check('…no camera was asked for (dark)', (await cameraAsked(pd)) === 0)
    await dark.close()

    // ---------------------------------------------------------------- Dark, 390 px: M reads the mention in Activity.
    const darkM = await newContext(browser, { colorScheme: 'dark' })
    const pm = await darkM.newPage()
    await signIn(pm, email('m'))
    await pm.goto(`${APP}/app/activity`)
    const panel = pm.getByTestId('activity-panel-notifications')
    if (!(await panel.waitFor({ timeout: 15000 }).then(() => true, () => false))) {
      await pm.getByTestId('activity-tab-notifications').click().catch(() => {})
      await panel.waitFor({ timeout: 15000 })
    }
    const mention = panel.locator('[data-testid="activity-item"][data-kind="mention"]').filter({ hasText: names.a })
    const notified = await mention.first().waitFor({ timeout: 15000 }).then(() => true, () => false)
    check('e. M is notified: Activity lists "mentioned you" from A', notified && (await mention.first().innerText()).includes('mentioned you'), notified ? (await mention.first().innerText()).replace(/\s+/g, ' ').slice(0, 120) : 'not listed')
    await screenChecks(pm, 'Activity with the mention (dark)')
    await darkM.close()
  } catch (e) {
    failures++
    console.log(`FAIL  the journey stopped: ${e && e.stack ? e.stack : e}`)
  } finally {
    await browser.close().catch(() => {})
    // Every switch back exactly as recorded, whatever happened above.
    if (recorded) {
      const problems = []
      try {
        if (!tF) {
          const f = await founderAccount()
          tF = await tokenFor(f.email)
        }
        for (const s of SWITCHES) {
          const isOn = sql(`select enabled from ops.feature_switches where feature = '${s}'`) === 't'
          if (isOn === recorded[s]) continue
          const r = await rpc(tF, 'app_founder_set_switch', { p_feature: s, p_enabled: recorded[s], p_reason: `${REASON} (put back as recorded)` })
          if (r.status >= 300 && s === 'video_posts') setDirectly(s, recorded[s], `${REASON} (put back as recorded)`)
          else if (r.status >= 300) problems.push(`${s}: ${r.status} ${r.text.slice(0, 120)}`)
        }
      } catch (e) {
        problems.push(String(e && e.message ? e.message : e))
      }
      if (recordedCap !== undefined) {
        try {
          sql(`update ops.media_settings set video_storage_cap_bytes = ${recordedCap === 'null' ? 'null' : `${recordedCap}::bigint`} where id`)
        } catch (e) {
          problems.push(`video storage cap: ${String(e && e.message ? e.message : e)}`)
        }
        const capNow = sql('select coalesce(video_storage_cap_bytes::text, \'null\') from ops.media_settings where id')
        if (capNow !== recordedCap) problems.push(`video storage cap not restored (${capNow}, was ${recordedCap})`)
      }
      const back = SWITCHES.filter((s) => (sql(`select enabled from ops.feature_switches where feature = '${s}'`) === 't') !== recorded[s])
      check('every switch is back as recorded', problems.length === 0 && back.length === 0, [...problems, ...back.map((s) => `${s} not restored`)].join('; ') || SWITCHES.map((s) => `${s}=${recorded[s] ? 'on' : 'off'}`).join(', '))
    }
  }
  check('no Content Security Policy violations', csp.length === 0, csp.slice(0, 3).join(' | '))
  check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
  console.log(failures === 0 ? '\nSP-PRODUCT-004A configuration journey: all checks passed' : `\nSP-PRODUCT-004A configuration journey: ${failures} check(s) failed`)
  process.exit(failures === 0 ? 0 : 1)
})()
