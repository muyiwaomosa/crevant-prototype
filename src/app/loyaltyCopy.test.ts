import { describe, expect, it } from 'vitest'
import type { LoyaltyAward, PointsActivityEntry } from './api/loyalty'
import { BUDGET_USED_LINE, HOW_POINTS_WORK, PENDING_DETAIL, activityTitle, cardFeedback, dayMonth, earningStatusLabel, nextSlotLine, slotNotEarningLine, toastFeedback, todayFrom } from './loyaltyCopy'
import { TOUR_STEPS, type TourFigures } from './tour'

const award = (over: Partial<LoyaltyAward> = {}): LoyaltyAward => ({
  post: 'p1', status: 'issued', recorded: true, awarded: true, pending: false, base: 4, bonus: 0, total: 4, pendingPoints: 0, reason: null,
  explanationKey: 'earned_base_points', explanation: 'You earned Connection Points for this post.', boost: null, progress: null,
  review: { status: 'none', dueAt: null }, nextSlotAt: null, configApproved: false, replayed: false, ...over,
})

describe('the loyalty member experience, in words (08 screens 09a to 09d, 10a; 06 R11)', () => {
  it('R11: the three instructions, exactly', () => {
    expect(HOW_POINTS_WORK.map((s) => `${s.title} ${s.body}`)).toEqual([
      'Choose your favourites. Add the creators you love to your Clique. You can have up to 25.',
      'Collect points. Earn points when you enjoy eligible new posts from your Clique. Every eligible post counts, however many you enjoy.',
      'Unlock more. Stay connected with a creator to unlock a Points boost: a weekly bonus for each creator you keep up with.',
    ])
  })

  it('09a: a confirmed award on the card and in the toast', () => {
    expect(cardFeedback(award(), { inClique: true })).toEqual({ tone: 'confirmed', text: '+4 points · confirmed', extra: undefined })
    expect(toastFeedback(award(), 'Lena Ortiz')).toEqual({ title: '+4 Connection Points', detail: 'Eligible post from Lena · confirmed' })
    expect(toastFeedback(award())).toEqual({ title: '+4 Connection Points', detail: 'Eligible post · confirmed' })
    // A replay of an earlier answer says nothing new.
    expect(toastFeedback(award({ replayed: true }))).toBeNull()
  })

  it('09c: the weekly bonus collected, base continues', () => {
    const a = award({ explanationKey: 'bonus_used_up_still_earning_base' })
    expect(cardFeedback(a, { inClique: true })).toEqual({ tone: 'confirmed', text: '+4 points · confirmed', extra: BUDGET_USED_LINE })
    expect(BUDGET_USED_LINE).toBe("You've collected this week's Points boost. You're still earning points on every eligible post.")
    expect(toastFeedback(a)).toEqual({ title: '+4 Connection Points', detail: 'Still earning on every eligible post' })
  })

  it('09d: pending a check, never in the balance', () => {
    const a = award({ status: 'pending_review', awarded: false, pending: true, total: 0, pendingPoints: 4, explanationKey: 'points_pending_review' })
    expect(cardFeedback(a, { inClique: true })).toEqual({ tone: 'pending', text: '4 points pending a check', extra: PENDING_DETAIL })
    expect(toastFeedback(a)).toEqual({ title: 'Points pending a check', detail: "Not in your balance yet. We'll tell you the outcome." })
  })

  it('why no points: the R11 card reasons on a Clique post, nothing on a post outside the Clique, never a toast', () => {
    const none = (key: string, over: Partial<LoyaltyAward> = {}) => award({ status: 'not_awarded', awarded: false, total: 0, base: 0, explanationKey: key, explanation: 'x', ...over })
    expect(cardFeedback(none('already_earned_for_this_post'), { inClique: true })?.text).toBe('Already earned')
    expect(cardFeedback(none('posted_before_creator_joined_clique'), { inClique: true, creator: 'Maya Chen' })?.text).toBe('Posted before you added Maya')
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
  })

  it('L4: after the handover the tour says no Clique multiplier and no per-action earning: R11 instead', () => {
    const f = { legacyRetired: true, progress: { cliqueMultiplier: 5, cliqueMinAgeHours: 24 } } as unknown as TourFigures
    const connect = TOUR_STEPS.find((s) => s.key === 'connect')!.body(f)
    const points = TOUR_STEPS.find((s) => s.key === 'points')!.body(f)
    expect(connect).toContain('You can have up to 25.')
    expect(connect).not.toMatch(/times|count for more|after \d+ hours|short wait/)
    expect(points).toContain('Every eligible post counts, however many you enjoy.')
    for (const s of TOUR_STEPS) expect(s.body(f)).not.toMatch(/daily limit|limits apply|a day|Saves, meaningful comments|×/i)
    // Before the handover (member Production today), the tour is unchanged.
    const before = { legacyRetired: false, progress: { cliqueMultiplier: 5, cliqueMinAgeHours: 24 } } as unknown as TourFigures
    expect(TOUR_STEPS.find((s) => s.key === 'connect')!.body(before)).toContain('after 24 hours, your contributions to them count five times.')
  })
})
