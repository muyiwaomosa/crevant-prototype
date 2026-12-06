// SP-UX-002 UX-47 (builds A and B, 20261231920000): the founder-managed
// campaign lifecycle, end to end in a real browser against a LOCAL Supabase
// with the production security headers. The ads switch is turned on here for
// this local run only (recorded, with a reason) and put back as it was.
//
//  1. The founder onboards and approves an advertiser and creates a campaign in
//     the Control Center: an image creative, a delivery limit of 3, previewed
//     as members see it (Sponsored, both placements), saved as a draft, edited
//     (the preview follows), then published.
//  2. A member who chose the category is served the ad in the right places:
//     one between the Home sections (the posts are the same, in the same
//     order, as before it was live) and one under the creator's post, labelled
//     Sponsored. A repeat within 20 seconds serves nothing more. The view and
//     the click count once and match the founder's report.
//  3. The delivery limit stops serving: the third served ad is the last; a
//     fourth member gets nothing, and the Control Center says the limit is
//     reached. Resuming at the limit is refused; the limit is raised on the
//     paused campaign, it resumes and serves again.
//  4. Pause stops serving; End is final (no Publish, Resume or Edit, and the
//     server refuses to restart it); the status history names the founder and
//     each reason.
//  5. Attribution: the views are moved to a finished month and the founder
//     attributes simulated revenue. Content and feed shares follow the valid
//     views and reconcile to the cent with the simulated entries and the
//     creator's 40/20/40 share; the report labels it Simulated.
// WCAG 2.2 AA on the founder page and the preview, 320 and 390 px, no CSP
// violations. Run by scripts/e2e/auth-journey.sh.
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const vercel = JSON.parse(readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'))
const SECURITY_HEADERS = Object.fromEntries(
  vercel.headers.find((h) => h.source === '/(.*)').headers.map((h) => [h.key.toLowerCase(), h.value.replace(/https:\/\/[a-z0-9]+\.supabase\.co/g, API)]),
)
const RUN = String(Date.now()).slice(-7)
const PASSWORD = 'Ads-Lifecycle-Journey-42-pass'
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
async function screenChecks(page, label) {
  const v = await axe(page)
  check(`${label} has no WCAG 2.2 AA violations`, v.length === 0, v.join(', '))
  const desktop = page.viewportSize()
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 760 })
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    check(`at ${width}px, ${label} has no sideways scrolling`, sideways <= 0, `${sideways}px`)
  }
  if (desktop) await page.setViewportSize(desktop)
}

async function createMember(email, username, displayName) {
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }) })
  const body = await r.json()
  if (!r.ok) throw new Error(`could not create ${email}: ${JSON.stringify(body)}`)
  sql(`select ops.grant_member_access('${body.id}', 'tester', 'ads-lifecycle-journey')`)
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
  })
  return ctx
}

// The founder: the launch founder if one is already pinned, otherwise a new account pinned now.
async function founderAccount() {
  let id = sql("select coalesce(founder_user_id::text, '') from ops.member_launch_settings")
  let email
  if (!id) {
    email = `al-f-${RUN}@example.test`
    id = await createMember(email, `alf${RUN}`, 'Fay Founder')
    sql(`select ops.set_launch_founder('ads-lifecycle-journey', '${id}', 'SET THE LAUNCH FOUNDER')`)
  } else {
    email = sql(`select email from auth.users where id = '${id}'`)
    const r = await fetch(`${API}/auth/v1/admin/users/${id}`, { method: 'PUT', headers: adminHeaders, body: JSON.stringify({ password: PASSWORD }) })
    if (!r.ok) throw new Error('could not set the founder password')
  }
  sql(`select ops.grant_member_access('${id}', 'founder', 'ads-lifecycle-journey')`)
  sql(`insert into social.profile_details (user_id, onboarded_at) values ('${id}', now()) on conflict (user_id) do nothing`)
  return { id, email }
}

async function signIn(page, email) {
  await page.goto(`${APP}/sign-in?next=%2Fapp`)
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
}
// The Home posts, in order (the ad is never one of them).
async function homePosts(page) {
  await page.getByTestId('post').first().waitFor()
  await sleep(1200) // let the ad slot answer
  return page.getByTestId('post').evaluateAll((els) =>
    els.map((e) => {
      const a = e.querySelector('[data-testid="post-permalink"]')
      return a ? a.getAttribute('href') : e.innerText.slice(0, 40)
    }),
  )
}
const servedTo = (member, campaign) => sql(`select count(*) from ads.impressions where member_id = '${member}' and campaign_id = '${campaign}'`)

;(async () => {
  const browser = await chromium.launch({
    args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights'],
  })
  // Local only: other campaigns are paused for the run, and the switch is put back as it was.
  const otherLive = sql("select coalesce(string_agg(quote_literal(id::text), ','), '') from ads.campaigns where status = 'active'")
  const switchWas = sql("select enabled from ops.feature_switches where feature = 'ads'") === 't'
  let tF
  try {
    if (otherLive) sql(`update ads.campaigns set status = 'paused' where id::text in (${otherLive})`)
    const email = (k) => `al-${k}-${RUN}@example.test`
    const c = await createMember(email('c'), `alc${RUN}`, 'Cora Creator')
    const members = {}
    for (const k of ['m1', 'm2', 'm3', 'm4']) members[k] = await createMember(email(k), `al${k}${RUN}`, `Member ${k.toUpperCase()}`)
    const f = await founderAccount()
    tF = await tokenFor(f.email)
    const sw = await rpc(tF, 'app_founder_set_switch', { p_feature: 'ads', p_enabled: true, p_reason: 'Local e2e only: UX-47 lifecycle journey' })
    check('the ads switch is on for this local run (recorded)', sw.status < 300 && sql("select enabled from ops.feature_switches where feature = 'ads'") === 't', JSON.stringify(sw.body))
    const tC = await tokenFor(email('c'))
    const post1 = (await rpc(tC, 'app_create_post', { p_body: `Sourdough starter day one ${RUN}` })).body
    const post2 = (await rpc(tC, 'app_create_post', { p_body: `Proofing in a cold kitchen ${RUN}` })).body
    for (const k of Object.keys(members)) {
      const t = await tokenFor(email(k))
      await rpc(t, 'app_follow', { p_creator: c })
      await rpc(t, 'app_set_ad_preference', { p_category: 'food_groceries', p_state: 'chosen' })
    }
    check('the members follow the creator and chose Food & groceries', sql(`select count(*) from ads.preferences where category = 'food_groceries' and member_id in ('${Object.values(members).join("','")}')`) === '4')

    const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR42mNk+M9Qz0AEYBxVSF+FAP5FDvcfRYWgAAAAAElFTkSuQmCC', 'base64')
    const imgPath = `lifecycle-${RUN}.png`
    const up = await fetch(`${API}/storage/v1/object/ad-creatives/${imgPath}`, { method: 'POST', headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'image/png' }, body: PNG })
    check('the creative is uploaded to the ad-creatives bucket', up.ok, String(up.status))

    // M1's Home before anything is live: the posts and their order.
    const m1ctx = await newContext(browser)
    const m1 = await m1ctx.newPage()
    await signIn(m1, email('m1'))
    const before = await homePosts(m1)
    check('before publishing, Home shows the posts and no ad', before.length >= 2 && (await m1.getByTestId('ad').count()) === 0 && sql(`select count(*) from ads.impressions where member_id = '${members.m1}'`) === '0', before.join(' '))

    // 1. The founder creates, previews, edits and publishes.
    const name = `Slow flour ${RUN}`
    let campaign
    const fctx = await newContext(browser)
    const fp = await fctx.newPage()
    await signIn(fp, f.email)
    await fp.goto(`${APP}/app/ads`)
    await fp.getByRole('heading', { name: 'Advertising' }).waitFor()
    await fp.getByLabel('Advertiser name').fill(`Hearth ${RUN}`)
    await fp.getByLabel('Website').fill('https://hearth.example')
    await fp.getByLabel('What they sell').fill('Stone-milled flour')
    await fp.getByLabel('Problem it solves').fill('Supermarket flour makes flat bread')
    await fp.getByLabel('Desired customer outcome').fill('A better loaf')
    await fp.getByLabel('Customer needs it meets').fill('Home bakers')
    await fp.getByLabel('Conversion action').fill('First order')
    await fp.getByRole('group', { name: 'Commercial categories', exact: true }).getByLabel('Food & groceries').check()
    await fp.getByRole('button', { name: 'Save advertiser' }).click()
    await fp.getByRole('checkbox', { name: `Hearth ${RUN}` }).check()
    await fp.getByRole('button', { name: `Approve Hearth ${RUN}` }).click()
    await fp.getByRole('list', { name: 'Advertisers' }).getByText('approved').first().waitFor()
    const form = fp.getByTestId('campaign-new')
    await form.getByLabel('Advertiser (approved)').selectOption({ label: `Hearth ${RUN}` })
    await form.getByLabel('Campaign name').fill(name)
    await form.getByLabel('Headline').fill('Flour for slow bakers')
    await form.getByLabel('Text', { exact: true }).fill('Stone-milled, from three farms.')
    await form.getByLabel('Button label').fill('Shop now')
    await form.getByLabel('Landing page').fill('https://hearth.example/flour')
    await form.getByLabel('Delivery limit (ads served in total, optional)').fill('3')
    await form.getByLabel('Simulated price ($)').fill('30')
    await form.getByLabel('Creative', { exact: true }).selectOption('image')
    await form.getByLabel('File (uploaded to the ad-creatives bucket)').selectOption(imgPath)
    await form.getByLabel('Text alternative (what the image or video shows)').fill('A loaf on a floured board.')
    await form.getByRole('group', { name: 'Commercial categories (choose one or more)' }).getByLabel('Food & groceries').check()
    const preview = form.getByTestId('ad-preview')
    const feedPreview = (await preview.getByTestId('ad-preview-feed').innerText()).replace(/\s+/g, ' ')
    check('the preview shows the member card: Sponsored, the advertiser, headline, text, site and button',
      /Sponsored · Hearth/i.test(feedPreview) && feedPreview.includes('Flour for slow bakers') && feedPreview.includes('Stone-milled, from three farms.') && feedPreview.includes('hearth.example') && feedPreview.includes('Shop now'), feedPreview)
    check("the preview also shows the variant under a creator's post", /shown with a creator's post/i.test(await preview.getByTestId('ad-preview-content').innerText()))
    const pimg = preview.getByRole('img', { name: 'A loaf on a floured board.' }).first()
    await pimg.waitFor()
    check('the preview image loads from Splitpost storage', await pimg.evaluate((el) => el.complete && el.naturalWidth > 0))
    await screenChecks(fp, 'the campaign form with its preview')
    await form.getByRole('button', { name: 'Save campaign (as draft)' }).click()
    const row = fp.getByTestId('campaign-row').filter({ hasText: name })
    await row.waitFor()
    campaign = sql(`select id from ads.campaigns where name = '${name}'`)
    check('the campaign is saved as a draft with its limit', sql(`select status || '|' || delivery_limit from ads.campaigns where id = '${campaign}'`) === 'draft|3')
    check('the row reads Draft, 0 of 3 served', (await row.getByTestId('campaign-status').innerText()) === 'Draft' && /0 \/ 3 served · 0%/.test(await row.getByTestId('campaign-delivery').innerText()))
    check('a preview served and recorded nothing', sql(`select count(*) from ads.impressions where campaign_id = '${campaign}'`) === '0')
    // Edit the draft: the preview follows the form.
    await row.getByRole('button', { name: `Edit ${name}` }).click()
    const edit = fp.getByTestId('campaign-edit')
    await edit.getByLabel('Headline').fill('Flour for slower bakers')
    check('the edit preview follows the form', (await edit.getByTestId('ad-preview-feed').innerText()).includes('Flour for slower bakers'))
    await edit.getByRole('button', { name: 'Save changes' }).click()
    await edit.waitFor({ state: 'detached' })
    check('the saved draft is edited with the existing save function', sql(`select headline from ads.campaigns where id = '${campaign}'`) === 'Flour for slower bakers')
    await row.getByRole('button', { name: `Publish ${name}` }).click()
    await row.getByRole('button', { name: `Pause ${name}` }).waitFor()
    check('published: Live, and no Edit while live', (await row.getByTestId('campaign-status').innerText()) === 'Live' && (await row.getByRole('button', { name: `Edit ${name}` }).count()) === 0)
    const locked = await rpc(tF, 'app_founder_save_campaign', { p: { id: campaign, advertiser_id: sql(`select advertiser_id from ads.campaigns where id = '${campaign}'`), name, placement: 'both', categories: ['food_groceries'], starts_on: sql('select current_date'), ends_on: sql('select current_date + 30'), headline: 'Changed', body: 'b', cta_label: 'c', landing_url: 'https://hearth.example/x' } })
    check('the server refuses to edit a live campaign', locked.status >= 400 && /campaign_live/.test(JSON.stringify(locked.body)), JSON.stringify(locked.body))
    await screenChecks(fp, 'the founder advertising page')

    // 2. M1 is served the ad between the Home sections and under the creator's post.
    await m1.reload()
    await m1.getByRole('heading', { name: 'Home' }).waitFor()
    const ad = m1.getByTestId('ad')
    await ad.waitFor()
    const after = await homePosts(m1)
    check('on Home: one ad, labelled Sponsored with the advertiser', (await m1.getByTestId('ad').count()) === 1 && /sponsored · hearth/i.test(await ad.innerText()), await ad.innerText())
    check('the ad never displaces a post: the same posts, in the same order', JSON.stringify(after) === JSON.stringify(before), `${before.join(' ')} | ${after.join(' ')}`)
    check('the ad is not inside any post', await ad.evaluate((el) => !el.closest('[data-testid="post"]')))
    check('it is recorded as a feed ad, matched by the preference', sql(`select surface || '|' || match || '|' || (post_id is null) from ads.impressions where member_id = '${members.m1}' and campaign_id = '${campaign}'`) === 'feed|preference|true')
    for (let i = 0; i < 20 && sql(`select count(*) from ads.impressions where member_id = '${members.m1}' and campaign_id = '${campaign}' and viewed_at is not null`) !== '1'; i++) await sleep(250)
    check('the feed ad counts as one valid impression once seen', sql(`select count(*) from ads.impressions where member_id = '${members.m1}' and surface = 'feed' and viewed_at is not null`) === '1')
    await m1.reload()
    await m1.getByRole('heading', { name: 'Home' }).waitFor()
    await homePosts(m1)
    check('frequency: the same slot again within 20 seconds serves nothing more', servedTo(members.m1, campaign) === '1' && (await m1.getByTestId('ad').count()) === 0)
    await m1.goto(`${APP}/app/post/${post1}`)
    const cad = m1.getByTestId('ad')
    await cad.waitFor()
    check("under the creator's post: Sponsored, shown with the creator's post", /sponsored · shown with cora creator's post/i.test(await cad.innerText()), await cad.innerText())
    check('it is recorded as a content ad with its post and creator', sql(`select count(*) from ads.impressions where member_id = '${members.m1}' and campaign_id = '${campaign}' and surface = 'content' and post_id = '${post1}' and creator_id = '${c}'`) === '1')
    for (let i = 0; i < 20 && sql(`select count(*) from ads.impressions where member_id = '${members.m1}' and surface = 'content' and viewed_at is not null`) !== '1'; i++) await sleep(250)
    const popup = m1.waitForEvent('popup')
    await cad.getByRole('link', { name: /Shop now/ }).click()
    await (await popup).close().catch(() => {})
    for (let i = 0; i < 20 && sql(`select count(*) from ads.impressions where member_id = '${members.m1}' and clicked_at is not null`) !== '1'; i++) await sleep(250)
    check('views and the click count once each, the click after its view', sql(`select count(*) filter (where viewed_at is not null) || '|' || count(*) filter (where clicked_at >= viewed_at) || '|' || count(*) filter (where clicked_at is not null) from ads.impressions where member_id = '${members.m1}'`) === '2|1|1')
    await m1ctx.close()
    check('seeing and clicking ads earns no Connection Points', sql(`select count(*) from sim.points_ledger where member_id = '${members.m1}' and action like 'ad\\_%'`) === '0')

    // 3. The delivery limit: the third served ad is the last.
    {
      const ctx = await newContext(browser)
      const p = await ctx.newPage()
      await signIn(p, email('m2'))
      await p.getByTestId('ad').waitFor()
      await ctx.close()
    }
    check('three ads served: the limit is reached', sql(`select count(*) from ads.impressions where campaign_id = '${campaign}'`) === '3')
    {
      const ctx = await newContext(browser)
      const p = await ctx.newPage()
      await signIn(p, email('m3'))
      await homePosts(p)
      check('a fourth matching member is served nothing once the limit is reached', (await p.getByTestId('ad').count()) === 0 && servedTo(members.m3, campaign) === '0')
      await ctx.close()
    }
    await fp.reload()
    await row.waitFor()
    check('the Control Center shows 3 of 3, limit reached', /3 \/ 3 served · 100% · limit reached/.test(await row.getByTestId('campaign-delivery').innerText()), await row.getByTestId('campaign-delivery').innerText())
    await row.getByRole('button', { name: `Report for ${name}` }).click()
    const rep = fp.getByTestId('campaign-report')
    await rep.waitFor()
    const tiles = (await rep.getByTestId('campaign-tiles').innerText()).replace(/\s+/g, ' ')
    const dbViews = sql(`select count(*) from ads.impressions where campaign_id = '${campaign}' and viewed_at is not null`)
    const dbClicks = sql(`select count(*) from ads.impressions where campaign_id = '${campaign}' and clicked_at is not null`)
    check('the report matches the recorded impressions and clicks', tiles.includes(`${dbViews} Valid impressions`) && tiles.includes(`${dbClicks} Outbound clicks`) && /fewer than 10 Unique reach/.test(tiles), `${tiles} | db ${dbViews}/${dbClicks}`)
    check('the report shows delivery against the limit', /3 \/ 3 served · 100%/.test(await rep.getByTestId('campaign-delivery-report').innerText()))
    await row.getByRole('button', { name: `Report for ${name}` }).click()
    // Pause; resuming at the limit is refused; raise the limit on the paused campaign; resume.
    await row.getByRole('button', { name: `Pause ${name}` }).click()
    await row.getByRole('button', { name: `Resume ${name}` }).waitFor()
    await row.getByRole('button', { name: `Resume ${name}` }).click()
    await row.getByText('This campaign has reached its delivery limit. Raise the limit to resume it.').waitFor()
    check('resuming at the limit is refused, and it stays paused', sql(`select status from ads.campaigns where id = '${campaign}'`) === 'paused')
    await row.getByRole('button', { name: `Edit ${name}` }).click()
    await fp.getByTestId('campaign-edit').getByLabel('Delivery limit (ads served in total, optional)').fill('5')
    await fp.getByTestId('campaign-edit').getByRole('button', { name: 'Save changes' }).click()
    await fp.getByTestId('campaign-edit').waitFor({ state: 'detached' })
    // 4. Paused serves nothing.
    {
      const ctx = await newContext(browser)
      const p = await ctx.newPage()
      await signIn(p, email('m4'))
      await homePosts(p)
      check('a paused campaign is not served', (await p.getByTestId('ad').count()) === 0 && servedTo(members.m4, campaign) === '0')
      await ctx.close()
    }
    await row.getByRole('button', { name: `Resume ${name}` }).click()
    await row.getByRole('button', { name: `Pause ${name}` }).waitFor()
    check('resumed with the higher limit: Live, 3 of 5', (await row.getByTestId('campaign-status').innerText()) === 'Live' && /3 \/ 5 served · 60%/.test(await row.getByTestId('campaign-delivery').innerText()))
    {
      const ctx = await newContext(browser)
      const p = await ctx.newPage()
      await signIn(p, email('m3'))
      await p.getByTestId('ad').waitFor({ timeout: 15000 })
      check('once resumed under the limit it serves again', servedTo(members.m3, campaign) === '1')
      await ctx.close()
    }
    // End: a reason, final.
    await row.getByRole('button', { name: `End ${name}` }).click()
    await row.getByRole('group', { name: `End ${name}` }).getByLabel('Reason (recorded)').fill('Pilot test finished')
    await row.getByRole('button', { name: `End campaign ${name}` }).click()
    await row.getByText(/Ended\. An ended campaign can't be changed or restarted\./).waitFor()
    check('ended: no Publish, Resume, Pause or Edit', (await row.getByTestId('campaign-status').innerText()) === 'Ended' && (await row.getByRole('button', { name: new RegExp(`^(Publish|Resume|Pause|Edit|End) ${name}$`) }).count()) === 0)
    const restart = await rpc(tF, 'app_founder_set_campaign_status', { p_campaign: campaign, p_status: 'active', p_reason: 'try again' })
    check('the server refuses to restart an ended campaign', restart.status >= 400 && /campaign_ended/.test(JSON.stringify(restart.body)), JSON.stringify(restart.body))
    {
      const ctx = await newContext(browser)
      const p = await ctx.newPage()
      await signIn(p, email('m4'))
      await p.goto(`${APP}/app/post/${post2}`)
      await p.getByText(`Proofing in a cold kitchen ${RUN}`).waitFor()
      await sleep(1200)
      check('an ended campaign is never served', (await p.getByTestId('ad').count()) === 0 && servedTo(members.m4, campaign) === '0')
      await ctx.close()
    }
    await row.getByText('Status history').click()
    const hist = (await row.getByTestId('campaign-history').innerText()).replace(/\s+/g, ' ')
    check('the history records each change in order with the founder and the reason',
      /Draft by Founder\. Created as a draft.*Draft → Live by Founder\. Published from the Control Center.*Live → Paused by Founder\. Paused from the Control Center.*Paused → Live by Founder\. Resumed from the Control Center.*Live → Ended by Founder\. Pilot test finished/.test(hist), hist)
    check('the log names the founder account as the actor', sql(`select count(*) from ads.campaign_status_events where campaign_id = '${campaign}' and changed_by = 'founder:${f.id}'`) === '5')

    // 5. Attribution for a finished month, reconciled, labelled Simulated.
    const month = sql("select to_char(date_trunc('month', now()) - interval '3 months', 'YYYY-MM')")
    sql(`begin; set local session_replication_role = replica; update ads.impressions set served_at = served_at - interval '3 months', viewed_at = viewed_at - interval '3 months', clicked_at = clicked_at - interval '3 months' where campaign_id = '${campaign}'; commit;`)
    const views = sql(`select count(*) filter (where surface = 'content') || '|' || count(*) filter (where surface = 'feed') from ads.impressions where campaign_id = '${campaign}' and viewed_at is not null`).split('|').map(Number)
    await fp.reload()
    await row.getByRole('button', { name: `Report for ${name}` }).click()
    await rep.waitFor()
    const sim = rep.getByTestId('campaign-simulated')
    check('the money block is labelled Simulated', /Revenue attribution\s+Simulated/i.test(await sim.innerText()) && /no money moves and nothing is paid/.test(await sim.innerText()))
    await rep.getByLabel('Month', { exact: true }).fill(month)
    await rep.getByLabel('Simulated net revenue for the month ($)').fill('30')
    await rep.getByRole('button', { name: 'Attribute simulated revenue' }).click()
    const want = Math.floor((3000 * views[0]) / (views[0] + views[1]))
    await rep.getByText(new RegExp(`Attributed: \\$${(want / 100).toFixed(2)} to creators' content \\(shared\\), \\$${((3000 - want) / 100).toFixed(2)} to the feed \\(Splitpost\\)\\. Simulated\\.`)).waitFor({ timeout: 15000 })
    const recon = sql(`select a.content_cents || '|' || a.feed_cents || '|' || coalesce((select sum(net_cents) from sim.revenue_entries e where e.note = 'campaign ${campaign} (content)'), 0) || '|' || coalesce((select sum(net_cents) from sim.revenue_entries e where e.note = 'campaign ${campaign} (feed)'), 0) from ads.revenue_attributions a where a.campaign_id = '${campaign}' and a.month = '${month}-01'`)
    check('content and feed shares follow the valid views and reconcile to the cent with the simulated entries', recon === `${want}|${3000 - want}|${want}|${3000 - want}`, `${recon} views ${views.join('/')}`)
    const split = sql(`select (s).creator_cents + (s).pool_cents + (s).splitpost_cents || '|' || (s).creator_cents from (select sim.split('content_ad', ${want}) s) x`)
    check("the creator's content share splits 40/20/40 and adds up", split === `${want}|${Math.floor((want * 40) / 100)}`, split)
    check('the content share is the creator\'s, for the post it was shown with', sql(`select count(*) from sim.revenue_entries where note = 'campaign ${campaign} (content)' and creator_id = '${c}' and kind = 'content_ad'`) === (want > 0 ? '1' : '0'))
    await fctx.close()
    check('no Content Security Policy violations', csp.length === 0, csp.slice(0, 2).join(' | '))
  } catch (e) {
    failures++
    console.log(`FAIL  ads lifecycle journey stopped: ${e && e.message}`)
  } finally {
    try {
      if (otherLive) sql(`update ads.campaigns set status = 'active' where id::text in (${otherLive})`)
      if (tF && !switchWas) await rpc(tF, 'app_founder_set_switch', { p_feature: 'ads', p_enabled: false, p_reason: 'Local e2e only: back as it was' })
    } catch (e) {
      console.log(`FAIL  could not restore the local state: ${e && e.message}`)
      failures++
    }
    await browser.close()
  }
  console.log(`Ads lifecycle journey: ${failures === 0 ? 'all passed' : `${failures} failed`}`)
  process.exit(failures === 0 ? 0 : 1)
})()
