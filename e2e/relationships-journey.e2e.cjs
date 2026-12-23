// Relationships and Home (IP-2, 20261201000000), in a real browser against a
// LOCAL Supabase with real Auth, with the production security headers.
//
//  1. A member follows a creator from the creator's profile (the follow records
//     its source), joins their Clique, and the profile shows Followers and
//     Following (founder profile directive). Its "···" menu offers no paid
//     Support option (SP-PRODUCT-007, founder Dec 23).
//  2. A non-binding Support Intent recorded earlier (now only through the
//     database function, as no member screen offers it) still reaches the
//     creator's aggregates in section 6.
//  3. Home, Clique first: a new post from the Clique leads, then everything else
//     newest first, each post once.
//  4. A meaningful comment makes the member an Active Supporter.
//  5. Mute: the creator leaves Home and the follow stays; unmute brings them back.
//  6. The creator's own audience insight counts it all (aggregates only), and her
//     own profile is the same profile M saw, with Edit profile and her private
//     entries instead of the relationship buttons (UX-004-04).
// Every screen: WCAG 2.2 AA, 320 and 390 px, no CSP violations, no console errors.
// Run by scripts/e2e/auth-journey.sh.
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
const SERVICE = env('SERVICE_ROLE_KEY')
const PUB = env('PUBLISHABLE_KEY')
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(API)) throw new Error('Refusing: not a local Supabase')

const vercel = JSON.parse(readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'))
const SECURITY_HEADERS = Object.fromEntries(
  vercel.headers.find((h) => h.source === '/(.*)').headers.map((h) => [h.key.toLowerCase(), h.value.replace(/https:\/\/[a-z0-9]+\.supabase\.co/g, API)]),
)
const RUN = String(Date.now()).slice(-7)
const PASSWORD = 'Relationship-Journey-42'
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
  sql(`select ops.grant_member_access('${body.id}', 'tester', 'relationships-journey')`)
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

// The profile's sections in page order (UX-004-04): the same for the owner and a visitor.
const profileLayout = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="profile"] [data-testid]')]
      .map((el) => el.getAttribute('data-testid'))
      .filter((id) => ['profile-header', 'profile-identity', 'member-about', 'member-website', 'profile-topics', 'profile-counts', 'profile-actions', 'profile-more-about', 'profile-posts', 'profile-grid', 'profile-posts-empty'].includes(id)),
  )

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
  const emailM = `rel-m-${RUN}@example.test`
  const emailA = `rel-a-${RUN}@example.test`
  const emailB = `rel-b-${RUN}@example.test`
  const userA = `rela${RUN}`
  const userB = `relb${RUN}`
  try {
    const m = await createMember(emailM, `relm${RUN}`, 'Rel Member')
    const a = await createMember(emailA, userA, 'Amara Rel')
    const b = await createMember(emailB, userB, 'Bo Rel')
    const tokenA = await tokenFor(emailA)
    const tokenB = await tokenFor(emailB)
    await rpc(tokenB, 'app_create_post', { p_body: `An older post from Bo ${RUN}` })

    const ctx = await newContext(browser)
    const page = await ctx.newPage()
    await signIn(page, emailM)

    // 1. Follow from the profile, join the Clique.
    await page.goto(`${APP}/app/u/${userA}`)
    // SP-ACT-001 R2.8: this journey checks the first-follow panel itself (e2e/lib/education-moments.cjs).
    await globalThis.educationMoments?.pause(page)
    await page.getByRole('button', { name: 'Follow Amara Rel' }).click()
    await page.getByRole('button', { name: 'Following (Amara Rel, tap to unfollow)' }).waitFor()
    check('a follow from a profile records its source', sql(`select source from social.follow_events where follower_id = '${m}' and creator_id = '${a}' and action = 'followed'`) === 'profile')
    {
      // SP-ACT-001 R2.8: the first follow explains following and the Clique once, in a non-modal panel.
      const panel = page.getByRole('region', { name: /following someone new/ })
      await panel.waitFor()
      const text = await panel.innerText()
      check(
        'the first follow explains what following does and how a Clique differs, with Your Clique next (non-modal)',
        /new posts on your Home/.test(text) && /Your Clique is different/.test(text) &&
          (await panel.getByRole('link', { name: 'Choose your Clique' }).getAttribute('href')) === '/app/clique' &&
          (await page.getByRole('dialog').count()) === 0,
        text.replace(/\s+/g, ' '),
      )
      await screenChecks(page, 'the first follow panel')
      await panel.getByRole('button', { name: 'Got it' }).click()
      await panel.waitFor({ state: 'detached' })
      await globalThis.educationMoments?.resume(page)
    }
    await page.getByRole('button', { name: 'Join Clique (Amara Rel)' }).first().click()
    await page.getByRole('button', { name: 'In your Clique (Amara Rel, tap to remove)' }).waitFor()
    await page.reload()
    await page.getByTestId('profile-counts').waitFor()
    const counts = await page.getByTestId('profile-counts').innerText()
    check('the profile shows Followers and Following only (founder profile directive)', /Followers\s*1/.test(counts) && /Following\s*\d/.test(counts) && !/In Cliques|Active supporters|Published content/.test(counts), counts.replace(/\s+/g, ' '))
    // UX-004-04: one profile; a visitor never sees the owner's private entries, and there is no preview mode.
    check('a visitor sees no private entries, no Edit profile and no "See as others do"',
      (await page.getByTestId('owner-entries').count()) === 0 && (await page.getByTestId('insights-entry').count()) === 0 &&
      (await page.getByRole('link', { name: 'Edit profile' }).count()) === 0 && !/See as others/.test(await page.locator('main').innerText()))
    check('the action row holds Follow, Join Clique and Share, not Support', (await page.getByTestId('profile-actions').getByTestId('support-button').count()) === 0 && (await page.getByTestId('profile-share').count()) === 1)
    await page.getByRole('button', { name: 'More options for Amara Rel' }).click()
    const menu = page.getByTestId('profile-more')
    await menu.waitFor()
    await page.waitForTimeout(500)
    const menuText = (await menu.innerText()).replace(/\s+/g, ' ')
    check('the "···" menu offers no paid Support option (SP-PRODUCT-007): no Support item, no amount, plan or payment',
      (await menu.getByTestId('support-button').count()) === 0 && !/Support|\$\s?\d|a month|membership|pay/i.test(menuText), menuText)
    await screenChecks(page, 'a creator profile')
    await page.keyboard.press('Escape')

    // 2. Support Intent: no member screen records one any more; one recorded through the database function (as
    // members did before) still counts for the creator, and is in the event stream.
    const intent = await rpc(await tokenFor(emailM), 'app_record_support_intent', { p_creator: a, p_choice: 'usd_5' })
    check('a Support Intent recorded through the database function is kept once, as usd_5', intent.status < 300 && sql(`select string_agg(choice, ',') from intent.support_intents where member_id = '${m}' and creator_id = '${a}'`) === 'usd_5', `status ${intent.status}`)
    check('the Support Intent is in the event stream', sql(`select count(*) from analytics.events where name = 'support_intent_recorded' and actor_id = '${m}'`) === '1')
    check('no paid Support dialog anywhere on the profile', (await page.getByTestId('support-sheet').count()) === 0 && (await page.getByTestId('membership-interest-sheet').count()) === 0)

    // Follow Bo too (from his profile), so Home has someone outside the Clique.
    await page.goto(`${APP}/app/u/${userB}`)
    await page.getByRole('button', { name: 'Follow Bo Rel' }).click()
    await page.getByRole('button', { name: 'Following (Bo Rel, tap to unfollow)' }).waitFor()
    await page.waitForTimeout(300)
    check('the first follow panel shows once per account (not on the second follow)', (await page.getByRole('region', { name: /following someone new/ }).count()) === 0)
    // Posts after the follow: Bo first, then Amara (the newest).
    await rpc(tokenB, 'app_create_post', { p_body: `A new post from Bo ${RUN}` })
    await rpc(tokenA, 'app_create_post', { p_body: `A new post from Amara ${RUN}` })

    // 3. Home, Clique first.
    await page.goto(`${APP}/app`)
    const group = page.getByTestId('clique-first-group')
    await group.waitFor()
    check('Home leads with the new Clique post', /A new post from Amara/.test(await group.innerText()))
    const bodies = await page.getByTestId('post').allInnerTexts()
    const amara = bodies.filter((t) => t.includes(`A new post from Amara ${RUN}`)).length
    const bo = bodies.filter((t) => t.includes(`from Bo ${RUN}`)).length
    check('every eligible post appears exactly once on Home', amara === 1 && bo === 2, `Amara ${amara}, Bo ${bo}`)
    await screenChecks(page, 'Home, Clique first')
    // UX-49: no All / Following / My Clique strip; the Clique row keeps unseen Clique posts a tap away.
    check('Home has no filter strip', (await page.getByRole('radiogroup').count()) === 0 && (await page.getByTestId('home-filter').count()) === 0)
    check('the Clique row opens catch-up for a Clique member', (await page.getByTestId('clique-row').locator('a[href^="/app/catch-up/"]').count()) > 0)

    // 4. A meaningful comment makes M an Active Supporter.
    const postA = sql(`select id from social.posts where author_id = '${a}' and body like 'A new post from Amara%'`)
    await page.goto(`${APP}/app/post/${postA}`)
    await page.getByLabel('Write a comment').fill('This was really helpful for planning my month, thank you.')
    await page.getByRole('button', { name: 'Comment', exact: true }).click()
    await page.getByText('This was really helpful for planning my month').waitFor()
    await page.goto(`${APP}/app/u/${userA}`)
    await page.getByTestId('profile-counts').waitFor()
    // The Active supporters count is no longer on the profile (founder profile directive): section 6 checks it in the audience insight.
    await page.getByTestId('post').first().waitFor()
    const visitorLayout = await profileLayout(page)

    // 5. Mute Bo, then unmute.
    await page.goto(`${APP}/app/clique`)
    await page.getByRole('region', { name: 'Following' }).waitFor()
    await screenChecks(page, 'the Clique and Following page')
    await page.getByRole('button', { name: 'Mute Bo Rel on your Home (you keep following them)' }).click()
    await page.getByText('Muted on Home').waitFor()
    check('muting keeps the follow', sql(`select count(*) from social.follows where follower_id = '${m}' and creator_id = '${b}'`) === '1')
    await page.goto(`${APP}/app`)
    await page.getByText(`A new post from Amara ${RUN}`).first().waitFor()
    check('a muted creator leaves Home', (await page.getByText(`from Bo ${RUN}`).count()) === 0)
    await page.goto(`${APP}/app/clique`)
    await page.getByRole('button', { name: 'Unmute Bo Rel' }).click()
    await page.getByRole('button', { name: 'Mute Bo Rel on your Home (you keep following them)' }).waitFor()
    await page.goto(`${APP}/app`)
    await page.getByText(`A new post from Bo ${RUN}`).waitFor()
    check('unmuting brings the creator back to Home', true)
    check('mute and unmute are in the event stream', sql(`select string_agg(name, ',' order by id) from analytics.events where actor_id = '${m}' and name in ('muted', 'unmuted')`) === 'muted,unmuted')
    await ctx.close()

    // 6. Amara's own audience insight.
    const audience = await rpc(tokenA, 'app_my_audience')
    const row = (audience.body || [])[0] || {}
    check(
      'the creator sees followers, Clique, Active Supporters (the meaningful comment counts) and Support Intent (aggregates only)',
      row.follower_count === 1 && row.clique_count === 1 && row.active_supporter_count === 1 && row.support_intent_count === 1 && row.support_by_choice?.usd_5 === 1,
      JSON.stringify(row),
    )
    const ctxA = await newContext(browser)
    const pageA = await ctxA.newPage()
    await signIn(pageA, emailA)
    // Nov 28: the audience insight is part of Your Insights (it was inside Edit profile).
    await pageA.goto(`${APP}/app/insights`)
    const insight = pageA.getByTestId('hub-view-audience')
    await insight.waitFor()
    const text = await insight.innerText()
    check('the Audience view shows figures, without story paragraphs (SP-UX-003 UX-07)', /Followers/.test(text) && /Clique members/.test(text) && !/What happened|What it means|What to do next/i.test(text))
    // Decision 5 (Dec 1): no monetary support intention on Insights; My Split shows it apart, collapsed.
    check('Insights shows no support intention or amount', !/a month|would support|Non-binding/.test(await pageA.locator('main').innerText()))
    await screenChecks(pageA, 'Insights with the audience insight')
    await pageA.goto(`${APP}/app/split`)
    const potential = pageA.getByTestId('split-potential-support')
    await potential.waitFor()
    check('My Split has "Potential monthly support", collapsed by default',
      (await potential.evaluate((d) => d.tagName === 'DETAILS' && !d.open)) && /^Potential monthly support\s*Non-binding$/.test((await potential.locator('summary').innerText()).trim()))
    await potential.locator('summary').click()
    check('opened, it shows the $5 intention and says it is not earnings or a payment',
      /\$5 a month\s*1/.test(await potential.innerText()) && /Not earnings, a subscription, a commitment or a payment\./.test(await potential.innerText()),
      (await potential.innerText()).replace(/\s+/g, ' '))
    check('Actual income and Simulated earnings are named apart from it',
      (await pageA.getByTestId('split-income-actual').count()) + (await pageA.getByTestId('split-income-simulated').count()) === 2
      && (await pageA.getByTestId('split-rewards').locator('[data-testid="split-potential-support"]').count()) === 0)
    await screenChecks(pageA, 'My Split with Potential monthly support open')
    // Her own profile: the same layout and counts M saw, with her own actions and private entries.
    await pageA.goto(`${APP}/app/profile`)
    await pageA.getByTestId('profile-header').waitFor()
    const own = (await pageA.getByTestId('profile-counts').innerText()).replace(/\s+/g, ' ')
    check('her own profile shows the same two counts', /Followers 1/.test(own) && /Following \d/.test(own) && !/In Cliques|Active supporters|Published content/.test(own), own)
    check('her own profile has the same layout as the one her visitor saw', JSON.stringify(await profileLayout(pageA)) === JSON.stringify(visitorLayout), JSON.stringify([await profileLayout(pageA), visitorLayout]))
    // UX-51: no Insights / Help / Settings rows on the profile; Insights and Settings are in the header.
    check('her own profile offers Edit profile, no navigation rows, and no Follow or "See as others do"; Insights and Settings are in the header',
      (await pageA.getByRole('link', { name: 'Edit profile' }).count()) === 1 && (await pageA.getByTestId('owner-entries').count()) === 0 &&
      (await pageA.getByTestId('insights-entry').count()) === 0 && (await pageA.getByTestId('settings-entry').count()) === 0 &&
      (await pageA.getByTestId('header-insights').getAttribute('href')) === '/app/insights' && (await pageA.getByTestId('header-settings').getAttribute('href')) === '/app/settings' &&
      (await pageA.getByRole('button', { name: /^Follow / }).count()) === 0 &&
      !/See as others/.test(await pageA.locator('main').innerText()))
    await screenChecks(pageA, 'your own profile')
    await ctxA.close()

    check('no Content Security Policy violations', csp.length === 0, csp.slice(0, 2).join(' | '))
    check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 2).join(' | '))
  } catch (e) {
    failures++
    console.log(`FAIL  relationships journey stopped: ${e && e.message}`)
  } finally {
    await browser.close()
  }
  console.log(`Relationships journey: ${failures === 0 ? 'all passed' : `${failures} failed`}`)
  process.exit(failures === 0 ? 0 : 1)
})()
