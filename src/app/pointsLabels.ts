import type { PointsEntry } from './api'

/**
 * Plain names for every Connection Points action (SP-UX-001 UX-12): the
 * gam2-v1 schedule (20261230000000) and the earlier d6-v1 rows that can still
 * appear in a member's history. A key the app doesn't know yet is still shown
 * in words (never as its raw key, the old `video_completion` defect).
 */
export const ACTION_LABEL: Record<string, string> = {
  like: 'Liked a post',
  save: 'Saved a post',
  meaningful_comment: 'Thoughtful comment',
  video_completion: 'Watched a video through',
  repost: 'Reposted to your followers',
  external_share: 'Shared outside Splitpost',
  original_post: 'Published a post',
  qualified_referral_recognition: 'Qualified referral',
  qualified_referral: 'Qualified referral',
  own_audience_referral: 'Brought someone to your profile',
  follow: 'Followed a creator',
  clique: 'Added someone to your Clique',
  ad_view: 'Viewed an ad',
  post_open: 'Opened a post',
  // SP-UX-002 v1.3 (feedback_recognition, 20270126400000): recognition only, never redeemable.
  feedback_recognition: 'Feedback recognition',
}

/** Every action of the gam2-v1 schedule and the point rules' check constraint. */
export const GAM2_ACTIONS = [
  'like',
  'save',
  'meaningful_comment',
  'video_completion',
  'repost',
  'external_share',
  'original_post',
  'qualified_referral_recognition',
  'qualified_referral',
  'own_audience_referral',
  'follow',
  'clique',
  'ad_view',
  'post_open',
] as const

export function actionLabel(action: string): string {
  const known = ACTION_LABEL[action]
  if (known) return known
  const words = action.replace(/[_-]+/g, ' ').trim()
  return words ? words[0].toUpperCase() + words.slice(1) : 'Contribution'
}

/** The categories of "Where your points came from", in a steady order. */
export const SOURCE_OF: Record<string, string> = {
  save: 'Saves',
  meaningful_comment: 'Thoughtful comments',
  video_completion: 'Videos watched',
  repost: 'Shares with followers',
  external_share: 'Shares outside Splitpost',
  qualified_referral_recognition: 'Referrals',
  qualified_referral: 'Referrals',
  own_audience_referral: 'Referrals',
  original_post: 'Your posts',
  feedback_recognition: 'Feedback recognition',
}

/**
 * Recent category totals from the history the page already loaded
 * (app_my_points_history). Not authoritative: only the latest entries, so it
 * may not add up to the Connection Score. Entries still waiting for review
 * are left out; an award and its reversal cancel each other out.
 */
export function recentSources(rows: PointsEntry[]): Array<{ label: string; points: number }> {
  const totals = new Map<string, number>()
  for (const r of rows) {
    if (r.status === 'pending_review' || r.status === 'rejected') continue
    const label = SOURCE_OF[r.action] ?? 'Other'
    totals.set(label, (totals.get(label) ?? 0) + r.points)
  }
  return [...totals.entries()]
    .filter(([, points]) => points > 0)
    .map(([label, points]) => ({ label, points }))
    .sort((a, b) => b.points - a.points || a.label.localeCompare(b.label))
}

/**
 * The tags an activity entry can carry, from what the history RPC returns.
 * "Reviewed" when Splitpost approved it after a review. Clique ×5 and
 * "Recognition only" need history columns the RPC doesn't return yet (B7),
 * so they are not guessed.
 */
export function entryTags(r: PointsEntry): string[] {
  switch (r.status) {
    case 'approved':
      return ['Reviewed']
    case 'pending_review':
      return ['Waiting for review']
    case 'rejected':
      return ['Not approved']
    case 'reversal':
      return ['Reversed']
    case 'settled':
      return ['Settled']
    default:
      return []
  }
}

/** One creator's share of the member's recent points (SP-PRODUCT-004 My Split, per creator). */
export type CreatorContribution = {
  username: string
  displayName: string
  points: number
  /** The counted entries behind those points, newest first, as the history returned them. */
  entries: PointsEntry[]
}

/**
 * The member's recent points grouped by the creator each entry names. It reads the same history rows and skips the
 * same entries as recentSources (waiting for review, not approved), so the two panels always agree; entries with no
 * creator (referrals, sign-in rewards and the like) stay out, and so does any creator whose recent total is not above
 * zero. Nothing is worked out afresh: every number is a sum of points the server already recorded.
 */
export function recentByCreator(rows: PointsEntry[]): CreatorContribution[] {
  const by = new Map<string, CreatorContribution>()
  for (const r of rows) {
    if (r.status === 'pending_review' || r.status === 'rejected' || !r.creator) continue
    const c = by.get(r.creator.username) ?? { username: r.creator.username, displayName: r.creator.displayName, points: 0, entries: [] }
    c.points += r.points
    c.entries.push(r)
    by.set(r.creator.username, c)
  }
  return [...by.values()]
    .filter((c) => c.points > 0)
    .sort((a, b) => b.points - a.points || a.displayName.localeCompare(b.displayName))
}
