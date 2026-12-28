import { describe, expect, it } from 'vitest'
import type { LoyaltyAward, PointsActivityEntry } from './api/loyalty'
import { BUDGET_USED_LINE, HOW_POINTS_WORK, POINTS_LEAD, POINTS_NO_ENGAGEMENT_LINE, POINTS_SIMULATED_LINE, POINTS_TITLE, REWARDS_RULES_HREF, REWARDS_RULES_LINK, activityState, activityTitle, cardFeedback, dayMonth, earningStatusLabel, howPointsSteps, nextSlotLine, slotNotEarningLine, toastFeedback, todayFrom } from './loyaltyCopy'
import { TOUR_STEPS, type TourFigures } from './tour'

const award = (over: Partial<LoyaltyAward> = {}): LoyaltyAward => ({
  post: 'p1', status: 'issued', recorded: true, awarded: true, pending: false, base: 4, bonus: 0, total: 4, pendingPoints: 0, reason: null,
  explanationKey: 'earned_base_points', explanation: 'You earned Connection Points for this post.', boost: null, progress: null,
  review: { status: 'none', dueAt: null }, nextSlotAt: null, configApproved: false, replayed: false, ...over,
})

describe('the loyalty member experience, in words (08 screens 09a to 09d, 10a; 06 R11)', () => {
  it('D3: the title, the lead and the closing lines, exactly; no prominent line uses rule terms or reading times', () => {
    expect(POINTS_TITLE).toBe('How points work')
    expect(POINTS_LEAD).toBe('Stay connected. Earn points.')
    expect(POINTS_NO_ENGAGEMENT_LINE).toBe('No need to like or comment to earn.')
    expect(POINTS_SIMULATED_LINE).toBe('During early access, earnings are simulated and points have no monetary value.')
    expect(REWARDS_RULES_LINK).toBe('View full Rewards Rules')
    expect(REWARDS_RULES_HREF).toBe('/rewards-rules')
    const prominent = [POINTS_LEAD, BUDGET_USED_LINE, POINTS_NO_ENGAGEMENT_LINE, POINTS_SIMULATED_LINE, ...HOW_POINTS_WORK.map((s) => `${s.title} ${s.body}`)]
    for (const line of prominent) expect(line).not.toMatch(/eligib|canonical|config|emergency|cooldown|\bseconds?\b|\d+ ?s\b/i)
  })

  it('D3: the four steps, exactly, with the approved values', () => {
    expect(HOW_POINTS_WORK.map((s) => [s.key, s.title, s.body, s.value])).toEqual([
      ['clique', 'Build your Clique', 'Add your favourite creators.', null],
      ['posts', 'Keep up with their posts', 'Earn 4 points for each qualifying post you read, watch or view.', '+4'],
      ['consistent', 'Stay consistent', 'Earn bonus points for regularly keeping up with a creator.', 'Bonus'],
      ['invite', 'Invite friends', 'Earn 10 points for each qualifying referral.', '+10'],
    ])
  })

  it('D3: the two figures are the server’s where it sends them, the approved ones otherwise', () => {
    const s = howPointsSteps({ base: 5, referral: 12 })
    expect(s[1].body).toBe('Earn 5 points for each qualifying post you read, watch or view.')
    expect(s[1].value).toBe('+5')
    expect(s[3].body).toBe('Earn 12 points for each qualifying referral.')
    expect(s[3].value).toBe('+12')
    for (const bad of [null, undefined, 0, -3, 2.5, Number.NaN]) {
      const f = howPointsSteps({ base: bad, referral: bad })
      expect([f[1].value, f[3].value]).toEqual(['+4', '+10'])
    }
    expect(howPointsSteps({ base: 1 })[1].body).toBe('Earn 1 point for each qualifying post you read, watch or view.')
  })

  it('09a: a confirmed award on the card and in the toast', () => {
    expect(cardFeedback(award(), { inClique: true })).toEqual({ tone: 'confirmed', text: '+4 points · confirmed', extra: undefined })
    expect(toastFeedback(award(), 'Lena Ortiz')).toEqual({ title: '+4 Connection Points', detail: 'For keeping up with Lena · confirmed' })
    expect(toastFeedback(award())).toEqual({ title: '+4 Connection Points', detail: 'For keeping up with your Clique · confirmed' })
    // A replay of an earlier answer says nothing new.
    expect(toastFeedback(award({ replayed: true }))).toBeNull()
  })

  it('09c: the weekly bonus collected, base continues', () => {
    const a = award({ explanationKey: 'bonus_used_up_still_earning_base' })
    expect(cardFeedback(a, { inClique: true })).toEqual({ tone: 'confirmed', text: '+4 points · confirmed', extra: BUDGET_USED_LINE })
    expect(BUDGET_USED_LINE).toBe("You've collected this week's Points boost. You're still earning points on every new post from your Clique.")
    expect(toastFeedback(a)).toEqual({ title: '+4 Connection Points', detail: 'Still earning on every new post' })
  })

  it('PTS-1: an award under review says nothing on the card or in a toast, and is never in the balance', () => {
    const a = award({ status: 'pending_review', awarded: false, pending: true, total: 0, pendingPoints: 4, explanationKey: 'points_pending_review' })
    expect(cardFeedback(a, { inClique: true })).toBeNull()
    expect(toastFeedback(a)).toBeNull()
  })

  it('PTS-1: Points activity says what is under review, a referral apart from a held award', () => {
    const entry = (component: string, state: string) => ({ component, state }) as unknown as PointsActivityEntry
    expect(activityState(entry('qualified_referral', 'pending_review'))).toBe('Referral being verified · not in your balance yet')
    expect(activityState(entry('base', 'pending_review'))).toBe('Under review · not in your balance yet')
    expect(activityState(entry('base', 'issued'))).toBeNull()
    for (const c of ['qualified_referral', 'base', 'bonus']) expect(activityState(entry(c, 'pending_review'))).not.toMatch(/pending a check/i)
  })

  it('why no points: the R11 card reasons on a Clique post, nothing on a post outside the Clique, never a toast', () => {
    const none = (key: string, over: Partial<LoyaltyAward> = {}) => award({ status: 'not_awarded', awarded: false, total: 0, base: 0, explanationKey: key, explanation: 'x', ...over })
    expect(cardFeedback(none('already_earned_for_this_post'), { inClique: true })?.text).toBe('Already earned')
    expect(cardFeedback(none('posted_before_creator_joined_clique'), { inClique: true, creator: 'Maya Chen' })?.text).toBe('Posted before you added Maya')
    expect(cardFeedback(none('only_new_posts_are_eligible'), { inClique: true })?.text).toBe('Only new posts earn points')
    expect(cardFeedback(none('already_earned_for_this_post'), { inClique: false })).toBeNull()
    expect(toastFeedback(none('already_earned_for_this_post'))).toBeNull()
  })

  it('L6: the next available Clique slot with its date, or no reference at all', () => {
    expect(dayMonth('2026-12-18T12:00:00Z')).toBe('18 December')
    expect(nextSlotLine('2026-12-18T12:00:00Z')).toBe('Your next available Clique slot opens on 18 December.')
    expect(nextSlotLine(null)).toBeNull()
    expect(nextSlotLine('not a date')).toBeNull()
    expect(slotNotEarningLine(null)).toBe('This Clique slot is not earning yet.')
    expect(slotNotEarningLine('2026-12-18T12:00:00Z')).toBe('This Clique slot is not earning yet. Your next available Clique slot opens on 18 December.')
  })

  it('L7: the earning status is said only when it is not plain earning', () => {
    expect(earningStatusLabel('earning')).toBeNull()
    expect(earningStatusLabel('earning_paused')).toBe('Earning paused')
    expect(earningStatusLabel('bonus_paused')).toBe('Points boosts paused')
  })

  it("today adds up only the server's entries of today that count in the balance", () => {
    const now = new Date(2026, 11, 4, 15)
    const e = (at: Date, points: number, countsInBalance = true) => ({ at: at.toISOString(), points, countsInBalance }) as PointsActivityEntry
    expect(todayFrom([e(new Date(2026, 11, 4, 9), 4), e(new Date(2026, 11, 4, 10), 10), e(new Date(2026, 11, 4, 11), 4, false), e(new Date(2026, 11, 3, 9), 4)], now)).toBe(14)
    expect(todayFrom(null, now)).toBeNull()
  })

  it('10a: Points boosts apart from base points', () => {
    expect(activityTitle({ source: 'clique_loyalty', component: 'base', explanationKey: 'earned_base_points', explanation: '' } as PointsActivityEntry)).toBe('Base points')
    expect(
      activityTitle({ source: 'clique_loyalty', component: 'bonus', explanationKey: 'weekly_points_boost', explanation: 'Points boost: you kept up with lena last week' } as PointsActivityEntry),
    ).toBe('Points boost: you kept up with lena last week')
    // SP-PRODUCT-005I (live_points): creator-side entries are never titled base points.
    expect(
      activityTitle({ source: 'clique_loyalty', component: 'creator_share', explanationKey: 'creator_share_points', explanation: 'Connection Points from people enjoying your post' } as PointsActivityEntry),
    ).toBe('Connection Points from people enjoying your post')
  })

  it('L4: after the handover the tour says no Clique multiplier and no per-action earning: R11 instead', () => {
    const f = { legacyRetired: true, progress: { cliqueMultiplier: 5, cliqueMinAgeHours: 24 } } as unknown as TourFigures
    const connect = TOUR_STEPS.find((s) => s.key === 'connect')!.body(f)
    const points = TOUR_STEPS.find((s) => s.key === 'points')!.body(f)
    expect(connect).toContain('You can have up to 25.')
    expect(connect).not.toMatch(/times|count for more|after \d+ hours|short wait/)
    expect(points).toContain('Stay connected. Earn points.')
    expect(points).toContain('No need to like or comment.')
    expect(points).not.toMatch(/eligib/i)
    for (const s of TOUR_STEPS) expect(s.body(f)).not.toMatch(/daily limit|limits apply|a day|Saves, meaningful comments|×/i)
    // Before the handover (member Production today), the tour is unchanged.
    const before = { legacyRetired: false, progress: { cliqueMultiplier: 5, cliqueMinAgeHours: 24 } } as unknown as TourFigures
    expect(TOUR_STEPS.find((s) => s.key === 'connect')!.body(before)).toContain('after 24 hours, your contributions to them count five times.')
  })
})
