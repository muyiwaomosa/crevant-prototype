import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useDesignV3On } from './designV2'
import { V8BackBar, V8BigTitle } from './v8/otherShared'
import { V8InsightsTrends } from './v8/otherInsights'
import clsx from 'clsx'
import { Link } from 'react-router-dom'
import { ChevronRight, Download, Eye, Info, Lightbulb, Lock } from 'lucide-react'
import { Card, PageHeader, buttonClass } from '../components/ui'
import { Message, Spinner } from '../public/auth/AuthUi'
import {
  messageFor,
  type AcquisitionCohort,
  type Audience,
  type AudienceSummary,
  type ContributionInsights,
  type CreatorInsights,
  type FounderOverview,
  type FounderProgram,
  type ProgramPeriod,
  type Topic,
  type TopPosts,
  VIEWER_THRESHOLD,
} from './api'
import { followSourceMinimum, suppressFollowSources } from './privacyThresholds'
import { useAppApi } from './AppApiContext'
import { HomeRecommendationsPanel, InvitationLinksPanel, MembershipInterestPanel, ShadowEconomyPanel, OfficialPanel, PrivacyRequestsPanel, RegistrationPanel, SwitchesPanel, WaitlistPanel } from './control'
import { FounderIntelligencePanel } from './founderIntelligence'
import { AdCampaignsLink } from './adCampaigns'
import { AdPreviewPanel, AdTestLink } from './adTestResults'
import { MonetizationLabLink } from './monetizationLab'
import { ActivationPanel, GoalsPanel } from './progression'
import { VideoReadinessPanel } from './video'
import { LongVideoPilotPanel } from './longVideoPilot'
import { useFeedbackAccess } from './feedback'
import { simulatedDollars } from './split'
import { NOT_MEASURED, NO_IDENTITIES, SwipeViews, fmtCount, postInsightsPath } from './postInsights'
import { Ring, SplitBar } from './insightCharts'

/**
 * Intelligence (IP-8, 20261210000000). Every insight answers three questions:
 * What happened, What it means, What to do next. Figures are labelled as
 * actual, simulated, non-binding or test; simulated outcomes are never
 * presented as evidence of commercial success.
 */

/**
 * `nextLink`, when given, makes "What to do next" a link to the page where it can be done (an in-app path). Any
 * recommendation can carry one; it is only set where that page exists for the reader.
 */
export type Story = { happened: ReactNode; means: string; next: string; nextLink?: string }

const SOURCE_LABEL: Record<string, string> = {
  discover: 'Discover',
  search: 'Search',
  post: 'A post',
  profile: 'Your profile',
  comment: 'A comment',
  catch_up: 'Catch up',
  suggestion: 'Home suggestions',
  other: 'Other',
}

/** The three labelled steps, as in the approved designs. */
export function Steps({ story }: { story: Story }) {
  return (
    <ol className="space-y-3" data-testid="insight-steps">
      <li>
        <StepLabel n={1} text="What happened" />
        <div className="mt-1 text-ink-900">{story.happened}</div>
      </li>
      <li>
        <StepLabel n={2} text="What it means" />
        <Card className="mt-1 p-4 text-body text-ink-800">{story.means}</Card>
      </li>
      <li>
        <StepLabel n={3} text="What to do next" />
        <div className="mt-1 flex gap-3 rounded-3xl border border-spark-200 bg-spark-50 p-4 text-body text-ink-900">
          <Lightbulb className="mt-0.5 h-5 w-5 shrink-0 text-spark-700" aria-hidden="true" />
          {story.nextLink ? (
            <Link to={story.nextLink} className="font-semibold text-brand-800 underline underline-offset-2" data-testid="insight-next-link">
              {story.next}
            </Link>
          ) : (
            <p>{story.next}</p>
          )}
        </div>
      </li>
    </ol>
  )
}

function StepLabel({ n, text }: { n: number; text: string }) {
  return (
    <p className="flex items-center gap-2 text-caption font-bold uppercase tracking-wide text-spark-700">
      <span className="grid h-6 w-6 place-items-center rounded-full border border-spark-200 bg-spark-50 text-caption" aria-hidden="true">
        {n}
      </span>
      {text}
    </p>
  )
}

export function Tag({ kind }: { kind: 'Actual' | 'Simulated' | 'Non-binding' | 'Test data' | 'Hypothesis' }) {
  const tone =
    kind === 'Actual'
      ? 'bg-brand-50 text-brand-800'
      : kind === 'Simulated'
        ? 'bg-sp-secondary-tint text-sp-secondary-text'
        : kind === 'Hypothesis'
          ? 'bg-warning-tint text-warning'
          : 'bg-ink-100 text-ink-700'
  return <span className={`ml-1.5 rounded-full px-2 py-0.5 text-caption font-bold ${tone}`}>{kind}</span>
}

const pct = (n: number, d: number) => (d > 0 ? Math.round((100 * n) / d) : 0)

// ---------------------------------------------------------------------------
// The rules behind each insight (pure, tested).

export function attentionStory(i: CreatorInsights): Story {
  const a = i.attention
  // Since 20270124100000 a small reach is null from the server (fewer than 5): no share is worked out from it.
  const reachPct = a.reached === null ? null : pct(a.reached, a.followers)
  const sources = Object.entries(a.sources).sort((x, y) => y[1] - x[1])
  const top = sources[0]
  const happened =
    a.followers === 0
      ? 'You have no followers yet. Everything you post will be in every future follower’s Home.'
      : a.followers === 1
        ? `Every post was available to your follower.${a.reached === null ? '' : a.reached === 1 ? ' They saw at least one.' : " They haven't seen one yet."}`
        : `Every post was available to all ${a.followers} followers. ${a.reached === null ? `Fewer than ${VIEWER_THRESHOLD}` : a.reached} of them saw at least one.`
  let means: string
  const nf = `${a.new_followers} new ${a.new_followers === 1 ? 'follower' : 'followers'}`
  if (a.new_followers > a.new_followers_before) means = `You're growing: ${nf}, up from ${a.new_followers_before} the period before.`
  else if (a.new_followers > 0)
    means = `${nf}, ${a.new_followers_before > a.new_followers ? `down from ${a.new_followers_before}` : 'about the same as before'}.`
  else means = 'No new followers this period.'
  if (top) means += ` Most came from ${SOURCE_LABEL[top[0]] ?? top[0]}.`
  if (a.followers > 0 && reachPct !== null) means += ` ${reachPct}% of followers saw something.`
  let next: string
  if (a.posts === 0) next = 'Post something this week: followers can only see what you share.'
  else if ((a.sources.search ?? 0) === 0 && (a.sources.discover ?? 0) === 0) next = 'Give every post a topic so Discover and search can show it to new people.'
  else if (a.followers > 0 && (reachPct === null || reachPct < 50)) next = 'Post when your followers are around, and ask a question to bring them back.'
  else next = 'Share your best post outside Splitpost: shared links bring new followers.'
  return { happened, means, next }
}

export function retentionStory(i: CreatorInsights): Story {
  const r = i.retention
  // Since 20270124100000 small counts of people are null from the server (fewer than 5): no change is worked out from them.
  const people = (n: number | null) => (n === null ? `Fewer than ${VIEWER_THRESHOLD}` : `${n}`)
  const change = r.connections_this_week === null || r.connections_last_week === null ? null : r.connections_this_week - r.connections_last_week
  const happened = `${people(r.connections_this_week)} ${r.connections_this_week === 1 ? 'follower' : 'followers'} connected with your posts this week (commented, saved, reposted, shared or opened one)${change === null ? '' : `, ${change >= 0 ? `up ${change}` : `down ${-change}`} on last week`}.`
  const means =
    r.followers === 0
      ? 'Connections start with your first followers.'
      : `${r.active_supporters} Active ${r.active_supporters === 1 ? 'Supporter' : 'Supporters'}, ${r.clique} in your Clique, and ${people(r.returning)} returned on more than one day.`
  const next =
    r.active_supporters === 0
      ? 'Reply to the first thoughtful comment you get: replies turn followers into supporters.'
      : r.clique < r.active_supporters
        ? 'Thank your Active Supporters by name; they are the people most likely to join your Clique.'
        : 'End your next post with a question for your Clique.'
  return { happened, means, next }
}

export function moneyStory(i: CreatorInsights, a: Audience | null): Story {
  const m = i.money
  const latest = m.simulated_by_month[0]
  const happened = latest
    ? `Ads shown with your posts would earn you ${simulatedDollars(latest.creator_cents)} for ${monthName(latest.month)}.`
    : 'No ads have been shown with your posts yet.'
  // Support intentions are not earnings: they are in My Split, "Potential monthly support" (decision 5).
  void a
  const top = m.ads_with_your_posts[0]
  const means = top
    ? `${top.campaign} (${top.advertiser}) carried most of it: ${top.impressions} impressions.`
    : 'Ad earnings follow valid ad impressions on your posts, not general impressions.'
  const next = 'Keep posting with a topic: ads are matched to topics, never to anything personal.'
  return { happened, means, next }
}

function monthName(iso: string) {
  return new Date(iso + 'T00:00:00Z').toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

export function contributionStory(c: ContributionInsights): Story {
  const happened =
    c.connections_this_week === 0
      ? 'No connections with creators yet this week.'
      : `You connected with ${c.connections_this_week} ${c.connections_this_week === 1 ? 'creator' : 'creators'} this week (last week: ${c.connections_last_week}).`
  const r = c.referrals
  const means =
    r.joined === 0
      ? 'Thoughtful comments, saves, reposts and shares are what creators feel most.'
      : `${r.joined} ${r.joined === 1 ? 'person' : 'people'} joined through your link: ${r.approved} qualified, ${r.waiting_review} waiting for review.`
  const o = c.opportunities[0]
  const next = o ? `Share ${o.creator}'s new post with someone who'd value it.` : 'Find a creator in Discover and leave a thoughtful comment.'
  return { happened, means, next }
}

/** The founder's referral review page (src/app/MemberRoutes.tsx, RewardsReviewPage). */
export const REFERRAL_REVIEW_PATH = '/app/split/review'

export function founderStory(o: FounderOverview): Story {
  const w = o.north_star.weeks
  const now = w[w.length - 1]
  const before = w[w.length - 2]
  const change = before && before.connections > 0 ? Math.round((100 * (now.connections - before.connections)) / before.connections) : null
  const dependent = pct(now.founder_dependent, now.connections)
  const happened = `${now.connections} creator-consumer connections this week${change === null ? '' : `, ${change >= 0 ? 'up' : 'down'} ${Math.abs(change)}% on last week`}; ${now.founder_dependent} involve you.`
  const means =
    now.connections === 0
      ? 'No independent connections yet: the pilot still depends on seeding activity.'
      : dependent >= 30
        ? `Growth still leans on you: ${dependent}% of connections involve your account.`
        : `${100 - dependent}% of connections happen without you, a sign of independent engagement.`
  const waiting = Number(o.rewards.referrals_waiting ?? 0)
  const reports = Number(o.governance.open_reports ?? 0)
  const next =
    reports > 0
      ? `Review ${reports} open ${reports === 1 ? 'report' : 'reports'} first.`
      : waiting > 0
        ? `Review ${waiting} qualified ${waiting === 1 ? 'referral' : 'referrals'}.`
        : dependent >= 30
          ? 'Invite a few waitlisted creators to post this week, so connections stop depending on you.'
          : 'Ask your most active creators what would help them post more.'
  // The referral review page (founder only, the same page as My Split's review link).
  const nextLink = reports === 0 && waiting > 0 ? REFERRAL_REVIEW_PATH : undefined
  return { happened, means, next, nextLink }
}

// ---------------------------------------------------------------------------
// Insights (unified, Nov 28; the one hub since SP-UX-001 r2; swipeable since SP-UX-003 UX-07): one page, reached
// from the header, for every member, with no creator or consumer identity to pick. Three views, Overview, Audience
// and Content, in the same swipe-and-tabs pattern as Post insights. Prominent figures, one short line at most each;
// "Not measured yet" where there is nothing to count. Only the existing aggregate reads are used, nothing is estimated
// on the device, no viewer is ever identified and every count of people below the privacy minimum (5) reads
// "Fewer than 5". Points and simulated earnings stay in My Split: the hub only links to it.

function useCreatorInsights(days: number) {
  const api = useAppApi()
  const [data, setData] = useState<CreatorInsights | null | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    let live = true
    setData(undefined)
    setError(null)
    api.creatorInsights(days).then(
      (d) => live && setData(d),
      (e) => live && (setError(e), setData(null)),
    )
    return () => {
      live = false
    }
  }, [api, days])
  return { data, error }
}

function useValue<T>(load: () => Promise<T>, deps: unknown[]) {
  const [v, setV] = useState<T | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    setV(undefined)
    load().then(
      (x) => live && setV(x),
      () => live && setV(null),
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return v
}

const PERIODS = [7, 28] as const

function Period({ days, setDays }: { days: number; setDays: (d: number) => void }) {
  return (
    <div role="group" aria-label="Period" className="mb-3 flex gap-2" data-testid="insights-period">
      {PERIODS.map((d) => (
        <button
          key={d}
          type="button"
          aria-pressed={days === d}
          onClick={() => setDays(d)}
          className={`min-h-10 rounded-full px-3 text-meta font-semibold ${days === d ? 'bg-brand-50 text-brand-800 ring-1 ring-brand-200' : 'bg-white text-ink-700 ring-1 ring-ink-200'}`}
        >
          Last {d} days
        </button>
      ))}
    </div>
  )
}

/** The privacy minimum for counts of people on the hub (privacyThresholds.ts; the same 5 as every viewer figure). */
const PEOPLE_MINIMUM = VIEWER_THRESHOLD
/** A count of people as a creator may see it: 0, or at least the minimum; anything between reads "Fewer than 5". */
export function peopleFigure(n: number | null | undefined, minimum: number = PEOPLE_MINIMUM): string | null {
  if (n === null || n === undefined || !Number.isFinite(n)) return null
  const v = Math.max(0, Math.floor(n))
  if (v > 0 && v < minimum) return `Fewer than ${minimum}`
  return fmtCount(v)
}
/**
 * A count of people from app_creator_insights. Since 20270124100000 the server itself answers null for 1 to 4 and
 * says so (people_minimum): that reads "Fewer than 5", exactly as the raw count did before the migration.
 */
export function insightPeople(n: number | null | undefined, i: CreatorInsights | null | undefined): string | null {
  if (n === null && typeof i?.people_minimum === 'number') return `Fewer than ${PEOPLE_MINIMUM}`
  return peopleFigure(n)
}
const LOADING = '…'

/** One prominent figure: its label (with an optional definition behind an info icon), the value, one short line. */
function Metric({ label, value, line, info, testId, missing = NOT_MEASURED }: { label: string; value: string | null | undefined; line?: ReactNode; info?: string; testId: string; missing?: string }) {
  return (
    <div className="relative grid content-start gap-1 rounded-[18px] border border-hairline bg-card px-3.5 py-3" data-testid={testId}>
      {/* The definition opens INSIDE the card, in its flow and at its width: never wider than the card, never past the
          screen, never clipped by the swipe track (overflow-x-auto clips vertically too). The icon keeps its place at
          the top right of the card, so the closed card is laid out exactly as before. */}
      <dt className={clsx('grid text-meta font-semibold text-ink-700', info && 'min-h-6')}>
        <span className={clsx(info && 'pr-8')}>{label}</span>
        {info && (
          <details className="group" data-testid="metric-info">
            <summary className="absolute right-3.5 top-3 grid size-6 cursor-pointer list-none place-items-center rounded-full text-ink-400 hover:text-ink-700 [&::-webkit-details-marker]:hidden">
              <Info className="size-4" aria-hidden="true" />
              <span className="sr-only">About {label.toLowerCase()}</span>
            </summary>
            <p className="mt-1 rounded-[12px] bg-surface-inverse px-3 py-2 text-caption font-normal text-on-header shadow-lg">{info}</p>
          </details>
        )}
      </dt>
      {value === undefined ? (
        <dd className="font-display text-title-lg font-extrabold text-ink-300" aria-label="Loading">
          {LOADING}
        </dd>
      ) : value === null ? (
        <dd className="py-1 text-meta font-semibold text-ink-600" data-testid="not-measured">
          {missing}
        </dd>
      ) : (
        <dd className={clsx('font-display font-extrabold tabular-nums leading-tight text-sp-ink', value.startsWith('Fewer') ? 'text-title' : 'text-title-lg')} data-testid="metric-value">
          {value}
        </dd>
      )}
      {line && <dd className="text-caption text-sp-muted">{line}</dd>}
    </div>
  )
}

/** A titled block in a view: a chart or a list, one short line at most. */
function Block({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <div className="grid gap-2.5 rounded-[18px] border border-hairline bg-card px-3.5 py-3" data-testid={testId}>
      <h3 className="font-display text-body font-bold text-ink-900">{title}</h3>
      {children}
    </div>
  )
}

function Quiet({ children, testId = 'not-yet-measured' }: { children: ReactNode; testId?: string }) {
  return (
    <p className="text-meta text-sp-muted" data-testid={testId}>
      {children}
    </p>
  )
}

function Bars({ rows }: { rows: Array<[string, number]> }) {
  const max = Math.max(1, ...rows.map(([, n]) => n))
  return (
    <ul className="space-y-2">
      {rows.map(([label, n]) => (
        <li key={label} className="grid grid-cols-[7rem_1fr_auto] items-center gap-2 text-body">
          <span className="truncate text-ink-800">{label}</span>
          <span className="h-2.5 rounded-full bg-ink-100" aria-hidden="true">
            <span className="block h-2.5 rounded-full bg-brand-600" style={{ width: `${(100 * n) / max}%` }} />
          </span>
          <span className="text-right font-semibold tabular-nums text-ink-900">{fmtCount(n)}</span>
        </li>
      ))}
    </ul>
  )
}

const REACHED_INFO = 'Each person who saw at least half of one of your posts on screen, or opened one, in this period. Each person counts once.'
const ENGAGED_INFO = 'Each person who liked, commented, saved, reposted, shared or watched one of your posts through. Each person counts once.'
const RETURNING_INFO = 'People who viewed your posts on 2 or more days in this period.'
const FOLLOWERS_SAW_INFO = 'Your followers who saw at least one of your posts in this period.'

type HubData = {
  days: number
  i: CreatorInsights | null | undefined
  error: unknown
  audience: Audience | null | undefined
  summary: AudienceSummary | null | undefined
  top: TopPosts | null | undefined
  topics: Topic[] | null | undefined
}

export function InsightsPage() {
  const api = useAppApi()
  const [days, setDays] = useState<number>(28)
  const { data: i, error } = useCreatorInsights(days)
  const audience = useValue(() => api.audience(), [api])
  const summary = useValue(() => api.myAudienceSummary(days), [api, days])
  const top = useValue(() => api.myTopPosts(days), [api, days])
  const topics = useValue(() => api.topics(), [api])
  const d: HubData = { days, i, error, audience, summary, top, topics }
  // v8 redesign (design_v3): the v8 back bar and big title (same words), the period as a segmented control and the
  // figures as coloured tiles (v8/other.css). Every view, figure, threshold and note stays as it is.
  const v8 = useDesignV3On()
  const page = (
    <>
      {/* SP-UX-001 r2: the one Insights hub, opened from the chart in the header. Content, audience and performance
          only: points, contributions, qualification and earnings are in My Split (UX-20), linked from Overview. */}
      {v8 ? (
        <>
          <V8BackBar parent="/app/profile" title="Insights" titleHidden testId="v8-insights-bar" />
          <V8BigTitle title="Insights" sub="How your posts are doing. Only you see this." />
        </>
      ) : (
        <PageHeader title="Insights" subtitle="How your posts are doing. Only you see this." />
      )}
      <p className="-mt-2 mb-3 flex items-center gap-1.5 text-meta text-ink-600" data-testid="insights-post-hint">
        <Eye className="size-4 shrink-0" aria-hidden="true" />
        For one post, tap the eye on it.
      </p>
      <Period days={days} setDays={setDays} />
      {/* v8 redesign (design_v3): the period's totals and daily reactions, hidden when the read answers null. */}
      {v8 && <V8InsightsTrends days={days} />}
      {i === null && error !== null && <Message tone="error">{messageFor(error)}</Message>}
      <SwipeViews
        prefix="hub"
        label="Insights views"
        views={[
          { id: 'overview', label: 'Overview', body: <HubOverview d={d} /> },
          { id: 'audience', label: 'Audience', body: <HubAudience d={d} /> },
          { id: 'content', label: 'Content', body: <HubContent d={d} /> },
        ]}
      />
      <p className="mt-3 flex items-center gap-1.5 text-meta text-ink-600" data-testid="no-identities">
        <Lock className="size-3.5 shrink-0" aria-hidden="true" />
        {NO_IDENTITIES}
      </p>
    </>
  )
  return v8 ? (
    <div className="v8o-insights" data-v8-page="insights">
      {page}
    </div>
  ) : (
    page
  )
}

/** People reached and engaged come from the viewer summary (suppressed below 5 by the server). */
function summaryFigure(s: AudienceSummary | null | undefined, pick: (s: AudienceSummary) => number | null): string | null | undefined {
  if (s === undefined) return undefined
  if (s === null) return null
  if (s.suppressed || s.uniqueViewers === null) return `Fewer than ${s.threshold || PEOPLE_MINIMUM}`
  const v = pick(s)
  return v === null ? null : fmtCount(Math.max(0, v))
}

function followersOf(d: HubData): number | null | undefined {
  if (d.audience) return d.audience.followerCount
  if (d.i) return d.i.attention.followers
  return d.audience === undefined || d.i === undefined ? undefined : null
}

function HubOverview({ d }: { d: HubData }) {
  const s = d.summary
  const followers = followersOf(d)
  const a = d.i?.attention
  const split = s && !s.suppressed && s.followerViewers !== null && s.nonFollowerViewers !== null ? s : null
  return (
    <div className="grid gap-3" data-testid="hub-overview">
      <dl className="grid grid-cols-2 gap-2.5">
        <Metric label="People reached" value={summaryFigure(s, (x) => x.uniqueViewers)} info={REACHED_INFO} testId="hub-reached" line={`Last ${d.days} days`} />
        <Metric
          label="Followers"
          value={followers === undefined ? undefined : followers === null ? null : fmtCount(followers)}
          testId="hub-followers"
          line={a ? <FollowerChange n={a.new_followers} before={a.new_followers_before} /> : undefined}
        />
        <Metric label="People engaged" value={summaryFigure(s, (x) => x.engagedViewers)} info={ENGAGED_INFO} testId="hub-engaged" line={`Last ${d.days} days`} />
        {/* A dl holds only term and value pairs: the Earnings link is the value of its own pair. */}
        <div className="grid">
          <dt className="sr-only">My Split</dt>
          <dd className="grid">
            <SplitTile />
          </dd>
        </div>
      </dl>
      {split && (
        <Block title="Who you reached" testId="hub-reached-split">
          <SplitBar left={{ label: 'Followers', value: split.followerViewers! }} right={{ label: 'Not following', value: split.nonFollowerViewers! }} />
        </Block>
      )}
      {d.i && d.i.attention.posts === 0 && (
        <p className="text-meta text-ink-600" data-testid="hub-first-post">
          Insights start with your first post.{' '}
          <Link to="/app/new" className="font-semibold text-brand-700 underline">
            Create a post
          </Link>
        </p>
      )}
    </div>
  )
}

function FollowerChange({ n, before }: { n: number; before: number }) {
  return (
    <span data-testid="hub-followers-change">
      <span className={clsx('font-semibold', n > before ? 'text-success' : 'text-ink-700')}>+{fmtCount(n)} new</span> · {fmtCount(before)} the period before
    </span>
  )
}

/** Simulated earnings live in My Split (UX-20): a link-out, labelled Simulated, never an amount here. */
function SplitTile() {
  return (
    <Link
      to="/app/split"
      className="grid content-start gap-1 rounded-[18px] border border-hairline bg-card px-3.5 py-3 hover:bg-ink-50"
      data-testid="insights-split-link"
    >
      <span className="text-meta font-semibold text-ink-700">Earnings</span>
      <span className="justify-self-start rounded-full bg-sp-secondary-tint px-2 py-0.5 text-caption font-bold text-sp-secondary-text">Simulated</span>
      <span className="mt-auto inline-flex items-center gap-1 text-meta font-semibold text-brand-700">
        In My Split <ChevronRight className="size-4" aria-hidden="true" />
      </span>
    </Link>
  )
}

function HubAudience({ d }: { d: HubData }) {
  const i = d.i
  const a = d.audience
  const followers = followersOf(d)
  const clique = a ? a.cliqueCount : i ? i.retention.clique : d.audience === undefined || d.i === undefined ? undefined : null
  const loading = i === undefined
  const reached = i ? i.attention.reached : null
  const reachedShown = loading ? undefined : insightPeople(reached, i)
  const showRing = i && i.attention.followers > 0 && reached !== null && reached >= PEOPLE_MINIMUM
  const minimum = followSourceMinimum(a?.followSourceMinimum)
  const sources = i ? Object.entries(suppressFollowSources(i.attention.sources, minimum)).sort((x, y) => y[1] - x[1]) : []
  return (
    <div className="grid gap-3" data-testid="hub-audience">
      <dl className="grid grid-cols-2 gap-2.5">
        <Metric label="Followers" value={followers === undefined ? undefined : followers === null ? null : fmtCount(followers)} testId="hub-audience-followers" />
        <Metric label="Clique members" value={clique === undefined ? undefined : clique === null ? null : fmtCount(clique)} testId="hub-clique" />
        <Metric label="Returning audience" value={loading ? undefined : insightPeople(i?.retention.returning, i)} info={RETURNING_INFO} testId="hub-returning" line="Viewed on 2 or more days" />
        <Metric label="Followers who saw a post" value={reachedShown} info={FOLLOWERS_SAW_INFO} testId="hub-followers-reached" line={`Last ${d.days} days`} />
      </dl>
      {showRing && (
        <Block title="Share of followers reached" testId="reach-share">
          <div className="flex items-center gap-4">
            <Ring share={reached / i.attention.followers} testId="reach-ring">
              {`${pct(reached, i.attention.followers)}%`}
            </Ring>
            <p className="text-meta text-ink-700" data-testid="coverage-vs-reach">
              {fmtCount(reached)} of {fmtCount(i.attention.followers)} followers saw a post.
            </p>
          </div>
        </Block>
      )}
      <Block title="Where new followers came from" testId="follow-sources">
        {loading ? (
          <Quiet testId="follow-sources-loading">{LOADING}</Quiet>
        ) : !i ? (
          <Quiet>{NOT_MEASURED}</Quiet>
        ) : sources.length > 0 ? (
          <Bars rows={sources.map(([k, n]) => [SOURCE_LABEL[k] ?? k, n])} />
        ) : i.attention.new_followers > 0 ? (
          <Quiet>Shown once at least {minimum} new followers come from one place. This protects their privacy.</Quiet>
        ) : (
          <Quiet>Not measured yet. Appears once someone follows you.</Quiet>
        )}
      </Block>
    </div>
  )
}

type TopRow = { id: string; excerpt: string; reached: number; engaged: number | null; topic: string | null }

function HubContent({ d }: { d: HubData }) {
  const i = d.i
  const t = d.top
  // Before the refinement migration: app_creator_insights' list, with anything under the threshold left out.
  const fallback = (i?.attention.top_posts ?? []).filter((p) => Number(p.views) >= VIEWER_THRESHOLD)
  const rows: TopRow[] =
    t != null
      ? t.posts.map((p) => ({ id: p.id, excerpt: p.excerpt, reached: p.uniqueViewers, engaged: p.engagedViewers, topic: p.topic }))
      : fallback.map((p) => ({ id: p.id, excerpt: p.excerpt, reached: p.views, engaged: null, topic: p.topic }))
  const loading = t === undefined && i === undefined
  const below = t?.belowThreshold ?? 0
  const threshold = t?.threshold ?? VIEWER_THRESHOLD
  const max = Math.max(1, ...rows.map((r) => r.reached))
  const label = (slug: string) => d.topics?.find((x) => x.slug === slug)?.label ?? null
  const byTopic = new Map<string, number>()
  for (const r of rows) {
    const name = r.topic ? label(r.topic) : null
    if (name) byTopic.set(name, (byTopic.get(name) ?? 0) + r.reached)
  }
  const topics = [...byTopic.entries()].sort((x, y) => y[1] - x[1])
  const r = i?.retention
  return (
    <div className="grid gap-3" data-testid="content-insights">
      <Block title="Top posts" testId="hub-top-posts">
        {loading ? (
          <Quiet testId="top-posts-loading">{LOADING}</Quiet>
        ) : rows.length === 0 ? (
          <Quiet>
            {below > 0
              ? `Not measured yet. Your top posts show here once a post reaches ${threshold} people. This protects their privacy.`
              : i === null && t === null
                ? `${NOT_MEASURED}.`
                : `Not measured yet. Your top posts show here once a post reaches ${threshold} people.`}
          </Quiet>
        ) : (
          <>
            <ol className="grid gap-2.5" data-testid="top-posts">
              {rows.map((p, n) => (
                <li key={p.id} data-testid="top-post">
                  <Link to={postInsightsPath(p.id)} className="group grid gap-1.5 rounded-2xl px-1 py-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                    <span className="flex items-baseline gap-2">
                      <span className="font-display text-meta font-extrabold text-ink-500" aria-hidden="true">
                        {n + 1}
                      </span>
                      <span className="min-w-0 flex-1 truncate font-semibold text-ink-900 group-hover:underline">{p.excerpt || 'A post without text'}</span>
                      <ChevronRight className="size-4 shrink-0 self-center text-ink-500" aria-hidden="true" />
                    </span>
                    <span className="h-2 rounded-full bg-ink-100" aria-hidden="true">
                      <span className="block h-2 rounded-full bg-brand-600" style={{ width: `${(100 * p.reached) / max}%` }} />
                    </span>
                    <span className="text-meta text-ink-600">
                      {fmtCount(p.reached)} reached
                      {p.engaged !== null && ` · ${fmtCount(p.engaged)} engaged`}
                      <span className="sr-only">, see Post insights</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
            {below > 0 && (
              <p className="text-caption text-sp-muted" data-testid="top-posts-below">
                {below} more {below === 1 ? 'post' : 'posts'} reached fewer than {threshold} people, so {below === 1 ? 'it isn’t' : 'they aren’t'} listed.
              </p>
            )}
          </>
        )}
      </Block>
      <Block title="Topics of your top posts" testId="hub-topics">
        {topics.length > 0 ? <Bars rows={topics} /> : <Quiet>{rows.length > 0 ? 'Not measured yet. Add a topic to your posts.' : `${NOT_MEASURED}.`}</Quiet>}
      </Block>
      <Block title="Change over the period" testId="hub-change">
        {i === undefined ? (
          <Quiet testId="hub-change-loading">{LOADING}</Quiet>
        ) : !i || !r ? (
          <Quiet>{NOT_MEASURED}.</Quiet>
        ) : (
          <dl className="grid grid-cols-2 gap-2.5">
            <div data-testid="change-followers">
              <dt className="text-caption text-sp-muted">New followers</dt>
              <dd className="font-display text-title font-extrabold tabular-nums text-sp-ink">+{fmtCount(i.attention.new_followers)}</dd>
              <dd className="text-caption text-sp-muted">{fmtCount(i.attention.new_followers_before)} the period before</dd>
            </div>
            <div data-testid="change-engaged">
              <dt className="text-caption text-sp-muted">Engaged followers this week</dt>
              <dd className="font-display text-title font-extrabold tabular-nums text-sp-ink">{insightPeople(r.connections_this_week, i)}</dd>
              <dd className="text-caption text-sp-muted">{insightPeople(r.connections_last_week, i)} last week</dd>
            </div>
          </dl>
        )}
      </Block>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Founder: the Control Center.

const HYPOTHESES = [
  {
    text: 'Members who choose commercial preferences click relevant ads more often than members shown non-personalized ads.',
    evidence: 'Compare click-through by preference and non-personalized delivery in campaign reports once each has at least 100 impressions.',
  },
  {
    text: 'Creators with a Clique keep more Active Supporters week to week.',
    evidence: 'Track connections and Active Supporters by creator over at least four weeks.',
  },
  {
    text: 'Qualified referrals bring members who make their own connections within 7 days.',
    evidence: 'Activation of referred members versus invited ones, once both have at least 20 members.',
  },
]

function download(name: string, type: string, body: string) {
  const url = URL.createObjectURL(new Blob([body], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function overviewCsv(o: FounderOverview) {
  const lines = ['section,metric,value,kind']
  for (const w of o.north_star.weeks) {
    const d = w.week_start.slice(0, 10)
    lines.push(`north_star,connections ${d},${w.connections},actual`)
    lines.push(`north_star,founder_dependent ${d},${w.founder_dependent},actual`)
    lines.push(`north_star,test ${d},${w.test},test`)
  }
  for (const section of ['members', 'discovery', 'content', 'rewards', 'advertising', 'governance', 'operations'] as const) {
    const s = o[section] as Record<string, unknown>
    for (const [k, v] of Object.entries(s)) if (k !== 'kind') lines.push(`${section},${k},${v ?? ''},${k === 'test_members' ? 'test' : s.kind}`)
  }
  for (const h of HYPOTHESES) lines.push(`hypothesis,"${h.text.replace(/"/g, '""')}",,hypothesis`)
  return lines.join('\n')
}

function Spark({ values }: { values: number[] }) {
  const max = Math.max(1, ...values)
  const pts = values.map((v, i) => `${(i / Math.max(1, values.length - 1)) * 100},${40 - (v / max) * 36}`).join(' ')
  return (
    <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="mt-3 h-12 w-full" aria-hidden="true">
      <polyline points={pts} fill="none" stroke="#a8d9cf" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

function Stat({ label, value, kind, detail }: { label: string; value: ReactNode; kind: 'Actual' | 'Simulated' | 'Test data'; detail?: string }) {
  return (
    <Card className="p-4">
      <p className="text-meta font-semibold text-ink-700">
        {label} <Tag kind={kind} />
      </p>
      <p className="mt-1 font-display text-2xl font-extrabold tabular-nums text-ink-900">{value}</p>
      {detail && <p className="text-meta text-ink-600">{detail}</p>}
    </Card>
  )
}

function EcosystemHealth() {
  const api = useAppApi()
  const { founder } = useFeedbackAccess()
  const [o, setO] = useState<FounderOverview | null | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  const load = useCallback(async () => {
    try {
      setO(await api.founderOverview())
    } catch (e) {
      setError(e)
    }
  }, [api])
  useEffect(() => {
    if (founder) void load()
  }, [founder, load])
  if (!founder) return <Message tone="info">Only the founder can see this.</Message>
  if (error !== null) return <Message tone="error">{messageFor(error)}</Message>
  if (o === undefined) return <Spinner label="Loading the Control Center…" />
  if (o === null) return <Message tone="info">Intelligence isn't available on this database yet.</Message>
  const weeks = o.north_star.weeks
  const now = weeks[weeks.length - 1]
  const m = o.members as Record<string, number>
  const activation = pct(Number(m.activated ?? 0), Number(m.activation_eligible ?? 0))
  return (
    <>
      <PageHeader
        title="Ecosystem health"
        subtitle={`Week of ${new Date(o.week_start).toLocaleDateString()}. Actual figures; simulated money shown separately; test data excluded.`}
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <button type="button" onClick={() => download('splitpost-overview.csv', 'text/csv', overviewCsv(o))} className={buttonClass('secondary', 'sm')}>
          <Download className="h-4 w-4" aria-hidden="true" /> Export CSV
        </button>
        <button
          type="button"
          onClick={() => download('splitpost-overview.json', 'application/json', JSON.stringify(o, null, 2))}
          className={buttonClass('secondary', 'sm')}
        >
          <Download className="h-4 w-4" aria-hidden="true" /> Export JSON
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2" data-testid="control-center">
        <div className="rounded-3xl bg-brand-700 p-5 text-white sm:col-span-2">
          <p className="text-meta font-semibold">
            Weekly Active Creator-Consumer Connections{' '}
            <span className="ml-1 rounded-full bg-white/15 px-2 py-0.5 text-caption font-bold">North Star · Actual</span>
          </p>
          <p className="mt-1 font-display text-4xl font-extrabold tabular-nums" data-testid="north-star">
            {now.connections}
          </p>
          <p className="text-meta text-sp-muted-on-dark">
            {now.founder_dependent} from founder-dependent activity · {now.test} test-data connections excluded
          </p>
          <Spark values={weeks.map((w) => w.connections)} />
        </div>
        <Stat label="Activation (7 days)" kind="Actual" value={`${activation}%`} detail={`${m.activated ?? 0} of ${m.activation_eligible ?? 0} new members`} />
        <Stat
          label="Registrations"
          kind="Actual"
          value={`${m.registrations_this_week ?? 0} this week`}
          detail={`Cap ${m.registration_cap ?? '?'} · ${m.registration_paused ? 'paused' : 'open'}`}
        />
        <Stat label="Retained this week" kind="Actual" value={m.retained ?? 0} detail="Members connecting this week and last" />
        <Stat label="Test accounts" kind="Test data" value={m.test_members ?? 0} detail="Excluded from every actual figure" />
        <Stat
          label="Search to follow (7 days)"
          kind="Actual"
          value={`${o.discovery.follows_from_search_7d} of ${o.discovery.searches_7d}`}
          detail={`${o.discovery.follows_from_discover_7d} follows from Discover`}
        />
        <Stat
          label="Posts (7 days)"
          kind="Actual"
          value={o.content.posts_7d}
          detail={`${o.content.creators_posting_7d} creators · ${o.content.meaningful_comments_7d} thoughtful comments`}
        />
        <Stat
          label="Fan pool"
          kind="Simulated"
          value={simulatedDollars(Number(o.rewards.open_pool_cents ?? 0))}
          detail={`${o.rewards.referrals_waiting} referrals waiting · reconciled to the cent`}
        />
        <Stat
          label="Ads (7 days)"
          kind="Actual"
          value={`${o.advertising.impressions_7d} impressions`}
          detail={`${o.advertising.clicks_7d} clicks · ${o.advertising.hidden_or_reported_7d} hidden or reported`}
        />
        <Stat
          label="Safety"
          kind="Actual"
          value={`${o.governance.open_reports} reports · ${o.governance.open_appeals} appeals`}
          detail={`${o.governance.active_limits} active limits · ${o.governance.blocks_7d} blocks this week`}
        />
        <Stat label="Operations" kind="Actual" value={o.operations.external_access_approved ? 'External access open' : 'External access closed'} />
      </div>
      <Card className="mt-4 p-5">
        <h2 className="mb-3 font-display text-lg font-bold text-ink-900">
          Founder insight · this week <Tag kind="Actual" />
        </h2>
        <Steps story={founderStory(o)} />
      </Card>
      <EarlyAccessAndPilot />
      <Card className="mt-4 p-5">
        <h2 className="font-display text-lg font-bold text-ink-900">
          Business hypotheses <Tag kind="Hypothesis" />
        </h2>
        <p className="text-meta text-ink-600">Not validated. Simulated money is never evidence of commercial success.</p>
        <ul className="mt-3 space-y-3 text-body">
          {HYPOTHESES.map((h) => (
            <li key={h.text}>
              <p className="font-semibold text-ink-900">{h.text}</p>
              <p className="text-ink-600">How we'd know: {h.evidence}</p>
            </li>
          ))}
        </ul>
      </Card>
      <p className="mt-4 text-caption text-ink-600">{o.north_star.definition}</p>
    </>
  )
}

const COHORT_LABEL: Record<AcquisitionCohort, string> = { early_access: 'Early access', pilot: 'Pilot' }

function PeriodRow({ label, p }: { label: string; p: ProgramPeriod | null }) {
  if (!p) {
    return (
      <tr>
        <th scope="row" className="py-1.5 pr-3 text-left font-semibold">
          {label}
        </th>
        <td colSpan={5} className="py-1.5 text-ink-600">
          Starts at the pilot start
        </td>
      </tr>
    )
  }
  return (
    <tr>
      <th scope="row" className="py-1.5 pr-3 text-left font-semibold">
        {label}
      </th>
      <td className="py-1.5 pr-3 tabular-nums">
        {p.connections.total} ({p.connections.early_access_consumers} early access · {p.connections.pilot_consumers} pilot)
      </td>
      <td className="py-1.5 pr-3 tabular-nums">{p.registrations}</td>
      <td className="py-1.5 pr-3 tabular-nums">{p.posts}</td>
      <td className="py-1.5 pr-3 tabular-nums">{p.follows}</td>
      <td className="py-1.5 tabular-nums">{p.recognized_points.points}</td>
    </tr>
  )
}

/**
 * Early access apart from the formal pilot (20261228000000): members by how
 * they joined (acquisition cohort) and activity by when it happened (before
 * or from the pilot start). Pilot figures count only activity from the start.
 */
function EarlyAccessAndPilot() {
  const api = useAppApi()
  const [p, setP] = useState<FounderProgram | null | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    api.founderProgram().then(setP, setError)
  }, [api])
  if (error !== null) return <Message tone="error">{messageFor(error)}</Message>
  if (p === undefined) return <Spinner label="Loading early access and pilot figures…" />
  if (p === null) return null
  const start = p.pilot_starts_at ? new Date(p.pilot_starts_at).toLocaleString() : null
  return (
    <section data-testid="early-access-pilot" aria-label="Early access and the pilot">
    <Card className="mt-4 p-5">
      <h2 className="font-display text-lg font-bold text-ink-900">
        Early access and the pilot <Tag kind="Actual" />
      </h2>
      <p className="text-meta text-ink-600" data-testid="pilot-baseline">
        {start
          ? p.pilot_started
            ? `Pilot started ${start}. Pilot figures count only activity from then; early access activity stays below.`
            : `Pilot starts ${start}. Until then everyone joins in early access.`
          : 'No pilot start set yet: everyone who joins now is in early access.'}{' '}
        Early-access members carry into the pilot unchanged. Test accounts excluded.
      </p>
      <div className="mt-3 relative overflow-x-auto" tabIndex={0} role="region" aria-label="Members by how they joined">
        <table className="w-full text-meta text-ink-800">
          <caption className="sr-only">Members by how they joined</caption>
          <thead>
            <tr className="text-left text-ink-600">
              <th scope="col" className="py-1.5 pr-3 font-semibold">Joined in</th>
              <th scope="col" className="py-1.5 pr-3 font-semibold">Active members</th>
              <th scope="col" className="py-1.5 pr-3 font-semibold">Registrations (by referral)</th>
              <th scope="col" className="py-1.5 font-semibold">Activation (7 days)</th>
            </tr>
          </thead>
          <tbody>
            {(['early_access', 'pilot'] as const).map((k) => {
              const c = p.cohorts[k]
              return (
                <tr key={k} data-testid={`cohort-${k}`}>
                  <th scope="row" className="py-1.5 pr-3 text-left font-semibold">
                    {COHORT_LABEL[k]}
                  </th>
                  <td className="py-1.5 pr-3 tabular-nums">{c.active_members}</td>
                  <td className="py-1.5 pr-3 tabular-nums">
                    {c.registrations} ({c.by_referral})
                  </td>
                  <td className="py-1.5 tabular-nums">
                    {pct(c.activated, c.activation_eligible)}% · {c.activated} of {c.activation_eligible}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-3 relative overflow-x-auto" tabIndex={0} role="region" aria-label="Activity by period">
        <table className="w-full text-meta text-ink-800">
          <caption className="sr-only">Activity by period</caption>
          <thead>
            <tr className="text-left text-ink-600">
              <th scope="col" className="py-1.5 pr-3 font-semibold">Period</th>
              <th scope="col" className="py-1.5 pr-3 font-semibold">Connections (by consumer)</th>
              <th scope="col" className="py-1.5 pr-3 font-semibold">Registrations</th>
              <th scope="col" className="py-1.5 pr-3 font-semibold">Posts</th>
              <th scope="col" className="py-1.5 pr-3 font-semibold">Follows</th>
              <th scope="col" className="py-1.5 font-semibold">Points (simulated)</th>
            </tr>
          </thead>
          <tbody data-testid="program-periods">
            <PeriodRow label="Early access" p={p.periods.early_access} />
            <PeriodRow label="Pilot" p={p.periods.pilot} />
          </tbody>
        </table>
      </div>
      {p.pilot_weeks.length > 0 && (
        <p className="mt-3 text-meta text-ink-700" data-testid="pilot-weeks">
          North Star, pilot weeks: {p.pilot_weeks.map((w) => w.connections).join(' · ')} (this week:{' '}
          {p.pilot_weeks[p.pilot_weeks.length - 1].early_access_consumers} from early-access members,{' '}
          {p.pilot_weeks[p.pilot_weeks.length - 1].pilot_consumers} from pilot members)
        </p>
      )}
      <div className="mt-3">
        <button
          type="button"
          onClick={() => download('splitpost-early-access-pilot.json', 'application/json', JSON.stringify(p, null, 2))}
          className={buttonClass('secondary', 'sm')}
        >
          <Download className="h-4 w-4" aria-hidden="true" /> Export JSON
        </button>
      </div>
    </Card>
    </section>
  )
}

/** The founder's Control Center: ecosystem health, then the operational tools (20261211000000, 20261212000000). */
export function ControlCenterPage() {
  const { founder } = useFeedbackAccess()
  if (!founder) return <Message tone="info">Only the founder can see this.</Message>
  return (
    <div className="space-y-6">
      <nav aria-label="Control Center sections" className="flex flex-wrap gap-2 text-sm font-semibold">
        <a href="#health" className="rounded-full bg-brand-50 px-3 py-1.5 text-brand-800">
          Health
        </a>
        <a href="#operations" className="rounded-full bg-brand-50 px-3 py-1.5 text-brand-800">
          Registration and links
        </a>
        <a href="#official" className="rounded-full bg-brand-50 px-3 py-1.5 text-brand-800">
          Official announcements
        </a>
        <Link to="/app/ads" className="rounded-full bg-brand-50 px-3 py-1.5 text-brand-800">
          Advertisers and campaigns
        </Link>
        <AdTestLink />
        <AdCampaignsLink />
        <MonetizationLabLink />
        <Link to="/app/split" className="rounded-full bg-brand-50 px-3 py-1.5 text-brand-800">
          Rewards and reconciliation
        </Link>
        <Link to="/app/moderation" className="rounded-full bg-brand-50 px-3 py-1.5 text-brand-800">
          Moderation
        </Link>
      </nav>
      <section id="health" aria-label="Ecosystem health">
        <EcosystemHealth />
      </section>
      <section id="operations" aria-labelledby="operations-title" className="space-y-4">
        <h2 id="operations-title" className="font-display text-xl font-extrabold text-ink-900">
          Operations
        </h2>
        <div id="official" className="scroll-mt-20">
          <OfficialPanel />
        </div>
        <RegistrationPanel />
        <InvitationLinksPanel />
        <WaitlistPanel />
        <HomeRecommendationsPanel />
        <MembershipInterestPanel />
        <ShadowEconomyPanel />
        <FounderIntelligencePanel />
        <AdPreviewPanel />
        <SwitchesPanel />
        <GoalsPanel />
        <ActivationPanel />
        <VideoReadinessPanel />
        <LongVideoPilotPanel />
        <PrivacyRequestsPanel />
      </section>
    </div>
  )
}
