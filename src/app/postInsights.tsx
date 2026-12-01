import { useCallback, useEffect, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Eye, RefreshCw } from 'lucide-react'
import { Sheet, Skeleton, buttonClass } from '../components/ui'
import type { AudienceInsights, AudienceSummary, Post } from './api'
import { useAppApi } from './AppApiContext'
import { messageFor } from './api'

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
function useCardInsights(post: Post): [AudienceInsights | null | undefined, (v: AudienceInsights) => void] {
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
  return [v, setV]
}

/** On your own post cards only: the eye count that opens "How this post is doing". */
export function PostViewsButton({ post }: { post: Post }) {
  const [card, setCard] = useCardInsights(post)
  const [open, setOpen] = useState(false)
  if (!post.isMine || !card) return null
  const count = !card.suppressed && card.uniqueViewers !== null ? card.uniqueViewers : null
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={count === null ? 'How this post is doing' : undefined}
        className="ml-auto inline-flex h-10 items-center gap-1.5 rounded-full px-2.5 text-meta font-semibold tabular-nums text-ink-600 transition-colors duration-150 ease-out hover:bg-ink-100 hover:text-ink-900"
        data-testid="post-views"
      >
        <Eye className="size-5" aria-hidden="true" />
        {count !== null && (
          <>
            <span>{compactCount(count)}</span>
            <span className="sr-only">{` ${count === 1 ? 'viewer' : 'viewers'}, see how this post is doing`}</span>
          </>
        )}
      </button>
      <PostInsightsSheet postId={post.id} open={open} onClose={() => setOpen(false)} onLoaded={setCard} />
    </>
  )
}

/** Reads the figures afresh each time it opens, and keeps the card's count in step with them. */
function PostInsightsSheet({ postId, open, onClose, onLoaded }: { postId: string; open: boolean; onClose: () => void; onLoaded: (v: AudienceInsights) => void }) {
  const api = useAppApi()
  const [state, setState] = useState<{ data?: AudienceInsights | null; error?: unknown }>({})
  const load = useCallback(() => {
    setState({})
    api.postInsights(postId).then(
      (data) => {
        setState({ data })
        if (data) onLoaded(data)
      },
      (error) => setState({ error }),
    )
  }, [api, postId, onLoaded])
  useEffect(() => {
    if (open) load()
  }, [open, load])
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="How this post is doing"
      description={VIEW_DEFINITION}
    >
      <div className="grid gap-3" data-testid="post-insights">
        {state.error !== undefined ? (
          <LoadFailed what="this post's insights" error={state.error} retry={load} />
        ) : state.data === undefined ? (
          <FiguresSkeleton />
        ) : state.data === null ? (
          <p className="rounded-media bg-paper px-4 py-3 text-body text-ink-700">Insights aren't available for this post yet.</p>
        ) : (
          <AudienceFigures insights={state.data} subject="this post" />
        )}
        <button type="button" onClick={onClose} className={clsx(buttonClass('tint'), 'w-full')}>
          Close
        </button>
      </div>
    </Sheet>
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
