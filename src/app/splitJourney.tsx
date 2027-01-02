import { useEffect, useId, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Link, useLocation } from 'react-router-dom'
import { Award, Check, ChevronRight, Handshake, Megaphone, MessageCircleHeart, PenLine, UserPlus } from 'lucide-react'
import type { AppApi, Features, MyConnection, MyConnections, MyMilestone, MyPoints, MyQualification, PointsBySource, PointsSourceSide } from './api'
import { useAppApi } from './AppApiContext'
import { ChampionsAlongside } from './champions'
import { fmt, prefersReducedMotion, qualifyingScore, useConnection } from './connection'
import { HowToEarn, useEarningRules } from './earningRules'
import { PausedNote, useCountUp } from './points'
import { MEMBER_PROMISE, earnValues, multiplierList, revisedValues, withoutComments } from './guideCopy'
import { PictureAvatar } from './avatars'
import { profilePath } from './components'
import { STAGING_PREVIEW_BUILD } from '../build-flags'
import { SplitPreviewBanner, SplitPreviewLink, previewExampleFrom } from './splitPreview'
import { splitExample, type SplitExampleKey } from './splitJourneyFixtures'
import { fmtMultiplier, fmtPoints, useRevisedEngine } from './revisedEngine'
import { CreatorBreakdownPanel } from './splitByCreator'
import { ActivityHistory, HeroSkeleton, LoyaltyActivity, type PointsHistory } from './splitNarrative'
import { SplitSnapshot, dayEntryFromActivity, dayEntryFromHistory } from './splitSnapshot'
import { HowYouEarnV3, MoreGroupV3, SplitRingV3, SplitTitleV3, SplitWeekV3, weekSummary, type MoreItem } from './designV3Split'
import { useDesignV2On, useDesignV3On } from './designV2'
import {
  LIVE_PROGRESSION,
  LIVE_REFERRAL_POINTS,
  cliqueMilestone,
  earnMoreCards,
  firstOf,
  goalSentence,
  journeyBalance,
  journeyGoal,
  QUALIFICATION_GOAL_PENDING,
  journeyLevels,
  nextActions,
  sideLabels,
  sourceLabel,
  type EarnCard,
  type EarnCardKey,
  type EarnEngine,
  type JourneyGoal,
  type JourneyLevels,
} from './splitJourneyModel'

/** SP-PRODUCT-005 UI corrections (founder, Dec 19): My Split's central message. */
export const SPLIT_CENTRAL_MESSAGE = 'The stronger your connections, the more you earn.'
/** Every point on My Split is simulated during the pilot. */
export const SPLIT_SIMULATED_LINE = 'Simulated points. No cash value.'

/**
 * SP-PRODUCT-005 005D: My Split, redesigned as a journey (switch split_journey; off: My Split exactly as today). One
 * calm scroll, no tabs, that answers within seconds:
 *   Where am I?                       the ring, the Connection Points balance and the membership level;
 *   Where am I going?                 qualification (the server's target; no number when it sends none) or the next level,
 *                                     and the journey from Member to Champion;
 *   How do I get there?               personalised next steps, only what the rules in force would award;
 *   Who is progressing alongside me?  the Champions board in brief (opt-in, prize-free).
 * Then where the points came from (by source, as audience and as creator, and by creator), achievements, and the
 * detail folded away. Points only: never a money figure.
 *
 * SP-PRODUCT-005I revised (app_my_connections, app_my_qualification; both null where missing or off, and My Split is
 * then exactly the journey above): "Your connections", each Clique creator's relationship tier, multiplier, active
 * months and this period's active days; the founder's member promise; qualification toward the server's threshold
 * (whatever the server sends, provisional; no number when it sends none), as progress only; the supporter and creator sides of the points. Multipliers, the promise
 * and the revised wording show only while the revised engine is in force (live_points on and in_force true): with
 * live_points off nothing implies a 50/50 split or that creators or reaction authors are earning.
 *
 * SP-PRODUCT-005 UI corrections (founder review, Dec 19): simplified into a personal progress dashboard under one
 * message, "The stronger your connections, the more you earn." From the top: points and progress (balance, the next
 * goal, a progress bar, how many to go, marked simulated); "Earn more points", five simple cards (Connect, Engage, Stay
 * connected, Create, Invite), each with one direct action and only what the engine in force awards
 * (splitJourneyModel.earnMoreCards); "Your Clique", each relationship with its picture, multiplier (in force only),
 * active months, next milestone and a link to their posts; then the levels, Champions, sources, achievements and the
 * detail folded away. On a Staging build, while the revised engine is not in force, a sample preview of the revised
 * layout (splitPreview.tsx) is offered; never in Production.
 */
export function SplitJourneyPage({
  features,
  points,
  history,
  referrals,
  footer,
}: {
  features: Features
  points: MyPoints | null | undefined
  history: PointsHistory
  referrals: ReactNode
  footer: ReactNode
}) {
  const connection = useConnection()
  const active = connection?.active?.earning === true
  const livePoints = features.livePoints === true
  const rules = useEarningRules(true)
  const { hash, search } = useLocation()
  const revisedState = useRevisedEngine(true)
  const qualification = useOptionalRead('myQualification')
  // With live_points on, wait for the revised engine's answers so the ring and the steps never show the superseded rules first.
  // Nor while the app is still finding out whether the engine behind that switch is installed (livePointsPending).
  const ready = features.livePointsPending !== true && (connection === null || connection.progress !== undefined) && (!livePoints || (revisedState !== undefined && qualification !== undefined))
  const connections = revisedState?.connections ?? null
  const inForce = livePoints && revisedState?.inForce === true
  const p = connection?.progress ?? null
  const loyalty = connection?.loyalty ?? null
  const consolidated = connection?.rewardsConsolidated === true
  const paused = connection?.paused === true
  const balance = journeyBalance(loyalty, p, points)
  // Active points are in the balance, never in a level, the goal or qualification.
  const own = balance === null ? null : balance - (loyalty?.active ?? 0)
  const counted = own === null ? 0 : loyalty ? own : p ? qualifyingScore(p) : own
  const levels = journeyLevels(p?.levels, own)
  const goal = own === null ? null : journeyGoal({ p, balance: own, counted, livePoints, consolidated, levels, qualification: qualification ?? null })
  const closest = inForce && connections ? closestNext(connections.relationships) : null
  const cliqueSize = inForce && connections ? connections.relationships.length : connection?.boost ? connection.boost.creators.length : connections ? connections.relationships.length : null
  const actions = goal
    ? nextActions({
        livePoints,
        paused,
        cliqueLoyalty: loyalty !== null || rules?.cliqueLoyalty === true || features.cliqueLoyalty === true,
        rules,
        loyalty,
        boost: connection?.boost ?? null,
        schedule: connection?.schedule,
        cliqueSize: inForce && connections ? connections.relationships.length : connection?.boost ? connection.boost.creators.length : null,
        goal,
        revised: inForce && connections ? { basePoints: revisedValues(connections).basePoints, next: closest } : null,
      })
    : []
  const cliqueLoyalty = loyalty !== null || rules?.cliqueLoyalty === true || features.cliqueLoyalty === true
  const engine: EarnEngine = inForce && connections ? 'revised' : livePoints ? 'live' : cliqueLoyalty ? 'today' : 'legacy'
  const referralAward = connection?.schedule?.find((x) => x.action === 'qualified_referral')?.general ?? null
  const cards = earnMoreCards({
    engine,
    paused,
    cliqueSize,
    revised: engine === 'revised' && connections ? { ...revisedValues(connections), next: closest } : null,
    today: engine === 'today' ? earnValues({ rules, basePoints: loyalty?.basePoints ?? null, referral: referralAward }) : null,
    boostNear: actions.find((a) => a.key === 'boost') ?? null,
    schedule: connection?.schedule,
  })
  // SP-PRODUCT-005: the Staging-only sample preview (?preview=…), never while the revised engine is in force; in a
  // Production build previewExampleFrom always answers null and this branch is removed.
  const previewKey = STAGING_PREVIEW_BUILD && ready && !inForce ? previewExampleFrom(search) : null
  // SP-PRODUCT-007G (Porcelain): with design_v2 the snapshot leads the page in place of the ring hero. The header shows
  // the balance there, so the snapshot does not repeat it.
  const porcelain = useDesignV2On()
  // Premium redesign, PR B (design_v3): the ring and this week lead, over the same snapshot.
  const v3 = useDesignV3On()
  const v3Entries = loyalty?.activity ? loyalty.activity.map(dayEntryFromActivity) : history.rows?.map(dayEntryFromHistory)
  const target = hash.replace('#', '')
  // My Split restructure (design_v3): the one row of More that is open (its section shows in place).
  const [moreOpen, setMoreOpen] = useState<string | null>(null)
  useEffect(() => {
    if (!ready || !target) return
    const el = document.getElementById(target)
    const fold = el?.closest('details')
    if (fold && !fold.open) fold.open = true
    // design_v3: a link to a section inside More opens its row first, then lands on it.
    const item = el?.closest<HTMLElement>('[data-testid="v3-split-more-item"]')
    if (item?.dataset.key) {
      setMoreOpen(item.dataset.key)
      const t = window.setTimeout(() => el?.scrollIntoView?.({ block: 'start' }), 0)
      return () => window.clearTimeout(t)
    }
    el?.scrollIntoView?.({ block: 'start' })
  }, [ready, target])
  const openMore = (key: string) => {
    setMoreOpen(key)
    window.setTimeout(() => {
      const row = document.querySelector<HTMLElement>(`[data-testid="v3-split-more-row"][data-key="${key}"]`)
      row?.scrollIntoView?.({ block: 'start' })
      row?.focus({ preventScroll: true })
    }, 0)
  }

  if (STAGING_PREVIEW_BUILD && previewKey) return <SplitSamplePreview example={previewKey} footer={footer} />

  return (
    <>
      {v3 ? <SplitTitleV3 /> : <SplitHeader />}
      {!ready ? (
        <HeroSkeleton />
      ) : v3 ? (
        <div className="grid gap-3" data-testid="split-journey" data-live-points={livePoints ? 'on' : 'off'} data-revised={inForce ? 'in-force' : 'off'} data-design="v3">
          <SplitRingV3
            balance={balance}
            goal={goal}
            entries={v3Entries}
            paused={paused}
            status={milestoneStatus(goal)}
          />
          <HowYouEarnV3
            cards={cards}
            paused={paused}
            onRules={() => openMore('how-points-work')}
            disclaimer={
              <p className="sp3-split-disclaimer" data-testid="v3-split-disclaimer">
                {livePoints && !paused && cards.length > 0 && (
                  <span data-testid="split-next-zero">
                    {nothingLine(
                      inForce
                        ? 'Likes, comments, saves, reposts, scrolling, autoplay, previews and repeat engagement with the same post don’t earn points.'
                        : 'Likes, comments, saves, reposts and scrolling past previews don’t earn points.',
                      active,
                    )}
                  </span>
                )}{' '}
                <span data-testid="v3-split-disclaimer-simulated">{SPLIT_SIMULATED_LINE}</span>
              </p>
            }
          />
          {(() => {
            const items = (milestone: ReactNode, today: ReactNode | null): MoreItem[] => {
              const week = weekSummary(v3Entries)
              const list: Array<MoreItem | false | null> = [
                {
                  key: 'connection',
                  title: milestoneTitle(goal),
                  status: paused ? null : milestoneStatus(goal),
                  content: porcelain ? (
                    milestone
                  ) : goal && balance !== null ? (
                    <JourneyHero
                      goal={goal}
                      balance={balance}
                      levels={levels}
                      today={loyalty ? loyalty.today : (p?.today ?? null)}
                      pending={loyalty?.pending ?? p?.onHold ?? 0}
                      paused={paused}
                      activeDays={livePoints ? (qualification?.activeDays ?? null) : null}
                    />
                  ) : (
                    <p className="rounded-[18px] border border-hairline bg-card p-3.5 text-sm text-ink-700" data-testid="split-journey-empty">
                      Your Connection Points will show here.
                    </p>
                  ),
                },
                today !== null && { key: 'today', title: 'Today’s breakdown', content: today },
                week !== null && { key: 'week', title: 'This week', status: `${fmt(week.days)} active ${week.days === 1 ? 'day' : 'days'} · ${fmt(week.creators)} ${week.creators === 1 ? 'creator' : 'creators'}`, content: <SplitWeekV3 entries={v3Entries} /> },
                connections && {
                  key: 'connections',
                  title: 'Your Clique',
                  status: `${fmt(connections.relationships.length)} ${connections.relationships.length === 1 ? 'connection' : 'connections'}`,
                  content: <ConnectionsSection data={connections} inForce={inForce} />,
                },
                levels && { key: 'levels', title: 'Your journey', status: levels.next ? `${levels.current.name}, next ${levels.next.name}` : levels.current.name, content: <LevelJourney levels={levels} /> },
                { key: 'alongside', title: 'Progressing alongside you', content: <ChampionsAlongside /> },
                { key: 'sources', title: 'Where your points came from', content: <SourcesSection livePoints={livePoints} inForce={inForce} /> },
                {
                  key: 'creators',
                  title: 'Points by creator',
                  content: (
                    <div data-testid="split-journey-creators">
                      <CreatorBreakdownPanel rows={history.rows} />
                    </div>
                  ),
                },
                { key: 'achievements', title: 'Achievements', content: <AchievementsSection /> },
                {
                  key: 'activity',
                  title: 'Recent activity',
                  content: (
                    <section id="activity" aria-label="Recent activity" className="scroll-mt-20" data-testid="split-journey-activity">
                      {loyalty ? <LoyaltyActivity entries={loyalty.activity} /> : <ActivityHistory history={history} />}
                    </section>
                  ),
                },
                {
                  key: 'referrals',
                  title: 'Invite friends',
                  content: (
                    <section id="referrals" aria-label="Invite friends" className="scroll-mt-20" data-testid="split-journey-referrals">
                      {referrals}
                    </section>
                  ),
                },
                {
                  key: 'how-points-work',
                  title: 'How points work',
                  content: (
                    <section id="how-points-work" aria-label="How points work" className="grid scroll-mt-20 gap-3" data-testid="split-journey-how">
                      {inForce && <MemberPromise />}
                      {inForce && connections ? <RevisedRules data={connections} /> : livePoints ? <LiveRules /> : <HowToEarn rules={rules} />}
                    </section>
                  ),
                },
              ]
              return list.filter((x): x is MoreItem => !!x)
            }
            const group = (milestone: ReactNode, today: ReactNode | null) => <MoreGroupV3 items={items(milestone, today)} open={moreOpen} onToggle={setMoreOpen} />
            return porcelain ? (
              <SplitSnapshot
                goal={goal}
                levels={levels}
                balance={balance}
                paused={paused}
                pending={loyalty?.pending ?? p?.onHold ?? 0}
                engine={engine}
                rules={rules}
                loyalty={loyalty}
                boost={connection?.boost ?? null}
                historyRows={history.rows}
                historyHref="#activity"
                showBalance={false}
                anchorId="connection"
                renderParts={({ milestone, today }) => group(milestone, today)}
              />
            ) : (
              group(null, null)
            )
          })()}
          {STAGING_PREVIEW_BUILD && !inForce && <SplitPreviewLink />}
          {footer}
        </div>
      ) : (
        <div className="grid gap-3" data-testid="split-journey" data-live-points={livePoints ? 'on' : 'off'} data-revised={inForce ? 'in-force' : 'off'}>
          {porcelain ? (
            <SplitSnapshot
              goal={goal}
              levels={levels}
              balance={balance}
              paused={paused}
              pending={loyalty?.pending ?? p?.onHold ?? 0}
              engine={engine}
              rules={rules}
              loyalty={loyalty}
              boost={connection?.boost ?? null}
              historyRows={history.rows}
              historyHref="#activity"
              showBalance={false}
              anchorId="connection"
            />
          ) : goal && balance !== null ? (
            <JourneyHero
              goal={goal}
              balance={balance}
              levels={levels}
              today={loyalty ? loyalty.today : (p?.today ?? null)}
              pending={loyalty?.pending ?? p?.onHold ?? 0}
              paused={paused}
              activeDays={livePoints ? (qualification?.activeDays ?? null) : null}
            />
          ) : (
            <p className="rounded-[18px] border border-hairline bg-card p-3.5 text-sm text-ink-700" data-testid="split-journey-empty">
              Your Connection Points will show here.
            </p>
          )}
          {inForce && <MemberPromise />}
          <EarnMore cards={cards} paused={paused} livePoints={livePoints} inForce={inForce} />
          {connections && <ConnectionsSection data={connections} inForce={inForce} />}
          {STAGING_PREVIEW_BUILD && !inForce && <SplitPreviewLink />}
          {levels && <LevelJourney levels={levels} />}
          <ChampionsAlongside />
          <SourcesSection livePoints={livePoints} inForce={inForce} />
          <div data-testid="split-journey-creators">
            <CreatorBreakdownPanel rows={history.rows} />
          </div>
          <AchievementsSection />
          <div className="divide-y divide-hairline overflow-hidden rounded-[18px] border border-hairline bg-card" data-testid="split-journey-more">
            <Fold id="activity" title="Recent activity" testId="split-journey-activity">
              {loyalty ? <LoyaltyActivity entries={loyalty.activity} /> : <ActivityHistory history={history} />}
            </Fold>
            <Fold id="referrals" title="Invite friends" testId="split-journey-referrals">
              {referrals}
            </Fold>
            <Fold id="how-points-work" title="How points work" testId="split-journey-how">
              {inForce && connections ? <RevisedRules data={connections} /> : livePoints ? <LiveRules /> : <HowToEarn rules={rules} />}
            </Fold>
          </div>
          {footer}
        </div>
      )}
    </>
  )
}

/** design_v3's More row for the milestone: the snapshot's own label for it. */
function milestoneTitle(goal: JourneyGoal | null): string {
  if (goal?.kind === 'qualify' && goal.qualified) return 'Goal reached'
  return goal?.kind === 'qualify' ? 'Qualifying' : goal?.kind === 'level' ? 'Next milestone' : 'Your milestone'
}

/** Its status line: the snapshot's own figures ("186.5 of 500 to qualify", "1,260 CP to Influencer"); none otherwise. */
function milestoneStatus(goal: JourneyGoal | null): string | null {
  if (goal?.kind === 'qualify' && !goal.qualified) return `${fmt(goal.value)} of ${fmt(goal.target)} to qualify`
  if (goal?.kind === 'level') return `${fmt(goal.remaining)} CP to ${goal.name}`
  return null
}

// ---------------------------------------------------------------------------
// Where am I? The ring, the balance and where it is heading.

const RING = 112
const STROKE = 10

/**
 * The progress ring. Decorative for assistive technology: the sentence beside it says the same in words. SP-PRODUCT-006A:
 * the header's Connection Points control draws the same ring, smaller (its own stroke and test id).
 */
export function ProgressRing({ pct, size = RING, stroke = STROKE, testId = 'split-ring' }: { pct: number; size?: number; stroke?: number; testId?: string }) {
  const STROKE = stroke
  const r = (size - STROKE) / 2
  const c = 2 * Math.PI * r
  // Draws in from empty once (at once with reduced motion).
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? pct : 0))
  useEffect(() => {
    const t = window.setTimeout(() => setShown(pct), 0)
    return () => window.clearTimeout(t)
  }, [pct])
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" className="shrink-0 -rotate-90" data-testid={testId} data-pct={pct}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeOpacity={0.18} strokeWidth={STROKE} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth={STROKE}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.max(0, Math.min(100, shown)) / 100)}
        className="transition-[stroke-dashoffset] duration-700 ease-out motion-reduce:transition-none"
      />
    </svg>
  )
}

function JourneyHero({
  goal,
  balance,
  levels,
  today,
  pending,
  paused,
  activeDays = null,
}: {
  goal: JourneyGoal
  balance: number
  levels: JourneyLevels | null
  today: number | null
  pending: number
  paused: boolean
  /** The qualification's active-day check (app_my_qualification), shown while it is still short. */
  activeDays?: MyQualification['activeDays'] | null
}) {
  const shown = useCountUp(balance)
  const pct = goal.kind === 'none' || goal.kind === 'qualify-pending' ? 0 : goal.pct
  const sentence = goalSentence(goal)
  return (
    <section id="connection" aria-labelledby="split-journey-hero-title" className="relative grid scroll-mt-20 gap-3 overflow-hidden rounded-[22px] bg-brand-600 p-4 text-paper" data-testid="split-journey-hero">
      <div className="flex items-center gap-4">
        <div className="relative grid place-items-center">
          <ProgressRing pct={pct} />
          <span className="absolute grid place-items-center text-center" aria-hidden="true">
            <span className="font-display text-xl font-extrabold leading-none tabular-nums" data-testid="split-ring-pct">
              {goal.kind === 'none' || goal.kind === 'qualify-pending' ? '' : goal.kind === 'qualify' && goal.qualified ? <Check className="size-7" /> : `${pct}%`}
            </span>
          </span>
        </div>
        <div className="grid min-w-0 flex-1 gap-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <h2 id="split-journey-hero-title" className="text-caption font-bold uppercase tracking-[0.06em] opacity-85">
              Connection Points
            </h2>
            <span className="shrink-0 whitespace-nowrap rounded-full bg-white/15 px-2 py-px text-caption font-semibold" data-testid="split-journey-simulated-chip">
              Simulated
            </span>
          </div>
          <p className="break-words font-display text-display font-extrabold max-[359px]:text-title-lg leading-none tabular-nums" data-testid="split-journey-balance" data-value={balance}>
            {fmt(shown)}
          </p>
          {levels && (
            <p className="m-0 text-meta font-semibold opacity-95" data-testid="split-journey-level">
              {levels.current.name}
            </p>
          )}
          {!paused && today !== null && today > 0 && (
            <p className="m-0 text-caption opacity-90" data-testid="split-journey-today">
              +{fmt(today)} today
            </p>
          )}
        </div>
      </div>
      {/* The ring's text equivalent: the same answer in words, for everyone. */}
      <p className="m-0 text-meta" data-testid="split-journey-goal">
        {goal.kind === 'qualify' ? (
          goal.qualified ? (
            <>You’ve reached the {fmt(goal.target)} needed to qualify.</>
          ) : (
            <>
              <b className="font-semibold">{fmt(goal.remaining)} CP</b> to qualify ({fmt(goal.value)} of {fmt(goal.target)})
            </>
          )
        ) : goal.kind === 'level' ? (
          <>
            <b className="font-semibold">{fmt(goal.remaining)} CP</b> to {goal.name}
          </>
        ) : goal.kind === 'qualify-pending' ? (
          <span data-testid="split-journey-goal-pending">{QUALIFICATION_GOAL_PENDING}.</span>
        ) : (
          'Every confirmed point adds up here. It never resets.'
        )}
        <span className="sr-only" data-testid="split-ring-text">
          {' '}
          {sentence}
        </span>
      </p>
      {/* SP-PRODUCT-005 UI corrections: how far to the next goal, as a bar (the ring says the same; this reads at a glance). */}
      {(goal.kind === 'qualify' || goal.kind === 'level') && (
        <div
          role="progressbar"
          aria-label={goal.kind === 'qualify' ? 'Progress toward qualifying' : `Progress to ${goal.name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={goal.pct}
          aria-valuetext={sentence}
          className="h-2 overflow-hidden rounded-full bg-white/20"
          data-testid="split-journey-progress"
        >
          <div className="h-full rounded-full bg-current transition-[width] duration-700 motion-reduce:transition-none" style={{ width: `${goal.pct}%` }} />
        </div>
      )}
      {goal.kind === 'qualify' && goal.provisional && !goal.qualified && (
        <p className="m-0 text-caption opacity-85" data-testid="split-journey-provisional">
          The {fmt(goal.target)} threshold is provisional during the pilot.
        </p>
      )}
      {goal.kind === 'qualify' && activeDays && activeDays.need > 0 && activeDays.have < activeDays.need && (
        <p className="m-0 text-caption opacity-85" data-testid="split-journey-active-days">
          Also needed: {fmt(activeDays.need)} active days in {fmt(activeDays.inDays)} ({fmt(activeDays.have)} so far).
        </p>
      )}
      {pending > 0 && (
        <p className="m-0 text-caption opacity-85" data-testid="split-journey-pending">
          {fmt(pending)} more {pending === 1 ? 'point is' : 'points are'} being checked and will count once confirmed.
        </p>
      )}
      {paused && <PausedNote tone="dark" className="relative" />}
      <p className="m-0 text-caption opacity-85" data-testid="split-simulated">
        {SPLIT_SIMULATED_LINE}
      </p>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Where am I going? Member to Champion.

function LevelJourney({ levels }: { levels: JourneyLevels }) {
  return (
    <section aria-labelledby="split-levels-title" className="grid gap-3 rounded-[18px] border border-hairline bg-card p-3.5" data-testid="split-journey-levels">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h2 id="split-levels-title" className="font-display text-base font-extrabold leading-snug tracking-[-0.01em] text-ink-900">
          Your journey
        </h2>
        <p className="m-0 text-meta text-ink-700" data-testid="split-levels-next">
          {levels.next ? (
            <>
              Next: <b className="font-semibold text-ink-900">{levels.next.name}</b> · {fmt(levels.remaining ?? 0)} CP to go
            </>
          ) : (
            <>You’ve reached {levels.current.name}, the top level.</>
          )}
        </p>
      </div>
      <ol className="m-0 flex list-none gap-0 overflow-x-auto p-0 [scrollbar-width:none]" aria-label="Membership levels" data-testid="split-levels-list">
        {levels.levels.map((l, i) => {
          const state = i < levels.index ? 'reached' : i === levels.index ? 'current' : 'ahead'
          return (
            <li key={l.level} className="relative grid min-w-[64px] flex-1 justify-items-center gap-1.5 text-center" data-state={state} data-testid="split-level">
              {i > 0 && (
                <span aria-hidden="true" className={clsx('absolute right-1/2 top-[11px] h-0.5 w-full', i <= levels.index ? 'bg-brand-600' : 'bg-ink-100')} />
              )}
              <span
                aria-hidden="true"
                className={clsx(
                  'relative grid size-6 place-items-center rounded-full border-2',
                  state === 'reached' && 'border-brand-600 bg-brand-600 text-paper',
                  state === 'current' && 'border-brand-600 bg-card ring-4 ring-brand-100',
                  state === 'ahead' && 'border-ink-200 bg-card',
                )}
              >
                {state === 'reached' ? <Check className="size-3.5" /> : state === 'current' ? <span className="size-2 rounded-full bg-brand-600" /> : null}
              </span>
              <span className={clsx('px-0.5 text-micro leading-tight', state === 'current' ? 'font-bold text-ink-900' : state === 'reached' ? 'text-ink-700' : 'text-ink-500')}>
                {l.name}
              </span>
              <span className="sr-only">
                {state === 'reached' ? ' (reached)' : state === 'current' ? ' (your level)' : ` (from ${fmt(l.threshold)} CP)`}
              </span>
            </li>
          )
        })}
      </ol>
      {levels.next && (
        <div
          role="progressbar"
          aria-label={`Progress to ${levels.next.name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={levels.pct}
          aria-valuetext={`${levels.pct}% of the way from ${levels.current.name} to ${levels.next.name}`}
          className="h-1.5 overflow-hidden rounded-full bg-ink-100"
          data-testid="split-levels-progress"
        >
          <div className="h-full rounded-full bg-brand-600 transition-[width] duration-700 motion-reduce:transition-none" style={{ width: `${levels.pct}%` }} />
        </div>
      )}
      <p className="m-0 text-caption text-ink-500">Levels are recognition only.</p>
    </section>
  )
}

// ---------------------------------------------------------------------------
// How do I get there?

/** The page's title and its central message. */
function SplitHeader() {
  return (
    <div className="grid gap-1 pb-1.5">
      <h1 className="font-display text-title-lg font-extrabold leading-[1.05] tracking-[-0.01em] text-ink-900">My Split</h1>
      <p className="text-sm font-semibold text-ink-700" data-testid="split-subtitle">
        {SPLIT_CENTRAL_MESSAGE}
      </p>
    </div>
  )
}

const EARN_ICON: Record<EarnCardKey, typeof UserPlus> = { connect: UserPlus, engage: MessageCircleHeart, stay: Handshake, create: PenLine, invite: Megaphone }

/**
 * SP-PRODUCT-005 UI corrections: "Earn more points", what the member can do right now, as simple cards, each with one
 * direct action. The primary card (Connect while the Clique is empty, else Engage) leads in the brand colour. Only what
 * the engine in force awards (earnMoreCards); nothing while rewards are paused.
 */
function EarnMore({ cards, paused, livePoints, inForce = false }: { cards: EarnCard[]; paused: boolean; livePoints: boolean; inForce?: boolean }) {
  const active = useConnection()?.active?.earning === true
  if (paused)
    return (
      <p className="rounded-[18px] border border-hairline bg-card p-3.5 text-sm text-ink-700" data-testid="split-next-paused">
        Earning is paused right now. Points you already have are never touched by a pause.
      </p>
    )
  if (cards.length === 0) return null
  return (
    <section aria-labelledby="split-earn-more-title" className="grid gap-2.5 rounded-[18px] bg-sp-secondary-tint p-3.5" data-testid="split-earn-more">
      <div className="grid gap-0.5">
        <h2 id="split-earn-more-title" className="font-display text-base font-extrabold leading-snug tracking-[-0.01em] text-ink-900">
          Earn more points
        </h2>
        <p className="m-0 text-meta text-ink-700" data-testid="split-earn-more-lead">
          What you can do right now.
        </p>
      </div>
      <ul className="m-0 grid list-none gap-2 p-0">
        {cards.map((c) => (
          <li key={c.key}>
            <EarnCardView card={c} />
          </li>
        ))}
      </ul>
      {livePoints && (
        <p className="m-0 text-caption text-ink-600" data-testid="split-next-zero">
          {nothingLine(
            inForce
              ? 'Likes, comments, saves, reposts, scrolling, autoplay, previews and repeat engagement with the same post don’t earn points.'
              : 'Likes, comments, saves, reposts and scrolling past previews don’t earn points.',
            active,
          )}
        </p>
      )}
    </section>
  )
}

function EarnCardView({ card }: { card: EarnCard }) {
  const Icon = EARN_ICON[card.key]
  const primary = card.primary
  // Icon, title and figure on one line; the explanation and the action use the card's full width below, so a card
  // stays short and readable at 320px.
  return (
    <Link
      to={card.to}
      className={clsx(
        'grid min-h-12 gap-1 rounded-[14px] px-3.5 py-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500',
        primary ? 'bg-brand-600 text-paper hover:bg-brand-700' : 'bg-card hover:bg-ink-50',
      )}
      data-testid="split-earn-card"
      data-card={card.key}
      data-primary={primary ? 'true' : undefined}
    >
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className={clsx('grid size-8 shrink-0 place-items-center rounded-full', primary ? 'bg-white/15' : 'bg-brand-50 text-brand-700')} aria-hidden="true">
          <Icon className="size-4" />
        </span>
        <span className={clsx('text-body font-semibold', primary ? 'text-paper' : 'text-ink-900')} data-testid="split-earn-title">
          {card.title}
        </span>
        {card.value && (
          <span className={clsx('shrink-0 rounded-full px-2 py-0.5 text-caption font-bold tabular-nums', primary ? 'bg-white/15 text-paper' : 'bg-brand-50 text-brand-700')} data-testid="split-earn-value">
            {card.value}
          </span>
        )}
      </span>
      <span className={clsx('text-meta', primary ? 'text-paper opacity-90' : 'text-ink-600')} data-testid="split-earn-detail">
        {card.detail}
      </span>
      <span className={clsx('inline-flex items-center gap-0.5 text-meta font-semibold', primary ? 'text-paper' : 'text-brand-700')} data-testid="split-earn-action">
        {card.action}
        <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
      </span>
    </Link>
  )
}

/**
 * SP-PRODUCT-005 (Staging build only): the revised My Split from one of the three sample examples, under the
 * persistent preview banner. The same parts as the live page (hero, promise, Earn more points, Your Clique, the
 * rules), drawn as the revised engine would draw them; the reaction split is left out while it is pending.
 */
function SplitSamplePreview({ example, footer }: { example: SplitExampleKey; footer: ReactNode }) {
  if (!STAGING_PREVIEW_BUILD) return null
  const x = splitExample(example)
  const goal = journeyGoal({ p: null, balance: x.balance, counted: x.balance, livePoints: true, consolidated: false, levels: null, qualification: x.qualification })
  const rows = x.connections.relationships
  const cards = earnMoreCards({
    engine: 'revised',
    paused: false,
    cliqueSize: rows.length,
    revised: { ...revisedValues(x.connections), next: closestNext(rows) },
  })
  return (
    <>
      <SplitHeader />
      <div className="grid gap-3" data-testid="split-journey" data-live-points="preview" data-revised="preview" data-example={example}>
        <SplitPreviewBanner current={example} />
        <JourneyHero goal={goal} balance={x.balance} levels={null} today={x.today} pending={0} paused={false} activeDays={x.qualification.activeDays} />
        <MemberPromise />
        <EarnMore cards={cards} paused={false} livePoints inForce />
        <ConnectionsSection data={x.connections} inForce />
        <div className="divide-y divide-hairline overflow-hidden rounded-[18px] border border-hairline bg-card" data-testid="split-journey-more">
          <Fold id="how-points-work" title="How points work" testId="split-journey-how">
            <RevisedRules data={x.connections} reactions={false} />
          </Fold>
        </div>
        {footer}
      </div>
    </>
  )
}

/** What earns nothing; while active points count (active_points), comments aren't among it. */
const nothingLine = (line: string, active: boolean) => (active ? withoutComments(line) : line)

/** With live_points on, the rules in force in brief (the earning rules read today's engine, so they are not shown). */
function LiveRules() {
  const active = useConnection()?.active?.earning === true
  return (
    <ul className="m-0 grid list-disc gap-1.5 pl-[18px] text-meta leading-normal text-ink-700" data-testid="split-live-rules">
      <li>
        Each qualified view of a new post from a creator in your Clique earns {LIVE_PROGRESSION[0]} CP. Keep coming back week after week and it rises to{' '}
        {LIVE_PROGRESSION.slice(1, -1).join(', ')} and {LIVE_PROGRESSION[LIVE_PROGRESSION.length - 1]} CP.
      </li>
      <li>As a creator, you earn when members give your new posts qualified views.</li>
      <li>A reaction shares eligible creator points 50/50 between the reaction’s creator and the original creator.</li>
      <li>A friend you invite earns you {LIVE_REFERRAL_POINTS} CP once, when they qualify.</li>
      <li>{nothingLine('Likes, comments, saves, reposts, passive scrolling and previews earn nothing.', active)}</li>
      <li>Points are part of the pilot: they have no cash value and can’t be redeemed.</li>
    </ul>
  )
}

// ---------------------------------------------------------------------------
// Where the points came from, and achievements: optional reads that show nothing until the server has them.

/**
 * One read of an optional method on mount: undefined until it answers, null when it is absent (an older server or
 * member Production), answers null or fails.
 */
function useOptionalRead<K extends 'myPointsBySource' | 'myAchievements' | 'myQualification'>(key: K): Awaited<ReturnType<NonNullable<AppApi[K]>>> | null | undefined {
  const api = useAppApi()
  const [value, setValue] = useState<Awaited<ReturnType<NonNullable<AppApi[K]>>> | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    const read = api[key] as (() => Promise<Awaited<ReturnType<NonNullable<AppApi[K]>>>>) | undefined
    if (typeof read !== 'function') {
      setValue(null)
      return
    }
    Promise.resolve()
      .then(() => read.call(api))
      .then(
        (v) => live && setValue(v ?? null),
        () => live && setValue(null),
      )
    return () => {
      live = false
    }
  }, [api, key])
  return value
}

const SIDE_TONE: Record<PointsSourceSide, string> = { audience: 'bg-brand-600', creator: 'bg-sp-secondary-text', other: 'bg-ink-300' }

function SourcesSection({ livePoints, inForce }: { livePoints: boolean; inForce: boolean }) {
  const data: PointsBySource | null | undefined = useOptionalRead('myPointsBySource')
  if (!data || data.total <= 0) return null
  const o = { livePoints, inForce }
  const labels = sideLabels(o)
  const sides = (['audience', 'creator', 'other'] as const).filter((s) => data[s] > 0)
  return (
    <section aria-labelledby="split-sources-title" className="grid gap-2.5 rounded-[18px] border border-hairline bg-card p-3.5" data-testid="split-journey-sources">
      <h2 id="split-sources-title" className="font-display text-base font-extrabold leading-snug tracking-[-0.01em] text-ink-900">
        Where your points came from
      </h2>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-ink-100" aria-hidden="true">
        {sides.map((s) => (
          <span key={s} className={SIDE_TONE[s]} style={{ width: `${(data[s] / data.total) * 100}%` }} />
        ))}
      </div>
      <dl className="m-0 flex flex-wrap gap-x-4 gap-y-1 text-meta" data-testid="split-sources-sides">
        {sides.map((s) => (
          <div key={s} className="flex items-center gap-1.5" data-side={s}>
            <span aria-hidden="true" className={clsx('size-2.5 rounded-full', SIDE_TONE[s])} />
            <dt className="text-ink-600">{labels[s]}</dt>
            <dd className="m-0 font-semibold tabular-nums text-ink-900">{fmtPoints(data[s])} CP</dd>
          </div>
        ))}
      </dl>
      <ul className="m-0 grid list-none gap-1 p-0" data-testid="split-sources-list">
        {data.sources.map((x) => (
          <li key={`${x.side}:${x.key}`} className="flex items-center justify-between gap-3 text-meta" data-source={x.key} data-side={x.side}>
            <span className="min-w-0 text-ink-700">{sourceLabel(x.key, x.label, o)}</span>
            <span className="shrink-0 font-semibold tabular-nums text-ink-900">{fmtPoints(x.points)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

// ---------------------------------------------------------------------------
// SP-PRODUCT-005I revised: the member promise and "Your connections" (the My Split relationship display).

/** The founder's member promise, word for word. Only while the revised engine is in force. */
function MemberPromise() {
  return (
    <section aria-label="The Splitpost promise" className="rounded-[18px] bg-sp-secondary-tint px-3.5 py-3" data-testid="split-promise">
      <p className="m-0 font-display text-body font-bold leading-snug text-ink-900">{MEMBER_PROMISE}</p>
    </section>
  )
}

/** The relationship whose next tier is closest (the next step suggests it). Null when every one is at the top. */
export function closestNext(rows: MyConnection[]): { name: string; monthsToNext: number; multiplier: number } | null {
  const best = rows.filter((r) => r.next && r.next.monthsToNext > 0).sort((a, b) => a.next!.monthsToNext - b.next!.monthsToNext)[0]
  return best ? { name: best.name, monthsToNext: best.next!.monthsToNext, multiplier: best.next!.multiplier } : null
}

const SHOWN_CONNECTIONS = 5
const months = (n: number) => `${fmt(n)} active ${n === 1 ? 'month' : 'months'}`

function ConnectionsSection({ data, inForce }: { data: MyConnections; inForce: boolean }) {
  const [all, setAll] = useState(false)
  const rows = data.relationships
  const shown = all ? rows : rows.slice(0, SHOWN_CONNECTIONS)
  return (
    <section
      id="connections"
      aria-labelledby="split-connections-title"
      className="grid scroll-mt-20 gap-2.5 rounded-[18px] border border-hairline bg-card p-3.5"
      data-testid="split-connections"
      data-in-force={inForce ? 'true' : 'false'}
    >
      <div className="grid gap-0.5">
        <h2 id="split-connections-title" className="font-display text-base font-extrabold leading-snug tracking-[-0.01em] text-ink-900">
          Your Clique
        </h2>
        <p className="m-0 text-meta text-ink-600" data-testid="split-connections-sub">
          {inForce ? 'The deeper your connection with a creator, the more each qualified engagement earns.' : 'Connection multipliers aren’t in effect yet.'}
        </p>
      </div>
      {rows.length === 0 ? (
        <Link to="/app/clique" className="flex min-h-12 items-center justify-between gap-3 rounded-[14px] bg-ink-50 px-3 text-meta font-semibold text-ink-900" data-testid="split-connections-empty">
          <span className="min-w-0">Add creators to your Clique to start building connections.</span>
          <ChevronRight className="size-4 shrink-0 text-ink-400" aria-hidden="true" />
        </Link>
      ) : (
        <ul className="m-0 grid list-none gap-0 divide-y divide-hairline p-0" data-testid="split-connections-list">
          {shown.map((r) => (
            <ConnectionRow key={r.creatorId} r={r} tier={tierName(r.tier, data.tiers)} inForce={inForce} activeDayMinimum={data.activeDayMinimum} />
          ))}
        </ul>
      )}
      {rows.length > SHOWN_CONNECTIONS && (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          className="min-h-11 justify-self-start rounded-full px-1 text-meta font-semibold text-brand-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
          aria-expanded={all}
          data-testid="split-connections-more"
        >
          {all ? 'Show fewer' : `Show all ${fmt(rows.length)}`}
        </button>
      )}
    </section>
  )
}

function ConnectionRow({ r, tier, inForce, activeDayMinimum }: { r: MyConnection; tier: string; inForce: boolean; activeDayMinimum: number }) {
  // app_my_connections' days_needed is the days still needed this period (20270130000000: the minimum less the days
  // so far), so the period's total is the active-day minimum.
  const have = Math.max(0, r.period.activeDays)
  const need = Math.max(0, activeDayMinimum > 0 ? activeDayMinimum : have + r.period.daysNeeded)
  const met = need > 0 && (have >= need || (r.period.daysNeeded === 0 && have > 0))
  const tierLine = `${tier} · ${months(r.activeMonths)}`
  const to = profilePath({ username: r.username })
  return (
    <li className="grid gap-1.5 py-2.5 first:pt-0 last:pb-0" data-testid="split-connection" data-creator={r.creatorId} data-tier={r.tier}>
      <div className="flex min-w-0 items-center gap-2.5">
        <PictureAvatar id={r.creatorId} name={r.name} size={40} />
        <span className="grid min-w-0 flex-1">
          <span className="truncate text-body font-semibold text-ink-900" data-testid="split-connection-name">
            {r.name}
          </span>
          <span className="text-meta text-ink-600" data-testid="split-connection-tier">
            {tierLine}
          </span>
        </span>
        {inForce && (
          <span className="shrink-0 rounded-full bg-sp-secondary-tint px-2.5 py-1 text-caption font-bold tabular-nums text-sp-secondary-text" data-testid="split-connection-multiplier">
            {fmtMultiplier(r.multiplier)}
            <span className="sr-only"> multiplier</span>
          </span>
        )}
      </div>
      {inForce && (
        <p className="m-0 text-meta text-ink-700" data-testid="split-connection-earn">
          Earn {fmtPoints(r.earnPerEngagement)} CP per qualified engagement.
        </p>
      )}
      {need > 0 && (
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1" data-testid="split-connection-period">
          <span
            role="progressbar"
            aria-label={`Active days this period with ${r.name}`}
            aria-valuemin={0}
            aria-valuemax={need}
            aria-valuenow={Math.min(have, need)}
            aria-valuetext={`${fmt(Math.min(have, need))} of ${fmt(need)} active days`}
            className="flex shrink-0 gap-1"
          >
            {Array.from({ length: Math.min(need, 7) }, (_, i) => (
              <span key={i} className={clsx('h-1.5 w-5 rounded-full', i < Math.round((Math.min(have, need) / need) * Math.min(need, 7)) ? 'bg-brand-600' : 'bg-ink-100')} />
            ))}
          </span>
          <span className="min-w-0 text-caption text-ink-600" data-testid="split-connection-period-text">
            {met ? 'This month counts toward your connection.' : `${fmt(have)} of ${fmt(need)} active days this month`}
          </span>
        </div>
      )}
      {/* The next achievable milestone, and the way to their posts. */}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="m-0 min-w-0 text-caption font-semibold text-ink-700" data-testid="split-connection-next">
          {cliqueMilestone(r.next, inForce)}
        </p>
        {to && (
          <Link
            to={to}
            className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full text-meta font-semibold text-brand-700 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
            data-testid="split-connection-go"
          >
            See {firstOf(r.name)}’s posts
            <ChevronRight className="size-4" aria-hidden="true" />
          </Link>
        )}
      </div>
    </li>
  )
}

/** The relationship's tier name from the server's tiers ("Loyal"), else the adopted default name for that tier. */
function tierName(tier: number, tiers: MyConnections['tiers']): string {
  return tiers.find((t) => t.tier === tier)?.name ?? revisedValues(null).tiers[tier - 1]?.name ?? 'Connection'
}

/** With the revised engine in force: the rules in brief, from the server's own figures. */
function RevisedRules({ data, reactions = true }: { data: MyConnections; reactions?: boolean }) {
  const active = useConnection()?.active?.earning === true
  const v = revisedValues(data)
  const top = v.tiers[v.tiers.length - 1]
  return (
    <ul className="m-0 grid list-disc gap-1.5 pl-[18px] text-meta leading-normal text-ink-700" data-testid="split-revised-rules">
      <li>
        Each qualified engagement with a new post from a creator in your Clique earns you {fmt(v.basePoints)} CP. The creator earns {fmt(v.basePoints)} CP too.
      </li>
      <li>
        Your connection with each creator multiplies both: {multiplierList(v.tiers)}, reaching {fmtMultiplier(top.multiplier)} from {fmt(top.startMonths)} active months.
      </li>
      <li>
        A month is active when you engage with that creator’s posts on at least {fmt(v.activeDays)} different days in {fmt(v.periodDays)} days. Quiet months pause your progress and never take it away.
      </li>
      {reactions && <li>A reaction shares the creator side 50/50 between the reaction’s creator and the original creator.</li>}
      <li>A friend you invite earns you {LIVE_REFERRAL_POINTS} CP once, when they qualify.</li>
      <li>{nothingLine('Likes, saves, reposts, comments, scrolling, autoplay, previews and repeat engagement with the same post earn nothing.', active)}</li>
      <li>Points are part of the pilot: they have no cash value and can’t be redeemed.</li>
    </ul>
  )
}

const day = new Intl.DateTimeFormat('en-CA', { month: 'short', day: 'numeric' })

function AchievementsSection() {
  const data: MyMilestone[] | null | undefined = useOptionalRead('myAchievements')
  if (!data || data.length === 0) return null
  const achieved = data.filter((m) => m.achievedAt).slice(0, 3)
  const ahead = data.find((m) => !m.achievedAt) ?? null
  return (
    <section aria-labelledby="split-achievements-title" className="grid gap-2.5 rounded-[18px] border border-hairline bg-card p-3.5" data-testid="split-journey-achievements">
      <h2 id="split-achievements-title" className="font-display text-base font-extrabold leading-snug tracking-[-0.01em] text-ink-900">
        Achievements
      </h2>
      <ul className="m-0 grid list-none gap-2 p-0">
        {achieved.map((m) => (
          <li key={m.key} className="flex items-center gap-2.5 text-meta" data-testid="split-achievement" data-reached="true">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-spark-100 text-spark-700" aria-hidden="true">
              <Award className="size-4" />
            </span>
            <span className="min-w-0 flex-1 font-semibold text-ink-900">{m.title}</span>
            <span className="text-caption text-ink-500">{day.format(new Date(m.achievedAt!))}</span>
          </li>
        ))}
        {ahead && (
          <li className="flex items-center gap-2.5 text-meta" data-testid="split-achievement" data-reached="false">
            <span className="grid size-7 shrink-0 place-items-center rounded-full border border-dashed border-ink-300 text-ink-400" aria-hidden="true">
              <Award className="size-4" />
            </span>
            <span className="min-w-0 flex-1 text-ink-700">
              Next: {ahead.title}
              {ahead.points !== null && <span className="text-ink-500"> · {fmt(ahead.points)} CP</span>}
            </span>
          </li>
        )}
      </ul>
    </section>
  )
}

/** A folded section; a link to its id opens it. */
function Fold({ id, title, testId, children }: { id: string; title: string; testId: string; children: ReactNode }) {
  const titleId = useId()
  return (
    <details id={`${id}-fold`} className="group" data-testid={testId}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-3.5 text-body font-semibold text-ink-900 hover:bg-ink-50">
        <span id={titleId}>{title}</span>
        <ChevronRight className="size-4 text-ink-400 transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden="true" />
      </summary>
      <section id={id} aria-labelledby={titleId} className="scroll-mt-20 px-3.5 pb-3.5">
        {children}
      </section>
    </details>
  )
}
