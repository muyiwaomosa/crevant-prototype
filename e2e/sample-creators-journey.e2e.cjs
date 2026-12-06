// SP-ACT-001 R2.5: Splitpost-managed sample creators as a member meets them,
// in a real browser against a LOCAL Supabase (real Auth, Postgres and RLS,
// migration 20270121000000), with the production security headers. No
// page.route fakes of Supabase and no demo mode.
//
//  1. Setup (as the database owner, exactly as docs/sp-act-001/SAMPLE-CREATORS.md
//     describes): a confirmed account is provisioned as a sample creator, one
//     reviewed post is queued and the worker publishes it; the queue's paused
//     state is put back as it was.
//  2. A member signs in; app_sample_creators names the sample creator to her.
//  3. The sample creator's profile: the "Sample creator, run by Splitpost"
//     badge, its screen-reader text, the disclosure and its link to About
//     sample creators. She follows it, as anyone else.
//  4. Home: the post's header carries the badge; a genuine member's post doesn't.
//  5. Help links to About sample creators; the page says what they are.
//  6. Retirement (D11): the creator retires and disappears from the member's
//     view; nothing else changes. Run last, so later journeys never see it.
// WCAG 2.2 AA at 390 and 320 px on the profile, Home and the About page, no
// sideways scrolling, no CSP violations or console errors.
// Run by scripts/e2e/auth-journey.sh.
const { journey } = require('./lib/stakeholder.cjs')

const J = journey('Sample creators journey', 'Sample-Creators-Journey-42')
const { APP, API, RUN, flat, check, step, sql, sqlEventually, screenChecks, person, createMember, tokenFor, rpc, signIn, nav } = J

const ACTOR = 'e2e-sample-creators'
const BADGE = 'Sample creator, run by Splitpost'

J.run(async (browser) => {
  const email = (k) => `scj-${k}-${RUN}@example.test`
  const username = `sample_e2e${RUN}`
  const displayName = 'Rowan Hale'
  const body = `Three ways with slow-roasted tomatoes ${RUN}`

  // ---------------------------------------------------------------------------
  step('1. Setup: provision a sample creator and publish one reviewed post (owner, local only)')
  // A confirmed account that never joined as a member (no access, no registration).
  const created = await fetch(`${API}/auth/v1/admin/users`, {
    method: 'POST',
    headers: { apikey: process.env.SERVICE_ROLE_KEY, Authorization: `Bearer ${process.env.SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email('s'), password: J.PASSWORD, email_confirm: true }),
  }).then((r) => r.json())
  const s = created.id
  // A subject of the active taxonomy with no active sample creator yet, or (no taxonomy active) one of this run's own.
  const topic =
    sql(`select coalesce((select n.id from taxonomy.nodes n
          where taxonomy.active_version() is not null and n.version_id = taxonomy.active_version() and n.kind = 'interest'
            and taxonomy.selectable_subject(n.version_id, n.id)
            and not exists (select 1 from ops.managed_accounts m where m.kind = 'sample_creator' and m.retired_at is null and m.topic = n.id)
          order by n.id limit 1), '')`) || (sql('select taxonomy.active_version() is null') === 't' ? `int.e2e${RUN}` : '')
  if (!topic) throw new Error('every subject of the active taxonomy already has a sample creator')
  sql(`select ops.provision_sample_creator('${ACTOR}', '${s}', '${topic}', '${username}', '${displayName}', 'A Splitpost-managed sample creator about everyday cooking.', 'R2.5 browser journey')`)
  check('the account is a sample creator, not a member', sql(`select count(*) from ops.managed_accounts where user_id = '${s}' and kind = 'sample_creator'`) === '1'
    && sql(`select count(*) from ops.member_access where user_id = '${s}'`) === '0')

  const wasPaused = sql('select paused from ops.sample_publishing') === 't'
  sql(`select ops.sample_queue_add('${ACTOR}', 'e2e-${RUN}', 'Reviewer', jsonb_build_array(jsonb_build_object(
         'key', 'e2e-${RUN}-1', 'account_topic', '${topic}', 'scheduled_at', now() - interval '1 minute', 'body', '${body}')), 'R2.5 browser journey')`)
  try {
    if (wasPaused) sql(`select ops.sample_queue_resume('${ACTOR}', 'R2.5 browser journey: publish one post')`)
    sql('select ops.publish_due_sample_posts(10)')
  } finally {
    if (wasPaused) sql(`select ops.sample_queue_pause('${ACTOR}', 'R2.5 browser journey: back as it was')`)
  }
  const postId = sql(`select coalesce(post_id::text, '') from ops.sample_post_queue where content_key = 'e2e-${RUN}-1' and status = 'published'`)
  check('the worker published the reviewed post', postId !== '', sql(`select status || ' ' || coalesce(last_error, '') from ops.sample_post_queue where content_key = 'e2e-${RUN}-1'`))
  check('the queue is paused or running exactly as before', (sql('select paused from ops.sample_publishing') === 't') === wasPaused)

  // A genuine member's post beside it, for contrast.
  const g = await createMember(email('g'), `scjg${RUN}`, 'Gale Genuine')
  const gToken = await tokenFor(email('g'))
  const genuineBody = `Bread for the week, genuinely ${RUN}`
  await rpc(gToken, 'app_create_post', { p_body: genuineBody })

  try {
    // -------------------------------------------------------------------------
    step('2. A member signs in; the database names the sample creator to her')
    await createMember(email('m'), `scjm${RUN}`, 'Mina Member')
    const mToken = await tokenFor(email('m'))
    const list = await rpc(mToken, 'app_sample_creators')
    check('app_sample_creators answers a member with the sample creator', list.status === 200 && (list.body || []).some((r) => r.user_id === s && r.topic === topic), JSON.stringify(list.body).slice(0, 200))
    check('it never names a genuine member', !(list.body || []).some((r) => r.user_id === g))
    await rpc(mToken, 'app_follow', { p_creator: g })
    const mina = await person(browser)
    await signIn(mina.page, email('m'))

    // -------------------------------------------------------------------------
    step('3. The sample creator’s profile: badge, disclosure, About link; following works as for anyone')
    await mina.page.goto(`${APP}/app/u/${username}`)
    const identity = mina.page.getByTestId('profile-identity')
    await identity.getByRole('heading', { name: displayName }).waitFor()
    const badge = identity.getByTestId('sample-creator-badge')
    await badge.waitFor()
    check('the profile header shows the badge', flat(await badge.innerText()).startsWith(BADGE), await badge.innerText())
    check('screen readers hear it is a Splitpost-managed fictional account', flat(await badge.textContent()) === `${BADGE}: a Splitpost-managed fictional account`, await badge.textContent())
    const note = mina.page.getByTestId('sample-creator-disclosure')
    check('the disclosure says it is fictional, run by Splitpost, and does not comment or reply', /fictional sample creator, run by Splitpost/.test(flat(await note.innerText())) && /doesn’t comment or reply/.test(flat(await note.innerText())))
    check('the disclosure says points are simulated with no monetary value', /simulated and have no monetary value/.test(flat(await note.innerText())))
    await screenChecks(mina.page, 'a sample creator’s profile')
    await mina.page.getByTestId('profile-actions').getByRole('button', { name: /^Follow/ }).first().click()
    check('the member follows the sample creator, as anyone else', (await sqlEventually(`select count(*) from social.follows where creator_id = '${s}' and follower_id = (select id from auth.users where email = '${email('m')}')`, '1')) === '1')
    await note.getByRole('link', { name: 'About sample creators' }).click()
    await mina.page.waitForURL(`${APP}/app/about/sample-creators`)
    // The route renders after the URL changes: wait for the page, then check its one heading.
    const aboutHeading = mina.page.getByRole('heading', { level: 1, name: 'About sample creators' })
    const aboutShown = await aboutHeading.waitFor({ timeout: 15000 }).then(() => true, () => false)
    check('the disclosure links to About sample creators', aboutShown && (await aboutHeading.count()) === 1)

    // -------------------------------------------------------------------------
    step('4. Home: the sample creator’s post carries the badge; a genuine member’s does not')
    await nav(mina.page).getByTitle('Home').click()
    const samplePost = mina.page.getByTestId('post').filter({ hasText: body })
    await samplePost.first().waitFor({ timeout: 15000 })
    check('the post header shows the badge', flat(await samplePost.first().locator('header').getByTestId('sample-creator-badge').innerText()).startsWith(BADGE))
    const genuinePost = mina.page.getByTestId('post').filter({ hasText: genuineBody })
    await genuinePost.first().waitFor({ timeout: 15000 })
    check('a genuine member’s post has no badge', (await genuinePost.first().getByTestId('sample-creator-badge').count()) === 0)
    await screenChecks(mina.page, 'Home with a sample creator’s post')
    await mina.page.goto(`${APP}/app/post/${postId}`)
    await mina.page.getByTestId('post').first().waitFor()
    check('the post’s own page shows the badge', (await mina.page.getByTestId('post').first().getByTestId('sample-creator-badge').count()) === 1)

    // -------------------------------------------------------------------------
    step('5. Help links to About sample creators; the page says what they are')
    await mina.page.goto(`${APP}/app/help`)
    const help = mina.page.getByTestId('help-sample-creators')
    await help.waitFor()
    await help.click()
    await mina.page.waitForURL(`${APP}/app/about/sample-creators`)
    const about = flat(await mina.page.getByTestId('about-sample-creators').innerText())
    check('About says they are fictional and run by Splitpost', /fictional accounts created and run by Splitpost/.test(about))
    check('About says they do not comment or reply', /Sample creators don’t comment or reply/.test(about))
    check('About says points are simulated, with no monetary value, and cannot be redeemed', /no monetary value and cannot be redeemed/.test(about))
    check('About makes no promise about balances', !/convert|cash out|withdraw/i.test(about))
    await screenChecks(mina.page, 'About sample creators')
  } finally {
    // -------------------------------------------------------------------------
    step('6. Retirement: the sample creator leaves the member views (and every later journey)')
    sql(`select ops.retire_sample_creator('${ACTOR}', '${s}', 'R2.5 browser journey done')`)
  }
  const mToken = await tokenFor(email('m'))
  const after = await rpc(mToken, 'app_sample_creators')
  check('a retired sample creator is no longer listed', after.status === 200 && !(after.body || []).some((r) => r.user_id === s))
  check('the member keeps her follow (retirement deletes nothing)', sql(`select count(*) from social.follows where creator_id = '${s}'`) === '1')
})
