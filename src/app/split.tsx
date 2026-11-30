import { useCallback, useEffect, useState } from 'react'
import { Check, ChevronDown, ChevronRight, Copy, Lock, Share2, Unlock } from 'lucide-react'
import { Card, PageHeader, buttonClass } from '../components/ui'
import { MySplitIcon } from '../components/MySplitIcon'
import { Message } from '../public/auth/AuthUi'
import { AppApiError, messageFor, type ConnectionProgress, type EarningsByState, type MyPoints, type PointsEntry, type ReferralReview, type RewardsOverview } from './api'
import { Link, useLocation } from 'react-router-dom'
import { useFeedbackAccess } from './feedback'
import { useAppApi } from './AppApiContext'
import { MySplitIntro } from './onboarding'
import { ENTITLEMENT, EarningsRow, EntitlementTag, INDEPENDENCE, NEXT_ACTION, REVIEW_RULE, StatusPill, goalText, journeyAchievements, journeyNotices, statusLine } from './progression'
import { ConnectionJourneySection, ConnectionScoreSection, OnHoldNote, ReferralStages, WaysToEarnSection, fmt, qualifyingScore, useConnection } from './connection'
import { rankedNext, remainingText, useSharedProgress, whyItMatters, type Enabled } from './journey'

/**
 * My Split (SP-DESIGN-002; unified Nov 28; UX-004-06; SP-GAM-002): one
 * scrolling page about rewards and progression, in this order:
 *   1. My Split: the simulated earnings (total, locked and unlocked, the
 *      creator share, recognized and reward-eligible points) and the current
 *      eligibility status of each entitlement;
 *   2. Connection Score: score, level and the next milestone;
 *   3. Connection Journey: the six levels;
 *   4. Ways to Earn: the server's points schedule;
 *   5. My Activity: the points history;
 *   6. Referrals: the referral stages (counts only) and the personal link;
 * then How My Split works and the simulated disclosure. Sections 2 to 4 and
 * the referral stages show only once their functions exist. The task-based
 * creator and supporter goal lists are no longer shown here (SP-GAM-002); the
 * goals, their server records and the progression switch are unchanged, and
 * SplitpostJourney, NextActions and Achievements stay available. Every value
 * is the server's; no value per point and no percentage is shown.
 */
export function MySplitPage() {
  const points = useMyPoints()
  const progress = useSharedProgress()
  const connection = useConnection()
  const { hash, search } = useLocation()
  // Old links to the former faces and sections land on the nearest section now.
  const legacy = new URLSearchParams(search).get('face')
  const raw = hash.replace('#', '') || (legacy === 'goals' ? 'goals' : legacy === 'activity' ? 'activity' : '')
  const target = raw === 'goals' || raw === 'next' ? (connection?.progress ? 'connection' : 'split') : raw
  // The one-currency economy (SP-GAM-003) decides which first section shows, so wait for it too.
  const ready = progress !== undefined && (connection === null || connection.progress !== undefined)
  const unified = connection?.progress?.unifiedEconomy ? connection.progress : null
  useEffect(() => {
    if (ready && target) document.getElementById(target)?.scrollIntoView?.({ block: 'start' })
  }, [ready, target])
  const enabled = progress?.enabled ? progress : null
  return (
    <>
      <PageHeader title="My Split" subtitle="Your rewards and progress. Every amount is simulated during the pilot." />
      {!ready ? (
        <p className="text-sm text-ink-600">Loading your split…</p>
      ) : (
        <div className="space-y-4" data-testid={enabled ? 'split-progression' : 'split-basic'}>
          <section id="split" aria-label="My Split: simulated earnings and eligibility" className="scroll-mt-20 space-y-4" data-testid="split-earnings-section">
            {unified ? (
              <>
                <UnifiedSplit p={unified} />
                <CreatorShare />
              </>
            ) : (
              <>
                {enabled && <SplitHero creator={enabled.earnings.creator} supporter={enabled.earnings.consumer} />}
                <CreatorShare />
                <section id="points" aria-label="Connection Points" className="scroll-mt-20" data-testid="split-points-section">
                  <PointsSummary points={points} />
                </section>
                {enabled && <EligibilityStatus progress={enabled} estimatedCents={points?.simulatedValueCents} />}
              </>
            )}
          </section>
          <ConnectionScoreSection />
          <ConnectionJourneySection />
          <WaysToEarnSection />
          <section id="activity" aria-labelledby="activity-history" className="scroll-mt-20 space-y-3" data-testid="split-activity-section">
            <h2 id="activity-history" className="mt-2 font-display text-lg font-bold text-ink-900">
              My Activity
            </h2>
            <History />
          </section>
          <section id="referrals" aria-labelledby="referrals-title" className="scroll-mt-20 space-y-3" data-testid="split-referrals-section">
            <h2 id="referrals-title" className="mt-2 font-display text-lg font-bold text-ink-900">
              Referrals
            </h2>
            <ReferralStages />
            <div id="invite" className="scroll-mt-20">
              <Opportunities />
            </div>
          </section>
          <HowMySplitWorks rulesFromSchedule={!!connection?.schedule} unified={unified !== null} />
          <Disclosure />
          <FounderReviewLink />
        </div>
      )}
    </>
  )
}

/** The rules in the one-currency economy (SP-GAM-003, founder decisions of Nov 29), in plain words. No percentages. */
export const UNIFIED_HOW: Record<string, string[]> = {
  points: [
    'Connection Points recognize how you help creators grow. Your lifetime Connection Score adds up every contribution once and never resets. Levels are recognition only.',
    'Points are not money and have no cash value.',
  ],
  eligible: [
    'Supporter rewards: each month, the simulated fan rewards pool is shared across the Connection Points that haven’t been settled yet. A month with no pool funds settles nothing, and your points carry forward. Points on hold for review are left out until the review clears them.',
    'Creator earnings: your simulated share of the advertising shown with your own posts. Advertising elsewhere in the app isn’t shared with creators, and nobody earns anything for viewing ads.',
  ],
  qualification: [
    'Reach 2,500 Connection Points in good standing; then Splitpost reviews your account. Points on hold for review don’t count toward the 2,500 until the review clears them.',
    'Qualifying is a one-time milestone: it isn’t taken away because your numbers fall later.',
  ],
  locked: [
    'Your settled rewards build up from your first month, whether or not you have qualified. Until you qualify, they stay locked.',
    'Locked doesn’t mean lost: your legitimate amounts stay attributed to you, subject to the integrity and adjustment rules.',
  ],
  unlock: [
    'Nothing unlocks automatically. When the review approves your account, all your settled rewards unlock at once, and later months unlock as they settle. A hold or a review can pause release, and you’ll see it here if it does.',
  ],
}

/** Where the member stands on qualification, in plain words (unified economy). */
export function qualificationLine(p: ConnectionProgress): string {
  const target = fmt(p.qualificationTarget)
  switch (p.qualificationState) {
    case 'eligible_awaiting_review':
      return `You've reached ${target} Connection Points. Splitpost is reviewing your account; if it's approved, all your settled rewards unlock, and later months unlock as they settle.`
    case 'qualified':
      return p.eligibilityPaused
        ? 'Qualified. Release is paused while a review or hold is in place; your qualification is kept.'
        : 'Qualified. Your settled rewards are unlocked, and later months unlock as they settle.'
    case 'not_approved':
      return 'Your account wasn’t approved after review, so your settled rewards stay locked. To appeal, send us a message through Feedback.'
    default: {
      const left = Math.max(0, p.qualificationTarget - qualifyingScore(p))
      return `Reach ${target} Connection Points; then Splitpost reviews your account, and your settled rewards unlock.${left > 0 ? ` ${fmt(left)} to go.` : ''}`
    }
  }
}

const QUALIFICATION_PILL: Record<string, string> = {
  not_eligible: 'Not qualified yet',
  eligible_awaiting_review: 'Under review',
  qualified: 'Qualified',
  not_approved: 'Not approved',
}

/**
 * My Split (1) in the one-currency economy: the lifetime score, this month
 * and the points not yet settled, the simulated rewards as locked (until you
 * qualify), unlocked and on hold, and where qualification stands. One
 * currency: no separate reward-eligible figure.
 */
function UnifiedSplit({ p }: { p: ConnectionProgress }) {
  const state = p.qualificationState ?? 'not_eligible'
  return (
    <section className="rounded-[26px] bg-brand-600 p-5 text-white shadow-[0_18px_30px_-20px_rgba(23,47,112,0.8)]" aria-labelledby="unified-title" data-testid="split-unified">
      <div className="flex items-center justify-between gap-3">
        <h2 id="unified-title" className="flex items-center gap-2 text-body font-semibold text-sp-muted-on-dark">
          <MySplitIcon className="h-5 w-5" strokeWidth={2.2} /> Your simulated rewards
        </h2>
        <span className="rounded-full bg-sp-secondary-tint px-2.5 py-0.5 text-caption font-bold text-sp-secondary-text">Simulated</span>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3" data-testid="unified-rewards">
        {(
          [
            ['locked', 'Locked', 'until you qualify', p.settledLockedCents, Lock],
            ['unlocked', 'Unlocked', null, p.settledUnlockedCents, Unlock],
            ['on-hold', 'On hold', 'for review', p.onHoldCents, null],
          ] as const
        ).map(([key, label, note, cents, Icon]) => (
          <div key={key} className="rounded-2xl bg-white/10 px-3 py-2.5" data-testid={`unified-${key}`}>
            <dt className="flex items-center gap-1 text-caption text-sp-muted-on-dark">
              {Icon && <Icon className="h-3.5 w-3.5" aria-hidden="true" />}
              {label}
              {note && <span className="sr-only">, {note}</span>}
            </dt>
            <dd className="font-display text-title font-extrabold tabular-nums">{simulatedDollars(cents)}</dd>
            {note && (
              <dd className="text-caption text-sp-muted-on-dark" aria-hidden="true">
                {note}
              </dd>
            )}
          </div>
        ))}
      </dl>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-caption text-sp-muted-on-dark" data-testid="unified-points">
        {(
          [
            ['Connection Score', p.score],
            ['This month', p.thisMonth],
            ['Not yet settled', p.unsettled],
          ] as const
        ).map(([label, n]) => (
          <div key={label} className="flex min-w-0 flex-col-reverse justify-end">
            <dt className="leading-tight">{label}</dt>
            <dd className="font-display text-subhead font-extrabold tabular-nums text-white">{fmt(n)}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 rounded-2xl bg-white p-3 text-ink-800" data-testid="unified-qualification">
        <p className="flex flex-wrap items-center gap-2 text-meta font-bold text-ink-900">
          Qualification <span className="rounded-full bg-brand-50 px-2 py-0.5 text-caption text-brand-800" data-testid="unified-qualification-state">{QUALIFICATION_PILL[state]}</span>
        </p>
        <p className="mt-1 text-meta leading-relaxed" data-testid="unified-qualification-line">
          {qualificationLine(p)}
        </p>
        <OnHoldNote p={p} className="mt-1" />
      </div>
      <p className="mt-3 text-meta leading-relaxed text-sp-muted-on-dark">
        Each month, your Connection Points share in the simulated fan rewards pool. Settled rewards stay locked until you qualify. Nothing is paid during the
        pilot, and points have no cash value.
      </p>
    </section>
  )
}

/**
 * Where each entitlement stands: the server's qualification status, its
 * notices, its simulated amounts (accumulated, locked, unlocked, settled and
 * any paused amount), and the review rule, with the same disclosures as
 * before. No goal list (SP-GAM-002): the goals still decide qualification on
 * the server, unchanged.
 */
function EligibilityStatus({ progress, estimatedCents }: { progress: Enabled; estimatedCents?: number }) {
  const c = useConnection()?.progress
  const locked = progress.earnings.creator.lockedCents > 0 || progress.earnings.consumer.lockedCents > 0
  return (
    <div data-testid="split-eligibility">
      <Card className="p-5">
        <h2 className="font-display text-lg font-bold text-ink-900">Eligibility</h2>
        <p className="mt-0.5 text-meta text-ink-600">{INDEPENDENCE}</p>
        <div className="mt-3 space-y-3">
          {(['consumer', 'creator'] as const).map((a) => {
            const j = progress[a]
            return (
              <div key={a} className="rounded-2xl border border-ink-100 p-4" data-testid={`entitlement-${a}`}>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <h3 className="font-display text-subhead font-extrabold text-ink-900">{ENTITLEMENT[a]}</h3>
                  <StatusPill status={j.status} testId={`entitlement-${a}-status`} />
                </div>
                {journeyNotices(progress, a).map((n) => (
                  <p key={`${n.kind}-${n.since}`} className="mt-2 rounded-xl bg-paper px-3 py-2 text-meta text-ink-800" data-testid="progress-notice">
                    {n.message}{' '}
                    <span className="text-ink-600">
                      {n.kind === 'hold' ? 'Nothing is taken: it is paused while we review it.' : 'To appeal, send us a message through Feedback.'}
                    </span>
                  </p>
                ))}
                <p className="mt-2 text-meta leading-relaxed text-ink-700" data-testid={`entitlement-${a}-line`}>
                  {j.status === 'in_progress'
                    ? 'Not qualified yet. Your simulated earnings build up and stay locked until your eligibility review is approved.'
                    : statusLine(j, true, undefined)}
                </p>
                <EarningsRow e={progress.earnings[a]} testId={`earnings-${a}`} estimatedCents={a === 'consumer' ? estimatedCents : undefined} />
              </div>
            )
          })}
        </div>
        {c && c.qualificationTarget > 0 && (
          <p className="mt-3 text-meta text-ink-700" data-testid="split-qualification-target">
            Connection Score toward qualification: <strong className="tabular-nums text-ink-900">{fmt(Math.min(c.score, c.qualificationTarget))}</strong> of{' '}
            {fmt(c.qualificationTarget)}.
          </p>
        )}
        <p className="mt-3 rounded-xl bg-ink-50 px-3 py-2 text-meta leading-relaxed text-ink-700" data-testid="review-rule">
          {REVIEW_RULE}
        </p>
        <p className="mt-3 text-meta leading-relaxed text-ink-700" data-testid="earn-allocation">
          <strong className="text-ink-900">How contributions relate to rewards.</strong> Creator earnings are your simulated share of the advertising shown with
          your own posts. Supporter earnings come from the simulated fan rewards pool, which each month is shared across approved reward-eligible Connection
          Points; in the pilot, only qualified referrals are reward eligible.
        </p>
        {locked && (
          <p className="mt-2 text-caption text-ink-600" data-testid="split-attributed">
            Your legitimate allocated rewards remain attributed to you until you qualify, subject to applicable integrity and adjustment rules. All pilot
            amounts are simulated.
          </p>
        )}
      </Card>
    </div>
  )
}

/** Cents as dollars, for simulated values only. */
export function simulatedDollars(cents: number) {
  return `$${(cents / 100).toFixed(2)}`
}

function SimulatedTag() {
  return <span className="ml-1.5 rounded-full bg-sp-secondary-tint px-2 py-0.5 text-caption font-bold text-sp-secondary-text">Simulated</span>
}

function useMyPoints() {
  const api = useAppApi()
  const [points, setPoints] = useState<MyPoints | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    api.myPoints().then(
      (p) => live && setPoints(p),
      () => live && setPoints(null),
    )
    return () => {
      live = false
    }
  }, [api])
  return points
}

function FounderReviewLink() {
  const { founder } = useFeedbackAccess()
  if (!founder) return null
  return (
    <Link to="/app/split/review" className={buttonClass('secondary', 'sm')}>
      Founder: review referrals and rewards
    </Link>
  )
}

function Disclosure() {
  return (
    <p className="rounded-xl bg-sp-secondary-tint px-3 py-2 text-meta text-sp-secondary-text" data-testid="split-disclosure">
      During the pilot all rewards and values are simulated. Connection Points have no cash value and nothing is paid out.
    </p>
  )
}

/** One dismissible first-use tip (UX-05). "Got it" hides it on this device. */
export function FirstUseTip({ id, children }: { id: string; children: React.ReactNode }) {
  const key = `splitpost.tip.${id}`
  const [open, setOpen] = useState(() => {
    try {
      return window.localStorage.getItem(key) !== 'seen'
    } catch {
      return true
    }
  })
  if (!open) return null
  return (
    <div className="rounded-2xl border-2 border-brand-100 bg-white p-4" data-testid={`tip-${id}`}>
      <p className="text-caption font-extrabold uppercase tracking-wider text-brand-700">New here</p>
      <p className="mt-1 text-body leading-relaxed text-ink-800">{children}</p>
      <div className="mt-2 flex justify-end">
        <button
          type="button"
          onClick={() => {
            try {
              window.localStorage.setItem(key, 'seen')
            } catch {
              // A tip that comes back next time is fine.
            }
            setOpen(false)
          }}
          className={buttonClass('secondary', 'sm')}
        >
          Got it
        </button>
      </div>
    </div>
  )
}

function SplitHero({ creator, supporter }: { creator: EarningsByState; supporter: EarningsByState }) {
  const total = creator.accumulatedCents + supporter.accumulatedCents
  const unlocked = creator.eligibleCents + creator.settledCents + supporter.eligibleCents + supporter.settledCents
  const locked = Math.max(0, total - unlocked)
  return (
    <section className="rounded-[26px] bg-brand-600 p-5 text-white shadow-[0_18px_30px_-20px_rgba(23,47,112,0.8)]" aria-labelledby="split-total-label" data-testid="split-hero">
      <div className="flex items-center justify-between gap-3">
        <span id="split-total-label" className="flex items-center gap-2 text-meta font-semibold text-sp-muted-on-dark">
          <MySplitIcon className="h-5 w-5" strokeWidth={2.2} /> Your split so far
        </span>
        <span className="rounded-full bg-sp-secondary-tint px-2.5 py-0.5 text-caption font-bold text-sp-secondary-text">Simulated</span>
      </div>
      <p className="mt-1 font-display text-hero font-extrabold leading-none tracking-tight tabular-nums" data-testid="split-total">
        {simulatedDollars(total)}
      </p>
      <dl className="mt-4 grid grid-cols-2 gap-2" data-testid="split-amounts" aria-label="Locked and unlocked">
        <div className="rounded-2xl bg-white/10 px-3 py-2.5">
          <dt className="flex items-center gap-1 text-caption text-sp-muted-on-dark">
            <Unlock className="h-3.5 w-3.5" aria-hidden="true" /> Unlocked
          </dt>
          <dd className="font-display text-title font-extrabold tabular-nums" data-testid="split-unlocked">
            {simulatedDollars(unlocked)}
          </dd>
        </div>
        <div className="rounded-2xl bg-white/10 px-3 py-2.5">
          <dt className="flex items-center gap-1 text-caption text-sp-muted-on-dark">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" /> Locked
          </dt>
          <dd className="font-display text-title font-extrabold tabular-nums" data-testid="split-locked">
            {simulatedDollars(locked)}
          </dd>
        </div>
      </dl>
      <p className="mt-2 text-meta text-sp-muted-on-dark" data-testid="split-by-entitlement">
        {ENTITLEMENT.consumer} {simulatedDollars(supporter.accumulatedCents)} · {ENTITLEMENT.creator} {simulatedDollars(creator.accumulatedCents)}
      </p>
      <p className="mt-3 text-meta leading-relaxed text-sp-muted-on-dark">
        {total === 0
          ? 'Nothing yet. Your split grows as you post and as you support the creators you value. Your goals below show where to start.'
          : 'Locked amounts are held until all the goals for those earnings are met and the eligibility review is approved. Nothing unlocks automatically, and nothing is paid during the pilot.'}
      </p>
    </section>
  )
}

/**
 * Recommended next actions: up to three open goals, closest to done first,
 * across both entitlements, each with its existing next action. With the
 * progression switch off, the same places to contribute, without any goal.
 * Not shown on My Split since SP-GAM-002 (Ways to Earn replaces it); kept for reuse.
 */
export function NextActions({ progress }: { progress: Enabled | null }) {
  const ranked = progress ? rankedNext(progress).slice(0, 3) : []
  return (
    <section id="next" aria-labelledby="next-title" className="scroll-mt-20" data-testid="split-next-actions">
      <h2 id="next-title" className="mb-2 mt-2 font-display text-lg font-bold text-ink-900">
        Recommended next actions
      </h2>
      <Card className="p-0">
        {progress && ranked.length > 0 ? (
          <ol className="divide-y divide-ink-100">
            {ranked.map((s, i) => {
              const action = NEXT_ACTION[s.step.metric]
              return (
                <li key={`${s.audience}-${s.step.metric}`} className="px-5 py-3.5" data-testid="next-action">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-body font-semibold text-ink-900">{goalText(s.step.metric).label}</span>
                    <EntitlementTag audience={s.audience} />
                  </div>
                  <p className="mt-0.5 text-meta text-ink-600">
                    {Math.min(s.step.value, s.step.target)} of {s.step.target}. {remainingText(s.step)}.
                  </p>
                  {i === 0 && <p className="mt-1 text-meta leading-relaxed text-ink-700">{whyItMatters(s)}</p>}
                  {action && (
                    <Link to={action.to} className={`${buttonClass(i === 0 ? 'primary' : 'secondary', 'sm')} mt-2 h-auto! min-h-8 max-w-full whitespace-normal! py-1.5 text-center`} data-testid="next-action-link">
                      {action.label}
                    </Link>
                  )}
                </li>
              )
            })}
          </ol>
        ) : progress ? (
          <p className="px-5 py-4 text-body text-ink-700">
            No goal is waiting on you right now. Your earnings’ status is shown under Earn above. You can keep supporting the creators you value.
          </p>
        ) : (
          <ul className="divide-y divide-ink-100">
            {[
              { label: 'Support a post you value', body: 'A thoughtful comment, a save, a repost or a share is recognized.', to: '/app/discover' },
              { label: 'Choose your Clique', body: 'Keep the creators you value most close.', to: '/app/clique' },
              { label: 'Invite someone who’d value it', body: 'Share your personal link below.', to: '/app/split#invite' },
            ].map((a) => (
              <li key={a.label} data-testid="next-action">
                <Link to={a.to} className="flex items-center gap-3 px-5 py-3.5 hover:bg-ink-50">
                  <span className="min-w-0 flex-1">
                    <span className="block text-body font-semibold text-ink-900">{a.label}</span>
                    <span className="block text-meta text-ink-600">{a.body}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-ink-400" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  )
}

/** Goals met and qualification milestones, from the server's progress. Not shown on My Split since SP-GAM-002; kept for reuse. */
export function Achievements({ progress }: { progress: Enabled }) {
  const items = journeyAchievements(progress)
  return (
    <div data-testid="split-achievements">
      <h3 className="mb-2 text-body font-bold text-ink-900">Achievements</h3>
      {items.length === 0 ? (
        <p className="text-meta text-ink-600">Each goal you meet is listed here, and stays.</p>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-ink-100">
            {items.map((a) => (
              <li key={a.key} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-5 py-3 text-body" data-testid="achievement">
                <span className="inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-success text-white" aria-hidden="true">
                  <Check className="h-3.5 w-3.5" strokeWidth={3} />
                </span>
                <span className="min-w-0 flex-1 font-semibold text-ink-900">{a.title}</span>
                <EntitlementTag audience={a.audience} />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}

/**
 * How My Split works (UX-004-06). Before, this was a disclosure whose body
 * rendered only while the progression switch was on, so with the switch off
 * it opened onto nothing. It now always explains the rules, in plain words,
 * whatever the switch. Every statement restates the approved rules
 * (docs/REWARDS.md, docs/SP-PRG-001.md, the progression migrations); nothing
 * here is new economics, and no allocation percentage is shown (claims guard).
 */
export const HOW_IT_WORKS: Array<{ key: string; title: string; body: string[] }> = [
  {
    key: 'recognized',
    title: 'How your contributions are recognized',
    body: [
      'A thoughtful comment, a save, a repost or a share outside Splitpost of someone else’s post is recorded by Splitpost’s servers as Connection Points. So is bringing someone who joins through your personal link and follows a creator.',
      'Only what the server records counts. Likes, follows, adding someone to your Clique, viewing ads and activity on your own posts earn no points. Each contribution counts once, daily limits apply, and points for content that is deleted or removed are reversed.',
    ],
  },
  {
    key: 'points',
    title: 'What Connection Points are',
    body: [
      'Connection Points recognize how you help creators grow. Recognized points count your contribution and are never reward-eligible. Reward-eligible points come only from qualified referrals in the pilot, after a review. They are used only to calculate a simulated estimate, and nothing can be redeemed.',
      'Points are not money and have no cash value.',
    ],
  },
  {
    key: 'eligible',
    title: 'Which contributions are eligible for rewards allocation',
    body: [
      'Supporter earnings: each month, the simulated fan rewards pool is shared across approved reward-eligible points. In the pilot, only qualified referrals are reward eligible: someone joins through your personal link, confirms they are an adult, verifies their email and makes their own first follow of a creator other than you, and the referral is approved after a review. Points are allocated once and never count in another month.',
      'Creator earnings: your simulated share of the advertising shown with your own posts. Advertising elsewhere in the app isn’t shared with creators, and nobody earns anything for viewing ads.',
    ],
  },
  {
    key: 'qualification',
    title: 'How qualification works',
    body: [
      'There are two independent qualifications, each with its own goals: supporter earnings need only the supporter goals, and creator earnings need only the creator goals. Both apply to every member automatically; you never choose one. Goals can be met in any order.',
      `When all the goals for one of them are met, and your account is in good standing, an eligibility review starts. ${REVIEW_RULE} Qualifying is a one-time milestone: it isn’t taken away because your numbers fall later.`,
    ],
  },
  {
    key: 'locked',
    title: 'Why earnings may be locked',
    body: [
      'Your simulated earnings build up from the start, whether or not you have qualified. Until all the goals for those earnings are met and the review is approved, they stay locked.',
      'Locked doesn’t mean lost: your legitimate amounts stay attributed to you, subject to the integrity and adjustment rules.',
    ],
  },
  {
    key: 'unlock',
    title: 'How locked earnings unlock',
    body: [
      'Nothing unlocks automatically. Once the eligibility review for those earnings is approved, their locked amounts unlock. A hold or a review can pause release without removing your qualification, and you’ll see a notice here if it does. Settled means a simulated monthly statement has closed the amount.',
    ],
  },
  {
    key: 'simulated',
    title: 'Why pilot earnings are simulated',
    body: [
      'Splitpost is in a pilot. Every amount on this page is a simulated figure, shown so you can see how the model works: nothing is collected, held or paid out, and points have no cash value.',
    ],
  },
]

/** With the points schedule live (SP-GAM-002), the old list of what earns points gives way to Ways to Earn above. */
export const RECOGNIZED_WITH_SCHEDULE = [
  'What earns Connection Points, and how many, is listed under Ways to Earn above, and engaging with your Clique earns more.',
  'Only what Splitpost’s servers record counts. Each contribution counts once, daily limits apply, and points for content that is deleted or removed are reversed.',
]

function HowMySplitWorks({ rulesFromSchedule = false, unified = false }: { rulesFromSchedule?: boolean; unified?: boolean }) {
  return (
    <section id="how" aria-labelledby="how-title" className="scroll-mt-20" data-testid="split-explain">
      <Card className="p-5">
        <h2 id="how-title" className="flex items-center gap-2 font-display text-lg font-extrabold text-ink-900">
          <MySplitIcon className="h-6 w-6 text-brand-700" /> How My Split works
        </h2>
        <div className="mt-3">
          <MySplitIntro heading={null} unified={unified} />
        </div>
        <div className="mt-4 divide-y divide-ink-100 border-t border-ink-100">
          {HOW_IT_WORKS.map((t) => (
            <details key={t.key} className="group py-1" data-testid={`explain-${t.key}`}>
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-2 text-body font-semibold text-ink-900">
                <span>{t.title}</span>
                <ChevronDown className="h-4 w-4 shrink-0 text-ink-500 transition group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
              </summary>
              <div className="space-y-2 pb-3 text-meta leading-relaxed text-ink-700">
                {(rulesFromSchedule && t.key === 'recognized' ? RECOGNIZED_WITH_SCHEDULE : unified && UNIFIED_HOW[t.key] ? UNIFIED_HOW[t.key] : t.body).map((p) => (
                  <p key={p}>{p}</p>
                ))}
              </div>
            </details>
          ))}
        </div>
        <h3 className="mt-4 text-meta font-bold text-ink-900">The words on this page</h3>
        <dl className="mt-2 space-y-2 text-meta leading-relaxed text-ink-700" data-testid="split-terms">
          <div>
            <dt className="inline font-semibold text-ink-900">Your split </dt>
            <dd className="inline">is everything you have accumulated: creator earnings from ads shown with your posts, and supporter earnings for helping creators grow.</dd>
          </div>
          <div>
            <dt className="inline font-semibold text-ink-900">Locked </dt>
            <dd className="inline">
              {unified
                ? 'is settled but held until you reach 2,500 Connection Points and Splitpost’s review approves your account.'
                : 'is accumulated but held until all the goals for those earnings are met and the eligibility review is approved.'}
            </dd>
          </div>
          <div>
            <dt className="inline font-semibold text-ink-900">Unlocked </dt>
            <dd className="inline">{unified ? 'is available to you once your account is approved.' : 'is available to you once the eligibility review is approved.'}</dd>
          </div>
          {unified && (
            <div>
              <dt className="inline font-semibold text-ink-900">On hold </dt>
              <dd className="inline">is held while Splitpost reviews it. Nothing is taken.</dd>
            </div>
          )}
          <div>
            <dt className="inline font-semibold text-ink-900">Settled </dt>
            <dd className="inline">is what a monthly statement has closed.</dd>
          </div>
          <div>
            <dt className="inline font-semibold text-ink-900">Simulated </dt>
            <dd className="inline">means these are practice amounts for the pilot. Points are not money and nothing is paid.</dd>
          </div>
        </dl>
      </Card>
    </section>
  )
}

/**
 * A creator's simulated share of the ads placed with their posts, by month
 * (moved here from Insights: rewards live in My Split). Shown only once there
 * is a share to show. Equal segments on purpose: the shares themselves aren't
 * shown until the Rewards Rules are legally reviewed.
 */
function CreatorShare() {
  const api = useAppApi()
  const [months, setMonths] = useState<Array<{ month: string; creatorCents: number }> | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    api.mySimulatedEarnings().then(
      (m) => live && setMonths(m),
      () => live && setMonths(null),
    )
    return () => {
      live = false
    }
  }, [api])
  if (!months || months.length === 0) return null
  return (
    <div data-testid="simulated-earnings">
      <Card className="p-5">
        <h2 className="font-display text-lg font-bold text-ink-900">
          Your simulated creator share <SimulatedTag />
        </h2>
        <div className="mt-2 grid h-9 grid-cols-3 overflow-hidden rounded-xl text-meta font-semibold" aria-label="Shared between you, the fan rewards pool and Splitpost">
          <span className="grid place-items-center bg-brand-700 text-white">You</span>
          <span className="grid place-items-center bg-sp-secondary text-ink-900">Fans</span>
          <span className="grid place-items-center bg-ink-100 text-ink-800">Splitpost</span>
        </div>
        <p className="mt-2 text-meta text-ink-600">
          Ads placed with your posts are shared between you, the fan rewards pool and Splitpost. Ads elsewhere in the app aren't part of creator shares.
        </p>
        <ul className="mt-3 space-y-1 text-body">
          {months.map((e) => (
            <li key={e.month} className="flex justify-between">
              <span>{new Date(e.month.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</span>
              <span className="font-semibold tabular-nums">{simulatedDollars(e.creatorCents)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-meta text-ink-700">Nothing is paid during the pilot.</p>
      </Card>
    </div>
  )
}

/** Connection Points: recognition (never redeemable) kept apart from redeemable points and their simulated estimate. */
function PointsSummary({ points }: { points: MyPoints | null | undefined }) {
  return (
    <Card className="p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-display text-lg font-bold text-ink-900">Connection Points</h2>
        <span className="text-caption text-ink-500">No cash value</span>
      </div>
      <p className="mt-1 text-meta text-ink-600">
        Recognition for how you help creators grow: thoughtful comments, saves, reposts, shares, and inviting people who go on to follow a creator.
      </p>
      {points === undefined && <p className="mt-3 text-sm text-ink-600">Loading your points…</p>}
      {points === null && (
        <p className="mt-3 text-body text-ink-700">
          <strong className="text-ink-900">Coming in the pilot:</strong> your points, which ones are redemption eligible, and an estimate of what eligible points would be worth from the simulated fan pool.
        </p>
      )}
      {points && (
        <dl className="mt-3 grid grid-cols-2 gap-3" data-testid="split-points">
          <div className="rounded-2xl bg-paper p-3">
            <dt className="text-meta text-ink-600">Recognized</dt>
            <dd className="font-display text-2xl font-extrabold tabular-nums text-ink-900">{points.recognized}</dd>
            <dd className="text-caption text-ink-600">Counts your contribution. Not reward-eligible.</dd>
          </div>
          <div className="rounded-2xl bg-paper p-3">
            <dt className="text-meta text-ink-600">Reward-eligible</dt>
            <dd className="font-display text-2xl font-extrabold tabular-nums text-ink-900">{points.redeemableApproved}</dd>
            <dd className="text-caption text-ink-600">
              From qualified referrals.{points.redeemablePending > 0 ? ` ${points.redeemablePending} waiting for review.` : ''}
            </dd>
          </div>
          <div className="col-span-2 rounded-2xl border border-dashed border-sp-secondary p-3">
            <dt className="text-meta text-ink-600">
              Estimated value of your redeemable points <SimulatedTag />
            </dt>
            <dd className="font-display text-2xl font-extrabold tabular-nums text-ink-900">{simulatedDollars(points.simulatedValueCents)}</dd>
            <dd className="text-caption text-ink-600">
              From the simulated fan rewards pool, shared across all approved redeemable points.
              {points.settled > 0 ? ` ${points.settled} points already allocated in simulated month closes.` : ''}
            </dd>
          </div>
        </dl>
      )}
    </Card>
  )
}

const ACTION_LABEL: Record<string, string> = {
  meaningful_comment: 'Thoughtful comment',
  save: 'Saved a post',
  repost: 'Reposted',
  external_share: 'Shared outside Splitpost',
  qualified_referral: 'Qualified referral',
  own_audience_referral: 'Brought someone to your profile',
}
const STATUS_LABEL: Record<string, string> = {
  recognized: 'Recognized',
  pending_review: 'Waiting for review',
  approved: 'Reward-eligible',
  rejected: 'Not approved',
  reversal: 'Reversed',
  settled: 'Allocated (simulated)',
}

/** Recent activity: the latest few entries, and the full history (paged, 30 at a time) on request. */
function History() {
  const api = useAppApi()
  const [rows, setRows] = useState<PointsEntry[] | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  const [full, setFull] = useState(false)
  const [more, setMore] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  useEffect(() => {
    let live = true
    api.myPointsHistory().then(
      (r) => live && (setRows(r), setMore(r.length >= 30)),
      (e) => live && (setError(e), setRows([])),
    )
    return () => {
      live = false
    }
  }, [api])
  async function older() {
    if (!rows || rows.length === 0) return
    setLoadingOlder(true)
    try {
      const next = await api.myPointsHistory(rows[rows.length - 1].id)
      setRows([...rows, ...next])
      setMore(next.length >= 30)
    } catch (e) {
      setError(e)
    } finally {
      setLoadingOlder(false)
    }
  }
  if (rows === undefined) return <p className="text-sm text-ink-600">Loading your history…</p>
  if (rows.length === 0)
    return (
      <Card className="p-6 text-center">
        <h3 className="font-display text-lg font-extrabold">Nothing here yet</h3>
        <p className="mt-2 text-body text-ink-700">Your contributions will be listed here, newest first: thoughtful comments, saves, reposts, shares and qualified referrals.</p>
        {error !== null && <p className="mt-2 text-meta text-ink-600">{messageFor(error)}</p>}
      </Card>
    )
  const shown = full ? rows : rows.slice(0, 5)
  return (
    <>
      <Card className="p-0">
        <ul className="divide-y divide-ink-100" data-testid="points-history">
          {shown.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 px-5 py-3 text-body">
              <div className="min-w-0">
                <p className="font-semibold text-ink-900">{ACTION_LABEL[r.action] ?? r.action}</p>
                <p className="truncate text-meta text-ink-600">
                  {STATUS_LABEL[r.status] ?? r.status}
                  {r.creator ? ` · ${r.creator.displayName}` : ''}
                  {` · ${new Date(r.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`}
                </p>
              </div>
              <span className={`shrink-0 font-display font-extrabold tabular-nums ${r.points < 0 ? 'text-danger' : 'text-ink-900'}`}>
                {r.points > 0 ? `+${r.points}` : r.points}
              </span>
            </li>
          ))}
        </ul>
      </Card>
      {!full && rows.length > 5 && (
        <button type="button" onClick={() => setFull(true)} className={`${buttonClass('secondary', 'sm')} mt-3`}>
          Show full history
        </button>
      )}
      {full && more && (
        <button type="button" disabled={loadingOlder} onClick={() => void older()} className={`${buttonClass('secondary', 'sm')} mt-3`}>
          {loadingOlder ? 'Loading…' : 'Show older'}
        </button>
      )}
    </>
  )
}

/** Founder: the qualified referral review queue and the simulated reconciliation. */
export function RewardsReviewPage() {
  const api = useAppApi()
  const [queue, setQueue] = useState<ReferralReview[] | undefined>(undefined)
  const [overview, setOverview] = useState<RewardsOverview | null | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  const load = useCallback(async () => {
    try {
      const [q, o] = await Promise.all([api.founderReferralQueue(), api.founderRewardsOverview()])
      setQueue(q)
      setOverview(o)
      setError(null)
    } catch (e) {
      setError(e)
    }
  }, [api])
  useEffect(() => {
    void load()
  }, [load])
  async function review(id: number, approve: boolean) {
    try {
      await api.founderReviewReferral(id, approve)
      await load()
    } catch (e) {
      setError(e)
    }
  }
  return (
    <>
      <PageHeader title="Referrals and rewards" subtitle="Founder only. Everything here is simulated: nothing is paid." />
      {error !== null && <Message tone="error">{messageFor(error)}</Message>}
      {overview && (
        <Card className="mb-4 p-5" >
          <h2 className="font-display text-lg font-bold text-ink-900">
            Reconciliation <SimulatedTag />
          </h2>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-body sm:grid-cols-4" data-testid="rewards-overview">
            {[
              ['Revenue (net)', simulatedDollars(overview.revenueCents)],
              ['Creators (content ads)', simulatedDollars(overview.creatorCents)],
              ['Fan rewards pool', simulatedDollars(overview.poolCents)],
              ['Splitpost (incl. feed ads)', simulatedDollars(overview.splitpostCents)],
              ['Open pool', simulatedDollars(overview.openPoolCents)],
              ['Reward-eligible, approved', overview.redeemableApproved],
              ['Waiting for review', overview.redeemablePending],
              ['Recognized', overview.recognized],
            ].map(([k, v]) => (
              <div key={k as string}>
                <dt className="text-caption text-ink-600">{k}</dt>
                <dd className="font-semibold tabular-nums text-ink-900">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-meta text-ink-600">
            Rules {overview.ruleVersion}. Awards {overview.paused ? 'paused' : 'on'}. Creators plus pool plus Splitpost always equal revenue.
          </p>
        </Card>
      )}
      <SimulatedMonthTools onChange={load} />
      <Card className="p-5">
        <h2 className="font-display text-lg font-bold text-ink-900">Qualified referrals waiting for review</h2>
        {queue === undefined && <p className="mt-2 text-sm text-ink-600">Loading…</p>}
        {queue && queue.length === 0 && <p className="mt-2 text-sm text-ink-600">Nothing waiting.</p>}
        {queue && queue.length > 0 && (
          <ul className="mt-3 space-y-2" data-testid="referral-queue">
            {queue.map((q) => (
              <li key={q.awardId} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-paper px-4 py-3 text-body">
                <span>
                  <strong>@{q.referrer ?? 'deleted'}</strong> referred <strong>@{q.referred ?? 'deleted'}</strong>, whose first follow was @{q.firstFollow ?? 'deleted'}
                </span>
                <span className="flex gap-2">
                  <button type="button" onClick={() => void review(q.awardId, true)} className={buttonClass('primary', 'sm')}>
                    Approve<span className="sr-only">{` referral by ${q.referrer}`}</span>
                  </button>
                  <button type="button" onClick={() => void review(q.awardId, false)} className={buttonClass('secondary', 'sm')}>
                    Reject<span className="sr-only">{` referral by ${q.referrer}`}</span>
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}

/** The first day of last month, as YYYY-MM (the month most often recorded and closed). */
function lastMonth() {
  const d = new Date()
  const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1))
  return m.toISOString().slice(0, 7)
}

/** Founder: record simulated revenue and close a finished month. Simulated only: nothing is collected or paid. */
function SimulatedMonthTools({ onChange }: { onChange: () => Promise<void> }) {
  const api = useAppApi()
  const [month, setMonth] = useState(lastMonth())
  const [kind, setKind] = useState<'content_ad' | 'feed_ad'>('content_ad')
  const [creator, setCreator] = useState('')
  const [dollars, setDollars] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [done, setDone] = useState<string | null>(null)
  async function record() {
    setBusy(true)
    setError(null)
    setDone(null)
    try {
      const cents = Math.round(Number(dollars) * 100)
      if (!Number.isFinite(cents) || cents <= 0 || !note.trim()) throw new AppApiError('invalid_request')
      let creatorId: string | null = null
      if (kind === 'content_ad') {
        const m = await api.member(creator.replace(/^@/, '').trim())
        if (!m) throw new AppApiError('not_found')
        creatorId = m.id
      }
      await api.founderRecordSimRevenue(`${month}-01`, kind, creatorId, cents, note)
      setDone(`Recorded ${simulatedDollars(cents)} of simulated ${kind === 'content_ad' ? 'content' : 'feed'} advertising for ${month}.`)
      setDollars('')
      setNote('')
      await onChange()
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  async function close() {
    setBusy(true)
    setError(null)
    setDone(null)
    try {
      const r = await api.founderCloseMonth(`${month}-01`)
      setDone(`Closed ${month}: ${simulatedDollars(r.allocatedCents)} of a ${simulatedDollars(r.poolCents)} pool to ${r.members} members (${r.points} points). It reconciles to the cent.`)
      await onChange()
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  const field = 'mt-1 block h-11 w-full rounded-2xl border border-ink-200 bg-white px-3 text-base text-ink-900'
  return (
    <Card className="mb-4 space-y-3 p-5">
      <h2 className="font-display text-lg font-bold text-ink-900">
        Simulated revenue and month close <SimulatedTag />
      </h2>
      <p className="text-meta text-ink-600">For the pilot model only, until advertising records revenue from campaigns. Nothing is collected or paid.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-semibold text-ink-800">
          Month
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={field} />
        </label>
        <label className="block text-sm font-semibold text-ink-800">
          Kind
          <select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as 'content_ad' | 'feed_ad')} className={field}>
            <option value="content_ad">Content advertising (shared)</option>
            <option value="feed_ad">Feed advertising (Splitpost)</option>
          </select>
        </label>
        {kind === 'content_ad' && (
          <label className="block text-sm font-semibold text-ink-800">
            Creator username
            <input value={creator} onChange={(e) => setCreator(e.target.value)} className={field} />
          </label>
        )}
        <label className="block text-sm font-semibold text-ink-800">
          Net amount ($)
          <input inputMode="decimal" value={dollars} onChange={(e) => setDollars(e.target.value.replace(/[^0-9.]/g, ''))} className={field} />
        </label>
        <label className="block text-sm font-semibold text-ink-800 sm:col-span-2">
          Note
          <input value={note} onChange={(e) => setNote(e.target.value)} className={field} />
        </label>
      </div>
      {done && <Message tone="success">{done}</Message>}
      {error !== null && <Message tone="error">{messageFor(error)}</Message>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={record} className={buttonClass('primary', 'sm')}>
          Record simulated revenue
        </button>
        <button type="button" disabled={busy} onClick={close} className={buttonClass('secondary', 'sm')}>
          Close the month (simulated)
        </button>
      </div>
    </Card>
  )
}

function Opportunities() {
  const api = useAppApi()
  const [code, setCode] = useState<string | null | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    let live = true
    api.myReferralCode().then(
      (c) => live && setCode(c),
      (e) => live && (setError(e), setCode(null)),
    )
    return () => {
      live = false
    }
  }, [api])
  const link = code ? `${window.location.origin}/register/${code}` : null
  async function copy() {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2500)
    } catch {
      setCopied(false)
    }
  }
  async function share() {
    if (!link) return
    try {
      await navigator.share({ title: 'Join me on Splitpost', url: link })
    } catch {
      // Cancelled or unavailable: the copy button still works.
    }
  }
  return (
    <div className="space-y-4">
      <Card className="p-5">
        <h2 className="font-display text-lg font-extrabold">Invite someone who'd value it</h2>
        <p className="mt-2 text-body leading-relaxed text-ink-700">
          Share your personal link with an adult who would enjoy the creators you follow. When they join through it and follow a creator, that's a direct contribution to that creator's growth.
        </p>
        {error !== null && <div className="mt-3"><Message tone="error">{messageFor(error)}</Message></div>}
        {code === undefined && <p className="mt-3 text-sm text-ink-600">Getting your link…</p>}
        {code === null && error === null && <p className="mt-3 text-sm text-ink-600">Personal links aren't available yet.</p>}
        {link && (
          <div className="mt-4 space-y-3">
            <div className="break-all rounded-xl bg-paper px-3 py-2 font-mono text-meta text-ink-900" data-testid="referral-link">
              {link}
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={copy} className={buttonClass('primary')}>
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copied ? 'Copied' : 'Copy link'}
              </button>
              {typeof navigator !== 'undefined' && 'share' in navigator && (
                <button type="button" onClick={share} className={buttonClass('secondary')}>
                  <Share2 className="h-4 w-4" />
                  Share
                </button>
              )}
            </div>
          </div>
        )}
        <p className="mt-4 text-meta text-ink-600">
          Places in the pilot are limited and registration can be paused. People can only join through a valid link. Rewards for referrals are simulated and not yet switched on.
        </p>
      </Card>
    </div>
  )
}
