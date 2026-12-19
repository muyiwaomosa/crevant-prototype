import type { ConnectionLevel, ConnectionProgress, EarningRules, MyPoints, MyQualification, PointsScheduleItem, PointsSourceSide } from './api'
import type { BoostView } from './boostStatus'
import type { LoyaltyAccount } from './connection'

/**
 * SP-PRODUCT-005 005D (split_journey): the plain logic behind the redesigned My Split. Pure functions over what the
 * server already returned, so each answer is testable on its own:
 *   - Where am I?            journeyBalance, journeyLevels
 *   - Where am I going?      journeyGoal (qualification at the server's target, the provisional 2,500 otherwise)
 *   - How do I get there?    nextActions (only what the rules in force would really award)
 * Nothing converts points to money; no value per point.
 */

/** 005I: the qualification threshold is retained at 2,500 CP provisionally; the server's own target wins when it sends one. */
export const PROVISIONAL_QUALIFICATION_TARGET = 2500
/** 005I: the loyalty progression per qualified view as a relationship deepens (replaces the weekly boosts). */
export const LIVE_PROGRESSION = [4, 6, 8, 10, 15] as const
/** 005I: a qualified referral earns 10 CP once (no milestones). */
export const LIVE_REFERRAL_POINTS = 10
/** Today's approved base points per qualified view, used only where the server sends none. */
export const TODAY_BASE_POINTS = 4

const fmt = (n: number) => n.toLocaleString('en-US')

/**
 * The one balance on screen: with the loyalty engine on, the lifetime figure once consolidated (else the balance);
 * otherwise the Connection Score; otherwise the recognised points. Null while nothing is known.
 */
export function journeyBalance(loyalty: LoyaltyAccount | null, p: ConnectionProgress | null, points: MyPoints | null | undefined): number | null {
  if (loyalty) return loyalty.lifetime ?? loyalty.balance
  if (p) return p.score
  if (points) return points.recognized
  return null
}

export type JourneyLevels = {
  levels: ConnectionLevel[]
  index: number
  current: ConnectionLevel
  next: ConnectionLevel | null
  /** Points still to reach the next level; null at the top. */
  remaining: number | null
  /** Progress from the current level's threshold to the next, 0 to 100. */
  pct: number
}

/**
 * The membership level from the server's level thresholds (Member to Champion) against the balance on screen, so the
 * level, the next level and the points remaining always agree with the number shown. Null without levels.
 */
export function journeyLevels(levels: ConnectionLevel[] | null | undefined, balance: number | null): JourneyLevels | null {
  if (!levels || levels.length === 0 || balance === null) return null
  const sorted = [...levels].sort((a, b) => a.threshold - b.threshold)
  let index = 0
  sorted.forEach((l, i) => {
    if (balance >= l.threshold) index = i
  })
  const current = sorted[index]
  const next = sorted[index + 1] ?? null
  const remaining = next ? Math.max(0, next.threshold - balance) : null
  const span = next ? next.threshold - current.threshold : 0
  const pct = next ? Math.max(0, Math.min(100, Math.floor(((balance - current.threshold) / Math.max(1, span)) * 100))) : 100
  return { levels: sorted, index, current, next, remaining, pct }
}

export type JourneyGoal =
  | { kind: 'qualify'; value: number; target: number; remaining: number; pct: number; qualified: boolean; provisional: boolean }
  | { kind: 'level'; value: number; target: number; remaining: number; pct: number; name: string }
  | { kind: 'none'; value: number }

/**
 * What the ring measures. Qualification while it applies: under the live Connection Points rules (005I, the 2,500
 * retained provisionally) or under today's one-currency economy before the consolidation retired supporter
 * qualification. Otherwise the next membership level, else nothing (the balance alone).
 */
export function journeyGoal(opts: {
  p: ConnectionProgress | null
  balance: number
  /** Toward qualification (the balance less anything on hold). */
  counted: number
  livePoints: boolean
  consolidated: boolean
  levels: JourneyLevels | null
  /**
   * SP-PRODUCT-005I revised: the server's own qualification progress (app_my_qualification), used while live_points is
   * on. Progress only: its threshold (500 CP provisionally under the revised engine), the points counted toward it and
   * whether it is provisional. Never a value.
   */
  qualification?: MyQualification | null
}): JourneyGoal {
  const { p, balance, counted, livePoints, consolidated, levels } = opts
  const qualifies = livePoints || (p?.unifiedEconomy === true && !consolidated)
  const q = livePoints ? (opts.qualification ?? null) : null
  if (q) {
    const reached = q.reachedAt !== null || q.remaining <= 0 || q.points >= q.threshold
    const pct = reached ? 100 : Math.max(0, Math.min(99, Math.floor(q.progress * 100)))
    return { kind: 'qualify', value: q.points, target: q.threshold, remaining: reached ? 0 : Math.max(0, q.remaining), pct, qualified: reached, provisional: q.provisional }
  }
  if (qualifies) {
    const serverTarget = p && p.qualificationTarget > 0 ? p.qualificationTarget : null
    const target = serverTarget ?? PROVISIONAL_QUALIFICATION_TARGET
    const qualified = p?.qualified === true || p?.meetsQualificationTarget === true || counted >= target
    const pct = qualified ? 100 : Math.max(0, Math.min(99, Math.floor((counted / target) * 100)))
    return { kind: 'qualify', value: counted, target, remaining: qualified ? 0 : Math.max(0, target - counted), pct, qualified, provisional: livePoints }
  }
  if (levels?.next) return { kind: 'level', value: balance, target: levels.next.threshold, remaining: levels.remaining ?? 0, pct: levels.pct, name: levels.next.name }
  return { kind: 'none', value: balance }
}

/** The ring's text equivalent (also its accessible name). */
export function goalSentence(goal: JourneyGoal): string {
  if (goal.kind === 'qualify') {
    if (goal.qualified) return `${fmt(goal.value)} Connection Points. You've reached the ${fmt(goal.target)} needed to qualify.`
    return `${fmt(goal.value)} of ${fmt(goal.target)} Connection Points toward qualifying, ${goal.pct}%. ${fmt(goal.remaining)} to go.`
  }
  if (goal.kind === 'level') return `${fmt(goal.value)} Connection Points. ${fmt(goal.remaining)} to ${goal.name}, ${goal.pct}% of the way.`
  return `${fmt(goal.value)} Connection Points.`
}

export type NextAction = {
  key: string
  title: string
  detail: string
  /** The figure beside it ("+4 CP"); null for none. */
  value: string | null
  to: string
}

export type ActionInputs = {
  livePoints: boolean
  paused: boolean
  /** The loyalty engine is in force (clique_loyalty, or the earning rules say so). */
  cliqueLoyalty: boolean
  rules: EarningRules | null | undefined
  loyalty: LoyaltyAccount | null
  boost: BoostView | null
  schedule: PointsScheduleItem[] | null | undefined
  /** The number of creators in the member's Clique when known; null when not. */
  cliqueSize: number | null
  goal: JourneyGoal
  /**
   * SP-PRODUCT-005I revised: the revised engine is in force (app_my_connections.in_force, only with live_points on):
   * its base points and the member's closest next relationship tier. Absent or null: the earlier wording.
   */
  revised?: { basePoints: number; next: { name: string; monthsToNext: number; multiplier: number } | null } | null
}

const mult = (m: number) => `${m.toLocaleString('en-US', { maximumFractionDigits: 3 })}x`

/**
 * Personalised next actions, at most three, the first the one primary call to action. Only what the active rules
 * would really award:
 *   live_points off (today): readers earn per qualified view of new posts from their Clique creators, plus the weekly
 *     Boost and Boost Plus; creators earn nothing; referrals as the schedule says.
 *   live_points on (005I): the progression 4, 6, 8, 10 and 15 CP replaces the boosts; creators earn on qualified views
 *     of their new posts (the allocation is configurable, so no figure is stated); reactions share eligible creator
 *     points 50/50; a qualified referral earns 10 CP once. Likes, comments, saves and reposts earn nothing.
 *   revised engine in force (SP-PRODUCT-005I revised): 1 CP per qualified engagement, multiplied by the relationship;
 *     the closest next tier; creators earn the same; reactions share the creator side 50/50; a qualified referral earns
 *     10 CP once. No weekly progression and no Boost.
 * Nothing while rewards are paused.
 */
export function nextActions(i: ActionInputs): NextAction[] {
  if (i.paused) return []
  const out: NextAction[] = []
  const referral = i.schedule?.find((x) => x.action === 'qualified_referral')?.general ?? null
  if (i.livePoints && i.revised) {
    const base = i.revised.basePoints
    if (i.cliqueSize === 0)
      out.push({ key: 'build_clique', title: 'Add creators to your Clique', detail: 'New posts from creators in your Clique are the ones that earn.', value: null, to: '/app/clique' })
    out.push({
      key: 'engage',
      title: 'Engage with your Clique',
      detail: `${fmt(base)} CP for each qualified engagement, multiplied by your connection with each creator.`,
      value: `+${fmt(base)} CP`,
      to: '/app',
    })
    const n = i.revised.next
    if (n && n.monthsToNext > 0)
      out.push({
        key: 'deepen',
        title: `Deepen your connection with ${n.name}`,
        detail: `${fmt(n.monthsToNext)} more active ${n.monthsToNext === 1 ? 'month' : 'months'} to reach ${mult(n.multiplier)}.`,
        value: mult(n.multiplier),
        to: '#connections',
      })
    out.push({ key: 'create', title: 'Share something new', detail: 'You earn points too when people meaningfully engage with your posts.', value: null, to: '/app/new' })
    out.push({ key: 'react', title: 'React to a post you love', detail: 'Eligible creator points from a reaction are shared 50/50 with the original creator.', value: '50/50', to: '/app/discover' })
    out.push({ key: 'referral', title: 'Invite a friend', detail: `${fmt(LIVE_REFERRAL_POINTS)} CP once, when they qualify.`, value: `+${fmt(LIVE_REFERRAL_POINTS)} CP`, to: '#referrals' })
  } else if (i.livePoints) {
    if (i.cliqueSize === 0)
      out.push({ key: 'build_clique', title: 'Add creators to your Clique', detail: 'New posts from creators in your Clique are the ones that earn.', value: null, to: '/app/clique' })
    out.push({
      key: 'progression',
      title: 'Keep up with your Clique each week',
      detail: `Each qualified view of a new post earns ${LIVE_PROGRESSION[0]} CP, rising to ${LIVE_PROGRESSION.slice(1).join(', ').replace(/, (\d+)$/, ' and $1')} CP as you keep coming back.`,
      value: `+${LIVE_PROGRESSION[0]} CP`,
      to: '/app',
    })
    out.push({ key: 'react', title: 'React to a post you love', detail: 'Eligible creator points from a reaction are shared 50/50 with the original creator.', value: '50/50', to: '/app/discover' })
    out.push({ key: 'create', title: 'Share something new', detail: 'You earn creator points when members give your new posts qualified views.', value: null, to: '/app/new' })
    out.push({ key: 'referral', title: 'Invite a friend', detail: `${fmt(LIVE_REFERRAL_POINTS)} CP once, when they qualify.`, value: `+${fmt(LIVE_REFERRAL_POINTS)} CP`, to: '#referrals' })
  } else if (i.cliqueLoyalty) {
    const base = i.rules?.loyalty?.basePoints ?? i.loyalty?.basePoints ?? TODAY_BASE_POINTS
    if (i.cliqueSize === 0)
      out.push({ key: 'build_clique', title: 'Add creators to your Clique', detail: 'New posts from creators in your Clique are the ones that earn.', value: null, to: '/app/clique' })
    // The closest Boost this week, where the boosts are in force and the server says how far each creator is.
    const intro = i.rules?.loyalty?.periodicBonusIntro ?? null
    const plus = i.rules?.loyalty?.periodicBonusBoosted ?? null
    const bonusOn = i.rules ? intro !== null || plus !== null : (i.boost?.creators.length ?? 0) > 0
    const near = bonusOn && i.boost && i.boost.earningStatus !== 'bonus_paused'
      ? i.boost.creators
          .filter((c) => c.earning && c.status !== 'boosted' && c.needed !== null && c.enjoyed !== null && c.needed > c.enjoyed)
          .sort((a, b) => a.needed! - a.enjoyed! - (b.needed! - b.enjoyed!))[0]
      : undefined
    out.push({ key: 'clique_views', title: 'Keep up with your Clique', detail: `${fmt(base)} CP for each new post from your Clique you give a qualified view.`, value: `+${fmt(base)} CP`, to: '/app' })
    if (near) {
      const left = near.needed! - near.enjoyed!
      const bonus = near.status === 'introductory' ? plus : intro
      out.push({
        key: 'boost',
        title: `${near.status === 'introductory' ? 'Boost Plus' : 'Boost'} with ${near.name}`,
        detail: `${fmt(left)} more of their new posts this week.`,
        value: bonus !== null ? `+${fmt(bonus)} CP` : null,
        to: '/app/clique',
      })
    }
    if (referral !== null && referral > 0)
      out.push({ key: 'referral', title: 'Invite a friend', detail: `${fmt(referral)} CP for each qualified referral.`, value: `+${fmt(referral)} CP`, to: '#referrals' })
  } else {
    // The earlier per-action rules, while they are still in force: the schedule says what earns.
    const earning = (i.schedule ?? []).filter((x) => x.general > 0 && x.action !== 'qualified_referral' && x.action !== 'qualified_referral_recognition' && x.action !== 'own_audience_referral')
    if (earning.length > 0)
      out.push({ key: 'engage', title: 'Earn on the posts you enjoy', detail: earning.slice(0, 3).map((x) => `${x.label} +${fmt(x.general)}`).join(' · '), value: null, to: '/app/boost' })
    if (referral !== null && referral > 0)
      out.push({ key: 'referral', title: 'Invite a friend', detail: `${fmt(referral)} CP for each qualified referral.`, value: `+${fmt(referral)} CP`, to: '#referrals' })
  }
  return out.slice(0, 3)
}

/** The labels for the source keys the server sends (app_my_points_by_source); its own label wins for anything else. */
export const SOURCE_LABELS: Record<string, string> = {
  clique_views: 'Qualified views of your Clique',
  progression: 'Relationship progression',
  boost: 'Weekly Boost',
  creator_views: 'Views of your posts',
  reaction_attribution: 'Reactions (50/50 Split)',
  qualified_referral: 'Referrals',
  feedback_recognition: 'Feedback recognition',
  legacy: 'Earlier rules',
}
export const SIDE_LABELS: Record<PointsSourceSide, string> = { audience: 'As audience', creator: 'As creator', other: 'Other' }

/**
 * SP-PRODUCT-005I revised: the revised engine's source keys (app_my_points_by_source since 20270130000000). The
 * reaction shares say "50/50 Split" only while live_points is on (sourceLabel removes it otherwise).
 */
export const REVISED_SOURCE_LABELS: Record<string, string> = {
  supporter: 'Supporting creators',
  creator: 'Engagement with your posts',
  reaction_author_share: 'Your reactions (50/50 Split)',
  reaction_original_share: 'Reactions to your posts (50/50 Split)',
}
/** While the revised engine is in force, earlier sources are named without the superseded weekly wording. */
const IN_FORCE_SOURCE_LABELS: Record<string, string> = { boost: 'Earlier bonuses', progression: 'Earlier progression' }
/** While the revised engine is in force: the two sides as the founder names them. */
export const REVISED_SIDE_LABELS: Record<PointsSourceSide, string> = { audience: 'As a supporter', creator: 'As a creator', other: 'Other' }

export type SourceLabelOptions = { livePoints?: boolean; inForce?: boolean }
const FIFTY = /\s*\(?50\s*\/\s*50( Split)?\)?/gi

/**
 * A source's label: the app's own for the keys it knows (the server's label otherwise). While live_points is off no
 * label says "50/50" (nothing may imply a split creators would be earning under today's rules). Without options the
 * label is the one the app has always shown.
 */
export function sourceLabel(key: string, label: string | null, o?: SourceLabelOptions): string {
  const raw = (o?.inForce && o.livePoints ? IN_FORCE_SOURCE_LABELS[key] : undefined) ?? SOURCE_LABELS[key] ?? REVISED_SOURCE_LABELS[key] ?? label ?? 'Other'
  if (!o || o.livePoints) return raw
  return raw.replace(FIFTY, '').trim() || 'Other'
}

/** The side labels for the engine in force. */
export const sideLabels = (o?: SourceLabelOptions): Record<PointsSourceSide, string> => (o?.inForce && o.livePoints ? REVISED_SIDE_LABELS : SIDE_LABELS)
