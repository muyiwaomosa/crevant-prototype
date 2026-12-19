import { toMyConnections, toPointsBySource, toMyQualification, type MyConnections, type MyQualification, type PointsBySource } from './api'

/**
 * SP-PRODUCT-005 UI corrections (founder review, Dec 19): three populated My Split examples, as the server would
 * answer app_my_connections and app_my_qualification under the revised engine's founder-adopted Staging defaults
 * (20270130000000_sp005_revised_engine.sql: 1 CP per qualified engagement for each participant; 1x, 1.5x, 2x, 2.5x and
 * 3.75x from 1, 2, 4, 8 and 12 active months; an active month needs engagement on 3 different days in 30;
 * qualification 500 CP, provisional, 8 active days in 30). Parsed exactly as the app parses the server's JSON.
 *
 * Used by the unit tests and by the Staging-only sample preview (splitPreview.tsx), never by a member's own My Split:
 * these are sample people and sample points, not anyone's real figures.
 */
export type SplitExampleKey = 'new' | 'progressing' | 'established'
export type SplitExample = {
  key: SplitExampleKey
  label: string
  balance: number
  today: number
  connections: MyConnections
  qualification: MyQualification
  /** Confirmed points by source (app_my_points_by_source under the revised engine; no creator return award). */
  sources: PointsBySource
  /** Points still being checked (the balance's pending part). */
  pending: number
}

export const SPLIT_EXAMPLE_KEYS: SplitExampleKey[] = ['new', 'progressing', 'established']

const TIERS = [
  { tier: 1, name: 'New connection', start_months: 1, multiplier: 1 },
  { tier: 2, name: 'Growing', start_months: 2, multiplier: 1.5 },
  { tier: 3, name: 'Connected', start_months: 4, multiplier: 2 },
  { tier: 4, name: 'Loyal', start_months: 8, multiplier: 2.5 },
  { tier: 5, name: 'Deep connection', start_months: 12, multiplier: 3.75 },
]
const MULT = [1, 1.5, 2, 2.5, 3.75]
const START = [1, 2, 4, 8, 12]

/** One relationship at a number of active months, its tier, multiplier and next tier from the defaults. */
function rel(n: number, name: string, username: string, months: number, activeDays: number) {
  let tier = 1
  START.forEach((s, i) => {
    if (months >= s) tier = i + 1
  })
  const next = tier < 5 ? { name: TIERS[tier].name, multiplier: MULT[tier], months_to_next: START[tier] - months } : null
  return {
    creator_id: `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`,
    username,
    display_name: name,
    name,
    tier,
    multiplier: MULT[tier - 1],
    multiplier_milli: MULT[tier - 1] * 1000,
    active_months: months,
    credited_months: months - 1,
    earn_per_engagement: MULT[tier - 1],
    period: { started_at: null, ends_at: null, active_days: activeDays, days_needed: Math.max(0, 3 - activeDays) },
    next,
  }
}

function connections(relationships: Array<ReturnType<typeof rel>>): MyConnections {
  return toMyConnections({ in_force: true, period_basis: 'rolling_30_days', period_days: 30, active_day_minimum: 3, base_points: 1, tiers: TIERS, relationships, redeemable: false })!
}

/**
 * The threshold the sample "server" answers with: today's default of sim.loyalty_cp_settings.qualification_threshold
 * on Staging, provisional. Sample data only: My Split itself never supplies a threshold (the founder has still to
 * choose between 500 and 2,500); it shows whatever the server sends, and no numeric goal when it sends none.
 */
const SAMPLE_SERVER_THRESHOLD = 500

function qualification(points: number, activeDays: number, age: number): MyQualification {
  const reached = points >= SAMPLE_SERVER_THRESHOLD && activeDays >= 8 && age >= 30
  return toMyQualification({
    threshold: SAMPLE_SERVER_THRESHOLD,
    provisional: true,
    points,
    points_milli: Math.round(points * 1000),
    remaining: Math.max(0, SAMPLE_SERVER_THRESHOLD - points),
    progress: Math.min(1, points / SAMPLE_SERVER_THRESHOLD),
    reached_at: reached ? '2026-12-12T15:00:00Z' : null,
    window: { days: 60, start: null, end: null, days_left: 0, points, within_window_only: false },
    active_days: { have: activeDays, need: 8, in_days: 30 },
    account_age_days: age,
    checks: { points: points >= SAMPLE_SERVER_THRESHOLD, account_age: age >= 30, active_days: activeDays >= 8, verified: true, policies: true, good_standing: true, integrity: true },
    qualified: reached,
    in_force: true,
    redeemable: false,
    valuation: 'none',
  })!
}

/**
 * app_my_points_by_source's answer under the revised engine: the revised keys only (supporter, creator, the two
 * reaction shares, referral). No creator_return source: that award is not in force anywhere.
 */
function sources(parts: Partial<Record<'supporter' | 'creator' | 'reaction_author_share' | 'reaction_original_share' | 'qualified_referral', number>>): PointsBySource {
  const side: Record<string, string> = { supporter: 'audience', creator: 'creator', reaction_author_share: 'creator', reaction_original_share: 'creator', qualified_referral: 'other' }
  return toPointsBySource({ sources: Object.entries(parts).map(([key, points]) => ({ key, label: null, side: side[key], points })) })!
}

/** The examples' names (plain data: nothing is built until an example is asked for). */
export const SPLIT_EXAMPLE_LABELS: Record<SplitExampleKey, string> = { new: 'New member', progressing: 'Progressing member', established: 'Established member' }

/**
 * One example, built when first asked for (so a build that never asks, a Production build, carries none of it: the
 * module holds only functions and plain data).
 */
export function splitExample(key: SplitExampleKey): SplitExample {
  return (built[key] ??= build()[key])
}
const built: Partial<Record<SplitExampleKey, SplitExample>> = {}

const build = (): Record<SplitExampleKey, SplitExample> => ({
  new: {
    key: 'new',
    label: SPLIT_EXAMPLE_LABELS.new,
    balance: 0,
    today: 0,
    connections: connections([]),
    qualification: qualification(0, 0, 2),
    sources: sources({}),
    pending: 0,
  },
  progressing: {
    key: 'progressing',
    label: SPLIT_EXAMPLE_LABELS.progressing,
    balance: 186.5,
    today: 4.5,
    connections: connections([
      rel(1, 'Maya Chen', 'sample_maya', 5, 3),
      rel(2, 'Jordan Ellis', 'sample_jordan', 3, 2),
      rel(3, 'Priya Nair', 'sample_priya', 1, 1),
    ]),
    qualification: qualification(186.5, 5, 41),
    // 186.5 confirmed: 141.5 supporting, 32 on their posts, 3 from their reaction (the author share), 10 referral.
    sources: sources({ supporter: 141.5, creator: 32, reaction_author_share: 3, qualified_referral: 10 }),
    pending: 6.5,
  },
  established: {
    key: 'established',
    label: SPLIT_EXAMPLE_LABELS.established,
    balance: 1268.25,
    today: 21.75,
    connections: connections([
      rel(11, 'Ana Ruiz', 'sample_ana', 14, 3),
      rel(12, 'Theo Adeyemi', 'sample_theo', 12, 3),
      rel(13, 'Lena Fischer', 'sample_lena', 9, 3),
      rel(14, 'Noor Haddad', 'sample_noor', 7, 2),
      rel(15, 'Marcus Bell', 'sample_marcus', 6, 3),
      rel(16, 'Hana Sato', 'sample_hana', 4, 1),
      rel(17, 'Sam Okoro', 'sample_sam', 2, 3),
      rel(18, 'Grace Ade', 'sample_grace', 1, 0),
    ]),
    qualification: qualification(1268.25, 19, 220),
    // 1,268.25 confirmed, exact to the thousandth across the revised sources.
    sources: sources({ supporter: 802.125, creator: 341.5, reaction_original_share: 42.375, reaction_author_share: 32.25, qualified_referral: 50 }),
    pending: 12.75,
  },
})
