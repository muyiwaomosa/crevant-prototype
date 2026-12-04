// Points reversal and member account deletion in a real browser, against a real LOCAL Supabase (database, Auth,
// the production security headers). Nothing is faked; what only an operator does (accounts, the moderator
// grant) is plain SQL, as in the other journeys.
//
//  1. A removed post reverses the points earned on it. Mia saves Cole's post in the browser (the "+X CP" float
//     is the ledger row); a moderator removes the post after Mia's report (app_report, app_mod_hide); Mia's save
//     is reversed by a new ledger row, the chip drops to the server's score and My Split's history shows the
//     reversal. (Original posts earn nothing under gam2-v1, so an author's own deletion has no award to reverse.)
//  2. Member account deletion: Dee asks to delete her account in Settings (Your data and privacy), the founder
//     confirms it in the Control Center, and the account is gone: no Auth user, profile, posts or follows, and
//     signing in is refused in the browser.
// Rewards are switched on with the founder's app_founder_set_rewards(false) and put back as they were.
// Run by scripts/e2e/auth-journey.sh.
const { journey } = require('./lib/stakeholder.cjs')

const J = journey('Reversal and deletion journey', 'Reversal-Deletion-Journey-42-pass')
const { APP, RUN, flat, sleep, check, step, sql, sqlEventually, screenChecks, person, createMember, tokenFor, rpc, founderAccount, signIn } = J

J.run(async (browser) => {
  const email = (k) => `rd-${k}-${RUN}@example.test`
  const user = (k) => `rd${k}${RUN}`
  const founder = await founderAccount()
  const tF = await tokenFor(founder.email)
  const wasPaused = sql('select paused from sim.reward_settings where id') === 't'
  const unpause = await rpc(tF, 'app_founder_set_rewards', { p_paused: false })
  check('the founder switches rewards on locally', unpause.status === 200 || unpause.status === 204)
  try {
    const cole = await createMember(email('c'), user('c'), 'Cole Creator')
    const mia = await createMember(email('m'), user('m'), 'Mia Member')
    const dee = await createMember(email('d'), user('d'), 'Dee Departing')
    if (sql(`select ops.moderator_active('${founder.id}')`) !== 't') sql(`select ops.grant_moderator('${founder.id}', 'reversal-deletion-journey', 'the founder moderates during the pilot')`)
    const tC = await tokenFor(email('c'))
    const tM = await tokenFor(email('m'))
    const tD = await tokenFor(email('d'))
    const removed = (await rpc(tC, 'app_create_post', { p_body: `A recipe I keep coming back to (${RUN})` })).body
    await rpc(tM, 'app_follow', { p_creator: cole })
    const ledger = (member, post, action) => sql(`select coalesce(string_agg(points::text, ',' order by id), '') from sim.points_ledger where member_id = '${member}' and post_id = '${post}' and action = '${action}'`)
    const score = async (token) => Number((await rpc(token, 'app_connection_progress')).body.score)
    const chip = async (page) => Number(await page.getByTestId('connection-score').getAttribute('data-value'))

    step('1. A removed post reverses the points earned on it')
    {
      const { ctx, page } = await person(browser)
      await signIn(page, email('m'))
      const card = page.getByTestId('post').filter({ hasText: `A recipe I keep coming back to (${RUN})` }).first()
      await card.waitFor()
      await card.getByRole('button', { name: 'Save', exact: true }).click()
      const float = card.getByTestId('cp-float')
      await float.waitFor({ timeout: 8000 })
      const saved = await sqlEventually(`select coalesce(sum(points), 0) from sim.points_ledger where member_id = '${mia}' and post_id = '${removed}' and action = 'save' and reverses is null`, '2')
      check('Mia\'s save earns points, shown as "+X CP" from the ledger row', Number(saved) > 0 && (await float.textContent()) === `+${saved} CP`, `${await float.textContent()} vs ${saved}`)
      const before = await score(tM)
      check('Mia\'s chip shows the server score', await page.waitForFunction((n) => Number(document.querySelector('[data-testid="connection-score"]')?.getAttribute('data-value')) === n, before, { timeout: 8000 }).then(() => true, () => false))
      // Mia reports the post; the moderator removes it.
      const report = await rpc(tM, 'app_report', { p_target_type: 'post', p_target_id: removed, p_reason: 'spam', p_details: 'Reversal journey report' })
      const reportId = sql(`select coalesce((select id::text from ops.content_reports where target_id = '${removed}' and reporter_id = '${mia}' order by created_at desc limit 1), '')`)
      check('Mia reports the post', report.status < 300 && reportId !== '', `${report.status} ${report.text || ''}`.slice(0, 160))
      const hide = await rpc(tF, 'app_mod_hide', { p_report: reportId, p_note: 'Removed in the reversal journey.' })
      check('a moderator removes the post', hide.status === 200 || hide.status === 204, JSON.stringify(hide.body).slice(0, 160))
      check('the post is removed (hidden and deleted)', sql(`select hidden_at is not null and deleted_at is not null from social.posts where id = '${removed}'`) === 't')
      const reversal = sql(`select coalesce(string_agg(l.points::text, ','), '') from sim.points_ledger l join sim.points_ledger o on o.id = l.reverses where o.member_id = '${mia}' and o.post_id = '${removed}' and o.action = 'save'`)
      check('Mia\'s save is reversed by a new ledger row (the original is kept)', reversal === `-${saved}` && ledger(mia, removed, 'save').split(',').length === 2, reversal)
      const after = await score(tM)
      check('Mia\'s server score drops by the reversed points', after === before - Number(saved), `${before} -> ${after}`)
      await page.reload()
      await page.getByTestId('connection-card').waitFor()
      check('Mia\'s chip shows the lower score', await page.waitForFunction((n) => Number(document.querySelector('[data-testid="connection-score"]')?.getAttribute('data-value')) === n, after, { timeout: 8000 }).then(() => true, () => false), String(await chip(page)))
      check('the removed post is gone from Home', (await page.getByTestId('post').filter({ hasText: `A recipe I keep coming back to (${RUN})` }).count()) === 0)
      await page.goto(`${APP}/app/split`)
      const hist = page.getByTestId('points-history')
      await hist.waitFor()
      check('My Split history shows the reversal as its own entry', flat(await hist.innerText()).includes(`-${saved}`), flat(await hist.innerText()).slice(0, 300))
      await screenChecks(page, 'My Split after a reversal')
      await ctx.close()
    }
    step('2. Member account deletion: asked in Settings, confirmed by the founder, then gone')
    {
      await rpc(tD, 'app_create_post', { p_body: `My last post here (${RUN})` })
      await rpc(tD, 'app_follow', { p_creator: cole })
      const { ctx, page } = await person(browser)
      await signIn(page, email('d'))
      await page.goto(`${APP}/app/settings`)
      await page.getByRole('link', { name: 'Your data and privacy' }).click()
      await page.waitForURL(`${APP}/app/privacy`)
      await page.getByRole('radio', { name: /Delete my account/ }).check()
      await page.getByTestId('deletion-consequences').waitFor()
      const send = page.getByRole('button', { name: 'Send request' })
      check('Send stays off until the member confirms', await send.isDisabled())
      await page.getByRole('checkbox').check()
      await screenChecks(page, 'the deletion request')
      await send.click()
      const open = await sqlEventually(`select status from ops.member_requests where member_id = '${dee}' and kind = 'deletion'`, 'open')
      check('the request is recorded as an open deletion', open === 'open', open)
      check('the account still exists until the founder confirms', sql(`select count(*) from auth.users where id = '${dee}'`) === '1')
      await ctx.close()

      const fp = (await person(browser)).page
      await signIn(fp, founder.email)
      await fp.goto(`${APP}/app/control`)
      const privacy = fp.getByTestId('privacy-requests-panel')
      await privacy.waitFor()
      const req = privacy.getByRole('listitem').filter({ hasText: `@${user('d')}` })
      await req.waitFor()
      await req.getByLabel('Type the username to confirm').fill(user('d'))
      await req.getByRole('button', { name: 'Delete this account' }).click()
      await privacy.getByText(/^Deleted\./).waitFor()
      check('the founder confirms and the account is deleted', true)
      check('no Auth user, profile, posts or follows remain', sql(`select (select count(*) from auth.users where id = '${dee}') + (select count(*) from public.profiles where id = '${dee}')
        + (select count(*) from social.posts where author_id = '${dee}') + (select count(*) from social.follows where follower_id = '${dee}')`) === '0')
      check('the deletion is in the request history', sql(`select e.action from ops.member_request_events e join ops.member_requests r on r.id = e.request_id where r.kind = 'deletion' order by e.id desc limit 1`) === 'account_deleted')

      const again = (await person(browser)).page
      await again.goto(`${APP}/sign-in?next=%2Fapp`)
      await again.getByLabel('Email address', { exact: true }).fill(email('d'))
      await again.getByLabel('Password', { exact: true }).fill(J.PASSWORD)
      await again.getByRole('button', { name: 'Sign in' }).click()
      await sleep(3000)
      check('signing in as the deleted member is refused', again.url().startsWith(`${APP}/sign-in`) && (await again.getByRole('alert').count()) > 0, again.url())
    }
  } finally {
    await rpc(tF, 'app_founder_set_rewards', { p_paused: wasPaused }).catch(() => null)
  }
})
