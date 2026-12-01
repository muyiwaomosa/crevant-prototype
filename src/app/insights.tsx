import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, Download, Eye, Lightbulb } from 'lucide-react'
import { Card, PageHeader, buttonClass } from '../components/ui'
import { Message, Spinner } from '../public/auth/AuthUi'
import {
  messageFor,
  type AcquisitionCohort,
  type Audience,
  type ContributionInsights,
  type CreatorInsights,
  type FounderOverview,
  type FounderProgram,
  type ProgramPeriod,
  type SupportChoice,
  type TopPosts,
  VIEWER_THRESHOLD,
} from './api'
import { SUPPORT_LABEL, audienceStory } from './relationships'
import { useAppApi } from './AppApiContext'
import { InvitationLinksPanel, OfficialPanel, PrivacyRequestsPanel, RegistrationPanel, SwitchesPanel, WaitlistPanel } from './control'
import { ActivationPanel, GoalsPanel } from './progression'
import { VideoReadinessPanel } from './video'
import { useFeedbackAccess } from './feedback'
import { simulatedDollars } from './split'
import { AudienceSummarySection, postInsightsPath } from './postInsights'
import { Ring } from './insightCharts'

/**
 * Intelligence (IP-8, 20261210000000). Every insight answers three questions:
 * What happened, What it means, What to do next. Figures are labelled as
 * actual, simulated, non-binding or test; simulated outcomes are never
 * presented as evidence of commercial success.
 */

export type Story = { happened: ReactNode; means: string; next: string }

const SOURCE_LABEL: Record<string, string> = {
  discover: 'Discover',
  search: 'Search',
  post: 'A post',
  profile: 'Your profile',
  comment: 'A comment',
  catch_up: 'Catch up',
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
          <p>{story.next}</p>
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
  const reachPct = pct(a.reached, a.followers)
  const sources = Object.entries(a.sources).sort((x, y) => y[1] - x[1])
  const top = sources[0]
  const happened =
    a.followers === 0
      ? 'You have no followers yet. Everything you post will be in every future follower’s Home.'
      : a.followers === 1
        ? `Every post was available to your follower. ${a.reached === 1 ? 'They saw at least one.' : "They haven't seen one yet."}`
        : `Every post was available to all ${a.followers} followers. ${a.reached} of them saw at least one.`
  let means: string
  const nf = `${a.new_followers} new ${a.new_followers === 1 ? 'follower' : 'followers'}`
  if (a.new_followers > a.new_followers_before) means = `You're growing: ${nf}, up from ${a.new_followers_before} the period before.`
  else if (a.new_followers > 0)
    means = `${nf}, ${a.new_followers_before > a.new_followers ? `down from ${a.new_followers_before}` : 'about the same as before'}.`
  else means = 'No new followers this period.'
  if (top) means += ` Most came from ${SOURCE_LABEL[top[0]] ?? top[0]}.`
  if (a.followers > 0) means += ` ${reachPct}% of followers saw something.`
  let next: string
  if (a.posts === 0) next = 'Post something this week: followers can only see what you share.'
  else if ((a.sources.search ?? 0) === 0 && (a.sources.discover ?? 0) === 0) next = 'Give every post a topic so Discover and search can show it to new people.'
  else if (a.followers > 0 && reachPct < 50) next = 'Post when your followers are around, and ask a question to bring them back.'
  else next = 'Share your best post outside Splitpost: shared links bring new followers.'
  return { happened, means, next }
}

export function retentionStory(i: CreatorInsights): Story {
  const r = i.retention
  const change = r.connections_this_week - r.connections_last_week
  const happened = `${r.connections_this_week} ${r.connections_this_week === 1 ? 'follower' : 'followers'} connected with your posts this week (commented, saved, reposted, shared or opened one), ${change >= 0 ? `up ${change}` : `down ${-change}`} on last week.`
  const means =
    r.followers === 0
      ? 'Connections start with your first followers.'
      : `${r.active_supporters} Active ${r.active_supporters === 1 ? 'Supporter' : 'Supporters'}, ${r.clique} in your Clique, and ${r.returning} returned on more than one day.`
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
  const intents = a?.supportIntentCount ?? 0
  const top = m.ads_with_your_posts[0]
  let means = top
    ? `${top.campaign} (${top.advertiser}) carried most of it: ${top.impressions} impressions.`
    : 'Ad earnings follow valid ad impressions on your posts, not general views.'
  if (intents > 0) means += ` ${intents} ${intents === 1 ? 'person says they' : 'people say they'} would support you (non-binding).`
  const next =
    intents > 0
      ? `Thank your ${intents} ${intents === 1 ? 'supporter' : 'supporters'} in your next post.`
      : 'Keep posting with a topic: ads are matched to topics, never to anything personal.'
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
  return { happened, means, next }
}

// ---------------------------------------------------------------------------
// Insights (unified, Nov 28; the one hub since SP-UX-001 r2): one page, reached from the header and Profile, for every
// member, with no creator or consumer identity to pick. It explains
// performance and what to try next; rewards and progression stay in My Split.
// Every core section is always shown: where there is nothing to count yet it
// says so plainly ("not yet measured") and how to start. Only the existing
// intelligence functions are read; nothing is estimated on the device.

function useCreatorInsights(days: number) {
  const api = useAppApi()
  const [data, setData] = useState<CreatorInsights | null | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    let live = true
    setData(undefined)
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

function Period({ days, setDays }: { days: number; setDays: (d: number) => void }) {
  return (
    <div role="group" aria-label="Period" className="mb-2 flex gap-2">
      {[7, 28].map((d) => (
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

function Section({ title, kind, testId, children }: { title: string; kind?: 'Non-binding'; testId: string; children: ReactNode }) {
  const id = `insights-${testId}`
  return (
    <section aria-labelledby={id} data-testid={testId} className="mt-5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 id={id} className="font-display text-lg font-bold text-ink-900">
          {title}
        </h2>
        {kind && <Tag kind={kind} />}
      </div>
      <Card className="space-y-3 p-4 sm:p-5">{children}</Card>
    </section>
  )
}

function Stats({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <dl className={`grid gap-3 ${rows.length === 4 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}>
      {rows.map(([label, value]) => (
        <div key={label}>
          <dd className="font-display text-2xl font-extrabold tabular-nums text-ink-900">{value}</dd>
          <dt className="text-meta leading-snug text-ink-600">{label}</dt>
        </div>
      ))}
    </dl>
  )
}

/** What to do next: the insight's third step, or how to start where nothing is measured yet. */
function Next({ children }: { children: ReactNode }) {
  return (
    <div className="flex gap-3 rounded-2xl border border-spark-200 bg-spark-50 px-3 py-2.5 text-body text-ink-900" data-testid="insight-next">
      <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-spark-700" aria-hidden="true" />
      <div>
        <p className="text-caption font-bold uppercase tracking-wide text-spark-700">What to do next</p>
        <div>{children}</div>
      </div>
    </div>
  )
}

/** The three approved questions (IP-8), compact: What happened, What it means, What to do next. */
function MiniSteps({ story }: { story: Story }) {
  return (
    <div className="space-y-2.5" data-testid="insight-steps">
      <div>
        <p className="text-caption font-bold uppercase tracking-wide text-ink-600">What happened</p>
        <div className="text-body text-ink-900">{story.happened}</div>
      </div>
      <div>
        <p className="text-caption font-bold uppercase tracking-wide text-ink-600">What it means</p>
        <p className="text-body text-ink-800">{story.means}</p>
      </div>
      <Next>{story.next}</Next>
    </div>
  )
}

const UNAVAILABLE = 'This isn’t available yet in the pilot.'

function NotYet({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-2xl bg-paper px-3 py-2 text-meta text-ink-700" data-testid="not-yet-measured">
      <span className="font-semibold text-ink-900">Not yet measured. </span>
      {children}
    </p>
  )
}

export function InsightsPage() {
  const api = useAppApi()
  const [days, setDays] = useState(7)
  const { data, error } = useCreatorInsights(days)
  const audience = useValue(() => api.audience(), [api])
  return (
    <>
      {/* SP-UX-001 r2: the one Insights hub, opened from the chart in the header (and from your profile). Content,
          audience, connections and performance only: points, contributions, qualification and earnings are in My Split (UX-20). */}
      <PageHeader title="Insights" subtitle="How your posts are doing. Only you see this." />
      <p className="-mt-2 mb-3 flex items-center gap-1.5 text-meta text-ink-600" data-testid="insights-post-hint">
        <Eye className="size-4 shrink-0" aria-hidden="true" />
        For one post, tap the eye on it.
      </p>
      <Period days={days} setDays={setDays} />
      {data === undefined ? (
        <Spinner label="Loading your insights…" />
      ) : (
        <>
          {data === null && error !== null && <Message tone="error">{messageFor(error)}</Message>}
          <ReachSection i={data} />
          {/* UX-06: who viewed your posts, as totals only (nothing below 5 viewers); absent before the migration. */}
          <AudienceSummarySection
            renderSection={(body) => (
              <Section title="Viewers, last 30 days" testId="audience-summary-section">
                {body}
              </Section>
            )}
          />
          <TopPostsSection i={data} />
          <AudienceSection i={data} a={audience} />
          <ConnectionSection i={data} />
        </>
      )}
      <p className="mt-5 text-meta text-ink-600" data-testid="insights-split-link">
        Points and simulated rewards are in{' '}
        <Link to="/app/split" className="font-semibold text-brand-700 underline">
          My Split
        </Link>
        .
      </p>
    </>
  )
}

function ReachSection({ i }: { i: CreatorInsights | null }) {
  if (!i)
    return (
      <Section title="Reach" testId="attention-face">
        <NotYet>{UNAVAILABLE}</NotYet>
      </Section>
    )
  const a = i.attention
  const story = attentionStory(i)
  return (
    <Section title="Reach" testId="attention-face">
      <div className="flex items-center gap-4">
        {a.followers > 0 && (
          <Ring share={a.reached / a.followers} testId="reach-ring">
            {`${pct(a.reached, a.followers)}%`}
          </Ring>
        )}
        <div className="min-w-0 flex-1">
          <Stats
            rows={[
              ['Posts', a.posts],
              ['Followers', a.followers],
              ['Viewers', a.reached],
            ]}
          />
        </div>
      </div>
      {/* Being in followers' Home and being seen are different things: only the second is a figure. */}
      <p className="rounded-2xl bg-paper px-3 py-2.5 text-meta text-ink-700" data-testid="coverage-vs-reach">
        {a.followers === 0
          ? 'Reach is not yet measured. It starts with your first followers.'
          : `${a.reached} of ${a.followers} ${a.followers === 1 ? 'follower' : 'followers'} saw a post (${pct(a.reached, a.followers)}%).`}
      </p>
      {a.posts === 0 ? (
        <Next>
          Reach starts with your first post.{' '}
          <Link to="/app/new" className="font-semibold text-brand-700 underline">
            Create a post
          </Link>
        </Next>
      ) : (
        <MiniSteps story={story} />
      )}
    </Section>
  )
}

/**
 * Top posts (UX-24): app_my_top_posts, only posts at or above the 5-viewer
 * threshold, each opening its Post insights. Before the refinement migration,
 * app_creator_insights' list with anything under the threshold left out.
 */
function TopPostsSection({ i }: { i: CreatorInsights | null }) {
  const api = useAppApi()
  const [top, setTop] = useState<{ data?: TopPosts | null; error?: unknown }>({})
  const load = useCallback(() => {
    setTop({})
    api.myTopPosts(30).then(
      (data) => setTop({ data }),
      (error) => setTop({ error }),
    )
  }, [api])
  useEffect(load, [load])
  const fallback = (i?.attention.top_posts ?? []).filter((p) => Number(p.views) >= VIEWER_THRESHOLD)
  const rows: Array<{ id: string; excerpt: string; viewers: number; engaged: number | null; rate: number | null }> =
    top.data != null
      ? top.data.posts.map((p) => ({ id: p.id, excerpt: p.excerpt, viewers: p.uniqueViewers, engaged: p.engagedViewers, rate: p.engagementRate }))
      : fallback.map((p) => ({ id: p.id, excerpt: p.excerpt, viewers: p.views, engaged: null, rate: null }))
  const below = top.data?.belowThreshold ?? 0
  const threshold = top.data?.threshold ?? VIEWER_THRESHOLD
  const max = Math.max(1, ...rows.map((r) => r.viewers))
  const empty =
    below > 0
      ? `Your top posts show here once a post reaches ${threshold} viewers. This protects viewers’ privacy.`
      : !i && top.data == null
        ? UNAVAILABLE
        : top.data != null && top.data.posts.length === 0
          ? 'No posts in the last 30 days. Your top posts will show here.'
          : `Your top posts will show here once a post reaches ${threshold} viewers.`
  return (
    <Section title="Top posts" testId="content-insights">
      {top.data === undefined && top.error === undefined ? (
        <Spinner label="Loading your top posts…" />
      ) : top.error !== undefined && rows.length === 0 ? (
        <Message tone="error">{messageFor(top.error)}</Message>
      ) : rows.length === 0 ? (
        <>
          <NotYet>{empty}</NotYet>
          <Next>
            Give each post a topic so people who care about it can find it in Discover.{' '}
            <Link to="/app/new" className="font-semibold text-brand-700 underline">
              Create a post
            </Link>
          </Next>
        </>
      ) : (
        <>
          <ol className="grid gap-3" data-testid="top-posts">
            {rows.map((p, n) => (
              <li key={p.id} data-testid="top-post">
                <Link to={postInsightsPath(p.id)} className="group grid grid-cols-[minmax(0,1fr)] gap-1.5 rounded-2xl px-1 py-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                  <span className="flex items-baseline gap-2">
                    <span className="font-display text-meta font-extrabold text-ink-500" aria-hidden="true">
                      {n + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-semibold text-ink-900 group-hover:underline">{p.excerpt || 'A post without text'}</span>
                    <ChevronRight className="size-4 shrink-0 self-center text-ink-500" aria-hidden="true" />
                  </span>
                  <span className="h-2 rounded-full bg-ink-100" aria-hidden="true">
                    <span className="block h-2 rounded-full bg-brand-600" style={{ width: `${(100 * p.viewers) / max}%` }} />
                  </span>
                  <span className="text-meta text-ink-600">
                    {p.viewers} {p.viewers === 1 ? 'viewer' : 'viewers'}
                    {p.engaged !== null && ` · ${p.engaged} engaged`}
                    {p.rate !== null && ` · ${Math.round(Math.max(0, Math.min(1, p.rate)) * 100)}% engagement`}
                    <span className="sr-only">, see Post insights</span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
          {below > 0 && (
            <p className="text-meta text-ink-600" data-testid="top-posts-below">
              {below} {below === 1 ? 'post has' : 'posts have'} fewer than {threshold} viewers, so {below === 1 ? 'it isn’t' : 'they aren’t'} listed.
            </p>
          )}
          <p className="text-meta text-ink-600">Viewers, not views. Total views aren’t measured yet.</p>
        </>
      )}
    </Section>
  )
}

function Bars({ rows }: { rows: Array<[string, number]> }) {
  const max = Math.max(1, ...rows.map(([, n]) => n))
  return (
    <ul className="space-y-2">
      {rows.map(([label, n]) => (
        <li key={label} className="grid grid-cols-[7rem_1fr_2rem] items-center gap-2 text-body">
          <span className="text-ink-800">{label}</span>
          <span className="h-2.5 rounded-full bg-ink-100" aria-hidden="true">
            <span className="block h-2.5 rounded-full bg-brand-600" style={{ width: `${(100 * n) / max}%` }} />
          </span>
          <span className="text-right font-semibold tabular-nums text-ink-900">{n}</span>
        </li>
      ))}
    </ul>
  )
}

function AudienceSection({ i, a }: { i: CreatorInsights | null; a: Audience | null | undefined }) {
  const story = a ? audienceStory(a) : null
  const support = a ? Object.entries(a.supportByChoice).filter(([, n]) => (n ?? 0) > 0) : []
  const att = i?.attention
  if (!i && !a)
    return (
      <Section title="Audience" testId="audience-insight">
        <NotYet>{a === undefined ? 'Loading…' : UNAVAILABLE}</NotYet>
      </Section>
    )
  return (
    <Section title="Audience" testId="audience-insight">
      <Stats
        rows={[
          // Followers and new followers for the chosen period, from the same read as Reach; the audience read adds the rest.
          ['Followers', att ? att.followers : (a?.followerCount ?? 0)],
          [att ? 'New this period' : 'New in 7 days', att ? att.new_followers : (a?.newFollowers7d ?? 0)],
          ['In your Clique', a ? a.cliqueCount : (i?.retention.clique ?? 0)],
          ['Active supporters', a ? a.activeSupporterCount : (i?.retention.active_supporters ?? 0)],
        ]}
      />
      {att && att.new_followers > 0 ? (
        <div>
          <h3 className="mb-2 font-semibold text-ink-900">
            Where your {att.new_followers === 1 ? 'new follower' : `${att.new_followers} new followers`} came from
          </h3>
          <Bars
            rows={Object.entries(att.sources)
              .sort((x, y) => y[1] - x[1])
              .map(([k, n]) => [SOURCE_LABEL[k] ?? k, n])}
          />
        </div>
      ) : (
        <NotYet>Where new followers find you (Discover, search, a post, your profile) appears here once someone follows you.</NotYet>
      )}
      {a && a.supportIntentCount > 0 && (
        <p className="rounded-2xl border border-dashed border-sp-secondary px-3 py-2 text-meta text-ink-800">
          <span className="mr-1.5 rounded-full bg-sp-secondary-tint px-2 py-0.5 text-caption font-bold text-sp-secondary-text">Non-binding</span>
          {a.supportIntentCount} {a.supportIntentCount === 1 ? 'person says they' : 'people say they'} would support your work
          {support.length > 0 && `: ${support.map(([c, n]) => `${n} at ${SUPPORT_LABEL[c as SupportChoice] ?? c}`).join(', ')}`}. Nothing is charged.
        </p>
      )}
      {story ? <MiniSteps story={story} /> : <Next>Post with a topic and share your profile link: followers come from Discover, search and shared posts.</Next>}
    </Section>
  )
}

function ConnectionSection({ i }: { i: CreatorInsights | null }) {
  if (!i)
    return (
      <Section title="Returning followers" testId="retention-face">
        <NotYet>{UNAVAILABLE}</NotYet>
      </Section>
    )
  const r = i.retention
  const story = retentionStory(i)
  return (
    <Section title="Returning followers" testId="retention-face">
      <Stats
        rows={[
          ['Engaged followers this week', r.connections_this_week],
          ['Last week', r.connections_last_week],
          ['Active supporters', r.active_supporters],
          ['Came back 2+ days', r.returning],
        ]}
      />
      <details className="text-meta text-ink-700">
        <summary className="inline-flex min-h-10 cursor-pointer items-center font-semibold text-brand-700">What counts</summary>
        <p className="mt-1">Followers who commented, saved, reposted, shared or opened a post. Reading time isn’t measured yet, so this can only be an undercount.</p>
      </details>
      {r.followers === 0 ? (
        <Next>Connections start with your first followers. Post with a topic so Discover can show your work to people who care about it.</Next>
      ) : (
        <MiniSteps story={story} />
      )}
    </Section>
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
        <SwitchesPanel />
        <GoalsPanel />
        <ActivationPanel />
        <VideoReadinessPanel />
        <PrivacyRequestsPanel />
      </section>
    </div>
  )
}
