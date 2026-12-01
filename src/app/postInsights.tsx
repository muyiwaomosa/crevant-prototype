import { useCallback, useEffect, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Eye, Lock, RefreshCw } from 'lucide-react'
import { Skeleton, buttonClass, cardClass } from '../components/ui'
import type { AudienceInsights, AudienceSummary, Post } from './api'
import { useAppApi } from './AppApiContext'
import { messageFor } from './api'
import { actionClass } from './content'

/**
 * Aggregate post intelligence (SP-UX-001 UX-06, package E). Counts only: the
 * server (app_post_insights, app_my_audience_summary) never returns who
 * viewed, and nothing here could show it. Below the server's threshold (5
 * unique viewers) every figure is withheld and only the threshold is said.
 * Before the migration both reads return null and nothing is shown at all.
 */

export const VIEW_DEFINITION =
  'A view counts when at least half of a post is on screen for two seconds, or when someone opens it. Each person counts once, however often they look.'
export const ENGAGED_DEFINITION = 'Engaged viewers commented, saved, shared or watched a video through.'
export const NO_IDENTITIES = 'Totals only. Splitpost never shows who viewed your posts.'

export const fmtCount = (n: number) => n.toLocaleString('en-US')
/** 1,240 → "1.2k" on the card; the sheet always shows the exact figure. */
export function compactCount(n: number) {
  if (n < 1000) return String(n)
  const k = n / 1000
  return `${k >= 10 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')}k`
}
export const ratePct = (r: number) => `${Math.round(Math.max(0, Math.min(1, r)) * 100)}%`

/** Undefined while loading; null where insights don't exist yet (or the read failed). */
function useCardInsights(post: Post): [AudienceInsights | null | undefined] {
  const api = useAppApi()
  const [v, setV] = useState<AudienceInsights | null | undefined>(post.isMine ? undefined : null)
  useEffect(() => {
    if (!post.isMine) return
    let live = true
    api.postInsights(post.id).then(
      (x) => live && setV(x),
      () => live && setV(null),
    )
    return () => {
      live = false
    }
  }, [api, post.id, post.isMine])
  return [v]
}

/** Post Insights, a page of its own (SP-UX-001 r2): reached from the eye on your own post. */
export const postInsightsPath = (postId: string) => `/app/post/${postId}/insights`

/**
 * The eye at the right of the action row, on your own posts only: the
 * verified unique-viewer count (app_post_insights) and, on tap, Post Insights.
 * The server answers only for the creator, so other people's posts show no
 * eye at all. Below the threshold, or where the figure is missing, the eye
 * shows no number: never a 0 for something not counted.
 */
export function PostViewsButton({ post }: { post: Post }) {
  const [card] = useCardInsights(post)
  if (!post.isMine || !card) return null
  const count = !card.suppressed && card.uniqueViewers !== null ? card.uniqueViewers : null
  return (
    <Link
      to={postInsightsPath(post.id)}
      aria-label={count === null ? 'Post insights: how this post is doing' : undefined}
      title="Post insights"
      className={clsx(actionClass, 'ml-auto tabular-nums')}
      data-testid="post-views"
    >
      <Eye className="size-5" aria-hidden="true" />
      {count !== null && (
        <>
          <span>{compactCount(count)}</span>
          <span className="sr-only">{` ${count === 1 ? 'viewer' : 'viewers'}, see Post insights`}</span>
        </>
      )}
    </Link>
  )
}

/**
 * Post Insights (/app/post/:id/insights): "How this post is doing", for the
 * post's creator only. The figures are read afresh on every visit. Anyone
 * else, or a post that is gone, gets a plain reason and no figures; the
 * server refuses them too.
 */
export function PostInsightsPage() {
  const api = useAppApi()
  const { id = '' } = useParams()
  const [post, setPost] = useState<{ data?: Post | null; error?: unknown }>({})
  const [state, setState] = useState<{ data?: AudienceInsights | null; error?: unknown }>({})
  useEffect(() => {
    let live = true
    setPost({})
    api.post(id).then(
      (data) => live && setPost({ data }),
      (error) => live && setPost({ error }),
    )
    return () => {
      live = false
    }
  }, [api, id])
  const mine = post.data?.isMine === true
  const load = useCallback(() => {
    setState({})
    api.postInsights(id).then(
      (data) => setState({ data }),
      (error) => setState({ error }),
    )
  }, [api, id])
  useEffect(() => {
    if (mine) load()
  }, [mine, load])
  const excerpt = post.data ? post.data.body.trim().split(/\n/)[0] : ''
  return (
    <>
      <Link to={`/app/post/${id}`} className="mb-1 inline-flex min-h-10 items-center gap-1 text-body font-semibold text-brand-700" data-testid="post-insights-back">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to the post
      </Link>
      <div className="grid gap-1 pb-3">
        <h1 className="font-display text-title-lg font-extrabold leading-[1.05] tracking-[-0.01em] text-ink-900">Post insights</h1>
        <p className="text-sm text-ink-500">How this post is doing. Only you see this.</p>
      </div>
      <div className={clsx(cardClass, "grid gap-3 p-4")} data-testid="post-insights">
        {post.error !== undefined ? (
          <LoadFailed what="this post" error={post.error} retry={() => window.location.reload()} />
        ) : post.data === undefined ? (
          <FiguresSkeleton />
        ) : post.data === null ? (
          <p className="rounded-media bg-paper px-4 py-3 text-body text-ink-700" data-testid="post-insights-gone">
            This post isn't available. It may have been deleted.
          </p>
        ) : !mine ? (
          <p className="flex items-start gap-2 rounded-media bg-paper px-4 py-3 text-body text-ink-700" data-testid="post-insights-not-yours">
            <Lock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            Only the person who posted it can see a post's insights.
          </p>
        ) : (
          <>
            {excerpt && (
              <p className="m-0 line-clamp-2 text-meta text-sp-muted" data-testid="post-insights-excerpt">
                {excerpt}
              </p>
            )}
            <p className="m-0 text-meta text-ink-600">{VIEW_DEFINITION}</p>
            {state.error !== undefined ? (
              <LoadFailed what="this post's insights" error={state.error} retry={load} />
            ) : state.data === undefined ? (
              <FiguresSkeleton />
            ) : state.data === null ? (
              <p className="rounded-media bg-paper px-4 py-3 text-body text-ink-700">Insights aren't available for this post yet.</p>
            ) : (
              <AudienceFigures insights={state.data} subject="this post" />
            )}
          </>
        )}
      </div>
      <p className="mt-4 text-meta text-ink-600">
        All your posts together, and your audience, are in{' '}
        <Link to="/app/insights" className="font-semibold text-brand-700 underline">
          Insights
        </Link>
        .
      </p>
    </>
  )
}

function LoadFailed({ what, error, retry }: { what: string; error: unknown; retry: () => void }) {
  return (
    <div role="alert" className="rounded-media bg-danger-tint px-4 py-3 text-body text-ink-900">
      <p className="font-semibold">Couldn't load {what}.</p>
      <p className="mt-0.5 text-meta text-ink-700">{messageFor(error)}</p>
      <button type="button" onClick={retry} className={clsx(buttonClass('secondary', 'sm'), 'mt-2')}>
        <RefreshCw className="size-4" aria-hidden="true" /> Try again
      </button>
    </div>
  )
}

/** The loading state has the figures' exact shape, so nothing moves when they arrive. */
function FiguresSkeleton() {
  return (
    <div role="status" aria-label="Loading insights" className="space-y-3">
      <div className="grid grid-cols-2 gap-2.5">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-[66px] rounded-[14px] border border-hairline px-3 py-2.5">
            <Skeleton height={22} width="45%" />
            <Skeleton height={10} width="75%" className="mt-2.5" />
          </div>
        ))}
      </div>
      <Skeleton height={112} className="rounded-media" />
    </div>
  )
}

/** Shown in place of every figure below the threshold. */
export function BelowThreshold({ threshold, subject }: { threshold: number; subject: string }) {
  return (
    <div className="flex items-start gap-3 rounded-media bg-paper px-4 py-3.5 ring-1 ring-hairline" data-testid="insights-suppressed">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700" aria-hidden="true">
        <Eye className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="text-body font-semibold text-ink-900">
          Insights appear once {threshold} people have viewed {subject}
        </p>
        <p className="mt-0.5 text-meta text-ink-600">Small numbers could tell you who looked, so nothing is shown until then.</p>
      </div>
    </div>
  )
}

/**
 * The figures, in the preview's views sheet language (.stat-grid, .stat):
 * hairline tiles with the number above a 12px muted label. The follower and
 * Clique splits use the same tiles (status at the time of viewing).
 */
export function AudienceFigures({ insights, subject }: { insights: AudienceInsights; subject: string }) {
  if (insights.suppressed || insights.uniqueViewers === null) return <BelowThreshold threshold={insights.threshold} subject={subject} />
  return <Figures i={insights} unique={insights.uniqueViewers} />
}

function Figures({ i, unique }: { i: AudienceInsights; unique: number }) {
  const n = (v: number | null) => Math.max(0, v ?? 0)
  return (
    <div className="grid gap-3" data-testid="audience-figures">
      <dl className="grid grid-cols-2 gap-2.5">
        <Figure label="Unique viewers" value={fmtCount(unique)} testId="figure-unique" />
        <Figure label="Engaged viewers" value={fmtCount(n(i.engagedViewers))} testId="figure-engaged" />
        <Figure label="Viewed without interacting" value={fmtCount(n(i.passiveViewers))} testId="figure-passive" />
        <Figure label="Engagement rate" value={ratePct(i.engagementRate ?? 0)} testId="figure-rate" />
      </dl>
      <p className="text-caption text-sp-muted">Who they were, at the time they viewed:</p>
      <dl className="grid grid-cols-2 gap-2.5" data-testid="audience-splits">
        <Figure label="Followers" value={fmtCount(n(i.followerViewers))} testId="split-followers" />
        <Figure label="Not following you" value={fmtCount(n(i.nonFollowerViewers))} testId="split-others" />
        <Figure label="In your Clique" value={fmtCount(n(i.cliqueViewers))} testId="split-clique" />
        <Figure label="Everyone else" value={fmtCount(n(i.generalViewers))} testId="split-general" />
      </dl>
      <p className="m-0 text-caption text-sp-muted">
        {ENGAGED_DEFINITION} The engagement rate is engaged viewers ÷ unique viewers. {NO_IDENTITIES}
      </p>
    </div>
  )
}

function Figure({ label, value, testId }: { label: string; value: ReactNode; testId: string }) {
  return (
    // The preview's .stat: dt before dd (the list's order), the number shown above its label.
    <div className="flex flex-col-reverse justify-end rounded-[14px] border border-hairline px-3 py-2.5" data-testid={testId}>
      <dt className="text-caption text-sp-muted">{label}</dt>
      <dd className="font-display text-title font-extrabold tabular-nums text-sp-ink">{value}</dd>
    </div>
  )
}

/**
 * Insights: "Audience, last 30 days" across the member's own posts, with the
 * same figures and threshold. Nothing at all before the migration.
 */
export function AudienceSummarySection({ renderSection }: { renderSection: (body: ReactNode) => ReactNode }) {
  const api = useAppApi()
  const [state, setState] = useState<{ data?: AudienceSummary | null; error?: unknown }>({})
  const load = useCallback(() => {
    setState({})
    api.myAudienceSummary(30).then(
      (data) => setState({ data }),
      (error) => setState({ error }),
    )
  }, [api])
  useEffect(load, [load])
  // Nothing until the server answers: before the migration the section never appears (no flash of a skeleton).
  if (state.data === null || (state.data === undefined && state.error === undefined)) return null
  return (
    <>
      {renderSection(
        state.error !== undefined ? (
          <LoadFailed what="your audience figures" error={state.error} retry={load} />
        ) : state.data === undefined ? (
          <FiguresSkeleton />
        ) : (
          <div className="space-y-3" data-testid="audience-summary">
            <p className="text-meta text-ink-600">
              {state.data.posts === 0
                ? 'Across your posts from the last 30 days. You haven’t posted in that time yet.'
                : `Across your ${state.data.posts === 1 ? 'post' : `${fmtCount(state.data.posts)} posts`} from the last ${state.data.days || 30} days. ${VIEW_DEFINITION}`}
            </p>
            <AudienceFigures insights={state.data} subject="your posts from the last 30 days" />
          </div>
        ),
      )}
    </>
  )
}
