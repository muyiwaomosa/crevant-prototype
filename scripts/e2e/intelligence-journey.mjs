// SP-MVP-EXT-001 end-to-end intelligence journey, against a LOCAL Supabase
// stack only (run it through scripts/e2e/intelligence-journey.sh).
//
// Members act through PostgREST with their own signed tokens, exactly as the
// app does; the classifier worker is the real Edge Function module
// (supabase/functions/classify-posts/handler.ts, runWorker) with the stub
// provider and the service key, so claim, validate and write are the deployed
// path. Setup that only an operator or the SQL editor does (accounts,
// switches, a test advertiser) is plain SQL. Every run makes new members and
// posts, so it repeats on the same stack.
//
// Env: API_URL, DB_URL, SERVICE_ROLE_KEY, JWT_SECRET, SEED_DIR.
import { createHmac, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import postgres from 'postgres'
import { buildPayload, seedFiles } from '../taxonomy/load.mjs'
import { runWorker } from '../../supabase/functions/classify-posts/handler.ts'
import { stubProvider } from '../../supabase/functions/classify-posts/providers.ts'

const { API_URL, DB_URL, SERVICE_ROLE_KEY, JWT_SECRET, SEED_DIR } = process.env
for (const [k, v] of Object.entries({ API_URL, DB_URL, SERVICE_ROLE_KEY, JWT_SECRET, SEED_DIR })) {
  if (!v) throw new Error(`${k} is required`)
}
if (!/@(127\.0\.0\.1|localhost):/.test(DB_URL) || !/^http:\/\/(127\.0\.0\.1|localhost):/.test(API_URL)) {
  throw new Error('Refusing: the journey only runs against a local stack.')
}

const sql = postgres(DB_URL, { max: 1, onnotice: () => {} })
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

// The worker, as deployed, but with the stub provider wrapped to count calls.
const calls = []
const countingStub = { ...stubProvider, async classify(req, tax, model, prices) { calls.push(req.text); return stubProvider.classify(req, tax, model, prices) } }
const deps = {
  serviceRpc: async (fn, body) => {
    try {
      const r = await post(fn, body, SERVICE_ROLE_KEY)
      return r.ok ? { ok: true, data: r.data } : { ok: false, status: r.status, code: 'rpc_failed' }
    } catch { return { ok: false, status: 503, code: 'unavailable' } }
  },
  providers: { stub: countingStub },
  fallbackTaxonomy: null,
  workerKeyMatches: () => false,
  now: () => Date.now(),
  log: (event, detail) => console.log(`      worker log: ${event} ${JSON.stringify(detail ?? {})}`),
}

// ---------------------------------------------------------------------------
// Setup (operator steps)

const run = randomUUID().slice(0, 8)
const mk = (name) => ({ name, id: randomUUID() })
const F = mk('founder'), M = mk('member'), C = mk('creator'), R = mk('reader')
const everyone = [F, M, C, R]

console.log(`Intelligence journey, run ${run}`)
await sql`select set_config('request.jwt.claims', '', false)`
for (const u of everyone) {
  {
    await sql`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values (${u.id}, ${`ij-${run}-${u.name}@example.test`}, now(), '{}')`
  }
}
await sql`update ops.member_launch_settings set founder_user_id = ${F.id} where id`
for (const u of everyone) {
  await sql`update public.profiles set username = ${`ij_${run}_${u.name}`.slice(0, 30)}, display_name = ${`Journey ${u.name}`} where id = ${u.id}`
  await sql`select ops.grant_member_access(${u.id}, ${u === F ? 'founder' : u === C ? 'creator' : 'fan'}, 'intelligence-journey')`
}
await sql`update ops.feature_switches set enabled = true, updated_at = now()
          where feature in ('content_classification', 'creator_profiles', 'focus_areas', 'reading_sessions')`
await sql`update ops.media_settings set photos_enabled = true, photos_audience = 'members', photo_storage_cap_bytes = coalesce(photo_storage_cap_bytes, 2000000000), updated_by = 'intelligence-journey' where id`

// The founder: classification settings (stub, shadow mode on, caps with room).
await as(F, 'app_founder_set_classification_settings', {
  p_daily_cap_usd: 5, p_monthly_cap_usd: 50, p_accept_threshold: 0.85, p_review_threshold: 0.7, p_shadow_mode: true,
  p_provider: 'stub', p_model: 'stub-keyword-v1', p_prompt_version: 'p0', p_taxonomy_version: '', p_reason: 'intelligence journey',
})

// Earlier runs on this stack may have left jobs queued (a failed run): finish
// them first, so the counts below are this run's alone.
await runWorker(deps)

// 1. The draft taxonomy seed, through the loader, loaded and activated by the founder.
const { payload, errors } = buildPayload(seedFiles([SEED_DIR]).map((f) => ({ name: basename(f), text: readFileSync(f, 'utf8') })))
ok(errors.length === 0, 'the loader builds a payload from the draft seed', errors)
const [active] = await sql`select id, release from taxonomy.versions where status = 'active'`
if (active?.release === payload.release) {
  console.log(`      release ${payload.release} already active (version ${active.id}); not loaded again`)
} else {
  const vid = await as(F, 'app_founder_taxonomy_load', { p_payload: payload, p_reason: 'intelligence journey' })
  await as(F, 'app_founder_taxonomy_activate', { p_version: vid, p_reason: 'intelligence journey' })
}
const snap = (await sql`select taxonomy.classifier_snapshot() s`)[0].s
ok(snap?.version === payload.release && snap.facets.topic.includes('top.career_growth') && snap.facets.problem.includes('prb.career_stagnation')
   && same(snap.facets.outcome, []), `release ${payload.release} active; the classifier snapshot has its topics, purposes, problems and perspectives`,
   snap && { version: snap.version, sizes: Object.fromEntries(Object.entries(snap.facets).map(([k, v]) => [k, v.length])) })
const feats = await as(M, 'app_features')
ok(['content_classification', 'creator_profiles', 'focus_areas', 'reading_sessions'].every((k) => feats[k] === true), 'app_features names every switch, all on', feats)

// 2. A member: a sensitive focus area with consent, interests. The earlier intents answer is superseded by
// app_set_member_introduction (20270116000000): refused, and nothing is written.
let superseded = null
try { await as(M, 'app_set_focus_intents', { p_intents: ['itn.learn_grow', 'itn.connect_explore'] }) } catch (e) { superseded = e.message }
ok(/superseded/.test(superseded ?? ''), 'setting the earlier intents answer is refused as superseded', superseded)
let refused = null
try { await as(M, 'app_set_focus_areas', { p_selections: [{ id: 'dim.relationships' }] }) } catch (e) { refused = e.message }
ok(/consent/.test(refused ?? ''), 'a high-sensitivity focus area is refused without consent', refused)
await as(M, 'app_grant_focus_consent', { p_dimension: 'dim.relationships', p_consent_text: 'focus-consent-v1' })
const focus = await as(M, 'app_set_focus_areas', { p_selections: [{ id: 'dim.relationships' }, { id: 'goal.relationships.marriage.communicate', priority: true }, { id: 'dim.career' }] })
ok((focus.selections ?? []).length === 3, 'with consent, the member records focus areas (relationships, a marriage goal, career)', focus)
await as(M, 'app_set_profile_details', { p_identity: 'fan', p_bio: null, p_follow_reason: null, p_topics: ['learning', 'family'] })

// 3. A creator: purposes, subjects, a self-declared background.
const declared = await as(C, 'app_set_creator_profile', {
  p_profile: { purposes: ['pur.educate', 'shr.teaching'], subjects: ['int.learning', 'top.career_growth'], background: [{ type: 'bkg.professional', subject: 'top.career_growth' }] },
})
ok(declared.available && declared.background?.[0]?.self_declared === true && declared.background[0].verified === false,
   'the creator declares purposes, subjects and a self-declared, unverified background', declared)
const declaredBefore = await as(C, 'app_my_creator_profile')

// 4. Three posts: growth, birthday, a photo with no words.
const growthText = 'Three tips that got my promotion after years stuck at work'
const growth = (await as(C, 'app_create_post', { p_body: growthText, p_request_id: randomUUID() }))
const growthId = typeof growth === 'string' ? growth : growth?.id ?? growth?.post_id
const birthday = await as(C, 'app_create_post', { p_body: 'Happy birthday to my sister, we celebrated with cake and a party', p_request_id: randomUUID() })
const birthdayId = typeof birthday === 'string' ? birthday : birthday?.id ?? birthday?.post_id
const uploadId = randomUUID()
await sql`insert into social.media_uploads (id, user_id, kind, full_path, feed_path, status, width, height, full_bytes, feed_bytes, stored_at)
          values (${uploadId}, ${C.id}, 'photo', ${`${C.id}/${uploadId}.jpg`}, ${`${C.id}/${uploadId}-feed.jpg`}, 'stored', 1600, 1067, 300000, 90000, now())`
const photo = await as(C, 'app_create_post', { p_body: '', p_request_id: randomUUID(), p_media: uploadId, p_media_description: null })
const photoId = typeof photo === 'string' ? photo : photo?.id ?? photo?.post_id
for (const id of [growthId, birthdayId, photoId]) await as(C, 'app_set_post_topic', { p_post: id, p_topic: 'learning' })
const ours = [growthId, birthdayId, photoId]
const jobs0 = await sql`select post_id, status, reason from intel.classification_jobs where post_id = any(${ours}::uuid[])`
ok(jobs0.length === 3 && jobs0.every((j) => j.status === 'queued' && j.reason === 'publish'), 'publishing enqueues one job per post', jobs0)

// Before classification: what Discover, ads and rewards give.
const adv = randomUUID(), camp = randomUUID()
await sql`insert into ads.advertisers (id, name, website, offering, problem_solved, desired_outcome, customer_needs, objective, conversion_action, categories, status)
          values (${adv}, ${`Journey ${run}`}, 'https://journey.example', 'Courses', 'Stuck', 'Growth', 'Learning', 'sales', 'Buy', array['courses'], 'approved')`
await sql`insert into ads.campaigns (id, advertiser_id, name, status, placement, categories, context_topics, allow_general, starts_on, ends_on, headline, body, cta_label, landing_url)
          values (${camp}, ${adv}, ${`Journey ${run}`}, 'active', 'both', array['courses'], array['learning'], false, current_date, current_date + 30,
                  'Learn more', 'Courses', 'Shop', 'https://journey.example/c')`
const observe = async () => ({
  discover: (await as(M, 'app_discover_feed', { p_topic: null, p_limit: 30 })).map((p) => p.id ?? p.post_id),
  discoverLearning: (await as(M, 'app_discover_feed', { p_topic: 'learning', p_limit: 30 })).map((p) => p.id ?? p.post_id),
  adContent: await sql`select campaign_id, match, matched from ads.choose(${M.id}, 'content', 'learning')`,
  adFeed: await sql`select campaign_id, match, matched from ads.choose(${M.id}, 'feed', null)`,
  topics: await sql`select id, topic from social.posts where id = any(${ours}::uuid[]) order by id`,
  rewards: (await sql`select (select count(*) from sim.points_ledger)::int ledger, (select coalesce(sum(points), 0)::bigint from sim.points_ledger)::text points,
                             (select count(*) from sim.qualifications)::int qualifications, (select count(*) from sim.economy_events)::int economy`)[0],
})
const before = await observe()

// 5. The worker (the Edge Function's module, stub provider).
calls.length = 0
const sum1 = await runWorker(deps)
const ourCalls = calls.filter((t) => t === growthText || t.startsWith('Happy birthday'))
ok(sum1.state === 'ok' && ourCalls.length === 2 && !calls.some((t) => t.trim() === ''), 'the worker classifies two posts with the stub; the no-text photo makes no provider call',
   { sum1, calls: calls.length })
const labels = async (id) => (await sql`select facet, node_id, review_state, evidence from intel.post_labels where post_id = ${id} order by facet, node_id`)
const gl = await labels(growthId), bl = await labels(birthdayId), pl = await labels(photoId)
const ids = (ls, f) => ls.filter((l) => l.facet === f).map((l) => l.node_id)
ok(ids(gl, 'topic').includes('top.career_growth') && same(ids(gl, 'problem'), ['prb.career_stagnation']) && same(ids(gl, 'purpose'), ['pur.equip']),
   'growth post: topic career growth, problem career stagnation, purpose equip', gl)
ok(ids(bl, 'topic').includes('top.celebrations') && ids(bl, 'problem').length === 0, 'birthday post: topic celebrations and no problem label', bl)
const [pj] = await sql`select status, outcome, reasons from intel.classification_jobs where post_id = ${photoId}`
ok(pl.length === 0 && pj.outcome === 'unclassified' && (pj.reasons ?? []).includes('no_text'), 'the no-text photo is unclassified (no_text), with no labels', pj)
ok(gl.every((l) => ['accepted', 'needs_review'].includes(l.review_state)) && (await sql`select shadow_mode from intel.settings`)[0].shadow_mode,
   'labels are written in shadow mode', gl.map((l) => l.review_state))
const creatorView = await as(C, 'app_my_post_labels', { p_post: growthId })
ok(creatorView != null, 'the creator can see their own post labels', creatorView)

// 6. Separation: Discover, ads and rewards are identical after classification.
const after = await observe()
ok(same(before.discover, after.discover) && same(before.discoverLearning, after.discoverLearning), `Discover is identical before and after (${after.discover.length} and ${after.discoverLearning.length} posts)`)
ok(before.adContent.length === 1 && same(before.adContent, after.adContent) && same(before.adFeed, after.adFeed) && same(before.topics, after.topics),
   'ads matching and posts.topic are identical before and after', { before: before.adContent, after: after.adContent })
ok(same(before.rewards, after.rewards), 'rewards (ledger, points, qualifications, economy events) are identical before and after', after.rewards)

// 7. The observed creator profile.
const obs = await as(C, 'app_observed_creator_profile', { p_member: null })
const obsTopics = (obs.topics ?? []).map((t) => t.id)
ok(obs.available && obs.kind === 'observed' && obs.opt_in === 'pending_p18' && obsTopics.includes('top.career_growth') && obsTopics.includes('top.celebrations')
   && obs.live_posts === 3 && obs.classified_posts === 2 && !JSON.stringify(obs).includes('prb.'), 'the creator sees an observed profile from their live posts (no problems)', obs)
const obsF = await as(F, 'app_observed_creator_profile', { p_member: C.id })
ok(obsF.available && obsF.viewer === 'founder' && obsF.includes_shadow === true, 'the founder sees it, including shadow labels', { viewer: obsF.viewer, includes_shadow: obsF.includes_shadow })
const obsM = await post('app_observed_creator_profile', { p_member: C.id }, token(M.id))
ok(!obsM.ok || obsM.data?.available === false, 'another member cannot see it', obsM)
ok(same(await as(C, 'app_my_creator_profile'), declaredBefore), 'the declared creator profile is unchanged')

// 8. Edits: a small one does not re-enqueue; a material one does.
const jobCount = async (id) => Number((await sql`select count(*) c from intel.classification_jobs where post_id = ${id}`)[0].c)
const j0 = await jobCount(growthId)
await as(C, 'app_edit_post', { p_post: growthId, p_body: 'Three simple tips that got my promotion after years stuck at work', p_topic: 'learning' })
ok(await jobCount(growthId) === j0 && (await sql`select count(*) c from intel.classification_jobs where post_id = ${growthId} and status = 'queued'`)[0].c === '0',
   'a small edit (one word added) does not re-enqueue')
await as(C, 'app_edit_post', { p_post: growthId, p_body: 'Our weekend hiking trip in the mountains with old friends', p_topic: 'learning' })
const [mj] = await sql`select status, reason from intel.classification_jobs where post_id = ${growthId} order by id desc limit 1`
ok(mj.status === 'queued' && mj.reason === 'material_edit', 'a material edit re-enqueues', mj)
calls.length = 0
const sum2 = await runWorker(deps)
const gl2 = await labels(growthId)
ok(sum2.labelled >= 1 && !ids(gl2, 'topic').includes('top.career_growth') && ids(gl2, 'problem').length === 0, 'after reclassification the old labels are replaced', { sum2, gl2 })

// 9. Deleting a post cascades to its jobs and labels and leaves the profile.
await as(C, 'app_delete_post', { p_post: birthdayId })
const left = await sql`select (select count(*) from intel.post_labels where post_id = ${birthdayId})::int labels, (select count(*) from intel.classification_jobs where post_id = ${birthdayId})::int jobs`
const obs2 = await as(C, 'app_observed_creator_profile', { p_member: null })
ok(left[0].labels === 0 && left[0].jobs === 0 && !(obs2.topics ?? []).some((t) => t.id === 'top.celebrations') && obs2.live_posts === 2,
   'deleting the birthday post removes its labels and jobs, and the observed profile drops it', { left: left[0], topics: obs2.topics })

// 10. Reading: a Clique member reads the creator's post; a qualification, no award.
await as(R, 'app_follow', { p_creator: C.id, p_source: null })
await as(R, 'app_clique_add', { p_creator: C.id })
const rewardsBefore = (await observe()).rewards
const req = randomUUID()
const started = await as(R, 'app_reading_session_start', { p_post: growthId, p_request_id: req })
const session = started.session
await sleep(4500)
const rep = await as(R, 'app_reading_session_report', { p_session: session, p_request_id: randomUUID(), p_intervals: [[0, 4000]] })
const q = await sql`select rule_version, required_ms, visible_ms from sim.reading_qualifications where member_id = ${R.id} and post_id = ${growthId}`
const rewardsAfter = (await observe()).rewards
ok(rep.status === 'qualified' && q.length === 1, 'reading the Clique post for the rule\'s time creates one qualification', { rep, q })
ok(same(rewardsBefore, rewardsAfter), 'and awards nothing (ledger, points, qualifications and economy events unchanged)', { rewardsBefore, rewardsAfter })

console.log(`Intelligence journey: ${pass} passed, ${fail} failed`)
await sql.end()
process.exit(fail ? 1 : 0)
