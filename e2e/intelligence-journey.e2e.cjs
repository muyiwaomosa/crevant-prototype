// Intelligence (20261210000000) for all four stakeholders, in a real browser
// against a LOCAL Supabase with the production security headers:
//
//  1. a fan follows a creator from search, opens a post and leaves a thoughtful
//     comment; My Split tells them what happened, what it means and what next;
//  2. the creator's Profile has four faces (Profile, Reach, Connection,
//     Earnings): availability versus reach, where followers came from, this
//     week's connections, simulated money apart from actual income;
//  3. the founder's Control Center shows the North Star with these test
//     accounts excluded and counted apart, labels every figure, exports, and
//     lists hypotheses as hypotheses.
// Figures are checked against the database. WCAG 2.2 AA, 320 and 390 px, no CSP violations.
const { chromium } = require('playwright')
const { execFileSync } = require('node:child_process')
const { readFileSync } = require('node:fs')
const path = require('node:path')

const env = (k) => {
  const v = process.env[k]
  if (!v) throw new Error(`Missing ${k}; run through scripts/e2e/auth-journey.sh`)
  return v
}
const APP = env('APP_URL')
const API = env('API_URL')
const DB = env('DB_URL')
const MAIL = env('MAILPIT_URL')
const SERVICE = env('SERVICE_ROLE_KEY')
const PUB = env('PUBLISHABLE_KEY')
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(API)) throw new Error('Refusing: not a local Supabase')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const vercel = JSON.parse(readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'))
const SECURITY_HEADERS = Object.fromEntries(
  vercel.headers.find((h) => h.source === '/(.*)').headers.map((h) => [h.key.toLowerCase(), h.value.replace(/https:\/\/[a-z0-9]+\.supabase\.co/g, API)]),
)
const RUN = String(Date.now()).slice(-7)
const PASSWORD = 'Insight-Journey-42-pass'
let failures = 0
const check = (name, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const sql = (q) => execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', q]).toString().trim()
const adminHeaders = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' }

const AXE = readFileSync(path.join(__dirname, '..', 'node_modules', 'axe-core', 'axe.min.js'), 'utf8')
async function axe(page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))))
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
async function screenChecks(page, label) {
  const v = await axe(page)
  check(`${label} has no WCAG 2.2 AA violations`, v.length === 0, v.join(', '))
  await noSidewaysScroll(page, label)
}

// A member with a finished profile: created, granted, named, and set up.
async function createMember(email, username, displayName) {
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }) })
  const body = await r.json()
  if (!r.ok) throw new Error(`could not create ${email}: ${JSON.stringify(body)}`)
  sql(`select ops.grant_member_access('${body.id}', 'tester', 'intelligence-journey')`)
  sql(`update public.profiles set username = '${username}', display_name = '${displayName}' where id = '${body.id}'`)
  return body.id
}
async function tokenFor(email) {
  const r = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: PUB, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD }) })
  return (await r.json()).access_token
}
async function rpc(token, fn, args = {}) {
  const r = await fetch(`${API}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: PUB, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  })
  const text = await r.text()
  return { status: r.status, body: text ? JSON.parse(text) : null }
}

const csp = []
const consoleErrors = []
async function newContext(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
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
  ctx.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) csp.push(m.text())
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) consoleErrors.push(m.text())
  })
  return ctx
}


async function emailLink(email, type) {
  for (let i = 0; i < 80; i++) {
    const r = await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`).then((x) => x.json())
    for (const m of r.messages || []) {
      const full = await fetch(`${MAIL}/api/v1/message/${m.ID}`).then((x) => x.json())
      const href = ((full.HTML || full.Text).match(/href="([^"]+)"/) || [])[1]
      if (href && href.replace(/&amp;/g, '&').includes(`type=${type}`)) return href.replace(/&amp;/g, '&')
    }
    await sleep(250)
  }
  throw new Error(`No ${type} email for ${email}`)
}
// The founder: the launch founder if one is already pinned in this database
// (an earlier journey may have done it), otherwise a new account pinned now.
async function founderAccount() {
  let id = sql('select coalesce(founder_user_id::text, \'\') from ops.member_launch_settings')
  let email
  if (!id) {
    email = `in-f-${RUN}@example.test`
    id = await createMember(email, `inf${RUN}`, 'Fay Founder')
    sql(`select ops.set_launch_founder('intelligence-journey', '${id}', 'SET THE LAUNCH FOUNDER')`)
    sql(`select ops.grant_member_access('${id}', 'founder', 'intelligence-journey')`)
  } else {
    email = sql(`select email from auth.users where id = '${id}'`)
    // Local test database only: give the existing founder this journey's password.
    const r = await fetch(`${API}/auth/v1/admin/users/${id}`, { method: 'PUT', headers: adminHeaders, body: JSON.stringify({ password: PASSWORD }) })
    if (!r.ok) throw new Error('could not set the founder password')
    sql(`select ops.grant_member_access('${id}', 'founder', 'intelligence-journey')`)
  }
  sql(`insert into social.profile_details (user_id, onboarded_at) values ('${id}', now()) on conflict (user_id) do nothing`)
  return { id, email }
}
const points = async (page) => (await page.getByTestId('split-points').innerText()).replace(/\s+/g, ' ')

async function signIn(page, email) {
  await page.goto(`${APP}/sign-in?next=%2Fapp`)
  await page.getByLabel('Email address', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${APP}/app`)
  // Profile details are not set for these accounts: skip the optional steps once.
  // SP-ACT-001 R1.10: first run's optional interests step ("Skip for now" is shown twice; one tap) lands on Discover.
  const skip = page.getByRole('button', { name: 'Skip for now' }).first()
  const home = page.getByRole('heading', { name: 'Home' })
  await Promise.race([skip.waitFor(), home.waitFor()])
  if (await skip.isVisible().catch(() => false)) {
    await skip.click()
    await page.getByRole('heading', { name: 'Discover', level: 1 }).waitFor()
    await page.goto(`${APP}/app`)
  }
  await home.waitFor()
}





;(async () => {
  const browser = await chromium.launch({
    args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights'],
  })
  try {
    const email = (k) => `in-${k}-${RUN}@example.test`
    const c = await createMember(email('c'), `inc${RUN}`, 'Ines Creator')
    const a = await createMember(email('a'), `ina${RUN}`, 'Ari Fan')
    const f = await founderAccount()
    const tC = await tokenFor(email('c'))
    const tA = await tokenFor(email('a'))
    const post = (await rpc(tC, 'app_create_post', { p_body: `How I plan meals for a week ${RUN}` })).body
    await rpc(tC, 'app_set_post_topic', { p_post: post, p_topic: 'food' })
    await rpc(tA, 'app_follow', { p_creator: c, p_source: 'search' })

    // 1. Ari opens the post and comments; My Split explains the week.
    {
      const ctx = await newContext(browser)
      const page = await ctx.newPage()
      await signIn(page, email('a'))
      await page.goto(`${APP}/app/post/${post}`)
      await page.getByLabel('Write a comment').fill('This plan saves me hours every Sunday, thank you for sharing it.')
      await page.getByRole('button', { name: 'Comment' }).click()
      await page.getByTestId('comment').filter({ hasText: 'saves me hours' }).waitFor()
      for (let i = 0; i < 20 && sql(`select count(*) from social.post_opens where viewer_id = '${a}' and post_id = '${post}'`) !== '1'; i++) await sleep(250)
      check('opening the post is recorded once', sql(`select count(*) from social.post_opens where viewer_id = '${a}'`) === '1')
      // SP-UX-001 UX-20: Insights is content, audience, connections and performance; contributions stay with My Split.
      await page.goto(`${APP}/app/insights`)
      await page.getByTestId('hub-views').waitFor()
      const t = (await page.locator('main').innerText()).replace(/\s+/g, ' ')
      const tile = page.getByTestId('insights-split-link')
      check('Insights shows no contribution panel and no money (My Split keeps them; a Simulated link-out only)', (await page.getByTestId('contribution-insight').count()) === 0 && !/Actual income|\$[0-9]/.test(t) && (await tile.getAttribute('href')) === '/app/split' && /Simulated/.test(await tile.innerText()), t.slice(0, 200))
      await screenChecks(page, 'Insights for a fan')
      await ctx.close()
    }

    // 2. Ines's four faces.
    {
      const ctx = await newContext(browser)
      const page = await ctx.newPage()
      await signIn(page, email('c'))
      await page.goto(`${APP}/app/profile`)
      // UX-51: the chart in the header is the way to the Insights hub (no second row on the profile).
      await page.getByTestId('profile-header').waitFor()
      check('the header links to the Insights hub from the profile, and the profile has no Insights row', (await page.getByTestId('header-insights').getAttribute('href')) === '/app/insights' && (await page.getByTestId('insights-entry').count()) === 0)
      await page.getByTestId('member-header').getByRole('link', { name: 'Insights' }).click()
      await page.getByRole('heading', { name: 'Insights', level: 1 }).waitFor()
      // SP-UX-003 UX-07: three swipeable views (Overview, Audience, Content) with tabs; the viewer summary arrives with the server's answer.
      const tabs = await page.getByTestId('hub-tabs').getByRole('tab').allInnerTexts()
      check('Insights has the three approved views', JSON.stringify(tabs) === JSON.stringify(['Overview', 'Audience', 'Content']), JSON.stringify(tabs))
      await page.getByTestId('hub-reached').getByTestId('not-measured').or(page.getByTestId('hub-reached').getByTestId('metric-value')).first().waitFor()
      await page.getByRole('tab', { name: 'Audience' }).click()
      const aud = (await page.getByTestId('hub-view-audience').innerText()).replace(/\s+/g, ' ')
      // One follower saw a post and one new follower came from search: both below the privacy minimum of 5.
      check('Audience: followers who saw a post and follow sources stay below the privacy minimum', /Followers who saw a post .*Fewer than 5/.test(aud) && !/Search 1/.test(aud), aud)
      await screenChecks(page, 'Insights')
      await page.getByRole('tab', { name: 'Content' }).click()
      const content = (await page.getByTestId('hub-view-content').innerText()).replace(/\s+/g, ' ')
      const expected = sql(`select count(*) from ops.connections(ops.week_start(now()), now()) where creator = '${c}'`)
      check('Content: this week\'s engaged followers match the database, below 5 as "Fewer than 5"', expected === '1' && /Engaged followers this week Fewer than 5/.test(content), `${expected}: ${content.slice(0, 160)}`)
      // UX-20: no earnings on Insights; a link-out to My Split instead.
      check('Insights has no money section, only the link to My Split', (await page.getByTestId('money-face').count()) === 0 && (await page.getByTestId('insights-split-link').getAttribute('href')) === '/app/split')
      check('Top posts: under 5 people nothing is listed, with the reason', (await page.getByTestId('top-post').count()) === 0 && /once a post reaches 5 people/.test(content), content)
      await ctx.close()
    }

    // 3. The founder's Control Center.
    {
      const ctx = await newContext(browser)
      const page = await ctx.newPage()
      await signIn(page, f.email)
      await page.goto(`${APP}/app/settings`) // SP-UX-001 r2: the founder's tools are in Settings
      await page.getByRole('link', { name: 'Control Center' }).click()
      const cc = page.getByTestId('control-center')
      await cc.waitFor()
      const ns = Number(await page.getByTestId('north-star').innerText())
      const db = sql(`select count(*) filter (where not test) || ',' || count(*) filter (where test) from ops.connections(ops.week_start(now()), now())`).split(',').map(Number)
      check('the North Star matches the database, with test accounts excluded', ns === db[0], `${ns} vs ${db}`)
      check('test-data connections are counted apart', (await cc.innerText()).includes(`${db[1]} test-data connections excluded`) && db[1] >= 1)
      const all = (await page.locator('main').innerText()).replace(/\s+/g, ' ')
      check('simulated money is labelled, and hypotheses are labelled as hypotheses', /Fan pool Simulated/.test(all) && /Business hypotheses Hypothesis Not validated/.test(all))
      check('the Control Center names no member', !all.includes('Ari Fan') && !all.includes(`ina${RUN}`))
      const dl = page.waitForEvent('download')
      await page.getByRole('button', { name: 'Export CSV' }).click()
      const file = await dl
      const csv = readFileSync(await file.path(), 'utf8')
      check('the export labels every row actual, simulated, test or hypothesis', csv.split('\n')[0] === 'section,metric,value,kind' && csv.split('\n').slice(1).every((l) => /,(actual|simulated|test|hypothesis)$/.test(l)))
      await screenChecks(page, 'the Control Center')
      await ctx.close()
    }
    check('no Content Security Policy violations', csp.length === 0, csp.slice(0, 2).join(' | '))
  } catch (e) {
    failures++
    console.log(`FAIL  intelligence journey stopped: ${e && e.message}`)
  } finally {
    await browser.close()
  }
  console.log(`Intelligence journey: ${failures === 0 ? 'all passed' : `${failures} failed`}`)
  process.exit(failures === 0 ? 0 : 1)
})()
