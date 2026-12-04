// SP-MVP-EXT-001 round 2 end-to-end journey, against a LOCAL Supabase stack
// only (run it through scripts/e2e/mvp-ext-journey.sh, which first runs the
// original intelligence journey with the round 2 switches off).
//
// With every round 2 switch on in that local database: onboarding
// preferences, creator display choices and the P18 opt-in, the
// meaningful-content check before classification, a label proposal, the
// intentional Discover ranking, the Clique loyalty engine under the EB2
// configuration (local test only, never approved), and Home unchanged.
//
// Members act through PostgREST with their own signed tokens, as the app
// does; the classifier worker is the deployed Edge Function module with the
// stub provider. What only an operator or a fixture does is plain SQL:
// accounts, switches, the loyalty configuration and emergency controls,
// labels Discover ranks by, and backdated posts and server-confirmed reading
// qualifications (as supabase/tests-local/560 and 570 do), so weeks of Clique
// history fit in one run. Every run makes new members and posts, removes its
// Discover posts, drains the classifier queue, and puts back every setting it
// changed (switches off, loyalty-v0, no emergency control, shadow mode on,
// the proposal limits), so it repeats on the same stack.
//
// Round 3 (stream L, 20270113000000): the loyalty controls are the founder's
// or a recorded delegate's. The journey's actor is delegated by the founder
// for one day (all scopes; recorded, expiring), puts the staging candidate
// loyalty-eb2 in force only through its typed phrase, and puts the fallback
// loyalty-v0 back the same way. New cases: an open earns nothing, a late
// reading never pays the bonus for its own credit, a block costs no Clique
// slot, a delegate's emergency pause carries its review date, and an
// unrecorded actor is refused.
//
// Round 3 (integration 3), when applied: stream T (20270112000000) the Ask
// purpose in natural member wording, express consent for the cultural
// community aspiration (also never reached through Community without it),
// and the Discover settings in the member's access copy and on the deletion
// register; stream A (20270114000000) the classification gate failing
// closed with the stand-in provider (caps of zero, an external provider
// without prices) and recovering once the caps are set again.
//
// Usage: node scripts/e2e/mvp-ext-journey.mjs [reset]
//   reset   only switch the round 2 switches off and put back loyalty-v0 and
//           the emergency controls (before the original journey runs)
// Env: API_URL, DB_URL, SERVICE_ROLE_KEY, JWT_SECRET.
import { createHmac, randomUUID } from 'node:crypto'
import postgres from 'postgres'
import { runWorker } from '../../supabase/functions/classify-posts/handler.ts'
import { stubProvider } from '../../supabase/functions/classify-posts/providers.ts'

const { API_URL, DB_URL, SERVICE_ROLE_KEY, JWT_SECRET } = process.env
for (const [k, v] of Object.entries({ API_URL, DB_URL, SERVICE_ROLE_KEY, JWT_SECRET })) {
  if (!v) throw new Error(`${k} is required`)
}
if (!/@(127\.0\.0\.1|localhost):/.test(DB_URL) || !/^http:\/\/(127\.0\.0\.1|localhost):/.test(API_URL)) {
  throw new Error('Refusing: the journey only runs against a local stack.')
}

// The round 2 switches and round 3's taxonomy_delegated_review (all created off by their migrations).
const ROUND2 = ['member_preferences', 'observed_summary_consent', 'label_proposals', 'classification_outcomes',
  'classification_real_provider', 'clique_loyalty', 'goal_discover', 'taxonomy_delegated_review']
const ALL = ['focus_areas', 'creator_profiles', 'content_classification', 'reading_sessions', ...ROUND2]
const ACTOR = 'mvp-ext-journey'

const sql = postgres(DB_URL, { max: 1, onnotice: () => {} })
await sql`select set_config('request.jwt.claims', '', false)`
const setSwitches = (names, on) => sql`update ops.feature_switches set enabled = ${on}, updated_at = now(), updated_by = ${ACTOR}
                                       where feature = any(${names}::text[]) and enabled is distinct from ${on}`
// Round 3 governance (20270113000000), when applied: the founder delegates the journey's actor for a day.
const [{ governed }] = await sql`select to_regclass('sim.loyalty_authority_events') is not null as governed`
// The legacy handover (20270116000000), when applied: legacy content issuance stops while clique_loyalty is on.
const [{ handover }] = await sql`select to_regclass('sim.legacy_handover') is not null as handover`
async function ensureDelegate() {
  if (!governed) return
  const [{ authority }] = await sql`select sim.loyalty_actor_authority(${ACTOR}, 'config') as authority`
  if (authority) return
  const [{ founder }] = await sql`select actor as founder from sim.loyalty_authority_events where kind = 'founder' order by id desc limit 1`
  await sql`select ops.set_loyalty_delegate(${founder}, ${ACTOR}, 'all', 1, 'Local end-to-end journey (recorded, expires in a day)')`
}
async function resetLoyalty() {
  await ensureDelegate()
  const [s] = await sql`select config_version from sim.loyalty_settings where id`
  if (s.config_version !== 'loyalty-v0') {
    if (governed) await sql`select ops.set_loyalty_fallback_in_force(${ACTOR}, 'Journey: back to the fallback')`
    else await sql`select ops.set_loyalty_config('loyalty-v0', ${ACTOR}, 'Journey: back to the seeded configuration')`
  }
  const [e] = await sql`select earning_paused or bonus_paused or aggregate_daily_points is not null or creator_daily_points is not null as on from sim.loyalty_emergency`
  if (e.on) await sql`select ops.set_loyalty_emergency(${ACTOR}, 'Journey: emergency controls off', false, false, null, null)`
  // The legacy handover (20270116000000), when applied: turning clique_loyalty on retired legacy content awards for good.
  // On this local stack only, put them back with the owner's recorded restore (the switch is off by now), so the
  // original journey and later runs see legacy awards as before.
  if (handover) {
    const [{ retired, on }] = await sql`select (select retired_at is not null from sim.legacy_handover where id) as retired, ops.feature_on('clique_loyalty') as on`
    if (retired && !on) await sql`select ops.restore_legacy_content_awards(${ACTOR}, 'Journey: legacy content awards back after the local run', 'RESTORE LEGACY CONTENT AWARDS')`
  }
}

if (process.argv[2] === 'reset') {
  await setSwitches(ROUND2, false)
  await resetLoyalty()
  console.log(`Round 2 switches off (${ROUND2.join(', ')}); loyalty-v0 in force; no emergency control`)
  await sql.end()
  process.exit(0)
}

let pass = 0
let fail = 0
const ok = (cond, what, detail) => {
  if (cond) { pass++; console.log(`PASS  ${what}`) } else { fail++; console.log(`FAIL  ${what}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`) }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// ---------------------------------------------------------------------------
// Tokens and calls

const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url')
function token(sub) {
  const head = b64({ alg: 'HS256', typ: 'JWT' })
  const body = b64({ sub, role: 'authenticated', aud: 'authenticated', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600 })
  return `${head}.${body}.${createHmac('sha256', JWT_SECRET).update(`${head}.${body}`).digest('base64url')}`
}
async function post(fn, body, bearer) {
  const res = await fetch(`${API_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  return { ok: res.ok, status: res.status, data }
}
/** A member's call; throws with the database message on an error. */
async function as(user, fn, body = {}) {
  const r = await post(fn, body, token(user.id))
  if (!r.ok) throw new Error(`${user.name} ${fn}: ${r.status} ${JSON.stringify(r.data)}`)
  return r.data
}
/** A member's call that may be refused: the answer, or the refusal as text. */
async function attempt(user, fn, body = {}) {
  const r = await post(fn, body, token(user.id))
  return r.ok ? { ok: true, data: r.data } : { ok: false, error: JSON.stringify(r.data) }
}
const newPost = async (u, body, topic) => {
  const r = await as(u, 'app_create_post', { p_body: body, p_request_id: randomUUID() })
  const id = typeof r === 'string' ? r : r?.id ?? r?.post_id
  if (topic) await as(u, 'app_set_post_topic', { p_post: id, p_topic: topic })
  return id
}

// The worker, as deployed, with the stub provider wrapped to count calls.
const calls = []
const countingStub = { ...stubProvider, async classify(req, tax, model, prices) { calls.push(req.text); return stubProvider.classify(req, tax, model, prices) } }
// Round 3 (stream A): a stand-in registered under the external provider's name, which only counts; it never reaches
// the network. The gate must refuse before it is ever asked.
const externalCalls = []
const countingExternal = { ...stubProvider, async classify(req, tax, model, prices) { externalCalls.push(req.text); return stubProvider.classify(req, tax, model, prices) } }
const deps = {
  serviceRpc: async (fn, body) => {
    try {
      const r = await post(fn, body, SERVICE_ROLE_KEY)
      return r.ok ? { ok: true, data: r.data } : { ok: false, status: r.status, code: 'rpc_failed' }
    } catch { return { ok: false, status: 503, code: 'unavailable' } }
  },
  providers: { stub: countingStub, anthropic: countingExternal },
  fallbackTaxonomy: null,
  workerKeyMatches: () => false,
  now: () => Date.now(),
  log: () => {},
}
const queued = async () => Number((await sql`select count(*) c from intel.classification_jobs where status = 'queued'`)[0].c)
async function drain() {
  for (let i = 0; i < 40 && (await queued()) > 0; i++) await runWorker(deps)
}

// ---------------------------------------------------------------------------
// Setup (operator steps)

const run = randomUUID().slice(0, 8)
const users = []
async function mk(name, role = 'fan') {
  const u = { name, id: randomUUID() }
  await sql`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values (${u.id}, ${`mx-${run}-${name}@example.test`}, now(), '{}')`
  await sql`update public.profiles set username = ${`mx_${run}_${name}`.slice(0, 30)}, display_name = ${`Ext ${name}`} where id = ${u.id}`
  if (role === 'founder') await sql`update ops.member_launch_settings set founder_user_id = ${u.id} where id`
  await sql`select ops.grant_member_access(${u.id}, ${role}, ${ACTOR})`
  users.push(u)
  return u
}

console.log(`MVP-EXT journey, run ${run}`)
const [tax] = await sql`select release from taxonomy.versions where status = 'active'`
if (tax?.release !== 'tx-0.2') throw new Error(`The journey expects tx-0.2 active (run intelligence-journey.sh first); found ${tax?.release}`)
const saved = {
  limits: (await sql`select proposal_limits, eligibility from intel.settings where id`)[0],
  classification: (await sql`select * from intel.settings where id`)[0],
}
const F = await mk('founder', 'founder')
const M = await mk('member'), C = await mk('creator', 'creator'), O = await mk('other')
const H = await mk('home'), Chm = await mk('homecreator', 'creator')
const classify = (shadow, reason) => as(F, 'app_founder_set_classification_settings', {
  p_daily_cap_usd: 5, p_monthly_cap_usd: 50, p_accept_threshold: 0.85, p_review_threshold: 0.7, p_shadow_mode: shadow,
  p_provider: 'stub', p_model: 'stub-keyword-v1', p_prompt_version: 'p0', p_taxonomy_version: '', p_reason: reason,
})

let discoverPosts = []
try {
  // Home, before anything round 2 is on: H follows one creator.
  await as(H, 'app_follow', { p_creator: Chm.id, p_source: null })
  await newPost(Chm, 'Morning walk by the river before work', 'travel')
  await newPost(Chm, 'Weekend bread baking, second attempt', 'food')
  const home = async () => as(H, 'app_home_feed_page', { p_filter: 'all', p_before_at: null, p_before_id: null, p_limit: 20 })
  const homeBefore = await home()

  await setSwitches(ALL, true)
  const feats = await as(M, 'app_features')
  ok(ALL.every((k) => feats[k] === true), `app_features names all ${ALL.length} SP-MVP-EXT switches, all on locally`, feats)

  // =========================================================================
  // 1. Onboarding preferences
  const intro = await as(M, 'app_set_member_introduction', { p_choices: ['learn_explore', 'create_share'] })
  const introOf = (v) => (v.introduction ?? []).map((x) => x.choice).sort().join(',')
  ok(introOf(intro) === 'create_share,learn_explore' && introOf(await as(M, 'app_my_focus')) === 'create_share,learn_explore',
     'the optional introduction: two of the three choices, stored and in the member\'s own copy', intro.introduction)
  const six = ['food', 'money', 'tech', 'learning', 'music', 'film']
  const lim1 = await attempt(M, 'app_set_profile_details', { p_identity: null, p_bio: null, p_follow_reason: null, p_topics: six })
  const lim2 = await attempt(C, 'app_set_creator_topics', { p_topics: ['learning', 'money', 'tech', 'books'] })
  ok(lim1.ok && lim2.ok, 'no low limits: 6 interests and 4 posting topics are accepted with member_preferences on', { lim1, lim2 })
  // An aspiration whose outcome a problem is served by (tx-0.2: problem served_by outcome; goal leads_to outcome).
  const [asp] = await sql`select g.from_id, p.from_id as problem from taxonomy.usable_mappings() g
                          join taxonomy.usable_mappings() p on p.relation = 'served_by' and p.to_id = g.to_id and p.from_id like 'prb.%'
                          where g.relation = 'leads_to' and g.from_id like 'goal.career.%' order by g.from_id, p.from_id limit 1`
  const four = await attempt(M, 'app_set_focus_areas', { p_selections: [{ id: 'dim.career', priority: true }, { id: 'dim.personal_growth', priority: true },
    { id: asp.from_id, priority: true }, { id: 'dim.lifestyle', priority: true }] })
  ok(!four.ok && /At most three current priorities/.test(four.error), 'a fourth current priority is refused', four)
  const noConsent = await attempt(M, 'app_set_focus_areas', { p_selections: [{ id: 'dim.relationships' }] })
  await as(M, 'app_grant_focus_consent', { p_dimension: 'dim.relationships', p_consent_text: 'focus-consent-v1' })
  const sel = await as(M, 'app_set_focus_areas', { p_selections: [{ id: 'dim.career', priority: true }, { id: 'dim.personal_growth', priority: true },
    { id: asp.from_id, priority: true }, { id: 'dim.relationships' }] })
  ok(!noConsent.ok && /consent/.test(noConsent.error) && (sel.selections ?? []).length === 4
     && sel.selections.filter((s) => s.priority).length === 3,
     'three priorities among four focus areas; the sensitive relationships dimension only after consent', { noConsent: noConsent.error, sel: sel.selections })
  const stored = await sql`select node_id from focus.member_selections where member_id = ${M.id}`
  ok(!/prb\./.test(JSON.stringify(sel)) && stored.every((s) => /^(dim|dom|goal)\./.test(s.node_id)) && stored.some((s) => s.node_id === asp.from_id),
     `the aspiration ${asp.from_id} (its outcome is served by ${asp.problem}) is recorded as its id, with no problem`, stored)

  // =========================================================================
  // 2. Creator display choices and the P18 opt-in, then withdrawal
  await as(C, 'app_set_creator_profile', { p_profile: {
    purposes: ['pur.educate'], subjects: ['int.learning', 'top.career_growth'], description: 'I teach practical career skills',
    visibility: { subjects: true, purposes: false } } })
  const seen = await as(O, 'app_creator_profile', { p_member: C.id })
  const idsOf = (a) => (a ?? []).map((x) => x.id ?? x).sort().join(',')
  const notShown = await attempt(C, 'app_set_creator_profile', { p_profile: { visibility: { description: true } } })
  ok(idsOf(seen.subjects) === 'int.learning,top.career_growth' && idsOf(seen.purposes) === '' && seen.description == null
     && !notShown.ok && /not_displayable/.test(notShown.error),
     'creator display choices: others see the subjects the creator showed, not the private purposes or description (not_displayable)', seen)
  const allowed = async () => (await sql`select signals.observed_summary_allowed(${C.id}) a`)[0].a
  await as(C, 'app_set_observed_summary_consent', { p_scope: 'recommendation_signal', p_opt_in: true, p_consent_text: 'observed-signal-v1' })
  const mine1 = await as(C, 'app_my_observed_summary_consent')
  const obs1 = await as(C, 'app_observed_creator_profile', { p_member: null })
  ok(obs1.opt_in === 'opted_in' && await allowed() === true && JSON.stringify(mine1).includes('observed-signal-v1'),
     'P18: the creator opts in (wording observed-signal-v1, recorded); the observed summary may be used as a signal', { opt_in: obs1.opt_in })
  await as(C, 'app_set_observed_summary_consent', { p_scope: 'recommendation_signal', p_opt_in: false, p_consent_text: null })
  const obs2 = await as(C, 'app_observed_creator_profile', { p_member: null })
  const hist = (await as(C, 'app_my_observed_summary_consent')).history ?? []
  ok(obs2.opt_in === 'not_opted_in' && await allowed() === false && hist.length >= 2,
     'P18: withdrawing turns the signal off at once; the history keeps the opt-in and the withdrawal', { opt_in: obs2.opt_in, history: hist.length })

  // =========================================================================
  // 3. Classification with the meaningful-content check
  await drain()
  const growthText = 'Three tips that got my promotion after years stuck at work'
  const emojiText = '🎉🔥🎉'
  const linkText = 'https://example.com/some/page'
  const pGrowth = await newPost(C, growthText, 'learning')
  const pEmoji = await newPost(C, emojiText)
  const pLink = await newPost(C, linkText)
  calls.length = 0
  await drain()
  const job = async (id) => (await sql`select status, outcome, reasons from intel.classification_jobs where post_id = ${id} order by id desc limit 1`)[0]
  const jE = await job(pEmoji), jL = await job(pLink), jG = await job(pGrowth)
  ok(jE.outcome === 'unclassified' && same(jE.reasons, ['emoji_only']) && jL.outcome === 'unclassified' && same(jL.reasons, ['link_only'])
     && !calls.includes(emojiText) && !calls.includes(linkText),
     'an emoji-only post and a bare link stay unclassified (emoji_only, link_only) with no provider call', { jE, jL })
  const gl = await sql`select id, facet, node_id, review_state from intel.post_labels where post_id = ${pGrowth} order by facet, node_id`
  ok(calls.filter((t) => t === growthText).length === 1 && gl.some((l) => l.node_id === 'top.career_growth'),
     'the meaningful post is classified with one stub call (classification_real_provider on changes nothing for the stub)', gl.map((l) => l.node_id))

  // =========================================================================
  // 4. A label proposal: created, rate limited, accepted by the founder; no effect on Discover, points or ads
  const elsewhere = async () => ({
    today: (await as(O, 'app_discover_feed', { p_topic: null, p_limit: 30 })).map((p) => p.id ?? p.post_id),
    forYou: (await as(M, 'app_discover_for_you', { p_limit: 30 })).items?.map((i) => i.id),
    ads: await sql`select campaign_id, match from ads.choose(${O.id}, 'content', 'learning')`,
    topic: (await sql`select topic from social.posts where id = ${pGrowth}`)[0].topic,
    points: (await sql`select (select count(*) from sim.points_ledger)::int legacy, (select coalesce(sum(points), 0) from sim.points_ledger)::text lp,
                              (select count(*) from sim.loyalty_ledger)::int loyalty, (select count(*) from sim.economy_events)::int economy`)[0],
  })
  const beforeProp = await elsewhere()
  const p1 = await as(C, 'app_propose_post_label', { p_post: pGrowth, p_facet: 'topic', p_node: 'top.leadership', p_replaces: null, p_note: null })
  ok(p1.status === 'pending' && p1.id != null, 'the creator proposes a topic for their own post (pending)', p1)
  const [{ n: made }] = await sql`select count(*)::int n from intel.label_proposals where proposer_id = ${C.id} and created_at > now() - interval '1 hour'`
  await as(F, 'app_founder_set_classifier_rules', { p_eligibility: saved.limits.eligibility,
    p_proposal_limits: { ...saved.limits.proposal_limits, version: 'prop-journey', per_hour: made }, p_reason: 'journey: an hourly limit already reached' })
  const p2 = await attempt(C, 'app_propose_post_label', { p_post: pGrowth, p_facet: 'purpose', p_node: 'pur.educate', p_replaces: null, p_note: null })
  await as(F, 'app_founder_set_classifier_rules', { p_eligibility: saved.limits.eligibility, p_proposal_limits: saved.limits.proposal_limits,
    p_reason: 'journey: limits back' })
  ok(!p2.ok && /rate_limited/.test(p2.error), 'past the hourly limit a further proposal is refused (rate_limited)', p2)
  const [{ s: postSens }] = await sql`select intel.post_sensitivity(${pGrowth}) s`
  const dec = await as(F, 'app_founder_label_proposal_decide', { p_id: p1.id, p_decision: 'accept', p_reason: 'the post is about leading at work',
    p_sensitive_ack: postSens === 'high' })
  const conf = await sql`select source, review_state from intel.post_labels where id = ${dec.label}`
  ok(dec.status === 'accepted' && conf[0]?.source === 'creator' && conf[0]?.review_state === 'confirmed',
     'the founder accepts it with a reason: one confirmed creator label', { dec, conf })
  const afterProp = await elsewhere()
  ok(same(beforeProp, afterProp), 'the proposal changed nothing in Discover (today\'s and For you), points, rewards, ads or the post\'s topic', { beforeProp, afterProp })

  // =========================================================================
  // 5. Discover ranking (goal_discover), on the active tx-0.2 taxonomy
  const D = await mk('discover')
  const E = []
  for (let i = 1; i <= 7; i++) E.push(await mk(`est${i}`, 'creator'))
  const Cn = await mk('newcreator', 'creator')
  // Established creators (C too): four older posts, so none is a cold-start creator.
  for (const u of [...E, C]) {
    await sql`insert into social.posts (author_id, body, created_at)
              select ${u.id}, 'Earlier post ' || g, now() - make_interval(days => 18 + g) from generate_series(1, 4) g`
  }
  await as(D, 'app_set_focus_areas', { p_selections: [{ id: 'goal.career.advancement.work_well', priority: true }, { id: 'dim.personal_growth' }] })
  const targets = (await sql`select discover.member_targets(${D.id}) t`)[0].t
  const routes = (key) => [...new Set(targets.filter((t) => t.key === key).map((t) => t.route))].sort().join(',')
  const T = { career: 'top.career_growth', growth: 'top.mindset_resilience', asp: 'top.learning_education', out: 'top.workplace_relationships', anchor: 'top.business_operations' }
  const expectRoutes = { career: 'dimension', growth: 'capability,dimension', asp: 'aspiration,context,dimension', out: 'capability', anchor: 'context' }
  const tOk = Object.entries(expectRoutes).every(([k, r]) => routes(T[k]) === r)
  ok(tOk, 'tx-0.2 gives the member (a career aspiration as a priority, personal growth) the routes the checks use', Object.fromEntries(Object.entries(T).map(([k, v]) => [k, routes(v)])))
  const neutral = ['tech', 'film', 'comedy', 'gaming', 'style', 'books', 'sports', 'wellness', 'fitness', 'travel']
  const mkd = async (u, body, slug, labels) => {
    const id = await newPost(u, body, slug)
    discoverPosts.push({ u, id })
    return { id, labels }
  }
  const S = []
  for (let i = 0; i < 4; i++) S.push(await mkd(E[i], `Strong match ${i} ${run}`, neutral[i], [T.career, T.asp, T.anchor, T.out]))
  const Pa = await mkd(E[4], `Career post ${run}`, neutral[4], [T.career])
  const Pb = await mkd(E[5], `Growth post ${run}`, neutral[5], [T.growth])
  const X = await mkd(E[6], `Workplace post alone ${run}`, neutral[6], [T.out])
  const Y = await mkd(E[6], `Workplace post with business ${run}`, neutral[7], [T.out, T.anchor])
  const Pc = await mkd(C, `Observed creator post ${run}`, neutral[8], [T.career])
  const Pn = await mkd(Cn, `New creator post ${run}`, neutral[9], [T.career])
  await drain()
  const mine = [...S, Pa, Pb, X, Y, Pc, Pn]
  await sql`delete from intel.post_labels where post_id = any(${mine.map((p) => p.id)}::uuid[])`
  for (const p of mine) {
    for (const node of p.labels) {
      await sql`insert into intel.post_labels (post_id, content_hash, facet, node_id, evidence, confidence, source, review_state, taxonomy_version)
                values (${p.id}, ${'a'.repeat(64)}, 'topic', ${node}, 'explicit', 0.95, 'ai', 'accepted', 'tx-0.2')`
    }
  }
  // C's observed summary needs two labelled live posts on the topic: the growth post carries top.career_growth already.
  await classify(false, 'journey: shadow mode off so Discover may use labels')
  const feed = async () => as(D, 'app_discover_for_you', { p_limit: 30 })
  const pos = (f, p) => f.items.findIndex((i) => i.id === p.id) + 1
  const item = (f, p) => f.items.find((i) => i.id === p.id)
  let f = await feed()
  const iX = item(f, X), iY = item(f, Y)
  ok(f.mode === 'ranked' && iY?.tier === 1 && iY.signals.includes('capability') && (!iX || (iX.tier !== 1 && !iX.signals.includes('capability'))),
     'the context rule: a shared capability topic counts beside a career anchor, never alone', { X: iX && { tier: iX.tier, signals: iX.signals }, Y: iY && { tier: iY.tier, signals: iY.signals } })
  ok(same(f.items.slice(0, 4).map((i) => i.id).sort(), S.map((p) => p.id).sort()) && !JSON.stringify(f).includes('"score"'),
     'the best matches come first, and no score reaches the member', f.items.slice(0, 6).map((i) => i.id))
  const iN = item(f, Pn)
  ok(pos(f, Pn) === 5 && iN.source === 'cold_start' && iN.explanation?.kind === 'new_creator' && /^New creator in /.test(iN.explanation?.text ?? ''),
     'cold start: the new creator\'s relevant post takes the fair-exposure place at position 5 ("New creator in ...")', { pos: pos(f, Pn), item: iN && { source: iN.source, explanation: iN.explanation } })
  // Opt-in gating: C's observed topics count only after the P18 opt-in.
  const hasObs = (fd) => (item(fd, Pc)?.signals ?? []).includes('creator_observed')
  const obsBefore = hasObs(f)
  await as(C, 'app_set_observed_summary_consent', { p_scope: 'recommendation_signal', p_opt_in: true, p_consent_text: 'observed-signal-v1' })
  const obsOn = hasObs(await feed())
  await as(C, 'app_set_observed_summary_consent', { p_scope: 'recommendation_signal', p_opt_in: false, p_consent_text: null })
  const obsOff = hasObs(await feed())
  ok(item(f, Pc) && !obsBefore && obsOn && !obsOff, 'P18 gating: a creator\'s observed topics count only while they are opted in', { obsBefore, obsOn, obsOff })
  // Popularity and points never move rank.
  f = await feed()
  const order = f.items.map((i) => i.id)
  const crowd = [await mk('crowd1'), await mk('crowd2'), await mk('crowd3')]
  for (const u of crowd) {
    for (const p of [Pb, X, Pn]) {
      await as(u, 'app_like', { p_post: p.id })
      await as(u, 'app_save', { p_post: p.id })
      await as(u, 'app_add_comment', { p_post: p.id, p_body: `A thoughtful comment about this post from ${u.name}, run ${run}` })
    }
    await as(u, 'app_follow', { p_creator: E[5].id, p_source: null })
  }
  await as(crowd[0], 'app_repost', { p_post: Pb.id })
  const [{ n: crowdPoints }] = await sql`select coalesce(sum(points), 0)::int n from sim.points_ledger where member_id = any(${crowd.map((u) => u.id)}::uuid[])`
  const order2 = (await feed()).items.map((i) => i.id)
  ok(same(order, order2), `likes, saves, comments, a repost, follows and the points they earned (${crowdPoints}) never move the order`, { order, order2 })
  // The legacy handover (20270116000000), when applied: clique_loyalty is on, so none of that engagement earns legacy points.
  if (handover) {
    const [{ n: crowdRefused }] = await sql`select count(*)::int n from sim.unrewarded where member_id = any(${crowd.map((u) => u.id)}::uuid[])`
    ok(crowdPoints === 0 && crowdRefused === 0, 'with clique_loyalty on, likes, saves, comments, a repost and follows earn no legacy points and record no legacy limit', { crowdPoints, crowdRefused })
  }
  // Priorities rank, never exclude.
  const pc = pos(f, Pa), pg = pos(f, Pb)
  await as(D, 'app_set_focus_areas', { p_selections: [{ id: 'goal.career.advancement.work_well' }, { id: 'dim.personal_growth', priority: true }] })
  const f2 = await feed()
  ok(pc > 0 && pg > 0 && pc < pg && pos(f2, Pa) > pos(f2, Pb) && pos(f2, Pa) > 0 && item(f2, Pa).tier === 1,
     'priorities: career first while career is the priority, personal growth first once it is; neither is excluded',
     { careerPriority: [pc, pg], growthPriority: [pos(f2, Pa), pos(f2, Pb)] })

  // =========================================================================
  // 6. Clique loyalty under loyalty-eb2 (LOCAL TEST ONLY: EB2 is not approved)
  await ensureDelegate()
  if (governed) {
    // The staging candidate never goes in force by ops.set_loyalty_config alone, only with its typed phrase.
    const plain = await sql`select ops.set_loyalty_config('loyalty-eb2', ${ACTOR}, 'Journey: without the phrase')`.then(() => 'accepted', (e) => e.message)
    await sql`select ops.set_loyalty_candidate_in_force(${ACTOR}, 'Local journey only: EB2 as configured, not approved', 'PUT loyalty-eb2 IN FORCE')`
    const [ev] = await sql`select actor, authority, value #>> '{}' as version from sim.loyalty_control_events order by id desc limit 1`
    ok(plain === 'confirmation_required' && ev.version === 'loyalty-eb2' && ev.authority === 'delegate' && ev.actor === ACTOR,
       'loyalty-eb2 (staging candidate) goes in force only with its typed phrase, by a recorded delegate, audited', { plain, ev })
  } else {
    await sql`select ops.set_loyalty_config('loyalty-eb2', ${ACTOR}, 'Local journey only: EB2 as configured, not approved')`
  }
  const [{ t0 }] = await sql`select sim.loyalty_period_start(c.period_anchor, c.consistency_period_days, now()) - interval '20 weeks' as t0
                             from sim.loyalty_configs c where c.version = 'loyalty-eb2'`
  const at = (w) => new Date(t0.getTime() + w * 7 * 86400 * 1000)
  const joinClique = async (fan, creator, w) => {
    await sql`insert into social.follows (follower_id, creator_id, followed_at) values (${fan.id}, ${creator.id}, ${new Date(at(w).getTime() - 3600e3)}) on conflict do nothing`
    await sql`insert into social.clique_members (fan_id, creator_id, added_at) values (${fan.id}, ${creator.id}, ${at(w)})`
  }
  const lpost = async (creator, w) => (await sql`insert into social.posts (author_id, body, created_at) values (${creator.id}, ${`Clique post ${randomUUID()}`}, ${at(w)}) returning id`)[0].id
  const view = async (m, postId, w) => {
    await sql`insert into sim.reading_qualifications (member_id, post_id, author_id, format, source, session_id, rule_version, required_ms, visible_ms, qualified_at)
              select ${m.id}, s.id, s.author_id, 'text', 'reading', gen_random_uuid(), 'reading-v0', 3000, 3000, ${at(w)} from social.posts s where s.id = ${postId}`
    return { ...(await as(m, 'app_loyalty_award', { p_post: postId })), post: postId }
  }
  const burst = async (m, creator, w, n) => {
    const out = []
    for (let i = 1; i <= n; i++) {
      const t = w + ((i - 0.5) * (5 / 7)) / n
      out.push(await view(m, await lpost(creator, t), t + 1 / 168))
    }
    return out
  }
  const tot = (a, k) => a.reduce((s, x) => s + Number(x[k] ?? 0), 0)
  const flag = (kind, m, other, w) => sql`insert into sim.integrity_flags (kind, member_id, other_id, day, detail, created_at)
                                          values (${kind}, ${m.id}, ${other?.id ?? null}, ${at(w)}::date, '{}', ${at(w)})`

  // 6a. A real reading session; one award per post.
  const L1 = await mk('reader'), Cr = await mk('cliquecreator', 'creator')
  await as(L1, 'app_follow', { p_creator: Cr.id, p_source: null })
  await as(L1, 'app_clique_add', { p_creator: Cr.id })
  const rp = await newPost(Cr, 'A practical note for my Clique about planning the week', null)
  const st = await as(L1, 'app_reading_session_start', { p_post: rp, p_request_id: randomUUID() })
  await sleep(4500)
  const rep = await as(L1, 'app_reading_session_report', { p_session: st.session, p_request_id: randomUUID(), p_intervals: [[0, 4000]] })
  const aw1 = await as(L1, 'app_loyalty_award', { p_post: rp })
  ok(rep.status === 'qualified' && aw1.status === 'issued' && Number(aw1.base) === 4 && aw1.config_version === 'loyalty-eb2' && aw1.config_approved === false,
     'a qualified reading session is awarded at once: base 4 under loyalty-eb2 (local test, not approved)', { rep: rep.status, aw1 })
  const ledgerOf = async (m) => Number((await sql`select count(*) c from sim.loyalty_ledger where member_id = ${m.id}`)[0].c)
  const n1 = await ledgerOf(L1)
  const aw1b = await as(L1, 'app_loyalty_award', { p_post: rp })
  ok(aw1b.award === aw1.award && aw1b.replayed === true && await ledgerOf(L1) === n1, 'one award per post: asking again answers the same award and adds nothing', { award: aw1.award, again: aw1b.award })

  // 6b. The weekly Points boost, its own Points activity entry.
  const L2 = await mk('weekly'), Cw = await mk('weeklycreator', 'creator')
  await joinClique(L2, Cw, -0.1)
  const wk = []
  for (let w = 0; w <= 2; w++) wk.push(await burst(L2, Cw, w, 2))
  const act = await as(L2, 'app_points_activity', { p_before: null, p_limit: 200 })
  const boostEntry = act.find((e) => e.explanation_key === 'weekly_points_boost' && e.post === wk[1][0].post)
  const baseEntry = act.find((e) => e.component === 'base' && e.post === wk[1][0].post)
  ok(same(wk.map((a) => tot(a, 'bonus')), [0, 4, 4]) && boostEntry?.points === 4 && boostEntry.triggered_by?.post === wk[1][0].post
     && baseEntry?.points === 4 && baseEntry.id !== boostEntry.id,
     'the EB2 weekly boost (+4 from the second consistent week) is its own Points activity entry, "Points boost: you kept up with ... last week", beside the base entry of the post that triggered it',
     { bonus: wk.map((a) => tot(a, 'bonus')), boostEntry, baseEntry })

  // 6c. The weekly bonus budget (100) runs out while base continues.
  const L3 = await mk('budget')
  const many = []
  for (let g = 0; g < 11; g++) many.push(await mk(`bc${g}`, 'creator'))
  for (const c of many) await joinClique(L3, c, -0.1)
  for (let w = 0; w <= 3; w++) for (const c of many) await burst(L3, c, w, 1)
  const wk4 = []
  for (const c of many) wk4.push(...(await burst(L3, c, 4, 1)))
  ok(tot(wk4, 'bonus') === 100 && tot(wk4, 'base') === 44 && wk4[10].explanation_key === 'bonus_used_up_still_earning_base' && Number(wk4[10].base) === 4,
     'the 100 a week bonus budget is used up across 11 Boost Plus creators; base points continue (bonus used up, still earning base)',
     { bonus: tot(wk4, 'bonus'), base: tot(wk4, 'base'), last: wk4[10].explanation_key })

  // 6d. One balance: legacy plus loyalty; the reconciliation finds no double count. With clique_loyalty on, a save of a
  // post by a creator outside the member's Clique earns no legacy points (the legacy handover, 20270116000000).
  const legacyConfirmed = async (m) => Number(Object.fromEntries(((await as(m, 'app_points_balance')).sources ?? []).map((s) => [s.source, s]))['gam2-v1']?.confirmed ?? 0)
  const legacyBefore = await legacyConfirmed(L1)
  await as(L1, 'app_save', { p_post: Pa.id })
  const bal = await as(L1, 'app_points_balance')
  const sum = await as(L1, 'app_loyalty_summary')
  const src = Object.fromEntries((bal.sources ?? []).map((s) => [s.source, s]))
  const act1 = await as(L1, 'app_points_activity', { p_before: null, p_limit: 200 })
  const counted = act1.filter((e) => e.counts_in_balance).reduce((s, e) => s + Number(e.points), 0)
  const legacyAfter = Number(src['gam2-v1']?.confirmed ?? 0)
  ok(Number(bal.balance) === legacyAfter + Number(sum.points?.available) && (handover ? legacyAfter === legacyBefore : legacyAfter > legacyBefore)
     && Number(sum.points?.available) > 0 && counted === Number(bal.balance) && bal.redeemable === false,
     handover
       ? 'one balance: legacy confirmed (unchanged by a save with clique_loyalty on) plus loyalty confirmed, simulated and not redeemable; Points activity adds up to it'
       : 'one balance: legacy confirmed plus loyalty confirmed, simulated and not redeemable; Points activity adds up to it',
     { balance: bal.balance, legacyBefore, legacy: legacyAfter, loyalty: sum.points?.available, counted })
  if (handover) {
    // Ordinary engagement earns nothing from either engine, on a non-Clique post (Pa, by E[4]) and on a post by a
    // creator in the member's Clique (rp, by Cr): no legacy ledger row, no legacy limit, no loyalty award.
    const legacyRows = async (m) => Number((await sql`select count(*) c from sim.points_ledger where member_id = ${m.id}`)[0].c)
    const limits = async (m) => Number((await sql`select count(*) c from sim.unrewarded where member_id = ${m.id}`)[0].c)
    const [lr0, ul0, ll0] = [await legacyRows(L1), await limits(L1), await ledgerOf(L1)]
    for (const p of [Pa.id, rp]) {
      await as(L1, 'app_like', { p_post: p })
      await as(L1, 'app_add_comment', { p_post: p, p_body: `A considered comment on this post from the reader, run ${run}` })
      await as(L1, 'app_repost', { p_post: p })
    }
    const [lr1, ul1, ll1] = [await legacyRows(L1), await limits(L1), await ledgerOf(L1)]
    ok(lr1 === lr0 && ul1 === ul0 && ll1 === ll0,
       'with clique_loyalty on, a like, comment and repost on a non-Clique post and on a Clique creator\'s post add no legacy ledger row, no limit reached and no loyalty award',
       { legacyRows: [lr0, lr1], limits: [ul0, ul1], loyaltyRows: [ll0, ll1] })
    // A Clique qualified read earns the loyalty base exactly once, and nothing from the legacy engine.
    const [{ base, legacy }] = await sql`select (select count(*)::int from sim.loyalty_ledger where member_id = ${L1.id} and post_id = ${rp} and component = 'base' and reverses is null) as base,
                                                (select count(*)::int from sim.points_ledger where member_id = ${L1.id} and post_id = ${rp}) as legacy`
    ok(base === 1 && legacy === 0, 'a qualified read of a Clique creator\'s post earns the loyalty base once and no legacy points', { base, legacy })
  }
  const rec = await as(F, 'app_founder_loyalty_reconciliation')
  ok(rec.ok === true && Number(rec.displayed_total) === Number(rec.legacy_total) + Number(rec.loyalty_total),
     'the founder\'s reconciliation: displayed total = legacy + loyalty, no double count', { ok: rec.ok, displayed: rec.displayed_total, legacy: rec.legacy_total, loyalty: rec.loyalty_total })

  // 6e. False positives: a reciprocal pair of creators, and a high-volume genuine member, earn with no hold.
  const RA = await mk('recipa', 'creator'), RB = await mk('recipb', 'creator')
  await joinClique(RA, RB, -0.1)
  await joinClique(RB, RA, -0.1)
  for (const [m, o] of [[RA, RB], [RB, RA]]) for (const k of ['reciprocal_engagement', 'pair_concentration']) await flag(k, m, o, 10)
  const recip = []
  for (let i = 1; i <= 3; i++) {
    recip.push(await view(RA, await lpost(RB, 10 + i * 0.1), 10 + i * 0.1 + 0.01))
    recip.push(await view(RB, await lpost(RA, 10 + i * 0.1 + 0.02), 10 + i * 0.1 + 0.03))
  }
  const rcls = await sql`select distinct integrity_class from sim.loyalty_awards where member_id in (${RA.id}, ${RB.id})`
  ok(recip.every((a) => a.status === 'issued') && tot(recip, 'base') === 24 && same(rcls.map((r) => r.integrity_class), ['legitimate_reciprocal']),
     'two creators in each other\'s Clique, flagged reciprocal and concentrated, earn with no hold (legitimate reciprocal)', rcls)
  const HV = await mk('highvolume'), Chv = await mk('busycreator', 'creator')
  await joinClique(HV, Chv, -0.1)
  await flag('consumption_velocity', HV, null, 10)
  const hv = await burst(HV, Chv, 10, 40)
  const hcls = await sql`select distinct integrity_class from sim.loyalty_awards where member_id = ${HV.id}`
  ok(hv.every((a) => a.status === 'issued') && tot(hv, 'base') === 160 && same(hcls.map((r) => r.integrity_class), ['legitimate_high_volume']),
     'a highly active genuine member (40 posts in a week, velocity flag) earns every base point with no hold (legitimate high volume)', { base: tot(hv, 'base'), hcls })

  // 6f. A suspicious case: corroborated signals hold; the founder releases one and declines another.
  const SU = await mk('suspect'), Cs = await mk('suspectcreator', 'creator')
  await joinClique(SU, Cs, -0.1)
  await flag('reciprocal_engagement', SU, Cs, 0.9)
  await flag('pair_concentration', SU, Cs, 0.9)
  await flag('referral_lockstep', SU, Cs, 1.05)
  const held = await burst(SU, Cs, 1, 3)
  ok(held.every((a) => a.status === 'pending_review' && a.review?.status === 'pending') && tot(held, 'pending_points') === 12 && tot(held, 'total') === 0,
     'corroborated signals (reciprocal, concentration and a referral lockstep) hold the awards for review: pending, not earned', held.map((a) => a.status))
  const rel = await as(F, 'app_founder_loyalty_resolve_hold', { p_award: held[0].award, p_decision: 'release', p_reason: 'Reviewed: genuine' })
  const decl = await as(F, 'app_founder_loyalty_resolve_hold', { p_award: held[1].award, p_decision: 'decline', p_reason: 'Confirmed collusion' })
  const declAns = await as(SU, 'app_loyalty_award', { p_post: held[1].post })
  ok(rel.status === 'issued' && rel.review?.status === 'released' && decl.status === 'rejected' && decl.review?.status === 'declined'
     && declAns.explanation_key === 'points_not_confirmed',
     'the founder releases one held award (issued) and declines another (not confirmed), each with a reason', { rel: rel.review, decl: decl.review })

  // 6g. An emergency pause: "earning paused", nothing pending, confirmed awards intact.
  const b0 = await as(L2, 'app_points_balance')
  await sql`select ops.set_loyalty_emergency(${ACTOR}, 'Journey: an earning pause', true, false, null, null)`
  const sumP = await as(L2, 'app_loyalty_summary')
  const paused = await view(L2, await lpost(Cw, 2.5), 2.51)
  const b1 = await as(L2, 'app_points_balance')
  await sql`select ops.set_loyalty_emergency(${ACTOR}, 'Journey: pause lifted', false, false, null, null)`
  ok(sumP.earning_status === 'earning_paused' && paused.status === 'not_awarded' && paused.explanation_key === 'earning_paused'
     && Number(paused.pending_points) === 0 && b1.balance === b0.balance && Number(b1.pending) === 0,
     'an emergency pause: the member sees earning paused; the view earns nothing and nothing is pending; confirmed points unchanged',
     { status: sumP.earning_status, paused: paused.explanation_key, before: b0.balance, after: b1.balance })

  // 6h. Round 3 (20270113000000): consistency rests on earlier qualified readings; safety; governance.
  if (governed) {
    // An open: a real session closed after under a second never qualifies and earns nothing.
    const O = await mk('opener'), Co = await mk('opencreator', 'creator')
    await as(O, 'app_follow', { p_creator: Co.id, p_source: null })
    await as(O, 'app_clique_add', { p_creator: Co.id })
    const op = await newPost(Co, 'A post this member only opens for a moment', null)
    const os = await as(O, 'app_reading_session_start', { p_post: op, p_request_id: randomUUID() })
    await sleep(900)
    const oe = await as(O, 'app_reading_session_end', { p_session: os.session, p_request_id: randomUUID(), p_intervals: [[0, 800]] })
    await as(O, 'app_like', { p_post: op }).catch(() => null)
    const oa = await attempt(O, 'app_loyalty_award', { p_post: op })
    const osum = await as(O, 'app_loyalty_summary')
    ok(oe.status !== 'qualified' && (!oa.ok || oa.data.status !== 'issued') && await ledgerOf(O) === 0 && osum.creators?.[0]?.progress?.status === 'building',
       'opening a post briefly (and liking it) earns nothing, records nothing and advances nothing', { end: oe.status, award: oa.ok ? oa.data.reason : oa.error })
    // A late reading of last week's post earns base only: the week it credits never pays its own bonus.
    const LT = await mk('late'), Cl = await mk('latecreator', 'creator')
    await joinClique(LT, Cl, -0.1)
    const lateAw = await view(LT, await lpost(Cl, 0.9), 1.1)
    const nextAw = await view(LT, await lpost(Cl, 1.2), 1.25)
    ok(Number(lateAw.base) === 4 && Number(lateAw.bonus) === 0 && Number(lateAw.boost?.basis?.credits) === 0 && Number(lateAw.progress?.credits) === 1
       && Number(nextAw.bonus) === 4,
       'a single late reading earns base only (the credit it creates pays nothing on itself); the next reading pays the +4 Points boost',
       { late: [lateAw.base, lateAw.bonus], next: nextAw.bonus })
    // A block is a safety removal: the member blocks a Clique creator and nothing about their earning is held against them.
    const BK = await mk('blocker'), Cb = await mk('blockedcreator', 'creator'), Cn = await mk('swapcreator', 'creator')
    await as(BK, 'app_follow', { p_creator: Cb.id, p_source: null })
    await as(BK, 'app_clique_add', { p_creator: Cb.id })
    await as(BK, 'app_block', { p_member: Cb.id })
    const [rm] = await sql`select removal_reason from social.clique_members where fan_id = ${BK.id} and creator_id = ${Cb.id}`
    const [{ exempt }] = await sql`select sim.loyalty_safety_exempt(sim.loyalty_config_current(), ${BK.id}, ${Cb.id}, m.removed_at, m.removal_reason, now()) as exempt
                                   from social.clique_members m where m.fan_id = ${BK.id} and m.creator_id = ${Cb.id}`
    await as(BK, 'app_follow', { p_creator: Cn.id, p_source: null })
    await as(BK, 'app_clique_add', { p_creator: Cn.id })
    const bp = await newPost(Cn, 'A fresh post after the block', null)
    const bs = await as(BK, 'app_reading_session_start', { p_post: bp, p_request_id: randomUUID() })
    await sleep(4500)
    await as(BK, 'app_reading_session_report', { p_session: bs.session, p_request_id: randomUUID(), p_intervals: [[0, 4000]] })
    const ba = await as(BK, 'app_loyalty_award', { p_post: bp })
    ok(rm?.removal_reason === 'blocked' && exempt === true && ba.status === 'issued',
       'blocking a Clique creator is a safety removal that costs no slot; the replacement earns at once', { reason: rm?.removal_reason, exempt, award: ba.status })
    // Emergency controls: an unrecorded actor is refused; a delegate's pause carries its review date to the member.
    const stranger = await sql`select ops.set_loyalty_emergency('someone.else', 'Not recorded', true, false, null, null)`.then(() => 'accepted', (e) => e.message)
    await sql`select ops.set_loyalty_emergency_until(${ACTOR}, 'Journey: a pause with a review date', true, false, null, null, now() + interval '2 days')`
    const [pev] = await sql`select authority, value ->> 'review_by' as review_by from sim.loyalty_control_events order by id desc limit 1`
    const psum = await as(L2, 'app_loyalty_summary')
    await sql`select ops.set_loyalty_emergency(${ACTOR}, 'Journey: pause lifted', false, false, null, null)`
    ok(stranger === 'not_authorized' && pev.authority === 'delegate' && pev.review_by && psum.earning_status === 'earning_paused'
       && psum.earning_status_review_by,
       'emergency controls: an unrecorded actor is refused; a delegate\'s pause is audited with a review date the member sees', { stranger, pev, review: psum.earning_status_review_by })
  }

  // =========================================================================
  // 8. Round 3, stream T (20270112000000): Ask, cultural community consent, Discover settings in the access copy
  const [{ tApplied }] = await sql`select to_regprocedure('public.app_my_personalisation_copy()') is not null as "tApplied"`
  if (tApplied) {
    const taxM = await as(M, 'app_taxonomy')
    const ask = (taxM.nodes ?? []).find((n) => n.id === 'pur.ask')
    const [{ snap }] = await sql`select taxonomy.classifier_snapshot() -> 'facets' -> 'purpose' ? 'pur.ask' as snap`
    ok(ask?.member_label === 'Asking for ideas or help' && snap === true,
       'the Ask purpose is offered to the classifier and shown to members as "Asking for ideas or help"', ask)
    const T1 = await mk('culture')
    const noCons = await attempt(T1, 'app_set_focus_areas', { p_selections: [{ id: 'goal.community.belonging.culture' }] })
    const community = await attempt(T1, 'app_set_focus_areas', { p_selections: [{ id: 'dim.community' }] })
    const [{ reach }] = await sql`select exists (select 1 from focus.member_selections where member_id = ${T1.id} and node_id = 'goal.community.belonging.culture') as reach`
    await as(T1, 'app_grant_focus_consent', { p_dimension: 'dim.community', p_consent_text: 'focus-consent-community-v1' })
    const withCons = await attempt(T1, 'app_set_focus_areas', { p_selections: [{ id: 'goal.community.belonging.culture' }, { id: 'dim.community' }] })
    await as(T1, 'app_withdraw_focus_consent', { p_dimension: 'dim.community' })
    const [{ left }] = await sql`select count(*)::int as left from focus.member_selections where member_id = ${T1.id} and node_id = 'goal.community.belonging.culture'`
    ok(!noCons.ok && /consent_required/.test(noCons.error) && community.ok && !reach && withCons.ok && left === 0,
       'Connect with my cultural community needs express consent even under Community (standard); choosing Community asks none and stores no aspiration; withdrawing removes it',
       { noCons: noCons.error, community: community.ok, withCons: withCons.ok, left })
    // The Discover settings in the member's own copy, and turning behavioural off on the deletion register.
    const [{ n0 }] = await sql`select count(*)::int as n0 from ops.deletion_register where kind = 'discover_settings' and target_id = ${T1.id}`
    await as(T1, 'app_set_discover_ranking_settings', { p_behavioural: true, p_perspectives: ['per.personal_experience'] })
    const copy = await as(T1, 'app_my_personalisation_copy')
    await as(T1, 'app_set_discover_ranking_settings', { p_behavioural: false, p_perspectives: [] })
    const [{ n1 }] = await sql`select count(*)::int as n1 from ops.deletion_register where kind = 'discover_settings' and target_id = ${T1.id}`
    const otherCopy = await as(O, 'app_my_personalisation_copy')
    ok(copy.discover_settings?.stored === true && copy.discover_settings?.behavioural === true && copy.discover_settings?.behavioural_since
       && copy.discover_settings?.perspectives?.[0]?.id === 'per.personal_experience' && Array.isArray(copy.focus?.consents) && copy.focus.consents.length >= 1
       && n1 === n0 + 1 && otherCopy.discover_settings?.stored !== true,
       'the member\'s data copy holds their Discover settings (behavioural since, perspectives) and focus consents; turning behavioural off is on the deletion register; nobody else sees it',
       { discover: copy.discover_settings, registered: n1 - n0 })
  }

  // =========================================================================
  // 9. Round 3, stream A (20270114000000): the classification gate fails closed, with the stand-in provider
  const [{ aApplied }] = await sql`select position('prices_not_set' in (select prosrc from pg_proc where oid = 'intel.gate(bigint)'::regprocedure)) > 0 as "aApplied"`
  if (aApplied) {
    const state = async () => (await sql`select intel.gate(0) ->> 'state' as s`)[0].s
    await drain()
    // Caps of zero: a cap reached. Nothing is classified and the stand-in is never asked.
    await as(F, 'app_founder_set_classification_settings', { p_daily_cap_usd: 0, p_monthly_cap_usd: 0, p_accept_threshold: 0.85, p_review_threshold: 0.7,
      p_shadow_mode: true, p_provider: 'stub', p_model: 'stub-keyword-v1', p_prompt_version: 'p0', p_taxonomy_version: '', p_reason: 'journey: caps of zero' })
    const capText = 'How I planned my first week as a team lead, step by step'
    const pCap = await newPost(C, capText, 'learning')
    calls.length = 0
    await drain()
    const capState = await state()
    const [capLabels] = await sql`select count(*)::int as n from intel.post_labels where post_id = ${pCap}`
    // An external provider name with its switch on, shadow mode on and no prices: refused before any call.
    await sql`update intel.settings set provider = 'anthropic', model = 'stand-in-external', daily_cap_usd = 5, monthly_cap_usd = 50,
                                        price_input_per_mtok_usd = 0, price_output_per_mtok_usd = 0, shadow_mode = true where id`
    externalCalls.length = 0
    await drain()
    const priceState = await state()
    const [priceLabels] = await sql`select count(*)::int as n from intel.post_labels where post_id = ${pCap}`
    ok(['monthly_cap_reached', 'daily_cap_reached'].includes(capState) && !calls.includes(capText) && capLabels.n === 0
       && priceState === 'prices_not_set' && externalCalls.length === 0 && priceLabels.n === 0,
       'fail closed: caps of zero stop the stand-in before any call; an external provider with no prices is refused (prices_not_set) and never asked',
       { capState, priceState, stub: calls.filter((t) => t === capText).length, external: externalCalls.length })
    // The caps set again with the stand-in: the waiting post is classified once.
    await classify(true, 'journey: caps back with the stand-in')
    calls.length = 0
    await drain()
    const [afterLabels] = await sql`select count(*)::int as n from intel.post_labels where post_id = ${pCap}`
    ok(await state() === 'ok' && calls.filter((t) => t === capText).length === 1 && afterLabels.n > 0,
       'with the caps set again and the stand-in, the waiting post is classified with one call', { calls: calls.length, labels: afterLabels.n })
  }

  // =========================================================================
  // 7. Home unchanged
  const homeOn = await home()
  await setSwitches(ROUND2, false)
  const homeOff = await home()
  await setSwitches(ROUND2, true)
  ok(same(homeBefore, homeOn) && same(homeOn, homeOff) && homeOn.length === 2,
     'Home is unchanged: the same chronological cards before, with every switch on, and with the round 2 switches off', homeOn.map((h) => h.id))
} finally {
  // Put back what the run changed, so it repeats on the same stack.
  for (const { u, id } of discoverPosts) await post('app_delete_post', { p_post: id }, token(u.id))
  await drain()
  await setSwitches(ROUND2, false)
  await resetLoyalty()
  const s = saved.classification
  await sql`update intel.settings set provider = ${s.provider}, model = ${s.model}, daily_cap_usd = ${s.daily_cap_usd}, monthly_cap_usd = ${s.monthly_cap_usd},
                                      price_input_per_mtok_usd = ${s.price_input_per_mtok_usd}, price_output_per_mtok_usd = ${s.price_output_per_mtok_usd}
                                  where id and (provider, model, daily_cap_usd, monthly_cap_usd, price_input_per_mtok_usd, price_output_per_mtok_usd)
                                        is distinct from (${s.provider}, ${s.model}, ${s.daily_cap_usd}, ${s.monthly_cap_usd}, ${s.price_input_per_mtok_usd}, ${s.price_output_per_mtok_usd})`
  await sql`update intel.settings set shadow_mode = ${s.shadow_mode} where id and shadow_mode is distinct from ${s.shadow_mode}`
  await sql`update intel.settings set proposal_limits = ${sql.json(saved.limits.proposal_limits)} where id and proposal_limits is distinct from ${sql.json(saved.limits.proposal_limits)}`
  console.log('      restored: round 2 switches off, loyalty-v0, no emergency control, legacy content awards restored, shadow mode and proposal limits as before; this run\'s Discover posts deleted')
}

console.log(`MVP-EXT journey: ${pass} passed, ${fail} failed`)
await sql.end()
process.exit(fail ? 1 : 0)
