// TEST ONLY. Sample data for SP-UX-001 work package F (profile identity, the
// profile Shared tab and the My Split narrative) in the signature harness.
// The page's ?h= value picks a state:
//   (none)    an established member: unified economy on, points, history,
//             simulated rewards and three shared posts;
//   early     a member who joined today: no points, no history, no shares;
//   legacy    the unified economy off (goal-based eligibility, as before).
import type { AppApi, ConnectionProgress, Member, MyProgress, PointsEntry, Post } from '../../../src/app/api'

type Person = { id: string; username: string; displayName: string }

export function wpfOverrides(ctx: {
  me: Person
  people: Person[]
  feedPosts: Post[]
  progress: ConnectionProgress
  members: Record<string, Member>
  ago: (h: number) => string
}): Partial<AppApi> {
  const mode = new URLSearchParams(window.location.search).get('h') ?? ''
  const { me, people, feedPosts, ago } = ctx
  const [priya, lena, marcus] = people
  // The relationship counts every profile shows (20261201000000).
  const counts: Record<string, Partial<Member>> = { [me.username]: { cliqueCount: 2, activeSupporterCount: 1 }, [priya.username]: { cliqueCount: 9, activeSupporterCount: 4 } }
  const member = async (u: string) => (ctx.members[u] ? { ...ctx.members[u], ...counts[u] } : null)
  if (mode === 'early')
    return {
      member,
      connectionProgress: async () => ({ ...ctx.progress, score: 0, today: 0, thisMonth: 0, unsettled: 0, progressPct: 0, remaining: 100 }),
      myPoints: async () => ({ recognized: 0, redeemablePending: 0, redeemableApproved: 0, settled: 0, simulatedPointValueCents: 0, simulatedValueCents: 0 }),
      myPointsHistory: async () => [],
      mySimulatedEarnings: async () => [],
      memberShares: async () => [],
    }

  const entry = (id: number, action: string, points: number, h: number, who: Person | null, status = 'recognized'): PointsEntry => ({
    id,
    action,
    points,
    redeemable: false,
    status,
    createdAt: ago(h),
    creator: who ? { username: who.username, displayName: who.displayName } : null,
    postId: null,
  })
  const history: PointsEntry[] = [
    entry(40, 'save', 10, 0.5, priya),
    entry(39, 'meaningful_comment', 15, 2, lena),
    entry(38, 'video_completion', 3, 5, marcus),
    entry(37, 'repost', 5, 9, marcus),
    entry(36, 'qualified_referral_recognition', 20, 20, null, 'approved'),
    entry(35, 'external_share', 5, 26, priya),
    entry(34, 'meaningful_comment', 3, 30, marcus),
    entry(33, 'save', 2, 40, marcus),
    entry(32, 'meaningful_comment', -3, 44, marcus, 'reversal'),
    entry(31, 'meaningful_comment', 3, 46, marcus, 'reversal'),
    entry(30, 'repost', 25, 50, lena),
    entry(29, 'save', 10, 70, priya),
  ]
  const progress: ConnectionProgress = {
    ...ctx.progress,
    score: 1240,
    today: 18,
    thisMonth: 312,
    level: 3,
    levelName: 'Contributor',
    nextLevel: 4,
    nextName: 'Influencer',
    nextThreshold: 2500,
    remaining: 1260,
    progressPct: 37,
    unifiedEconomy: mode !== 'legacy',
    unsettled: 312,
    settled: 928,
    onHold: 15,
    settledLockedCents: 410,
    settledUnlockedCents: 0,
    onHoldCents: 6,
  }
  const legacy: MyProgress = {
    enabled: true,
    goodStanding: true,
    creator: { status: 'in_progress', qualifiedAt: null, goalsSince: null, steps: [{ metric: 'original_posts', value: 3, target: 20 }] },
    consumer: { status: 'under_review', qualifiedAt: null, goalsSince: null, steps: [{ metric: 'clique_creators', value: 10, target: 10 }] },
    notices: [],
    earnings: {
      creator: { accumulatedCents: 185, lockedCents: 185, eligibleCents: 0, settledCents: 0, pausedCents: 0 },
      consumer: { accumulatedCents: 1240, lockedCents: 1240, eligibleCents: 0, settledCents: 0, pausedCents: 0 },
    },
  }
  const shared = (p: Post, h: number): Post => ({ ...p, activityAt: ago(h) })
  return {
    member,
    connectionProgress: async () => progress,
    pointsSchedule: async () => [
      { action: 'save', label: 'Save a post', general: 2, clique: 10, dailyLimit: 5 },
      { action: 'meaningful_comment', label: 'Meaningful comment', general: 3, clique: 15, dailyLimit: 5 },
      { action: 'video_completion', label: 'Qualified video completion', general: 3, clique: 15, dailyLimit: 5 },
      { action: 'repost', label: 'Share with followers', general: 5, clique: 25, dailyLimit: 3 },
      { action: 'qualified_referral_recognition', label: 'Qualified referral', general: 20, clique: null, dailyLimit: 2 },
    ],
    myPoints: async () => ({ recognized: 1240, redeemablePending: 0, redeemableApproved: 20, settled: 0, simulatedPointValueCents: 0, simulatedValueCents: 315 }),
    myPointsHistory: async (before?: number) => (before ? [] : history),
    mySimulatedEarnings: async () => [
      { month: '2026-11-01', creatorCents: 125 },
      { month: '2026-10-01', creatorCents: 60 },
    ],
    ...(mode === 'legacy' ? { myProgress: async () => legacy } : {}),
    memberShares: async (memberId: string, before) => (memberId !== me.id || before ? [] : [shared(feedPosts[2], 1), shared(feedPosts[0], 6), shared(feedPosts[3], 30)]),
    memberDetails: async (mid: string) =>
      mid === me.id
        ? { identity: 'both', bio: 'Lagos-born, London-based food writer. Weeknight recipes, market finds and the occasional supper club.', followReason: null, topics: ['food', 'books', 'travel'] }
        : mid === priya.id
          ? { identity: 'creator', bio: 'Twenty-minute South Indian lunches, batch-cooked on Sundays. Toronto.', followReason: null, topics: ['food'] }
          : { identity: null, bio: null, followReason: null, topics: [] },
    memberConnection: async (mid: string) => (mid === priya.id ? { score: 3180, level: 4, levelName: 'Influencer', nextThreshold: 10000, progressPct: 9 } : null),
  }
}
