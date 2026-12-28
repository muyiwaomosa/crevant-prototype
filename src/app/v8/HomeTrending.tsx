import { useEffect, useId, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import type { Post, PostReaction } from '../api'
import { useAppApi, useMaybeMyProfile } from '../AppApiContext'
import { MemberAvatar, useLoad } from '../components'
import { CACHE, SIGNATURE_PAGE, hasPicture, useUx13Discover } from '../discover13'
import { usePhotoLinks } from '../media'
import { usePostReactions } from '../reactions'
import { markMediaBroken, useBrokenMedia } from '../mosaicGrid'
import { tileLabel } from '../profileGrid'
import { useKeptScrollX } from '../navigation'
import { useVideoLinks, useVideoPoster } from '../video'
import { formatDuration } from '../videoPrep'
import { v8FieldStyle } from '../v8Primitives'
import { usePostField, type V8Skin } from '../v8Colour'
import { useKnownPostSkin } from '../postExtras'
import { skinField } from '../postSkins'
import { V8Icon, compactCount, reducedMotion, useV8Skin } from './homeShared'
import { tileShape, useLearnedShapes, type TileShape } from './tileShape'
import { ReactionThumbArt, reactionLabel, thumbFromTake, useFrontIsPicture } from './reactionThumb'
import { VideoFrame } from './videoFrame'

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
 * - Reactions (v8.3, founder Dec 26: "still not seeing thumbnail for reaction posts"): a take's picture area is the
 *   approved Stacked reaction thumbnail (reactionThumb.tsx), as on the interest page, from the batched, cached
 *   app_post_reactions read the tiles already make. A video without a poster shows its own frame (videoFrame.tsx).
 */

/** How many trending cards the carousel shows at most. */
export const TRENDING_MAX = 8

/**
 * The posts the carousel shows: Popular's own order, without the member's own posts or broken pictures, at most eight.
 * A take (`isTake`) is kept even when its own picture failed: its card is the reaction thumbnail, which needs none.
 */
export function trendingPosts(posts: readonly Post[] | null | undefined, me: string | null, isBroken: (id: string) => boolean, isTake: (id: string) => boolean = () => false): Post[] {
  return (posts ?? []).filter((p) => p.author.id !== me && !(p.media && isBroken(p.id) && !isTake(p.id))).slice(0, TRENDING_MAX)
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
  // Which candidates are takes: the first eight with and without broken pictures (at most sixteen ids, each one a card
  // would ask for; the read is batched and cached, shared with Discover's tiles).
  const candidates = [...new Set([...trendingPosts(popular.data, me, () => false), ...trendingPosts(popular.data, me, isBroken)].map((p) => p.id))]
  const takes = usePostReactions(candidates)
  const reactionOf = (id: string) => takes.info.get(id)?.reaction ?? null
  const posts = trendingPosts(popular.data, me, isBroken, (id) => !!reactionOf(id))
  // v8.3: a picture's shape is the stored one; a record without a size learns it from the picture once it loads.
  const shapes = useLearnedShapes()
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
          <li key={p.id} data-shape={!reactionOf(p.id) && visual(p) && shapes.shapeFor(p) === 'landscape' ? 'landscape' : undefined}>
            {reactionOf(p.id) ? (
              <ReactionCard post={p} reaction={reactionOf(p.id)!} index={i} skin={skin} />
            ) : (
              <TrendingCard post={p} index={i} skin={skin} shape={shapes.shapeFor(p)} onSize={tileShape(p) ? undefined : shapes.learn} />
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** A card with a picture area: a photo, or a video (its poster, else its own frame). */
const visual = (p: Post) => hasPicture(p) || p.media?.kind === 'video'

type CardProps = { post: Post; index: number; skin: V8Skin; shape: TileShape | null; onSize?: (id: string, width: number, height: number) => void }
function TrendingCard(props: CardProps) {
  if (!visual(props.post)) return <CardBody {...props} src={null} sampleSrc={null} />
  return props.post.media?.kind === 'video' ? <PosterCard {...props} /> : <PhotoCard {...props} />
}
function PhotoCard(props: CardProps) {
  const { links, failed } = usePhotoLinks(props.post.id)
  useEffect(() => {
    if (links === null) markMediaBroken(props.post.id)
  }, [links, props.post.id])
  return <CardBody {...props} src={links?.feed ?? null} sampleSrc={links === undefined ? undefined : (links?.feed ?? null)} onError={() => (markMediaBroken(props.post.id), failed())} />
}
function PosterCard(props: CardProps) {
  const links = useVideoLinks(props.post.id)
  const poster = useVideoPoster(props.post.id)
  // v8.3: no poster (none was made, or the links carry none): the video's own frame, not a closed-up card.
  const frame = links && !links.poster && links.src ? links.src : null
  return <CardBody {...props} src={links?.poster ?? null} sampleSrc={poster} frame={frame} onError={() => markMediaBroken(props.post.id)} />
}

/**
 * v8.3: a take's card. The picture area is the approved reaction thumbnail (both posts, both people, "Reacted to X");
 * the same size, creator row, rank, likes and link as every card. Its words show under the art only when the art shows
 * a picture (a words take's front card already holds them).
 */
function ReactionCard({ post, reaction, index, skin }: { post: Post; reaction: PostReaction; index: number; skin: V8Skin }) {
  const field = skinField(useKnownPostSkin(post.id), skin, usePostField({ postId: post.id, sampleId: null, src: null, index: index + 3, skin }))
  const d = thumbFromTake(post, reaction)
  const words = post.body.trim()
  const pictured = useFrontIsPicture(d)
  return (
    <Link
      to={`/app/post/${post.id}`}
      className="v8h-tc v8-press"
      style={v8FieldStyle(field) as CSSProperties}
      aria-label={`Trending number ${index + 1}. ${reactionLabel(d)}`}
      data-kind="reaction"
      data-post-id={post.id}
      data-testid="v8-home-trending-card"
    >
      <span className="v8h-tc-media" aria-hidden="true">
        <ReactionThumbArt d={d} size="tile" field={field} />
      </span>
      <CardFoot post={post} index={index} words={pictured ? words : ''} />
    </Link>
  )
}

function CardFoot({ post, index, words }: { post: Post; index: number; words: string }) {
  return (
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
  )
}

function CardBody({ post, index, skin, shape, onSize, src, sampleSrc, frame = null, onError }: CardProps & { src: string | null; sampleSrc: string | null | undefined; frame?: string | null; onError?: () => void }) {
  const pictured = visual(post)
  // A picture's colour is sampled from it (the full-colour field, as Home's picture cards); a words post takes the palette.
  // The post keeps the colour it has on Home and on its page (usePostField), and a creator's chosen skin, where Home or
  // the post page already read it, wins here too.
  const auto = usePostField({ postId: post.id, sampleId: pictured ? `post:${post.id}` : null, src: sampleSrc, index: index + 3, skin: pictured ? 'dark' : skin })
  const field = skinField(useKnownPostSkin(post.id), skin, auto)
  const video = post.media?.kind === 'video' ? post.media : null
  const words = post.body.trim()
  const landscape = pictured && shape === 'landscape'
  const ratio = post.media && post.media.width > 0 && post.media.height > 0 ? post.media.width / post.media.height : null
  const sized = onSize ? (w: number, h: number) => onSize(post.id, w, h) : undefined
  return (
    <Link
      to={`/app/post/${post.id}`}
      className="v8h-tc v8-press"
      style={v8FieldStyle(field) as CSSProperties}
      aria-label={`Trending number ${index + 1}. ${tileLabel(post, { length: !!video && video.durationMs > 0 })}`}
      data-kind={pictured ? (post.media?.kind ?? 'text') : 'text'}
      data-shape={pictured ? (shape ?? undefined) : undefined}
      data-post-id={post.id}
      data-testid="v8-home-trending-card"
    >
      {pictured && (
        <span className="v8h-tc-media" aria-hidden="true">
          {/* v8.3: a landscape picture is shown whole, full width at 16:9, over a soft blurred copy of itself that fills the
              rest of the picture area (no crop, no empty colour), so its card keeps the standard height. */}
          {src && landscape && <img src={src} alt="" loading="lazy" decoding="async" className="v8h-tc-fill" data-testid="v8-home-trending-fill" />}
          {src && (
            <img
              src={src}
              alt=""
              loading="lazy"
              decoding="async"
              className={landscape ? 'v8h-tc-pic' : undefined}
              // v8.3 (founder, Dec 27: a line across the Trending card): a landscape picture's box takes the picture's own
              // shape, so its feathered top and bottom edges (home.css) are the picture's edges and it melts into the
              // blurred copy, with no hard seam.
              style={landscape && ratio ? ({ '--v8h-tc-ratio': String(ratio) } as CSSProperties) : undefined}
              onError={onError}
              onLoad={sized ? (e) => sized(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight) : undefined}
              data-testid="v8-home-trending-picture"
            />
          )}
          {!src && frame && <VideoFrame src={frame} onError={onError} onSize={sized} testId="v8-home-trending-frame" />}
          {video && video.durationMs > 0 && (
            <span className="v8-vid v8h-tc-vid">
              <V8Icon name="play" size={11} />
              {formatDuration(video.durationMs)}
            </span>
          )}
        </span>
      )}
      <CardFoot post={post} index={index} words={words} />
    </Link>
  )
}
