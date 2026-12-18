// SP-PRODUCT-005 005D: the plain logic of the My Split journey: the balance, the level from Member to Champion, what
// the ring measures, its text equivalent, and the next actions under today's live rules and under live_points.
import { describe, expect, it } from 'vitest'
import type { EarningRules, PointsScheduleItem } from './api'
import { LEVELS, loyaltyAccount, progress } from '../test/splitJourneySample'
import type { BoostView } from './boostStatus'
import { PROVISIONAL_QUALIFICATION_TARGET, goalSentence, journeyBalance, journeyGoal, journeyLevels, nextActions, type ActionInputs } from './splitJourneyModel'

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

  it('with live_points on: qualification at the provisional 2,500 when the server sends no target', () => {
    const g = journeyGoal({ p: progress(), balance: 1200, counted: 1200, livePoints: true, consolidated: true, levels })
    expect(g).toEqual({ kind: 'qualify', value: 1200, target: PROVISIONAL_QUALIFICATION_TARGET, remaining: 1300, pct: 48, qualified: false, provisional: true })
    expect(goalSentence(g)).toBe('1,200 of 2,500 Connection Points toward qualifying, 48%. 1,300 to go.')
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
