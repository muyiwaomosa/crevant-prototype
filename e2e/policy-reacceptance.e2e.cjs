// Policy re-acceptance journey (20261231200000, 20261231300000; Terms section 14),
// with a controlled fixture: a member who accepted an earlier Rewards Rules
// version at registration, with points from before, meets a newer required
// version.
//
//   1. Before acceptance the server refuses ordinary member functions
//      (policies_not_accepted) and awards the member nothing, and nothing is
//      accepted for them.
//   2. Signing in shows "Updated Splitpost policies" before anything else;
//      acceptance needs the member's own tick and click.
//   3. The server records the version shown (in_app, reaccept-v1) beside the
//      earlier registration record; points are unchanged.
//   4. The step doesn't come back, and the member's access and earning resume.
//   5. A version that becomes required while the app is already open: the next
//      refusal brings the step up over the app, and accepting goes on in place.
//
// The required version is the one this app publishes (read from the policy
// file it bundles), so the journey runs on any published version.
// Run through scripts/e2e/auth-journey.sh.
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

const RUN = String(Date.now()).slice(-7)
const PASSWORD = 'Policy-Journey-42-pass'
let failures = 0
const check = (name, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const sql = (q) => execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', q]).toString().trim()
const adminHeaders = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' }
const AXE = readFileSync(path.join(__dirname, '..', 'node_modules', 'axe-core', 'axe.min.js'), 'utf8')

// The versions this app publishes, from the files it bundles.
const versionOf = (file) => (/^[*_]*Version[*_]*:?[*_]*\s*([0-9][0-9A-Za-z.-]*)/im.exec(readFileSync(path.join(__dirname, '..', 'docs/policies/interim-1.0', file), 'utf8')) || [])[1]
const CURRENT = {
  terms: versionOf('TERMS-OF-SERVICE.md'),
  privacy: versionOf('MEMBER-PRIVACY-NOTICE.md'),
  standards: versionOf('COMMUNITY-STANDARDS.md'),
  rewards: versionOf('REWARDS-RULES.md'),
}
// An earlier Rewards Rules version the fixture member accepted at registration.
const EARLIER = CURRENT.rewards === '1.0-previous' ? '1.0-earlier' : '1.0-previous'
// An earlier version whose text the app keeps (src/public/policies/served.ts), never accepted by the fixture member.
const KEPT = '1.4-interim'
const requireVersions = (rewards, reason) =>
  sql(`select ops.set_policy_requirements('policy-journey', '${CURRENT.terms}', '${CURRENT.privacy}', '${CURRENT.standards}', '${rewards}', '${reason}')`)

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
async function axe(page) {
  await page.evaluate(AXE)
  return page.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => `${v.id} x${v.nodes.length}`))
}
async function signIn(page, email) {
  await page.goto(`${APP}/sign-in?next=%2Fapp`)
  await page.getByLabel('Email address', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${APP}/app`)
}

;(async () => {
  const browser = await chromium.launch({
    args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights'],
  })
  const email = `pra-${RUN}@example.test`
  try {
    check('the app publishes all four documents', Object.values(CURRENT).every(Boolean), JSON.stringify(CURRENT))
    // The fixture: registered while the earlier Rewards Rules version was required, accepting it.
    requireVersions(EARLIER, 'policy journey: the earlier version')
    const member = async (addr, username, name) => {
      const r = await fetch(`${API}/auth/v1/admin/users`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ email: addr, password: PASSWORD, email_confirm: true, user_metadata: { policies_accepted: { wording: 'policies-v1', ...CURRENT, rewards: EARLIER } } }),
      })
      const id = (await r.json()).id
      sql(`update public.profiles set username = '${username}', display_name = '${name}' where id = '${id}'`)
      sql(`select ops.grant_member_access('${id}', 'tester', 'policy-journey')`)
      sql(`insert into social.profile_details (user_id, onboarded_at) values ('${id}', now()) on conflict (user_id) do nothing`)
      return id
    }
    const m = await member(email, `pra${RUN}`, 'Pra Member')
    const creator = await member(`pra-c-${RUN}@example.test`, `prac${RUN}`, 'Pra Creator')
    const post = sql(`insert into social.posts (author_id, body) values ('${creator}', 'Policy journey post ${RUN}') returning id`)
    const post2 = sql(`insert into social.posts (author_id, body) values ('${creator}', 'Policy journey second post ${RUN}') returning id`)
    sql(`select sim.award('${m}', 'save', 'pra:${RUN}:before', '${creator}', '${post}')`)
    const ledger = () => sql(`select count(*) || '/' || coalesce(sum(points), 0) from sim.points_ledger where member_id = '${m}'`)
    const before = ledger()
    check('the fixture member accepted the earlier version at registration and has points',
      sql(`select string_agg(version || ' ' || source, ',') from ops.policy_acceptances where user_id = '${m}' and document = 'rewards'`) === `${EARLIER} registration` && before !== '0/0', before)

    // The newer version becomes required.
    requireVersions(CURRENT.rewards, 'policy journey: the version this app publishes')
    const token = await tokenFor(email)

    // 1. The server waits for acceptance.
    const feed = await rpc(token, 'app_feed', { p_before: null, p_limit: 5 })
    check('before acceptance, ordinary member functions refuse (policies_not_accepted)', feed.status >= 400 && /policies_not_accepted/.test(JSON.stringify(feed.body)), JSON.stringify(feed.body).slice(0, 120))
    sql(`select sim.award('${m}', 'repost', 'pra:${RUN}:during', '${creator}', '${post2}')`)
    check('before acceptance, no Connection Points are recorded (unrewarded: policies_not_accepted)',
      ledger() === before && sql(`select reason from sim.unrewarded where source_key = 'pra:${RUN}:during'`) === 'policies_not_accepted')
    const status = await rpc(token, 'app_my_policy_status')
    check('the member can still see what to accept', status.status === 200 && JSON.stringify(status.body.outstanding) === '["rewards"]', JSON.stringify(status.body))

    // 2. The prompt, before anything else; acceptance is the member's own act.
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
    const page = await ctx.newPage()
    await signIn(page, email)
    await page.getByRole('heading', { name: 'Updated Splitpost policies' }).waitFor()
    check('signing in shows the update first, with nothing else of the app', (await page.getByRole('navigation', { name: 'Main' }).count()) === 0)
    const doc = page.getByTestId('policy-update-rewards')
    check('it links Rewards Rules with the version required', (await doc.innerText()).includes(`Rewards Rules, version ${CURRENT.rewards}`), await doc.innerText())
    const v = await axe(page)
    check('the update has no WCAG 2.2 AA violations', v.length === 0, v.join(', '))
    await page.getByRole('button', { name: 'Accept and continue' }).click()
    await page.getByText('Please confirm that you have read and agree to the updated documents.').waitFor()
    check('without the tick, nothing is accepted', sql(`select count(*) from ops.policy_acceptances where user_id = '${m}' and source = 'in_app'`) === '0')
    await page.getByLabel(/I have read and agree to the updated Rewards Rules/).check()
    await page.getByRole('button', { name: 'Accept and continue' }).click()
    await page.getByRole('heading', { name: 'Home' }).waitFor()
    check('after accepting, the app opens', true)

    // 3. What the server recorded.
    check('the server recorded the version shown, as the member\'s own in-app acceptance',
      sql(`select string_agg(version || ' ' || source || ' ' || wording_version, ',' order by version) from ops.policy_acceptances where user_id = '${m}' and document = 'rewards'`)
        === [`${EARLIER} registration policies-v1`, `${CURRENT.rewards} in_app reaccept-v1`].sort().join(','),
      sql(`select string_agg(version || ' ' || source, ',') from ops.policy_acceptances where user_id = '${m}' and document = 'rewards'`))
    check('the earlier points are unchanged', ledger() === before, ledger())

    // 4. It doesn't come back; access and earning resume.
    await page.reload()
    await page.getByRole('heading', { name: 'Home' }).waitFor()
    check('after a reload the update is not shown again', (await page.getByTestId('policy-update').count()) === 0)
    await ctx.close()
    const ctx2 = await browser.newContext({ viewport: { width: 390, height: 800 } })
    const page2 = await ctx2.newPage()
    await signIn(page2, email)
    await page2.getByRole('heading', { name: 'Home' }).waitFor()
    check('signing in again goes straight to Home', (await page2.getByTestId('policy-update').count()) === 0)

    // 5. Another version becomes required while the app is open (one the app keeps a copy of).
    // Home can still be loading. If its last request sees the new requirement,
    // the modal correctly blocks the Discover click. Change the local fixture
    // after navigation, before forwarding the first real RPC from Discover.
    let changed = false
    await page2.route('**/rest/v1/rpc/**', async (route) => {
      if (!changed && route.request().method() === 'POST' && new URL(page2.url()).pathname === '/app/discover') {
        changed = true
        requireVersions(KEPT, 'policy journey: a version required while the app is open')
      }
      await route.continue()
    })
    await page2.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Discover' }).click()
    const layer = page2.getByRole('dialog', { name: 'Updated Splitpost policies' })
    await layer.waitFor()
    check('the requirement changed on a Discover request', changed)
    check('with the app open, the next refusal brings up the update', (await layer.innerText()).includes(`Rewards Rules, version ${KEPT}`), (await layer.innerText()).slice(0, 200))
    const v2 = await axe(page2)
    check('the update over the open app has no WCAG 2.2 AA violations', v2.length === 0, v2.join(', '))
    await layer.getByLabel(/I have read and agree to the updated Rewards Rules/).check()
    await layer.getByRole('button', { name: 'Accept and continue' }).click()
    await layer.waitFor({ state: 'detached' })
    check('accepting it goes on where the member was, without signing in again', new URL(page2.url()).pathname === '/app/discover', page2.url())
    await page2.getByText('Please accept the updated Splitpost terms and policies to continue.').waitFor({ state: 'detached' })
    check('and the server recorded that version', sql(`select count(*) from ops.policy_acceptances where user_id = '${m}' and document = 'rewards' and version = '${KEPT}' and source = 'in_app'`) === '1')
    await ctx2.close()
    const feed2 = await rpc(token, 'app_feed', { p_before: null, p_limit: 5 })
    check('after acceptance, member functions work again', feed2.status === 200, String(feed2.status))
    sql(`select sim.award('${m}', 'repost', 'pra:${RUN}:after', '${creator}', '${post2}')`)
    check('after acceptance, contributions earn again', sql(`select count(*) from sim.points_ledger where member_id = '${m}' and source_key = 'pra:${RUN}:after'`) === '1')
  } catch (e) {
    failures++
    console.log(`FAIL  policy re-acceptance journey stopped: ${e && e.message}`)
  } finally {
    // Leave no requirement behind for the journeys after this one.
    try {
      sql(`select ops.set_policy_requirements('policy-journey', null, null, null, null, 'policy journey: done')`)
    } catch (e) {
      failures++
      console.log(`FAIL  could not clear the requirements: ${e && e.message}`)
    }
    await browser.close()
  }
  console.log(`Policy re-acceptance journey: ${failures === 0 ? 'all passed' : `${failures} failed`}`)
  process.exit(failures === 0 ? 0 : 1)
})()
