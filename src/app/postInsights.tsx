import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import clsx from 'clsx'
import { createPortal } from 'react-dom'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Clock, Eye, Info, Lock, RefreshCw } from 'lucide-react'
import { Sheet, Skeleton, buttonClass, cardClass } from '../components/ui'
import type { AudienceInsights, Post, PostInsightsDetail, VideoAttention } from './api'
import { useAppApi } from './AppApiContext'
import { messageFor } from './api'
import { actionClass } from './content'
import { MeterRows, Ring, SplitBar, TimelineBars } from './insightCharts'
import { NavBack } from './navigation'
import { usePostLayout } from './postTopics'

/**
 * Post Insights (SP-UX-001 UX-06, extended by UX-24 Phase 1): aggregate
 * figures only. The server (app_post_insights_detail, falling back to
 * app_post_insights, and app_my_audience_summary) never returns who viewed,
 * and nothing here could show it. Below the server's threshold (5 unique
 * viewers) every figure is withheld and only the reason is said. A figure the
 * server doesn't record (total views, how someone found the post, viewing
 * time) reads "Not measured yet", never 0. Copy: docs/sp-ux-001/copy-register.md
 * (I1 to I10, N6), pending founder approval.
 */

export const VIEW_DEFINITION = 'People reached: each person who saw at least half the post on screen, or opened it. Each person counts once.'
export const ENGAGED_DEFINITION = 'People engaged: each person who liked, commented, saved, reposted, shared or watched through. Each person counts once.'
/** app_post_insights (the fallback) doesn't count likes as engagement. */
export const ENGAGED_DEFINITION_BASIC = 'People engaged: each person who commented, saved, reposted, shared or watched through. Each person counts once.'
export const SHARE_TAPS_DEFINITION = "Taps on Share outside Splitpost. A tap doesn't mean the share was sent."
export const NO_IDENTITIES = 'Totals only. We never show who viewed.'
export const NOT_MEASURED = 'Not measured yet'
/** Measured by the server, but not returned before the refinement migration (the fallback read). */
export const NOT_AVAILABLE = 'Not available yet'

export const fmtCount = (n: number) => n.toLocaleString('en-US')
/** 1,240 → "1.2k" on the card; the page always shows the exact figure. */
export function compactCount(n: number) {
  if (n < 1000) return String(n)
  const k = n / 1000
  return `${k >= 10 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')}k`
}
export const ratePct = (r: number) => `${Math.round(Math.max(0, Math.min(1, r)) * 100)}%`

/** 83,500 ms → "1:24"; 3,725,000 → "1:02:05". Estimates only (first watches). */
export function watchTime(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/** Undefined while loading; null where insights don't exist yet (or the read failed). */
function useCardInsights(post: Post, enabled: boolean): [AudienceInsights | null | undefined] {
  const api = useAppApi()
  const [v, setV] = useState<AudienceInsights | null | undefined>(enabled ? undefined : null)
  useEffect(() => {
    if (!enabled) return
    let live = true
    api.postInsights(post.id).then(
      (x) => live && setV(x),
      () => live && setV(null),
    )
    return () => {
      live = false
    }
  }, [api, post.id, enabled])
  return [v]
}

/**
 * Viewer counts for every card on screen (UX-23, decision F3), fetched in
 * batches like the cards' other details: each card asks for its post, the
 * store waits 25 ms, then reads up to 100 posts in one call
 * (app_post_viewer_counts). One store per API, so no provider is needed; a
 * count is kept for two minutes. The server answers only for posts the
 * member may see, and only at 5 viewers or more.
 */
type ViewerCountState = { available: boolean | undefined; counts: Map<string, { n: number | null; at: number }> }
type ViewerCountStore = ViewerCountState & { request(id: string): void; subscribe(fn: () => void): () => void }
const VIEWER_COUNT_TTL_MS = 120_000
const viewerStores = new WeakMap<object, ViewerCountStore>()

function viewerCountStore(api: ReturnType<typeof useAppApi>): ViewerCountStore {
  const known = viewerStores.get(api)
  if (known) return known
  const queue = new Set<string>()
  const listeners = new Set<() => void>()
  let timer: ReturnType<typeof setTimeout> | null = null
  const store: ViewerCountStore = {
    available: undefined,
    counts: new Map(),
    request(id) {
      const have = store.counts.get(id)
      if (store.available === false || queue.has(id) || (have && Date.now() - have.at < VIEWER_COUNT_TTL_MS)) return
      queue.add(id)
      timer ??= setTimeout(flush, 25)
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
  }
  async function flush() {
    timer = null
    const ids = [...queue]
    queue.clear()
    try {
      const got = await api.postViewerCounts(ids)
      if (got === null) store.available = false
      else {
        store.available = true
        const at = Date.now()
        for (const id of ids) store.counts.set(id, { n: got[id] ?? null, at })
      }
    } catch {
      // A count is an extra: the card still shows, without one.
    }
    for (const fn of listeners) fn()
  }
  viewerStores.set(api, store)
  return store
}

/**
 * The unique-viewer count of one post: a number (5 or more), null where there
 * is none to show (below 5, not visible, or the read failed), undefined while
 * loading; `available` is false before the migration.
 */
export function useViewerCount(postId: string): { count: number | null | undefined; available: boolean | undefined } {
  const api = useAppApi()
  const store = viewerCountStore(api)
  const [, bump] = useState(0)
  useEffect(() => store.subscribe(() => bump((v) => v + 1)), [store])
  useEffect(() => store.request(postId), [store, postId])
  return { count: store.counts.get(postId)?.n, available: store.available }
}

/** "1 viewer" is impossible (5 or more), but the words stay right for any number. */
export const viewersLabel = (n: number) => `${fmtCount(n)} ${n === 1 ? 'viewer' : 'viewers'}`

/** Post Insights, a page of its own (SP-UX-001 r2): reached from the eye on your own post. */
export const postInsightsPath = (postId: string) => `/app/post/${postId}/insights`

/**
 * Where the eye sits. bar: the action row, as before (ux13_post_layout off).
 * SP-UX-002 v1.3 S2 (decision 2), with the switch on: media, a pill in the
 * bottom-left corner of the picture or video (the caller places it); panel,
 * the same pill at the bottom-left of a text post's panel; preview, the pill
 * on a preview card, a plain label there because the whole card opens the
 * post (preview-text: on a text preview's panel). Same data, threshold and
 * words in every placement.
 */
export type ViewsPlacement = 'bar' | 'media' | 'panel' | 'preview' | 'preview-text'
const pillClass: Record<Exclude<ViewsPlacement, 'bar'>, string> = {
  media: 'inline-flex h-7 items-center gap-[5px] rounded-full bg-brand-900/65 pl-2 pr-2.5 text-caption font-[650] text-paper tabular-nums',
  panel: 'inline-flex h-[26px] items-center gap-[5px] self-start rounded-full bg-ink-100 pl-[7px] pr-[9px] text-caption font-[650] text-ink-600 tabular-nums',
  preview: 'inline-flex h-[26px] items-center gap-[5px] rounded-full bg-brand-900/65 pl-[7px] pr-[9px] text-caption font-[650] text-paper tabular-nums',
  'preview-text': 'inline-flex h-[26px] items-center gap-[5px] rounded-full bg-ink-100 pl-[7px] pr-[9px] text-caption font-[650] text-ink-600 tabular-nums',
}

/**
 * The eye at the right of the action row (UX-23, decision F3, approved Dec
 * 1). Every member who may see the post sees its unique viewers once there
 * are 5 or more (app_post_viewer_counts): "48 viewers", never "views", never
 * a 0. On your own posts the eye is a link to Post Insights (creator only),
 * with the number when there is one. On other members' posts it is a plain
 * label (nothing to tap), and below 5 viewers it isn't shown at all. Before
 * the migration, your own posts fall back to app_post_insights and other
 * posts show no eye.
 */
export function PostViewsButton({ post, placement = 'bar' }: { post: Post; placement?: ViewsPlacement }) {
  const { count, available } = useViewerCount(post.id)
  const layout = usePostLayout()
  const [sheetOpen, setSheetOpen] = useState(false)
  const inPreview = placement === 'preview' || placement === 'preview-text'
  const [card] = useCardInsights(post, post.isMine && !inPreview && available === false)
  const pill = placement === 'bar' ? null : pillClass[placement]
  const eye = <Eye className={pill ? 'size-[15px]' : 'size-5'} strokeWidth={pill ? 2.2 : undefined} aria-hidden="true" />
  if (post.isMine && !inPreview) {
    const fallback = available === false && card && !card.suppressed && card.uniqueViewers !== null ? card.uniqueViewers : null
    const n = available === false ? fallback : (count ?? null)
    if (available === false && !card) return null
    if (layout) {
      // SP-UX-002 v1.3 journey 10 (approved prototype, "Views on your post"):
      // the eye on your own post first explains what the public number means,
      // and the sheet's Open Insights goes on to Post insights.
      return (
        <>
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            aria-haspopup="dialog"
            aria-label={n === null ? 'Views on your post: what this number means' : undefined}
            title="Views on your post"
            className={pill ? clsx(pill, 'pointer-events-auto hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-300') : clsx(actionClass, 'ml-auto tabular-nums')}
            data-testid="post-views"
            data-placement={pill ? placement : undefined}
          >
            {eye}
            {n !== null && (
              <>
                <span aria-hidden="true">{compactCount(n)}</span>
                <span className="sr-only">{`${viewersLabel(n)}, what this number means`}</span>
              </>
            )}
          </button>
          <ViewsSheet open={sheetOpen} onClose={() => setSheetOpen(false)} postId={post.id} viewers={n} />
        </>
      )
    }
    return (
      <Link
        to={postInsightsPath(post.id)}
        aria-label={n === null ? 'Post insights: how this post is doing' : undefined}
        title="Post insights"
        className={pill ? clsx(pill, 'pointer-events-auto hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-300') : clsx(actionClass, 'ml-auto tabular-nums')}
        data-testid="post-views"
        data-placement={pill ? placement : undefined}
      >
        {eye}
        {n !== null && (
          <>
            <span>{compactCount(n)}</span>
            <span className="sr-only">{` ${n === 1 ? 'viewer' : 'viewers'}, see Post insights`}</span>
          </>
        )}
      </Link>
    )
  }
  if (typeof count !== 'number') return null
  return (
    <span
      className={pill ?? clsx(actionClass, 'ml-auto cursor-default tabular-nums hover:bg-transparent')}
      title={viewersLabel(count)}
      data-testid="post-views"
      data-placement={pill ? placement : undefined}
    >
      {eye}
      <span aria-hidden="true">{compactCount(count)}</span>
      <span className="sr-only">{viewersLabel(count)}</span>
    </span>
  )
}

export const VIEWS_EXPLAINED_PUBLIC = 'Everyone sees this number. It counts each member once, and never shows who viewed.'
export const VIEWS_EXPLAINED_QUALIFIED =
  "Qualified views, the ones that can earn Connection Points, are counted separately under stricter rules. They aren't shown here."
export const FEWER_THAN_THRESHOLD = 'Fewer than 5 viewers so far'

/**
 * "Views on your post" (SP-UX-002 v1.3 journey 10, approved prototype): the
 * public number in large type, or, below the 5-viewer threshold, a line saying
 * so (never 0 or a smaller number); what the number means; and Open Insights.
 */
function ViewsSheet({ open, onClose, postId, viewers }: { open: boolean; onClose: () => void; postId: string; viewers: number | null }) {
  if (!open) return null
  // Portalled: the eye sits in the media's overlay (pointer-events-none, inside the card), and the sheet must not inherit that.
  return createPortal(
    <Sheet open={open} onClose={onClose} title="Views on your post" testId="views-sheet">
      <div className="flex flex-col gap-2.5">
        {viewers !== null ? (
          <p className="font-display text-display font-extrabold leading-none tabular-nums text-brand-900" data-testid="views-sheet-count">
            {fmtCount(viewers)}
            <span className="sr-only">{` ${viewers === 1 ? 'viewer' : 'viewers'}`}</span>
          </p>
        ) : (
          <p className="text-body font-semibold text-ink-900" data-testid="views-sheet-count">
            {FEWER_THAN_THRESHOLD}
          </p>
        )}
        <div className="flex flex-col gap-2.5 text-sm leading-normal text-ink-700" data-testid="views-explained">
          <p>{VIEWS_EXPLAINED_PUBLIC}</p>
          <p>{VIEWS_EXPLAINED_QUALIFIED}</p>
        </div>
        <Link
          to={postInsightsPath(postId)}
          onClick={onClose}
          className="mt-1 flex min-h-11 items-center justify-center rounded-full border border-brand-200 bg-card text-sm font-semibold text-brand-600 hover:bg-brand-50"
          data-testid="views-sheet-insights"
        >
          Open Insights
        </Link>
      </div>
    </Sheet>,
    document.body,
  )
}

// ---------------------------------------------------------------------------
// One shape for both reads (pure, tested).

export type InsightsModel = {
  /** detail: app_post_insights_detail; basic: app_post_insights (before the refinement migration). */
  source: 'detail' | 'basic'
  suppressed: boolean
  threshold: number
  kind: 'video' | 'photo' | 'text'
  overview: {
    viewers: number | null
    engaged: number | null
    viewedOnly: number | null
    rate: number | null
    likes: number | null
    comments: number | null
    saves: number | null
    reposts: number | null
    shareTaps: number | null
  }
  audience: {
    followers: number | null
    notFollowing: number | null
    clique: number | null
    notClique: number | null
    newViewers: number | null
    returning: number | null
  }
  /** Video first-watch estimates (detail only); null where not returned. */
  video: VideoAttention | null
}

const kindOf = (post: Post, server: string | null): InsightsModel['kind'] => {
  const k = server ?? post.media?.kind ?? null
  return k === 'video' ? 'video' : k === 'photo' ? 'photo' : 'text'
}

export function modelFromDetail(d: PostInsightsDetail, post: Post): InsightsModel {
  const o = d.overview
  const a = d.audience
  const suppressed = d.suppressed || o.uniqueViewers === null
  return {
    source: 'detail',
    suppressed,
    threshold: d.threshold,
    kind: kindOf(post, d.mediaKind),
    overview: {
      viewers: o.uniqueViewers,
      engaged: o.engagedViewers,
      viewedOnly: o.passiveViewers,
      rate: o.engagementRate,
      likes: o.likes,
      comments: o.comments,
      saves: o.saves,
      reposts: o.reposts,
      shareTaps: o.shareTaps,
    },
    audience: {
      followers: a.existingConnectionViewers,
      notFollowing: a.discoveryViewers,
      clique: a.cliqueViewers,
      notClique: a.generalViewers,
      newViewers: a.newViewers,
      returning: a.returningViewers,
    },
    video: d.attention.video,
  }
}

export function modelFromBasic(i: AudienceInsights, post: Post): InsightsModel {
  const suppressed = i.suppressed || i.uniqueViewers === null
  return {
    source: 'basic',
    suppressed,
    threshold: i.threshold,
    kind: kindOf(post, null),
    overview: {
      viewers: i.uniqueViewers,
      engaged: i.engagedViewers,
      viewedOnly: i.passiveViewers,
      rate: i.engagementRate,
      // The post itself carries its likes and comments; saves, reposts and taps on Share need the detail read.
      likes: suppressed ? null : post.likeCount,
      comments: suppressed ? null : post.commentCount,
      saves: null,
      reposts: null,
      shareTaps: null,
    },
    audience: {
      followers: i.followerViewers,
      notFollowing: i.nonFollowerViewers,
      clique: i.cliqueViewers,
      notClique: i.generalViewers,
      newViewers: null,
      returning: null,
    },
    video: null,
  }
}

// ---------------------------------------------------------------------------
// The page.

type ViewId = 'overview' | 'audience' | 'attention'
const VIEWS: Array<{ id: ViewId; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'audience', label: 'Audience' },
  { id: 'attention', label: 'Attention' },
]

/**
 * Post Insights (/app/post/:id/insights), for the post's creator only. The
 * figures are read afresh on every visit: the detail read first, the original
 * read where the detail isn't deployed. Anyone else, or a post that is gone,
 * gets a plain reason and no figures; the server refuses them too.
 */
export function PostInsightsPage() {
  const api = useAppApi()
  const { id = '' } = useParams()
  const [post, setPost] = useState<{ data?: Post | null; error?: unknown }>({})
  const [state, setState] = useState<{ data?: InsightsModel | null; error?: unknown }>({})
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
  const mine = post.data?.isMine === true ? post.data : null
  const load = useCallback(() => {
    if (!mine) return
    setState({})
    api.postInsightsDetail(mine.id).then(
      async (detail) => {
        if (detail) return setState({ data: modelFromDetail(detail, mine) })
        const basic = await api.postInsights(mine.id)
        setState({ data: basic ? modelFromBasic(basic, mine) : null })
      },
      (error) => setState({ error }),
    ).catch((error) => setState({ error }))
  }, [api, mine])
  useEffect(() => {
    load()
  }, [load])
  const excerpt = post.data ? post.data.body.trim().split(/\n/)[0] : ''
  return (
    <>
      <NavBack parent={`/app/post/${id}`}>
        <Link to={`/app/post/${id}`} className="mb-1 inline-flex min-h-10 items-center gap-1 text-body font-semibold text-brand-700" data-testid="post-insights-back">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to the post
        </Link>
      </NavBack>
      <div className="grid gap-1 pb-3">
        <h1 className="font-display text-title-lg font-extrabold leading-[1.05] tracking-[-0.01em] text-ink-900">Post insights</h1>
        <p className="text-sm text-ink-500">Only you see this.</p>
      </div>
      <div className="grid gap-3" data-testid="post-insights">
        {post.error !== undefined ? (
          <div className={clsx(cardClass, 'p-4')}>
            <LoadFailed what="this post" error={post.error} retry={() => window.location.reload()} />
          </div>
        ) : post.data === undefined ? (
          <div className={clsx(cardClass, 'p-4')}>
            <FiguresSkeleton />
          </div>
        ) : post.data === null ? (
          <p className={clsx(cardClass, 'px-4 py-3 text-body text-ink-700')} data-testid="post-insights-gone">
            This post isn't available. It may have been deleted.
          </p>
        ) : !mine ? (
          <p className={clsx(cardClass, 'flex items-start gap-2 px-4 py-3 text-body text-ink-700')} data-testid="post-insights-not-yours">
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
            {state.error !== undefined ? (
              <div className={clsx(cardClass, 'p-4')}>
                <LoadFailed what="this post's insights" error={state.error} retry={load} />
              </div>
            ) : state.data === undefined ? (
              <div className={clsx(cardClass, 'p-4')}>
                <FiguresSkeleton />
              </div>
            ) : state.data === null ? (
              <p className={clsx(cardClass, 'px-4 py-3 text-body text-ink-700')} data-testid="post-insights-unavailable">
                Insights aren't available for this post yet.
              </p>
            ) : (
              <InsightViews m={state.data} />
            )}
            <p className="m-0 flex items-center gap-1.5 text-meta text-ink-600" data-testid="no-identities">
              <Lock className="size-3.5 shrink-0" aria-hidden="true" />
              {NO_IDENTITIES}
            </p>
          </>
        )}
      </div>
      <p className="mt-4 text-meta text-ink-600">
        All your posts together are in{' '}
        <Link to="/app/insights" className="font-semibold text-brand-700 underline">
          Insights
        </Link>
        .
      </p>
    </>
  )
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Full-width views side by side that snap as you swipe (touch), with tabs as the accessible way between them
 * (click, or the arrow keys, Home and End) and page indicators under them. Only the current view is reachable by
 * keyboard and screen readers; with reduced motion the switch is instant. Post insights (Overview, Audience,
 * Attention) and the Insights hub (Overview, Audience, Content, SP-UX-003 UX-07) both use it. Test ids carry the
 * prefix: `${prefix}-views`, `${prefix}-tabs`, `${prefix}-track`, `${prefix}-view-${id}`, `${prefix}-dots`.
 */
export function SwipeViews({
  views,
  label,
  prefix,
  initial,
  panelClassName,
  data,
}: {
  views: ReadonlyArray<{ id: string; label: string; body: ReactNode }>
  label: string
  prefix: string
  initial?: string
  panelClassName?: string
  data?: Record<string, string>
}) {
  const base = useId()
  const [active, setActive] = useState(Math.max(0, views.findIndex((v) => v.id === initial)))
  const track = useRef<HTMLDivElement>(null)
  const tabs = useRef<Array<HTMLButtonElement | null>>([])
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null)
  const count = views.length
  const scrollTo = (i: number) => {
    const el = track.current
    if (el && typeof el.scrollTo === 'function') el.scrollTo({ left: i * el.clientWidth, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  }
  const go = (i: number, focus = false) => {
    const n = (i + count) % count
    setActive(n)
    scrollTo(n)
    if (focus) tabs.current[n]?.focus()
  }
  // A swipe ends on a view: the tabs follow once the scroll settles.
  const onScroll = () => {
    if (settle.current) clearTimeout(settle.current)
    settle.current = setTimeout(() => {
      const el = track.current
      if (!el || el.clientWidth === 0) return
      const i = Math.round(el.scrollLeft / el.clientWidth)
      if (i >= 0 && i < count) setActive(i)
    }, 90)
  }
  useEffect(
    () => () => {
      if (settle.current) clearTimeout(settle.current)
    },
    [],
  )
  // Keep the current view in place when the width changes (rotation, resizing).
  useEffect(() => {
    const onResize = () => {
      const el = track.current
      if (el) el.scrollLeft = active * el.clientWidth
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [active])
  function onKey(e: KeyboardEvent) {
    if (e.key === 'ArrowRight') go(active + 1, true)
    else if (e.key === 'ArrowLeft') go(active - 1, true)
    else if (e.key === 'Home') go(0, true)
    else if (e.key === 'End') go(count - 1, true)
    else return
    e.preventDefault()
  }
  const attrs = Object.fromEntries(Object.entries(data ?? {}).map(([k, v]) => [`data-${k}`, v]))
  return (
    <div className="grid gap-3" data-testid={`${prefix}-views`} {...attrs}>
      <div role="tablist" aria-label={label} onKeyDown={onKey} className="flex gap-1 rounded-full bg-ink-100/80 p-1" data-testid={`${prefix}-tabs`}>
        {views.map((v, i) => (
          <button
            key={v.id}
            ref={(el) => {
              tabs.current[i] = el
            }}
            id={`${base}-tab-${v.id}`}
            role="tab"
            type="button"
            aria-selected={active === i}
            aria-controls={`${base}-panel-${v.id}`}
            tabIndex={active === i ? 0 : -1}
            onClick={() => go(i)}
            className={clsx(
              'flex h-10 min-w-0 flex-1 items-center justify-center rounded-full px-2 text-sm font-semibold transition-colors motion-reduce:transition-none',
              active === i ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-600 hover:text-ink-900',
            )}
          >
            {v.label}
          </button>
        ))}
      </div>
      <div ref={track} onScroll={onScroll} className="no-scrollbar relative flex snap-x snap-mandatory items-start overflow-x-auto overscroll-x-contain" data-testid={`${prefix}-track`}>
        {views.map((v, i) => (
          <section
            key={v.id}
            id={`${base}-panel-${v.id}`}
            role="tabpanel"
            aria-labelledby={`${base}-tab-${v.id}`}
            aria-hidden={active !== i}
            inert={active !== i}
            tabIndex={active === i ? 0 : -1}
            className={clsx('relative w-full shrink-0 snap-start snap-always outline-none focus-visible:ring-2 focus-visible:ring-brand-500', panelClassName)}
            data-testid={`${prefix}-view-${v.id}`}
          >
            {v.body}
          </section>
        ))}
      </div>
      <div className="flex justify-center gap-1.5" aria-hidden="true" data-testid={`${prefix}-dots`}>
        {views.map((v, i) => (
          <span
            key={v.id}
            className={clsx('h-1.5 rounded-full transition-all motion-reduce:transition-none', active === i ? 'w-5 bg-brand-600' : 'w-1.5 bg-ink-200')}
            data-testid={`${prefix}-dot`}
            data-active={active === i ? 'true' : 'false'}
          />
        ))}
      </div>
    </div>
  )
}

/** Post insights' three views; below the threshold every view gives the reason and no figure. */
export function InsightViews({ m, initial = 'overview' }: { m: InsightsModel; initial?: ViewId }) {
  const body: Record<ViewId, ReactNode> = {
    overview: <OverviewView m={m} />,
    audience: <AudienceView m={m} />,
    attention: <AttentionView m={m} />,
  }
  return (
    <SwipeViews
      prefix="insight"
      label="Post insights views"
      initial={initial}
      data={{ source: m.source }}
      panelClassName={clsx(cardClass, 'p-4')}
      views={VIEWS.map((v) => ({ id: v.id, label: v.label, body: m.suppressed ? <BelowThreshold threshold={m.threshold} /> : body[v.id] }))}
    />
  )
}

/** A figure tile: the number above its label. A missing figure says why, in words, never 0. */
function Tile({ label, value, testId, missing = NOT_MEASURED }: { label: string; value: string | null; testId: string; missing?: string }) {
  return (
    <div className="flex flex-col-reverse justify-end rounded-[14px] border border-hairline px-3 py-2.5" data-testid={testId}>
      <dt className="text-caption text-sp-muted">{label}</dt>
      {value === null ? (
        <dd className="py-1 text-meta font-semibold text-ink-600" data-testid="not-measured">
          {missing}
        </dd>
      ) : (
        <dd className="font-display text-title font-extrabold tabular-nums text-sp-ink">{value}</dd>
      )}
    </div>
  )
}

function Definition({ children }: { children: ReactNode }) {
  return (
    <details className="group text-meta text-ink-700" data-testid="how-we-count">
      <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1.5 font-semibold text-brand-700 [&::-webkit-details-marker]:hidden">
        <Info className="size-4" aria-hidden="true" /> How we count
      </summary>
      <div className="mt-1 grid gap-1 rounded-media bg-paper px-3 py-2.5">{children}</div>
    </details>
  )
}

const missingFor = (m: InsightsModel) => (m.source === 'basic' ? NOT_AVAILABLE : NOT_MEASURED)
const num = (v: number | null) => (v === null ? null : fmtCount(v))

function OverviewView({ m }: { m: InsightsModel }) {
  const o = m.overview
  const missing = missingFor(m)
  return (
    <div className="grid gap-4" data-testid="audience-figures">
      <div className="flex items-center gap-4">
        <Ring share={o.rate ?? 0} testId="engagement-ring" />
        <dl className="grid min-w-0 flex-1 gap-1">
          <div className="flex flex-col-reverse" data-testid="figure-rate">
            <dt className="text-meta text-sp-muted">Engagement rate</dt>
            <dd className="font-display text-title-lg font-extrabold tabular-nums leading-none text-sp-ink">{o.rate === null ? NOT_MEASURED : ratePct(o.rate)}</dd>
          </div>
        </dl>
      </div>
      <dl className="grid grid-cols-3 gap-2">
        <Tile label="People reached" value={num(o.viewers)} testId="figure-unique" />
        <Tile label="People engaged" value={num(o.engaged)} testId="figure-engaged" />
        <Tile label="Viewed only" value={num(o.viewedOnly)} testId="figure-passive" />
      </dl>
      <div className="grid gap-2">
        <h3 className="text-meta font-bold text-ink-900">What people did</h3>
        <MeterRows
          testId="overview-actions"
          rows={[
            { key: 'likes', label: 'Likes', value: o.likes, missing },
            { key: 'comments', label: 'Comments', value: o.comments, missing },
            { key: 'reposts', label: 'Reposts', value: o.reposts, missing },
            { key: 'share-taps', label: 'Taps on Share', value: o.shareTaps, missing },
            { key: 'saves', label: 'Saves', value: o.saves, missing },
          ]}
        />
      </div>
      <dl className="grid grid-cols-2 gap-2.5" data-testid="overview-not-measured">
        {/* Not recorded anywhere yet (docs/SP-UX-001.md 10.2, O2 and O11): words, never a 0. */}
        <Tile label="Total views" value={null} testId="figure-total-views" />
        <Tile label="Engagement after a share or repost" value={null} testId="figure-downstream" />
      </dl>
      <Definition>
        <p>{VIEW_DEFINITION}</p>
        <p>{m.source === 'detail' ? ENGAGED_DEFINITION : ENGAGED_DEFINITION_BASIC} Engagement rate: people engaged ÷ people reached.</p>
        <p>{SHARE_TAPS_DEFINITION}</p>
        {/* Decision F3 vocabulary: viewers (each person once) are measured; total views are not. */}
        <p data-testid="total-views-note">Total views and reading time: {NOT_MEASURED}.</p>
      </Definition>
    </div>
  )
}

function Pair({ title, left, right, testId, missing }: { title: string; left: [string, number | null]; right: [string, number | null]; testId: string; missing: string }) {
  return (
    <div className="grid gap-1.5" data-testid={testId}>
      <h3 className="text-meta font-bold text-ink-900">{title}</h3>
      {left[1] === null || right[1] === null ? (
        <p className="text-meta text-sp-muted" data-testid="not-measured">
          {missing}
        </p>
      ) : (
        <SplitBar left={{ label: left[0], value: left[1] }} right={{ label: right[0], value: right[1] }} />
      )}
    </div>
  )
}

function AudienceView({ m }: { m: InsightsModel }) {
  const a = m.audience
  const missing = missingFor(m)
  return (
    <div className="grid gap-4" data-testid="audience-splits">
      <p className="text-meta text-ink-600">When they viewed</p>
      <Pair title="Following you" left={['Followers', a.followers]} right={['Not following', a.notFollowing]} testId="split-follow" missing={missing} />
      <Pair title="Your Clique" left={['In your Clique', a.clique]} right={['Not in your Clique', a.notClique]} testId="split-clique" missing={missing} />
      <Pair title="New to your posts or returning" left={['New to your posts', a.newViewers]} right={['Seen your posts before', a.returning]} testId="split-new" missing={missing} />
      <Pair title="Engaged or viewed only" left={['Engaged', m.overview.engaged]} right={['Viewed only', m.overview.viewedOnly]} testId="split-engaged" missing={missing} />
      <div className="grid gap-1" data-testid="audience-surface">
        <h3 className="text-meta font-bold text-ink-900">How they found it</h3>
        <p className="text-meta text-sp-muted" data-testid="not-measured">
          {NOT_MEASURED}. Discover, search, a profile or a link aren't told apart yet.
        </p>
      </div>
      <Definition>
        <p>New to your posts: this was the first of your posts they saw. Seen your posts before: they had seen another of your posts first. (Returning audience in Insights is different: people who viewed your posts on 2 or more days.)</p>
        <p>Following and Clique are as they were when each person first saw the post.</p>
        <p>We never show who viewed. Seeing individual viewers would need a privacy review first.</p>
      </Definition>
    </div>
  )
}

function AttentionView({ m }: { m: InsightsModel }) {
  if (m.kind !== 'video')
    return (
      <div className="grid gap-4" data-testid="attention-later">
        <div className="flex items-start gap-3 rounded-media bg-paper px-4 py-3.5 ring-1 ring-hairline">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700" aria-hidden="true">
            <Clock className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="text-body font-semibold text-ink-900">Viewing time isn't measured yet</p>
            <p className="mt-0.5 text-meta text-ink-600">Coming in a later update.</p>
          </div>
        </div>
        <Pair title="Engaged or viewed only" left={['Engaged', m.overview.engaged]} right={['Viewed only', m.overview.viewedOnly]} testId="attention-engaged" missing={missingFor(m)} />
      </div>
    )
  const v = m.video
  return (
    <div className="grid gap-4" data-testid="attention-video">
      {!v ? (
        <p className="rounded-media bg-paper px-4 py-3 text-meta text-ink-700 ring-1 ring-hairline" data-testid="not-measured">
          Watch time isn't available for this video yet.
        </p>
      ) : v.suppressed || v.sessions === null ? (
        <div className="flex items-start gap-3 rounded-media bg-paper px-4 py-3.5 ring-1 ring-hairline" data-testid="video-suppressed">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700" aria-hidden="true">
            <Clock className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="text-body font-semibold text-ink-900">Watch estimates show after {v.threshold} watches</p>
            <p className="mt-0.5 text-meta text-ink-600">Fewer than {v.threshold} members have watched it so far. This protects their privacy.</p>
          </div>
        </div>
      ) : (
        <>
          <p className="flex items-center gap-2 text-meta text-ink-600">
            <span className="rounded-full bg-sp-secondary-tint px-2 py-0.5 text-caption font-bold text-sp-secondary-text" data-testid="estimate-tag">
              Estimate
            </span>
            From {fmtCount(v.sessions)} first watches.
          </p>
          <dl className="grid grid-cols-2 gap-2.5">
            <Tile label="Average watch time" value={v.averageWatchMs === null ? null : `~${watchTime(v.averageWatchMs)}`} testId="video-average" />
            <Tile label="Watched through" value={v.completionRate === null ? null : `~${ratePct(v.completionRate)}`} testId="video-completion" />
            <Tile label="Average watched" value={v.averagePctWatched === null ? null : `~${ratePct(v.averagePctWatched)}`} testId="video-pct" />
            <Tile label="Total watch time" value={v.totalWatchMs === null ? null : `~${watchTime(v.totalWatchMs)}`} testId="video-total" />
          </dl>
          {v.retention && v.retention.length > 0 && (
            <div className="grid gap-1.5">
              <h3 className="text-meta font-bold text-ink-900">Still watching</h3>
              <TimelineBars values={v.retention} testId="video-retention" />
              <p className="sr-only">
                {`At the start ${ratePct(v.retention[0])} were watching; at the end ${ratePct(v.retention[v.retention.length - 1])}.`}
              </p>
            </div>
          )}
        </>
      )}
      <Pair title="Engaged or viewed only" left={['Engaged', m.overview.engaged]} right={['Viewed only', m.overview.viewedOnly]} testId="attention-engaged" missing={missingFor(m)} />
      <Definition>
        <p>Estimates come from members' first watches of your video. Replays and your own plays aren't counted.</p>
        <p>Watched through: played to the end, or at least 90% of it.</p>
      </Definition>
    </div>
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

/** Shown in place of every figure below the threshold: the reason, never a number. */
export function BelowThreshold({ threshold }: { threshold: number; subject?: string }) {
  return (
    <div className="flex items-start gap-3 rounded-media bg-paper px-4 py-3.5 ring-1 ring-hairline" data-testid="insights-suppressed">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700" aria-hidden="true">
        <Eye className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="text-body font-semibold text-ink-900">Insights show after {threshold} viewers</p>
        <p className="mt-0.5 text-meta text-ink-600">This protects viewers' privacy.</p>
      </div>
    </div>
  )
}
