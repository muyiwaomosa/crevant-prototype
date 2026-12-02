import { describe, expect, it } from 'vitest'
import type { ConnectionProgress, MyProgress, PointsScheduleItem, QualificationStatus } from './api'
import { openSteps, rankedNext, remainingText, suggestNext, whyItMatters, type Enabled } from './journey'
import { milestoneText, publishedText, recognitionText } from './recognition'
import { checklistComplete, gettingStartedSteps } from './guide'
import { GOAL_DESCRIPTION, GOAL_TEXT, JOURNEY_CATEGORIES, NEXT_ACTION, REVIEW_RULE, categoryFor, categoryGoals, goalState, journeyAchievements, statusLine } from './progression'
import { TOUR_COPY, TOUR_STEPS, type TourFigures } from './tour'

// SP-UAT-001 finding 4: the progression journey reads only the server's progress.
const steps = (xs: Array<[string, number, number | null]>) => xs.map(([metric, value, target]) => ({ metric, value, target }))
const money = (accumulatedCents: number, lockedCents: number) => ({ accumulatedCents, lockedCents, pausedCents: 0, eligibleCents: 0, settledCents: 0 })
const journey = (status: QualificationStatus, s: ReturnType<typeof steps>) => ({ status, qualifiedAt: null, goalsSince: '2026-11-26T00:00:00Z', steps: s })
const progress = (creator: ReturnType<typeof journey>, consumer: ReturnType<typeof journey>, creatorCents = 0, consumerCents = 0): Enabled => ({
  enabled: true,
  goodStanding: true,
  creator,
  consumer,
  notices: [],
  earnings: { creator: money(creatorCents, creatorCents), consumer: money(consumerCents, consumerCents) },
})

describe('the progression journey', () => {
  it('suggests the open goal closest to done, across creator and supporter journeys, never a fixed order', () => {
    const p = progress(
      journey('in_progress', steps([['original_posts', 16, 20], ['genuine_followers', 10, 100]])),
      journey('in_progress', steps([['clique_creators', 2, 10], ['meaningful_engagements', 21, 30]])),
      3600,
      1220,
    )
    const s = suggestNext(p)!
    expect([s.audience, s.step.metric, s.done, s.total, s.unlockCents]).toEqual(['creator', 'original_posts', 0, 2, 3600])
    // A later goal can be suggested before an earlier one: they are pursued together.
    const q = progress(journey('in_progress', steps([['original_posts', 0, 20], ['genuine_followers', 90, 100]])), journey('in_progress', steps([])), 100)
    expect(suggestNext(q)!.step.metric).toBe('genuine_followers')
  })

  it('suggests nothing from a journey under review, qualified or without goals set', () => {
    expect(suggestNext(progress(journey('under_review', steps([['original_posts', 20, 20]])), journey('qualified', steps([['clique_creators', 10, 10]]))))).toBeNull()
    expect(suggestNext(progress(journey('in_progress', steps([['original_posts', 3, null]])), journey('in_progress', steps([['clique_creators', 1, null]]))))).toBeNull()
    expect(openSteps(journey('revoked', steps([['original_posts', 1, 20]])))).toEqual([])
  })

  it('says what is left in the member’s own units, and why it matters, using only the approved review rule (never automatic unlocking)', () => {
    const p = progress(journey('in_progress', steps([['original_posts', 16, 20]])), journey('in_progress', steps([])), 3600)
    const s = suggestNext(p)!
    expect(remainingText(s.step)).toBe('4 more posts to go')
    expect(whyItMatters(s)).toBe(
      "It's one of the 1 goals toward creator earnings you have left, in any order. When all 1 are met, an eligibility review starts; if it is approved, your locked $36.00 of creator earnings unlocks (simulated during the pilot).",
    )
    expect(remainingText({ metric: 'genuine_followers', value: 99, target: 100 })).toBe('1 more follower to go')
  })

  it('after a post, shows creator progress only as the server now reports it', () => {
    const off: MyProgress = { enabled: false }
    expect(publishedText(off)).toBeNull()
    expect(publishedText(progress(journey('in_progress', steps([['original_posts', 17, 20]])), journey('in_progress', steps([]))))).toMatchObject({
      title: 'Post published',
      detail: 'Creator goals: publish eligible original posts, 17 of 20.',
      bar: { value: 17, target: 20 },
    })
    expect(publishedText(progress(journey('in_progress', steps([['original_posts', 20, 20]])), journey('in_progress', steps([]))))?.title).toBe(
      'Goal complete: publish eligible original posts',
    )
    expect(publishedText(progress(journey('qualified', steps([['original_posts', 20, 20]])), journey('in_progress', steps([]))))).toBeNull()
  })

  it('a recognized contribution carries the goal’s progress bar; an unrecognized one says nothing', () => {
    const p = progress(journey('in_progress', steps([])), journey('in_progress', steps([['meaningful_engagements', 22, 30]])))
    const entry = { id: 1, action: 'save', points: 2, redeemable: false, status: 'recognized' as const, createdAt: new Date().toISOString(), creator: null, postId: 'x' }
    expect(recognitionText(entry, p)).toMatchObject({ title: 'Save recognized', bar: { value: 22, target: 30 } })
    expect(recognitionText({ ...entry, status: 'rejected' as never }, p)).toBeNull()
  })

  it('a contribution that completes a goal says so', () => {
    const p = progress(journey('in_progress', steps([])), journey('in_progress', steps([['meaningful_engagements', 30, 30]])))
    const entry = { id: 2, action: 'meaningful_comment', points: 3, redeemable: false, status: 'recognized' as const, createdAt: new Date().toISOString(), creator: null, postId: 'x' }
    expect(recognitionText(entry, p)).toMatchObject({ title: 'Goal complete: comment, save or repost thoughtfully', bar: { value: 30, target: 30 } })
  })

  it('recognizes milestones and qualification decisions from the server’s progress, once, and never predicts', () => {
    const before = { met: [], status: { consumer: 'in_progress', creator: 'in_progress' } }
    const met = progress(journey('in_progress', steps([['followers', 0, 100]])), journey('in_progress', steps([['clique_creators', 10, 10], ['external_shares', 1, 5]])))
    // The goal key carries the goal version (goalsSince), so a new goal version is a new milestone.
    expect(milestoneText(before, met)).toMatchObject({ title: 'Goal complete: add creators to your clique', detail: "That's 1 of your 2 supporter goals." })
    expect(milestoneText({ met: ['consumer:clique_creators:2026-11-26T00:00:00Z'], status: before.status }, met)).toBeNull()
    const review = progress(journey('in_progress', steps([])), journey('under_review', steps([['clique_creators', 10, 10]])))
    expect(milestoneText(before, review)).toMatchObject({ title: 'All 5 supporter goals met', detail: 'Your eligibility review has started. Nothing unlocks until it is approved.' })
    const qualified = progress(journey('qualified', steps([])), journey('in_progress', steps([])))
    expect(milestoneText(before, qualified)?.title).toBe('Qualified for creator earnings')
  })

  it('says nothing about supporter goals while the one-currency economy is on (Rules 1.1)', () => {
    const before = { met: [], status: { consumer: 'in_progress', creator: 'in_progress' } }
    const met = progress(journey('in_progress', steps([['followers', 0, 100]])), journey('in_progress', steps([['clique_creators', 10, 10], ['external_shares', 1, 5]])))
    expect(milestoneText(before, met, true)).toBeNull()
    const review = progress(journey('in_progress', steps([])), journey('under_review', steps([['clique_creators', 10, 10]])))
    expect(milestoneText(before, review, true)).toBeNull()
    const qualified = progress(journey('qualified', steps([])), journey('in_progress', steps([])))
    expect(milestoneText(before, qualified, true)?.title).toBe('Qualified for creator earnings')
    const p = progress(journey('in_progress', steps([])), journey('in_progress', steps([['meaningful_engagements', 22, 30]])))
    const entry = { id: 1, action: 'save', points: 2, status: 'recognized', createdAt: new Date().toISOString() } as never
    expect(recognitionText(entry, p, true)).toMatchObject({ title: 'Save recognized', detail: 'It counts toward your Connection Points.' })
  })

  it('states the review rule: meeting every goal starts a review and never unlocks by itself', () => {
    expect(REVIEW_RULE).toMatch(/starts an eligibility review/)
    expect(REVIEW_RULE).toMatch(/Nothing unlocks automatically/)
    expect(statusLine(journey('under_review', steps([])), true, undefined)).toMatch(/under review\. Locked earnings unlock only after your review is approved/)
    expect(statusLine(journey('in_progress', steps([['clique_creators', 10, 10]])), true, undefined)).toMatch(/review starts next; nothing unlocks until it is approved/)
  })
})

describe('getting started (Nov 28)', () => {
  const base = { interest: null, followingCount: 0, cliqueCount: 0, postCount: 0, contributed: false, profileDone: false }
  it('lists five steps ticked off only from server counts; the first post is optional', () => {
    const s = gettingStartedSteps({ ...base, cliqueTarget: 10 })
    expect(s.map((x) => x.key)).toEqual(['follow', 'clique', 'support', 'post', 'profile'])
    expect(s.find((x) => x.key === 'post')?.optional).toBe(true)
    expect(s.find((x) => x.key === 'clique')?.body).toMatch(/Following someone doesn’t add them to your Clique/)
    expect(s.find((x) => x.key === 'clique')?.body).toMatch(/counts 10 creators in your Clique; this is the first/)
    expect(s.every((x) => !x.done)).toBe(true)
    const t = gettingStartedSteps({ ...base, followingCount: 2 })
    expect(t[0].done).toBe(false)
    expect(gettingStartedSteps({ ...base, followingCount: 3 })[0].done).toBe(true)
  })

  it('is complete without a post: nobody has to publish to pursue the supporter journey', () => {
    const done = gettingStartedSteps({ ...base, followingCount: 3, cliqueCount: 1, contributed: true, profileDone: true })
    expect(checklistComplete(done)).toBe(true)
    expect(checklistComplete(gettingStartedSteps({ ...base, followingCount: 3, cliqueCount: 1, contributed: true }))).toBe(false)
  })

  it('leaves out a step the server cannot answer, rather than guessing', () => {
    const s = gettingStartedSteps({ ...base, contributed: null, profileDone: null })
    expect(s.map((x) => x.key)).toEqual(['follow', 'clique', 'post'])
  })
})


// The approved catalogue, as sim.goal_metrics returns it (20261218000000_progression_rules.sql). Read only.
const CATALOGUE = {
  creator: ['original_posts', 'posting_weeks', 'genuine_followers', 'clique_connections', 'returning_supporters'],
  consumer: ['clique_creators', 'meaningful_engagements', 'engaged_creators', 'supporting_weeks', 'external_shares', 'qualified_referrals'],
} as const

describe('Your Splitpost Journey (UX-004-06): the same goals, grouped by activity', () => {
  it('has the four categories in order, and maps every approved metric exactly once, to its own entitlement', () => {
    expect(JOURNEY_CATEGORIES.map((c) => [c.title, c.tagline])).toEqual([
      ['Connect', 'Build meaningful relationships'],
      ['Create', 'Share something valuable'],
      ['Contribute', 'Help others grow'],
      ['Earn', 'Benefit from the value you help create'],
    ])
    const mapped = JOURNEY_CATEGORIES.flatMap((c) => c.metrics.map((m) => `${m.audience}:${m.metric}`))
    const approved = [...CATALOGUE.creator.map((m) => `creator:${m}`), ...CATALOGUE.consumer.map((m) => `consumer:${m}`)]
    expect([...mapped].sort()).toEqual([...approved].sort())
    expect(new Set(mapped).size).toBe(mapped.length)
    const by = (k: string) => JOURNEY_CATEGORIES.find((c) => c.key === k)!.metrics.map((m) => m.metric)
    expect(by('connect')).toEqual(['clique_creators', 'genuine_followers', 'clique_connections', 'returning_supporters'])
    expect(by('create')).toEqual(['original_posts', 'posting_weeks'])
    expect(by('contribute')).toEqual(['meaningful_engagements', 'engaged_creators', 'supporting_weeks', 'external_shares', 'qualified_referrals'])
    expect(by('earn')).toEqual([])
    // Every goal has a label, a description and the existing next action.
    for (const m of approved.map((x) => x.split(':')[1])) {
      expect(GOAL_TEXT[m]?.label).toBeTruthy()
      expect(GOAL_DESCRIPTION[m]).toBeTruthy()
      expect(NEXT_ACTION[m]?.to).toMatch(/^\/app/)
    }
    expect(GOAL_TEXT.clique_creators.label).toBe('Add creators to your Clique')
    expect(GOAL_TEXT.genuine_followers.label).toBe('Build genuine followers')
    expect(GOAL_TEXT.clique_connections.label).toBe('Be added to other members’ Cliques')
    expect(GOAL_TEXT.original_posts.label).toBe('Publish eligible original posts')
    // A metric outside the catalogue is never dropped: it goes to the closest fit for its entitlement.
    expect(categoryFor('something_new', 'consumer')).toBe('contribute')
    expect(categoryFor('something_new', 'creator')).toBe('create')
  })

  it('reads goals from the server only, tagged with their entitlement and its status; achieved goals stay', () => {
    const p = progress(
      journey('in_progress', steps([['original_posts', 20, 20], ['genuine_followers', 4, 100]])),
      journey('qualified', steps([['clique_creators', 10, 10], ['external_shares', 3, 5]])),
    )
    const connect = categoryGoals(p, 'connect')
    expect(connect.map((g) => [g.metric, g.audience, g.status])).toEqual([
      ['clique_creators', 'consumer', 'qualified'],
      ['genuine_followers', 'creator', 'in_progress'],
    ])
    expect(connect.map(goalState)).toEqual(['achieved', 'in_progress'])
    expect(categoryGoals(p, 'create').map(goalState)).toEqual(['achieved'])
    // Supporter earnings already qualified: an unmet supporter goal is no longer needed, never "in progress".
    expect(categoryGoals(p, 'contribute').map(goalState)).toEqual(['not_needed'])
    expect(goalState({ metric: 'original_posts', value: 3, target: null, audience: 'creator', status: 'in_progress' })).toBe('not_set')
    expect(journeyAchievements(p).map((a) => a.title)).toEqual([
      'Qualified for supporter earnings',
      'Add creators to your Clique: 10 of 10',
      'Publish eligible original posts: 20 of 20',
    ])
  })

  it('treats the entitlements as independent: supporter earnings qualify without any creator goal', () => {
    const p = progress(
      journey('in_progress', steps([['original_posts', 0, 20], ['posting_weeks', 0, 3]])),
      journey('under_review', steps(CATALOGUE.consumer.map((m) => [m, 5, 5] as [string, number, number]))),
      0,
      860,
    )
    expect(p.consumer.status).toBe('under_review')
    expect(categoryGoals(p, 'create').every((g) => g.audience === 'creator' && goalState(g) === 'in_progress')).toBe(true)
    expect(journeyAchievements(p)[0].title).toBe('All goals met for supporter earnings: eligibility review started')
    // Next actions are only the creator goals; nothing suggests the supporter journey still needs anything.
    expect(rankedNext(p).every((s) => s.audience === 'creator')).toBe(true)
  })

  it('ranks next actions across both entitlements, closest to done first', () => {
    const p = progress(
      journey('in_progress', steps([['original_posts', 16, 20], ['genuine_followers', 10, 100]])),
      journey('in_progress', steps([['clique_creators', 2, 10], ['meaningful_engagements', 21, 30]])),
    )
    expect(rankedNext(p).map((s) => s.step.metric)).toEqual(['original_posts', 'meaningful_engagements', 'clique_creators', 'genuine_followers'])
    expect(suggestNext(p)?.step.metric).toBe('original_posts')
  })
})

describe('the interactive tour (SP-UX-002 UX-30/31): six stops, the Clique figures from the server', () => {
  const SCHEDULE: PointsScheduleItem[] = [
    { action: 'like', label: 'Like a post', general: 0, clique: 0, dailyLimit: 10 },
    { action: 'save', label: 'Save a post', general: 2, clique: 10, dailyLimit: 5 },
    { action: 'meaningful_comment', label: 'Meaningful comment', general: 3, clique: 15, dailyLimit: 5 },
    { action: 'repost', label: 'Repost', general: 5, clique: 25, dailyLimit: 3 },
    { action: 'external_share', label: 'Verified share', general: 5, clique: 25, dailyLimit: 3 },
    { action: 'original_post', label: 'Original post', general: 0, clique: null, dailyLimit: 2 },
    { action: 'qualified_referral', label: 'Qualified referral', general: 20, clique: null, dailyLimit: 2 },
  ]
  const progress = (over: Partial<ConnectionProgress> = {}) => ({ qualificationTarget: 2500, cliqueMultiplier: 5, dailyLimit: 200, cliqueMinAgeHours: 24, ...over }) as ConnectionProgress
  const text = (f: TourFigures) => TOUR_STEPS.map((s) => s.body(f)).join(' ')
  const body = (key: string, f: TourFigures) => TOUR_STEPS.find((s) => s.key === key)!.body(f)

  it('covers Home, Discover, Follow and Clique, one optional practice, Connection Points and My Split, in order (SP-UX-002)', () => {
    expect(TOUR_STEPS.map((s) => s.key)).toEqual(['home', 'discover', 'connect', 'engage', 'points', 'split'])
    expect(TOUR_STEPS.map((s) => s.title)).toEqual(['Home', 'Discover', 'Follow and Clique', 'Engage and repost', 'Connection Points and progress', 'My Split'])
    // Every stop either points at a real element or is the one practice stop on the example post.
    for (const s of TOUR_STEPS) expect(Boolean(s.demo) !== Boolean(s.anchors && s.anchors.length > 0)).toBe(true)
    expect(TOUR_STEPS.filter((s) => s.demo).map((s) => s.demo)).toEqual(['engage'])
    expect(TOUR_STEPS.find((s) => s.key === 'connect')?.anchors).toEqual(['clique-row'])
    expect(TOUR_STEPS.find((s) => s.key === 'points')?.anchors?.[0]).toBe('score')
    // The controls never change wording, and nothing says Skip.
    expect(TOUR_COPY.controls).toMatchObject({ back: 'Back', next: 'Next', finish: 'Finish', exit: 'Exit tour' })
    expect(JSON.stringify(TOUR_COPY)).not.toMatch(/Skip/)
  })

  it('says the proposed copy, with the server’s Clique figures', () => {
    const f = { schedule: SCHEDULE, progress: progress(), boost: null }
    expect(body('home', f)).toBe('Home is your people: posts and reposts from the members you follow, with your Clique first. Tap someone in Your Clique to catch up on what you missed.')
    expect(body('discover', f)).toBe('Discover is your interests: posts and creators you don’t follow yet, starting from the interests you chose.')
    expect(body('connect', f)).toBe('Follow creators you enjoy. Add the people who matter most to your Clique: after 24 hours, your contributions to them count five times.')
    expect(body('engage', f)).toBe('Like and comment to respond. Repost content you want others to discover. It appears on your profile and can reach people who follow you.')
    expect(body('points', f)).toBe(
      'Saves, meaningful comments, reposts and watched videos earn Connection Points. Likes don’t. Your score and progress update as points are confirmed. Tap the chip to Boost your score.',
    )
    expect(body('split', f)).toBe('My Split shows your points, how close you are to qualifying, and your simulated rewards.')
    // Other server values, other words: the Clique figures are never fixed in the copy.
    const g = { schedule: SCHEDULE, progress: progress({ cliqueMultiplier: 3, cliqueMinAgeHours: 48 }), boost: null }
    expect(body('connect', g)).toContain('after 48 hours, your contributions to them count three times.')
    expect(text(g)).not.toMatch(/five|\b24\b/)
  })

  it('prefers app_boost_overview, and never says likes earn nothing when the server says they do', () => {
    const boost = {
      actions: [{ action: 'like', label: 'Like', earns: true, general: 1, clique: null, dailyLimit: null, usedToday: null, leftToday: null }],
      dailyIssuance: { limit: 120, usedToday: 0, leftToday: 120 },
      clique: { multiplier: 4, minAgeHours: 12, ready: 0, waiting: 0 },
      progress: { qualificationTarget: 2000 },
    } as unknown as NonNullable<TourFigures['boost']>
    const f = { schedule: SCHEDULE, progress: progress(), boost }
    expect(body('connect', f)).toContain('after 12 hours, your contributions to them count four times.')
    expect(body('points', f)).not.toMatch(/Likes don’t/)
  })

  it('describes the idea without numbers when the server has no figures', () => {
    for (const f of [
      { schedule: null, progress: null, boost: null },
      { schedule: undefined, progress: undefined, boost: undefined },
    ]) {
      const t = text(f)
      expect(t).not.toMatch(/\d|\b(two|three|four|five|six|seven|eight|nine|ten) times/)
      expect(body('connect', f)).toBe('Follow creators you enjoy. Add the people who matter most to your Clique: after a short wait, your contributions to them count for more.')
    }
  })

  it('promises no income, payouts, reach or ownership, guarantees nothing, and never speaks of goals', () => {
    const t = text({ schedule: SCHEDULE, progress: progress(), boost: null })
    expect(t).not.toMatch(/\bgoals?\b|redeemable|guarantee|income|payout|paid out|\bown(ership)?\b|\breach (more|thousands)/i)
    expect(t).toMatch(/simulated/)
  })
})

describe('no goal count in member copy (founder decision, Nov 29)', () => {
  it('never says "5 goals" or "all five": supporters have six measures, creators five', () => {
    expect(statusLine({ status: 'under_review' } as Parameters<typeof statusLine>[0], true, undefined)).toBe(
      'You have met all the required goals, so your eligibility is under review. Locked earnings unlock only after your review is approved.',
    )
    expect(REVIEW_RULE).not.toMatch(/\b5\b|five/i)
  })
})
