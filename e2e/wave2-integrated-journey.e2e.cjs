// SP-MVP-EXT-001 Wave 2 integrated acceptance (20270117000000) in a real browser against a LOCAL Supabase with real
// Auth and real email (Mailpit), with the production security headers. The switches are set the way the founder
// sets them for staging acceptance: reading_sessions on, loyalty-eb2 in force, clique_loyalty on (its trigger
// records the legacy handover, so the rewards consolidation acts), rewards resumed, focus_areas, member_preferences,
// creator_profiles and goal_discover on with tx-0.2 active; AI classification, the unified economy, advertising and
// paid AI off. Screen and database are checked at every step:
//
//  1. Registration through invitation links: creator C (Create and share: subjects and kinds of posts) and member M
//     (interests and a private life area). Suggestions only; nothing is preselected or restricted.
//  2. C publishes in the composer with subject, up to 2 topics and a purpose (all 22 subjects offered, her own
//     choice suggested first, any other allowed) and an uncategorised post; creator D an entertainment post (Comedy).
//  3. Discover For you (goal_discover) ranks C's posts by M's interests; each explanation names one of the post's
//     own labels and never M's private life area; the uncategorised post is not in For you but reaches M on Home
//     once she follows; changing M's interests changes the ranking; M discovers and follows C.
//  4. M joins C's Clique; reading a new post earns 4 Connection Points with the toast; one total, no levels.
//  5. R joins through M's referral link and is approved by the founder: one 10-point award, its kind decided by the
//     link (qualified, even though R's first follow is M). An own audience joiner earns 10 outside the fan pool.
//  6. The Connection Score counts the loyalty points; My Split: simulated earnings, no Locked/Unlocked, no supporter
//     goals, no levels.
//  7. Simulated settlement of a past month this journey controls (backdated on this local database only): the
//     founder records content ad revenue for C and closes the month; exact pool and allocations; points after the
//     cutoff and a hold released after it are left for the next period; own audience points never take part; one
//     settlement entry per award; balance and score unchanged; My Split shows the simulated earnings; closing again
//     is refused.
//  No CSP violations or console errors on any screen. At the end the database is put back as
//  loyalty-reading-journey.e2e.cjs does (switches as they were, legacy awards restored, the fallback in force).
//  Run by scripts/e2e/auth-journey.sh (last).
'use strict'
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { openPhotos, closePhotos, attachPhoto } = require('./lib/visual-post.cjs')
const J = require('./lib/stakeholder.cjs').journey('Wave 2 integrated journey', 'Wave2-Integrated-Journey-42-pass')
let photosOpened = false
const { APP, API, RUN, flat, sleep, check, step, sql, sqlEventually, person, emailLink, founderAccount, idOf } = J

const SHOTS = process.env.SHOTS_DIR || ''
const SERVICE = process.env.SERVICE_ROLE_KEY
const PUB = process.env.PUBLISHABLE_KEY
const adminHeaders = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' }
const ACTOR = 'wave2-integrated-journey'
const SWITCHES = ['reading_sessions', 'clique_loyalty', 'goal_discover', 'focus_areas', 'member_preferences', 'creator_profiles',
  'content_classification', 'classification_outcomes', 'classification_real_provider', 'label_proposals', 'ads']
const ON = ['focus_areas', 'member_preferences', 'creator_profiles', 'goal_discover']
async function until(fn, ms = 20000) {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn()
    if (v || Date.now() > end) return v
    await sleep(500)
  }
}
const tokenOf = (page) =>
  page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => /^sb-.*-auth-token$/.test(x))
    return k ? JSON.parse(localStorage.getItem(k)).access_token : null
  })
async function rpc(token, fn, args = {}) {
  const r = await fetch(`${API}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: PUB, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  })
  const text = await r.text()
  return { status: r.status, body: text ? JSON.parse(text) : null, text }
}
const setSwitch = (f, on) =>
  sql(`update ops.feature_switches set enabled = ${on}, updated_at = now(), updated_by = '${ACTOR}' where feature = '${f}'`)

// Register through a link, confirm the email, and name the account. Onboarding correction: after the four welcome
// screens (walked by e2e/lib/welcome-screens.cjs) and the name, first run asks what brings you, interests, what matters
// right now (optional) and, after Create and share, what you share; each saved with the call Settings uses.
async function register(page, url, email, username, displayName) {
  await page.goto(url)
  await page.getByTestId('register-form').waitFor()
  await page.getByLabel('Email address', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(J.PASSWORD)
  await page.getByLabel('Your name', { exact: true }).fill('New Member')
  await page.getByLabel('I confirm that I am at least 18 years old and have reached the age of majority where I live.').check()
  await page.getByLabel(/I have read and agree to the Terms of Service/).check()
  await page.getByRole('button', { name: 'Create account' }).click()
  await page.getByTestId('register-sent').waitFor()
  const { href } = await emailLink(email, 'email')
  await page.goto(href)
  await page.getByRole('heading', { name: 'Confirm your email' }).waitFor()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.waitForURL(`${APP}/app`)
  await page.getByText('Step 1: Your name').waitFor({ timeout: 15000 })
  check('the welcome screens come before the name, once', (await page.getByTestId('welcome-screens').count()) === 0)
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Display name').fill(displayName)
  await page.getByRole('button', { name: 'Continue' }).click()
}
// The rest of first run, then Discover. `intents`: what brings you (at least one). `topics`: interests (none: Skip).
// `matters`: [life area, choice] pairs (none: Skip). `creator`: { kinds, background } after Create and share.
async function firstRun(page, { intents, topics = [], matters = [], creator = null }) {
  const intention = page.getByTestId('first-run-intention')
  await intention.getByRole('heading', { name: 'What brings you to Splitpost?' }).waitFor({ timeout: 15000 })
  for (const i of intents) await intention.getByRole('button', { name: i, exact: true }).click()
  await intention.getByRole('button', { name: 'Continue', exact: true }).click()
  const box = page.getByTestId('first-run-interests')
  await box.waitFor({ timeout: 15000 })
  for (const t of topics) await box.getByRole('button', { name: t, exact: true }).click()
  if (topics.length) await box.getByRole('button', { name: 'Continue', exact: true }).click()
  else await box.getByRole('button', { name: 'Skip for now' }).first().click()
  const matter = page.getByTestId('first-run-aspirations')
  await matter.getByTestId('aspirations-picker').waitFor({ timeout: 15000 })
  for (const [group, choice] of matters) await matter.locator(`fieldset[data-group="${group}"]`).getByRole('button', { name: choice, exact: true }).click()
  await matter.getByRole('button', { name: matters.length ? 'Continue' : 'Skip for now', exact: true }).click()
  if (creator) {
    const share = page.getByTestId('first-run-creator')
    await share.getByTestId('creator-kinds').waitFor({ timeout: 15000 })
    for (const k of creator.kinds) await share.getByTestId('creator-kinds').getByRole('button', { name: k, exact: true }).click()
    for (const b of creator.background ?? []) await share.getByTestId('creator-background').getByRole('button', { name: b, exact: true }).click()
    await share.getByRole('button', { name: 'Continue', exact: true }).click()
  }
  await page.getByRole('heading', { name: 'Discover', level: 1 }).waitFor({ timeout: 15000 })
  check('first run lands on Discover', page.url() === `${APP}/app/discover`, page.url())
}
const goHome = async (page) => {
  await page.goto(`${APP}/app`)
  await page.getByRole('heading', { name: 'Home' }).waitFor({ timeout: 15000 })
}
async function signIn(page, email) {
  await page.goto(`${APP}/sign-in?next=%2Fapp`)
  await page.getByLabel('Email address', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(J.PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${APP}/app`)
  await page.getByRole('heading', { name: 'Home' }).waitFor({ timeout: 15000 })
}
// Active use of the page: small scrolls and moves, as a member reading does.
async function beActive(page, seconds) {
  for (let i = 0; i < seconds * 2; i++) {
    await page.mouse.move(120 + (i % 5), 400)
    await page.mouse.wheel(0, i % 2 ? 1 : -1)
    await sleep(500)
  }
}
const award = (m, post) =>
  sql(`select coalesce(outcome || ':' || coalesce(reason, '-') || ':' || base_points || '+' || bonus_points || ':' || config_version, '') from sim.loyalty_awards where member_id = '${m}' and post_id = '${post}'`)
const awardEventually = (m, post) => until(async () => award(m, post) || null, 20000).then((v) => v || '')

let cur = null // the page in use, for a screenshot when something stops
let state = null

async function body(browser) {
  const email = (k) => `w2-${k}-${RUN}@example.test`
  const userC = `w2c${RUN}`
  const userM = `w2m${RUN}`
  const userR = `w2r${RUN}`
  // ---------------------------------------------------------------------------------------------------------------
  step('0. Switches as the founder sets them for staging acceptance')
  state = {
    switches: Object.fromEntries(sql(`select feature || '=' || enabled from ops.feature_switches where feature in (${SWITCHES.map((s) => `'${s}'`).join(',')})`).split('\n').map((x) => x.split('='))),
    registration: sql('select paused || \',\' || total_cap || \',\' || daily_cap || \',\' || per_referrer_daily_cap from ops.registration_settings'),
    rewardsPaused: sql('select paused from sim.reward_settings where id'),
    retiredBefore: sql('select sim.legacy_content_retired()') === 't',
    loyaltyConfig: sql('select config_version from sim.loyalty_settings where id'),
    emergencyOn: false,
    signalId: null,
  }
  // tx-0.2, loaded and activated by the founder's command, unless a version is already active.
  if (sql("select count(*) from taxonomy.versions where status = 'active'") === '0') {
    const load = execFileSync('node', [path.join(__dirname, '..', 'scripts', 'taxonomy', 'load.mjs'), '--sql', '--reason', ACTOR], { stdio: ['ignore', 'pipe', 'ignore'] }).toString()
    const v = execFileSync('psql', [process.env.DB_URL, '-v', 'ON_ERROR_STOP=1', '-qAt'], { input: load }).toString().trim().split('\n').pop()
    sql(`select taxonomy.activate_version(${Number(v)}, 'founder', '${ACTOR}')`)
  }
  check('tx-0.2 is the active taxonomy, with 22 subjects', sql("select release from taxonomy.versions where status = 'active'") === 'tx-0.2'
    && sql("select count(*) from taxonomy.nodes n join taxonomy.versions v on v.id = n.version_id and v.status = 'active' where n.kind = 'interest'") === '22')
  for (const f of ['content_classification', 'classification_outcomes', 'classification_real_provider', 'label_proposals', 'ads']) setSwitch(f, false)
  sql(`update sim.reward_settings set paused = false, unified_economy = false, updated_at = now(), updated_by = '${ACTOR}' where id`)
  for (const f of ON) setSwitch(f, true)
  setSwitch('reading_sessions', true)
  if (state.loyaltyConfig !== 'loyalty-eb2') sql(`select ops.set_loyalty_candidate_in_force('founder', '${ACTOR}', 'PUT loyalty-eb2 IN FORCE')`)
  setSwitch('clique_loyalty', true)
  sql(`select ops.set_registration_settings('${ACTOR}', 'journey: open', false, 200, 25, 5)`)
  check('staging settings: the four preference and Discover switches, reading_sessions and clique_loyalty on; loyalty-eb2 in force; the handover recorded; rewards resumed',
    sql(`select ops.feature_on('reading_sessions') and ops.feature_on('clique_loyalty') and ops.feature_on('goal_discover') and ops.feature_on('creator_profiles')
           and ops.feature_on('focus_areas') and ops.feature_on('member_preferences') and sim.legacy_content_retired()
           and (select config_version from sim.loyalty_settings) = 'loyalty-eb2' and not (select paused from sim.reward_settings where id)`) === 't')
  check('AI classification, paid AI, the unified economy and advertising are off',
    sql(`select not (ops.feature_on('content_classification') or ops.feature_on('classification_real_provider') or ops.feature_on('label_proposals')
           or ops.feature_on('classification_outcomes') or ops.feature_on('ads') or (select unified_economy from sim.reward_settings where id))`) === 't')

  // ---------------------------------------------------------------------------------------------------------------
  step('1. Registration: creator C and member M, with their preferences (suggestions, never limits)')
  const C = await person(browser)
  cur = C.page
  await register(C.page, `${APP}/register/${sql(`select ops.create_invitation_link('${ACTOR}', 'creator', 1)`)}`, email('c'), userC, 'Cora Wave')
  const c = idOf(email('c'))
  // What she shares is asked in first run, after Create and share; topics start from her interests.
  const offered = { n: 0 }
  await firstRun(C.page, { intents: ['Create and share'], topics: ['Food & cooking'], creator: { kinds: ['Teach and educate'], background: [] } })
  // What brings her, as Settings › Make Splitpost yours shows it (the private store is read only through her own calls).
  await C.page.goto(`${APP}/app/settings/discover`)
  const introC = C.page.getByTestId('yours-intro')
  await introC.getByRole('button', { name: 'Create and share' }).waitFor({ timeout: 15000 })
  check('C: what brings her is saved (Create and share, and nothing else)',
    (await introC.getByRole('button', { name: 'Create and share' }).getAttribute('aria-pressed')) === 'true'
      && (await introC.locator('button[aria-pressed="true"]').count()) === 1)
  // Every active subject is offered (Settings › What you share, where she can change it).
  await C.page.goto(`${APP}/app/settings/sharing`)
  await C.page.getByTestId('share-subjects-edit').click()
  const subjectsGroup = C.page.getByTestId('share-subjects').getByRole('group', { name: 'Topics' })
  const food = subjectsGroup.getByRole('button', { name: 'Food & cooking', exact: true })
  check('C: Food & cooking, chosen in first run, is ticked in Settings, and she can change it', (await food.getAttribute('aria-pressed')) === 'true')
  offered.n = await subjectsGroup.locator('button[aria-pressed]').count()
  // Registration offers the active subjects the member taxonomy read serves (the five proposed ones are for publishing).
  const active = Number(sql("select count(*) from taxonomy.nodes n join taxonomy.versions v on v.id = n.version_id and v.status = 'active' where n.kind = 'interest' and n.status = 'active'"))
  check(`C: every active subject (${active}) is offered to share, any can be chosen`, offered.n === active, String(offered.n))
  check('C: Teach and educate, chosen in first run, is ticked in Settings',
    (await C.page.getByTestId('share-kinds').getByRole('button', { name: /Teach and educate/ }).getAttribute('aria-pressed')) === 'true')
  await goHome(C.page)
  check('C: registered through the invitation, a creator', sql(`select cohort || '|' || status from ops.member_access where user_id = '${c}'`) === 'creator|active')
  check('C: her interests and creator choices are stored as she made them (food; subject Food & cooking; teach and educate)',
    sql(`select (select string_agg(topic, ',') from social.member_topics where user_id = '${c}') || '|' ||
                (select string_agg(node_id, ',' order by node_id) from social.creator_subjects where user_id = '${c}') || '|' ||
                (select string_agg(purpose_id, ',' order by purpose_id) from social.creator_purposes where user_id = '${c}')`) === 'food|int.food|pur.educate,pur.equip')

  const M = await person(browser)
  cur = M.page
  await register(M.page, `${APP}/register/${sql(`select ops.create_invitation_link('${ACTOR}', 'fan', 1)`)}`, email('m'), userM, 'Milo Wave')
  const m = idOf(email('m'))
  // What matters is asked in first run (optional); Right now stays in Settings › Make Splitpost yours.
  await firstRun(M.page, { intents: ['Learn and explore'], topics: ['Food & cooking'], matters: [['dim.career', 'Building skills for work']] })
  await M.page.goto(`${APP}/app/settings/discover`)
  await M.page.getByTestId('yours-matters-edit').waitFor({ timeout: 15000 })
  const introM = M.page.getByTestId('yours-intro')
  check('M: what brings her is saved (Learn and explore, and nothing else)',
    (await introM.getByRole('button', { name: 'Learn and explore' }).getAttribute('aria-pressed')) === 'true'
      && (await introM.locator('button[aria-pressed="true"]').count()) === 1)
  await M.page.getByTestId('yours-now-add').click()
  await M.page.getByTestId('yours-now').getByRole('group', { name: 'Right now' }).getByRole('button', { name: 'Building skills for work' }).click()
  await M.page.getByRole('button', { name: 'Remove Building skills for work from right now' }).waitFor({ timeout: 15000 })
  await goHome(M.page)
  check('M: registered through the invitation, a fan', sql(`select cohort || '|' || status from ops.member_access where user_id = '${m}'`) === 'fan|active')
  check('M: her interest (food) and her private life area (Building skills for work, right now) are stored',
    sql(`select (select string_agg(topic, ',') from social.member_topics where user_id = '${m}') || '|' ||
                (select string_agg(node_id || ':' || is_priority, ',') from discover.focus_selections('${m}'))`) === 'food|dom.career.skills:true')
  check('M: choosing interests followed no one', sql(`select count(*) from social.follows where follower_id = '${m}'`) === '0')

  // ---------------------------------------------------------------------------------------------------------------
  step('2. Creators publish with subject, topics and purpose (all 22 subjects offered)')
  cur = C.page
  const tag = (k) => `W2 ${k} ${RUN}`
  const bodies = {
    food: `${tag('food')}: a weeknight lemon pasta in twenty minutes, with the one trick that keeps the sauce silky.`,
    career: `${tag('career')}: how I prepare for a promotion conversation and lead a small team through a change.`,
    comedy: `${tag('comedy')}: my cat reviewed every kitchen gadget I own, one star each, no notes.`,
    plain: `${tag('plain')}: just saying hello to everyone here this morning.`,
  }
  // SP-UX-003 UX-03: the topic is chosen in the "Choose a topic" sheet; a tile chooses it and closes the sheet.
  const openTopics = async (picker) => {
    await picker.getByRole('button', { name: /^Choose a topic/ }).click()
    // The sheet is drawn at the top of the page (a portal), not inside the picker.
    return picker.page().getByRole('dialog', { name: 'Choose a topic' })
  }
  const chooseTopic = async (picker, name) =>
    (await openTopics(picker)).getByRole('region', { name: 'All topics' }).getByRole('button', { name, exact: true }).click()
  const addTag = async (picker, name) => {
    const tags = picker.getByRole('group', { name: 'Add tags (optional)' })
    if ((await tags.getByRole('button', { name: 'Add a tag' }).getAttribute('aria-expanded')) !== 'true') await tags.getByRole('button', { name: 'Add a tag' }).click()
    await picker.getByTestId('tag-options').getByRole('button', { name, exact: true }).click()
  }
  async function compose(body, pick, who = C, author = c) {
    // SP-PRODUCT-007 (visual first): each post has a photo; its caption is the body (closed again on exit).
    openPhotos(sql)
    photosOpened = true
    await who.page.goto(`${APP}/app/new`)
    await who.page.getByLabel('Write a post').fill(body)
    await attachPhoto(who.page)
    const picker = who.page.getByTestId('subject-picker')
    if (pick) await pick(picker)
    await who.page.getByRole('button', { name: 'Publish', exact: true }).click()
    await who.page.waitForURL(`${APP}/app`)
    return until(async () => sql(`select coalesce((select id::text from social.posts where author_id = '${author}' and body = '${body.replace(/'/g, "''")}'), '')`) || null, 15000)
  }
  // The career post: a subject she did not declare (suggestions never restrict), two topics and a purpose.
  const pCareer = await compose(bodies.career, async (picker) => {
    const sheet = await openTopics(picker)
    const yours = sheet.getByRole('region', { name: 'Your topics' }).getByRole('button')
    const first = flat(await yours.first().innerText())
    check('composer: her own topic is suggested first, never preselected', first === 'Food & cooking' && (await yours.first().getAttribute('aria-pressed')) === 'false', first)
    const all = await sheet.getByRole('region', { name: 'All topics' }).getByRole('button').allInnerTexts()
    check('composer: the topic sheet offers all 22 topics', all.length === 22, String(all.length))
    for (const s of ['Relationships & dating', 'Career & work', 'Personal growth', 'Community & giving back', 'Life moments & stories'])
      check(`composer: the topic ${s} can be chosen`, all.map(flat).includes(s))
    await sheet.getByRole('searchbox', { name: 'Search topics' }).fill('career')
    await sheet.getByRole('region', { name: 'All topics' }).getByRole('button', { name: 'Career & work', exact: true }).click()
    await addTag(picker, 'Career growth')
    await addTag(picker, 'Leadership')
    check('composer: a third tag cannot be added', (await picker.getByRole('group', { name: 'Add tags (optional)' }).getByRole('button', { name: 'Add a tag' }).count()) === 0)
    await picker.getByRole('group', { name: 'What are you sharing?' }).getByRole('button', { name: 'Equip', exact: true }).click()
  })
  const pFood = await compose(bodies.food, async (picker) => {
    await chooseTopic(picker, 'Food & cooking')
    await picker.getByRole('group', { name: 'What are you sharing?' }).getByRole('button', { name: 'Educate', exact: true }).click()
  })
  const pPlain = await compose(bodies.plain, null)
  // The entertainment post, by a second creator D (another creator, so For you's fair exposure of two posts per
  // creator never decides between C's posts below).
  const emailD = email('d')
  const d = await J.createMember(emailD, `w2d${RUN}`, 'Dev Wave', 'creator')
  sql(`insert into social.profile_details (user_id, onboarded_at) values ('${d}', now()) on conflict (user_id) do nothing`)
  const D = await person(browser)
  cur = D.page
  await signIn(D.page, emailD)
  const pComedy = await compose(bodies.comedy, async (picker) => {
    await chooseTopic(picker, 'Comedy')
    await picker.getByRole('group', { name: 'What are you sharing?' }).getByRole('button', { name: 'Entertain', exact: true }).click()
  }, D, d)
  await D.ctx.close()
  cur = C.page
  check('all four posts are published', !!(pCareer && pFood && pComedy && pPlain))
  const labels = (p) => sql(`select coalesce(string_agg(facet || ':' || node_id || ':' || coalesce(role, '-'), ',' order by facet, role, node_id), '') from intel.post_labels where post_id = '${p}' and source = 'creator' and review_state = 'accepted'`)
  const topicOf = (p) => sql(`select coalesce(topic, '') from social.posts where id = '${p}'`)
  check('career post: subject Career & work, two topics, purpose Equip, no legacy topic (it has none)',
    labels(pCareer) === 'interest:int.career:primary,purpose:pur.equip:primary,topic:top.career_growth:primary,topic:top.leadership:secondary' && topicOf(pCareer) === '', `${labels(pCareer)} | ${topicOf(pCareer)}`)
  check('food post: subject Food & cooking, purpose Educate, the legacy topic food set first',
    labels(pFood) === 'interest:int.food:primary,purpose:pur.educate:primary' && topicOf(pFood) === 'food', `${labels(pFood)} | ${topicOf(pFood)}`)
  check('entertainment post: subject Comedy, purpose Entertain, legacy topic comedy',
    labels(pComedy) === 'interest:int.comedy:primary,purpose:pur.entertain:primary' && topicOf(pComedy) === 'comedy', `${labels(pComedy)} | ${topicOf(pComedy)}`)
  check('the uncategorised post has no topic and no label', labels(pPlain) === '' && topicOf(pPlain) === '')
  check('each label change is recorded once, ids only (C 2 events, D 1)', sql(`select count(*) from intel.creator_label_events where author_id = '${c}'`) === '2'
    && sql(`select count(*) from intel.creator_label_events where author_id = '${d}'`) === '1')
  check('no AI classification ran (no job, no AI label)', sql(`select count(*) from intel.classification_jobs j where j.post_id in ('${pCareer}','${pFood}','${pComedy}','${pPlain}')`) === '0'
    && sql(`select count(*) from intel.post_labels where post_id in ('${pCareer}','${pFood}','${pComedy}','${pPlain}') and source <> 'creator'`) === '0')
  await C.page.goto(`${APP}/app/post/${pCareer}`)
  await C.page.getByTestId('post').first().waitFor()
  // Labels are shown back only to the author, in the editor (app_post_creator_labels).
  await C.page.getByRole('button', { name: 'More options for your post' }).first().click()
  await C.page.getByRole('button', { name: 'Edit post' }).click()
  const editor = C.page.getByTestId('post-editor').getByTestId('subject-picker')
  await editor.waitFor()
  const pressed = async (name) => (await editor.getByRole('button', { name, exact: true }).getAttribute('aria-pressed').catch(() => null)) === 'true'
  const tagged = async (name) => (await editor.getByTestId('tag-chip').filter({ hasText: name }).count()) === 1
  await until(async () => (await tagged('Leadership')) || null, 10000)
  check('the author sees her labels back in the editor: Career & work, Career growth, Leadership, Equip',
    (await editor.getByRole('button', { name: 'Choose a topic, Career & work chosen' }).count()) === 1 && (await tagged('Career growth')) && (await tagged('Leadership')) && (await pressed('Equip')))

  // ---------------------------------------------------------------------------------------------------------------
  step('3. Discover For you ranks by M\'s interests, explains accurately and privately; M follows C')
  cur = M.page
  const tM = await tokenOf(M.page)
  const own = { // each post's own labels: what an accurate explanation may name
    [pCareer]: ['Career & work', 'Career growth', 'Leadership'],
    [pFood]: ['Food & cooking'],
    [pComedy]: ['Comedy'],
  }
  const privateLabels = ['Work and business', ...sql(`select coalesce(string_agg(label || '|' || coalesce(member_label, label), '|'), '') from taxonomy.nodes n join taxonomy.versions v on v.id = n.version_id and v.status = 'active'
      where n.kind = 'focus_area' and (n.parent_id = 'dom.career.skills' or n.id = 'dom.career.skills')`).split('|').filter(Boolean)]
    .filter((l) => !Object.values(own).flat().includes(l))
  const feed = async () => (await rpc(tM, 'app_discover_for_you', { p_limit: 50 })).body
  const itemOf = (f, p) => (f?.items || []).find((x) => x.id === p)
  const accurate = (x, p) => {
    const e = x?.explanation || {}
    if (e.kind === 'interest' && e.label === null) return e.text === 'Picked for what matters to you'
    return own[p].includes(e.label) && [`Because you're into ${e.label}`, `New creator in ${e.label}`, `Something new: ${e.label}`].includes(e.text)
  }
  const f1 = await feed()
  check('For you is ranked (goal_discover on, M has declared interests)', f1?.available === true && f1?.mode === 'ranked', JSON.stringify(f1).slice(0, 120))
  const iFood = itemOf(f1, pFood), iCareer = itemOf(f1, pCareer), iComedy = itemOf(f1, pComedy)
  check('food post: relevant (tier 1) through M\'s declared interest', iFood?.tier === 1 && (iFood?.signals || []).includes('declared_interest'), JSON.stringify(iFood?.explanation))
  check('career post (a creator subject, no legacy topic): relevant through M\'s life area', iCareer?.tier === 1 && (iCareer?.signals || []).some((s) => /dimension|aspiration|capability/.test(s)), JSON.stringify(iCareer && { s: iCareer.signals, e: iCareer.explanation }))
  // Fair creator exposure (dr-0.1 max_per_creator 2): at most two of C's posts; the relevant ones take them.
  check('comedy post: not in M\'s interests, so not relevant (exploration at most)', !iComedy || iComedy.tier === 2, JSON.stringify(iComedy && { t: iComedy.tier, e: iComedy.explanation }))
  check('fair exposure: at most two posts of one creator in For you', (f1.items || []).every((x) => f1.items.filter((y) => y.author_id === x.author_id).length <= 2))
  const present = (f) => [pFood, pCareer, pComedy].filter((p) => itemOf(f, p))
  check('each explanation names one of the post\'s own labels', present(f1).every((p) => accurate(itemOf(f1, p), p)), present(f1).map((p) => itemOf(f1, p)?.explanation?.text).join(' / '))
  const leaks = (f) => (f?.items || []).filter((x) => privateLabels.some((l) => String(x.explanation?.text || '').includes(l) || String(x.reason || '').includes(l)))
  check('no explanation exposes M\'s private life area', leaks(f1).length === 0, leaks(f1).map((x) => x.explanation.text).join(' / '))
  check('the uncategorised post is eligible, but only as exploration, never as an interest match (SP-UX-003 D7)', !itemOf(f1, pPlain) || itemOf(f1, pPlain).tier === 2, JSON.stringify(itemOf(f1, pPlain) && { t: itemOf(f1, pPlain).tier, e: itemOf(f1, pPlain).explanation }))
  check('no score is sent to the app', (f1.items || []).every((x) => !('score' in x)))
  await M.page.goto(`${APP}/app/discover`)
  const fy = M.page.locator('[data-testid="for-you"][data-version="ranked"]')
  await fy.waitFor({ timeout: 15000 })
  // data-mode is empty until the feed has loaded: wait for the loaded mode, then check it (a race seen in CI on PR 317).
  await M.page.locator('[data-testid="for-you"][data-version="ranked"]:not([data-mode=""])').waitFor({ timeout: 15000 }).catch(() => {})
  check('Discover shows the ranked For you', (await fy.getAttribute('data-mode')) === 'ranked')
  // SP-UX-003 UX-08: For you is a feed of post cards; each card carries the server's reason.
  const tile = (p) => M.page.locator('[data-testid="discover-post"]').filter({ has: M.page.locator(`a[href="/app/post/${p}"]`) })
  await tile(pFood).waitFor({ timeout: 15000 })
  for (const [p, name] of [[pFood, 'food'], [pCareer, 'career'], [pComedy, 'comedy']].filter(([p]) => itemOf(f1, p))) {
    const reason = await tile(p).getAttribute('data-reason').catch(() => null)
    check(`on screen: the ${name} tile carries the server's explanation`, reason === itemOf(f1, p)?.explanation?.text, String(reason))
  }
  check('on screen: the uncategorised post is a card only when the server sent it (exploration)', ((await tile(pPlain).count()) > 0) === !!itemOf(f1, pPlain))
  const shownReasons = await M.page.locator('[data-testid="discover-post"]').evaluateAll((ts) => ts.map((t) => t.getAttribute('data-reason') || ''))
  check('on screen: no tile names M\'s private life area', !shownReasons.some((r) => privateLabels.some((l) => r.includes(l))))
  check('on screen: For you says it never uses likes, views or points', /never from likes, views or points/.test(await M.page.getByTestId('for-you-choices').innerText()))

  // M changes her interests: Comedy in, Food & cooking out.
  await M.page.goto(`${APP}/app/settings/discover`)
  await M.page.getByTestId('yours-matters-edit').click()
  const ev = M.page.locator('fieldset[data-group="everyday"]')
  await ev.getByRole('button', { name: 'Food & cooking', exact: true }).click()
  await ev.getByRole('button', { name: 'Comedy', exact: true }).click()
  await M.page.getByTestId('yours-matters-save').click()
  check('M\'s interests are now comedy (food removed), saved', await sqlEventually(`select coalesce(string_agg(topic, ','), '') from social.member_topics where user_id = '${m}'`, 'comedy') === 'comedy')
  const f2 = await feed()
  check('after the change: the comedy post is relevant through her new interest', itemOf(f2, pComedy)?.tier === 1 && (itemOf(f2, pComedy)?.signals || []).includes('declared_interest'), JSON.stringify(itemOf(f2, pComedy)?.explanation))
  check('after the change: the food post is no longer relevant', !itemOf(f2, pFood) || itemOf(f2, pFood).tier === 2, JSON.stringify(itemOf(f2, pFood) && { t: itemOf(f2, pFood).tier, e: itemOf(f2, pFood).explanation }))
  check('after the change: the career post stays relevant (her life area did not change)', itemOf(f2, pCareer)?.tier === 1)
  check('after the change: explanations still accurate and private', present(f2).every((p) => accurate(itemOf(f2, p), p)) && leaks(f2).length === 0, present(f2).map((p) => itemOf(f2, p)?.explanation?.text).join(' / '))
  await M.page.goto(`${APP}/app/discover`)
  await tile(pComedy).waitFor({ timeout: 15000 })
  check('on screen: the comedy tile now says why, from her new interest', (await tile(pComedy).getAttribute('data-reason')) === itemOf(f2, pComedy)?.explanation?.text, await tile(pComedy).getAttribute('data-reason'))

  // M discovers C through the career post and follows her.
  await tile(pCareer).locator(`a[href="/app/post/${pCareer}"]`).first().click()
  await M.page.waitForURL(`${APP}/app/post/${pCareer}`)
  await M.page.locator(`a[href="/app/u/${userC}"]`).first().click()
  await M.page.waitForURL(`${APP}/app/u/${userC}`)
  await M.page.getByRole('button', { name: /^Follow/ }).first().click()
  check('M follows C, by her own choice', await sqlEventually(`select count(*) from social.follows where follower_id = '${m}' and creator_id = '${c}'`, '1') === '1')
  const f3 = await feed()
  check('once followed, C\'s posts leave For you (it shows people she does not follow yet); D\'s stays', ![pFood, pCareer].some((p) => itemOf(f3, p)) && !!itemOf(f3, pComedy))
  await M.page.goto(`${APP}/app`)
  const plainCard = M.page.locator('[data-testid="post"]', { hasText: tag('plain') }).first()
  check('the uncategorised post reaches M on Home once she follows C', await plainCard.waitFor({ timeout: 15000 }).then(() => true, () => false))

  // ---------------------------------------------------------------------------------------------------------------
  step('4. M joins C\'s Clique; a qualified read of a new post earns 4 Connection Points')
  await M.page.goto(`${APP}/app/u/${userC}`)
  await M.page.getByRole('button', { name: 'Join Clique (Cora Wave)' }).click()
  await M.page.getByRole('button', { name: 'In your Clique (Cora Wave, tap to remove)' }).waitFor()
  check('M is in C\'s Clique', sql(`select count(*) from social.clique_members where fan_id = '${m}' and creator_id = '${c}' and removed_at is null`) === '1')
  const tC = await tokenOf(C.page)
  const words = (k) => `W2 read ${k} ${RUN} ` + Array.from({ length: 20 }, (_, i) => `word${i}`).join(' ')
  const publish = async (k) => {
    const r = await rpc(tC, 'app_create_post', { p_body: words(k) })
    if (r.status !== 200) throw new Error(`C could not publish (${r.status}) ${r.text.slice(0, 100)}`)
    return r.body
  }
  const r1 = await publish('home')
  const bal = async () => (await rpc(tM, 'app_points_balance')).body
  const b0 = await bal()
  check('the one balance starts at 0', Number(b0?.balance) === 0 && Number(b0?.lifetime) === 0, JSON.stringify(b0).slice(0, 200))
  await M.page.goto(`${APP}/app`)
  const chip = M.page.locator('[data-testid="score-chip"][data-loyalty="true"]')
  await chip.waitFor({ timeout: 15000 })
  const card = M.page.locator('[data-testid="post"]', { hasText: `W2 read home ${RUN}` }).first()
  await card.waitFor({ timeout: 15000 })
  await card.scrollIntoViewIfNeeded()
  // SP-PRODUCT-007 (visual first): C's earlier posts now carry photos, and a photo card shows more of itself on screen
  // than this short text post, so the reading tracker's leader (the most of its height in view) would be a photo. M
  // reads this one with focus on it (the tracker's own rule: its page, then focus, then the most in view).
  await card.locator('a[href], button').first().focus()
  await beActive(M.page, 10)
  const a1 = await awardEventually(m, r1)
  check('Home: the read qualified and the award was issued, base 4, loyalty-eb2', a1 === 'issued:-:4+0:loyalty-eb2', a1 || 'no award')
  check('Home: the loyalty ledger holds 4 for the post', sql(`select coalesce(sum(points), 0) from sim.loyalty_ledger where member_id = '${m}' and post_id = '${r1}'`) === '4')
  check('Home: the "+4 Connection Points" feedback appears', await M.page.getByText('+4 Connection Points').first().waitFor({ timeout: 8000 }).then(() => true, () => false))
  const v4 = await until(async () => ((await M.page.locator('[data-testid="loyalty-balance"]').getAttribute('data-value').catch(() => null)) === '4' ? '4' : null), 8000)
  check('Home: the chip shows the server balance (4) without a reload', v4 === '4', String(v4))
  check('Home: one Connection Points figure, no level', (await M.page.locator('[data-testid="score-chip"]').count()) === 1 && !/\bLevel\b/.test(await chip.innerText()), await chip.innerText())
  const b1 = await bal()
  check('the balance and the lifetime total are 4', Number(b1?.balance) === 4 && Number(b1?.lifetime) === 4, JSON.stringify(b1).slice(0, 200))
  const r2 = await publish('page')
  await M.page.goto(`${APP}/app/post/${r2}`)
  await M.page.locator('[data-testid="post"]', { hasText: `W2 read page ${RUN}` }).first().waitFor({ timeout: 15000 })
  await beActive(M.page, 9)
  const a2 = await awardEventually(m, r2)
  check('post page: a second qualified read, base 4', a2 === 'issued:-:4+0:loyalty-eb2', a2 || 'no award')
  check('a like and a save earn nothing after the handover', await (async () => {
    const before = sql(`select count(*) from sim.points_ledger where member_id = '${m}'`)
    await rpc(tM, 'app_like', { p_post: r1 })
    await rpc(tM, 'app_save', { p_post: r1 })
    return sql(`select count(*) from sim.points_ledger where member_id = '${m}'`) === before
  })())

  // ---------------------------------------------------------------------------------------------------------------
  step('5. Referrals: R joins through M\'s link and is approved; an own audience joiner')
  await M.page.goto(`${APP}/app/split#invite`)
  const refLink = await M.page.getByTestId('referral-link').innerText()
  const refCode = (refLink.match(/\/register\/([0-9a-f]{16})$/) || [])[1]
  check('My Split shows M\'s personal referral link', !!refCode, refLink)
  const rule = flat(await M.page.getByTestId('referral-rule').innerText().catch(() => ''))
  check('the referral rule: 10 Connection Points per qualified referral, no daily limit, each person once', /earns 10 Connection Points, with no daily limit/.test(rule) && /counts once/.test(rule), rule)
  const R = await person(browser)
  cur = R.page
  await register(R.page, refLink, email('r'), userR, 'Remi Wave')
  const r = idOf(email('r'))
  await firstRun(R.page, { intents: ['Connect with people'] })
  await goHome(R.page)
  check('R is attributed to M through her referral link (no creator on the link)', sql(`select kind || '|' || referrer_id || '|' || coalesce(creator_id::text, 'none') from ops.registrations where user_id = '${r}'`) === `referral|${m}|none`)
  check('joining alone earns M nothing', sql(`select count(*) from sim.points_ledger where member_id = '${m}' and action like '%referral%'`) === '0')
  // R's own first follow is M herself: before the consolidation that made it an own audience referral; now the link decides.
  await R.page.goto(`${APP}/app/u/${userM}`)
  await R.page.getByRole('button', { name: /^Follow/ }).first().click()
  const refRow = `select coalesce(string_agg(action || ':' || points || ':' || redeemable || ':' || status, ','), '') from sim.points_ledger where member_id = '${m}' and source_key = 'referral:${r}'`
  check('R\'s first follow qualifies one award: qualified_referral, 10, reward-eligible, waiting for review',
    await sqlEventually(refRow, 'qualified_referral:10:true:pending_review') === 'qualified_referral:10:true:pending_review', sql(refRow))
  // R also follows C, joins her Clique and reads a new post (her points share the month's pool below).
  await R.page.goto(`${APP}/app/u/${userC}`)
  await R.page.getByRole('button', { name: /^Follow/ }).first().click()
  await R.page.getByRole('button', { name: 'Join Clique (Cora Wave)' }).click()
  await R.page.getByRole('button', { name: 'In your Clique (Cora Wave, tap to remove)' }).waitFor()
  check('still one referral award for R, after a second follow', sql(`select count(*) from sim.points_ledger where source_key = 'referral:${r}'`) === '1')
  const rR = await publish('remi')
  await R.page.goto(`${APP}/app/post/${rR}`)
  await R.page.locator('[data-testid="post"]', { hasText: `W2 read remi ${RUN}` }).first().waitFor({ timeout: 15000 })
  await beActive(R.page, 9)
  const aR = await awardEventually(r, rR)
  check('R: a qualified read of C\'s post, base 4', aR === 'issued:-:4+0:loyalty-eb2', aR || 'no award')
  await R.ctx.close()

  // The founder approves the referral.
  const F = await person(browser)
  cur = F.page
  const f = await founderAccount()
  await signIn(F.page, f.email)
  await F.page.goto(`${APP}/app/split/review`)
  const queue = F.page.getByTestId('referral-queue')
  await queue.waitFor({ timeout: 15000 })
  check('the referral waits in the founder queue', flat(await queue.innerText()).includes(`@${userM} referred @${userR}`), flat(await queue.innerText()).slice(0, 200))
  await queue.getByRole('button', { name: `Approve referral by ${userM}` }).click()
  check('approved: M\'s referral award is approved, still one award of 10',
    await sqlEventually(`select sim.award_state(id) || ':' || points from sim.points_ledger where source_key = 'referral:${r}' and reverses is null`, 'approved:10') === 'approved:10')
  const fToken = await tokenOf(F.page)

  // An own audience joiner: O registered through M's own audience link (a referral link for M's own profile,
  // recorded as the registration does) and followed someone: 10 points, balance and score only, never the pool.
  const emailO = email('o')
  const o = (await (await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ email: emailO, password: J.PASSWORD, email_confirm: true }) })).json()).id
  sql(`select ops.grant_member_access('${o}', 'fan', '${ACTOR}')`)
  sql(`update public.profiles set username = 'w2o${RUN}', display_name = 'Ola Wave' where id = '${o}'`)
  sql(`insert into ops.registrations (user_id, kind, referrer_id, creator_id, cohort, account_created_at) values ('${o}', 'referral', '${m}', '${m}', 'fan', now())`)
  const tO = await J.tokenFor(emailO)
  const fo = await rpc(tO, 'app_follow', { p_creator: c })
  check('the own audience joiner makes her own first follow', fo.status === 200 || fo.status === 204, fo.text.slice(0, 120))
  const ownRow = `select coalesce(string_agg(action || ':' || points || ':' || redeemable || ':' || status, ','), '') from sim.points_ledger where source_key = 'referral:${o}'`
  check('own audience referral: one award of 10, not reward-eligible, recognized (no review)', sql(ownRow) === 'own_audience_referral:10:false:recognized', sql(ownRow))

  // ---------------------------------------------------------------------------------------------------------------
  step('6. The Connection Score counts the loyalty points; My Split, consolidated')
  const score = Number(sql(`select sim.connection_score('${m}')`))
  check('the Connection Score is 28: loyalty 8 + qualified referral 10 + own audience 10', score === 28, String(score))
  check('the loyalty points are in the score (sim.loyalty_confirmed_points 8)', sql(`select sim.loyalty_confirmed_points('${m}')`) === '8')
  const b6 = await bal()
  check('app_points_balance: lifetime is the score; supporter qualification retired', Number(b6?.lifetime) === 28 && b6?.supporter_qualification === 'retired', JSON.stringify(b6).slice(0, 240))
  const feats = (await rpc(tM, 'app_features')).body
  check('app_features: rewards_consolidated on', feats?.rewards_consolidated === true && feats?.legacy_content_retired === true)
  await M.page.goto(`${APP}/app/split`)
  const hero = M.page.locator('[data-testid="split-points-hero"][data-loyalty="true"]')
  await hero.waitFor({ timeout: 15000 })
  const heroTotal = hero.getByTestId('split-connection-total')
  const shown = await until(async () => ((await heroTotal.getAttribute('data-value')) === '28' ? '28' : null), 10000)
  check('My Split: one Connection Points total, the lifetime 28', shown === '28' && (await M.page.getByTestId('split-connection-total').count()) === 1, String(await heroTotal.getAttribute('data-value')))
  check('My Split: simulated earnings shown ($0.00 before any close)', /\$0\.00/.test(await hero.getByTestId('split-hero-simulated').innerText().catch(() => '')))
  check('My Split: what counts toward this month\'s simulated pool is shown', (await hero.getByTestId('split-hero-period').count()) === 1)
  const main = await M.page.locator('main').innerText()
  const lockedShown = (t) => /\b(Locked|Unlocked)\b/.test(t.replace(/nothing is shown as Locked/g, ''))
  check('My Split: nothing shown as Locked or Unlocked (only the line saying so)', !lockedShown(main), (main.match(/.{0,80}\b(Locked|Unlocked)\b.{0,80}/) || [''])[0])
  check('My Split: no supporter goals and no levels', (await M.page.getByTestId('entitlement-consumer').count()) === 0 && (await M.page.getByTestId('split-more-journey').count()) === 0 && !/\bLevel \d/.test(main))
  check('My Split: the simulated disclosure is shown', /simulated/i.test(await M.page.getByTestId('split-disclosure').innerText()))

  // ---------------------------------------------------------------------------------------------------------------
  step('7. Simulated settlement of a month this journey controls (the cutoff, exact allocations)')
  // A past month no close has taken (local database only): its cutoff is 00:00 Toronto on the 1st of the next month.
  let month = '2001-01'
  while (sql(`select count(*) from sim.settlements where month = '${month}-01'`) !== '0') month = sql(`select to_char(date '${month}-01' - interval '1 month', 'YYYY-MM')`)
  const cutoff = sql(`select sim.settlement_cutoff('${month}-01')`)
  check('the cutoff is 00:00 America/Toronto on the 1st of the next month', sql(`select sim.settlement_cutoff('${month}-01') = ((date '${month}-01' + interval '1 month')::timestamp at time zone 'America/Toronto')`) === 't', cutoff)
  const before = `'${cutoff}'::timestamptz - interval '10 days'`
  const after = `'${cutoff}'::timestamptz + interval '5 days'`
  // An award after the cutoff (now), and one held at the cutoff and released after it.
  const r3 = await publish('after')
  await M.page.goto(`${APP}/app/post/${r3}`)
  await M.page.locator('[data-testid="post"]', { hasText: `W2 read after ${RUN}` }).first().waitFor({ timeout: 15000 })
  await beActive(M.page, 9)
  check('a third read, base 4 (after the cutoff)', (await awardEventually(m, r3)) === 'issued:-:4+0:loyalty-eb2')
  const r4 = await publish('held')
  const sig = await rpc(fToken, 'app_founder_loyalty_signal', { p_kind: 'other', p_member: null, p_creator: null, p_post: r4, p_note: `${ACTOR}: hold for review` })
  state.signalId = Number(sig.body) || null
  check('the founder records a review signal on the next post', sig.status === 200 && state.signalId > 0, sig.text.slice(0, 120))
  await M.page.goto(`${APP}/app/post/${r4}`)
  await M.page.locator('[data-testid="post"]', { hasText: `W2 read held ${RUN}` }).first().waitFor({ timeout: 15000 })
  await beActive(M.page, 9)
  check('the fourth read is held for review, base 4', (await awardEventually(m, r4)) === 'pending_review:pending_review:4+0:loyalty-eb2')
  // Time travel on this local database only: when each entry was confirmed.
  const entry = (who, post) => sql(`select id from sim.loyalty_ledger where member_id = '${who}' and post_id = '${post}' and reverses is null`)
  const e1 = entry(m, r1), e2 = entry(m, r2), e3 = entry(m, r3), e4 = entry(m, r4), eR = entry(r, rR)
  const refId = sql(`select id from sim.points_ledger where source_key = 'referral:${r}' and reverses is null`)
  const ownId = sql(`select id from sim.points_ledger where source_key = 'referral:${o}'`)
  sql(`begin; set local session_replication_role = replica;
       update sim.loyalty_ledger set created_at = ${before} where id in (${e1}, ${e2}, ${eR}, ${e4});
       update sim.loyalty_ledger set created_at = ${after} where id = ${e3};
       update sim.points_ledger set created_at = ${before} where id in (${refId}, ${ownId}) or reverses = ${refId};
       commit;`)
  // The founder releases the hold now, after the cutoff.
  const awardId = sql(`select id from sim.loyalty_awards where member_id = '${m}' and post_id = '${r4}'`)
  const rel = await rpc(fToken, 'app_founder_loyalty_resolve_hold', { p_award: Number(awardId), p_decision: 'release', p_reason: `${ACTOR}: reviewed, release` })
  check('the hold is released (after the cutoff)', rel.status === 200, rel.text.slice(0, 160))
  const clr = await rpc(fToken, 'app_founder_loyalty_resolve_signal', { p_signal: state.signalId, p_outcome: 'cleared', p_reason: `${ACTOR}: cleared` })
  if (clr.status === 200 || clr.status === 204) state.signalId = null
  const cands = sql(`select coalesce(string_agg(ledger || ':' || entry_id || ':' || points, ',' order by ledger, entry_id), '') from sim.settlement_candidates('${cutoff}', null)`)
  const expectCands = [`legacy:${refId}:10`, ...[e1, e2, eR].map((e) => `loyalty:${e}:4`)].sort().join(',')
  check('eligible at the cutoff: M\'s two reads before it and her approved referral, R\'s read; not the read after it, not the hold released after it, not own audience',
    cands === expectCands, `${cands} vs ${expectCands}`)
  const scoreBefore = sql(`select sim.connection_score('${m}')`)
  const balBefore = await bal()
  check('before the close: M\'s lifetime total is her Connection Score',
    Number(balBefore?.lifetime) === Number(scoreBefore), `${JSON.stringify(balBefore).slice(0, 200)} score ${scoreBefore}`)
  // The open pool before this journey's revenue (other journeys may have left some in a shared run).
  let poolBefore = Number(sql('select sim.open_pool_cents()'))
  if (poolBefore < 0) {
    // As 670 does: level a pool left below zero with simulated revenue in a month this journey does not close.
    sql(`insert into sim.revenue_entries (month, kind, creator_id, net_cents, note, recorded_by) values ('1999-01-01', 'content_ad', '${c}', ${-5 * poolBefore}, '${ACTOR}: level the pool', '${ACTOR}')`)
    poolBefore = Number(sql('select sim.open_pool_cents()'))
  }

  cur = F.page
  await F.page.goto(`${APP}/app/split/review`)
  await F.page.getByLabel('Month').fill(month)
  await F.page.getByLabel('Creator username').fill(userC)
  await F.page.getByLabel('Net amount ($)').fill('100')
  await F.page.getByLabel('Note').fill(`${ACTOR}: content campaign`)
  await F.page.getByRole('button', { name: 'Record simulated revenue' }).click()
  await F.page.getByText(`Recorded $100.00 of simulated content advertising for ${month}.`).waitFor()
  check('content ad revenue for C in that month: $100.00; its fan pool share is 20% ($20.00)',
    sql(`select sum(net_cents) || ':' || sum((sim.split(kind, net_cents)).pool_cents) from sim.revenue_entries where month = '${month}-01' and creator_id = '${c}'`) === '10000:2000')
  const pool = Number(sql('select sim.open_pool_cents()'))
  check(`the open pool is the 20% share${poolBefore ? ` plus ${poolBefore} cents left by earlier journeys` : ''}`, pool === poolBefore + 2000, String(pool))
  await F.page.getByRole('button', { name: 'Close the month (simulated)' }).click()
  const total = 22, mPts = 18, rPts = 4
  const mCents = Math.floor((pool * mPts) / total), rCents = Math.floor((pool * rPts) / total)
  const doneMsg = F.page.getByText(new RegExp(`^Closed ${month}: `))
  check('the founder sees the close confirmed', await doneMsg.waitFor({ timeout: 10000 }).then(() => true, () => false), flat(await F.page.locator('main').innerText()).slice(0, 300))
  const doneText = flat(await doneMsg.innerText().catch(() => ''))
  const sId = sql(`select id from sim.settlements where month = '${month}-01'`)
  const line = (who) => sql(`select coalesce((select value_cents || ':' || points from sim.settlement_lines where settlement_id = ${sId || 0} and member_id = '${who}'), '')`)
  check(`the settlement: pool ${pool} cents, 22 eligible points (M 18, R 4)`, sql(`select pool_cents || ':' || points from sim.settlements where id = ${sId || 0}`) === `${pool}:22`)
  check(`M's allocation is pool x 18 / 22, rounded down: ${mCents} cents`, line(m) === `${mCents}:18`, line(m))
  check(`R's allocation is pool x 4 / 22, rounded down: ${rCents} cents`, line(r) === `${rCents}:4`, line(r))
  check(`the founder's message: $${(mCents + rCents) / 100} of a $${(pool / 100).toFixed(2)} pool to 2 members (22 points)`,
    doneText.includes(`$${((mCents + rCents) / 100).toFixed(2)} of a $${(pool / 100).toFixed(2)} pool to 2 members (22 points)`), doneText)
  check('the remainder stays in the pool', Number(sql('select sim.open_pool_cents()')) === pool - mCents - rCents)
  check('the cutoff is recorded apart from closed_at', sql(`select p.cutoff = '${cutoff}'::timestamptz and p.cutoff < s.closed_at from sim.settlement_periods p join sim.settlements s on s.id = p.settlement_id where s.id = ${sId || 0}`) === 't')
  check('each eligible award has exactly one settlement entry; nothing else was settled',
    sql(`select coalesce(string_agg(ledger || ':' || entry_id || ':' || points, ',' order by ledger, entry_id), '') from sim.settlement_entries where settlement_id = ${sId || 0}`) === expectCands
    && sql(`select count(*) = count(distinct (ledger, entry_id)) from sim.settlement_entries`) === 't')
  check('the read after the cutoff and the hold released after it are left for the next period (8 points)',
    sql(`select coalesce(string_agg(entry_id::text, ',' order by entry_id), '') from sim.settlement_candidates(now(), '${m}')`) === [e3, e4].sort((a, b) => a - b).join(','))
  check('own audience points never take part', sql(`select count(*) from sim.settlement_entries where ledger = 'legacy' and entry_id = ${ownId}`) === '0'
    && sql(`select count(*) from sim.settlement_candidates(now(), '${m}') where ledger = 'legacy' and entry_id = ${ownId}`) === '0')
  check('neither ledger was written by the close', sql(`select count(*) from sim.points_ledger where settlement_id = ${sId || 0}`) === '0')
  check('M\'s Connection Score is unchanged by settlement', sql(`select sim.connection_score('${m}')`) === scoreBefore)
  const balAfter = await bal()
  check('M\'s balance and lifetime are unchanged; simulated earnings are her allocation; 8 count toward the next period',
    Number(balAfter?.balance) === Number(balBefore?.balance) && Number(balAfter?.lifetime) === Number(balBefore?.lifetime)
    && Number(balAfter?.simulated_earnings_cents) === mCents && Number(balAfter?.period_eligible) === 8, JSON.stringify(balAfter).slice(0, 260))
  await F.page.getByRole('button', { name: 'Close the month (simulated)' }).click()
  check('closing the month again is refused', await F.page.getByText('That month is already closed.').waitFor({ timeout: 10000 }).then(() => true, () => false))
  check('the month is closed once', sql(`select count(*) from sim.settlements where month = '${month}-01'`) === '1')

  cur = M.page
  await M.page.goto(`${APP}/app/split`)
  await hero.waitFor({ timeout: 15000 })
  const earn = `$${(mCents / 100).toFixed(2)}`
  const simShown = await until(async () => ((await hero.getByTestId('split-hero-simulated').innerText().catch(() => '')).includes(earn) ? true : null), 10000)
  check(`My Split: simulated earnings ${earn}`, simShown === true, await hero.getByTestId('split-hero-simulated').innerText().catch(() => ''))
  check('My Split: the Connection Points total is unchanged', (await heroTotal.getAttribute('data-value')) === String(balAfter?.lifetime))
  check('My Split: 8 points count toward this month\'s pool', /\b8\b/.test(await hero.getByTestId('split-hero-period').innerText()))
  check('My Split: still nothing shown as Locked or Unlocked after the close', !lockedShown(await M.page.locator('main').innerText()))
  if (SHOTS) await M.page.screenshot({ path: path.join(SHOTS, 'wave2-split-after-close.png'), fullPage: true })
  console.log(`      settlement numbers: month ${month}, cutoff ${cutoff}, pool ${pool} cents (before ${poolBefore}), eligible M 18 + R 4 = 22, M ${mCents} cents, R ${rCents} cents, left ${pool - mCents - rCents} cents`)
  cur = null
}

J.run(async (browser) => {
  try {
    await body(browser)
  } catch (e) {
    // Where it stopped: the page's text (synthetic test accounts only), and a screenshot when asked for.
    if (cur) {
      console.log(`      stopped at ${cur.url()}: ${flat(await cur.locator('body').innerText().catch(() => '')).slice(0, 400)}`)
      if (SHOTS) await cur.screenshot({ path: path.join(SHOTS, 'wave2-stopped.png'), fullPage: true }).catch(() => {})
    }
    throw e
  }
})

// Put the database back for later journeys (as loyalty-reading-journey.e2e.cjs does), whatever happened.
process.on('exit', () => {
  if (photosOpened) { try { closePhotos(sql) } catch (e) { console.log(`restore photos: ${String(e.message).split('\n')[0]}`) } }
  if (!state) return
  const safe = (q) => { try { sql(q) } catch (e) { console.log(`restore: ${String(e.message).split('\n')[0]}`) } }
  if (state.signalId) safe(`insert into sim.loyalty_signal_resolutions (signal_id, outcome, reason, resolved_by) values (${state.signalId}, 'cleared', '${ACTOR}: cleared', '${ACTOR}') on conflict (signal_id) do nothing`)
  for (const [f, on] of Object.entries(state.switches)) safe(`update ops.feature_switches set enabled = ${on === 't'}, updated_at = now(), updated_by = '${ACTOR}' where feature = '${f}'`)
  if (!state.retiredBefore) safe(`select ops.restore_legacy_content_awards('founder', '${ACTOR}: restore for later journeys', 'RESTORE LEGACY CONTENT AWARDS')`)
  if (state.loyaltyConfig !== 'loyalty-eb2') safe(`select ops.set_loyalty_fallback_in_force('founder', '${ACTOR}: back to the fallback')`)
  safe(`update sim.reward_settings set paused = ${state.rewardsPaused === 't'}, updated_at = now(), updated_by = '${ACTOR}' where id`)
  const [paused, total, daily, per] = state.registration.split(',')
  safe(`select ops.set_registration_settings('${ACTOR}', 'journey: done', ${paused === 't'}, ${total}, ${daily}, ${per})`)
})
