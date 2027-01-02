// Release 1: the social core in a real browser, against a real LOCAL
// Supabase, with the vercel.json security headers applied. Two invited
// members choose their names, post, follow, build a Clique, like and comment,
// and everything survives a page reload. Run through scripts/e2e/auth-journey.sh
// (after the sign-in journey, on the same local stack and build).
// Every check prints PASS or FAIL; the process exits non zero on any failure.
const { chromium } = require('playwright')
const { execFileSync } = require('node:child_process')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const { openPhotos, closePhotos, attachPhoto } = require('./lib/visual-post.cjs')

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

const vercel = JSON.parse(readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'))
const SECURITY_HEADERS = Object.fromEntries(
  vercel.headers.find((h) => h.source === '/(.*)').headers.map((h) => [h.key.toLowerCase(), h.value.replaceAll('https://kpudeppgokpjhvaqrprn.supabase.co', API)]),
)

const RUN = String(Date.now()).slice(-7)
const PASSWORD = 'Social-Journey-42-pass'
let failures = 0
const check = (name, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const sql = (q) => execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', q]).toString().trim()
// Counts the rows matching a condition and, when there isn't exactly the
// expected number, lists them (id, created_at, body) so a failure shows
// whether it was a duplicate write, a missing one, or something else.
function rowsReport(table, where, cols = 'id, created_at, left(body, 40) as body') {
  const n = Number(sql(`select count(*) from ${table} where ${where}`))
  const rows = n > 1 ? sql(`select ${cols} from ${table} where ${where} order by created_at, 1`).split('\n').join(' ; ') : ''
  return { n, detail: rows ? `found ${n}: ${rows}` : `found ${n}` }
}
const adminHeaders = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' }

// A confirmed account. Pilot membership (20261122000000) is granted separately,
// by server code, as the founder will: signing in alone is never enough.
async function createAccount(email) {
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }) })
  const body = await r.json()
  if (!r.ok) throw new Error(`could not create ${email}: ${JSON.stringify(body)}`)
  return body.id
}
async function createMember(email) {
  const id = await createAccount(email)
  sql(`select ops.grant_member_access('${id}', 'tester', 'social-journey')`)
  return id
}
async function tokenFor(email) {
  const r = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: PUB, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD }) })
  return (await r.json()).access_token
}
async function rpc(token, fn, args = {}) {
  const r = await fetch(`${API}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: PUB, Authorization: `Bearer ${token || PUB}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  })
  const text = await r.text()
  return { status: r.status, body: text ? JSON.parse(text) : null }
}

// Every write the pages send (as the page sees it: a request the browser
// re-sends on its own over a fresh connection is not listed here, which tells
// the two apart). Printed with a failing storage check.
const writes = []
const WRITE_FNS = /\/rest\/v1\/rpc\/(app_create_post|app_add_comment)$/
const writesTo = (fn) => writes.filter((w) => w.fn === fn).map((w) => `${w.at} ${w.status ?? w.failure ?? 'pending'}`).join(', ') || 'none'
const cspViolations = []
// Accessibility (axe-core, WCAG 2.2 AA), injected through the DevTools
// protocol so the page's own Content Security Policy stays in force.
const AXE = readFileSync(path.join(__dirname, '..', 'node_modules', 'axe-core', 'axe.min.js'), 'utf8')
async function axe(page) {
  // Finished colours only, as in the other journeys: text caught halfway through a fade in reads as too faint. (Endless ones are never waited for.)
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime)).map((a) => a.finished.catch(() => null))))
  await page.evaluate(AXE)
  return page.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => `${v.id} x${v.nodes.length} [${v.nodes.map((n) => n.target.join(' ')).join('; ').slice(0, 160)}]`))
}
async function noSidewaysScroll(page, label) {
  const desktop = page.viewportSize()
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 760 })
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    check(`at ${width}px, ${label} has no sideways scrolling`, sideways <= 0, `${sideways}px`)
  }
  if (desktop) await page.setViewportSize(desktop)
}
const consoleErrors = []
async function newContext(browser, opts = {}) {
  const ctx = await browser.newContext(opts)
  ctx.on('request', (req) => {
    const m = req.method() === 'POST' && new URL(req.url()).pathname.match(WRITE_FNS)
    if (m) writes.push({ fn: m[1], req, at: new Date().toISOString().slice(11, 23) })
  })
  ctx.on('requestfinished', async (req) => {
    const w = writes.find((x) => x.req === req)
    if (w) w.status = (await req.response())?.status()
  })
  ctx.on('requestfailed', (req) => {
    const w = writes.find((x) => x.req === req)
    if (w) w.failure = req.failure()?.errorText
  })
  await ctx.route(`${APP}/**`, async (route) => {
    // A request can outlive its page (for example a font still downloading
    // when the test moves on); then there's nothing left to answer.
    // Only pages need the headers; scripts, styles, images and fonts pass
    // straight through, so they're never fetched twice.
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
  const openPage = ctx.newPage.bind(ctx)
  ctx.newPage = async () => {
    const page = await openPage()
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text())
      if (/Content Security Policy/i.test(m.text())) cspViolations.push(m.text())
    })
    return page
  }
  return ctx
}

// Runs a UI action that writes, and waits until the server has answered that
// write. Waiting for the text to appear is not enough: the composer's own
// textarea holds the same text (React keeps its text content in step with the
// value), and a like shows before its request is answered.
async function answered(page, fn, action) {
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/rest/v1/rpc/${fn}`),
    action(),
  ])
  return res.status()
}

// Sign in and choose a name, then first run's optional interests step
// (SP-ACT-001 R1.10): `setup` gives the interests to choose (and the bio and
// follow reason, entered afterwards in Edit profile, where they moved), or
// null to use "Skip for now". First run lands on Discover; this ends on Home.
// `walkWelcome` replays the four welcome screens from Help (/app/welcome). On first run they come before the name and
// are walked by e2e/lib/welcome-screens.cjs (registration-journey checks them there).
async function signInAndSetUp(page, email, username, displayName, setup = null, walkWelcome = false) {
  await page.goto(`${APP}/sign-in?next=%2Fapp`)
  await page.getByLabel('Email address', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${APP}/app`)
  // The four welcome screens (walked by the preload), then the name.
  await page.getByText('Your profile is ready').waitFor()
  await page.getByText('Step 1: Your name').waitFor()
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Display name').fill(displayName)
  await page.getByRole('button', { name: 'Continue' }).click()
  // No creator or consumer question (BL-005): interests come straight after the name.
  await page.getByRole('heading', { name: 'What are you into?' }).waitFor()
  check('setup asks nobody whether they create or consume', (await page.getByRole('heading', { name: 'What brings you to Splitpost?' }).count()) === 0)
  if (setup) {
    for (const t of setup.topics) await page.getByRole('button', { name: t, exact: true }).click()
    const v3 = await axe(page)
    check('setup step 2 (interests) has no WCAG 2.2 AA violations', v3.length === 0, v3.join(', '))
    await noSidewaysScroll(page, 'setup step 2')
    const saved = await answered(page, 'app_set_profile_details', () => page.getByRole('button', { name: 'Continue' }).click())
    check('the server accepted the interests', saved === 200 || saved === 204, String(saved))
    await page.getByRole('heading', { name: 'Discover', level: 1 }).waitFor()
    // Bio and follow reason are no longer asked in first run: Edit profile has them.
    await page.goto(`${APP}/app/profile?edit=1`)
    await page.getByLabel('Short bio').fill(setup.bio)
    await page.getByLabel('Why should people follow you?').fill(setup.followReason)
    const v4 = await axe(page)
    check('Edit profile (about you) has no WCAG 2.2 AA violations', v4.length === 0, v4.join(', '))
    await noSidewaysScroll(page, 'Edit profile')
    const savedAbout = await answered(page, 'app_set_profile_details', () => page.getByRole('button', { name: 'Save details' }).click())
    check('the server accepted the profile details', savedAbout === 200 || savedAbout === 204, String(savedAbout))
  } else {
    const saved = await answered(page, 'app_set_profile_details', () => page.getByRole('button', { name: 'Skip for now' }).first().click())
    check('"Skip for now" saves empty details, so setup is not shown again', saved === 200 || saved === 204, String(saved))
    await page.getByRole('heading', { name: 'Discover', level: 1 }).waitFor()
    check('first run lands on Discover', page.url() === `${APP}/app/discover`, page.url())
  }
  if (walkWelcome) {
    // The four welcome screens, replayed from Help: Next and Back, arrow keys, "Screen N of 4", and the way out.
    await page.goto(`${APP}/app/welcome`)
    const welcome = page.getByTestId('welcome-replay').getByTestId('welcome-screens')
    await welcome.waitFor()
    const title = () => welcome.getByRole('heading', { level: 1 }).innerText()
    const titles = [await title()]
    let said = await welcome.innerText()
    {
      const v = await axe(page)
      check('the first welcome screen has no WCAG 2.2 AA violations', v.length === 0, v.join(', '))
    }
    for (let i = 0; i < 3; i++) {
      await welcome.getByRole('button', { name: 'Next' }).click()
      titles.push(await title())
      said += ' ' + (await welcome.innerText())
    }
    check('the welcome replays the four approved screens',
      JSON.stringify(titles) === JSON.stringify(['You deserve a split.', 'Built on connections. Not algorithms.', 'We grow together. We split together.', "Don't just post. Get your split."]), titles.join(' | '))
    check('the live region says which screen is showing', (await welcome.getByTestId('welcome-announcement').innerText()).trim() === 'Screen 4 of 4')
    check('nothing in the welcome promises income, payouts or figures', !/guarantee|income|payout|\$\d|\d+\s*%|you own/i.test(said), said)
    await page.waitForTimeout(500) // let the slide finish before measuring contrast
    {
      const v = await axe(page)
      check('the welcome has no WCAG 2.2 AA violations', v.length === 0, v.join(', '))
    }
    await welcome.getByRole('button', { name: 'Back' }).click()
    check('Back returns to screen 3', (await title()) === 'We grow together. We split together.')
    await page.keyboard.press('ArrowRight')
    check('the arrow keys move between screens', (await title()) === "Don't just post. Get your split.")
    await welcome.getByRole('button', { name: "Let's get started" }).click()
    await page.getByRole('heading', { name: 'Help & getting started' }).waitFor()
  }
  await page.goto(`${APP}/app`)
  await page.getByRole('heading', { name: 'Home' }).waitFor()
}

;(async () => {
  // Same as the sign-in journey: the local stack is on a loopback address, which
  // Chromium's local-network checks would otherwise block for this test page.
  const browser = await chromium.launch({
    args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights'],
  })
  const emailA = `aye-${RUN}@example.test`
  const emailB = `bee-${RUN}@example.test`
  const userA = `aye_${RUN}`
  const userB = `bee_${RUN}`
  const idA = await createMember(emailA)
  const idB = await createMember(emailB)
  const postText = `Fractions, the easy way (${RUN})`
  // Auth limits sign-ins per address, so B's API token is fetched once and reused.
  const tokenB = await tokenFor(emailB)

  // 1. Anonymous visitors and raw table access are refused by the API itself.
  {
    const anonFeed = await rpc(null, 'app_feed')
    check('anonymous visitors cannot call the member functions', anonFeed.status === 401 || anonFeed.status === 403 || anonFeed.status === 404, String(anonFeed.status))
    const direct = await fetch(`${API}/rest/v1/posts?select=*`, { headers: { apikey: PUB, Authorization: `Bearer ${tokenB}`, 'Accept-Profile': 'social' } })
    check('members cannot read the social tables through the Data API', !direct.ok, String(direct.status))
    // Signed in, but never granted pilot membership: refused by the database itself.
    const idN = await createAccount(`nomember-${RUN}@example.test`)
    const tokenN = await tokenFor(`nomember-${RUN}@example.test`)
    const refused = await rpc(tokenN, 'app_feed')
    check('a signed-in account without pilot membership is refused by the database (no_pilot_access)', refused.status >= 400 && JSON.stringify(refused.body).includes('no_pilot_access'), JSON.stringify(refused.body).slice(0, 80))
    const state = await rpc(tokenN, 'app_access_state')
    check("that account can learn only its own state: 'none'", state.status === 200 && state.body?.[0]?.status === 'none', JSON.stringify(state.body).slice(0, 80))
    check('nothing was granted to it', sql(`select count(*) from ops.member_access where user_id = '${idN}'`) === '0')
    const early = await rpc(tokenB, 'app_feed')
    check('a member without a username is asked to finish their profile first', early.status >= 400 && JSON.stringify(early.body).includes('profile_incomplete'), JSON.stringify(early.body).slice(0, 80))
  }

  // 2. A signs in, chooses a name and posts.
  const ctxA = await newContext(browser)
  const pageA = await ctxA.newPage()
  await signInAndSetUp(pageA, emailA, userA, 'Aye Teacher', {
    topics: ['Learning', 'Books & writing'],
    bio: 'Maths teacher making fractions fun.',
    followReason: 'One five-minute maths trick every week',
  })
  check('A chose a username and display name, and the feed opened', sql(`select username || '|' || display_name from public.profiles where id = '${idA}'`) === `${userA}|Aye Teacher`)
  check(
    "A's details are stored as entered, with their interests",
    sql(`select coalesce(identity, '-') || '|' || bio || '|' || follow_reason || '|' || (onboarded_at is not null) || '|' || (select string_agg(topic, ',' order by topic) from social.member_topics where user_id = '${idA}') from social.profile_details where user_id = '${idA}'`)
      === '-|Maths teacher making fractions fun.|One five-minute maths trick every week|true|books,learning',
  )
  check('setting up a profile changed nothing about A\'s pilot membership', sql(`select cohort || '|' || status from ops.member_access where user_id = '${idA}'`) === 'tester|active')
  await pageA.reload()
  await pageA.getByRole('heading', { name: 'Home' }).waitFor()
  check('after a reload, first-time setup is not shown again', (await pageA.getByRole('progressbar', { name: 'Profile setup' }).count()) === 0)
  // Home opens on content; posting is one tap away in Create (approved design, V1).
  check('Home has no composer', (await pageA.getByLabel('Write a post').count()) === 0)
  // SP-PRODUCT-007 (visual first): a new post has a photo or video; the caption is A's text. Photos open to members for
  // these posts (as Production has them) and close again after, as the later journeys expect.
  openPhotos(sql)
  // The app reads photo availability when it loads: load it again now that photos are open.
  await pageA.reload()
  await pageA.getByRole('heading', { name: 'Home' }).waitFor()
  await pageA.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Create' }).first().click()
  await pageA.getByLabel('Write a post').fill(postText)
  await attachPhoto(pageA)
  const postStatus = await answered(pageA, 'app_create_post', () => pageA.getByRole('button', { name: 'Publish', exact: true }).click())
  check('the server accepted A\'s post', postStatus === 200, String(postStatus))
  // SP-UX-002 UX-46: publishing closes Create for Home, with a confirmation whose View post opens the post.
  await pageA.waitForURL(`${APP}/app`)
  await pageA.getByTestId('toast-region').getByText('Your post is live!').waitFor()
  // SP-PRODUCT-004 (supersedes UX-43 for the member's new post): Home opens with it, once.
  await pageA.getByTestId('home-feed').getByTestId('post').filter({ hasText: postText }).waitFor()
  check('A\'s new post is on their Home straight after publishing, once', (await pageA.getByTestId('home-feed').getByTestId('post').filter({ hasText: postText }).count()) === 1)
  await pageA.getByRole('button', { name: 'View post' }).click()
  await pageA.waitForURL(/\/app\/post\//)
  await pageA.getByTestId('post').filter({ hasText: postText }).waitFor()
  check('A\'s post: Home after publishing, then View post opens it on its own page', (await pageA.getByTestId('post').filter({ hasText: postText }).count()) === 1 && /\/app\/post\//.test(pageA.url()))
  closePhotos(sql)
  await pageA.goto(`${APP}/app/profile`)
  await pageA.getByTestId('profile-posts').getByTestId('post').filter({ hasText: postText }).waitFor()
  check('A\'s post is on their own Profile, once', (await pageA.getByTestId('profile-posts').getByTestId('post').filter({ hasText: postText }).count()) === 1)
  await pageA.goto(`${APP}/app`)
  await pageA.getByTestId('home-feed').and(pageA.locator('[data-loaded="true"]')).waitFor()
  await pageA.waitForTimeout(800)
  check('…and still on their Home, once, after a reload (SP-PRODUCT-004)', (await pageA.getByTestId('post').filter({ hasText: postText }).count()) === 1)
  {
    const posts = rowsReport('social.posts', `author_id = '${idA}' and body = '${postText}' and deleted_at is null`)
    const all = rowsReport('social.posts', `author_id = '${idA}'`)
    check('the post is stored once, as written', posts.n === 1, `${posts.detail}; all of A's posts: ${all.detail}; page sent app_create_post: ${writesTo('app_create_post')}`)
  }

  // 3. B finds A, follows, adds A to their Clique, likes and comments.
  const ctxB = await newContext(browser)
  const pageB = await ctxB.newPage()
  await signInAndSetUp(pageB, emailB, userB, 'Bee Fan', null, true)
  check("B skipped setup: B's details are empty, and setup is marked done", sql(`select coalesce(identity, '-') || '|' || coalesce(bio, '-') || '|' || (onboarded_at is not null) from social.profile_details where user_id = '${idB}'`) === '-|-|true')
  // SP-ACT-001 R1.10: no welcome cards and no tour on first run; both stay in Help (social.member_milestones unchanged by a replay).
  check('the welcome is not recorded as part of first run (Help replays never record it)', sql(`select count(*) from social.member_milestones where user_id = '${idB}' and welcome_completed_at is not null`) === '0')
  {
    await pageB.waitForTimeout(1000)
    check('Home offers a new member no tour card and starts no tour', (await pageB.getByTestId('home-tour-entry').count()) === 0 && (await pageB.getByTestId('app-tour').count()) === 0)
    const v = await axe(pageB)
    check('Home for a new member has no WCAG 2.2 AA violations', v.length === 0, v.join(', '))
    // The tour is in Help: Exit tour records one dismissal for the account.
    await pageB.goto(`${APP}/app/help`)
    await pageB.getByTestId('help-tour').click()
    const tour = pageB.getByTestId('app-tour')
    await tour.waitFor()
    await tour.getByRole('button', { name: 'Exit tour' }).click()
    await tour.waitFor({ state: 'detached' })
    await pageB.waitForTimeout(500)
    check('leaving the tour started from Help is recorded for the account', sql(`select count(*) from social.member_milestones where user_id = '${idB}' and tour_dismissed_at is not null`) === '1')
    await pageB.goto(`${APP}/app`)
    await pageB.getByRole('heading', { name: 'Home' }).waitFor()
    await pageB.waitForTimeout(1000)
    check('after leaving the tour, Home shows no tour UI, even after a reload', (await pageB.getByTestId('home-tour-entry').count()) === 0 && (await pageB.getByTestId('app-tour').count()) === 0)
    // A second device (a fresh browser context, no shared storage): first run is finished, so no welcome and no tour offer.
    const ctxB2 = await newContext(browser)
    const pageB2 = await ctxB2.newPage()
    await pageB2.goto(`${APP}/sign-in?next=%2Fapp`)
    await pageB2.getByLabel('Email address', { exact: true }).fill(emailB)
    await pageB2.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await pageB2.getByRole('button', { name: 'Sign in' }).click()
    await pageB2.getByRole('heading', { name: 'Home' }).waitFor()
    await pageB2.waitForTimeout(1500)
    check('on a second device no welcome is shown', (await pageB2.getByTestId('welcome-screens').count()) === 0)
    check('on a second device no tour is offered', (await pageB2.getByTestId('home-tour-entry').count()) === 0)
    await ctxB2.close()
  }
  {
    // An abandoned setup: left at the name step; on a second device, setup resumes at the name, with no welcome.
    const emailW = `wel-${RUN}@example.test`
    const idW = await createMember(emailW)
    const ctxW = await newContext(browser)
    const pageW = await ctxW.newPage()
    await pageW.goto(`${APP}/sign-in?next=%2Fapp`)
    await pageW.getByLabel('Email address', { exact: true }).fill(emailW)
    await pageW.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await globalThis.welcomeScreens?.pause(pageW)
    await pageW.getByRole('button', { name: 'Sign in' }).click()
    await pageW.getByTestId('welcome-screens').waitFor()
    check('a brand-new account sees the four welcome screens before its name', (await pageW.getByText('Step 1: Your name').count()) === 0)
    await globalThis.welcomeScreens?.resume(pageW)
    await pageW.getByText('Step 1: Your name').waitFor()
    await ctxW.close()
    const ctxW2 = await newContext(browser)
    const pageW2 = await ctxW2.newPage()
    await pageW2.goto(`${APP}/sign-in?next=%2Fapp`)
    await pageW2.getByLabel('Email address', { exact: true }).fill(emailW)
    await pageW2.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await pageW2.getByRole('button', { name: 'Sign in' }).click()
    // Where the member is in the welcome is kept per device: a second device shows it again (walked by the preload).
    await pageW2.getByText('Step 1: Your name').waitFor()
    await pageW2.waitForTimeout(800)
    check('nothing about the welcome is recorded for an abandoned setup', sql(`select count(*) from social.member_milestones where user_id = '${idW}' and welcome_completed_at is not null`) === '0')
    await ctxW2.close()
  }
  await pageB.getByText('Your feed is quiet').waitFor()
  check('B\'s feed is empty before following anyone', (await pageB.getByTestId('post').count()) === 0)
  // SP-UX-001 r2: Home no longer holds the Getting started checklist (it is under Help & getting started).
  check('Home shows no Getting started checklist', (await pageB.getByTestId('home-guide').count()) === 0)
  // Decision 6 (Dec 1): the empty Home says it in one line and keeps the way to find people.
  check('the empty Home says "Your feed. Your connections." with Discover people',
    /Your feed\. Your connections\./.test(await pageB.getByTestId('quiet-feed').innerText()) && !/Nobody is added/.test(await pageB.getByTestId('quiet-feed').innerText()))
  await pageB.getByTestId('quiet-feed').getByRole('link', { name: 'Discover people' }).click()
  await pageB.getByLabel('Search people, posts and topics').fill(userA)
  await pageB.getByRole('button', { name: 'Search', exact: true }).click()
  {
    const card = pageB.getByRole('region', { name: 'People' }).getByRole('listitem').filter({ hasText: 'Aye Teacher' })
    // SP-UX-003 UX-08 (D8): a card says why to follow (else the bio), what they post about, and why they're suggested.
    await card.getByText('One five-minute maths trick every week').waitFor()
    const topics = (await card.getByTestId('person-topics').count()) ? await card.getByTestId('person-topics').innerText() : ''
    // A's Books and Learning are personal interests: never shown. A has no posts or creator topics yet, so no topic chips.
    check("Discover shows why to follow A and a reason, never A's private interests, and never a stakeholder label", (await card.getByTestId('person-statement').innerText()) === 'One five-minute maths trick every week'
      && topics === '' && (await card.getByTestId('person-reason').innerText()).trim().length > 0
      && (await card.getByText(/Creator ·/).count()) === 0, topics)
    // SP-GAM-002 section 10: People is people only (no topic chips); a search shows the open tab's results.
    check('the People search shows people only: no topics and no posts',
      (await pageB.getByRole('region', { name: 'Topics' }).count()) === 0 && (await pageB.getByRole('region', { name: 'Posts' }).count()) === 0)
    // A new member is found by a word of their public bio (20261231000000), never by an interest.
    await pageB.getByLabel('Search people, posts and topics').fill('fractions')
    await pageB.getByRole('button', { name: 'Search', exact: true }).click()
    await pageB.getByRole('region', { name: 'People' }).getByRole('link', { name: 'Aye Teacher', exact: true }).waitFor()
    check('People search finds A, who has no topic posts yet, by a word of their bio', true)
    await pageB.getByLabel('Search people, posts and topics').fill('Books')
    await pageB.getByRole('button', { name: 'Search', exact: true }).click()
    await pageB.getByTestId('search-creators').getByText('“Books”').waitFor()
    await pageB.getByTestId('discover-loading').waitFor({ state: 'detached' })
    check('People search never finds A by an interest (interests are private personalization)', (await pageB.getByRole('link', { name: 'Aye Teacher', exact: true }).count()) === 0)
    await pageB.getByRole('button', { name: 'Clear search' }).click()
    await pageB.getByRole('tab', { name: 'People' }).click()
    await pageB.getByTestId('people').waitFor()
    check('the People tab has no topics', (await pageB.getByTestId('people').getByRole('group').count()) === 0
      && (await pageB.getByTestId('people').getByRole('button', { name: 'Learning', exact: true }).count()) === 0)
    // Interest-based discovery, without searching: from a topic on Topics, "People into" it.
    await pageB.getByRole('tab', { name: 'Topics' }).click()
    await pageB.getByTestId('topic-grid').getByRole('button', { name: 'Learning', exact: true }).click()
    await pageB.getByRole('link', { name: 'People into Learning' }).click()
    await pageB.getByRole('link', { name: 'Aye Teacher', exact: true }).waitFor()
    check('browsing Discover by "Learning" finds A', (await pageB.getByRole('link', { name: 'Aye Teacher', exact: true }).count()) === 1
      && (await pageB.getByTestId('people-narrowed').getByText('People into Learning').count()) === 1)
    {
      // SP-UX-003 UX-08: the whole card opens A's profile through one link (the name); nothing interactive is nested.
      const row = pageB.getByTestId('person-row').filter({ hasText: 'Aye Teacher' }).first()
      check('a People card opens the profile through one link', (await row.locator(`a[href="/app/u/${userA}"]`).count()) === 1)
      check('a People row nests no link or button inside another', (await row.locator('a a, a button, button a, button button').count()) === 0)
    }
    await pageB.goto(`${APP}/app/discover?face=creators&interest=travel`)
    await pageB.getByText(/Nobody has chosen Travel yet|Try another interest/).first().waitFor()
    check('browsing by an interest A did not choose does not list A', (await pageB.getByRole('link', { name: 'Aye Teacher', exact: true }).count()) === 0)
    await pageB.goto(`${APP}/app/discover?face=creators&interest=learning`)
    await pageB.getByRole('link', { name: 'Aye Teacher', exact: true }).waitFor()
    const v = await axe(pageB)
    check('Discover, with interests and person cards, has no WCAG 2.2 AA violations', v.length === 0, v.join(', '))
    await noSidewaysScroll(pageB, 'Discover, people into an interest')
  }
  // SP-ACT-001 R2.8: this journey checks the first-follow moment itself (e2e/lib/education-moments.cjs).
  await globalThis.educationMoments?.pause(pageB)
  await pageB.getByRole('button', { name: 'Follow Aye Teacher' }).click()
  // SP-UX-003 UX-08: the card only follows; the separate Clique choice is on the profile.
  await pageB.getByRole('button', { name: 'Following Aye Teacher, tap to unfollow' }).waitFor()
  check('after following, the card offers no Clique button', (await pageB.getByTestId('person-row').filter({ hasText: 'Aye Teacher' }).getByRole('button', { name: /Clique/ }).count()) === 0)
  {
    // SP-ACT-001 R2.8: the first follow explains itself once; it floats above the page, so close it as a member would (Escape).
    const firstFollow = pageB.getByTestId('education-first-follow')
    check('the first follow shows its one-time explanation', await firstFollow.waitFor({ timeout: 10000 }).then(() => true, () => false))
    await pageB.keyboard.press('Escape')
    await firstFollow.waitFor({ state: 'detached' })
    await globalThis.educationMoments?.resume(pageB)
  }
  await pageB.getByTestId('person-row').filter({ hasText: 'Aye Teacher' }).first().getByTestId('person-link').click()
  await pageB.waitForURL(`${APP}/app/u/${userA}`)
  await pageB.getByRole('button', { name: 'Join Clique (Aye Teacher)' }).first().click()
  await pageB.getByRole('button', { name: 'In your Clique (Aye Teacher, tap to remove)' }).waitFor()
  check('adding to the Clique says "Added to your Clique!"', ((await pageB.getByTestId('relationship-notice').innerText()) || '').includes('Added to your Clique!'))
  check('following and joining the Clique are separate records', sql(`select (select count(*) from social.follows where follower_id = '${idB}' and creator_id = '${idA}') || '|' || (select count(*) from social.clique_members where fan_id = '${idB}' and creator_id = '${idA}' and removed_at is null)`) === '1|1')

  await pageB.getByRole('link', { name: 'Home' }).first().click()
  await pageB.getByTestId('post').filter({ hasText: postText }).waitFor()
  check('A\'s post shows in B\'s feed after following, marked as in B\'s Clique', await pageB.getByTestId('post').filter({ hasText: postText }).getByText('Clique', { exact: true }).waitFor({ timeout: 5000 }).then(() => true, () => false))
  const likeStatus = await answered(pageB, 'app_like', () => pageB.getByRole('button', { name: 'Like', exact: true }).click())
  check('the server accepted B\'s like', likeStatus === 204 || likeStatus === 200, String(likeStatus))
  await pageB.getByRole('button', { name: 'Unlike, 1 like' }).waitFor()
  // SP-UX-001 UX-07: comments open inline under the card, without leaving Home.
  {
    const card = pageB.getByTestId('post').filter({ hasText: postText })
    await card.getByTestId('comment-toggle').click()
    const inline = card.getByTestId('inline-comments')
    await inline.getByLabel('Reply to Aye Teacher').waitFor()
    check('the inline composer shows no counter and no points prompt before posting', !/point|\d+\s*\/\s*\d+|characters? left/i.test(await inline.innerText()), await inline.innerText())
    await inline.getByLabel('Reply to Aye Teacher').fill('This finally made it click for my class.')
    const commentStatus = await answered(pageB, 'app_add_comment', () => inline.getByRole('button', { name: 'Post', exact: true }).click())
    check('the server accepted B\'s comment', commentStatus === 200, String(commentStatus))
    await inline.getByTestId('inline-comment').filter({ hasText: 'This finally made it click for my class.' }).waitFor()
    check('commenting inline stays on Home', new URL(pageB.url()).pathname === '/app')
    await card.getByRole('button', { name: '1 comment', exact: true }).waitFor()
    check('the card\'s comment count updates', true)
    // Points feedback only after the server confirms an award, and only then.
    await pageB.waitForTimeout(2500)
    const awarded = sql(`select coalesce(sum(points), 0) from sim.points_ledger where member_id = '${idB}' and post_id = (select id from social.posts where body = '${postText}') and action = 'meaningful_comment' and status <> 'reversal'`)
    const said = await inline.getByTestId('comment-confirmed').allInnerTexts()
    check('a confirmation appears only for a recorded award, with the server\'s points', awarded === '0' ? said.length === 0 : said.length === 1 && said[0].includes(`+${awarded} Connection Points`), `ledger ${awarded}; shown ${JSON.stringify(said)}`)
  }
  {
    const likes = rowsReport('social.likes', `user_id = '${idB}'`, 'post_id, created_at')
    const comments = rowsReport('social.comments', `author_id = '${idB}' and deleted_at is null`, 'id, created_at, post_id, left(body, 40) as body')
    check('B\'s like and comment are stored once each', likes.n === 1 && comments.n === 1, `likes ${likes.detail}; comments ${comments.detail}; page sent app_add_comment: ${writesTo('app_add_comment')}`)
  }

  // 4. Everything survives a reload (database-backed, not browser storage).
  await pageB.goto(`${APP}/app`)
  await pageB.reload()
  await pageB.getByTestId('post').filter({ hasText: postText }).waitFor()
  check('after a reload, B\'s like is still there', await pageB.getByRole('button', { name: 'Unlike, 1 like' }).isVisible())
  {
    const shown = await pageB.getByRole('button', { name: /^\d+ comments?$/ }).evaluateAll((els) => els.map((e) => e.textContent))
    const stored = rowsReport('social.comments', `author_id = '${idB}' and deleted_at is null`, 'id, created_at, post_id, left(body, 40) as body')
    check('after a reload, the comment count is still 1', await pageB.getByRole('button', { name: '1 comment', exact: true }).isVisible(), `page shows ${JSON.stringify(shown)}; stored ${stored.detail}`)
  }
  // Only the sign-in session and interface preferences (welcome seen, tips and first steps dismissed,
  // milestones already acknowledged; SP-UX-002; the tour stop to resume at, kept when B left the tour
  // started from Help above, SP-ACT-001 R1.10; which education moments were shown and the first day on this
  // device, SP-ACT-001 R2.8); never posts, likes, comments or follows.
  const appStorage = await pageB.evaluate(() =>
    Object.keys(localStorage).filter((k) => !/^sb-/.test(k) && k !== 'splitpost.design-v3-seen' && !/^splitpost\.(welcome|welcome-screens|first-run|tip|first-steps|goals-met|goalstrip|guide|tour|tour-step|milestones|education)\./.test(k)),
  )
  {
    // The device's last-seen look (so signed-out screens match it) is a display setting: only 'on' or 'off', never who or what.
    const look = await pageB.evaluate(() => localStorage.getItem('splitpost.design-v3-seen'))
    check('the remembered look holds only on or off', look === null || look === 'on' || look === 'off', String(look))
  }
  {
    // The education record holds only its version, the first day and when each moment was shown: never who was followed.
    const records = await pageB.evaluate(() =>
      Object.keys(localStorage).filter((k) => /^splitpost\.education\./.test(k)).map((k) => localStorage.getItem(k)),
    )
    check(
      'the education record holds only the first day and which moments were shown',
      records.every((v) => {
        try {
          const o = JSON.parse(v)
          return (
            Object.keys(o).every((k) => ['v', 'firstDay', 'seen'].includes(k)) &&
            Object.keys(o.seen).every((k) => ['first_follow', 'first_points', 'welcome_back'].includes(k)) &&
            Object.values(o.seen).every((t) => typeof t === 'string' && !Number.isNaN(Date.parse(t)))
          )
        } catch {
          return false
        }
      }),
      records.join(','),
    )
  }
  {
    // The tour stop holds only the tour version and a stop name.
    const stops = await pageB.evaluate(() =>
      Object.keys(localStorage).filter((k) => /^splitpost\.tour-step\./.test(k)).map((k) => localStorage.getItem(k)),
    )
    check(
      'the saved tour stop holds only the tour version and a stop name',
      stops.every((v) => {
        try {
          const o = JSON.parse(v)
          return Object.keys(o).sort().join(',') === 'step,version' && /^[a-z0-9-]+$/.test(o.step)
        } catch {
          return false
        }
      }),
      stops.join(','),
    )
  }
  check('no social data is kept in browser storage', appStorage.length === 0, appStorage.join(','))

  // 4b. Unseen-first: A posts after B followed, so B sees A in the catch-up
  //     strip, opens catch-up, reads the post (2 s on screen, then the batch
  //     is sent), and the strip empties. The feed stays chronological.
  {
    const unseenText = `Something new for catch-up (${RUN})`
    sql(`insert into social.posts (author_id, body) values ('${idA}', '${unseenText}')`)
    await pageB.goto(`${APP}/app`)
    const strip = pageB.getByRole('region', { name: 'Your Clique' })
    await strip.waitFor()
    const link = strip.getByRole('link', { name: 'Aye Teacher has 1 new post' })
    await link.waitFor()
    check('a Clique member with a new post is in the Clique row at the top of Home, marked as new, with a count of 1', (await link.getAttribute('data-unseen')) === 'true')
    check('the post published before the follow is not new', (await strip.locator('[data-unseen="true"]').count()) === 1)
    check('the Home feed stays chronological: the newest post first', ((await pageB.getByTestId('post').first().textContent()) || '').includes(unseenText))
    {
      // The whole Home page: posts (Like, comments, Report) and the Clique row.
      const v = await axe(pageB)
      check('Home, with posts and the Clique row, has no WCAG 2.2 AA violations', v.length === 0, v.join(', '))
    }
    const desktop = pageB.viewportSize()
    for (const width of [390, 320]) {
      await pageB.setViewportSize({ width, height: 760 })
      const sideways = await pageB.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      const culprit = sideways > 0 ? await pageB.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1).slice(-3).map((e) => `${e.tagName}.${String(e.className).slice(0, 60)}[${e.getAttribute('data-testid') || ''}]`).join(' | ')) : ''
      check(`at ${width}px, Home with the Clique row has no sideways scrolling`, sideways <= 0, `${sideways}px ${culprit}`)
      await pageB.screenshot({ path: `${process.env.SCREENSHOT_DIR || '/tmp'}/unseen-strip-${width}.png` })
    }
    if (desktop) await pageB.setViewportSize(desktop)
    await link.click()
    await pageB.getByRole('heading', { name: 'Catching up with Aye Teacher' }).waitFor()
    await pageB.getByTestId('post').filter({ hasText: unseenText }).waitFor()
    const recorded = async () => sql(`select count(*) from social.post_views v join social.posts s on s.id = v.post_id where v.viewer_id = '${idB}' and s.body = '${unseenText}'`)
    for (let i = 0; i < 40 && (await recorded()) !== '1'; i++) await pageB.waitForTimeout(500)
    check('reading a post in catch-up records it as viewed, once', (await recorded()) === '1', `rows: ${await recorded()}`)
    check('your own posts are never recorded as viewed', sql(`select count(*) from social.post_views v join social.posts s on s.id = v.post_id where v.viewer_id = s.author_id`) === '0')
    await pageB.getByRole('link', { name: 'Back to Home' }).click()
    await pageB.getByTestId('post').first().waitFor()
    await pageB.waitForTimeout(500)
    const after = pageB.getByRole('region', { name: 'Your Clique' }).getByRole('link', { name: 'Aye Teacher has nothing new' })
    for (let i = 0; i < 10 && (await after.count()) === 0; i++) await pageB.waitForTimeout(500)
    check('after reading, the Clique member is no longer marked as new', (await after.getAttribute('data-unseen')) === 'false')
  }

  // 4c. UX-49 (founder acceptance): Home has no All / Following / My Clique strip and nothing in its
  //     place; the default feed lists every post once, and an old ?feed= address opens the same feed.
  {
    await pageB.goto(`${APP}/app`)
    await pageB.getByTestId('post').first().waitFor()
    check('Home shows no filter strip', (await pageB.getByRole('radiogroup').count()) === 0 && (await pageB.getByTestId('home-filter').count()) === 0)
    const ids = async () => pageB.getByTestId('post-permalink').evaluateAll((els) => els.map((e) => e.getAttribute('href')))
    const once = (list) => new Set(list).size === list.length
    const all = await ids()
    check('the default Home lists each post once', all.length > 0 && once(all), String(all.length))
    {
      const v = await axe(pageB)
      check('Home has no WCAG 2.2 AA violations', v.length === 0, v.join(', '))
    }
    await pageB.goto(`${APP}/app?feed=clique`)
    await pageB.getByTestId('post').first().waitFor()
    await pageB.waitForFunction((n) => document.querySelectorAll('[data-testid="post-permalink"]').length >= n, all.length, { timeout: 10000 }).catch(() => null)
    const again = await ids()
    check('an old ?feed=clique address opens the same default feed', (await pageB.getByRole('radiogroup').count()) === 0 && JSON.stringify([...again].sort()) === JSON.stringify([...all].sort()), `${again.length} vs ${all.length}`)
  }

  // 5. Following is unlimited; My Clique holds 25 (SP-PRODUCT-004, 20270128700000). When it is full, joining
  //    someone new replaces someone, who stays in Following.
  {
    const others = []
    for (let i = 1; i <= 26; i++) {
      const email = `clique${i}-${RUN}@example.test`
      const id = await createMember(email)
      sql(`update public.profiles set username = 'cq${i}_${RUN}', display_name = 'Maker ${i}' where id = '${id}'`)
      others.push(id)
    }
    for (const id of others) await rpc(tokenB, 'app_follow', { p_creator: id })
    check('B follows 27 creators (follows are unlimited)', sql(`select count(*) from social.follows where follower_id = '${idB}'`) === '27')
    for (const id of others.slice(0, 24)) await rpc(tokenB, 'app_clique_add', { p_creator: id })
    const extra = await rpc(tokenB, 'app_clique_add', { p_creator: others[24] })
    check('a 26th Clique creator is refused (clique_full) and nothing changes', extra.status >= 400 && JSON.stringify(extra.body).includes('clique_full')
      && sql(`select count(*) from social.clique_members where fan_id = '${idB}' and removed_at is null`) === '25', `${extra.status} ${JSON.stringify(extra.body).slice(0, 80)}`)
    const anon = await rpc(null, 'app_clique_replace', { p_remove: others[0], p_add: others[24] })
    check('signed-out visitors cannot replace Clique creators', anon.status === 401 || anon.status === 403 || anon.status === 404, String(anon.status))

    await pageB.goto(`${APP}/app/clique`)
    await pageB.getByText('25 of 25 in your Clique').waitFor()
    check('the Clique page lists all 27 followed creators in Following', (await pageB.getByRole('region', { name: 'Following' }).getByRole('listitem').count()) === 27)
    check('the page explains that Clique membership and earning are separate', (await pageB.getByTestId('clique-earning-note').textContent()).includes('earning Connection Points are separate'))
    await pageB.getByRole('button', { name: /^Join Clique \(Maker 26; your Clique is full/ }).click()
    const sheet = pageB.getByTestId('clique-replace')
    await sheet.waitFor()
    await sheet.getByRole('radio', { name: 'Maker 1', exact: true }).check()
    await sheet.getByTestId('clique-replace-next').click()
    await pageB.getByRole('heading', { name: 'Replace this creator?' }).waitFor()
    const disclosure = await pageB.getByTestId('clique-replace-disclosure').textContent()
    check('the confirmation names both creators and discloses earning eligibility before anything changes',
      disclosure.startsWith("You'll continue following Maker 1, but they'll leave your Clique. Maker 26 may")
        && disclosure.includes('eligible for Connection Points')
        && sql(`select count(*) from social.clique_members where fan_id = '${idB}' and creator_id = '${others[0]}' and removed_at is null`) === '1', disclosure)
    await pageB.getByRole('button', { name: 'Confirm replacement' }).click()
    await sheet.waitFor({ state: 'detached' })
    await pageB.getByText('25 of 25 in your Clique').waitFor()
    check('replacing keeps 25, adds Maker 26 and keeps following Maker 1',
      sql(`select (select count(*) from social.clique_members where fan_id = '${idB}' and creator_id = '${others[25]}' and removed_at is null) || '|' || (select count(*) from social.clique_members where fan_id = '${idB}' and creator_id = '${others[0]}' and removal_reason = 'replaced') || '|' || (select count(*) from social.follows where follower_id = '${idB}' and creator_id = '${others[0]}')`) === '1|1|1')
    await pageB.getByRole('region', { name: 'My Clique' }).getByRole('button', { name: 'Remove from Clique (Maker 2, you keep following them)' }).click()
    // SP-PRODUCT-004: removing asks first, in view.
    await pageB.getByTestId('remove-clique-confirm').click()
    await pageB.getByText('24 of 25 in your Clique').waitFor()
    check('removing from the Clique keeps the follow', sql(`select count(*) from social.follows where follower_id = '${idB}' and creator_id = '${others[1]}'`) === '1')
    const self = await rpc(tokenB, 'app_follow', { p_creator: idB })
    check('members cannot follow themselves', self.status >= 400 && JSON.stringify(self.body).includes('cannot_follow_self'))
  }

  // 6. Unfollowing closes the Clique membership and keeps the history.
  await pageB.goto(`${APP}/app/u/${userA}`)
  await pageB.getByRole('button', { name: 'Following (Aye Teacher, tap to unfollow)' }).click()
  await pageB.getByRole('button', { name: 'Follow Aye Teacher' }).waitFor()
  check(
    'unfollowing closes the Clique membership (reason "unfollowed") and records the unfollow',
    sql(`select (select count(*) from social.clique_members where fan_id = '${idB}' and creator_id = '${idA}' and removal_reason = 'unfollowed') || '|' || (select count(*) from social.follow_events where follower_id = '${idB}' and creator_id = '${idA}')`) === '1|2',
  )

  // 7. A sees B's comment on their post, and only A can delete the post.
  // A opens the post from their profile; the owner's actions live on the card's menu.
  await pageA.goto(`${APP}/app/u/${userA}`)
  // SP-UX-001: the profile lists post cards; the card's time opens the post's own page.
  await pageA.getByTestId('post').filter({ hasText: postText }).getByTestId('post-permalink').click()
  await pageA.waitForURL(/\/app\/post\//)
  const postCard = pageA.getByTestId('post').filter({ hasText: postText })
  await postCard.waitFor()
  await pageA.getByTestId('comment').first().waitFor()
  check('A sees one comment on their post', /(^|\D)1 comment(?!s)/.test(await postCard.textContent()))
  check('A sees B’s comment under it', (await pageA.getByTestId('comment').count()) === 1)
  await postCard.getByRole('button', { name: 'More options for your post' }).click()
  await postCard.getByRole('button', { name: 'Delete post' }).click()
  // SP-PRODUCT-004: the confirmation opens in view (a sheet on phones, a centred dialog on desktop).
  await pageA.getByTestId('delete-post-confirm').click()
  await postCard.waitFor({ state: 'detached' })
  check('A deleted their post (kept as deleted, never shown)', sql(`select count(*) from social.posts where author_id = '${idA}' and deleted_at is not null`) === '1')

  // 7b. Publishing reliability (issue #48): a double click, and a retry after
  // an answer that never arrived, each store one post or comment. The page
  // sends a request id, and the database returns the first row for a repeat.
  {
    const errorsBefore = consoleErrors.length
    const countWhere = (table, where) => rowsReport(table, where)
    openPhotos(sql)
    await pageA.goto(`${APP}/app/new`)
    await pageA.getByLabel('Write a post').waitFor()

    const twice = `Pressed twice (${RUN})`
    await pageA.getByLabel('Write a post').fill(twice)
    await attachPhoto(pageA, 'twice.jpg')
    await answered(pageA, 'app_create_post', () => pageA.getByRole('button', { name: 'Publish', exact: true }).dblclick())
    // Publishing returns to Home (UX-46), which never lists your own posts (UX-43): View post opens it.
    await pageA.waitForURL(`${APP}/app`)
    await pageA.getByRole('button', { name: 'View post' }).last().click()
    await pageA.waitForURL(/\/app\/post\//)
    await pageA.getByTestId('post').filter({ hasText: twice }).waitFor()
    await pageA.waitForTimeout(500) // room for a second request, if one had been sent
    const dbl = countWhere('social.posts', `author_id = '${idA}' and body = '${twice}'`)
    check('a double click on Post stores the post once', dbl.n === 1, `${dbl.detail}; page sent app_create_post: ${writesTo('app_create_post')}`)

    // The first request reaches the server and is stored, but its answer is thrown away.
    const lost = `Answer lost once (${RUN})`
    let dropped = false
    await pageA.route('**/rest/v1/rpc/app_create_post', async (route) => {
      if (dropped) return route.continue()
      dropped = true
      await route.fetch()
      await route.abort('connectionreset')
    })
    await pageA.goto(`${APP}/app/new`)
    await pageA.getByLabel('Write a post').fill(lost)
    await attachPhoto(pageA, 'lost.jpg')
    await pageA.getByRole('button', { name: 'Publish', exact: true }).click()
    await pageA.getByText("We couldn't reach Splitpost. Check your connection and try again.").waitFor()
    check('when the answer is lost, the server has already stored the post', countWhere('social.posts', `author_id = '${idA}' and body = '${lost}'`).n === 1)
    const retried = await answered(pageA, 'app_create_post', () => pageA.getByRole('button', { name: 'Publish', exact: true }).click())
    // Publishing returned to Home (UX-46); View post opens the post's own page, where comments are.
    await pageA.waitForURL(`${APP}/app`)
    await pageA.getByRole('button', { name: 'View post' }).last().click()
    await pageA.waitForURL(/\/app\/post\//)
    await pageA.getByTestId('post').filter({ hasText: lost }).waitFor()
    const once = countWhere('social.posts', `author_id = '${idA}' and body = '${lost}'`)
    check('a retry after a lost answer is accepted and the post is stored once', retried === 200 && once.n === 1, `status ${retried}; ${once.detail}; page sent app_create_post: ${writesTo('app_create_post')}`)
    await pageA.unroute('**/rest/v1/rpc/app_create_post')
    closePhotos(sql)

    // The same for a comment, on that post.
    const said = `Said once (${RUN})`
    let droppedComment = false
    await pageA.route('**/rest/v1/rpc/app_add_comment', async (route) => {
      if (droppedComment) return route.continue()
      droppedComment = true
      await route.fetch()
      await route.abort('connectionreset')
    })
    await pageA.getByLabel('Write a comment').fill(said)
    await pageA.getByRole('button', { name: 'Comment', exact: true }).click()
    await pageA.getByText("We couldn't reach Splitpost. Check your connection and try again.").waitFor()
    const commentRetry = await answered(pageA, 'app_add_comment', () => pageA.getByRole('button', { name: 'Comment', exact: true }).click())
    await pageA.getByTestId('comment').filter({ hasText: said }).waitFor()
    const c1 = countWhere('social.comments', `author_id = '${idA}' and body = '${said}'`)
    check('a comment retried after a lost answer is stored once', commentRetry === 200 && c1.n === 1, `status ${commentRetry}; ${c1.detail}; page sent app_add_comment: ${writesTo('app_add_comment')}`)
    await pageA.unroute('**/rest/v1/rpc/app_add_comment')

    // The two answers thrown away on purpose show as network errors in the
    // console. Remove only those; any other error still fails the journey.
    for (let i = consoleErrors.length - 1; i >= errorsBefore; i--) {
      if (/Failed to load resource|ERR_CONNECTION_RESET|ERR_FAILED/.test(consoleErrors[i])) consoleErrors.splice(i, 1)
    }
  }

  // 8. Phones get the tab bar and the same pages (B's session is reused: no extra sign-in).
  {
    const ctx = await newContext(browser, { viewport: { width: 390, height: 844 }, storageState: await ctxB.storageState() })
    const page = await ctx.newPage()
    await page.goto(`${APP}/app`)
    await page.getByRole('heading', { name: 'Home' }).waitFor()
    const tabs = page.getByRole('navigation', { name: 'Main' }).last()
    check('on a phone, the tab bar offers Home, Discover, Create, Clique and Profile', (await tabs.getByRole('link').count()) === 5)
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    check('no sideways scrolling on a phone', extra <= 0, `${extra}px`)
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 740 })
      await page.goto(`${APP}/app/discover?face=creators`)
      await page.getByRole('search').waitFor()
      await page.getByRole('listitem').first().waitFor()
      const discoverSideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      const discoverClipped = await page.evaluate(() => [...document.querySelectorAll('main button, main a')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.left < 0 || r.right > document.documentElement.clientWidth) }).length)
      check(`at ${width}px, Discover has no sideways scrolling or clipped controls`, discoverSideways <= 0 && discoverClipped === 0, `${discoverSideways}px, ${discoverClipped} clipped`)
      await page.screenshot({ path: `${process.env.SCREENSHOT_DIR || '/tmp'}/discover-${width}.png`, fullPage: false })
      await page.goto(`${APP}/app/catch-up/${userA}`)
      await page.getByRole('heading', { name: 'Catching up with Aye Teacher' }).waitFor()
      const catchUpSideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      check(`at ${width}px, the catch-up page has no sideways scrolling`, catchUpSideways <= 0, `${catchUpSideways}px`)
      await page.goto(`${APP}/app/clique`)
      await page.getByRole('region', { name: 'Following' }).waitFor()
      const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      check(`at ${width}px, the Clique page has no sideways scrolling`, sideways <= 0, `${sideways}px`)
      const headings = await page.getByRole('heading', { level: 2 }).allTextContents()
      check(`at ${width}px, the Clique page shows My Clique first, then Following`, JSON.stringify(headings) === JSON.stringify(['My Clique', 'Following']), JSON.stringify(headings))
      const copy = await page.evaluate(() => [document.body.innerText, ...[...document.querySelectorAll('[aria-label],[title]')].map((e) => (e.getAttribute('aria-label') || '') + (e.getAttribute('title') || ''))].join(' '))
      check(`at ${width}px, nothing on the Clique page says "Inner Clique"`, !/inner\s*clique/i.test(copy))
      const clipped = await page.evaluate(() => [...document.querySelectorAll('main button, main a')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.left < 0 || r.right > document.documentElement.clientWidth) }).length)
      check(`at ${width}px, every button and link on the Clique page fits on screen`, clipped === 0, `${clipped} clipped`)
      await page.screenshot({ path: `${process.env.SCREENSHOT_DIR || '/tmp'}/clique-${width}.png`, fullPage: false })
    }
    await ctx.close()
  }

  check('no Content Security Policy violations', cspViolations.length === 0, cspViolations.slice(0, 2).join(' | '))
  check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 2).join(' | '))

  await browser.close()
  console.log(failures ? `\n${failures} social journey check(s) failed` : '\nALL SOCIAL JOURNEY CHECKS PASSED')
  process.exit(failures ? 1 : 0)
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
