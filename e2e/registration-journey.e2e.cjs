// Controlled registration through invitation and referral links (foundation v2,
// 20261130000000), in a real browser against a LOCAL Supabase with real Auth and
// real email (Mailpit), with the production security headers.
//
//  1. While registration is paused, the account creation hook refuses and no account is made.
//  2. Through a founder invitation link: register, confirm the email, sign in automatically,
//     claim membership (cohort from the link), set up a profile, reach Home with five
//     destinations and three Home faces.
//  3. My Split shows the member's personal referral link.
//  4. A second person joins through that referral link: attributed to the referrer, and no
//     follow is ever created for them.
//  5. A member granted by the founder without an 18+ confirmation sees only the confirmation
//     until they give it.
//  6. SP-ACT-001 R1.5: registering again with an address that already has an account shows the
//     same reply as a new address, and that address gets a sign-in (password reset) email.
//  7. SP-ACT-001 R1.10 (#237): a visitor joining from a shared post link lands on that post after
//     confirming and first run, not on Discover.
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
const MAIL = env('MAILPIT_URL')
const DB = env('DB_URL')
const SERVICE = env('SERVICE_ROLE_KEY')
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(API)) throw new Error('Refusing: not a local Supabase')

const vercel = JSON.parse(readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'))
const SECURITY_HEADERS = Object.fromEntries(
  vercel.headers.find((h) => h.source === '/(.*)').headers.map((h) => [h.key.toLowerCase(), h.value.replace(/https:\/\/[a-z0-9]+\.supabase\.co/g, API)]),
)
const RUN = Date.now()
const PASSWORD = 'Correct-Horse-42-battery'
let failures = 0
const check = (name, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const sql = (q) => execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', q]).toString().trim()
const idOf = (email) => sql(`select id from auth.users where email = '${email}'`)

const AXE = readFileSync(path.join(__dirname, '..', 'node_modules', 'axe-core', 'axe.min.js'), 'utf8')
async function axe(page) {
  // Measure the settled page: a face sliding in is briefly translucent.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))))
  await page.evaluate(AXE)
  return page.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => `${v.id} x${v.nodes.length}`))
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

async function emailLink(email, type) {
  for (let i = 0; i < 80; i++) {
    const r = await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`).then((x) => x.json())
    for (const m of r.messages || []) {
      const full = await fetch(`${MAIL}/api/v1/message/${m.ID}`).then((x) => x.json())
      const href = ((full.HTML || full.Text).match(/href="([^"]+)"/) || [])[1]
      if (href && href.replace(/&amp;/g, '&').includes(`type=${type}`)) return { href: href.replace(/&amp;/g, '&'), subject: full.Subject }
    }
    await sleep(250)
  }
  throw new Error(`No ${type} email for ${email}`)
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

async function register(page, url, email) {
  await page.goto(url)
  await page.getByTestId('register-form').waitFor()
  await page.getByLabel('Email address', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByLabel('Your name', { exact: true }).fill('New Member')
  await page.getByLabel('I confirm that I am at least 18 years old and have reached the age of majority where I live.').check()
  await page.getByLabel(/I have read and agree to the Terms of Service/).check()
  await page.getByRole('button', { name: 'Create account' }).click()
}

// SP-ACT-001 R1.10 with the onboarding correction: from the confirmation email, a new member reaches Discover through
// (1) the link's Continue, (2) the four welcome screens, once, (3) the name, prefilled from registration, (4) the
// optional interests, one tap to skip, (5) Discover. With the 08 switches off (as here) no intent, expertise or consent
// screens on the way; with them on, wave2-integrated-journey covers what brings you, what matters and what you share.
// `pick`: interests chosen before "Skip for now" (skip keeps them). `landsOn`: a members-area page the member was
// going to when they started joining (kept on this device): first run happens there and ends there, not on Discover.
const WELCOME_HEADLINES = [
  'You deserve a split.',
  'Built on connections. Not algorithms.',
  'We grow together. We split together.',
  "Don't just post. Get your split.",
]
async function walkWelcomeScreens(page, username) {
  await globalThis.welcomeScreens?.pause(page)
  const region = page.locator('[data-testid="welcome-screens"][data-first-run="true"]')
  await region.waitFor({ timeout: 15000 })
  // The text itself (what a screen reader says), not the displayed case: the v8 look shows these headlines in capitals.
  const headline = async () => ((await region.getByRole('heading', { level: 1 }).textContent()) ?? '').replace(/\s+/g, ' ').trim()
  const said = () => region.getByTestId('welcome-announcement').innerText()
  const seen = [await headline()]
  {
    const v = await axe(page)
    check(`the first welcome screen has no WCAG 2.2 AA violations (${username})`, v.length === 0, v.join(', '))
  }
  for (let i = 0; i < 3; i++) {
    await region.getByRole('button', { name: 'Next' }).click()
    seen.push(await headline())
  }
  check(`the four welcome screens say the approved headlines, in order (${username})`, JSON.stringify(seen) === JSON.stringify(WELCOME_HEADLINES), seen.join(' | '))
  check(`each welcome screen is announced (${username})`, (await said()).trim() === 'Screen 4 of 4')
  // Back, and the arrow keys.
  await region.getByRole('button', { name: 'Back' }).click()
  await page.keyboard.press('ArrowLeft')
  check(`Back and the Left arrow go back (${username})`, (await headline()) === WELCOME_HEADLINES[1] && (await said()).trim() === 'Screen 2 of 4')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  check(`the Right arrow goes on (${username})`, (await headline()) === WELCOME_HEADLINES[3])
  check(`the last screen shows the early-access disclosure (${username})`,
    await region.getByText('During early access, rewards are simulated and have no cash value.').isVisible())
  {
    await page.waitForTimeout(400) // the slide settles before contrast is measured
    const v = await axe(page)
    check(`the last welcome screen has no WCAG 2.2 AA violations (${username})`, v.length === 0, v.join(', '))
  }
  // At 320 x 568 nothing is cut off or out of reach: "Let's get started" can be scrolled to and pressed.
  const size = page.viewportSize()
  await page.setViewportSize({ width: 320, height: 568 })
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  check(`at 320 x 568 the welcome has no sideways scrolling (${username})`, sideways <= 0, `${sideways}px`)
  await region.getByRole('button', { name: "Let's get started" }).click()
  await page.setViewportSize(size)
  await region.waitFor({ state: 'detached' })
  await globalThis.welcomeScreens?.resume(page)
}

async function confirmAndSetUp(page, email, username, displayName, { pick = [], landsOn = null } = {}) {
  const { href, subject } = await emailLink(email, 'email')
  check(`the confirmation email is from Splitpost (${username})`, /Splitpost/.test(subject) && !/Crevant/.test(subject), subject)
  check('the confirmation code travels in the fragment, never to the web server', href.startsWith(`${APP}/auth/confirm#token_hash=`))
  const screens = []
  await page.goto(href)
  // Step 1: the confirmation link.
  await page.getByRole('heading', { name: 'Confirm your email' }).waitFor()
  screens.push('confirm')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.waitForURL(landsOn ? `${APP}${landsOn}` : `${APP}/app`)
  // Step 2: the four welcome screens, once.
  await walkWelcomeScreens(page, username)
  screens.push('welcome')
  // Step 3: the name, prefilled from the name given at registration.
  await page.getByText('Step 1: Your name').waitFor({ timeout: 15000 })
  screens.push('name')
  // Once: a reload goes straight back to the name step.
  await page.reload()
  await page.getByText('Step 1: Your name').waitFor({ timeout: 15000 })
  check(`the welcome screens are shown once (${username})`, (await page.getByTestId('welcome-screens').count()) === 0)
  check(`the name step is prefilled from registration (${username})`,
    (await page.getByLabel('Display name').inputValue()) === 'New Member' && (await page.getByLabel('Username').inputValue()) === 'new_member')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Display name').fill(displayName)
  await page.getByRole('button', { name: 'Continue' }).click()
  // Step 4: interests, optional; "Skip for now" at the top and the bottom.
  await page.getByRole('heading', { name: 'What are you into?' }).waitFor()
  screens.push('interests')
  check(`the interests step offers "Skip for now" twice (${username})`, (await page.getByRole('button', { name: 'Skip for now' }).count()) === 2)
  check(`first run asks no intent, expertise or consent (${username})`,
    (await page.getByRole('checkbox').count()) === 0 && (await page.getByText('What would you like to do on Splitpost?').count()) === 0)
  for (const t of pick) await page.getByRole('button', { name: t, exact: true }).click()
  await page.getByRole('button', { name: 'Skip for now' }).first().click()
  if (landsOn) {
    // Step 5: the page joining started from (here a creator profile), not Discover.
    await page.getByTestId('first-run-interests').waitFor({ state: 'detached' })
    screens.push('destination')
    check(`a new member who started joining from ${landsOn} lands there in 5 steps (${username})`, screens.length === 5 && page.url() === `${APP}${landsOn}`, `${screens.join(' > ')} at ${page.url()}`)
    return
  }
  // Step 5: Discover.
  await page.getByRole('heading', { name: 'Discover', level: 1 }).waitFor()
  screens.push('discover')
  check(`a new member reaches Discover in 5 steps (${username})`, screens.length === 5 && page.url() === `${APP}/app/discover`, `${screens.join(' > ')} at ${page.url()}`)
  check(`no tour starts or is offered on arrival (${username})`, (await page.getByTestId('app-tour').count()) === 0 && (await page.getByTestId('home-tour-entry').count()) === 0)
}

;(async () => {
  const browser = await chromium.launch({
    args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights'],
  })
  const emailA = `reg-a-${RUN}@example.test`
  const emailB = `reg-b-${RUN}@example.test`
  const emailPaused = `reg-paused-${RUN}@example.test`
  try {
    const invite = sql("select ops.create_invitation_link('registration-journey', 'creator', 3)")

    // 1. Paused.
    sql("select ops.set_registration_settings('registration-journey', 'journey: paused', true)")
    {
      const ctx = await newContext(browser)
      const page = await ctx.newPage()
      // SP-ACT-001 R1.7 (20270119000000): the link is checked when it opens, so the
      // message comes before any form or password.
      await page.goto(`${APP}/register/${invite}`)
      const unavailable = page.getByTestId('register-unavailable')
      await unavailable.getByText('Registration is paused right now. Please try again later, or join the waitlist.').waitFor()
      check('while paused, registration is refused with a clear message', (await unavailable.getAttribute('data-status')) === 'paused')
      check('while paused, the message comes before any form or password', (await page.getByTestId('register-form').count()) === 0 && (await page.getByLabel('Password', { exact: true }).count()) === 0)
      check('while paused, no account was created', sql(`select count(*) from auth.users where email = '${emailPaused}'`) === '0')
      await ctx.close()
    }

    // 2. Through a founder invitation link.
    sql("select ops.set_registration_settings('registration-journey', 'journey: open', false, 200, 25, 5)")
    let refCode = ''
    let sentReply = ''
    const userA = `rega${String(RUN).slice(-6)}`
    {
      const ctx = await newContext(browser)
      const page = await ctx.newPage()
      // P1 (Nov 29): this browser first opens a link that isn't valid, which first touch remembers.
      await page.goto(`${APP}/register/0000000000000000`)
      // SP-ACT-001 R1.7: an invalid link says so when it opens, in place of the form.
      await page.getByTestId('register-unavailable').waitFor()
      check('an invalid link says so when it opens, with no form', (await page.getByTestId('register-unavailable').getAttribute('data-status')) === 'invalid' && (await page.getByTestId('register-form').count()) === 0)
      check('first touch remembers the first link opened, even an invalid one', (await page.evaluate(() => JSON.parse(localStorage.getItem('splitpost.registration') ?? 'null')?.code)) === '0000000000000000')
      await page.goto(`${APP}/register/${invite}`)
      await page.getByTestId('register-form').waitFor()
      const v = await axe(page)
      check('the registration page has no WCAG 2.2 AA violations', v.length === 0, v.join(', '))
      await noSidewaysScroll(page, 'the registration page')
      await register(page, `${APP}/register/${invite}`, emailA)
      await page.getByTestId('register-sent').waitFor()
      check('registration through a valid link asks to confirm the email', true)
      sentReply = (await page.getByRole('main').innerText()).replaceAll(emailA, '<address>')
      check('the refused first-touch code gave way to the valid link without resubmitting', (await page.evaluate(() => JSON.parse(localStorage.getItem('splitpost.registration') ?? 'null')?.code)) === invite)
      check('the account carries the valid link\'s code', sql(`select raw_user_meta_data ->> 'registration_code' from auth.users where email = '${emailA}'`) === invite)
      const a = idOf(emailA)
      check('the account exists but has no membership before confirmation', a !== '' && sql(`select count(*) from ops.member_access where user_id = '${a}'`) === '0')
      await confirmAndSetUp(page, emailA, userA, 'Reg A')
      const vd = await axe(page)
      check('Discover, where first run lands, has no WCAG 2.2 AA violations', vd.length === 0, vd.join(', '))
      check('membership was claimed through the invitation, with the link\'s cohort', sql(`select cohort || '|' || status || '|' || updated_by from ops.member_access where user_id = '${a}'`) === 'creator|active|self-service')
      check('the 18+ confirmation was recorded from registration', sql(`select source from ops.age_attestations where user_id = '${a}'`) === 'registration')
      check('the registration is recorded (invitation, no referrer)', sql(`select kind || '|' || coalesce(referrer_id::text, 'none') from ops.registrations where user_id = '${a}'`) === 'invitation|none')
      check('the registration is in the event stream once', sql(`select count(*) from analytics.events where name = 'registered' and actor_id = '${a}'`) === '1')
      check('the invitation link counted one use', sql(`select uses from ops.registration_links where code = '${invite}'`) === '1')

      const nav = page.getByRole('navigation', { name: 'Main' }).first()
      await nav.getByTitle('Home').click()
      await page.getByRole('heading', { name: 'Home' }).waitFor()
      for (const label of ['Home', 'Discover', 'Create', 'My Split', 'Profile']) check(`navigation has ${label}`, (await nav.getByTitle(label).count()) === 1)
      check('Clique is no longer a primary destination', (await nav.getByTitle('Clique').count()) === 0)
      const tabs = await page.getByRole('tab').count()
      check('Home has no tabs to choose between', tabs === 0, String(tabs))
      // UX-49: Home is one default feed, with no All / Following / My Clique strip.
      check('Home has no filter strip', (await page.getByRole('radiogroup').count()) === 0)
      // SP-ACT-001 R1.10: Home stays simple: no tour card; the tour and the checklist are under Help.
      check('Home offers no tour to a new member', (await page.getByTestId('home-tour-entry').count()) === 0 && (await page.getByTestId('app-tour').count()) === 0)
      const vh = await axe(page)
      check('Home has no WCAG 2.2 AA violations', vh.length === 0, vh.join(', '))
      await noSidewaysScroll(page, 'Home')

      // 3. My Split: the personal referral link.
      await nav.getByTitle('My Split').click()
      await page.getByRole('heading', { name: 'My Split', exact: true }).waitFor()
      check('My Split always shows the simulated disclosure', /simulated/i.test(await page.getByTestId('split-disclosure').innerText()))
      // SP-UX-001 r2: the invitation link is under "More about My Split", Referrals; open it as a member would.
      await page.getByTestId('split-more-referrals').locator('summary').click()
      const link = await page.getByTestId('referral-link').innerText()
      refCode = (link.match(/\/register\/([0-9a-f]{16})$/) || [])[1] || ''
      check('Opportunities shows a personal referral link on this site', !!refCode && link.startsWith(`${APP}/register/`), link)
      const vs = await axe(page)
      check('My Split has no WCAG 2.2 AA violations', vs.length === 0, vs.join(', '))
      await noSidewaysScroll(page, 'My Split')
      await ctx.close()
    }

    // 4. Through the referral link, after opening the referrer's profile (a shared creator profile link).
    {
      const ctx = await newContext(browser)
      const page = await ctx.newPage()
      // R1.10 follow-up: a visitor opening a shared profile is sent to sign in; that page is kept on this device, so
      // joining through the referral link instead ends first run on that profile, not on Discover.
      const profile = `/app/u/${userA}`
      const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('splitpost.joining-destination') ?? 'null')?.to ?? null)
      await page.goto(`${APP}${profile}`)
      await page.waitForURL(/\/sign-in\?next=/)
      await page.getByLabel('Email address', { exact: true }).waitFor()
      check('a shared profile sends a visitor to sign in, and the profile is kept for joining on this device', (await kept()) === profile, String(await kept()))
      // Only pages in the members area on this site are kept: another website, a protocol-relative address or the
      // sign-in page is not (no open redirect), and the profile kept earlier stays.
      for (const other of ['https://evil.example/app/u/x', '//evil.example/app/u/x', '/sign-in']) {
        await page.goto(`${APP}/register/${refCode}?next=${encodeURIComponent(other)}`)
        await page.getByTestId('register-form').waitFor()
        check(`a register link with next=${other} is not kept as a destination`, (await kept()) === profile, String(await kept()))
      }
      await register(page, `${APP}/register/${refCode}`, emailB)
      await page.getByTestId('register-sent').waitFor()
      // Skip keeps an interest picked on the way (founder decision, R1.10 follow-up).
      await confirmAndSetUp(page, emailB, `regb${String(RUN).slice(-6)}`, 'Reg B', { pick: ['Learning'], landsOn: profile })
      await page.getByRole('button', { name: 'Follow Reg A' }).first().waitFor()
      check('the destination is used once: it is no longer kept on this device', (await kept()) === null)
      const a = idOf(emailA)
      const b = idOf(emailB)
      check('"Skip for now" kept the interest picked before it, and setup is marked done',
        sql(`select (onboarded_at is not null) || '|' || coalesce((select string_agg(topic, ',' order by topic) from social.member_topics where user_id = '${b}'), '-') from social.profile_details where user_id = '${b}'`) === 'true|learning')
      check('the referred member is attributed to the referrer', sql(`select kind || '|' || referrer_id from ops.registrations where user_id = '${b}'`) === `referral|${a}`)
      check('a referral never follows anyone on the new member\'s behalf', sql(`select count(*) from social.follows where follower_id = '${b}'`) === '0')
      check('a referral joins as a fan', sql(`select cohort from ops.member_access where user_id = '${b}'`) === 'fan')
      await ctx.close()
    }

    // 5. A founder-granted member without an 18+ confirmation.
    {
      const emailC = `reg-c-${RUN}@example.test`
      const created = await fetch(`${API}/auth/v1/admin/users`, {
        method: 'POST',
        headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailC, password: PASSWORD, email_confirm: true }),
      }).then((r) => r.json())
      sql(`select ops.grant_member_access('${created.id}', 'fan', 'registration-journey')`)
      // The local test setup confirms test accounts automatically; remove it for this member.
      sql(`delete from ops.age_attestations where user_id = '${created.id}'`)
      const ctx = await newContext(browser)
      const page = await ctx.newPage()
      await page.goto(`${APP}/sign-in?next=%2Fapp`)
      await page.getByLabel('Email address', { exact: true }).fill(emailC)
      await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
      await page.getByRole('button', { name: 'Sign in' }).click()
      await page.getByRole('heading', { name: 'One quick check' }).waitFor()
      check('a member without an 18+ confirmation sees only the confirmation', (await page.getByRole('navigation', { name: 'Main' }).count()) === 0)
      const vc = await axe(page)
      check('the confirmation screen has no WCAG 2.2 AA violations', vc.length === 0, vc.join(', '))
      await page.getByLabel('I confirm that I am at least 18 years old and have reached the age of majority where I live.').check()
      await page.getByRole('button', { name: 'Continue' }).click()
      // Then the welcome screens (walked by e2e/lib/welcome-screens.cjs) and the name step.
      await page.getByText('Step 1: Your name').waitFor()
      check('after confirming, the member continues to setup', sql(`select source from ops.age_attestations where user_id = '${created.id}'`) === 'in_app')
      await ctx.close()
    }

    // 6. SP-ACT-001 R1.5: the address that already has an account (A, confirmed and set up) registers again.
    {
      const ctx = await newContext(browser)
      const page = await ctx.newPage()
      const resetEmails = async () => ((await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${emailA}" subject:"password"`)}`).then((x) => x.json())).messages || []).length
      const resetsBefore = await resetEmails()
      const accountsBefore = sql(`select count(*) from auth.users where email = '${emailA}'`)
      await register(page, `${APP}/register/${invite}`, emailA)
      await page.getByTestId('register-sent').waitFor()
      const reply = (await page.getByRole('main').innerText()).replaceAll(emailA, '<address>')
      check('registering again with an existing address shows the same reply as a new address', reply === sentReply, reply === sentReply ? '' : reply.slice(0, 200))
      // The shared reply itself mentions an address that "already has an account"; the error Auth gives is never shown.
      check('…with no account-exists error', (await page.getByRole('alert').count()) === 0 && !/already registered|already exists/i.test(reply))
      const { href, subject } = await emailLink(emailA, 'recovery')
      check('the existing address receives a sign-in email', href.startsWith(`${APP}/auth/confirm#token_hash=`) && /Splitpost/.test(subject), subject)
      check('…a new one, sent by this registration', (await resetEmails()) === resetsBefore + 1)
      check('no second account was made', sql(`select count(*) from auth.users where email = '${emailA}'`) === accountsBefore && accountsBefore === '1')
      await ctx.close()
    }

    // 7. SP-ACT-001 R1.10 (#237): a visitor joins from a shared post link (A's post, with A's referral link).
    {
      const emailD = `reg-d-${RUN}@example.test`
      const postText = `A post worth joining for ${RUN}`
      const postId = sql(`insert into social.posts (author_id, body) values ('${idOf(emailA)}', '${postText}') returning id`).split('\n')[0]
      const ctx = await newContext(browser)
      const page = await ctx.newPage()
      await page.goto(`${APP}/p/${postId}?r=${refCode}`)
      const join = page.getByRole('link', { name: 'Join with this invitation' })
      await join.waitFor()
      await join.click()
      await page.getByTestId('register-form').waitFor()
      await register(page, page.url(), emailD)
      await page.getByTestId('register-sent').waitFor()
      await confirmAndSetUp(page, emailD, `regd${String(RUN).slice(-6)}`, 'Reg D', { landsOn: `/app/post/${postId}` })
      await page.getByText(postText).first().waitFor()
      check('a new member who joined from a shared post lands on that post, not Discover',
        page.url() === `${APP}/app/post/${postId}` && (await page.getByRole('heading', { name: 'Discover', level: 1 }).count()) === 0, page.url())
      await ctx.close()
    }

    check('no Content Security Policy violations', csp.length === 0, csp.slice(0, 2).join(' | '))
    check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 2).join(' | '))
  } catch (e) {
    failures++
    console.log(`FAIL  registration journey stopped: ${e && e.message}`)
  } finally {
    sql("select ops.set_registration_settings('registration-journey', 'journey: done', true)")
    await browser.close()
  }
  console.log(`Registration journey: ${failures === 0 ? 'all passed' : `${failures} failed`}`)
  process.exit(failures === 0 ? 0 : 1)
})()
