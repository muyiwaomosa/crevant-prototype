import type { ConnectionLevel, ConnectionProgress, EarningRules, MyPoints, MyQualification, PointsScheduleItem, PointsSourceSide } from './api'
import type { BoostView } from './boostStatus'
import type { LoyaltyAccount } from './connection'

/**
 * SP-PRODUCT-005 005D (split_journey): the plain logic behind the redesigned My Split. Pure functions over what the
 * server already returned, so each answer is testable on its own:
 *   - Where am I?            journeyBalance, journeyLevels
 *   - Where am I going?      journeyGoal (qualification at the server's target; no numeric goal when it sends none)
 *   - How do I get there?    nextActions (only what the rules in force would really award)
 * Nothing converts points to money; no value per point.
 */

/**
 * The qualification threshold always comes from the server (app_my_qualification, else the progress row's
 * qualification_target). The founder has still to choose it (500 or 2,500), so the client never supplies a number of
 * its own: with none from the server My Split shows no numeric goal (`qualify-pending`).
 */
export const QUALIFICATION_GOAL_PENDING = 'Your goal will appear here'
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
  /** Qualification applies, but the server sent no threshold: no number is invented, and no progress is drawn. */
  | { kind: 'qualify-pending'; value: number }
  | { kind: 'none'; value: number }

/**
 * What the ring measures. Qualification while it applies: under the live Connection Points rules (005I, at the
 * server's threshold) or under today's one-currency economy before the consolidation retired supporter
 * qualification; with no threshold from the server, a pending goal without a number. Otherwise the next membership level, else nothing (the balance alone).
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
   * on. Progress only: its threshold (the server's, provisional; the client never supplies one), the points counted toward it and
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
    const target = p && p.qualificationTarget > 0 ? p.qualificationTarget : null
    if (target === null) return { kind: 'qualify-pending', value: counted }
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
  if (goal.kind === 'qualify-pending') return `${fmt(goal.value)} Connection Points. ${QUALIFICATION_GOAL_PENDING}.`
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

// ---------------------------------------------------------------------------
// SP-PRODUCT-005 UI corrections (founder review, Dec 19): "Earn more points", the simple actionable cards on My Split.
// Central message: the stronger your connections, the more you earn. Each card answers "what can I do right now?" with
// one direct action, and every figure is the engine in force:
//   revised   the revised engine is in force (live_points on, app_my_connections.in_force): base CP per qualified
//             engagement times the relationship multiplier, multipliers by active months, creators earn the same,
//             10 CP once per qualified referral.
//   live      live_points on, the revised engine not in force (005I): 4, 6, 8, 10 and 15 CP by active weeks; creators
//             earn on qualified views of their new posts; 10 CP once per qualified referral. No multipliers.
//   today     live_points off with Clique loyalty: base points per qualified view of a new Clique post, the weekly Boost
//             and Boost Plus where in force, referral per the schedule. Creators earn nothing: no Create card.
//   legacy    the earlier per-action schedule: what it lists, and the referral award.
// Nothing here converts points to money.

export type EarnEngine = 'revised' | 'live' | 'today' | 'legacy'
export type EarnCardKey = 'connect' | 'engage' | 'stay' | 'create' | 'invite'
export type EarnCard = {
  key: EarnCardKey
  title: string
  detail: string
  /** The figure on the card ("+1 CP", "up to 3.75x"); null for none. */
  value: string | null
  /** The figure a tile shows where `value` is left out because the words already say it. */
  figure?: string
  /** The direct action's label and where it goes. */
  action: string
  to: string
  /** The one card to do first (Connect while the Clique is empty, Engage otherwise). */
  primary: boolean
}

export type EarnInputs = {
  engine: EarnEngine
  paused: boolean
  /** Creators in the member's Clique when known; null when not. */
  cliqueSize: number | null
  /** revised: base CP, tiers (start months and multipliers), the active month rule. */
  revised?: { basePoints: number; tiers: ReadonlyArray<{ name: string; startMonths: number; multiplier: number }>; activeDays: number; periodDays: number; next: { name: string; monthsToNext: number; multiplier: number } | null } | null
  /** today: the base, the weekly bonuses (null when off) and the referral award. */
  today?: { base: number; boost: number | null; boostPlus: number | null; referral: number } | null
  /** today: the closest Boost this week, when the server says how far ("Boost with Ana Ruiz", "2 more of their new posts this week."). */
  boostNear?: { title: string; detail: string } | null
  /** legacy: the schedule (what earns, and the referral award). */
  schedule?: PointsScheduleItem[] | null
}

const firstOf = (name: string) => name.trim().split(/\s+/)[0] || name
const listAnd = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : (xs[0] ?? ''))

/** The Earn more points cards for the engine in force; none while rewards are paused. */
export function earnMoreCards(i: EarnInputs): EarnCard[] {
  if (i.paused) return []
  const empty = i.cliqueSize === 0
  const connect: EarnCard = {
    key: 'connect',
    title: 'Connect',
    detail: 'Add creators to your Clique. Their new posts are the ones that earn.',
    value: null,
    action: 'Build your Clique',
    to: '/app/clique',
    primary: empty,
  }
  const cards: EarnCard[] = [connect]
  if (i.engine === 'revised' && i.revised) {
    const r = i.revised
    const top = r.tiers[r.tiers.length - 1]
    cards.push({
      key: 'engage',
      title: 'Engage',
      detail: `Earn ${fmt(r.basePoints)} CP for each qualified engagement with a new post from your Clique, multiplied by your connection with that creator.`,
      value: `+${fmt(r.basePoints)} CP`,
      action: 'See new posts',
      to: '/app',
      primary: !empty,
    })
    const near = r.next && r.next.monthsToNext > 0 ? ` Next: ${r.next.name} reaches ${mult(r.next.multiplier)} in ${fmt(r.next.monthsToNext)} more active ${r.next.monthsToNext === 1 ? 'month' : 'months'}.` : ''
    cards.push({
      key: 'stay',
      title: 'Stay connected',
      detail: `Grow your multiplier through active months: ${listAnd(r.tiers.map((t) => mult(t.multiplier)))}. A month is active when you engage on ${fmt(r.activeDays)} different days in ${fmt(r.periodDays)}.${near}`,
      value: top ? `up to ${mult(top.multiplier)}` : null,
      action: 'See your Clique',
      to: '#connections',
      primary: false,
    })
    cards.push({
      key: 'create',
      title: 'Create',
      detail: `Earn when others meaningfully engage with your content: ${fmt(r.basePoints)} CP for each qualified engagement, with the same multiplier.`,
      value: null,
      figure: `+${fmt(r.basePoints)} CP`,
      action: 'Share something new',
      to: '/app/new',
      primary: false,
    })
    cards.push({ key: 'invite', title: 'Invite', detail: `Earn ${fmt(LIVE_REFERRAL_POINTS)} CP per qualified referral, once, when your friend qualifies.`, value: `+${fmt(LIVE_REFERRAL_POINTS)} CP`, action: 'Invite a friend', to: '#referrals', primary: false })
  } else if (i.engine === 'live') {
    cards.push({
      key: 'engage',
      title: 'Engage',
      detail: `Each qualified view of a new post from your Clique earns ${LIVE_PROGRESSION[0]} CP.`,
      value: `+${LIVE_PROGRESSION[0]} CP`,
      action: 'See new posts',
      to: '/app',
      primary: !empty,
    })
    cards.push({
      key: 'stay',
      title: 'Stay connected',
      detail: `Keep coming back week after week and each qualified view rises to ${listAnd(LIVE_PROGRESSION.slice(1).map(String))} CP.`,
      value: `up to ${LIVE_PROGRESSION[LIVE_PROGRESSION.length - 1]} CP`,
      action: 'See your Clique',
      to: '/app/clique',
      primary: false,
    })
    cards.push({ key: 'create', title: 'Create', detail: 'You earn creator points when members give your new posts qualified views.', value: null, action: 'Share something new', to: '/app/new', primary: false })
    cards.push({ key: 'invite', title: 'Invite', detail: `Earn ${fmt(LIVE_REFERRAL_POINTS)} CP per qualified referral, once, when your friend qualifies.`, value: `+${fmt(LIVE_REFERRAL_POINTS)} CP`, action: 'Invite a friend', to: '#referrals', primary: false })
  } else if (i.engine === 'today' && i.today) {
    const t = i.today
    cards.push({
      key: 'engage',
      title: 'Engage',
      detail: `${fmt(t.base)} CP for each new post from your Clique you give a qualified view.`,
      value: `+${fmt(t.base)} CP`,
      action: 'See new posts',
      to: '/app',
      primary: !empty,
    })
    if (t.boost !== null || t.boostPlus !== null)
      cards.push({
        key: 'stay',
        title: 'Stay connected',
        detail: i.boostNear
          ? `${i.boostNear.title}: ${i.boostNear.detail}`
          : `Keep up with a creator each week for a Boost${t.boost !== null ? ` (+${fmt(t.boost)} CP)` : ''}${t.boostPlus !== null ? `, then Boost Plus (+${fmt(t.boostPlus)} CP)` : ''}.`,
        value: t.boost !== null ? `+${fmt(t.boost)} CP` : null,
        action: 'See your Clique',
        to: '/app/clique',
        primary: false,
      })
    if (t.referral > 0)
      cards.push({ key: 'invite', title: 'Invite', detail: `Earn ${fmt(t.referral)} CP per qualified referral.`, value: `+${fmt(t.referral)} CP`, action: 'Invite a friend', to: '#referrals', primary: false })
  } else {
    const earning = (i.schedule ?? []).filter((x) => x.general > 0 && x.action !== 'qualified_referral' && x.action !== 'qualified_referral_recognition' && x.action !== 'own_audience_referral')
    if (earning.length > 0)
      cards.push({ key: 'engage', title: 'Engage', detail: earning.slice(0, 3).map((x) => `${x.label} +${fmt(x.general)}`).join(' · '), value: null, action: 'See how', to: '/app/boost', primary: !empty })
    const referral = i.schedule?.find((x) => x.action === 'qualified_referral')?.general ?? null
    if (referral !== null && referral > 0)
      cards.push({ key: 'invite', title: 'Invite', detail: `Earn ${fmt(referral)} CP per qualified referral.`, value: `+${fmt(referral)} CP`, action: 'Invite a friend', to: '#referrals', primary: false })
  }
  if (!cards.some((c) => c.primary)) cards[0].primary = true
  return cards
}

/** "Next: 1.5x in 1 more active month" for a relationship; the deepest when there is no next tier. */
export function cliqueMilestone(next: { name: string; multiplier: number; monthsToNext: number } | null, inForce: boolean): string {
  if (!next) return 'You’ve reached the deepest connection.'
  if (next.monthsToNext <= 0) return `${next.name} is next.`
  return `${fmt(next.monthsToNext)} more ${next.monthsToNext === 1 ? 'active month' : 'active months'} to reach ${inForce ? mult(next.multiplier) : next.name}.`
}

export { firstOf }

// ---------------------------------------------------------------------------
// SP-PRODUCT-007G (Porcelain): the My Split snapshot. Pure functions over what the server already returned: the
// milestone (journeyGoal), one next action only when it can be calculated exactly, and today's points per Clique member.

/**
 * The time zone of the points day. The points engines count a day with sim.day_start(time_zone) (20261230000000):
 * the loyalty engine with its configuration's time_zone (app_earning_rules.loyalty.time_zone), the Connection Score
 * rules with theirs (app_boost_overview.time_zone). The snapshot takes the engine's own zone where the server sends it;
 * with none, it counts no "today" at all rather than guess one (null).
 */
export function pointsDayZone(o: { loyaltyEngine: boolean; loyaltyZone: string | null | undefined; rulesZone: string | null | undefined }): string | null {
  const valid = (z: string | null | undefined) => {
    if (!z) return null
    try {
      new Intl.DateTimeFormat('en-CA', { timeZone: z })
      return z
    } catch {
      return null
    }
  }
  return o.loyaltyEngine ? (valid(o.loyaltyZone) ?? valid(o.rulesZone)) : (valid(o.rulesZone) ?? valid(o.loyaltyZone))
}

/** The calendar day (YYYY-MM-DD) an instant falls on in the points day's time zone. */
export function pointsDay(at: string | Date, zone: string): string {
  const d = typeof at === 'string' ? new Date(at) : at
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

/** "Toronto" for America/Toronto: the place a member recognises the points day by. */
export const zoneCity = (zone: string) => (zone.split('/').pop() ?? zone).replace(/_/g, ' ')

export type SnapshotAction =
  /** "N more qualified views": each at the server's fixed base, total = views x base, reaching the milestone. */
  | { kind: 'views'; views: number; each: number; total: number }
  /** An empty Clique: the one thing to do first (no number). */
  | { kind: 'clique' }

/**
 * The snapshot's one next action, only when it is exactly calculable:
 *   - nothing while rewards are paused, or without a numeric milestone still ahead;
 *   - an empty Clique: add creators first (no number);
 *   - "N more qualified views" only under today's fixed engine (Clique loyalty, live_points off) with the server's own
 *     base points per view and no weekly bonus in force (a Boost would make a view worth more, so N would be wrong).
 *     Under multipliers (revised engine), the weekly progression (live_points) or the earlier per-action schedule, or
 *     whenever a bonus or the base is unknown, nothing: no "N more" is guessed.
 */
export function snapshotNextAction(i: {
  engine: EarnEngine
  paused: boolean
  goal: JourneyGoal | null
  /** The server's base points per qualified view (app_earning_rules or app_loyalty_summary); null when it sent none. */
  basePoints: number | null
  /** Whether a weekly bonus could add to a view: true, false, or null when unknown. */
  bonusInForce: boolean | null
  cliqueSize: number | null
}): SnapshotAction | null {
  if (i.paused) return null
  if (i.cliqueSize === 0) return { kind: 'clique' }
  if (i.engine !== 'today' || i.bonusInForce !== false) return null
  if (i.basePoints === null || !Number.isFinite(i.basePoints) || i.basePoints <= 0) return null
  const g = i.goal
  if (!g || (g.kind !== 'qualify' && g.kind !== 'level')) return null
  if ((g.kind === 'qualify' && g.qualified) || g.remaining <= 0) return null
  const views = Math.ceil(g.remaining / i.basePoints)
  return { kind: 'views', views, each: i.basePoints, total: views * i.basePoints }
}

/** One ledger entry the breakdown reads, from either source (app_points_activity or app_my_points_history). */
export type DayEntry = {
  at: string
  points: number
  /** The creator's id where the source names it (app_points_activity), else null. */
  creatorId: string | null
  creatorUsername: string | null
  postId: string | null
  /** confirmed counts in the balance; pending is recorded but not counted yet; excluded is neither (rejected, refused). */
  state: 'confirmed' | 'pending' | 'excluded'
}

export type CliqueMember = { id: string; username: string; displayName: string }
export type CliqueDayRow = { member: CliqueMember; confirmed: number; pending: number; posts: number }

/**
 * Today's points per Clique member: the entries of the points day (in the engine's zone) whose creator is in the
 * member's Clique, summed per creator from the server's own entries (never an estimate). Confirmed and pending are kept
 * apart; rejected entries are left out; a reversal (negative) cancels its award. `posts` counts the distinct posts behind
 * the confirmed points. Largest first; creators with nothing today are left out.
 */
export function todayByCliqueMember(entries: DayEntry[], clique: CliqueMember[], zone: string, now: Date = new Date()): CliqueDayRow[] {
  const today = pointsDay(now, zone)
  const byId = new Map(clique.map((m) => [m.id, m]))
  const byName = new Map(clique.map((m) => [m.username.toLowerCase(), m]))
  const rows = new Map<string, CliqueDayRow & { postIds: Set<string> }>()
  for (const e of entries) {
    if (e.state === 'excluded' || !e.at || pointsDay(e.at, zone) !== today) continue
    const m = (e.creatorId ? byId.get(e.creatorId) : undefined) ?? (e.creatorUsername ? byName.get(e.creatorUsername.toLowerCase()) : undefined)
    if (!m) continue
    const row = rows.get(m.id) ?? { member: m, confirmed: 0, pending: 0, posts: 0, postIds: new Set<string>() }
    if (e.state === 'pending') row.pending += e.points
    else {
      row.confirmed += e.points
      if (e.postId && e.points > 0) row.postIds.add(e.postId)
    }
    rows.set(m.id, row)
  }
  return [...rows.values()]
    .map(({ postIds, ...r }) => ({ ...r, posts: postIds.size }))
    .filter((r) => r.confirmed > 0 || r.pending > 0)
    .sort((a, b) => b.confirmed - a.confirmed || b.pending - a.pending || a.member.displayName.localeCompare(b.member.displayName))
}
