// Stakeholder journey 1: the CREATOR, as one continuous story through the real
// UI, in a real browser against a LOCAL Supabase with real Auth, real email
// (Mailpit) and the production security headers. It crosses the engines a
// creator touches: registration and onboarding, content, relationships
// (follows and the Clique), invitations and referrals, intelligence, and the
// simulated money model.
//
//  1. Cleo registers through a founder invitation link and confirms her email.
//  2. First run: her interests, then Discover (nobody is asked whether they
//     create or consume, BL-005; SP-ACT-001 R1.10); her bio in Edit profile.
//  3. Creator setup on Profile: up to 3 posting topics (a fourth is not
//     possible, in the page or in the database).
//  4. Her first post: the first-post guide shows before it, then not again.
//  5. She copies her personal invitation link.
//  6. Nia registers through that link, sees "You're here because of" Cleo,
//     and follows her by choice; she joins Cleo's Clique, opens and comments.
//  7. Cleo strengthens the relationship: she sees who joined, follows Nia back
//     and adds her to her own Clique.
//  8. Attention, Retention and Money faces reflect the new follower, checked
//     against the database.
//  9. Simulated earnings: the founder records simulated content revenue; Cleo's
//     Money face shows her share labelled Simulated, actual income $0.00, and
//     no allocation percentages.
// WCAG 2.2 AA at 320 and 390 px on key screens, no sideways scrolling, no CSP
// violations. Run by scripts/e2e/auth-journey.sh.
const { journey } = require('./lib/stakeholder.cjs')
const { openPhotos, closePhotos, attachPhoto } = require('./lib/visual-post.cjs')

// The composer's topic (SP-UX-003 UX-03): "Choose a topic" opens the sheet; a tile under All topics chooses it.
async function pickTopic(page, name) {
  const picker = page.getByTestId('subject-picker')
  await picker.getByRole('button', { name: /^Choose a topic/ }).click()
  // The sheet is drawn at the top of the page (a portal), not inside the picker.
  await page.getByRole('dialog', { name: 'Choose a topic' }).getByRole('region', { name: 'All topics' }).getByRole('button', { name }).first().click()
}

const J = journey('Creator journey', 'Creator-Journey-42-pass')
const { APP, RUN, flat, check, step, sql, sqlEventually, screenChecks, person, createMember, tokenFor, rpc, founderAccount, signIn, registerThrough, nameStep, finishInterests, topicButton, idOf, nav } = J

J.run(async (browser) => {
  const emailC = `sc-c-${RUN}@example.test`
  const emailN = `sc-n-${RUN}@example.test`
  const userC = `scc${RUN}`
  const userN = `scn${RUN}`
  sql("select ops.set_registration_settings('stakeholder-creator', 'journey: open', false, 200, 25, 5)")
  const invite = sql("select ops.create_invitation_link('stakeholder-creator', 'creator', 1)")
  const founder = await founderAccount()

  // ---------------------------------------------------------------------------
  step('1. Cleo registers through a founder invitation link')
  const cleo = await person(browser)
  await cleo.ctx.grantPermissions(['clipboard-read', 'clipboard-write'])
  await cleo.page.goto(`${APP}/register/${invite}`)
  await cleo.page.getByTestId('register-form').waitFor()
  await screenChecks(cleo.page, 'the registration page')
  const { subject } = await registerThrough(cleo.page, `${APP}/register/${invite}`, emailC)
  check('the confirmation email comes from Splitpost', /Splitpost/.test(subject))
  const c = idOf(emailC)
  check('membership comes from the invitation link (creator cohort)', sql(`select cohort || '|' || status from ops.member_access where user_id = '${c}'`) === 'creator|active')
  check('the registration is an invitation, with no referrer', sql(`select kind || '|' || coalesce(referrer_id::text, 'none') from ops.registrations where user_id = '${c}'`) === 'invitation|none')

  // ---------------------------------------------------------------------------
  step('2. First run: interests, then Discover (one experience for everyone); about you later, in Edit profile')
  await nameStep(cleo.page, userC, 'Cleo Creator')
  await cleo.page.getByRole('heading', { name: 'What are you into?' }).waitFor()
  check('nobody is asked whether they create or consume', (await cleo.page.getByRole('radio', { name: /Share my own work/ }).count()) === 0)
  await screenChecks(cleo.page, 'setup, your interests')
  for (const t of ['Food & cooking', 'Travel', 'Books & writing']) await topicButton(cleo.page, t).click()
  check('the interests step is the second of three setup screens (the photo step is last and optional)', (await cleo.page.getByText('Step 2 of 3: Your interests').count()) === 1)
  // SP-ACT-001 R1.10: first run ends here and lands on Discover.
  await finishInterests(cleo.page, 'continue')
  await J.sleep(500)
  check('a founder link names no inviter, so no "You\'re here because of" card', (await cleo.page.getByTestId('inviter-card').count()) === 0)
  check('nobody was followed on Cleo\'s behalf', sql(`select count(*) from social.follows where follower_id = '${c}'`) === '0')
  check('first run ends on Discover, with no explainer, welcome cards or tour',
    cleo.page.url() === `${APP}/app/discover` && (await cleo.page.getByRole('heading', { name: 'How My Split works' }).count()) === 0 && (await cleo.page.getByTestId('app-tour').count()) === 0)
  await screenChecks(cleo.page, 'Discover after first run')
  // About you moved out of first run: Edit profile has it.
  await cleo.page.goto(`${APP}/app/profile?edit=1`)
  await cleo.page.getByLabel('Short bio').fill('Home cook sharing weeknight recipes.')
  await cleo.page.getByLabel('Why should people follow you?').fill('A new 20-minute dinner every week.')
  await cleo.page.getByRole('button', { name: 'Save details' }).click()
  await cleo.page.getByText('Saved.', { exact: true }).waitFor()
  check('the interests and bio are saved',
    sql(`select (select string_agg(topic, ',' order by topic) from social.member_topics where user_id = d.user_id) || '|' || (d.bio is not null) from social.profile_details d where d.user_id = '${c}'`) === 'books,food,travel|true')
  check('everyone is offered the same first post', (await cleo.page.getByRole('link', { name: 'Set up my creator profile' }).count()) === 0)

  // ---------------------------------------------------------------------------
  step('3. One profile for everyone: no separate creator setup; the server still caps posting topics')
  check('the server still refuses more than three posting topics', await (async () => {
    const r = await rpc(await tokenFor(emailC), 'app_set_creator_topics', { p_topics: ['food', 'travel', 'family', 'music'] })
    return r.status >= 400 && /too_many_posting_topics/.test(JSON.stringify(r.body))
  })())

  // ---------------------------------------------------------------------------
  step('4. The first post, with the first-post guide before it')
  // SP-PRODUCT-007 (visual first): the first post has a photo; its caption is the text below.
  openPhotos(sql)
  // The app reads photo availability when it loads: load it again now that photos are open.
  await cleo.page.reload()
  await nav(cleo.page).getByTitle('Create').click()
  await cleo.page.waitForURL(`${APP}/app/new`)
  const guide = cleo.page.getByTestId('first-post-guide')
  await guide.waitFor()
  check('the first-post guide shows before the first post', /Your first post/.test(await guide.innerText()))
  await screenChecks(cleo.page, 'Create with the first-post guide')
  const postText = `Tonight: a 20-minute lemon pasta ${RUN}`
  await cleo.page.getByLabel('Write a post').fill(postText)
  await attachPhoto(cleo.page)
  await pickTopic(cleo.page, /^Food/)
  await cleo.page.getByRole('button', { name: 'Publish', exact: true }).click()
  // SP-UX-002 UX-46: Home, then View post in the confirmation.
  await cleo.page.waitForURL(`${APP}/app`)
  await cleo.page.getByRole('button', { name: 'View post' }).click()
  await cleo.page.waitForURL(/\/app\/post\//)
  await cleo.page.getByTestId('post-topic').waitFor()
  const post = sql(`select id from social.posts where author_id = '${c}' and body = '${postText}'`)
  check('the post is published with its topic', !!post && sql(`select topic from social.posts where id = '${post}'`) === 'food')
  await cleo.page.goto(`${APP}/app/new`)
  await cleo.page.getByLabel('Write a post').waitFor()
  await J.sleep(500)
  check('the first-post guide does not show again once she has posted', (await cleo.page.getByTestId('first-post-guide').count()) === 0)
  closePhotos(sql)

  // ---------------------------------------------------------------------------
  step('5. Cleo copies her personal invitation link (My Split)')
  await cleo.page.goto(`${APP}/app/split#invite`)
  await cleo.page.getByTestId('referral-link').waitFor()
  await cleo.page.getByRole('button', { name: 'Copy link' }).click()
  await cleo.page.getByRole('button', { name: 'Copied' }).waitFor()
  const link = await cleo.page.evaluate(() => navigator.clipboard.readText())
  const code = (link.match(/\/register\/([0-9a-f]{16})$/) || [])[1]
  check('the copied link is her personal link on this site', link.startsWith(`${APP}/register/`) && !!code)
  check('the link is Cleo\'s own referral link in the database', sql(`select count(*) from ops.registration_links where code = '${code}' and kind = 'referral' and owner_id = '${c}'`) === '1')

  // ---------------------------------------------------------------------------
  step('6. Nia joins through Cleo\'s link, sees who invited her, and follows by choice')
  const nia = await person(browser)
  await registerThrough(nia.page, link, emailN)
  const n = idOf(emailN)
  check('Nia is attributed to Cleo as a referral', sql(`select kind || '|' || referrer_id from ops.registrations where user_id = '${n}'`) === `referral|${c}`)
  await nameStep(nia.page, userN, 'Nia New')
  await nia.page.getByRole('heading', { name: 'What are you into?' }).waitFor()
  await topicButton(nia.page, 'Food & cooking').click()
  // SP-ACT-001 R1.10: who invited her is on Discover, where first run lands.
  await finishInterests(nia.page, 'continue')
  const inviter = nia.page.getByTestId('inviter-card')
  await inviter.waitFor()
  const card = flat(await inviter.innerText())
  check('Discover shows "You\'re here because of" Cleo', card.includes("You're here because of") && card.includes('Cleo Creator') && card.includes(`@${userC}`), card)
  check('nothing is followed until Nia chooses', sql(`select count(*) from social.follows where follower_id = '${n}'`) === '0')
  await screenChecks(nia.page, 'Discover with who invited you')
  await inviter.getByRole('button', { name: 'Follow Cleo Creator' }).click()
  await inviter.getByText("You're following Cleo Creator.").waitFor()
  check('Nia now follows Cleo, by her own choice', sql(`select count(*) from social.follows where follower_id = '${n}' and creator_id = '${c}'`) === '1')
  // Founder decision (Nov 25, 20261215000000): bringing someone to your own profile earns
  // recognition points, never redeemable referral points; once per referred member.
  check('bringing Nia to her own profile earns Cleo recognition only: 20 points, not redeemable, nothing waiting for review',
    sql(`select string_agg(action || ':' || points || ':' || redeemable || ':' || status, ',') from sim.points_ledger where member_id = '${c}'`) === 'own_audience_referral:20:false:recognized')
  // She keeps Cleo close, opens the post from her Following feed and comments.
  await nia.page.goto(`${APP}/app/u/${userC}`)
  await nia.page.getByRole('button', { name: 'Join Clique (Cleo Creator)' }).click()
  await nia.page.getByRole('button', { name: 'In your Clique (Cleo Creator, tap to remove)' }).waitFor()
  check('Nia added Cleo to her Clique', sql(`select count(*) from social.clique_members where fan_id = '${n}' and creator_id = '${c}' and removed_at is null`) === '1')
  await nia.page.goto(`${APP}/app`)
  await nia.page.getByTestId('post').filter({ hasText: postText }).first().getByTestId('post-permalink').click() // SP-UX-001: the card's time opens the post page (comments open inline on the card)
  await nia.page.waitForURL(`${APP}/app/post/${post}`)
  await nia.page.getByLabel('Write a comment').fill('Made this tonight with my kids and it was a hit, thank you Cleo!')
  await nia.page.getByRole('button', { name: 'Comment' }).click()
  await nia.page.getByTestId('comment').filter({ hasText: 'it was a hit' }).waitFor()
  check('opening the post is recorded once', await sqlEventually(`select count(*) from social.post_opens where viewer_id = '${n}' and post_id = '${post}'`, '1') === '1')

  // ---------------------------------------------------------------------------
  step('7. Cleo strengthens the relationship: who joined, follow back, her own Clique')
  // Nov 28: the audience is part of Your Insights (SP-UX-003 UX-07: its Audience view).
  await cleo.page.goto(`${APP}/app/insights`)
  await cleo.page.getByTestId('hub-audience-followers').getByTestId('metric-value').waitFor()
  check('one person joined through her link', sql(`select count(*) from ops.registrations where referrer_id = '${c}'`) === '1')
  const audience = flat(await cleo.page.getByTestId('hub-view-audience').innerText())
  check('Your audience: 1 follower, 1 in her Clique', /Followers 1 .*Clique members 1/.test(audience), audience)
  await cleo.page.goto(`${APP}/app/u/${userN}`)
  await cleo.page.getByRole('button', { name: 'Follow Nia New' }).click()
  await cleo.page.getByTestId('follow-confirmation').getByRole('button', { name: 'Join Clique (Nia New)' }).click()
  await cleo.page.getByRole('button', { name: 'In your Clique (Nia New, tap to remove)' }).waitFor()
  await cleo.page.goto(`${APP}/app/clique`)
  const myClique = cleo.page.getByRole('region', { name: 'My Clique' })
  await myClique.getByRole('link', { name: 'Nia New' }).first().waitFor()
  check('Nia is in Cleo\'s Clique, as a connection both ways', sql(`select count(*) from social.clique_members where ((fan_id = '${c}' and creator_id = '${n}') or (fan_id = '${n}' and creator_id = '${c}')) and removed_at is null`) === '2')
  await screenChecks(cleo.page, 'Your Clique')

  // ---------------------------------------------------------------------------
  step('8. Attention, Retention and Money reflect the new follower')
  // Optional, for a person to look at (SHOTS=<directory>); never in CI.
  if (process.env.SHOTS) {
    const shot = async (url, name, ready) => {
      await cleo.page.goto(url)
      await ready.waitFor()
      await cleo.page.getByText(/^Checking your profile|^Loading/).first().waitFor({ state: 'detached' }).catch(() => {})
      await cleo.page.waitForLoadState('networkidle')
      await cleo.page.waitForTimeout(300)
      await cleo.page.screenshot({ path: require('node:path').join(process.env.SHOTS, `${name}-desktop.png`) })
      await cleo.page.setViewportSize({ width: 390, height: 844 })
      await cleo.page.waitForTimeout(300)
      await cleo.page.screenshot({ path: require('node:path').join(process.env.SHOTS, `${name}-phone.png`) })
      await cleo.page.setViewportSize({ width: 1280, height: 900 })
    }
    await shot(`${APP}/app/profile`, 'profile-own', cleo.page.getByTestId('profile-counts'))
    await shot(`${APP}/app/u/${userN}`, 'profile-public', cleo.page.getByTestId('profile-counts'))
    const main = cleo.page.locator('main').first()
    for (const [route, name] of [['/app', 'home'], ['/app/clique', 'clique'], ['/app/discover', 'discover'], ['/app/new', 'create'], ['/app/split', 'my-split']]) {
      await shot(`${APP}${route}`, name, main)
    }
    // Your Insights: one page (Nov 28).
    await shot(`${APP}/app/insights`, 'insights', cleo.page.getByTestId('hub-views'))
  }
  await cleo.page.goto(`${APP}/app/profile`)
  await screenChecks(cleo.page, 'Your profile (P1)')
  await cleo.page.goto(`${APP}/app/insights`)
  await cleo.page.getByTestId('hub-views').waitFor()
  await cleo.page.getByTestId('hub-followers-reached').getByTestId('metric-value').waitFor()
  const followers = sql(`select count(*) from social.follows where creator_id = '${c}'`)
  const aud = flat(await cleo.page.getByTestId('hub-view-audience').innerText())
  // One follower who saw a post, one new follower (Other): both below the privacy minimum, so neither is a figure.
  check('Audience: her one follower who saw a post reads "Fewer than 5"; no follow source is broken down', followers === '1' && /Followers who saw a post .*Fewer than 5/.test(aud) && !/Other 1/.test(aud), aud)
  await screenChecks(cleo.page, 'Your Insights')
  const tr = flat(await cleo.page.getByTestId('hub-view-content').innerText())
  const connections = sql(`select count(*) from ops.connections(ops.week_start(now()), now()) where creator = '${c}'`)
  check('Content: this week\'s engaged followers match the database (1, below 5)', connections === '1' && /Engaged followers this week Fewer than 5/.test(tr), `${connections}: ${tr.slice(0, 160)}`)
  check('Audience: 1 in her Clique, as in the database', /Clique members 1/.test(aud) && sql(`select social.is_active_supporter('${n}', '${c}')`) === 't', aud.slice(0, 300))
  // SP-UX-001 UX-20: earnings are in My Split only; Insights links there (a link-out labelled Simulated, no amount).
  check('Insights has no money section before or after any revenue', (await cleo.page.getByTestId('money-face').count()) === 0 && !/Actual income|\$[0-9]/.test(flat(await cleo.page.locator('main').innerText())))

  // ---------------------------------------------------------------------------
  step('9. Simulated earnings: the founder records simulated revenue; Cleo understands her share')
  const month = sql("select to_char(date_trunc('month', now()) - interval '1 month', 'YYYY-MM')")
  {
    const fay = await person(browser)
    await signIn(fay.page, founder.email)
    await fay.page.goto(`${APP}/app/split`)
    await fay.page.getByRole('link', { name: 'Founder: review referrals and rewards' }).click()
    await fay.page.getByRole('button', { name: 'Record simulated revenue' }).waitFor()
    await fay.page.getByLabel('Month').fill(month)
    await fay.page.getByLabel('Creator username').fill(userC)
    await fay.page.getByLabel('Net amount ($)').fill('50')
    await fay.page.getByLabel('Note').fill('Creator journey: content campaign')
    await fay.page.getByRole('button', { name: 'Record simulated revenue' }).click()
    await fay.page.getByText(`Recorded $50.00 of simulated content advertising for ${month}.`).waitFor()
    await fay.ctx.close()
  }
  const share = sql(`select (sim.split('content_ad', 5000)).creator_cents`)
  check('the database gives Cleo the creator share of $50.00 (2000 cents)', share === '2000' && sql(`select sum(net_cents) from sim.revenue_entries where creator_id = '${c}'`) === '5000')
  // Nov 28: the simulated share is a reward, so it is in My Split; Insights keeps actual income.
  await cleo.page.goto(`${APP}/app/split#earnings`)
  const earn = cleo.page.getByTestId('simulated-earnings')
  await earn.waitFor()
  const te = flat(await earn.innerText())
  await cleo.page.goto(`${APP}/app/insights`)
  await cleo.page.getByTestId('hub-views').waitFor()
  const tm = flat(await cleo.page.locator('main').innerText())
  check('Money: her simulated share is $20.00, labelled Simulated', /Simulated/.test(te) && te.includes('$20.00') && te.includes('Your simulated creator share')
    // The total revenue is never shown beside her share, so the allocation can't be worked out (legal safeguard).
    && !te.includes('$50.00'), te)
  check('Money: a You, Fans and Splitpost bar, and "Nothing is paid during the pilot"', /You Fans Splitpost/.test(te) && te.includes('Nothing is paid during the pilot.'), te)
  check('Money: the simulated share never reaches Insights (a link-out labelled Simulated, no amount)', !tm.includes('$20.00') && !/Actual income|\$[0-9]/.test(tm), tm.slice(-200))
  // Insights has reach percentages of its own (viewers of followers); no split of money (You, Fans, Splitpost) is ever given as percentages.
  check('Money: no allocation percentages (no 40/20/40)', !/(You|Fans|Splitpost)\s*\d+\s*%/.test(tm) && !/40\s*\/\s*20/.test(tm))
  await screenChecks(cleo.page, 'the Money face with simulated earnings')
  check('nothing is paid: the only money is in the simulated schema', sql("select count(*) from pg_namespace where nspname = 'finance'") === '0')

  await nia.ctx.close()
  await cleo.ctx.close()
  sql("select ops.set_registration_settings('stakeholder-creator', 'journey: done', true)")
})
