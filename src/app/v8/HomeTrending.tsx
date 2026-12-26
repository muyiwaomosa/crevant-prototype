import { useEffect, useId, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import type { Post } from '../api'
import { useAppApi, useMaybeMyProfile } from '../AppApiContext'
import { MemberAvatar, useLoad } from '../components'
import { CACHE, SIGNATURE_PAGE, hasPicture, useUx13Discover } from '../discover13'
import { usePhotoLinks } from '../media'
import { markMediaBroken, useBrokenMedia } from '../mosaicGrid'
import { tileLabel } from '../profileGrid'
import { useKeptScrollX } from '../navigation'
import { useVideoLinks } from '../video'
import { formatDuration } from '../videoPrep'
import { v8FieldStyle } from '../v8Primitives'
import { useV8Field, type V8Skin } from '../v8Colour'
import { V8Icon, compactCount, reducedMotion, useV8Skin } from './homeShared'
import { tileShape } from './tileShape'

/**
 * Splitpost v8.2, Home (design_v3): "Trending", a carousel of what is popular (founder: "showing trending content within
 * the home page, where users can swipe left and right to navigate"). It takes the slot the Top reactions rail had (after
 * the second card).
 *
 * - The read is Discover's own Popular read (app_popular_posts through ux13Topics.popularPosts, the same limit and the
 *   same cache key, so visiting both makes one read), only while Discover is on (ux13_discover). Nothing new is read.
 * - Large v8 cards: the picture clean on top, then the post's colour with the creator and the caption in Archivo
 *   capitals (cut with "…"); a words post is the colour alone. Each card is one link to the post page.
 * - Swiped sideways with scroll snap and a peek of the next card; a list (ul, named) for screen readers; Previous and
 *   Next buttons on desktop pointers (hidden on touch screens, where the swipe is the way); smooth only without reduced
 *   motion.
 * - Hidden while loading, when the read fails or is missing, and with fewer than two posts to show.
 * - Back (v8.3): the carousel's sideways position is kept for each history entry, so Back from a post returns to the
 *   same card (navigation.tsx, useKeptScrollX).
 * - Views: a card is a thumbnail, as Discover's tiles are. It never counts as a view (no view observer, nothing marked
 *   seen); opening the post is the view, as from Discover.
 */

/** How many trending cards the carousel shows at most. */
export const TRENDING_MAX = 8

/** The posts the carousel shows: Popular's own order, without the member's own posts or broken pictures, at most eight. */
export function trendingPosts(posts: readonly Post[] | null | undefined, me: string | null, isBroken: (id: string) => boolean): Post[] {
  return (posts ?? []).filter((p) => p.author.id !== me && !(p.media && isBroken(p.id))).slice(0, TRENDING_MAX)
}

export function V8HomeTrending() {
  const api = useAppApi()
  const { discover } = useUx13Discover()
  const me = useMaybeMyProfile()?.profile.id ?? null
  const skin = useV8Skin()
  const isBroken = useBrokenMedia()
  const popular = useLoad(async () => (discover ? ((await api.ux13Topics?.popularPosts?.(null, SIGNATURE_PAGE).catch(() => null)) ?? null) : null), [api, discover], {
    cacheKey: discover ? `${CACHE}:signature:popular:all` : undefined,
  })
  const posts = trendingPosts(popular.data, me, isBroken)
  // v8.3 Back (founder, Dec 26): Back from a post opened here returns the carousel to the card that was tapped (the
  // row's position is kept for each history entry, ux13_navigation), with the page where it was (ScrollRestoration).
  const list = useKeptScrollX<HTMLUListElement>('home-trending', posts.length >= 2)
  const titleId = useId()
  const [edge, setEdge] = useState<{ start: boolean; end: boolean }>({ start: true, end: false })
  useEffect(() => {
    const el = list.current
    if (!el) return
    const measure = () => setEdge({ start: el.scrollLeft <= 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 })
    measure()
    el.addEventListener('scroll', measure, { passive: true })
    return () => el.removeEventListener('scroll', measure)
  }, [posts.length])
  if (posts.length < 2) return null
  const move = (dir: 1 | -1) => {
    const el = list.current
    if (!el) return
    const card = el.querySelector('li')
    const step = card ? card.getBoundingClientRect().width + 12 : el.clientWidth * 0.8
    if (typeof el.scrollBy === 'function') el.scrollBy({ left: dir * step, behavior: reducedMotion() ? 'auto' : 'smooth' })
    else el.scrollLeft += dir * step
  }
  return (
    <section className="v8h-sec v8h-trend" aria-labelledby={titleId} data-testid="v8-home-trending">
      <div className="v8-sh">
        <h2 id={titleId} className="v8-sh-title">
          <V8Icon name="fire" size={22} stroke={2.1} />
          Trending
        </h2>
        <span className="v8h-trend-arrows" data-testid="v8-home-trending-arrows">
          <button type="button" className="v8h-trend-arrow" aria-label="Previous trending posts" aria-controls={`${titleId}-list`} disabled={edge.start} onClick={() => move(-1)} data-testid="v8-home-trending-prev">
            <V8Icon name="chev" size={18} stroke={2.4} />
          </button>
          <button type="button" className="v8h-trend-arrow" data-dir="next" aria-label="Next trending posts" aria-controls={`${titleId}-list`} disabled={edge.end} onClick={() => move(1)} data-testid="v8-home-trending-next">
            <V8Icon name="chev" size={18} stroke={2.4} />
          </button>
        </span>
      </div>
      <p className="v8-sub">Popular on Splitpost this week. Swipe for more.</p>
      <ul ref={list} id={`${titleId}-list`} className="v8h-trend-list" aria-label="Trending posts" data-testid="v8-home-trending-list">
        {posts.map((p, i) => (
          // v8.3: a landscape picture's card is wider, so its 16:9 picture is full width and the colour block below
          // stays compact, at the same height as every card (the carousel never jumps).
          <li key={p.id} data-shape={hasPicture(p) && tileShape(p) === 'landscape' ? 'landscape' : undefined}>
            <TrendingCard post={p} index={i} skin={skin} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function TrendingCard({ post, index, skin }: { post: Post; index: number; skin: V8Skin }) {
  if (!hasPicture(post)) return <CardBody post={post} index={index} skin={skin} src={null} />
  return post.media?.kind === 'video' ? <PosterCard post={post} index={index} skin={skin} /> : <PhotoCard post={post} index={index} skin={skin} />
}
function PhotoCard(props: { post: Post; index: number; skin: V8Skin }) {
  const { links, failed } = usePhotoLinks(props.post.id)
  useEffect(() => {
    if (links === null) markMediaBroken(props.post.id)
  }, [links, props.post.id])
  return <CardBody {...props} src={links?.feed ?? null} onError={() => (markMediaBroken(props.post.id), failed())} />
}
function PosterCard(props: { post: Post; index: number; skin: V8Skin }) {
  const links = useVideoLinks(props.post.id)
  useEffect(() => {
    if (links && !links.poster) markMediaBroken(props.post.id)
  }, [links, props.post.id])
  return <CardBody {...props} src={links?.poster ?? null} onError={() => markMediaBroken(props.post.id)} />
}

function CardBody({ post, index, skin, src, onError }: { post: Post; index: number; skin: V8Skin; src: string | null; onError?: () => void }) {
  const pictured = hasPicture(post)
  // A picture's colour is sampled from it (the full-colour field, as Home's picture cards); a words post takes the palette.
  const field = useV8Field({ id: pictured && src ? `post:${post.id}` : null, src, index: index + 3, skin: pictured ? 'dark' : skin })
  const video = post.media?.kind === 'video' ? post.media : null
  const words = post.body.trim()
  const landscape = pictured && tileShape(post) === 'landscape'
  return (
    <Link
      to={`/app/post/${post.id}`}
      className="v8h-tc v8-press"
      style={v8FieldStyle(field) as CSSProperties}
      aria-label={`Trending number ${index + 1}. ${tileLabel(post, { length: !!video && video.durationMs > 0 })}`}
      data-kind={pictured ? (post.media?.kind ?? 'text') : 'text'}
      data-shape={pictured ? (tileShape(post) ?? undefined) : undefined}
      data-post-id={post.id}
      data-testid="v8-home-trending-card"
    >
      {pictured && (
        <span className="v8h-tc-media" aria-hidden="true">
          {/* v8.3: a landscape picture is shown whole, full width at 16:9, over a soft blurred copy of itself that fills the
              rest of the picture area (no crop, no empty colour), so its card keeps the standard height. */}
          {src && landscape && <img src={src} alt="" loading="lazy" decoding="async" className="v8h-tc-fill" data-testid="v8-home-trending-fill" />}
          {src && <img src={src} alt="" loading="lazy" decoding="async" onError={onError} data-testid="v8-home-trending-picture" />}
          {video && video.durationMs > 0 && (
            <span className="v8-vid v8h-tc-vid">
              <V8Icon name="play" size={11} />
              {formatDuration(video.durationMs)}
            </span>
          )}
        </span>
      )}
      <span className="v8h-tc-body" aria-hidden="true">
        <span className="v8h-tc-by">
          <span className="v8h-tc-av">
            <MemberAvatar member={post.author} size={28} ring="none" />
          </span>
          <b>{post.author.displayName}</b>
          <i className="v8h-tc-rank">{index + 1}</i>
        </span>
        {words && <span className="v8-cap v8h-tc-cap">{words}</span>}
        {post.likeCount > 0 && (
          <span className="v8h-tc-likes">
            <V8Icon name="heart" size={12} stroke={2.6} />
            {compactCount(post.likeCount)}
          </span>
        )}
      </span>
    </Link>
  )
}
