// Production schema compatibility sweep (scripts/e2e/production-schema-compat.sh).
//
// The app is built against a local database at EXACTLY member Production's
// applied set (config/member-production-schema.json). Merging to main deploys
// this frontend there, so every member page must work on it. As the founder,
// a member and a new member, at 390px, it visits every member page, clicks
// their tabs, follows every in-app link they show, and fails on:
//   * the app's error screen, an error message (role=alert), an uncaught page
//     error, or a console error;
//   * a failed request, except "function not found" (PGRST202) for a function
//     config/rpc-ahead-of-production.json lists (the app degrades there);
//   * a link or tab whose page then says something isn't available, or shows
//     an error (the PR #193 defect: own-profile Followers / Following linked
//     to lists the database lacked). The own profile's counts are checked
//     explicitly: plain numbers, or links to lists that load;
//   * a Control Center advertising field the database can't store: every text
//     field and choice of the advertiser and campaign forms is filled with a
//     marker, saved, and looked for in the stored row (PR #193 showed a
//     delivery limit that member Production's function dropped);
//   * My Split or the guide stating points rules whose engine this database
//     lacks while the live_points switch is on, as on member Production.
// Local test databases only (it refuses anything else).
const { chromium } = require('playwright')
const { execFileSync } = require('node:child_process')
const { readFileSync, mkdirSync } = require('node:fs')
const path = require('node:path')

const APP = process.env.APP_URL
const API = process.env.API_URL
const DB = process.env.DB_URL
const SERVICE = process.env.SERVICE_ROLE_KEY
const THROUGH = process.env.APPLIED_THROUGH || '?'
for (const [k, v] of Object.entries({ APP_URL: APP, API_URL: API, DB_URL: DB, SERVICE_ROLE_KEY: SERVICE })) if (!v) throw new Error(`${k} is required`)
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(API) || !/@(127\.0\.0\.1|localhost):/.test(DB)) throw new Error('Refusing: this sweep runs only against a local database')
const SHOTS = process.env.COMPAT_SHOTS // optional: a folder for a screenshot of every failing page
if (SHOTS) mkdirSync(SHOTS, { recursive: true })

const ROOT = path.join(__dirname, '..')
const vercel = JSON.parse(readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'))
const SEC = Object.fromEntries(
  vercel.headers.find((h) => h.source === '/(.*)').headers.map((h) => [h.key.toLowerCase(), h.value.replace(/https:\/\/[a-z0-9]+\.supabase\.co/g, API)]),
)
// The functions the app calls before member Production has them, each with a fallback.
const AHEAD = new Set(Object.keys(require('../config/rpc-ahead-of-production.json').rpcs).map((k) => k.replace(/\(.*$/, '')))

const RUN = String(Date.now()).slice(-6)
// A slow machine's first page load (cold build, cold browser) may take longer than Playwright's 30 s;
// COMPAT_FIRST_LOAD_TIMEOUT_MS raises that one wait only. No assertion depends on it.
const FIRST_LOAD_MS = Number(process.env.COMPAT_FIRST_LOAD_TIMEOUT_MS) > 0 ? Number(process.env.COMPAT_FIRST_LOAD_TIMEOUT_MS) : 30000
const PASSWORD = 'Compat-Sweep-42-pass'
const sql = (q) => execFileSync('psql', [DB, '-X', '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', q]).toString().trim()
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`
const adminHeaders = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' }

async function createMember(email, username, name, { onboarded = true } = {}) {
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }) })
  const b = await r.json()
  if (!r.ok) throw new Error(JSON.stringify(b))
  sql(`select ops.grant_member_access(${lit(b.id)}, 'tester', 'compat')`)
  sql(`update public.profiles set username=${lit(username)}, display_name=${lit(name)} where id=${lit(b.id)}`)
  if (onboarded) sql(`insert into social.profile_details (user_id, onboarded_at) values (${lit(b.id)}, now()) on conflict (user_id) do update set onboarded_at = now()`)
  return b.id
}
async function founderAccount() {
  let id = sql("select coalesce(founder_user_id::text, '') from ops.member_launch_settings")
  let email
  if (!id) {
    email = `cf-${RUN}@example.test`
    id = await createMember(email, `cf${RUN}`, 'Fay Founder')
    sql(`select ops.set_launch_founder('compat', ${lit(id)}, 'SET THE LAUNCH FOUNDER')`)
  } else {
    email = sql(`select email from auth.users where id=${lit(id)}`)
    await fetch(`${API}/auth/v1/admin/users/${id}`, { method: 'PUT', headers: adminHeaders, body: JSON.stringify({ password: PASSWORD }) })
  }
  sql(`select ops.grant_member_access(${lit(id)}, 'founder', 'compat')`)
  sql(`insert into social.profile_details (user_id, onboarded_at) values (${lit(id)}, now()) on conflict (user_id) do update set onboarded_at = now()`)
  return { id, email, username: sql(`select username from public.profiles where id=${lit(id)}`) }
}

const results = []
const rec = (who, page, ok, detail) => {
  results.push({ who, page, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} [${who}] ${page}${detail ? `  ${detail}` : ''}`)
}

// The app's error screen, and what a page says when something it links to can't load.
const ERROR_SCREEN = /Something went wrong on this page|Splitpost needs a reload/
const NOT_AVAILABLE = /isn[’']t available|aren[’']t available|not available|Only the member can see/i

async function main() {
  const browser = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights'] })
  const f = await founderAccount()
  const a = await createMember(`ca-${RUN}@example.test`, `ann${RUN}`, 'Ann Alpha')
  const b = await createMember(`cb-${RUN}@example.test`, `ben${RUN}`, 'Ben Beta')
  const c = await createMember(`cc-${RUN}@example.test`, `cat${RUN}`, 'Cat Gamma')
  // Ann follows Ben and Cat (Ben in her Clique); Ben, Cat and the founder follow Ann; each has a post; Ben reposts Cat's.
  for (const [x, y] of [[a, b], [a, c], [b, a], [c, a], [f.id, a], [f.id, b]]) sql(`insert into social.follows (follower_id, creator_id) values ('${x}','${y}') on conflict do nothing`)
  sql(`insert into social.clique_members (fan_id, creator_id) values ('${a}','${b}') on conflict do nothing`)
  const annPost = sql(`insert into social.posts (author_id, body) values ('${a}', 'Ann own post ${RUN}') returning id`).split('\n')[0]
  sql(`insert into social.posts (author_id, body) values ('${b}', 'Ben post ${RUN}')`)
  const catPost = sql(`insert into social.posts (author_id, body) values ('${c}', 'Cat post ${RUN}') returning id`).split('\n')[0]
  try {
    sql(`insert into social.reposts (reposter_id, post_id) values ('${b}', '${catPost}')`)
  } catch (e) {
    console.log('(no repost seeded on this schema:', String(e.message).split('\n')[0].slice(0, 120), ')')
  }

  async function session(who, email) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', hasTouch: true })
    await ctx.route(`${APP}/**`, async (route) => {
      if (route.request().resourceType() !== 'document') return route.continue()
      try {
        const res = await route.fetch()
        const h = { ...res.headers() }
        if ((h['content-type'] || '').includes('text/html')) Object.assign(h, SEC)
        await route.fulfill({ response: res, headers: h })
      } catch {
        // The page closed while it loaded.
      }
    })
    const page = await ctx.newPage()
    const log = { console: [], net: [], missing: [] }
    page.on('console', (m) => {
      // A failed request is judged below, from the response itself.
      if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) log.console.push(m.text().slice(0, 240))
    })
    page.on('pageerror', (e) => log.console.push(`uncaught: ${String(e).slice(0, 240)}`))
    page.on('response', async (r) => {
      if (r.status() < 400 || !(r.url().startsWith(API) || r.url().startsWith(APP))) return
      let body = ''
      try {
        body = (await r.text()).slice(0, 300)
      } catch {
        // No body.
      }
      const fn = /\/rest\/v1\/rpc\/([a-z0-9_]+)/.exec(r.url())?.[1]
      // PostgREST answers 404 for a call only when the function isn't found (PGRST202); the body
      // can be gone already when the page moved on.
      if (fn && (/PGRST202/.test(body) || (r.status() === 404 && body === ''))) {
        if (AHEAD.has(fn)) log.missing.push(fn)
        else log.net.push(`${fn} is missing on this database and is not in config/rpc-ahead-of-production.json`)
        return
      }
      log.net.push(`${r.status()} ${r.url().replace(API, '').replace(APP, '').split('?')[0]} ${body.replace(/\s+/g, ' ')}`)
    })
    await page.goto(`${APP}/sign-in?next=%2Fapp`, { timeout: FIRST_LOAD_MS })
    await page.getByLabel('Email address', { exact: true }).fill(email)
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await page.waitForURL(`${APP}/app`)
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

    const visited = new Set()
    const links = new Map() // target -> the page that showed it

    /** Checks the page as it is now; `linked` also fails on "isn't available" (it was reached by a link or tab). */
    async function judge(name, { linked = false, extra } = {}) {
      await page.waitForLoadState('networkidle').catch(() => {})
      await page.waitForTimeout(600)
      const problems = []
      const body = await page.locator('body').innerText()
      if (ERROR_SCREEN.test(body)) problems.push('the error screen')
      const alerts = (await page.locator('[role=alert]').allInnerTexts()).map((t) => t.trim()).filter(Boolean)
      if (alerts.length) problems.push(`error message: ${alerts.join(' | ').slice(0, 200)}`)
      if (linked && NOT_AVAILABLE.test(body)) problems.push(`reached by a link or tab, but says: "${body.split('\n').find((l) => NOT_AVAILABLE.test(l)).trim().slice(0, 120)}"`)
      const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      if (sideways > 0) problems.push(`scrolls sideways by ${sideways}px at 390px`)
      if (extra) {
        const x = await extra(body)
        if (x) problems.push(x)
      }
      if (log.console.length) problems.push(`console: ${log.console.join(' || ')}`)
      if (log.net.length) problems.push(`requests: ${log.net.join(' || ')}`)
      const missing = [...new Set(log.missing)]
      log.console.length = 0
      log.net.length = 0
      log.missing.length = 0
      rec(who, name, problems.length === 0, (missing.length ? `[degraded, missing: ${missing.join(', ')}] ` : '') + problems.join(' ; '))
      if (problems.length && SHOTS) await page.screenshot({ path: path.join(SHOTS, `${who}-${name.replace(/[^a-z0-9]+/gi, '_').slice(0, 80)}.png`) })
      // Every in-app link this page shows, to follow afterwards.
      for (const href of await page.locator('a[href^="/app"]:visible').evaluateAll((as) => as.map((x) => x.getAttribute('href'))))
        if (!links.has(href)) links.set(href, name)
    }
    async function visit(name, url, opts = {}) {
      log.console.length = 0
      log.net.length = 0
      log.missing.length = 0
      await page.goto(`${APP}${url}`)
      visited.add(url)
      await judge(name, opts)
      if (opts.tabs !== false) await clickTabs(name)
    }
    /** Every tab on the page (role=tab): each must open without an error or "isn't available". */
    async function clickTabs(name) {
      const tabs = await page.getByRole('tab').evaluateAll((ts) => ts.map((t) => (t.textContent || '').trim()).filter(Boolean))
      for (const label of [...new Set(tabs)]) {
        const t = page.getByRole('tab', { name: label, exact: true }).first()
        if (!(await t.isVisible().catch(() => false))) continue
        await t.click()
        await judge(`${name} > tab ${label}`, { linked: true })
      }
    }
    /** The segmented filters (Home's Following / My Clique, Discover's views), whatever control they are. */
    async function clickControl(name, label) {
      const t = page
        .getByRole('radio', { name: label })
        .or(page.getByRole('tab', { name: label }))
        .or(page.getByRole('button', { name: label, exact: true }))
        .or(page.getByRole('link', { name: label, exact: true }))
        .first()
      if (!(await t.count())) return rec(who, `${name} ${label}`, false, 'no such control')
      await t.click()
      await judge(`${name} ${label}`, { linked: true })
    }
    /** Follows every in-app link seen so far that wasn't visited directly. */
    async function followLinks(limit = 60) {
      let n = 0
      for (const [href, from] of links) {
        const url = href.split('#')[0]
        if (visited.has(url) || n >= limit) continue
        visited.add(url)
        n++
        await page.goto(`${APP}${url}`)
        await judge(`link ${url} (from ${from})`, { linked: true })
      }
      return n
    }
    return { page, ctx, visit, judge, clickControl, followLists: followLinks }
  }

  /** Own profile: Followers / Following are plain numbers, or links to lists that load (PR #193). */
  async function ownFollowCounts(s, who, username) {
    await s.visit('Profile (own)', '/app/profile')
    for (const kind of ['followers', 'following']) {
      const link = s.page.getByTestId(`profile-${kind}-link`)
      if (!(await link.count())) {
        const counts = await s.page.getByTestId('profile-counts').innerText().catch(() => '')
        rec(who, `Own ${kind} count`, /Followers/.test(counts) && /Following/.test(counts), 'a plain number (no list on this database)')
        continue
      }
      await link.click()
      await s.page.waitForURL(`${APP}/app/u/${username}/${kind}`)
      await s.judge(`Own ${kind} list, from the profile link`, {
        linked: true,
        extra: async () => ((await s.page.getByTestId('follow-list').count()) ? '' : 'the list did not load'),
      })
      await s.page.goto(`${APP}/app/profile`)
      await s.page.waitForLoadState('networkidle').catch(() => {})
    }
  }

  /**
   * Control Center advertising: every text field and choice of a form is filled
   * with a marker, saved, and must be found in the stored row. A field the
   * database can't store (PR #193's delivery limit) fails here.
   */
  async function adsFields(s, who) {
    const { page } = s
    await s.visit('Advertising', '/app/ads', { tabs: false })
    if (!(await page.getByRole('button', { name: 'Save advertiser' }).count())) return rec(who, 'Ads fields', false, 'no advertiser form')
    // Values that pass the form's checks; any other text field gets a short unique marker.
    const special = {
      Website: () => [`https://adv${RUN}.example.test`],
      'Starts (YYYY-MM-DD)': () => ['2099-01-02'],
      'Ends (YYYY-MM-DD)': () => ['2099-02-03'],
      'Daily cap per member (1 to 3)': () => ['2', '"daily_cap": 2'],
      'Delivery limit (ads served in total, optional)': () => ['4242', '4242'],
      'Simulated price ($)': () => ['12.34', '1234'],
      'Landing page': () => [`https://land${RUN}.example.test/x`],
    }
    async function fillForm(form, prefix) {
      const expect = []
      const fields = await form.locator('label:has(input:not([type=checkbox]):not([type=file])), label:has(textarea)').all()
      let i = 0
      for (const label of fields) {
        const text = (await label.evaluate((l) => (l.childNodes[0]?.textContent || '').trim())) || `field ${i}`
        const [value, token = value] = special[text]?.() ?? [`${prefix}${i}x${RUN}`]
        if (text === 'Campaign name' || text === 'Advertiser name') expect.unshift({ text, token: value, key: true })
        else expect.push({ text, token })
        await label.locator('input, textarea').first().fill(value)
        i++
      }
      // Every choice list: a value other than the first, so a dropped choice shows.
      for (const sel of await form.locator('select:visible').all()) {
        const name = (await sel.getAttribute('aria-label')) || 'a choice'
        const options = await sel.locator('option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean))
        if (options.length < 2) continue
        const pick = options[options.length - 1]
        if (name === 'Creative' || name.startsWith('Advertiser')) continue // a file must exist for media; the advertiser is the one just approved
        await sel.selectOption(pick)
        expect.push({ text: name, token: `"${pick}"` })
      }
      // Every group of checkboxes: the first two, stored by their slugs.
      for (const group of await form.locator('fieldset').all()) {
        const legend = (await group.locator('legend').innerText()).trim()
        const boxes = await group.locator('label:has(input[type=checkbox])').all()
        for (const box of boxes.slice(0, 2)) {
          const label = (await box.innerText()).trim()
          await box.locator('input').check()
          const slug = sql(`select coalesce((select slug from ads.categories where label = ${lit(label)} limit 1), (select slug from social.topics where label = ${lit(label)} limit 1), '')`)
          expect.push({ text: `${legend}: ${label}`, token: slug ? `"${slug}"` : `"${label}"` })
        }
      }
      return expect
    }
    function compare(name, row, expect) {
      if (!row) return rec(who, name, false, 'nothing was stored')
      const lost = expect.filter((e) => !row.includes(e.token)).map((e) => e.text)
      rec(who, name, lost.length === 0, lost.length ? `the database did not store: ${lost.join(', ')}` : `${expect.length} fields stored`)
    }
    // The advertiser form.
    const advForm = page.locator('div', { has: page.getByRole('heading', { name: 'Onboard an advertiser' }) }).last()
    const advExpect = await fillForm(advForm, 'a')
    await page.getByRole('button', { name: 'Save advertiser' }).click()
    await s.judge('Advertising: save an advertiser', { linked: true })
    const advName = advExpect.find((e) => e.key).token
    compare('Ads fields: advertiser', sql(`select to_jsonb(x)::text from ads.advertisers x where name = ${lit(advName)}`), advExpect)
    // Approve it, then the campaign form.
    const row = page.locator('li', { hasText: advName })
    await row.getByRole('checkbox').check()
    await row.getByRole('button', { name: /^Approve/ }).click()
    await s.judge('Advertising: approve the advertiser', { linked: true })
    const form = page.getByTestId('campaign-new')
    await form.getByRole('combobox', { name: 'Advertiser (approved)' }).selectOption({ label: advName })
    const hasLimit = (await form.getByText('Delivery limit (ads served in total, optional)').count()) > 0
    const campExpect = await fillForm(form, 'c')
    // No hint about a field the form doesn't have.
    const formText = await form.innerText()
    if (!hasLimit && /Delivery limit/.test(formText)) rec(who, 'Ads campaign form', false, 'explains a delivery limit it has no field for')
    await form.getByRole('button', { name: /Save campaign/ }).click()
    await s.judge('Advertising: save a campaign', { linked: true })
    const campName = campExpect.find((e) => e.key).token
    compare(`Ads fields: campaign (${hasLimit ? 'with' : 'without'} a delivery limit)`, sql(`select to_jsonb(x)::text from ads.campaigns x where name = ${lit(campName)}`), campExpect)
  }

  // A member: every member page, then every link they show.
  {
    const s = await session('member', `ca-${RUN}@example.test`)
    await s.visit('Home', '/app', { extra: async (body) => (body.includes(`Ben post ${RUN}`) ? '' : 'a followed post is missing') })
    // UX-49: Home is one default feed, with no All / Following / My Clique strip.
    rec('member', 'Home has no filter strip', (await s.page.getByRole('radiogroup').count()) === 0 && (await s.page.getByTestId('home-filter').count()) === 0, 'a filter strip is shown')
    await s.visit('Discover', '/app/discover')
    for (const label of ['For you', 'People', 'Topics']) await s.clickControl('Discover', label)
    await s.visit('Post (another member)', `/app/post/${catPost}`)
    await s.visit('Post (own)', `/app/post/${annPost}`)
    await s.visit('Post Insights', `/app/post/${annPost}/insights`)
    await ownFollowCounts(s, 'member', `ann${RUN}`)
    await s.visit('Profile (another member)', `/app/u/ben${RUN}`)
    await s.visit('Catch up', `/app/catch-up/ben${RUN}`)
    for (const [name, url] of [
      ['My Split', '/app/split'],
      ['Boost', '/app/boost'],
      ['Insights', '/app/insights'],
      ['Saved', '/app/saved'],
      ['Clique', '/app/clique'],
      ['Notices', '/app/notices'],
      ['Help', '/app/help'],
      ['Settings', '/app/settings'],
      ['Settings: privacy', '/app/settings/privacy'],
      ['Settings: Discover', '/app/settings/discover'],
      ['Account', '/app/account'],
      ['Advertise', '/app/advertise'],
      ['Privacy', '/app/privacy'],
      ['Feedback', '/app/feedback'],
      ['Create', '/app/new'],
    ])
      await s.visit(name, url)
    const n = await s.followLists()
    console.log(`(member: followed ${n} more links)`)
    await s.ctx.close()
  }

  // A new member: onboarding, the tour, and the pages a newcomer starts from.
  {
    const d = await createMember(`cd-${RUN}@example.test`, `dee${RUN}`, 'Dee Delta', { onboarded: false })
    sql(`insert into social.follows (follower_id, creator_id) values ('${d}','${b}') on conflict do nothing`)
    const s = await session('new member', `cd-${RUN}@example.test`)
    await s.visit('Home', '/app', { tabs: false })
    try {
      // SP-ACT-001 R1.10: no tour on first run; it starts from Help (or Settings).
      await s.page.goto(`${APP}/app/help`)
      const offer = s.page.getByTestId('help-tour')
      await offer.waitFor({ timeout: 8000 })
      await offer.click()
      for (let i = 0; i < 12; i++) {
        await s.page.waitForTimeout(800)
        const stop = await s.page.getAttribute('[data-testid="app-tour"]', 'data-stop').catch(() => null)
        const anchor = await s.page.getAttribute('[data-testid="app-tour"]', 'data-anchor').catch(() => null)
        await s.judge(`Tour stop ${i + 1} (${stop})`, { extra: async () => (anchor === 'missing' ? 'its anchor is missing' : '') })
        const fin = s.page.getByRole('button', { name: 'Finish', exact: true })
        if (await fin.isVisible().catch(() => false)) {
          await fin.click()
          break
        }
        const next = s.page.getByRole('button', { name: 'Next', exact: true })
        if (!(await next.isVisible().catch(() => false))) {
          rec('new member', `Tour stop ${i + 1}`, false, 'no Next or Finish')
          break
        }
        await next.click()
      }
      await s.judge('After the tour')
    } catch (e) {
      rec('new member', 'Tour', false, String(e.message).split('\n')[0].slice(0, 200))
    }
    for (const [name, url] of [
      ['Discover', '/app/discover'],
      ['My Split', '/app/split'],
      ['Boost', '/app/boost'],
      ['Insights', '/app/insights'],
      ['Help', '/app/help'],
      ['Welcome (replay)', '/app/welcome'],
    ])
      await s.visit(name, url)
    await ownFollowCounts(s, 'new member', `dee${RUN}`)
    const n = await s.followLists(30)
    console.log(`(new member: followed ${n} more links)`)
    await s.ctx.close()
  }

  // The founder: the Control Center and the founder-only pages, and the ads fields.
  {
    const s = await session('founder', f.email)
    await s.visit('Home', '/app', { tabs: false })
    for (const [name, url] of [
      ['Control Center', '/app/control'],
      ['Rewards review', '/app/split/review'],
      ['Moderation', '/app/moderation'],
      ['Moderation appeals', '/app/moderation/appeals'],
      ['Feedback inbox', '/app/feedback/inbox'],
      ['Insights', '/app/insights'],
      ['Video test', '/app/video-test'],
      ['Settings', '/app/settings'],
      ['Settings: Discover', '/app/settings/discover'],
      ['My Split', '/app/split'],
    ])
      await s.visit(name, url)
    await ownFollowCounts(s, 'founder', f.username)
    await adsFields(s, 'founder')
    const n = await s.followLists(40)
    console.log(`(founder: followed ${n} more links)`)
    await s.ctx.close()
  }

  // The points rules (founder, Jan 2, 2027): member Production has live_points on while the engine behind it is held
  // back. With the same switches on this database, which lacks that engine too, every screen states today's rules.
  if (sql("select to_regprocedure('public.app_my_qualification()') is null") === 't') {
    sql("update ops.feature_switches set enabled = true where feature in ('live_points', 'split_journey', 'guide_v2', 'reaction_identity', 'reactions', 'clique_loyalty')")
    const s = await session('points rules', `ca-${RUN}@example.test`)
    const today = (testid, attr, want) => async () => {
      const el = s.page.getByTestId(testid)
      await el.waitFor({ timeout: 15000 }).catch(() => {})
      if (!(await el.count())) return `no ${testid}`
      const got = await el.getAttribute(attr)
      if (got !== want) return `${attr} is ${got}, expected ${want}`
      const live = /50\s*\/\s*50|4, 6, 8|4–15|15 CP|creators earn the same/i.exec(await s.page.locator('main').innerText())
      return live ? `states a rule nothing here awards: "${live[0]}"` : ''
    }
    await s.visit('My Split states today’s rules', '/app/split', { tabs: false, extra: today('split-journey', 'data-live-points', 'off') })
    await s.visit('The guide states today’s rules', '/app/guide', { tabs: false, extra: today('guide-page', 'data-engine', 'current') })
    await s.ctx.close()
  } else console.log('(the live points engine is installed on this database: the held-back wording is not checked)')

  await browser.close()
  const fails = results.filter((r) => !r.ok)
  console.log(`\nProduction schema compatibility (member Production through ${THROUGH}): ${results.length - fails.length} of ${results.length} checks pass`)
  if (fails.length) {
    console.error(`${fails.length} failed:`)
    for (const r of fails) console.error(`  [${r.who}] ${r.page}: ${r.detail}`)
    process.exit(1)
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
