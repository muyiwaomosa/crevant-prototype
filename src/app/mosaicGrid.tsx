import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import clsx from 'clsx'
import { Link, useLocation, useNavigationType } from 'react-router-dom'
import { ImageOff, Play } from 'lucide-react'
import type { Post } from './api'
import { usePhotoLinks } from './media'
import { useVideoLinks } from './video'
import { usePostReaction } from './reactions'
import { SplitpostReactionIcon } from './reactionIcon'
import { tileLabel } from './profileGrid'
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
  return n < 70 ? 1.15 : n < 180 ? 0.95 : 0.8
}

/** Columns for a container width: 2 on phones, 3 at tablet, 4 from about 600px of grid (desktop column), 5 wider. */
export function columnsFor(width: number): number {
  if (width >= 1000) return 5
  if (width >= 580) return 4
  if (width >= 440) return 3
  return 2
}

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

const GAP = 10

/** The grid's measured width (before the first measurement, and in tests without layout, a phone's). */
function useWidth() {
  const ref = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const read = () => setWidth(Math.round(el.getBoundingClientRect().width))
    read()
    if (typeof ResizeObserver !== 'function') return
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return { ref, width }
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
  const { ref, width } = useWidth()
  const columns = fixedColumns ?? columnsFor(width)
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
              <MosaicTile post={p} ratio={ratio} linkState={linkState} unavailable={unavailable?.(p) ?? false} />
              {action && <div className="absolute right-1.5 bottom-1.5 z-[2]">{action(p)}</div>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

const tileBase =
  'sig-tile relative block w-full overflow-hidden rounded-[14px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sig-focus)]'

/** One tile: a link to the post, its picture or words, and its badges. */
export function MosaicTile({ post, ratio, linkState, unavailable = false }: { post: Post; ratio?: number; linkState?: unknown; unavailable?: boolean }) {
  const kind = mosaicKind(post)
  const reaction = !!usePostReaction(post.id)?.reaction
  const r = ratio ?? tileRatio(post)
  const label = tileLabel(post, { take: reaction })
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
      {kind === 'text' && <TileText post={post} badged={reaction} />}
      {(kind === 'video' || reaction) && (
        <span className="absolute right-2 top-2 flex gap-1.5" aria-hidden="true">
          {reaction && (
            <span className="grid size-7 place-items-center rounded-full bg-[var(--sig-chip)] shadow-sm" data-testid="mosaic-reaction-badge">
              <SplitpostReactionIcon className="size-[18px]" />
            </span>
          )}
          {kind === 'video' && (
            <span className="grid h-6 w-7 place-items-center rounded-[7px] bg-[var(--sig-chip)] text-[var(--sig-chip-text)] shadow-sm" data-testid="mosaic-video-badge">
              <Play className="size-3.5 fill-current" strokeWidth={2} />
            </span>
          )}
        </span>
      )}
    </Link>
  )
}

function TilePhoto({ post }: { post: Post }) {
  const { links, failed } = usePhotoLinks(post.id)
  if (links === undefined) return <span className="absolute inset-0 bg-[var(--sig-placeholder)] motion-safe:animate-pulse" aria-hidden="true" data-testid="mosaic-loading" />
  if (links === null) return <MissingPicture />
  return (
    <img
      src={links.feed}
      alt=""
      loading="lazy"
      decoding="async"
      onError={failed}
      className="sig-tile-media absolute inset-0 h-full w-full object-cover"
      data-testid="mosaic-photo"
    />
  )
}

function TileVideo({ post }: { post: Post }) {
  const media = post.media?.kind === 'video' ? post.media : null
  // Only the poster's link is asked for (never the video file); a video without a poster stays a neutral tile.
  const links = useVideoLinks(media?.poster ? post.id : null)
  const [broken, setBroken] = useState(false)
  if (links?.poster && !broken)
    return <img src={links.poster} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} className="sig-tile-media absolute inset-0 h-full w-full object-cover" data-testid="mosaic-poster" />
  return (
    <span className="absolute inset-0 grid place-items-center bg-[var(--sig-video-tile)]" aria-hidden="true" data-testid="mosaic-video-neutral">
      <span className="grid size-11 place-items-center rounded-full bg-[var(--sig-chip)] text-[var(--sig-chip-text)] shadow-sm">
        <Play className="ml-0.5 size-5 fill-current" strokeWidth={2} />
      </span>
    </span>
  )
}

function TileText({ post, badged }: { post: Post; badged: boolean }) {
  const words = post.body.trim()
  const long = words.length > 120
  return (
    <span className={clsx('absolute inset-0 flex flex-col justify-between gap-2 p-3', badged && 'pt-10')} aria-hidden="true" data-testid="mosaic-text">
      <span
        className={clsx(
          'whitespace-pre-line break-words font-display font-extrabold tracking-[-0.01em]',
          long ? 'line-clamp-6 text-meta leading-[1.3]' : 'line-clamp-5 text-base leading-[1.25]',
        )}
      >
        {words}
      </span>
      <span className="truncate text-caption font-semibold opacity-90">@{post.author.username}</span>
    </span>
  )
}

function MissingPicture() {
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
      if (Math.abs(window.scrollY - y) <= 1 || frames++ > 60 || typeof window.requestAnimationFrame !== 'function') stop()
      else window.requestAnimationFrame(step)
    }
    step()
    return stop
  }, [navigation, ready, key, type])
}
