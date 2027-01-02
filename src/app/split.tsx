import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Check, ChevronDown, ChevronRight, Copy, Share2 } from 'lucide-react'
import { Card, PageHeader, buttonClass } from '../components/ui'
import { MySplitIcon } from '../components/MySplitIcon'
import { Message } from '../public/auth/AuthUi'
import { AppApiError, messageFor, type Audience, type Features, type ConnectionProgress, type MyPoints, type ReferralReview, type RewardsOverview } from './api'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { useFeedbackAccess } from './feedback'
import { MyFeedbackEntry, RecognitionNote, useFeedbackSwitches, useMyFeedbackRecognition } from './quickFeedback'
import { useAppApi } from './AppApiContext'
import { MySplitIntro } from './onboarding'
import { ENTITLEMENT, EarningsRow, EntitlementTag, INDEPENDENCE, NEXT_ACTION, REVIEW_RULE, StatusPill, goalText, journeyAchievements, journeyNotices, statusLine } from './progression'
import { ConnectionJourneySection, ReferralStages, fmt, qualifyingScore, useConnection } from './connection'
import { SUPPORTER_RETIRED_LINE, ActivityHistory, EligibilityPanel, LoyaltyActivity, LoyaltyHero, LoyaltyHowItWorks, GoalsEligibilityPanel, GoalsRewardsPanel, HeroSkeleton, PointsHero, PointsHeroBasic, PotentialSupportPanel, SourcesPanel, UnifiedRewardsPanel, usePointsHistory } from './splitNarrative'
import { BoostButton } from './boost'
import { ChampionsEntry, ChampionsStandalone, useChampionsOn } from './champions'
import { PilotSplitEntry } from './pilotSplit'
import { ReferralVisibilityCard } from './education'
import { MONTH_CUTOFF_LINE } from './loyaltyCopy'
import { PendingNote } from './points'
import { rankedNext, remainingText, useSharedProgress, whyItMatters, type Enabled } from './journey'
import { HowToEarn, useEarningRules } from './earningRules'
import { useFeatures, useFeaturesState } from './onboarding'
import { SplitJourneyPage } from './splitJourney'
import { CreatorBreakdownPanel } from './splitByCreator'
import { useDesignV2On, useDesignV3On } from './designV2'
import { ClassicSplitSnapshot } from './splitSnapshot'
import { GuideEntry, SplitFirstUseTip } from './guideV2'
import { LivePointsCard } from './v8/livePoints'
import { YourPath } from './v8/creatorPath'

/**
 * My Split (SP-UX-001 UX-12, simplified in r2). The page answers four
 * questions, in order, and keeps the detail one tap away:
 *   1. Points earned: the Connection Score, today and this month (no seam
 *      graphic, no dollar figure; a help button says the score is cumulative);
 *   2. How close to qualifying: the score against the server's target, the
 *      qualification state and the progression level;
 *   3. What you've earned: Actual, Simulated and Settled kept apart, every
 *      dollar figure labelled Simulated, no value per point;
 *   4. What you can do to earn more: Boost your score (/app/boost).
 * Then the recent contribution activity, and "More about My Split": where
 * points came from, the Connection Journey, the detailed
 * simulated earnings, referrals and How My Split works, each expandable. The
 * pilot disclosure stays on the page. Both economy settings work: with the
 * one-currency economy off, the goal-based eligibility and earnings show.
 * Every value is the server's; no value per point and no conversion rate.
 */
export function MySplitPage() {
  // SP-PRODUCT-005 005D: the journey while split_journey is on. Until the switches are known, and whenever it is off,
  // exactly today's My Split.
  const features = useFeaturesState()
  const v3 = useDesignV3On()
  const page = features?.splitJourney === true ? <JourneySplitPage features={features} /> : <ClassicSplitPage />
  // v8.2 (design_v3; founder, Dec 25): Community Champions as a view of My Split of its own, "Your points" | "Champions"
  // at the top, only while community_champions is on and the board read exists. Off, or without the read: no tabs.
  const champions = useChampionsOn() === true
  // Premium redesign (design_v3), PR B follow-up: every section below the ring takes the redesign's tokens
  // (designV3.css, .sp3-split-page: display contents, so nothing moves). Off: exactly today's page. The Champions board
  // sits outside .sp3-split-page (whose restyling is for My Split's own sections).
  return v3 ? (
    <SplitViews champions={champions} path={features?.creatorPath === true}>
      <LivePointsCard />
      <div className="sp3-split-page" data-testid="split-v3">
        {page}
      </div>
    </SplitViews>
  ) : (
    page
  )
}

type SplitView = 'path' | 'points' | 'champions'
const SPLIT_VIEWS: Array<[SplitView, string]> = [
  ['path', 'Your path'],
  ['points', 'Your points'],
  ['champions', 'Champions'],
]

/**
 * v8.2: My Split's two views as the v8 segmented control (WAI-ARIA tabs: arrow keys move between them). The view lives
 * in the address (?view=champions), so Back, a reload and a shared link keep it. The points view stays mounted while
 * hidden, so coming back to it loses nothing, and the tree is the same with or without the views (only the tablist and
 * the board come and go), so the page never remounts when the switches arrive. Your path (creator_path) comes first and
 * opens first; a link to a section of Your points (#…) still lands there.
 */
function SplitViews({ champions, path, children }: { champions: boolean; path: boolean; children: ReactNode }) {
  const [params, setParams] = useSearchParams()
  const { hash } = useLocation()
  const views = SPLIT_VIEWS.filter(([id]) => (id === 'path' ? path : id === 'champions' ? champions : true))
  const tabs = views.length > 1
  const asked = params.get('view')
  const first: SplitView = path && !hash && !params.has('face') && !params.has('preview') ? 'path' : 'points'
  const view: SplitView = views.find(([id]) => id === asked)?.[0] ?? first
  const choose = (v: SplitView) => {
    if (v === view) return
    const next = new URLSearchParams(params)
    if (v === views[0][0]) next.delete('view')
    else next.set('view', v)
    setParams(next)
  }
  return (
    <>
      {tabs && (
        <div role="tablist" aria-label="My Split" className="v8-seg sp3-split-views" data-testid="split-views">
          {views.map(([id, label], i) => (
            <button
              key={id}
              id={`split-view-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={view === id}
              aria-controls={`split-view-${id}`}
              tabIndex={view === id ? 0 : -1}
              onClick={() => choose(id)}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
                e.preventDefault()
                const other = views[(i + (e.key === 'ArrowRight' ? 1 : views.length - 1)) % views.length][0]
                choose(other)
                document.getElementById(`split-view-tab-${other}`)?.focus()
              }}
              data-testid={`split-view-tab-${id}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {view === 'path' && (
        <div id="split-view-path" role="tabpanel" aria-labelledby="split-view-tab-path" className="sp3-split-view" data-testid="split-view-path">
          <YourPath onPoints={() => choose('points')} />
        </div>
      )}
      <div
        id="split-view-points"
        role={tabs ? 'tabpanel' : undefined}
        aria-labelledby={tabs ? 'split-view-tab-points' : undefined}
        hidden={view !== 'points'}
        className="sp3-split-view"
        data-testid="split-view-points"
      >
        {children}
      </div>
      {view === 'champions' && (
        <div id="split-view-champions" role="tabpanel" aria-labelledby="split-view-tab-champions" className="sp3-split-view" data-testid="split-view-champions">
          <ChampionsStandalone />
        </div>
      )}
    </>
  )
}

/** SP-PRODUCT-005 005D: the My Split journey (splitJourney.tsx), with today's referral and footer pieces. */
function JourneySplitPage({ features }: { features: Features }) {
  const points = useMyPoints()
  const history = usePointsHistory()
  return (
    <SplitJourneyPage
      features={features}
      points={points}
      history={history}
      referrals={
        <div className="space-y-3" data-testid="split-referrals-section">
          <ReferralStages />
          <ReferralVisibilityCard />
          <div id="invite" className="scroll-mt-20">
            <Opportunities />
          </div>
        </div>
      }
      footer={
        <>
          <MyFeedbackEntry />
          <PilotSplitEntry />
          <Disclosure />
          <FounderReviewLink />
        </>
      }
    />
  )
}

function ClassicSplitPage() {
  const points = useMyPoints()
  const progress = useSharedProgress()
  const connection = useConnection()
  const history = usePointsHistory()
  const creator = useCreatorShare()
  const audience = useSupportIntentions()
  const { hash, search } = useLocation()
  // Old links to the former faces and sections land on the nearest section now.
  const legacy = new URLSearchParams(search).get('face')
  const raw = hash.replace('#', '') || (legacy === 'goals' ? 'goals' : legacy === 'activity' ? 'activity' : '')
  const target = raw === 'goals' || raw === 'next' ? (connection?.progress ? 'connection' : 'split') : raw
  // The one-currency economy (SP-GAM-003) decides which panels show, so wait for it too.
  const ready = progress !== undefined && (connection === null || connection.progress !== undefined)
  const p = connection?.progress ?? null
  const unified = p?.unifiedEconomy ? p : null
  const loyalty = connection?.loyalty ?? null
  const legacyRetired = connection?.legacyRetired === true
  // Consolidated (Dec 5): one cumulative figure, supporter qualification retired (creators unchanged).
  const consolidated = connection?.rewardsConsolidated === true
  // The 2,500 point route is a supporter qualification: retired with it (its code stays, inactive).
  const qualifyByScore = unified && !consolidated ? unified : null
  useEffect(() => {
    if (!ready || !target) return
    const el = document.getElementById(target)
    // A section inside "More about My Split" opens first, so the link lands on it.
    const fold = el?.closest('details')
    if (fold && !fold.open) fold.open = true
    el?.scrollIntoView?.({ block: 'start' })
  }, [ready, target])
  const enabled = progress?.enabled ? progress : null
  const creatorCents = creator && creator.length > 0 ? creator.reduce((n, m) => n + m.creatorCents, 0) : null
  // SP-PRODUCT-003 v3.1 Package A: the three tabs while my_split_tabs is on; otherwise exactly as before.
  const tabsOn = useFeatures().mySplitTabs === true
  // SP-PRODUCT-004 (Dec 15): the per creator breakdown, design_v2 only.
  const v2 = useDesignV2On()
  const earningRules = useEarningRules(tabsOn)
  // One source for the referral value on screen: the connection schedule, which every referral display already
  // reads (the award's 10 once rewards are consolidated, the legacy rule's value before the handover). How to Earn
  // takes it from there too, so it can never disagree with the referral card or the award in either state.
  const scheduledReferral = connection?.schedule?.find((x) => x.action === 'qualified_referral')?.general ?? null
  const rules = earningRules && scheduledReferral !== null ? { ...earningRules, referralPoints: scheduledReferral } : earningRules
  if (tabsOn) {
    const hero = loyalty ? (
      <LoyaltyHero account={loyalty} paused={connection?.paused === true} />
    ) : p ? (
      <PointsHero p={p} paused={connection?.paused === true} consolidated={consolidated} />
    ) : points ? (
      <PointsHeroBasic points={points} />
    ) : null
    return (
      <>
        <div className="grid gap-1 pb-1.5">
          <h1 className="font-display text-title-lg font-extrabold leading-[1.05] tracking-[-0.01em] text-ink-900">My Split</h1>
          <p className="text-sm text-ink-500" data-testid="split-subtitle">
            Your Connection Points, how to earn them, and where they came from.
          </p>
        </div>
        {/* SP-PRODUCT-005E (guide_v2): the guide's entry with the next step, and My Split explained once. Nothing while off. */}
        <SplitFirstUseTip />
        <GuideEntry />
        {/* SP-PRODUCT-007G (Porcelain, design_v2): the snapshot at the top; the header shows the balance. */}
        {v2 && ready && <ClassicSplitSnapshot historyRows={history.rows} historyHref="#history" />}
        {!ready ? (
          <HeroSkeleton />
        ) : (
          <SplitTabs
            target={target}
            overview={
              <div className="grid gap-3" data-testid="split-tab-overview">
                <div className="mt-1">{hero}</div>
                {!loyalty && <PendingNote />}
                <div id="split" className="scroll-mt-20" data-testid="split-qualify">
                  {qualifyByScore ? (
                    <EligibilityPanel p={qualifyByScore} line={qualificationLine(qualifyByScore)} />
                  ) : (
                    <GoalsEligibilityPanel p={p} progress={enabled} consolidated={consolidated} />
                  )}
                </div>
                <div id="earned" className="scroll-mt-20" data-testid="split-earned">
                  {qualifyByScore ? (
                    <UnifiedRewardsPanel p={qualifyByScore} creatorCents={creatorCents} />
                  ) : (
                    <GoalsRewardsPanel
                      progress={enabled}
                      points={points}
                      creatorCents={creatorCents}
                      consolidated={consolidated}
                      supporterCents={loyalty?.simulatedEarningsCents ?? null}
                    />
                  )}
                  <div className="mt-2">
                    <PotentialSupportPanel audience={audience} />
                  </div>
                </div>
                <section aria-labelledby="boost-title" className="grid gap-2 rounded-[18px] bg-sp-secondary-tint p-3.5" data-testid="split-boost" data-tour="boost">
                  <h2 id="boost-title" className="font-display text-base font-extrabold leading-snug tracking-[-0.01em] text-ink-900">
                    Earn more Connection Points
                  </h2>
                  <BoostButton className="w-full" />
                </section>
                <MyFeedbackEntry />
                <ChampionsEntry />
                <PilotSplitEntry />
              </div>
            }
            earn={
              <div className="grid gap-3" data-testid="split-tab-earn">
                <HowToEarn rules={rules} />
                <section id="referrals" aria-labelledby="referrals-title" className="scroll-mt-20 space-y-3" data-testid="split-referrals-section">
                  <SectionTitle id="referrals-title">Your referrals</SectionTitle>
                  <ReferralStages />
                  <ReferralVisibilityCard />
                  <div id="invite" className="scroll-mt-20">
                    <Opportunities />
                  </div>
                </section>
                {(!qualifyByScore || (creator && creator.length > 0)) && (
                  <section id="earnings" aria-labelledby="earnings-title" className="scroll-mt-20 space-y-4" data-testid="split-earnings-detail">
                    <SectionTitle id="earnings-title">Your simulated earnings</SectionTitle>
                    {!qualifyByScore && enabled && <EligibilityStatus progress={enabled} estimatedCents={points?.simulatedValueCents} consolidated={consolidated} />}
                    <CreatorShare months={creator} />
                  </section>
                )}
              </div>
            }
            history={
              <div className="grid gap-3" data-testid="split-tab-history">
                <section id="activity" aria-labelledby="activity-history" className="scroll-mt-20" data-testid="split-activity-section">
                  <SectionTitle id="activity-history">Recent activity</SectionTitle>
                  <div className="pb-2 pt-1">{loyalty ? <LoyaltyActivity entries={loyalty.activity} /> : <ActivityHistory history={history} />}</div>
                </section>
                <section id="sources" aria-labelledby="sources-title" className="scroll-mt-20" data-testid="split-sources-section">
                  <SectionTitle id="sources-title">Where your points came from</SectionTitle>
                  <SourcesPanel rows={history.rows} />
                  {v2 && (
                    <div className="mt-3">
                      <CreatorBreakdownPanel rows={history.rows} />
                    </div>
                  )}
                </section>
              </div>
            }
          />
        )}
        <div className="mt-3 grid gap-3">
          <Disclosure />
          <FounderReviewLink />
        </div>
      </>
    )
  }
  return (
    <>
      {/* The preview's .view-head: the 26px title and a 14px line. */}
      <div className="grid gap-1 pb-1.5">
        <h1 className="font-display text-title-lg font-extrabold leading-[1.05] tracking-[-0.01em] text-ink-900">My Split</h1>
        <p className="text-sm text-ink-500" data-testid="split-subtitle">
          {consolidated
            ? "Your Connection Points, what's counting toward this month's simulated pool, and your simulated earnings."
            : "Your points, how close you are to qualifying, and what you've earned."}
        </p>
      </div>
      {/* SP-PRODUCT-005E (guide_v2): as above. */}
      <SplitFirstUseTip />
      <GuideEntry />
      {/* SP-PRODUCT-007G (Porcelain, design_v2): the snapshot at the top; the header shows the balance. */}
      {v2 && ready && <ClassicSplitSnapshot historyRows={history.rows} historyHref="#activity" />}
      {!ready ? (
        <HeroSkeleton />
      ) : (
        <div data-testid={enabled ? 'split-progression' : 'split-basic'} className="grid gap-3">
          {/* 1. Points earned. */}
          <div className="mt-1">
            {/* L3: with clique_loyalty on, the one Connection Points balance (10a); otherwise as before. */}
            {loyalty ? (
              <LoyaltyHero account={loyalty} paused={connection?.paused === true} />
            ) : p ? (
              <PointsHero p={p} paused={connection?.paused === true} consolidated={consolidated} />
            ) : points ? (
              <PointsHeroBasic points={points} />
            ) : null}
          </div>
          {/* UX-41: points recorded but not counted yet, apart from the score (with loyalty on: in the hero). */}
          {!loyalty && <PendingNote />}
          {/* L4: after the handover (or with loyalty on), the lead, R11's three instructions and what counts, where 10a shows them. */}
          {(legacyRetired || loyalty !== null) && <LoyaltyHowItWorks />}
          <div className="grid gap-3" data-testid={qualifyByScore ? 'split-unified' : 'split-goals'}>
            {/* 2. How close to qualifying (#split keeps the old links to the panels working). */}
            <div id="split" className="scroll-mt-20" data-testid="split-qualify">
              {qualifyByScore ? (
                <EligibilityPanel p={qualifyByScore} line={qualificationLine(qualifyByScore)} />
              ) : (
                <GoalsEligibilityPanel p={p} progress={enabled} consolidated={consolidated} />
              )}
            </div>
            {/* 3. What you've earned. */}
            <div id="earned" className="scroll-mt-20" data-testid="split-earned">
              {qualifyByScore ? (
                <UnifiedRewardsPanel p={qualifyByScore} creatorCents={creatorCents} />
              ) : (
                <GoalsRewardsPanel
                  progress={enabled}
                  points={points}
                  creatorCents={creatorCents}
                  consolidated={consolidated}
                  supporterCents={loyalty?.simulatedEarningsCents ?? null}
                />
              )}
              {/* Decision 5: non-binding support intentions, apart from income and earnings, collapsed. */}
              <div className="mt-2">
                <PotentialSupportPanel audience={audience} />
              </div>
            </div>
          </div>
          {/* 4. What you can do to earn more. */}
          <section aria-labelledby="boost-title" className="grid gap-2 rounded-[18px] bg-sp-secondary-tint p-3.5" data-testid="split-boost" data-tour="boost">
            <h2 id="boost-title" className="font-display text-base font-extrabold leading-snug tracking-[-0.01em] text-ink-900">
              Earn more Connection Points
            </h2>
            <BoostButton className="w-full" />
          </section>
          <section id="activity" aria-labelledby="activity-history" className="scroll-mt-20 pt-2" data-testid="split-activity-section">
            <SectionTitle id="activity-history">Recent activity</SectionTitle>
            <div className="pb-2 pt-1">
              {loyalty ? <LoyaltyActivity entries={loyalty.activity} /> : <ActivityHistory history={history} />}
            </div>
          </section>
          <section aria-labelledby="split-more-title" className="grid gap-2" data-testid="split-more">
            <SectionTitle id="split-more-title">More about My Split</SectionTitle>
            <div className="divide-y divide-hairline overflow-hidden rounded-[18px] border border-hairline bg-card">
              <More id="sources" title="Where your points came from" testId="split-more-sources">
                <SourcesPanel rows={history.rows} />
                {v2 && (
                  <div className="mt-3">
                    <CreatorBreakdownPanel rows={history.rows} />
                  </div>
                )}
              </More>
              {connection?.boost ? (
                <More id="journey-more" title="Boost status" testId="split-more-boost">
                  <ConnectionJourneySection />
                </More>
              ) : (
                // Consolidated: the six levels are gone (founder, Dec 5); before that, exactly as today.
                !consolidated &&
                p &&
                p.levels.length > 0 && (
                  <More id="journey-more" title="Levels" testId="split-more-journey">
                    <ConnectionJourneySection />
                  </More>
                )
              )}
              {(!qualifyByScore || (creator && creator.length > 0)) && (
                <More id="earnings-more" title="Your simulated earnings in detail" testId="split-more-earnings">
                  <section id="earnings" aria-labelledby="earnings-title" className="scroll-mt-20 space-y-4" data-testid="split-earnings-detail">
                    <SectionTitle id="earnings-title">Your simulated earnings</SectionTitle>
                    {!qualifyByScore && (
                      <>
                        {!consolidated && (
                          <section id="points" aria-label="Connection Points" className="scroll-mt-20" data-testid="split-points-section">
                            <PointsSummary points={points} />
                          </section>
                        )}
                        {enabled && <EligibilityStatus progress={enabled} estimatedCents={points?.simulatedValueCents} consolidated={consolidated} />}
                      </>
                    )}
                    <CreatorShare months={creator} />
                  </section>
                </More>
              )}
              <More id="referrals-more" title="Referrals" testId="split-more-referrals">
                <section id="referrals" aria-labelledby="referrals-title" className="scroll-mt-20 space-y-3" data-testid="split-referrals-section">
                  <SectionTitle id="referrals-title">Referrals</SectionTitle>
                  <ReferralStages />
                  {/* SP-ACT-001 R2.9: who joined through my link and places left today (nothing before 20270123000000). */}
                  <ReferralVisibilityCard />
                  <div id="invite" className="scroll-mt-20">
                    <Opportunities />
                  </div>
                </section>
              </More>
              <More id="how-more" title="How My Split works" testId="split-more-how">
                <HowMySplitWorks
                  rulesFromSchedule={!!connection?.schedule}
                  legacyRetired={connection?.legacyRetired === true}
                  target={qualifyByScore ? qualifyByScore.qualificationTarget : null}
                  consolidated={consolidated}
                />
              </More>
            </div>
          </section>
          {/* SP-UX-002 v1.3 (ux13_feedback): the member's own feedback; nothing while the switch is off. */}
          <MyFeedbackEntry />
          {/* SP-UX-002 v1.3 S7 (m06): the Community Champions entry, below the rest of My Split, while community_champions is on. */}
          <ChampionsEntry />
          {/* SP-PRODUCT-003 v3.1 Package F: the Pilot preview, while pilot_split is on. */}
          <PilotSplitEntry />
          <Disclosure />
          <FounderReviewLink />
        </div>
      )}
    </>
  )
}

type SplitTab = 'overview' | 'earn' | 'history'
const SPLIT_TABS: Array<{ key: SplitTab; label: string }> = [
  { key: 'overview', label: 'Overview' },
  { key: 'earn', label: 'How to Earn' },
  { key: 'history', label: 'History' },
]
/** Which tab an old section link (#activity, #referrals, ...) belongs to. */
export function tabForSection(section: string): SplitTab {
  if (['activity', 'activity-history', 'sources', 'history'].includes(section)) return 'history'
  if (['earn', 'referrals', 'invite', 'how-more', 'how-points-work', 'earnings', 'earnings-more', 'referrals-more'].includes(section)) return 'earn'
  return 'overview'
}

/**
 * SP-PRODUCT-003 v3.1 Package A: My Split as three tabs (WAI-ARIA tabs: arrow keys move between them). The tab
 * follows the address (#earn, #history or an older section link), so links keep landing in the right place.
 */
function SplitTabs({ target, overview, earn, history }: { target: string; overview: ReactNode; earn: ReactNode; history: ReactNode }) {
  const [tab, setTab] = useState<SplitTab>(() => tabForSection(target))
  useEffect(() => {
    if (target) setTab(tabForSection(target))
  }, [target])
  const select = useCallback((t: SplitTab) => {
    setTab(t)
    try {
      window.history.replaceState(window.history.state, '', `#${t === 'overview' ? 'overview' : t}`)
    } catch {
      // ignored
    }
  }, [])
  function onKey(e: React.KeyboardEvent<HTMLDivElement>) {
    const i = SPLIT_TABS.findIndex((t) => t.key === tab)
    const next = e.key === 'ArrowRight' ? (i + 1) % SPLIT_TABS.length : e.key === 'ArrowLeft' ? (i + SPLIT_TABS.length - 1) % SPLIT_TABS.length : -1
    if (next < 0) return
    e.preventDefault()
    select(SPLIT_TABS[next].key)
    document.getElementById(`split-tab-${SPLIT_TABS[next].key}`)?.focus()
  }
  return (
    <div className="grid gap-3" data-testid="split-tabs" data-tab={tab}>
      <div role="tablist" aria-label="My Split" onKeyDown={onKey} className="grid grid-cols-3 gap-1 rounded-full bg-ink-50 p-1">
        {SPLIT_TABS.map((t) => (
          <button
            key={t.key}
            id={`split-tab-${t.key}`}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            aria-controls={`split-panel-${t.key}`}
            tabIndex={tab === t.key ? 0 : -1}
            onClick={() => select(t.key)}
            className={`min-h-10 rounded-full px-2 text-meta font-bold ${tab === t.key ? 'bg-card text-ink-900 shadow-sm' : 'text-ink-600 hover:text-ink-900'}`}
            data-testid={`split-tab-button-${t.key}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {SPLIT_TABS.map((t) => (
        <div key={t.key} id={`split-panel-${t.key}`} role="tabpanel" aria-labelledby={`split-tab-${t.key}`} hidden={tab !== t.key}>
          {tab === t.key ? (t.key === 'overview' ? overview : t.key === 'earn' ? earn : history) : null}
        </div>
      ))}
    </div>
  )
}

/** One expandable row of "More about My Split": native details, so it works with every keyboard and screen reader. */
function More({ id, title, testId, children }: { id: string; title: string; testId: string; children: ReactNode }) {
  return (
    <details id={id} className="group scroll-mt-20" data-testid={testId}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-body font-semibold text-ink-900 hover:bg-ink-50 [&::-webkit-details-marker]:hidden">
        <span>{title}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-ink-500 transition group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
      </summary>
      <div className="px-3 pb-4 pt-1">{children}</div>
    </details>
  )
}

/** A section heading on My Split (the preview's 17px h2). */
function SectionTitle({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id} className="font-display text-subhead font-extrabold tracking-[-0.01em] text-ink-900">
      {children}
    </h2>
  )
}

/** The rules in the one-currency economy (SP-GAM-003, founder decisions of Nov 29), in plain words. No percentages; the target is the server's. */
export const unifiedHow = (target: number): Record<string, string[]> => ({
  points: [
    'Connection Points recognize how you help creators grow. Your lifetime Connection Score adds up every contribution once and never resets. Levels are recognition only.',
    'Points are not money and have no cash value.',
  ],
  eligible: [
    'Supporter rewards: each month, the simulated fan rewards pool is shared across the Connection Points that haven’t been settled yet. A month with no pool funds settles nothing, and your points carry forward. Points on hold for review are left out until the review clears them.',
    'Creator earnings: your simulated share of the advertising shown with your own posts. Advertising elsewhere in the app isn’t shared with creators, and nobody earns anything for viewing ads.',
  ],
  qualification: [
    `Reach ${fmt(target)} Connection Points in good standing; then Splitpost reviews your account. Points on hold for review don’t count toward the ${fmt(target)} until the review clears them.`,
    'Qualifying is a one-time milestone: it isn’t taken away because your numbers fall later.',
  ],
  locked: [
    'Your settled rewards build up from your first month, whether or not you have qualified. Until you qualify, they stay locked.',
    'Locked doesn’t mean lost: your legitimate amounts stay attributed to you, subject to the integrity and adjustment rules.',
  ],
  unlock: [
    'Nothing unlocks automatically. When the review approves your account, all your settled rewards unlock at once, and later months unlock as they settle. A hold or a review can pause unlocking, and you’ll see it here if it does. Locked and Unlocked are labels on simulated figures: nothing is held, released, owed or paid.',
  ],
})

/**
 * The rules once consolidated (Dec 5; Rewards Rules 1.2 draft sections 1, 7 and 9), in plain words: one cumulative
 * figure, the fan pool from the first contribution, referrals at 10 points with no volume limit, supporter
 * qualification retired and creator qualification unchanged. Locked and Unlocked are explained in the terms only.
 */
export const CONSOLIDATED_HOW: Record<string, string[]> = {
  recognized: [
    'New posts from creators in your Clique that you read or watch on Splitpost earn Connection Points, once per post, with no daily limit, and showing up for a creator each week adds a Points boost. Enjoying your Clique is the main way to earn.',
    'Each qualified referral earns 10 points, with no daily limit, and a creator whose own audience joins through their link earns 10 points per person. Each person who joins counts once. Recruiting is never required.',
  ],
  points: [
    'Your Connection Points are your one running total: every confirmed point you have earned, added up once. It never resets, and settlement never reduces it. Points under review show apart until the review ends.',
    'Points are not money and have no cash value.',
  ],
  eligible: [
    'Supporter earnings: each month, the simulated fan pool is shared across the points counting toward it, from your first qualifying contribution: confirmed Clique points and qualified referral points. Own-audience referral points don’t take part. Each point takes part once only, and settlement never reduces your Connection Points.',
    MONTH_CUTOFF_LINE,
    'Creator earnings: your simulated share of the advertising shown with your own posts. Advertising elsewhere in the app isn’t shared with creators, and nobody earns anything for viewing ads.',
  ],
  qualification: [
    'Supporters no longer need to qualify: there are no supporter goals and nothing is shown as Locked. Creator earnings still qualify through the creator goals, then an eligibility review, exactly as before.',
    `${REVIEW_RULE} Qualifying is a one-time milestone: it isn’t taken away because your numbers fall later.`,
  ],
  simulated: [
    'Splitpost is an early access platform. Every amount on this page is a simulated figure: nothing is collected, held, paid out or owed, nothing can be redeemed, and points have no cash value.',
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
      return `Reach ${target} Connection Points, not counting points under review, while in good standing. Then Splitpost reviews your account; if it's approved, your settled rewards unlock.${left > 0 ? ` ${fmt(left)} to go.` : ''}`
    }
  }
}

/**
 * Where each entitlement stands: the server's qualification status, its
 * notices, its simulated amounts (accumulated, locked, unlocked, settled and
 * any paused amount), and the review rule, with the same disclosures as
 * before. No goal list (SP-GAM-002): the goals still decide qualification on
 * the server, unchanged.
 */
function EligibilityStatus({ progress, estimatedCents, consolidated = false }: { progress: Enabled; estimatedCents?: number; consolidated?: boolean }) {
  // Consolidated (Dec 5): supporter qualification is retired; the creator's status and amounts stay as they are.
  const audiences = consolidated ? (['creator'] as const) : (['consumer', 'creator'] as const)
  const locked = progress.earnings.creator.lockedCents > 0 || (!consolidated && progress.earnings.consumer.lockedCents > 0)
  return (
    <div data-testid="split-eligibility">
      <Card className="p-5">
        <h2 className="font-display text-lg font-bold text-ink-900">Eligibility</h2>
        <p className="mt-0.5 text-meta text-ink-600">{INDEPENDENCE}</p>
        <div className="mt-3 space-y-3">
          {consolidated && (
            <p className="text-meta leading-relaxed text-ink-700" data-testid="entitlement-consumer-retired">
              {SUPPORTER_RETIRED_LINE}
            </p>
          )}
          {audiences.map((a) => {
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
        <p className="mt-3 rounded-xl bg-ink-50 px-3 py-2 text-meta leading-relaxed text-ink-700" data-testid="review-rule">
          {REVIEW_RULE}
        </p>
        <p className="mt-3 text-meta leading-relaxed text-ink-700" data-testid="earn-allocation">
          <strong className="text-ink-900">How contributions relate to rewards.</strong> Creator earnings are your simulated share of the advertising shown with
          your own posts.{' '}
          {consolidated
            ? "Supporter earnings come from the simulated fan pool, which each month is shared across the points counting toward it: confirmed Clique points and qualified referral points."
            : 'Supporter earnings come from the simulated fan rewards pool, which each month is shared across approved reward-eligible Connection Points; in the pilot, only qualified referrals are reward eligible.'}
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
  // UX-41: one balance everywhere: read again whenever the shared score moves.
  const progress = useConnection()?.progress
  const score = progress?.score
  const today = progress?.today
  useEffect(() => {
    let live = true
    api.myPoints().then(
      (p) => live && setPoints(p),
      () => live && setPoints(null),
    )
    return () => {
      live = false
    }
  }, [api, score, today])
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

/** With the points schedule live (SP-GAM-002), the old list of what earns points gives way to Boost your score (SP-UX-001 UX-22). */
export const RECOGNIZED_WITH_SCHEDULE = [
  'What earns Connection Points, and how many, is in Boost your score, and engaging with your Clique earns more.',
  'Only what Splitpost’s servers record counts. Each contribution counts once, daily limits apply, and points for content that is deleted or removed are reversed.',
]

/**
 * The legacy handover (20270116000000): with clique_loyalty on, or once legacy content awards are retired, the
 * per-action rules and their daily limits are over. Plain words only (the loyalty configuration is not approved).
 */
export const RECOGNIZED_AFTER_HANDOVER = [
  'New posts from creators in your Clique that you read or watch on Splitpost earn Connection Points, once per post, with no daily limit. Consistency bonuses are added separately. Bringing someone who joins through your personal link and follows a creator still earns referral points.',
  'Likes, comments, saves, reposts, shares, posting and posts from creators outside your Clique earn no new points. Only what Splitpost’s servers record counts, points for content that is deleted or removed are reversed, and the points you earned before keep counting.',
]

function HowMySplitWorks({
  rulesFromSchedule = false,
  legacyRetired = false,
  target = null,
  consolidated = false,
}: {
  rulesFromSchedule?: boolean
  legacyRetired?: boolean
  target?: number | null
  consolidated?: boolean
}) {
  const unified = target !== null
  const how = consolidated ? CONSOLIDATED_HOW : unified ? unifiedHow(target) : null
  // Consolidated: Locked and Unlocked apply to creator earnings only, so their supporter explanations go.
  const topics = consolidated ? HOW_IT_WORKS.filter((t) => t.key !== 'locked' && t.key !== 'unlock') : HOW_IT_WORKS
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
          {topics.map((t) => (
            <details key={t.key} className="group py-1" data-testid={`explain-${t.key}`}>
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-2 text-body font-semibold text-ink-900">
                <span>{t.title}</span>
                <ChevronDown className="h-4 w-4 shrink-0 text-ink-500 transition group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
              </summary>
              <div className="space-y-2 pb-3 text-meta leading-relaxed text-ink-700">
                {(consolidated && how?.[t.key]
                  ? how[t.key]
                  : legacyRetired && t.key === 'recognized'
                  ? RECOGNIZED_AFTER_HANDOVER
                  : rulesFromSchedule && t.key === 'recognized'
                    ? RECOGNIZED_WITH_SCHEDULE
                    : how?.[t.key]
                      ? how[t.key]
                      : t.body
                ).map((p) => (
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
              {consolidated
                ? 'is the label on accumulated simulated creator earnings until all the creator goals are met and the eligibility review is approved. Supporter earnings are never locked.'
                : unified
                  ? `is the label on settled simulated rewards until you reach ${fmt(target ?? 0)} Connection Points and Splitpost’s review approves your account.`
                  : 'is the label on accumulated simulated earnings until all the goals for those earnings are met and the eligibility review is approved.'}
            </dd>
          </div>
          <div>
            <dt className="inline font-semibold text-ink-900">Unlocked </dt>
            <dd className="inline">
              {unified
                ? 'is the label they take once your account is approved. It’s a simulated figure: nothing is paid.'
                : 'is the label they take once the eligibility review is approved. It’s a simulated figure: nothing is paid.'}
            </dd>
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
type CreatorMonths = Array<{ month: string; creatorCents: number }>

/** The creator's simulated share by month (app_my_simulated_earnings), read once for the page. */
function useCreatorShare(): CreatorMonths | null | undefined {
  const api = useAppApi()
  const [months, setMonths] = useState<CreatorMonths | null | undefined>(undefined)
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
  return months
}

/** The member's own audience read (app_my_audience): only its non-binding support intentions are shown here. */
function useSupportIntentions(): Audience | null | undefined {
  const api = useAppApi()
  const [audience, setAudience] = useState<Audience | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    api.audience().then(
      (a) => live && setAudience(a),
      () => live && setAudience(null),
    )
    return () => {
      live = false
    }
  }, [api])
  return audience
}

function CreatorShare({ months }: { months: CreatorMonths | null | undefined }) {
  if (!months || months.length === 0) return null
  return (
    <div data-testid="simulated-earnings">
      <Card className="p-5">
        <h2 className="font-display text-lg font-bold text-ink-900">
          Your simulated creator share <SimulatedTag />
        </h2>
        <div className="mt-2 grid h-9 grid-cols-3 overflow-hidden rounded-xl text-meta font-semibold" aria-label="Shared between you, the fan rewards pool and Splitpost">
          <span className="grid place-items-center bg-brand-700 text-white">You</span>
          <span className="grid place-items-center bg-sp-secondary text-on-accent-2">Fans</span>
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
  // SP-UX-002 v1.3 (feedback_recognition): the recognized feedback points, already inside Recognized; nothing while off.
  const recognition = useMyFeedbackRecognition(useFeedbackSwitches()?.recognition === true)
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
      {points && <RecognitionNote recognition={recognition} />}
    </Card>
  )
}

/** Why the automatic confirmation kept a referral for the founder (sim.referral_auto_confirm_concerns, 20270124300000). */
const REFERRAL_REVIEW_REASONS: Record<string, string> = {
  earlier_rules: 'awarded under earlier rules',
  attribution_mismatch: 'the registration does not match the referrer',
  self_referral: 'the referrer and the new member look like the same person',
  referrer_removed: "the referrer's account or membership has ended",
  joiner_removed: "the new member's account or membership has ended",
  email_unconfirmed: 'an email address is not confirmed',
  adult_unconfirmed: 'no 18+ confirmation',
  policies_not_accepted: 'a required document is not accepted',
  suspended: 'an account is suspended',
  official_account: 'the official Splitpost account',
  integrity_flag: 'an integrity flag links the two accounts',
  award_held: 'the points are on hold',
}
export function referralReviewReason(code: string): string {
  return REFERRAL_REVIEW_REASONS[code] ?? code.replace(/_/g, ' ')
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
                  {q.founderRelated && (
                    <span className="block text-meta text-ink-600" data-testid="referral-founder-related">
                      This referral involves you.
                      {q.reviewReasons && q.reviewReasons.length > 0 &&
                        ' Because it was kept for review, you can decline it here; approving it needs the owner approval with a written justification.'}
                    </span>
                  )}
                  {q.reviewReasons && q.reviewReasons.length > 0 && (
                    <span className="block text-meta text-ink-600" data-testid="referral-review-reasons">
                      Kept for your review: {q.reviewReasons.map(referralReviewReason).join('; ')}.
                    </span>
                  )}
                </span>
                <span className="flex gap-2">
                  {!(q.founderRelated && q.reviewReasons && q.reviewReasons.length > 0) && (
                  <button type="button" onClick={() => void review(q.awardId, true)} className={buttonClass('primary', 'sm')}>
                    Approve<span className="sr-only">{` referral by ${q.referrer}`}</span>
                  </button>
                  )}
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
