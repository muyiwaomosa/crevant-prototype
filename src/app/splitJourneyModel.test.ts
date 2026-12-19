// SP-PRODUCT-005 005D: the plain logic of the My Split journey: the balance, the level from Member to Champion, what
// the ring measures, its text equivalent, and the next actions under today's live rules and under live_points.
import { describe, expect, it } from 'vitest'
import type { EarningRules, MyQualification, PointsScheduleItem } from './api'
import { LEVELS, loyaltyAccount, progress } from '../test/splitJourneySample'
import type { BoostView } from './boostStatus'
import {
  QUALIFICATION_GOAL_PENDING,
  REVISED_SIDE_LABELS,
  REVISED_SOURCE_LABELS,
  SIDE_LABELS,
  goalSentence,
  journeyBalance,
  journeyGoal,
  journeyLevels,
  nextActions,
  sideLabels,
  sourceLabel,
  type ActionInputs,
} from './splitJourneyModel'

const RULES: EarningRules = {
  rewardsPaused: false,
  cliqueLoyalty: true,
  loyalty: {
    version: 'l1',
    basePoints: 4,
    periodicBonusIntro: 10,
    periodicBonusBoosted: 20,
    memberBonusBudget: null,
    bonusPeriodDays: 7,
    consistencyPeriodDays: 7,
    consistencyShare: 0.5,
    consistencyMinLatestPosts: 2,
    newContentWindowHours: 72,
    requirePostAfterCliqueJoin: true,
    maxEarningCreators: 25,
    replacementCooldownHours: null,
    reviewHoldDays: null,
  },
  reading: null,
  referralPoints: 10,
  contentAdSplit: { creatorPct: 40, poolPct: 20, splitpostPct: 40 },
}
const SCHEDULE: PointsScheduleItem[] = [{ action: 'qualified_referral', label: 'Qualified referral', general: 10, clique: null, dailyLimit: null }]
const BOOST: BoostView = {
  byCreator: new Map(),
  creators: [
    { creator: 'a', name: 'Ana', status: 'building', earning: true, nextSlotAt: null, enjoyed: 1, needed: 4 },
    { creator: 'b', name: 'Bo', status: 'introductory', earning: true, nextSlotAt: null, enjoyed: 2, needed: 3 },
    { creator: 'c', name: 'Cy', status: 'boosted', earning: true, nextSlotAt: null, enjoyed: 5, needed: 5 },
  ],
  earningStatus: 'earning',
  earningStatusExplanation: '',
  earningStatusReviewBy: null,
}

function inputs(over: Partial<ActionInputs> = {}): ActionInputs {
  return {
    livePoints: false,
    paused: false,
    cliqueLoyalty: true,
    rules: RULES,
    loyalty: loyaltyAccount(),
    boost: BOOST,
    schedule: SCHEDULE,
    cliqueSize: 3,
    goal: { kind: 'none', value: 0 },
    ...over,
  }
}

describe('Where am I? The balance and the level', () => {
  it('uses the loyalty lifetime figure, else its balance, else the Connection Score, else the recognised points', () => {
    expect(journeyBalance(loyaltyAccount({ lifetime: 1500 }), progress(), null)).toBe(1500)
    expect(journeyBalance(loyaltyAccount(), progress(), null)).toBe(900)
    expect(journeyBalance(null, progress(), null)).toBe(1200)
    expect(journeyBalance(null, null, { recognized: 7 } as never)).toBe(7)
    expect(journeyBalance(null, null, null)).toBeNull()
  })

  it('places the balance between Member and Champion with the next level and the points remaining', () => {
    const l = journeyLevels(LEVELS, 1200)!
    expect(l.levels.map((x) => x.name)).toEqual(['Member', 'Connector', 'Contributor', 'Influencer', 'Ambassador', 'Champion'])
    expect(l.current.name).toBe('Contributor')
    expect(l.next!.name).toBe('Influencer')
    expect(l.remaining).toBe(1300)
    expect(l.pct).toBe(35)
    const top = journeyLevels(LEVELS, 30000)!
    expect(top.current.name).toBe('Champion')
    expect(top.next).toBeNull()
    expect(top.remaining).toBeNull()
    expect(journeyLevels([], 10)).toBeNull()
    expect(journeyLevels(LEVELS, null)).toBeNull()
  })
})

describe('Where am I going? What the ring measures', () => {
  const levels = journeyLevels(LEVELS, 1200)

  it('with live_points on and no threshold from the server: no numeric goal is invented (never 500, never 2,500)', () => {
    const g = journeyGoal({ p: progress(), balance: 1200, counted: 1200, livePoints: true, consolidated: true, levels })
    expect(g).toEqual({ kind: 'qualify-pending', value: 1200 })
    expect(QUALIFICATION_GOAL_PENDING).toBe('Your goal will appear here')
    expect(goalSentence(g)).toBe('1,200 Connection Points. Your goal will appear here.')
    expect(goalSentence(g)).not.toMatch(/\b(500|2,?500)\b/)
    // A zero or negative target from the server counts as none.
    expect(journeyGoal({ p: progress({ qualificationTarget: 0 }), balance: 10, counted: 10, livePoints: true, consolidated: false, levels })).toEqual({ kind: 'qualify-pending', value: 10 })
    expect(journeyGoal({ p: null, balance: 10, counted: 10, livePoints: true, consolidated: false, levels: null })).toEqual({ kind: 'qualify-pending', value: 10 })
  })

  it('uses the server’s own target and its qualified state', () => {
    const g = journeyGoal({ p: progress({ qualificationTarget: 3000, qualified: true }), balance: 1200, counted: 1200, livePoints: true, consolidated: false, levels })
    expect(g).toMatchObject({ kind: 'qualify', target: 3000, qualified: true, pct: 100, remaining: 0 })
    expect(goalSentence(g)).toContain('reached the 3,000 needed to qualify')
  })

  it('today’s one-currency economy before consolidation qualifies too (not provisional)', () => {
    const g = journeyGoal({ p: progress({ unifiedEconomy: true, qualificationTarget: 2500 }), balance: 1200, counted: 1100, livePoints: false, consolidated: false, levels })
    expect(g).toMatchObject({ kind: 'qualify', value: 1100, provisional: false, remaining: 1400 })
  })

  it('once consolidated with live_points off (supporter qualification retired): the next level', () => {
    const g = journeyGoal({ p: progress({ unifiedEconomy: true, qualificationTarget: 2500 }), balance: 1200, counted: 1200, livePoints: false, consolidated: true, levels })
    expect(g).toEqual({ kind: 'level', value: 1200, target: 2500, remaining: 1300, pct: 35, name: 'Influencer' })
    expect(goalSentence(g)).toBe('1,200 Connection Points. 1,300 to Influencer, 35% of the way.')
  })

  it('without levels or qualification: the balance alone', () => {
    expect(journeyGoal({ p: null, balance: 40, counted: 40, livePoints: false, consolidated: false, levels: null })).toEqual({ kind: 'none', value: 40 })
  })
})

describe('How do I get there? Next actions only from the rules in force', () => {
  it('today’s live rules: Clique views at the base points, the closest Boost, and referrals; nothing for creators', () => {
    const a = nextActions(inputs())
    expect(a.map((x) => x.key)).toEqual(['clique_views', 'boost', 'referral'])
    expect(a[0]).toMatchObject({ value: '+4 CP', detail: '4 CP for each new post from your Clique you give a qualified view.' })
    // Bo is one post from Boost Plus (+20); Ana needs three more for Boost.
    expect(a[1]).toMatchObject({ title: 'Boost Plus with Bo', detail: '1 more of their new posts this week.', value: '+20 CP' })
    expect(a.some((x) => x.key === 'create' || x.key === 'react')).toBe(false)
  })

  it('an empty Clique comes first', () => {
    expect(nextActions(inputs({ cliqueSize: 0, boost: { ...BOOST, creators: [] } }))[0].key).toBe('build_clique')
  })

  it('no Boost step where the boosts are not in force or are paused', () => {
    const noBonus = { ...RULES, loyalty: { ...RULES.loyalty!, periodicBonusIntro: null, periodicBonusBoosted: null } }
    expect(nextActions(inputs({ rules: noBonus })).map((x) => x.key)).toEqual(['clique_views', 'referral'])
    expect(nextActions(inputs({ boost: { ...BOOST, earningStatus: 'bonus_paused' } })).map((x) => x.key)).toEqual(['clique_views', 'referral'])
  })

  it('live_points on: the 4 to 15 CP progression replaces the boosts, then the 50/50 reaction and creator earning', () => {
    const a = nextActions(inputs({ livePoints: true }))
    expect(a.map((x) => x.key)).toEqual(['progression', 'react', 'create'])
    expect(a[0].detail).toBe('Each qualified view of a new post earns 4 CP, rising to 6, 8, 10 and 15 CP as you keep coming back.')
    expect(a[1].detail).toContain('50/50')
    expect(a.some((x) => x.key === 'boost')).toBe(false)
    const withClique = nextActions(inputs({ livePoints: true, cliqueSize: 0 }))
    expect(withClique.map((x) => x.key)).toEqual(['build_clique', 'progression', 'react'])
  })

  it('the earlier per-action rules, while in force, say what the schedule awards', () => {
    const a = nextActions(inputs({ cliqueLoyalty: false, loyalty: null, boost: null, rules: null, schedule: [...SCHEDULE, { action: 'like', label: 'Like', general: 1, clique: 2, dailyLimit: 20 }] }))
    expect(a.map((x) => x.key)).toEqual(['engage', 'referral'])
    expect(a[0].detail).toBe('Like +1')
  })

  it('nothing while rewards are paused', () => {
    expect(nextActions(inputs({ paused: true }))).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// SP-PRODUCT-005I revised (20270130000000): the revised engine's qualification, steps and source labels.

describe('005I revised: qualification from app_my_qualification, progress only', () => {
  const q = (over: Partial<MyQualification> = {}): MyQualification => ({
    threshold: 500,
    provisional: true,
    points: 120.5,
    remaining: 379.5,
    progress: 0.241,
    reachedAt: null,
    window: { days: 60, start: null, end: null, daysLeft: 42, points: 120.5, withinWindowOnly: false },
    activeDays: { have: 5, need: 8, inDays: 30 },
    accountAgeDays: 18,
    checks: {},
    qualified: false,
    inForce: true,
    ...over,
  })
  const base = { p: progress(), balance: 1200, counted: 1200, consolidated: false, levels: journeyLevels(LEVELS, 1200) }

  it('live_points on: the server’s threshold, exact points, remaining and provisional label win', () => {
    expect(journeyGoal({ ...base, livePoints: true, qualification: q() })).toEqual({ kind: 'qualify', value: 120.5, target: 500, remaining: 379.5, pct: 24, qualified: false, provisional: true })
    expect(journeyGoal({ ...base, livePoints: true, qualification: q({ provisional: false }) })).toMatchObject({ provisional: false })
  })

  it('reached: 100% and nothing remaining, whatever the other checks say', () => {
    expect(journeyGoal({ ...base, livePoints: true, qualification: q({ points: 500, remaining: 0, progress: 1 }) })).toMatchObject({ pct: 100, remaining: 0, qualified: true })
    expect(journeyGoal({ ...base, livePoints: true, qualification: q({ reachedAt: '2026-12-18T00:00:00Z' }) })).toMatchObject({ pct: 100, qualified: true })
    // Never 100% before it is reached.
    expect(journeyGoal({ ...base, livePoints: true, qualification: q({ progress: 0.999, points: 499.5, remaining: 0.5 }) })).toMatchObject({ pct: 99, qualified: false })
  })

  it('live_points off: the qualification never drives the ring (today’s next level), and null with no server target gives no numeric goal', () => {
    expect(journeyGoal({ ...base, livePoints: false, qualification: q() })).toMatchObject({ kind: 'level', name: 'Influencer' })
    expect(journeyGoal({ ...base, livePoints: true, qualification: null })).toEqual({ kind: 'qualify-pending', value: 1200 })
  })

  it('the text equivalent never names money', () => {
    const s = goalSentence(journeyGoal({ ...base, livePoints: true, qualification: q() }))
    expect(s).toBe('120.5 of 500 Connection Points toward qualifying, 24%. 379.5 to go.')
    expect(s).not.toMatch(/\$|CA\$|value|redeem/i)
  })
})

describe('005I revised: next steps while the revised engine is in force', () => {
  const revised = { basePoints: 1, next: { name: 'Jordan Lee', monthsToNext: 4, multiplier: 3.75 } }

  it('1 CP per qualified engagement, the closest next tier, then creating; never the weekly progression or a Boost', () => {
    const a = nextActions(inputs({ livePoints: true, revised }))
    expect(a.map((x) => x.key)).toEqual(['engage', 'deepen', 'create'])
    expect(a[0]).toMatchObject({ value: '+1 CP', detail: '1 CP for each qualified engagement, multiplied by your connection with each creator.' })
    expect(a[1]).toMatchObject({ title: 'Deepen your connection with Jordan Lee', detail: '4 more active months to reach 3.75x.', value: '3.75x', to: '#connections' })
    expect(a[2].detail).toBe('You earn points too when people meaningfully engage with your posts.')
    expect(a.map((x) => `${x.title} ${x.detail} ${x.value ?? ''}`).join(' ')).not.toMatch(/Boost|week|4, 6|6, 8|15 CP/)
  })

  it('every relationship at the top: the reaction step follows; an empty Clique comes first', () => {
    expect(nextActions(inputs({ livePoints: true, revised: { basePoints: 1, next: null } })).map((x) => x.key)).toEqual(['engage', 'create', 'react'])
    expect(nextActions(inputs({ livePoints: true, cliqueSize: 0, revised })).map((x) => x.key)).toEqual(['build_clique', 'engage', 'deepen'])
    expect(nextActions(inputs({ livePoints: true, revised: { ...revised, next: { ...revised.next, monthsToNext: 1 } } }))[1].detail).toBe('1 more active month to reach 3.75x.')
  })

  it('the revised steps need live_points: with it off, today’s steps and nothing for creators or reactions', () => {
    const a = nextActions(inputs({ livePoints: false, revised }))
    expect(a.map((x) => x.key)).toEqual(nextActions(inputs({ livePoints: false })).map((x) => x.key))
    expect(a.some((x) => x.key === 'create' || x.key === 'react' || x.key === 'deepen' || x.key === 'engage')).toBe(false)
    expect(a.map((x) => x.detail).join(' ')).not.toMatch(/50\/50/)
  })

  it('null keeps the earlier live_points wording', () => {
    expect(nextActions(inputs({ livePoints: true, revised: null })).map((x) => x.key)).toEqual(['progression', 'react', 'create'])
  })
})

describe('005I revised: points by source labels', () => {
  it('names the revised keys; the reaction shares say 50/50 only with live_points on', () => {
    expect(sourceLabel('supporter', null, { livePoints: true, inForce: true })).toBe('Supporting creators')
    expect(sourceLabel('creator', null, { livePoints: true, inForce: true })).toBe('Engagement with your posts')
    expect(sourceLabel('reaction_author_share', null, { livePoints: true, inForce: true })).toBe('Your reactions (50/50 Split)')
    expect(sourceLabel('reaction_original_share', null, { livePoints: true, inForce: true })).toBe('Reactions to your posts (50/50 Split)')
    expect(sourceLabel('reaction_author_share', null, { livePoints: false })).toBe('Your reactions')
    expect(sourceLabel('reaction_original_share', null, { livePoints: false })).toBe('Reactions to your posts')
    expect(sourceLabel('reaction_attribution', null, { livePoints: false })).toBe('Reactions')
    expect(sourceLabel('reaction_attribution', null, { livePoints: true })).toBe('Reactions (50/50 Split)')
    expect(sourceLabel('new_key', 'Shared (50/50 Split) points', { livePoints: false })).toBe('Shared points')
    expect(sourceLabel('new_key', '50/50', { livePoints: false })).toBe('Other')
    // Without options: the label the app has always shown.
    expect(sourceLabel('reaction_attribution', null)).toBe('Reactions (50/50 Split)')
  })

  it('in force: no Boost or weekly wording for earlier sources, and the sides as supporter and creator', () => {
    expect(sourceLabel('boost', null, { livePoints: true, inForce: true })).toBe('Earlier bonuses')
    expect(sourceLabel('progression', null, { livePoints: true, inForce: true })).toBe('Earlier progression')
    expect(sourceLabel('boost', null, { livePoints: true, inForce: false })).toBe('Weekly Boost')
    expect(sideLabels({ livePoints: true, inForce: true })).toEqual(REVISED_SIDE_LABELS)
    expect(REVISED_SIDE_LABELS).toEqual({ audience: 'As a supporter', creator: 'As a creator', other: 'Other' })
    expect(sideLabels({ livePoints: false, inForce: true })).toEqual(SIDE_LABELS)
    expect(sideLabels()).toEqual(SIDE_LABELS)
    expect(Object.keys(REVISED_SOURCE_LABELS)).toEqual(['supporter', 'creator', 'reaction_author_share', 'reaction_original_share'])
  })
})
