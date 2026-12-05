/**
 * Progression (SP-PRG-001; 20261217000000 and 20261218000000): goals,
 * qualification status and SIMULATED earnings in My Split, and the founder's
 * goals, review, holds, corrections and scorecard in Control Center. Shown to
 * members only while the progression switch is on. Nothing here is paid.
 */
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Card, buttonClass } from '../components/ui'
import { Message, Spinner } from '../public/auth/AuthUi'
import {
  messageFor,
  type EarningsByState,
  type FounderGoals,
  type GoalAudience,
  type GoalStep,
  type MyProgress,
  type ProgressJourney,
  type ProgressionQueue,
  type ProgressionReport,
  type Activation,
  type ActivationMetric,
  type QualificationStatus,
} from './api'
import { useAppApi } from './AppApiContext'

/**
 * What each measure means, in the member's words (SP-PRG-001, CQ and FQ). The
 * labels of the Connect and Create goals are the founder's (UX-004-06).
 */
export const GOAL_TEXT: Record<string, { label: string; unit: string }> = {
  original_posts: { label: 'Publish eligible original posts', unit: 'posts' },
  posting_weeks: { label: 'Publish consistently across the required weeks (last 28 days)', unit: 'weeks' },
  genuine_followers: { label: 'Build genuine followers', unit: 'followers' },
  clique_connections: { label: 'Be added to other members’ Cliques', unit: 'members' },
  returning_supporters: { label: 'Build returning active supporters (last 28 days)', unit: 'supporters' },
  clique_creators: { label: 'Add creators to your Clique', unit: 'creators' },
  meaningful_engagements: { label: 'Comment, save or repost thoughtfully', unit: 'times' },
  engaged_creators: { label: 'Support different creators', unit: 'creators' },
  supporting_weeks: { label: 'Support your Clique in different weeks (last 28 days)', unit: 'weeks' },
  external_shares: { label: 'Share posts outside Splitpost', unit: 'shares' },
  qualified_referrals: { label: 'Bring people who join and follow a creator', unit: 'referrals' },
}

/** One plain sentence per goal, from the approved definitions (SP-PRG-001 CQ-01 to CQ-05, FQ-01 to FQ-05). No new rule. */
export const GOAL_DESCRIPTION: Record<string, string> = {
  original_posts: 'Your own posts that are still up. Reposts, drafts and removed posts don’t count.',
  posting_weeks: 'Weeks (Monday to Sunday, UTC) in the last 28 days in which you published at least one original post. Several posts in one week count once.',
  genuine_followers: 'Active members with a verified email who follow you now. Your own account doesn’t count.',
  clique_connections: 'Active members with a verified email who keep you in their Clique now.',
  returning_supporters: 'Followers who commented thoughtfully on, saved or reposted your posts in at least two different weeks of the last 28 days.',
  clique_creators: 'Creators you keep in your Clique now. Following someone doesn’t add them; you choose who joins.',
  meaningful_engagements: 'Thoughtful comments, saves and reposts on other people’s posts, counted once each within the daily limits. Likes don’t count.',
  engaged_creators: 'Different creators whose posts you have commented on thoughtfully, saved or reposted.',
  supporting_weeks: 'Weeks in the last 28 days in which you meaningfully supported at least one creator in your Clique.',
  external_shares: 'Posts by other people that you shared outside Splitpost, one per post.',
  qualified_referrals: 'People who joined through your personal link, confirmed they are adults and verified their email, and whose own first follow was a creator other than you, approved after a review.',
}
export const goalDescription = (metric: string) => GOAL_DESCRIPTION[metric] ?? ''
export const goalText = (metric: string) => GOAL_TEXT[metric] ?? { label: metric, unit: '' }

/** One clear next action per open goal (UX-03): where the member does it. No new rule: it only points to the place. */
export const NEXT_ACTION: Record<string, { label: string; to: string }> = {
  original_posts: { label: 'Create a post', to: '/app/new' },
  posting_weeks: { label: 'Post this week', to: '/app/new' },
  genuine_followers: { label: 'Invite people who follow you elsewhere', to: '/app/split#invite' },
  clique_connections: { label: 'Post something your supporters will value', to: '/app/new' },
  returning_supporters: { label: 'Post for your supporters', to: '/app/new' },
  clique_creators: { label: 'Choose your Clique', to: '/app/clique' },
  meaningful_engagements: { label: 'Find a post to support', to: '/app/discover' },
  engaged_creators: { label: 'Discover creators', to: '/app/discover' },
  supporting_weeks: { label: 'Support your Clique this week', to: '/app' },
  external_shares: { label: 'Share a post you value', to: '/app' },
  qualified_referrals: { label: 'Invite someone', to: '/app/split#invite' },
}

/** A small ring: goals done out of the total (decorative; the text says the same). */
export function GoalRing({ done, total, tone = 'brand', size = 48 }: { done: number; total: number; tone?: 'brand' | 'green'; size?: number }) {
  const r = 20
  const c = 2 * Math.PI * r
  const share = total > 0 ? done / total : 0
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }} aria-hidden="true">
      <svg width={size} height={size} viewBox="0 0 48 48">
        <circle cx="24" cy="24" r={r} fill="none" stroke="#efe9de" strokeWidth="5" />
        <circle
          cx="24"
          cy="24"
          r={r}
          fill="none"
          stroke={tone === 'green' ? '#0f7a64' : '#2447a6'}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={`${(c * share).toFixed(1)} ${c.toFixed(1)}`}
          transform="rotate(-90 24 24)"
        />
      </svg>
      <span className="absolute font-display text-caption font-extrabold tabular-nums text-ink-900">
        {done}/{total}
      </span>
    </span>
  )
}

/** Goals met and the first open goal of a journey, when its goals are set. */
export function journeyProgress(j: ProgressJourney) {
  const set = j.steps.length > 0 && j.steps.every((s) => s.target !== null)
  const done = j.steps.filter((s) => s.target !== null && s.value >= s.target).length
  const next = j.steps.find((s) => s.target !== null && s.value < s.target)
  return { set, done, total: j.steps.length, next }
}

const STATUS_TEXT: Record<QualificationStatus, string> = {
  in_progress: 'In progress',
  under_review: 'Under review',
  qualified: 'Qualified',
  eligibility_paused: 'Eligibility paused',
  revoked: 'Qualification revoked',
  retired: 'No qualification needed',
}

function dollars(cents: number) {
  return `${cents < 0 ? '−' : ''}$${(Math.abs(cents) / 100).toFixed(2)}`
}

/** Loads the member's progress; undefined while loading, null where unavailable. */
export function useMyProgress() {
  const api = useAppApi()
  const [p, setP] = useState<MyProgress | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    api.myProgress().then(
      (x) => live && setP(x),
      () => live && setP(null),
    )
    return () => {
      live = false
    }
  }, [api])
  return p
}

/** Connection Points as one bar: recognition and reward eligible. */
export function PointsBar({ recognized, redeemable }: { recognized: number; redeemable: number }) {
  const total = recognized + redeemable
  const share = total > 0 ? Math.round((recognized / total) * 100) : 0
  return (
    <div data-testid="points-bar">
      <Card className="p-5">
        <div className="flex items-baseline justify-between">
          <h2 className="font-bold text-ink-900">Connection Points</h2>
          <span className="font-display text-title font-extrabold tabular-nums text-ink-900">{total.toLocaleString('en-US')}</span>
        </div>
        <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-ink-100" aria-hidden="true">
          <div className="bg-sp-secondary" style={{ width: `${share}%` }} />
          <div className="bg-sp-accent" style={{ width: `${total > 0 ? 100 - share : 0}%` }} />
        </div>
        <div className="mt-1.5 flex justify-between text-caption text-ink-600">
          <span>Recognition {recognized.toLocaleString('en-US')}</span>
          <span>Reward-eligible {redeemable.toLocaleString('en-US')}</span>
        </div>
      </Card>
    </div>
  )
}

export function EarningsRow({ e, testId, estimatedCents }: { e: EarningsByState; testId: string; estimatedCents?: number }) {
  const cells: Array<[string, number]> = [
    ['Accumulated', e.accumulatedCents],
    ['Locked', e.lockedCents],
    ['Unlocked', e.eligibleCents],
    ['Settled', e.settledCents],
  ]
  return (
    <div className="mt-4 rounded-2xl border-2 border-dashed border-sp-secondary p-3" data-testid={testId}>
      <div className="flex items-center justify-between">
        <span className="text-body font-bold text-ink-900">Earnings</span>
        <span className="rounded-full bg-sp-secondary-tint px-2 py-0.5 text-caption font-bold text-sp-secondary-text">Simulated</span>
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {cells.map(([label, cents]) => (
          <div key={label}>
            <dt className="text-caption text-ink-600">{label}</dt>
            <dd className="font-display text-subhead font-extrabold tabular-nums text-ink-900">{dollars(cents)}</dd>
          </div>
        ))}
      </dl>
      {e.pausedCents !== 0 && <p className="mt-2 text-caption text-ink-700">Paused while under review: {dollars(e.pausedCents)} (part of Accumulated).</p>}
      {estimatedCents !== undefined && estimatedCents > 0 && (
        <p className="mt-2 text-caption text-ink-700">
          Estimated for your reward-eligible points this month: {dollars(estimatedCents)}. It is fixed when the month closes.
        </p>
      )}
    </div>
  )
}

/** The approved rule, in one sentence: meeting every goal starts a review; it never unlocks by itself. */
export const REVIEW_RULE = 'Meeting all the required goals starts an eligibility review. Nothing unlocks automatically: locked amounts unlock only if the review is approved.'

/** One plain sentence for where the member stands, and what happens next. */
export function statusLine(j: ProgressJourney, goalsSet: boolean, next: GoalStep | undefined): string {
  switch (j.status) {
    case 'under_review':
      return 'You have met all the required goals, so your eligibility is under review. Locked earnings unlock only after your review is approved.'
    case 'qualified':
      return 'Qualified after review. These simulated earnings are unlocked. Nothing is paid during the pilot.'
    case 'eligibility_paused':
      return 'Qualified, but release is paused while a review or restriction is in place. Your qualification is kept.'
    case 'revoked':
      return 'Your qualification was revoked after a review. See the message below about appealing.'
    default:
      if (!goalsSet) return 'Your progress so far. The goals have not been set yet, so nothing unlocks for now.'
      return next
        ? `Next: ${goalText(next.metric).label.toLowerCase()}.`
        : 'You have met every goal. An eligibility review starts next; nothing unlocks until it is approved.'
  }
}

export const STATUS_TONE: Record<QualificationStatus, string> = {
  in_progress: 'bg-brand-50 text-brand-800',
  under_review: 'bg-spark-100 text-spark-700',
  qualified: 'bg-sp-secondary-tint text-sp-secondary-text',
  eligibility_paused: 'bg-ink-100 text-ink-800',
  revoked: 'bg-danger-tint text-danger',
  retired: 'bg-ink-100 text-ink-800',
}

export function StatusPill({ status, testId }: { status: QualificationStatus; testId?: string }) {
  return (
    <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-caption font-bold ${STATUS_TONE[status]}`} data-testid={testId}>
      {STATUS_TEXT[status]}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Your Splitpost Journey (UX-004-06): the same approved goals, grouped by what
// the member does rather than by who they are. Nobody picks an identity: every
// goal shows the earnings it counts toward, and each entitlement keeps its own
// status. Presentation only: the goals, targets, statuses and amounts are the
// server's (app_my_progress), and no combined figure across both entitlements
// is ever shown.

/** The member-facing names of the two independent entitlements. */
export const ENTITLEMENT: Record<GoalAudience, string> = { consumer: 'Supporter earnings', creator: 'Creator earnings' }

export type JourneyCategoryKey = 'connect' | 'create' | 'contribute'
export type JourneyCategory = { key: JourneyCategoryKey | 'earn'; title: string; tagline: string; metrics: Array<{ metric: string; audience: GoalAudience }> }

/**
 * The four principles, in order, with every approved metric (sim.goal_metrics)
 * mapped to exactly one of them. Earn holds no metric: it explains how the
 * goals above lead to each entitlement's review and unlock.
 */
export const JOURNEY_CATEGORIES: JourneyCategory[] = [
  {
    key: 'connect',
    title: 'Connect',
    tagline: 'Build meaningful relationships',
    metrics: [
      { metric: 'clique_creators', audience: 'consumer' },
      { metric: 'genuine_followers', audience: 'creator' },
      { metric: 'clique_connections', audience: 'creator' },
      { metric: 'returning_supporters', audience: 'creator' },
    ],
  },
  {
    key: 'create',
    title: 'Create',
    tagline: 'Share something valuable',
    metrics: [
      { metric: 'original_posts', audience: 'creator' },
      { metric: 'posting_weeks', audience: 'creator' },
    ],
  },
  {
    key: 'contribute',
    title: 'Contribute',
    tagline: 'Help others grow',
    metrics: [
      { metric: 'meaningful_engagements', audience: 'consumer' },
      { metric: 'engaged_creators', audience: 'consumer' },
      { metric: 'supporting_weeks', audience: 'consumer' },
      { metric: 'external_shares', audience: 'consumer' },
      { metric: 'qualified_referrals', audience: 'consumer' },
    ],
  },
  { key: 'earn', title: 'Earn', tagline: 'Benefit from the value you help create', metrics: [] },
]

const mapped = (metric: string, audience: GoalAudience) => JOURNEY_CATEGORIES.some((c) => c.metrics.some((m) => m.metric === metric && m.audience === audience))

/** The category a goal belongs to. A metric outside the approved catalogue goes to the closest fit for its entitlement. */
export function categoryFor(metric: string, audience: GoalAudience): JourneyCategoryKey {
  for (const c of JOURNEY_CATEGORIES) if (c.key !== 'earn' && c.metrics.some((m) => m.metric === metric && m.audience === audience)) return c.key
  return audience === 'creator' ? 'create' : 'contribute'
}

/** A goal as the journey shows it: the server's step, the entitlement it counts toward, and that entitlement's status. */
export type JourneyGoal = GoalStep & { audience: GoalAudience; status: QualificationStatus }

/** The goals of one category, in the approved order, from the server's progress only (a goal it doesn't report isn't shown). */
export function categoryGoals(progress: Extract<MyProgress, { enabled: true }>, key: JourneyCategoryKey): JourneyGoal[] {
  const out: JourneyGoal[] = []
  const category = JOURNEY_CATEGORIES.find((c) => c.key === key)!
  for (const { metric, audience } of category.metrics) {
    const step = progress[audience].steps.find((s) => s.metric === metric)
    if (step) out.push({ ...step, audience, status: progress[audience].status })
  }
  // Anything else the server reports, placed in its closest category, so nothing is dropped.
  for (const audience of ['consumer', 'creator'] as const)
    for (const step of progress[audience].steps)
      if (!mapped(step.metric, audience) && categoryFor(step.metric, audience) === key) out.push({ ...step, audience, status: progress[audience].status })
  return out
}

/** Where a goal stands, in words: never inferred beyond the server's value, target and status. */
export function goalState(g: JourneyGoal): 'achieved' | 'in_progress' | 'not_set' | 'not_needed' {
  if (g.target === null) return 'not_set'
  if (g.value >= g.target) return 'achieved'
  return g.status === 'in_progress' ? 'in_progress' : 'not_needed'
}
const GOAL_STATE_TEXT = { achieved: 'Achieved', in_progress: 'In progress', not_set: 'Not set yet', not_needed: 'Not needed now' } as const

export function EntitlementTag({ audience }: { audience: GoalAudience }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-caption font-bold ${audience === 'creator' ? 'bg-brand-50 text-brand-800' : 'bg-sp-secondary-tint text-sp-secondary-text'}`}
      data-testid="goal-entitlement"
    >
      <span className="sr-only">Counts toward </span>
      {ENTITLEMENT[audience]}
    </span>
  )
}

/** One measurable goal: what it is, progress against target, a bar, its status and where to do it. Achieved goals stay as achievements. */
function JourneyGoalRow({ goal }: { goal: JourneyGoal }) {
  const t = goalText(goal.metric)
  const state = goalState(goal)
  const action = NEXT_ACTION[goal.metric]
  const shown = goal.target === null ? goal.value : Math.min(goal.value, goal.target)
  return (
    <li className="py-3" data-testid="journey-goal" data-metric={goal.metric} data-audience={goal.audience} data-state={state}>
      <div className="flex items-start gap-2.5">
        <span
          className={`mt-0.5 inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full ${state === 'achieved' ? 'bg-success text-white' : 'bg-ink-200'}`}
          aria-hidden="true"
        >
          {state === 'achieved' && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h4 className="text-body font-semibold text-ink-900">{t.label}</h4>
            <EntitlementTag audience={goal.audience} />
          </div>
          <p className="mt-0.5 text-meta leading-relaxed text-ink-600">{goalDescription(goal.metric)}</p>
          <div className="mt-2 flex items-center gap-3">
            <span className="block h-1.5 flex-1 overflow-hidden rounded-full bg-ink-100" aria-hidden="true">
              {goal.target !== null && (
                <span
                  className={`block h-full rounded-full ${state === 'achieved' ? 'bg-success' : 'bg-brand-600'}`}
                  style={{ width: `${Math.round((shown / Math.max(1, goal.target)) * 100)}%` }}
                />
              )}
            </span>
            <span className="shrink-0 text-meta tabular-nums text-ink-700" data-testid="goal-progress">
              {goal.target === null ? `${goal.value} ${t.unit}` : `${shown} of ${goal.target} ${t.unit}`}
            </span>
          </div>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-meta">
            <span className={`font-semibold ${state === 'achieved' ? 'text-sp-secondary-text' : 'text-ink-700'}`} data-testid="goal-status">
              {GOAL_STATE_TEXT[state]}
            </span>
            {state === 'in_progress' && goal.target !== null && <span className="text-ink-600">{Math.max(0, goal.target - goal.value)} more to go</span>}
            {state === 'in_progress' && action && (
              <Link to={action.to} className="inline-flex min-h-11 items-center gap-0.5 font-semibold text-brand-700" data-testid="goal-action">
                {action.label} <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            )}
          </p>
        </div>
      </div>
    </li>
  )
}

function CategoryCard({ category, goals, children }: { category: JourneyCategory; goals?: JourneyGoal[]; children?: ReactNode }) {
  const id = `journey-${category.key}-title`
  return (
    <section aria-labelledby={id} data-testid={`journey-${category.key}`}>
      <Card className="p-4 sm:p-5">
        <h3 id={id} className="font-display text-subhead font-extrabold text-ink-900">
          {category.title}
          <span className="font-sans text-body font-semibold text-ink-600">, {category.tagline}</span>
        </h3>
        {goals && goals.length > 0 && (
          <ul className="mt-1 divide-y divide-ink-100">
            {goals.map((g) => (
              <JourneyGoalRow key={`${g.audience}-${g.metric}`} goal={g} />
            ))}
          </ul>
        )}
        {goals && goals.length === 0 && <p className="mt-2 text-meta text-ink-600">No goals here are set yet.</p>}
        {children}
      </Card>
    </section>
  )
}

const GROWTH: Record<GoalAudience, string[]> = {
  creator: [
    'Reply to the comments of people who come back.',
    'Post in the weeks your supporters are most active.',
    'Look at Reach and Connection in Your Insights to see what brings people back.',
  ],
  consumer: ['Keep supporting the creators in your Clique.', 'Discover a new creator in Discover.', 'Tell a creator what their post meant to you.'],
}

/** One entitlement in Earn: its own goals, status, locked and unlocked amounts, and what happens next. Independent of the other. */
function EntitlementPanel({
  audience,
  progress,
  estimatedCents,
}: {
  audience: GoalAudience
  progress: Extract<MyProgress, { enabled: true }>
  estimatedCents?: number
}) {
  const journey = progress[audience]
  const earnings = progress.earnings[audience]
  const { set, done, total, next } = journeyProgress(journey)
  const categories = Array.from(new Set(journey.steps.map((s) => JOURNEY_CATEGORIES.find((c) => c.key === categoryFor(s.metric, audience))!.title)))
  return (
    <div className="rounded-2xl border border-ink-100 p-4" data-testid={`entitlement-${audience}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h4 className="font-display text-subhead font-extrabold text-ink-900">{ENTITLEMENT[audience]}</h4>
        <StatusPill status={journey.status} testId={`entitlement-${audience}-status`} />
      </div>
      <p className="mt-0.5 text-meta text-ink-600" data-testid={`entitlement-${audience}-count`}>
        {set ? `${done} of ${total} of its goals met` : 'Its goals are not set yet'}
      </p>
      <p className="mt-1 text-meta text-ink-700" data-testid={`entitlement-${audience}-needs`}>
        Needs only its own goals{categories.length > 0 ? `, in ${categories.join(' and ')}` : ''}:{' '}
        {journey.steps.map((s) => goalText(s.metric).label.replace(/ \(last 28 days\)/, '').toLowerCase()).join('; ') || 'none reported yet'}.
      </p>
      {journeyNotices(progress, audience).map((n) => (
        <p key={`${n.kind}-${n.since}`} className="mt-2 rounded-xl bg-paper px-3 py-2 text-meta text-ink-800" data-testid="progress-notice">
          {n.message}{' '}
          <span className="text-ink-600">
            {n.kind === 'hold' ? 'Nothing is taken: it is paused while we review it.' : 'To appeal, send us a message through Feedback.'}
          </span>
        </p>
      ))}
      <p className="mt-2 text-meta leading-relaxed text-ink-700" data-testid={`entitlement-${audience}-line`}>
        {statusLine(journey, set, next)}
      </p>
      <EarningsRow e={earnings} testId={`earnings-${audience}`} estimatedCents={estimatedCents} />
      {journey.status === 'in_progress' && journey.goalsSince && set && (
        <p className="mt-2 text-caption text-ink-600">
          Goals in force since {new Date(journey.goalsSince).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}.
        </p>
      )}
      {(journey.status === 'qualified' || journey.status === 'eligibility_paused') && (
        <div className="mt-3" data-testid={`growth-${audience}`}>
          {journey.qualifiedAt && (
            <p className="text-meta text-ink-700">
              Qualified on {new Date(journey.qualifiedAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}.
            </p>
          )}
          <h5 className="mt-2 text-meta font-bold text-ink-900">Keep growing (optional)</h5>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-meta text-ink-700">
            {GROWTH[audience].map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
          <p className="mt-1 text-caption text-ink-600">Optional. Your qualification never depends on them.</p>
        </div>
      )}
    </div>
  )
}

/** The plain statement of independence, shown in Earn. */
export const INDEPENDENCE =
  'Supporter earnings and creator earnings are independent. Supporter earnings need only the supporter goals, and creator earnings need only the creator goals. Both apply to every member automatically: you never choose one, and you can work toward either, both or neither.'

/**
 * Your Splitpost Journey (shown only while progression is on): Connect,
 * Create and Contribute hold the goals, each tagged with the earnings it
 * counts toward; Earn shows each entitlement's own status and amounts.
 */
export function SplitpostJourney({ progress, estimatedCents }: { progress: Extract<MyProgress, { enabled: true }>; estimatedCents?: number }) {
  const [connect, create, contribute, earn] = JOURNEY_CATEGORIES
  const locked = progress.earnings.creator.lockedCents > 0 || progress.earnings.consumer.lockedCents > 0
  return (
    <div className="space-y-3" data-testid="splitpost-journey">
      <CategoryCard category={connect} goals={categoryGoals(progress, 'connect')} />
      <CategoryCard category={create} goals={categoryGoals(progress, 'create')} />
      <CategoryCard category={contribute} goals={categoryGoals(progress, 'contribute')} />
      <CategoryCard category={earn}>
        <p className="mt-2 text-meta leading-relaxed text-ink-800" data-testid="earn-independence">
          {INDEPENDENCE}
        </p>
        <div className="mt-3 space-y-3">
          <EntitlementPanel audience="consumer" progress={progress} estimatedCents={estimatedCents} />
          <EntitlementPanel audience="creator" progress={progress} />
        </div>
        <p className="mt-3 rounded-xl bg-ink-50 px-3 py-2 text-meta leading-relaxed text-ink-700" data-testid="review-rule">
          Goals can be met in any order. {REVIEW_RULE}
        </p>
        <div className="mt-3 space-y-1.5 text-meta leading-relaxed text-ink-700" data-testid="earn-allocation">
          <p>
            <strong className="text-ink-900">How contributions relate to rewards.</strong> Creator earnings are your simulated share of the advertising shown
            with your own posts. Supporter earnings come from the simulated fan rewards pool, which each month is shared across approved reward-eligible
            Connection Points; in the pilot, only qualified referrals are reward eligible.
          </p>
          <p>
            Your amounts build up whether or not you have qualified. The goals decide qualification, and qualification after review is what unlocks them;
            the goals don’t change how much is allocated.
          </p>
        </div>
        {locked && (
          <p className="mt-2 text-caption text-ink-600">
            Your legitimate allocated rewards remain attributed to you until you qualify, subject to applicable integrity and adjustment rules. All pilot
            amounts are simulated.
          </p>
        )}
      </CategoryCard>
    </div>
  )
}

/** Goals met, and qualification milestones, from the server's progress: achievements that stay. */
export function journeyAchievements(progress: Extract<MyProgress, { enabled: true }>): Array<{ key: string; title: string; audience: GoalAudience }> {
  const out: Array<{ key: string; title: string; audience: GoalAudience }> = []
  const day = (d: string) => new Date(d).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
  for (const a of ['consumer', 'creator'] as const) {
    const j = progress[a]
    if (j.status === 'qualified' || j.status === 'eligibility_paused')
      out.push({ key: `${a}-qualified`, title: `Qualified for ${ENTITLEMENT[a].toLowerCase()}${j.qualifiedAt ? ` on ${day(j.qualifiedAt)}` : ''}`, audience: a })
    if (j.status === 'under_review') out.push({ key: `${a}-review`, title: `All goals met for ${ENTITLEMENT[a].toLowerCase()}: eligibility review started`, audience: a })
    for (const s of j.steps)
      if (s.target !== null && s.value >= s.target) out.push({ key: `${a}-${s.metric}`, title: `${goalText(s.metric).label}: ${s.target} of ${s.target}`, audience: a })
  }
  return out
}

/**
 * Both journeys show for every member (BL-005, one account and one experience):
 * anyone can create and support, so creator goals are never hidden behind a
 * first post. Kept as a function so every caller stays the same.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function creatorJourneyShown(_progress: Extract<MyProgress, { enabled: true }>) {
  return true
}

/** The notices for one journey: a revocation names its journey; a hold names what it holds. */
export function journeyNotices(progress: Extract<MyProgress, { enabled: true }>, a: GoalAudience) {
  return progress.notices.filter((n) =>
    n.kind === 'revoked' ? n.audience === a : a === 'creator' ? n.scope !== 'consumer_allocation' : n.scope !== 'creator_entry',
  )
}

// ---------------------------------------------------------------------------
// Control Center

const control = 'mt-1 block min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-base text-ink-900'

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm font-semibold text-ink-800">
      {label}
      {children}
    </label>
  )
}

function GoalsForm({ audience, goals, onSaved }: { audience: GoalAudience; goals: FounderGoals; onSaved: () => void }) {
  const api = useAppApi()
  const current = goals.versions.find((v) => v.audience === audience)
  const metrics = goals.catalogue[audience]
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(metrics.map((m) => [m, current?.targets[m] !== undefined ? String(current.targets[m]) : ''])),
  )
  const [reason, setReason] = useState('')
  const [error, setError] = useState<unknown>(null)
  async function save(e: FormEvent) {
    e.preventDefault()
    setError(null)
    try {
      const targets = Object.fromEntries(metrics.map((m) => [m, Number(values[m])]))
      await api.founderSetGoals(audience, targets, reason)
      setReason('')
      onSaved()
    } catch (err) {
      setError(err)
    }
  }
  return (
    <form onSubmit={save} className="space-y-3 rounded-2xl bg-paper p-4" data-testid={`goal-form-${audience}`}>
      <h3 className="font-bold text-ink-900">{audience === 'creator' ? 'Creator goals' : 'Supporter goals'}</h3>
      <p className="text-meta text-ink-600">
        {current
          ? `In force since ${new Date(current.setAt).toLocaleDateString('en-US')}: ${current.reason}. ${goals.qualified[audience]} met.`
          : 'Not set. Until every value is set, nobody on this journey qualifies.'}
      </p>
      <p className="text-caption text-ink-600">
        Changing approved benchmarks needs your separate authorization (SP-PRG-001). Members who already met the goals keep their place.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {metrics.map((m) => (
          <Field key={m} label={goalText(m).label}>
            <input
              type="number"
              inputMode="numeric"
              value={values[m] ?? ''}
              onChange={(e) => setValues((v) => ({ ...v, [m]: e.target.value }))}
              className={control}
            />
          </Field>
        ))}
      </div>
      <Field label="Reason">
        <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} className={control} />
      </Field>
      {error !== null && <Message tone="error">{messageFor(error)}</Message>}
      <button type="submit" className={buttonClass('primary', 'sm')}>
        Save {audience === 'creator' ? 'creator' : 'supporter'} goals
      </button>
    </form>
  )
}

/** Review queue: approve after the integrity review, revoke with evidence, restore after an appeal; holds. */
function ReviewSection({ queue, onChanged }: { queue: ProgressionQueue; onChanged: (note: string) => void }) {
  const api = useAppApi()
  const [reason, setReason] = useState('')
  const [evidence, setEvidence] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState<unknown>(null)
  async function run(f: () => Promise<unknown>, note: string) {
    setError(null)
    try {
      await f()
      setReason('')
      setEvidence('')
      setMessage('')
      onChanged(note)
    } catch (err) {
      setError(err)
    }
  }
  const open = queue.members.filter((m) => m.status !== 'in_progress')
  return (
    <div className="space-y-3 rounded-2xl bg-paper p-4" data-testid="progression-review">
      <h3 className="font-bold text-ink-900">Qualification review</h3>
      <p className="text-meta text-ink-600">
        Every decision needs a reason and is recorded. A revocation also needs an evidence reference and a message the member will see.
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Decision reason">
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className={control} />
        </Field>
        <Field label="Evidence reference">
          <input value={evidence} onChange={(e) => setEvidence(e.target.value)} maxLength={200} className={control} />
        </Field>
        <Field label="Message to the member">
          <input value={message} onChange={(e) => setMessage(e.target.value)} maxLength={500} className={control} />
        </Field>
      </div>
      {error !== null && <Message tone="error">{messageFor(error)}</Message>}
      {open.length === 0 ? (
        <p className="text-meta text-ink-600">Nobody has met their goals yet.</p>
      ) : (
        <ul className="space-y-2">
          {open.map((m) => (
            <li
              key={`${m.memberId}-${m.audience}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2"
              data-testid="review-row"
            >
              <span className="text-body text-ink-800">
                @{m.username ?? 'member'} · {m.audience === 'creator' ? 'creator' : 'supporter'} · {STATUS_TEXT[m.status]}
                {m.status === 'under_review' && m.routine !== undefined && (
                  <span
                    className={`ml-2 rounded-full px-2 py-0.5 text-caption font-semibold ${m.routine ? 'bg-sp-secondary-tint text-sp-secondary-text' : 'bg-danger-tint text-danger'}`}
                    data-testid="review-triage"
                  >
                    {m.routine ? 'Routine' : 'Flagged'}
                  </span>
                )}
                {m.pendingReason && (
                  <span className="block text-caption text-ink-600">
                    {m.pendingReason}
                    {m.waitingHours != null && ` · waiting ${m.waitingHours < 48 ? `${m.waitingHours} h` : `${Math.floor(m.waitingHours / 24)} days`}`}
                  </span>
                )}
              </span>
              <span className="flex flex-wrap gap-2">
                {m.status === 'under_review' && (
                  <button
                    type="button"
                    className={buttonClass('primary', 'sm')}
                    onClick={() =>
                      void run(
                        () =>
                          api.founderDecideQualification({
                            memberId: m.memberId,
                            audience: m.audience,
                            decision: 'approved',
                            reason,
                            evidenceRef: evidence || undefined,
                          }),
                        `Approved @${m.username}.`,
                      )
                    }
                  >
                    Approve
                  </button>
                )}
                {(m.status === 'qualified' || m.status === 'eligibility_paused') && (
                  <button
                    type="button"
                    className={buttonClass('danger', 'sm')}
                    onClick={() =>
                      void run(
                        () =>
                          api.founderDecideQualification({
                            memberId: m.memberId,
                            audience: m.audience,
                            decision: 'revoked',
                            reason,
                            evidenceRef: evidence,
                            memberMessage: message,
                          }),
                        `Revoked @${m.username}.`,
                      )
                    }
                  >
                    Revoke
                  </button>
                )}
                {m.status === 'revoked' && (
                  <button
                    type="button"
                    className={buttonClass('secondary', 'sm')}
                    onClick={() =>
                      void run(
                        () =>
                          api.founderDecideQualification({
                            memberId: m.memberId,
                            audience: m.audience,
                            decision: 'restored',
                            reason,
                            evidenceRef: evidence || undefined,
                          }),
                        `Restored @${m.username}.`,
                      )
                    }
                  >
                    Restore
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {queue.metrics && (
        <p className="text-caption text-ink-600" data-testid="review-metrics">
          Waiting: {queue.metrics.routine_waiting ?? 0} routine, {queue.metrics.flagged_waiting ?? 0} flagged
          {queue.metrics.oldest_waiting_hours != null && ` (oldest ${queue.metrics.oldest_waiting_hours} h)`}. Decisions in 7 days: {queue.metrics.decisions_7d ?? 0}.
          Median time to approval: {queue.metrics.median_turnaround_hours != null ? `${queue.metrics.median_turnaround_hours} h` : 'not yet measured'}. Revocations:{' '}
          {queue.metrics.revoked ?? 0}.
        </p>
      )}
      <h3 className="pt-2 font-bold text-ink-900">Open holds</h3>
      {queue.holds.length === 0 ? (
        <p className="text-meta text-ink-600">No open holds.</p>
      ) : (
        <ul className="space-y-2">
          {queue.holds.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2" data-testid="hold-row">
              <span className="text-body text-ink-800">
                @{h.username ?? 'member'} ·{' '}
                {h.scope === 'account' ? 'whole account' : h.scope === 'creator_entry' ? `entry ${h.revenueEntryId}` : `allocation ${h.settlementId}`} ·{' '}
                {h.reason}
              </span>
              <button
                type="button"
                className={buttonClass('secondary', 'sm')}
                onClick={() => void run(() => api.founderReleaseHold(h.id, reason), 'Hold released.')}
              >
                Release
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

type GovAction = 'hold_entry' | 'hold_allocation' | 'hold_account' | 'correct_entry' | 'correct_allocation'
const GOV_LABEL: Record<GovAction, string> = {
  hold_entry: 'Hold one revenue entry',
  hold_allocation: 'Hold one month’s allocation',
  hold_account: 'Hold the whole account',
  correct_entry: 'Correct a revenue entry',
  correct_allocation: 'Correct a month’s allocation',
}
type CorrectionKind = 'refund' | 'invalid_activity' | 'correction' | 'restoration'
const KIND_LABEL: Record<CorrectionKind, string> = {
  refund: 'Advertiser refund (reduces)',
  invalid_activity: 'Invalid activity (reduces)',
  correction: 'Correction',
  restoration: 'Restoration after an appeal (adds)',
}

/**
 * Holds and corrections (SP-PRG-001 PRG-06): one form, a review step that
 * says exactly what will be recorded, then a confirmation. Every action
 * needs a reason; holds need a message the member will see; an account-wide
 * hold needs a justification. Uses only the founder functions; no balance
 * can be edited directly.
 */
function GovernanceForm({ onChanged }: { onChanged: (note: string) => void }) {
  const api = useAppApi()
  const [action, setAction] = useState<GovAction>('hold_entry')
  const [username, setUsername] = useState('')
  const [target, setTarget] = useState('')
  const [kind, setKind] = useState<CorrectionKind>('refund')
  const [direction, setDirection] = useState<'decrease' | 'increase'>('decrease')
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [evidence, setEvidence] = useState('')
  const [justification, setJustification] = useState('')
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState<{ summary: string; memberId: string } | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const isHold = action.startsWith('hold')
  const needsTarget = action !== 'hold_account'
  const targetLabel = action === 'hold_entry' || action === 'correct_entry' ? 'Revenue entry number' : 'Month close (settlement) number'
  const kinds: CorrectionKind[] =
    action === 'correct_allocation' ? ['invalid_activity', 'correction', 'restoration'] : ['refund', 'invalid_activity', 'correction', 'restoration']
  const cents = Math.round(Number(amount) * 100)
  const signed = kind === 'refund' || kind === 'invalid_activity' ? -cents : kind === 'restoration' ? cents : direction === 'decrease' ? -cents : cents

  async function review(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setProblem(null)
    if (reason.trim().length < 3) return setProblem('Write the reason (3 characters or more).')
    if (needsTarget && !/^\d+$/.test(target.trim())) return setProblem(`Enter the ${targetLabel.toLowerCase()}.`)
    if (isHold && message.trim().length < 3) return setProblem('Write the message the member will see.')
    if (action === 'hold_account' && justification.trim().length < 10)
      return setProblem('An account-wide hold needs a documented justification (10 characters or more).')
    if (!isHold && !(cents > 0)) return setProblem('Enter an amount in dollars, more than zero.')
    let member
    try {
      member = await api.member(username.trim().replace(/^@/, ''))
    } catch (err) {
      return setError(err)
    }
    if (!member) return setProblem('No member has that username.')
    const what = isHold
      ? `${GOV_LABEL[action]}${needsTarget ? ` ${target.trim()}` : ''} for @${member.username}. The member will see: “${message.trim()}” Nothing is taken; release pauses until you release the hold.`
      : `${GOV_LABEL[action]} ${target.trim()} for @${member.username}: ${KIND_LABEL[kind]}, ${signed < 0 ? '−' : '+'}$${(cents / 100).toFixed(2)} (simulated). A new compensating record; the original is not changed.`
    setPending({ summary: what, memberId: member.id })
  }

  async function confirm() {
    if (!pending) return
    setError(null)
    try {
      const evidenceRef = evidence.trim() || undefined
      if (action === 'hold_entry' || action === 'hold_allocation' || action === 'hold_account') {
        await api.founderPlaceHold({
          memberId: pending.memberId,
          scope: action === 'hold_entry' ? 'creator_entry' : action === 'hold_allocation' ? 'consumer_allocation' : 'account',
          revenueEntryId: action === 'hold_entry' ? Number(target) : undefined,
          settlementId: action === 'hold_allocation' ? Number(target) : undefined,
          reason: reason.trim(),
          evidenceRef,
          justification: action === 'hold_account' ? justification.trim() : undefined,
          memberMessage: message.trim(),
        })
      } else if (action === 'correct_entry') {
        await api.founderCorrectRevenue({ entryId: Number(target), deltaCents: signed, kind, reason: reason.trim(), evidenceRef })
      } else {
        await api.founderCorrectAllocation({
          settlementId: Number(target),
          memberId: pending.memberId,
          deltaCents: signed,
          kind: kind as 'invalid_activity' | 'correction' | 'restoration',
          reason: reason.trim(),
          evidenceRef,
        })
      }
      setPending(null)
      setReason('')
      setEvidence('')
      setJustification('')
      setMessage('')
      setAmount('')
      onChanged(isHold ? 'Hold recorded.' : 'Correction recorded.')
    } catch (err) {
      setError(err)
    }
  }

  return (
    <form onSubmit={review} className="space-y-3 rounded-2xl bg-paper p-4" data-testid="governance-form">
      <h3 className="font-bold text-ink-900">Holds and corrections</h3>
      <p className="text-meta text-ink-600">Simulated amounts only. Every action is recorded with its reason and cannot be edited afterwards.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Action">
          <select
            value={action}
            onChange={(e) => (
              setAction(e.target.value as GovAction),
              setPending(null),
              setKind(e.target.value === 'correct_allocation' ? 'invalid_activity' : 'refund')
            )}
            className={control}
          >
            {(Object.keys(GOV_LABEL) as GovAction[]).map((a) => (
              <option key={a} value={a}>
                {GOV_LABEL[a]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Member username">
          <input value={username} onChange={(e) => (setUsername(e.target.value), setPending(null))} className={control} autoCapitalize="none" />
        </Field>
        {needsTarget && (
          <Field label={targetLabel}>
            <input value={target} onChange={(e) => (setTarget(e.target.value), setPending(null))} inputMode="numeric" className={control} />
          </Field>
        )}
        {!isHold && (
          <>
            <Field label="Kind">
              <select value={kind} onChange={(e) => (setKind(e.target.value as CorrectionKind), setPending(null))} className={control}>
                {kinds.map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABEL[k]}
                  </option>
                ))}
              </select>
            </Field>
            {kind === 'correction' && (
              <Field label="Direction">
                <select value={direction} onChange={(e) => (setDirection(e.target.value as 'decrease' | 'increase'), setPending(null))} className={control}>
                  <option value="decrease">Decrease</option>
                  <option value="increase">Increase</option>
                </select>
              </Field>
            )}
            <Field label="Amount in dollars (simulated)">
              <input value={amount} onChange={(e) => (setAmount(e.target.value), setPending(null))} inputMode="decimal" className={control} />
            </Field>
          </>
        )}
        <Field label="Reason (internal)">
          <input value={reason} onChange={(e) => (setReason(e.target.value), setPending(null))} maxLength={500} className={control} />
        </Field>
        <Field label="Evidence reference">
          <input value={evidence} onChange={(e) => (setEvidence(e.target.value), setPending(null))} maxLength={200} className={control} />
        </Field>
        {action === 'hold_account' && (
          <Field label="Why the risk cannot be isolated (justification)">
            <input value={justification} onChange={(e) => (setJustification(e.target.value), setPending(null))} maxLength={500} className={control} />
          </Field>
        )}
        {isHold && (
          <Field label="Message the member will see">
            <input value={message} onChange={(e) => (setMessage(e.target.value), setPending(null))} maxLength={500} className={control} />
          </Field>
        )}
      </div>
      {problem && <Message tone="error">{problem}</Message>}
      {error !== null && <Message tone="error">{messageFor(error)}</Message>}
      {pending ? (
        <div className="space-y-2 rounded-xl border border-ink-200 bg-white p-3" data-testid="governance-confirm">
          <p className="text-body text-ink-800">{pending.summary}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void confirm()} className={buttonClass('danger', 'sm')}>
              Confirm and record
            </button>
            <button type="button" onClick={() => setPending(null)} className={buttonClass('secondary', 'sm')}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button type="submit" className={buttonClass('primary', 'sm')}>
          Review
        </button>
      )}
    </form>
  )
}

function AuditList({ queue }: { queue: ProgressionQueue }) {
  if (queue.decisions.length === 0) return null
  return (
    <div className="space-y-2 rounded-2xl bg-paper p-4" data-testid="progression-audit">
      <h3 className="font-bold text-ink-900">Recent decisions</h3>
      <ul className="space-y-1 text-meta text-ink-800">
        {queue.decisions.slice(0, 20).map((d, i) => (
          <li key={`${d.decidedAt}-${i}`}>
            {new Date(d.decidedAt).toLocaleString('en-US')}: {d.decision} @{d.username ?? 'member'} ({d.audience === 'creator' ? 'creator' : 'supporter'}).{' '}
            {d.reason}
            {d.evidenceRef ? ` Evidence: ${d.evidenceRef}.` : ''}
          </li>
        ))}
      </ul>
    </div>
  )
}

function Scorecard({ report }: { report: ProgressionReport }) {
  const pct = (n: number, d: number) => (d > 0 ? `${Math.round((n / d) * 100)}%` : 'not yet measured')
  const block = (title: string, part: ProgressionReport['creator'], def: string) => (
    <div>
      <h4 className="text-meta font-bold text-ink-900">
        {title} ({part.denominator})
      </h4>
      <p className="text-caption text-ink-600">{def}</p>
      <ul className="mt-1 space-y-0.5 text-meta text-ink-800">
        {Object.entries(part.milestones).map(([m, n]) => (
          <li key={m}>
            {goalText(m).label}: {n} ({pct(n, part.denominator)})
          </li>
        ))}
      </ul>
    </div>
  )
  const statuses = (a: GoalAudience) =>
    Object.entries(report.statuses[a])
      .map(([k, v]) => `${STATUS_TEXT[k as QualificationStatus] ?? k} ${v}`)
      .join(', ') || 'none yet'
  return (
    <div className="space-y-3 rounded-2xl bg-paper p-4" data-testid="progression-scorecard">
      <h3 className="font-bold text-ink-900">Progression scorecard</h3>
      <p className="text-caption text-ink-600">Actual counts measured now, testers excluded. Money is simulated.</p>
      {block('Creators', report.creator, report.definitions.creator_denominator ?? '')}
      {block('Supporters', report.consumer, report.definitions.consumer_denominator ?? '')}
      <p className="text-meta text-ink-800">
        Creator statuses: {statuses('creator')}. Supporter statuses: {statuses('consumer')}.
      </p>
      <p className="text-meta text-ink-800">
        Qualified referrals: {report.referrals.qualifiedReferrals}; at most {report.referrals.theoreticalMaxQualifyingConsumers} supporters can reach the
        referral goal. {report.referrals.note}
      </p>
      <p className="text-meta text-ink-800">
        Integrity: {report.integrity.open_holds ?? 0} open hold(s) ({report.integrity.account_holds ?? 0} account-wide), {report.integrity.revocations ?? 0}{' '}
        revocation(s), {report.integrity.restorations ?? 0} restoration(s), {report.integrity.revenue_corrections ?? 0} revenue and{' '}
        {report.integrity.allocation_corrections ?? 0} allocation correction(s). Held creator amounts (simulated): {dollars(report.money.heldCreatorCents)}.
      </p>
    </div>
  )
}

/** Activation by the SP-PRG-001 definitions, with the previous consumer metric during the transition (20261219000000). */
export function ActivationPanel() {
  const api = useAppApi()
  const [a, setA] = useState<Activation | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    api.founderActivation().then(
      (x) => live && setA(x),
      () => live && setA(null),
    )
    return () => {
      live = false
    }
  }, [api])
  if (!a) return null
  const pct = (m: ActivationMetric) => (m.denominator > 0 ? `${Math.round((m.activated / m.denominator) * 100)}%` : 'not yet measured')
  const rows: Array<[string, ActivationMetric]> = [
    ['Creators', a.creator],
    ['Consumers', a.consumer],
    ['Consumers (previous metric)', a.consumerPrevious],
    ['Advertisers', a.advertiser],
  ]
  return (
    <div data-testid="activation-panel">
      <Card className="p-5">
        <h2 className="font-display text-lg font-extrabold text-ink-900">Activation</h2>
        <p className="mt-1 text-meta text-ink-600">
          SP-PRG-001 definitions, effective {a.effectiveFrom}. The previous consumer metric is shown until {a.transitionUntil}. Actual data.
        </p>
        <ul className="mt-3 space-y-3">
          {rows.map(([label, m]) => (
            <li key={label}>
              <p className="text-body font-semibold text-ink-900">
                {label}: {m.activated} of {m.denominator} ({pct(m)})
              </p>
              <p className="text-caption text-ink-600">
                {m.definition}. Out of: {m.denominatorDefinition}.
              </p>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-caption text-ink-600">{a.comparability}</p>
      </Card>
    </div>
  )
}

/** Control Center: goals, review, holds, a simulated settlement and the scorecard. */
export function GoalsPanel() {
  const api = useAppApi()
  const [goals, setGoals] = useState<FounderGoals | null | undefined>(undefined)
  const [queue, setQueue] = useState<ProgressionQueue | null>(null)
  const [report, setReport] = useState<ProgressionReport | null>(null)
  const [version, setVersion] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [settled, setSettled] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    let live = true
    api.founderGoals().then(
      (g) => live && setGoals(g),
      () => live && setGoals(null),
    )
    api.founderProgressionQueue().then(
      (q) => live && setQueue(q),
      () => live && setQueue(null),
    )
    api.founderProgressionReport().then(
      (r) => live && setReport(r),
      () => live && setReport(null),
    )
    return () => {
      live = false
    }
  }, [api, version])
  if (goals === undefined) return <Spinner label="Loading goals…" />
  if (goals === null) return null
  const changed = (note: string) => (setVersion((v) => v + 1), setNotice(note))
  async function settle() {
    setError(null)
    setSettled(null)
    try {
      const r = await api.founderSettleEligible(reason)
      setReason('')
      setSettled(`Settled (simulated): ${r.creatorEntries} creator share(s) and ${r.consumerAllocations} supporter allocation(s). Nothing is paid.`)
      setVersion((v) => v + 1)
    } catch (err) {
      setError(err)
    }
  }
  return (
    <div data-testid="goals-panel">
      <Card className="p-5">
        <h2 className="font-display text-lg font-extrabold text-ink-900">Progression</h2>
        <div className="mt-3 space-y-3">
          <p className="text-body text-ink-700">
            Goals, review and simulated earnings (SP-PRG-001). Members see them only while the progression switch is on. Every change is recorded with its
            reason.
          </p>
          {notice && <Message tone="success">{notice}</Message>}
          {(['creator', 'consumer'] as const).map((a) => (
            <GoalsForm
              key={`${a}-${goals.versions.length}`}
              audience={a}
              goals={goals}
              onSaved={() => changed('Saved as a new version. Members already qualified stay qualified.')}
            />
          ))}
          {queue && <ReviewSection queue={queue} onChanged={changed} />}
          <GovernanceForm onChanged={changed} />
          {queue && <AuditList queue={queue} />}
          <div className="space-y-2 rounded-2xl bg-paper p-4">
            <h3 className="font-bold text-ink-900">Simulated settlement</h3>
            <p className="text-meta text-ink-600">
              Marks every unlocked amount of members in good standing, with no hold, as settled. A statement only: nothing is paid.
            </p>
            <Field label="Reason">
              <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} className={control} />
            </Field>
            {error !== null && <Message tone="error">{messageFor(error)}</Message>}
            {settled && <Message tone="success">{settled}</Message>}
            <button type="button" onClick={() => void settle()} className={buttonClass('secondary', 'sm')}>
              Settle (simulated)
            </button>
          </div>
          {report && <Scorecard report={report} />}
        </div>
      </Card>
    </div>
  )
}
