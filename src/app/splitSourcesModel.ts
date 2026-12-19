import type { MyConnection, PointsBySource, PointsSourceSide } from './api'
import { GUIDE_TOUR_COPY } from './guideCopy'
import { sourceLabel, type SourceLabelOptions } from './splitJourneyModel'

/**
 * SP-PRODUCT-005 (founder, Dec 19): My Split's points by source with progressive detail, and the Discover, Connect,
 * Deepen framing. Pure helpers and the copy, shared by My Split, its Staging-only preview and the guide tour.
 *
 * The creator return award (creators earn when a member outside their Clique comes back to a different post of theirs;
 * the viewer earns nothing) is a founder revision whose economics are still being designed. It does not exist on any
 * server yet. Nothing here describes it as earning unless the server reports it: the creator_return source in
 * app_my_points_by_source, or capabilities.creator_return (PointsBySource.returnAward). Absent, it is never mentioned.
 */

/** The server's source key for the creator return award, once it exists. */
export const RETURN_SOURCE_KEY = 'creator_return'

/** The three steps, word for word as the founder approved them (the guide tour's My Split stop shows the same). */
export const JOURNEY_FRAMING = GUIDE_TOUR_COPY.split.framing
export const JOURNEY_FRAMING_TITLE = 'Discover, connect, deepen'
/** Only while the server reports the creator return award (and the revised engine is in force with live points). */
export const JOURNEY_RETURN_LINE = 'When you come back to a different post, the creator earns points too.'

/**
 * The label options, plus whether the reaction split may be named (default: with live_points on). The Staging sample
 * preview leaves the split out while it is pending.
 */
export type GroupOptions = SourceLabelOptions & { reactionSplit?: boolean }
const splitNamed = (o: GroupOptions) => (o.reactionSplit ?? o.livePoints) === true

export type SourceGroupKey = 'return' | 'supporter' | 'creator' | 'reactions' | 'referral' | 'other'

export const SOURCES_COPY = {
  title: 'Where your points came from',
  confirmed: (n: string) => `${n} CP confirmed`,
  pending: (n: string) => `${n} CP being checked`,
  more: 'See the full breakdown',
  pendingNote: 'Points being checked count once they’re confirmed.',
  simulated: 'Simulated points. No cash value.',
  multipliersTitle: 'Your Clique multipliers',
  multipliersLink: 'See Your Clique',
  updated: (n: string) => `Your points were updated. ${n} CP.`,
} as const

/** The groups, in the order they show. Labels and one plain line each. */
export const SOURCE_GROUPS: Record<SourceGroupKey, { label: string | ((o: GroupOptions) => string); detail: (o: GroupOptions) => string }> = {
  return: { label: 'People returning to your posts', detail: () => 'Members outside your Clique who came back to a different post of yours.' },
  supporter: { label: 'Your Clique engagement', detail: () => 'Your qualified engagement with creators in your Clique.' },
  creator: { label: 'Your audience’s Clique engagement', detail: () => 'Members with you in their Clique engaging with your posts.' },
  reactions: {
    label: (o) => (splitNamed(o) ? 'Reaction shares' : 'Reactions'),
    // While live_points is off nothing implies a split creators or reaction authors would be earning today.
    detail: (o) => (splitNamed(o) ? 'Shared between the original creator and the reaction’s creator.' : 'Points recorded for reactions.'),
  },
  referral: { label: 'Referrals', detail: () => 'Friends you invited who qualified.' },
  other: { label: 'Other points', detail: () => 'Recognition and points from earlier rules.' },
}
const ORDER: SourceGroupKey[] = ['return', 'supporter', 'creator', 'reactions', 'referral', 'other']

const KEY_GROUP: Record<string, SourceGroupKey> = {
  [RETURN_SOURCE_KEY]: 'return',
  supporter: 'supporter',
  clique_views: 'supporter',
  progression: 'supporter',
  boost: 'supporter',
  creator: 'creator',
  creator_views: 'creator',
  reaction_original_share: 'reactions',
  reaction_author_share: 'reactions',
  reaction_attribution: 'reactions',
  qualified_referral: 'referral',
  own_audience_referral: 'referral',
  referral: 'referral',
  feedback_recognition: 'other',
  legacy: 'other',
}
const SIDE_GROUP: Record<PointsSourceSide, SourceGroupKey> = { audience: 'supporter', creator: 'creator', other: 'other' }

/** The label of the return source, once the server reports it (the server's own label wins if it sends one). */
const RETURN_LABEL = 'Returns to a different post'

export type SourceGroup = {
  key: SourceGroupKey
  label: string
  detail: string
  points: number
  items: Array<{ key: string; label: string; points: number }>
}

/** Thousandths are exact on the server; sums here are kept to thousandths so floating point never shows. */
const milli = (n: number) => Math.round(n * 1000) / 1000

/**
 * The member's points by source, grouped for the breakdown. Groups with no points are left out, except the return
 * group while the server reports the award (it then shows, at 0 CP if nothing has come in yet). The return group
 * never shows unless the server reports it.
 */
export function groupSources(data: PointsBySource, o: GroupOptions): SourceGroup[] {
  const groups = new Map<SourceGroupKey, SourceGroup>()
  const get = (k: SourceGroupKey) => {
    let g = groups.get(k)
    if (!g) {
      const l = SOURCE_GROUPS[k].label
      g = { key: k, label: typeof l === 'function' ? l(o) : l, detail: SOURCE_GROUPS[k].detail(o), points: 0, items: [] }
      groups.set(k, g)
    }
    return g
  }
  for (const x of data.sources) {
    const k = KEY_GROUP[x.key] ?? SIDE_GROUP[x.side]
    if (k === 'return' && !returnReported(data)) continue
    if (x.points <= 0 && k !== 'return') continue
    const g = get(k)
    g.points = milli(g.points + x.points)
    const lo = k === 'reactions' && !splitNamed(o) ? { ...o, livePoints: false } : o
    g.items.push({ key: x.key, label: x.key === RETURN_SOURCE_KEY ? (x.label ?? RETURN_LABEL) : sourceLabel(x.key, x.label, lo), points: x.points })
  }
  if (returnReported(data)) get('return')
  return ORDER.filter((k) => groups.has(k)).map((k) => groups.get(k)!)
}

/** Whether the server reports the creator return award (its source or its capability). */
export function returnReported(data: PointsBySource | null | undefined): boolean {
  return data?.returnAward === true || (data?.sources.some((x) => x.key === RETURN_SOURCE_KEY) ?? false)
}

/**
 * A one-line summary of the relationship multipliers already shown per creator in Your Clique. Only while the revised
 * engine is in force (multipliers are not in effect otherwise); null without relationships.
 */
export function multiplierSummary(rows: MyConnection[], fmtMultiplier: (m: number) => string): string | null {
  if (rows.length === 0) return null
  if (rows.length === 1) return `Your multiplier with ${rows[0].name} is ${fmtMultiplier(rows[0].multiplier)}.`
  const ms = rows.map((r) => r.multiplier)
  const lo = Math.min(...ms)
  const hi = Math.max(...ms)
  const top = rows.find((r) => r.multiplier === hi)!
  const n = rows.length.toLocaleString('en-US')
  if (lo === hi) return `${fmtMultiplier(hi)} with each of your ${n} creators.`
  return `From ${fmtMultiplier(lo)} to ${fmtMultiplier(hi)} across your ${n} creators. Highest: ${top.name}.`
}
