import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { Link, useLocation } from 'react-router-dom'
import { MessageSquareQuote, Quote, Repeat2 } from 'lucide-react'
import { buttonClass } from '../components/ui'
import { cursorOf, type Post, type PostCursor } from './api'
import { ErrorNote } from './components'
import { PhotoThumb } from './media'
import { VideoThumb } from './video'
import { formatDuration } from './videoPrep'
import { usePostReaction } from './reactions'
import { SplitpostReactionIcon, useReactionIdentityOn } from './reactionIcon'
import { useDesignV2On, useDesignV3On } from './designV2'
import { V8ProfileGridBody } from './v8/profileV8'
import './profileSignature.css'

/**
 * SP-PRODUCT-004 v1.1 (profile_grid): a profile's Posts or Reposts as a grid of tiles, the same list as the cards
 * (same posts, same order, same paging on time then id, same visibility). Each tile is one link that opens the post:
 * a photo, a video's poster with its length, or the start of a text post; a take and a repost carry a small mark.
 * Three columns on phones, two when the member uses large text, four on wider screens. Opening a post and coming Back
 * returns to the same place: the window's position is kept per history entry (ScrollRestoration) and the pages loaded
 * with "Show older" are kept here for that entry.
 */
export function ProfileGrid({
  posts,
  loadOlder,
  listKey,
  reposts,
  sharer,
}: {
  posts: Post[]
  loadOlder: (before: PostCursor) => Promise<Post[]>
  /** Names the list (member and tab), so a kept page set is only ever restored to the same list. */
  listKey: string
  /** The Reposts tab: each tile is marked as a repost. */
  reposts?: boolean
  /** Whose reposts these are, when not your own. */
  sharer?: string
}) {
  const { key: entry } = useLocation()
  const keep = `${entry}:${listKey}`
  const [older, setOlder] = useState<Post[]>(() => kept.get(keep)?.older ?? [])
  const [done, setDone] = useState(() => kept.get(keep)?.done ?? posts.length < PAGE)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const seen = new Set<string>()
  const all = [...posts, ...older].filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)))
  const large = useLargeText()

  // A new first page (a refresh, another member) starts the grid again, unless it is the one this entry kept.
  useEffect(() => {
    const k = kept.get(keep)
    if (k && k.first === posts[0]?.id) return
    setOlder([])
    setDone(posts.length < PAGE)
  }, [posts, keep])
  useEffect(() => {
    if (older.length > 0 || done) remember(keep, { older, done, first: posts[0]?.id })
  }, [keep, older, done, posts])

  async function more() {
    const last = all[all.length - 1]
    if (!last || busy) return
    setBusy(true)
    setError(null)
    try {
      const next = await loadOlder(cursorOf(last))
      setOlder((o) => [...o, ...next])
      if (next.length < PAGE) setDone(true)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  // SP-PRODUCT-006A (Signature, with design_v2): the mosaic. Large text keeps two plain columns.
  const mosaic = useDesignV2On() && !large
  const v8 = useDesignV3On()
  // The mosaic loads the next page by itself as its end comes near; the button stays for keyboards and as a fallback.
  const end = useRef<HTMLDivElement>(null)
  const moreRef = useRef(more)
  moreRef.current = more
  useEffect(() => {
    if (!mosaic || v8 || done || error !== null || !end.current || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) void moreRef.current()
    }, { rootMargin: '400px' })
    io.observe(end.current)
    return () => io.disconnect()
  }, [mosaic, v8, done, error, all.length])

  // v8 redesign (design_v3): two columns of tiles with colour footers (v8/profileV8.tsx), the same list and paging.
  if (v8) return <V8ProfileGridBody all={all} reposts={reposts} sharer={sharer} done={done} busy={busy} error={error} more={() => void more()} />

  if (mosaic) {
    const spans = mosaicLayout(all.length)
    return (
      <div className="sig-profile" data-testid="profile-grid" data-layout="mosaic">
        <ul className="grid grid-flow-row-dense grid-cols-3 gap-1.5" aria-label={reposts ? 'Reposts' : 'Posts'}>
          {all.map((p, i) => (
            <li
              key={p.id}
              className={clsx(spans[i] !== 'small' && 'col-span-2 row-span-2', spans[i] === 'featured-left' && 'col-start-1', spans[i] === 'featured-right' && 'col-start-2')}
              data-span={spans[i]}
            >
              <MosaicTile post={p} repost={reposts} sharer={sharer} featured={spans[i] !== 'small'} />
            </li>
          ))}
        </ul>
        {error !== null && <ErrorNote error={error} />}
        <div ref={end} aria-hidden="true" />
        {!done && all.length > 0 && (
          <div className="flex justify-center pt-3">
            <button type="button" onClick={more} disabled={busy} className="sig-btn sig-btn-quiet" data-testid="profile-grid-more">
              {busy ? 'Loading…' : reposts ? 'Show older reposts' : 'Show older posts'}
            </button>
          </div>
        )}
      </div>
    )
  }

  return (
    <div data-testid="profile-grid" data-columns={large ? 2 : undefined}>
      <ul className={clsx('grid gap-1', large ? 'grid-cols-2' : 'grid-cols-3 sm:grid-cols-4')} aria-label={reposts ? 'Reposts' : 'Posts'}>
        {all.map((p) => (
          <li key={p.id}>
            <Tile post={p} repost={reposts} sharer={sharer} />
          </li>
        ))}
      </ul>
      {error !== null && <ErrorNote error={error} />}
      {!done && all.length > 0 && (
        <div className="flex justify-center pt-3">
          <button type="button" onClick={more} disabled={busy} className={buttonClass('secondary')} data-testid="profile-grid-more">
            {busy ? 'Loading…' : reposts ? 'Show older reposts' : 'Show older posts'}
          </button>
        </div>
      )}
    </div>
  )
}

const PAGE = 20

function Tile({ post, repost, sharer }: { post: Post; repost?: boolean; sharer?: string }) {
  const info = usePostReaction(post.id)
  const take = !!info?.reaction
  // SP-PRODUCT-005B (reaction_identity): a reaction's tile carries the Splitpost reaction mark instead of the quote mark.
  const identity = useReactionIdentityOn()
  const kind = post.media?.kind
  const label = tileLabel(post, { take, repost, sharer, length: kind === 'video' })
  const badged = take || !!repost
  return (
    <Link
      to={`/app/post/${post.id}`}
      aria-label={label}
      className="relative block aspect-square overflow-hidden rounded-media bg-ink-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
      data-testid="grid-tile"
      data-kind={kind ?? 'text'}
      data-post-id={post.id}
    >
      {kind === 'photo' && <PhotoThumb post={post} />}
      {kind === 'video' && <VideoThumb post={post} />}
      {!kind && (
        // A text tile with a corner badge (reaction, repost) keeps the badge's row free: the text starts below it
        // (pt-8, 32px, under the badge's 6px inset and 24px size) and shows one line fewer, so no line sits under it.
        <span
          className={clsx('absolute inset-0 rounded-media bg-card p-2 ring-1 ring-inset ring-hairline', badged && 'pt-8')}
          aria-hidden="true"
          data-testid="grid-tile-text-box"
        >
          <span className={clsx(badged ? 'line-clamp-4' : 'line-clamp-5', 'whitespace-pre-line break-words text-caption leading-snug text-sp-ink')} data-testid="grid-tile-text">
            {tileExcerpt(post.body)}
          </span>
        </span>
      )}
      {badged && (
        <span className="absolute right-1.5 top-1.5 flex gap-1" aria-hidden="true" data-testid="grid-tile-badges">
          {take &&
            (identity ? (
              <span className="grid size-6 place-items-center rounded-full bg-surface-card/90 shadow-sm" data-testid="grid-tile-reaction">
                <SplitpostReactionIcon className="size-4" />
              </span>
            ) : (
              <span className="grid size-6 place-items-center rounded-full bg-scrim text-on-media" data-testid="grid-tile-take">
                <MessageSquareQuote className="size-3.5" />
              </span>
            ))}
          {repost && (
            <span className="grid size-6 place-items-center rounded-full bg-scrim text-on-media" data-testid="grid-tile-repost">
              <Repeat2 className="size-3.5" />
            </span>
          )}
        </span>
      )}
    </Link>
  )
}

export type MosaicSpan = 'featured-left' | 'featured-right' | 'small'

/**
 * Option C's mosaic, in blocks of six on three columns: a featured tile (two columns by two rows) beside two small
 * tiles, then a row of three. The featured tile alternates sides, left then right. A block with fewer than three
 * tiles has no featured tile (it would leave holes). The order of the posts never changes.
 */
export function mosaicLayout(count: number): MosaicSpan[] {
  const out: MosaicSpan[] = []
  for (let i = 0; i < count; i++) {
    const block = Math.floor(i / 6)
    const first = block * 6
    const featured = i === first && count - first >= 3
    out.push(featured ? (block % 2 === 0 ? 'featured-left' : 'featured-right') : 'small')
  }
  return out
}

/** One mosaic tile: the same link, label and marks as a grid tile, drawn with the Signature radii and badges. */
function MosaicTile({ post, repost, sharer, featured }: { post: Post; repost?: boolean; sharer?: string; featured: boolean }) {
  const info = usePostReaction(post.id)
  const take = !!info?.reaction
  const identity = useReactionIdentityOn()
  const kind = post.media?.kind
  const label = tileLabel(post, { take, repost, sharer, length: kind === 'video' })
  const badged = take || !!repost
  return (
    <Link
      to={`/app/post/${post.id}`}
      aria-label={label}
      className="sig-tile relative block aspect-square overflow-hidden"
      data-testid="grid-tile"
      data-kind={kind ?? 'text'}
      data-post-id={post.id}
      data-featured={featured ? 'true' : undefined}
    >
      {kind === 'photo' && <PhotoThumb post={post} />}
      {kind === 'video' && <VideoThumb post={post} />}
      {!kind && (
        <span className={clsx('sig-tile-text absolute inset-0 flex flex-col rounded-[14px]', featured ? 'p-4' : 'p-2.5', badged && 'pt-9')} aria-hidden="true" data-testid="grid-tile-text-box">
          <Quote className={clsx('sig-accent shrink-0', featured ? 'mb-2 size-6' : 'mb-1 size-4')} strokeWidth={2} />
          <span
            className={clsx(
              'whitespace-pre-line break-words sig-ink',
              featured ? 'text-body font-bold leading-snug' : 'text-caption font-semibold leading-snug',
              featured ? (badged ? 'line-clamp-5' : 'line-clamp-6') : badged ? 'line-clamp-2' : 'line-clamp-3',
            )}
            data-testid="grid-tile-text"
          >
            {tileExcerpt(post.body)}
          </span>
        </span>
      )}
      {badged && (
        <span className="absolute right-2 top-2 flex gap-1" aria-hidden="true" data-testid="grid-tile-badges">
          {take &&
            (identity ? (
              <span className="sig-mark-mint grid size-7 place-items-center rounded-full shadow-sm" data-testid="grid-tile-reaction">
                <SplitpostReactionIcon className="size-[18px]" />
              </span>
            ) : (
              <span className="sig-mark-mint grid size-7 place-items-center rounded-full shadow-sm" data-testid="grid-tile-take">
                <MessageSquareQuote className="size-4" />
              </span>
            ))}
          {repost && (
            <span className="sig-mark-scrim grid size-7 place-items-center rounded-full" data-testid="grid-tile-repost">
              <Repeat2 className="size-4" />
            </span>
          )}
        </span>
      )}
    </Link>
  )
}

/** The most of a post's words a tile shows and says (more than any tile has room for; the tile clamps by lines). */
export const TILE_EXCERPT = 280

/**
 * The words a text tile shows, and its label says (WCAG 2.5.3, label in name): the post's text, trimmed, cut at
 * TILE_EXCERPT characters with an ellipsis. Line breaks are kept for the tile; the label folds them into spaces.
 */
export function tileExcerpt(body: string): string {
  const words = body.trim()
  return words.length > TILE_EXCERPT ? `${words.slice(0, TILE_EXCERPT - 1).trimEnd()}…` : words
}

/**
 * What a tile says to a screen reader: what it is, whose, then exactly what the tile shows, in its order (WCAG 2.5.3):
 * a video's length (its badge), the words (tileExcerpt) and, where the tile shows it, the creator's @username.
 */
export function tileLabel(
  post: Post,
  { take, repost, sharer, length, handle }: { take?: boolean; repost?: boolean; sharer?: string; /** The tile shows the video's length. */ length?: boolean; /** The tile shows @username under the words. */ handle?: boolean },
): string {
  const video = post.media?.kind === 'video' ? post.media : null
  const kind = post.media?.kind === 'photo' ? 'Photo' : video ? 'Video' : 'Post'
  const what = take ? `Reaction by ${post.author.displayName}` : `${kind} by ${post.author.displayName}`
  const said = length && video ? `${what}, ${formatDuration(video.durationMs)}` : what
  const excerpt = tileExcerpt(post.body).replace(/\s+/g, ' ')
  const head = repost ? `${sharer ?? 'You'} reposted. ${said}` : said
  const words = [excerpt, handle ? `@${post.author.username}` : ''].filter(Boolean).join(' ')
  return words ? `${head}: ${words}` : head
}

// The pages a grid loaded, per history entry and list, so Back returns to the same tiles (the window's own position
// is restored by ScrollRestoration). Bounded: the oldest entries go first.
type Kept = { older: Post[]; done: boolean; first: string | undefined }
const kept = new Map<string, Kept>()
function remember(key: string, value: Kept) {
  kept.delete(key)
  kept.set(key, value)
  while (kept.size > 20) kept.delete(kept.keys().next().value as string)
}
/** Test hook: forgets every kept grid. */
export function forgetKeptGrids() {
  kept.clear()
}

/** Large text: the root font is 20px or more (the browser's text size setting), so tiles get two columns. */
function useLargeText(): boolean {
  const read = () => {
    if (typeof window === 'undefined' || typeof getComputedStyle !== 'function') return false
    const px = parseFloat(getComputedStyle(document.documentElement).fontSize)
    return Number.isFinite(px) && px >= 20
  }
  const [large, setLarge] = useState(read)
  useEffect(() => {
    const onResize = () => setLarge(read())
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return large
}
