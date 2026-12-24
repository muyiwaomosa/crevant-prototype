import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import clsx from 'clsx'
import { Link, useLocation, useNavigationType } from 'react-router-dom'
import { ImageOff, Play } from 'lucide-react'
import type { Post } from './api'
import { usePhotoLinks } from './media'
import { useVideoLinks } from './video'
import { VideoPlaceholder } from './videoPlaceholder'
import { formatDuration } from './videoPrep'
import { usePostReaction } from './reactions'
import { SplitpostReactionIcon } from './reactionIcon'
import { tileExcerpt, tileLabel } from './profileGrid'
import { useUx13 } from './navigation'
import { useAppApi } from './AppApiContext'
import { peekFeatures, useFeaturesState } from './onboarding'
import { SESSION_STORAGE_PREFIX } from './sessionCaches'
import './mosaicGrid.css'

/**
 * SP-PRODUCT-006A (Signature): the shared mosaic grid for Discover, Saved and the profile. A masonry of tiles in the
 * list's own order (DOM order is the list order, so a screen reader and the keyboard read it as ranked); each tile is
 * placed into the shortest column by the shape its media already declares (width and height on the post), so nothing
 * moves when pictures arrive.
 *
 * - Pictures are the photo's feed variant (never the full file) and a video's poster, both lazy; a video without a
 *   poster is a neutral tile with a play mark. Nothing plays and no video file is read.
 * - Badges: a video's white rounded square with a play triangle, a reaction's cobalt-and-mint mark in a white chip.
 * - Text posts: a typographic card in one of three treatments (cobalt with white text, mint with ink text, soft with
 *   ink text), chosen from the post id, so a post keeps its colour.
 * - Each tile is one link (named for the creator and kind); an optional action (Saved's unsave) sits beside it, never
 *   inside it.
 */

export type MosaicKind = 'photo' | 'video' | 'text'
export type TextTone = 'cobalt' | 'mint' | 'soft'
const TONES: TextTone[] = ['cobalt', 'mint', 'soft']

export function mosaicKind(post: Pick<Post, 'media'>): MosaicKind {
  return post.media?.kind === 'photo' ? 'photo' : post.media?.kind === 'video' ? 'video' : 'text'
}

/** A text tile's treatment, the same for a post every time (a small string hash of its id). */
export function textTone(id: string): TextTone {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return TONES[h % TONES.length]
}

/** Width over height for a tile: the media's own shape, held between 3:4 and 16:10; text by its length. */
export function tileRatio(post: Pick<Post, 'media' | 'body'>): number {
  const m = post.media
  if (m && m.width > 0 && m.height > 0) return Math.min(1.6, Math.max(0.75, m.width / m.height))
  const n = post.body.trim().length
  return n < 40 ? 1.1 : n < 120 ? 0.85 : 0.75
}

/**
 * Columns: 2 on phones, 3 at tablet widths (the tab breakpoint, 700px), 4 from the desktop layout (900px), held so a
 * tile is never narrower than about 120px in a narrow container.
 */
export function columnsFor(width: number, viewport: number = width): number {
  const wanted = viewport >= 900 ? 4 : viewport >= 700 ? 3 : 2
  return Math.max(2, Math.min(wanted, Math.floor((width + GAP) / (120 + GAP))))
}

const GAP = 10

export type MosaicPlacement = { column: number; span: number; rowStart: number; rows: number }
/** The row unit (px) the grid's rows are counted in. */
export const ROW_UNIT = 4

/**
 * Places tiles (each a width/height ratio, and how many columns it spans) into the shortest column(s), in order.
 * Returns each tile's column (0-based), first row (1-based) and rows, counted in ROW_UNIT rows; each tile's rows
 * include one gap below it.
 */
export function layoutMasonry(items: Array<{ ratio: number; span?: number }>, columns: number, columnWidth: number, gap: number): MosaicPlacement[] {
  const heights = new Array<number>(Math.max(1, columns)).fill(0)
  return items.map(({ ratio, span: wanted = 1 }) => {
    const span = Math.max(1, Math.min(wanted, heights.length))
    const width = columnWidth * span + gap * (span - 1)
    const rows = Math.ceil((width / ratio + gap) / ROW_UNIT)
    let column = 0
    let top = Infinity
    for (let c = 0; c + span <= heights.length; c++) {
      const t = Math.max(...heights.slice(c, c + span))
      if (t < top) {
        top = t
        column = c
      }
    }
    for (let c = column; c < column + span; c++) heights[c] = top + rows
    return { column, span, rowStart: top + 1, rows }
  })
}

// The last measured width of each grid (by test id), so a grid coming Back renders in its masonry places in its first
// frame: a scroll position restored in that frame then stays where it was put.
const lastWidth = new Map<string, number>()

/** The grid's measured width (before the first measurement, and in tests without layout, the last one known or 0). */
function useWidth(id: string) {
  const ref = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(() => lastWidth.get(id) ?? 0)
  const [viewport, setViewport] = useState(() => (typeof window === 'undefined' ? 0 : window.innerWidth))
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const read = () => {
      const w = Math.round(el.getBoundingClientRect().width)
      if (w > 0) lastWidth.set(id, w)
      setWidth(w)
      setViewport(window.innerWidth)
    }
    read()
    if (typeof ResizeObserver !== 'function') return
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [id])
  return { ref, width, viewport }
}

export function MosaicGrid({
  posts,
  label,
  linkState,
  action,
  columns: fixedColumns,
  featureFirst = false,
  unavailable,
  testId = 'mosaic-grid',
}: {
  posts: Post[]
  /** The list's accessible name ("Popular posts", "Saved posts"). */
  label: string
  /** History state given to the post page (as PostItem's linkState). */
  linkState?: unknown
  /** An action beside each tile (Saved: remove from Saved). */
  action?: (post: Post) => ReactNode
  /** A fixed number of columns (the profile's three); otherwise from the grid's width. */
  columns?: number
  /** The first tile spans two columns, taller (the profile's featured tile). */
  featureFirst?: boolean
  /** Posts known to be gone or unavailable: a quiet tile in their place (still with the action). */
  unavailable?: (post: Post) => boolean
  testId?: string
}) {
  const { ref, width, viewport } = useWidth(testId)
  const columns = fixedColumns ?? (width > 0 ? columnsFor(width, viewport) : 2)
  const columnWidth = width > 0 ? (width - GAP * (columns - 1)) / columns : 0
  const items = posts.map((p, i) => ({ ratio: featureFirst && i === 0 ? 0.85 : tileRatio(p), span: featureFirst && i === 0 && columns > 2 ? 2 : 1 }))
  // Until the width is known (the first layout pass, or a test without layout) every tile keeps its own shape in a
  // plain grid; once measured, tiles take their masonry places.
  const placed = columnWidth > 0 ? layoutMasonry(items, columns, columnWidth, GAP) : null
  const style: CSSProperties = {
    gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
    columnGap: GAP,
    rowGap: placed ? 0 : GAP,
    gridAutoRows: placed ? ROW_UNIT : undefined,
  }
  return (
    <div ref={ref} className="sig w-full" data-testid={testId} data-columns={columns}>
      <ul className="grid list-none p-0" style={style} aria-label={label}>
        {posts.map((p, i) => {
          const at = placed?.[i]
          const ratio = items[i].ratio
          return (
            <li
              key={p.id}
              className="relative min-w-0"
              style={at ? { gridColumn: `${at.column + 1} / span ${at.span}`, gridRow: `${at.rowStart} / span ${at.rows}` } : items[i].span > 1 ? { gridColumn: `span ${items[i].span}` } : undefined}
              data-testid="mosaic-item"
            >
              <MosaicTile post={p} ratio={ratio} linkState={linkState} unavailable={unavailable?.(p) ?? false} reserveCorner={!!action} />
              {action && <div className="absolute right-1.5 bottom-1.5 z-[2]">{action(p)}</div>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/**
 * PR B follow-up (founder, Dec 24: grey tiles with a broken-picture icon on Discover). The posts whose picture or poster
 * could not be shown in this session (no link, or the image failed to load). Tiles report here as well as showing their
 * usual placeholder; Discover under design_v3 leaves those posts out (Picked for you, the creators' mosaics, Trending)
 * and takes the next. Nothing is stored or sent anywhere.
 */
const broken = new Set<string>()
let brokenVersion = 0
const brokenListeners = new Set<() => void>()
export function markMediaBroken(postId: string) {
  if (broken.has(postId)) return
  broken.add(postId)
  brokenVersion++
  for (const l of brokenListeners) l()
}
export function isMediaBroken(postId: string): boolean {
  return broken.has(postId)
}
/** Re-renders when a picture fails; returns the check. */
export function useBrokenMedia(): (postId: string) => boolean {
  useSyncExternalStore(
    (l) => (brokenListeners.add(l), () => void brokenListeners.delete(l)),
    () => brokenVersion,
    () => brokenVersion,
  )
  return isMediaBroken
}
/** For tests: forget what failed. */
export function resetBrokenMedia() {
  broken.clear()
  brokenVersion++
  for (const l of brokenListeners) l()
}

const tileBase =
  'sig-tile relative block w-full overflow-hidden rounded-[14px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sig-focus)]'

/** One tile: a link to the post, its picture or words, and its badges. */
export function MosaicTile({ post, ratio, linkState, unavailable = false, reserveCorner = false }: { post: Post; ratio?: number; linkState?: unknown; unavailable?: boolean; /** An action sits in the bottom right corner: text keeps clear of it. */ reserveCorner?: boolean }) {
  const kind = mosaicKind(post)
  const reaction = !!usePostReaction(post.id)?.reaction
  const r = ratio ?? tileRatio(post)
  // The text tile shows @username under the words; the label says it too, in the same order (WCAG 2.5.3).
  const label = tileLabel(post, { take: reaction, handle: kind === 'text', length: kind === 'video' && videoMs(post) > 0 })
  if (unavailable) return <UnavailableTile ratio={r} />
  return (
    <Link
      to={`/app/post/${post.id}`}
      state={linkState}
      aria-label={label}
      className={clsx(tileBase, kind === 'text' ? `sig-tone-${textTone(post.id)}` : 'bg-[var(--sig-placeholder)]')}
      style={{ aspectRatio: String(r) }}
      data-testid="mosaic-tile"
      data-kind={kind}
      data-post-id={post.id}
    >
      {kind === 'photo' && <TilePhoto post={post} />}
      {kind === 'video' && <TileVideo post={post} />}
      {kind === 'text' && <TileText post={post} badged={reaction} reserveCorner={reserveCorner} />}
      {(kind === 'video' || reaction) && (
        <span className="absolute right-2 top-2 flex gap-1.5" aria-hidden="true">
          {reaction && (
            <span className="grid size-7 place-items-center rounded-full bg-[var(--sig-chip)] shadow-sm" data-testid="mosaic-reaction-badge">
              <SplitpostReactionIcon className="size-[18px]" />
            </span>
          )}
          {kind === 'video' && (
            <span className="inline-flex h-6 min-w-7 items-center justify-center gap-1 rounded-[7px] bg-[var(--sig-chip)] px-1.5 text-caption font-semibold tabular-nums text-[var(--sig-chip-text)] shadow-sm" data-testid="mosaic-video-badge">
              <Play className="size-3.5 shrink-0 fill-current" strokeWidth={2} />
              {videoMs(post) > 0 && <span data-testid="mosaic-video-length">{formatDuration(videoMs(post))}</span>}
            </span>
          )}
        </span>
      )}
    </Link>
  )
}

/** A video's length in ms, or 0 when it isn't known. */
const videoMs = (post: Post) => (post.media?.kind === 'video' && post.media.durationMs > 0 ? post.media.durationMs : 0)

function TilePhoto({ post }: { post: Post }) {
  const { links, failed } = usePhotoLinks(post.id)
  if (links === undefined) return <span className="absolute inset-0 bg-[var(--sig-placeholder)] motion-safe:animate-pulse" aria-hidden="true" data-testid="mosaic-loading" />
  if (links === null) return <MissingPicture postId={post.id} />
  return (
    <img
      src={links.feed}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => {
        markMediaBroken(post.id)
        failed()
      }}
      className="sig-tile-media absolute inset-0 h-full w-full object-cover"
      data-testid="mosaic-photo"
    />
  )
}

function TileVideo({ post }: { post: Post }) {
  const media = post.media?.kind === 'video' ? post.media : null
  // Only the poster's link is asked for (never the video file). A video without a poster, or whose poster fails, shows
  // the branded placeholder (SP-PRODUCT-007): never an empty tile, and nothing plays or is downloaded.
  const links = useVideoLinks(media?.poster ? post.id : null)
  const [broken, setBroken] = useState(false)
  if (links?.poster && !broken)
    return <img src={links.poster} alt="" loading="lazy" decoding="async" onError={() => (markMediaBroken(post.id), setBroken(true))} className="sig-tile-media absolute inset-0 h-full w-full object-cover" data-testid="mosaic-poster" />
  return <VideoPlaceholder testId="mosaic-video-neutral" />
}

function TileText({ post, badged, reserveCorner }: { post: Post; badged: boolean; reserveCorner: boolean }) {
  // Exactly the words the tile's label says (tileExcerpt), clamped to the lines that fit.
  const words = tileExcerpt(post.body)
  const long = words.length > 120
  // As many whole lines as the tile has room for (tiles differ in width), so a line is never cut through.
  const box = useRef<HTMLSpanElement | null>(null)
  const [lines, setLines] = useState<number | null>(null)
  useLayoutEffect(() => {
    const el = box.current
    if (!el || typeof getComputedStyle !== 'function') return
    const read = () => {
      const text = el.firstElementChild as HTMLElement | null
      const lh = text ? parseFloat(getComputedStyle(text).lineHeight) : NaN
      const h = el.clientHeight
      if (h > 0 && Number.isFinite(lh) && lh > 0) setLines(Math.max(1, Math.floor((h + 1) / lh)))
    }
    read()
    if (typeof ResizeObserver !== 'function') return
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <span className={clsx('absolute inset-0 flex flex-col gap-2 p-3', badged && 'pt-10')} aria-hidden="true" data-testid="mosaic-text">
      <span ref={box} className="min-h-0 flex-1 overflow-hidden">
        <span
          className={clsx(
            'whitespace-pre-line break-words font-display font-extrabold tracking-[-0.01em]',
            long ? 'line-clamp-6 text-meta leading-[1.3]' : 'line-clamp-5 text-base leading-[1.25]',
          )}
          style={lines ? { WebkitLineClamp: lines } : undefined}
        >
          {words}
        </span>
      </span>
      <span className={clsx('truncate text-caption font-semibold opacity-90', reserveCorner && 'pr-10')}>@{post.author.username}</span>
    </span>
  )
}

function MissingPicture({ postId }: { postId: string }) {
  useEffect(() => markMediaBroken(postId), [postId])
  return (
    <span className="absolute inset-0 grid place-items-center bg-[var(--sig-placeholder)] text-[var(--sig-muted)]" aria-hidden="true" data-testid="mosaic-missing">
      <ImageOff className="size-6" strokeWidth={2} />
    </span>
  )
}

/** A post that is gone or can't be shown: a quiet tile with no link (its action, such as unsave, stays beside it). */
function UnavailableTile({ ratio }: { ratio: number }) {
  return (
    <div
      className="flex w-full flex-col items-center justify-center gap-1.5 rounded-[14px] border border-dashed border-[var(--sig-line)] bg-[var(--sig-soft)] p-3 text-center text-[var(--sig-muted)]"
      style={{ aspectRatio: String(ratio) }}
      data-testid="mosaic-unavailable"
    >
      <ImageOff className="size-5" strokeWidth={2} aria-hidden="true" />
      <span className="text-caption font-semibold leading-snug">This post is no longer available</span>
    </div>
  )
}

/** The loading pattern for a grid: soft tiles in the same masonry rhythm. */
export function MosaicSkeleton({ label = 'Loading posts' }: { label?: string }) {
  const shapes = [1.2, 0.8, 0.95, 1.3, 0.75, 1.05]
  return (
    <div className="sig grid grid-cols-2 gap-2.5 py-1 tab:grid-cols-3" role="status" aria-label={label} data-testid="mosaic-skeleton">
      {shapes.map((r, i) => (
        <span key={i} className="block rounded-[14px] bg-[var(--sig-placeholder)] motion-safe:animate-pulse" style={{ aspectRatio: String(r) }} />
      ))}
    </div>
  )
}

/**
 * Whether the Signature screens show (design_v2 on), known from the first frame once the switches have been read
 * (useDesignV2On waits a tick), so a page coming Back renders its grid at once instead of the old layout first.
 */
export function useSignatureOn(): boolean {
  const api = useAppApi()
  const state = useFeaturesState()
  return (state === undefined ? peekFeatures(api) : state)?.designV2 === true
}

const SCROLL_PREFIX = `${SESSION_STORAGE_PREFIX}mosaic.scroll.`

/**
 * Coming Back from a post returns a grid page to where it was scrolled. While ux13_navigation is on the app's own
 * per-entry ScrollRestoration does this, so nothing is done here; otherwise this keeps the window's position for this
 * history entry (session storage, cleared on sign-out) and, on Back, restores it once the grid has its posts (ready),
 * retrying for a moment while pictures settle and stopping as soon as the member scrolls.
 */
export function useKeptGridScroll(id: string, ready: boolean) {
  const { navigation } = useUx13()
  const location = useLocation()
  const type = useNavigationType()
  const key = `${SCROLL_PREFIX}${location.key}.${id}`
  useEffect(() => {
    if (navigation) return
    const onScroll = () => {
      try {
        window.sessionStorage.setItem(key, String(Math.max(0, Math.round(window.scrollY))))
      } catch {
        /* storage blocked: nothing kept */
      }
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [navigation, key])
  const restored = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (navigation || !ready || restored.current === key) return
    restored.current = key
    if (type !== 'POP') return
    let y = 0
    try {
      y = Number(window.sessionStorage.getItem(key)) || 0
    } catch {
      return
    }
    if (y <= 0) return
    let stopped = false
    let frames = 0
    const events = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const
    const stop = () => {
      stopped = true
      for (const e of events) window.removeEventListener(e, stop)
    }
    for (const e of events) window.addEventListener(e, stop, { passive: true })
    const step = () => {
      if (stopped) return
      try {
        window.scrollTo(0, y)
      } catch {
        /* scrolling is a nicety */
      }
      // Held for a few frames after arriving, while late layout (pictures, measured text) settles.
      const there = Math.abs(window.scrollY - y) <= 1
      if ((there && frames > 8) || frames++ > 60 || typeof window.requestAnimationFrame !== 'function') stop()
      else window.requestAnimationFrame(step)
    }
    step()
    return stop
  }, [navigation, ready, key, type])
}
