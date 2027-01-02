import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { MemberSummary, Post, PostMedia } from '../api'
import { useAppApi, useMaybeMyProfile } from '../AppApiContext'
import { MemberAvatar, useLoad } from '../components'
import { V8RailSkeleton } from './HomeSkeletons'
import { PhotoThumb } from '../media'
import { useListCacheKey } from '../navigation'
import { takesPath, useReactionsOn } from '../reactions'
import { useReactionPointsNoteShown } from '../reactionIcon'
import { SplitGlyph } from '../designV3'
import { VideoThumb, useVideoLinks } from '../video'
import { V8Capsule, v8FieldStyle } from '../v8Primitives'
import { paletteField, ringFor, useV8Field, type V8Field, type V8Skin } from '../v8Colour'
import { PhotoSrc, V8Icon, clock, compactCount, firstOf, useV8Skin } from './homeShared'
import { useFoldedInto, useRegisterRail } from './homeFold'
import { useSequencePoster } from './reactionPoster'
import { personStyle } from './person'

/**
 * v8 Home (design_v3): the reactions.
 *
 * - V8ReactionsRail: "Reactions", newest first, from the people the member follows or has in their Clique (the server's
 *   app_reactions_feed), each a capsule: the reactor's face and the original's picture, a coloured ring, a corner badge
 *   (a video's length, or the reaction's likes) and "on Jules's post". See all opens Top reactions.
 * - V8TopReactionsRail: "Top reactions", the most-liked reactions in the last 24 hours (app_top_reactions 'today'),
 *   each a ranked colour card. The plain "50/50" chip only while live_points and reaction_identity are on (founder
 *   decision 1: no new points wording). See all opens the Top reactions page.
 * - V8ReactionFaces: under a post with reactions, the reactors' faces and "Lena and Marcus reacted".
 *
 * Both rails answer nothing on a database without the reads (member Production) or while reactions is off: they hide,
 * with no error. Ranking is the server's, by likes only, never Connection Points.
 */

// The reads' shapes (src/app/api.ts, Premium redesign v8: ReactionItem, TopReactionItem, ReactionCursor), structural
// here so Home degrades cleanly on a build or database without them.
export type V8ReactionMedia = { kind: 'photo' | 'video'; source: 'post' | 'sequence'; width: number | null; height: number | null; hasPoster: boolean; durationSeconds: number | null }
export type V8ReactionItem = {
  id: string
  createdAt: string
  body: string
  media: V8ReactionMedia | null
  reactor: MemberSummary
  original: { id: string; creator: MemberSummary; media: PostMedia | null }
  splitWithUsername: string
  likeCount: number
  likedByMe: boolean
}
export type V8TopReactionItem = V8ReactionItem & { rank: number; windowLikeCount: number }
type ReactionReads = {
  reactionsFeed?(before?: { createdAt: string; id: string } | null, limit?: number): Promise<V8ReactionItem[] | null>
  topReactions?(window: 'today' | 'week' | 'all', limit?: number): Promise<V8TopReactionItem[] | null>
}

/** The Top reactions page (its own screen, built with the other v8 screens). */
export const TOP_REACTIONS_PATH = '/app/top-reactions'

/** A post standing in for an original or a reaction, so the shared thumbnails can sign its picture by id. */
const asPost = (id: string, media: PostMedia | null, author: MemberSummary): Post =>
  ({ id, media, author, body: '', createdAt: '', likeCount: 0, commentCount: 0, likedByMe: false, authorInMyClique: false, isMine: false }) as Post

/** The original's picture, filling a circle or a frame (its poster for a video, the creator's face for a text post). */
function OriginalPicture({ id, media, creator }: { id: string; media: PostMedia | null; creator: MemberSummary }) {
  if (media?.kind === 'photo') return <PhotoThumb post={asPost(id, media, creator)} />
  if (media?.kind === 'video') return <VideoThumb post={asPost(id, media, creator)} />
  return <MemberAvatar member={creator} size={58} ring="none" />
}

/** The dark skin's colour for an item, sampled from the original's photo (`src`), or the palette until it is in. */
function useOriginalField(original: V8ReactionItem['original'], src: string | null, index: number, skin: V8Skin): V8Field {
  return useV8Field({ id: src ? `post:${original.id}` : null, src, index, skin })
}

/** The original's photo id, when there is a photo to sample (dark skin only). */
const photoIdOf = (original: V8ReactionItem['original'], skin: V8Skin) => (skin === 'dark' && original.media?.kind === 'photo' ? original.id : null)

function capsuleBadge(item: V8ReactionItem): ReactNode {
  if (item.media?.kind === 'video' && item.media.durationSeconds)
    return (
      <>
        <V8Icon name="play" size={10} />
        {clock(item.media.durationSeconds)}
      </>
    )
  if (item.likeCount > 0)
    return (
      <>
        <V8Icon name="heart" size={10} stroke={2.6} />
        {compactCount(item.likeCount)}
      </>
    )
  return null
}

function ReactionCapsule(props: { item: V8ReactionItem; index: number; skin: V8Skin; me: string | undefined }) {
  return <PhotoSrc id={photoIdOf(props.item.original, props.skin)}>{(src) => <ReactionCapsuleBody {...props} src={src} />}</PhotoSrc>
}

function ReactionCapsuleBody({ item, index, skin, me, src }: { item: V8ReactionItem; index: number; skin: V8Skin; me: string | undefined; src: string | null }) {
  const field = useOriginalField(item.original, src, index, skin)
  const ring = ringFor(index, skin, field)
  const own = !!me && item.original.creator.id === me
  return (
    <li>
      <V8Capsule
        to={`/app/post/${item.id}`}
        ring={ring.ring}
        ringText={ring.text}
        faces={[<MemberAvatar key="r" member={item.reactor} size={58} ring="none" />, <span key="o" className="v8h-face-fill"><OriginalPicture id={item.original.id} media={item.original.media} creator={item.original.creator} /></span>]}
        badge={capsuleBadge(item)}
        name={firstOf(item.reactor.displayName)}
        sub={own ? 'on your post' : `on ${firstOf(item.original.creator.displayName)}’s post`}
        label={`${item.reactor.displayName} reacted to ${own ? 'your' : `${item.original.creator.displayName}’s`} post${item.media?.kind === 'video' && item.media.durationSeconds ? `, video ${clock(item.media.durationSeconds)}` : item.likeCount > 0 ? `, ${item.likeCount} ${item.likeCount === 1 ? 'like' : 'likes'}` : ''}`}
      />
    </li>
  )
}

/** Home's Reactions rail. Hidden while it has nothing (or the read is missing, or reactions is off). */
export function V8ReactionsRail() {
  const api = useAppApi() as ReturnType<typeof useAppApi> & ReactionReads
  const on = useReactionsOn()
  const skin = useV8Skin()
  const me = useMaybeMyProfile()?.profile.id
  const feed = useLoad(async () => (on && api.reactionsFeed ? api.reactionsFeed(null, 20).catch(() => null) : null), [api, on], { cacheKey: useListCacheKey('home:v8-reactions') })
  const items = feed.data ?? []
  if (feed.loading && feed.data == null && on && api.reactionsFeed) return <V8RailSkeleton kind="capsules" label="Loading reactions" />
  if (items.length === 0) return null
  return (
    <section className="v8h-sec v8h-rx" aria-labelledby="v8h-rx-title" data-testid="v8-reactions-rail">
      <div className="v8-sh">
        <h2 id="v8h-rx-title" className="v8-sh-title">
          <V8Icon name="react" size={22} stroke={2.2} />
          Reactions
        </h2>
        <Link to={TOP_REACTIONS_PATH} className="v8-sh-link" aria-label="See all reactions: Top reactions" data-testid="v8-reactions-see-all">
          See all
        </Link>
      </div>
      <p className="v8-sub">From your Clique and the people you follow</p>
      <ul className="v8h-rail v8h-caps" data-testid="v8-reactions-list">
        {items.map((it, i) => (
          <ReactionCapsule key={it.id} item={it} index={i} skin={skin} me={me} />
        ))}
      </ul>
    </section>
  )
}

/** Home's Top reactions rail (after the second card). Hidden while it has nothing. */
export function V8TopReactionsRail() {
  const api = useAppApi() as ReturnType<typeof useAppApi> & ReactionReads
  const on = useReactionsOn()
  const skin = useV8Skin()
  const top = useLoad(async () => (on && api.topReactions ? api.topReactions('today', 6).catch(() => null) : null), [api, on], { cacheKey: useListCacheKey('home:v8-home-top') })
  const items = (top.data ?? []).slice(0, 6)
  if (top.loading && top.data == null && on && api.topReactions) return <V8RailSkeleton kind="cards" label="Loading top reactions" />
  if (items.length === 0) return null
  return (
    <section className="v8h-sec v8h-top" aria-labelledby="v8h-top-title" data-testid="v8-home-top">
      <div className="v8-sh">
        <h2 id="v8h-top-title" className="v8-sh-title">
          <V8Icon name="fire" size={22} stroke={2.1} />
          Top reactions
        </h2>
        <Link to={TOP_REACTIONS_PATH} className="v8-sh-link" aria-label="See all top reactions" data-testid="v8-home-top-see-all">
          See all
        </Link>
      </div>
      <p className="v8-sub">The most-loved reactions today.</p>
      <ul className="v8h-rail v8h-tops" data-testid="v8-home-top-list">
        {items.map((it, i) => (
          <li key={it.id}>
            <PhotoSrc id={photoIdOf(it.original, skin)}>{(src) => <TopReactionCard item={it} index={i} skin={skin} src={src} />}</PhotoSrc>
          </li>
        ))}
      </ul>
    </section>
  )
}

function TopReactionCard({ item, index, skin, src }: { item: V8TopReactionItem; index: number; skin: V8Skin; src: string | null }) {
  const sampled = useOriginalField(item.original, src, index + 4, skin)
  const field = skin === 'light' ? paletteField(index + 4, 'light') : sampled
  const fifty = useReactionPointsNoteShown()
  const video = item.media?.source === 'post' && item.media.kind === 'video'
  const own = useVideoLinks(video ? item.id : null)?.poster ?? null
  // v8.3: a sequenced video reaction's picture is its first clip's poster (reactionPoster.ts).
  const seq = useSequencePoster(item.id, item.media)
  const poster = own ?? seq
  const rank = item.rank || index + 1
  const likes = item.windowLikeCount
  return (
    <Link
      to={`/app/post/${item.id}`}
      className="v8h-trc v8-press"
      style={v8FieldStyle(field)}
      aria-label={`Number ${rank}: ${item.reactor.displayName} reacted to ${item.original.creator.displayName}, ${likes} ${likes === 1 ? 'like' : 'likes'} today`}
      data-testid="v8-home-top-card"
      data-rank={rank}
    >
      <span className="v8h-trc-media" aria-hidden="true">
        {item.original.media ? (
          <OriginalPicture id={item.original.id} media={item.original.media} creator={item.original.creator} />
        ) : (
          <span className="v8h-trc-words">
            <V8Icon name="quote" size={64} />
          </span>
        )}
      </span>
      <span className="v8h-trc-rank" aria-hidden="true">
        {rank}
      </span>
      {poster && (
        <span className="v8h-trc-pip" aria-hidden="true" data-testid="v8-home-top-pip">
          <img src={poster} alt="" loading="lazy" decoding="async" />
          {item.media?.durationSeconds ? <i>{clock(item.media.durationSeconds)}</i> : null}
        </span>
      )}
      <span className="v8h-trc-face" aria-hidden="true">
        <MemberAvatar member={item.reactor} size={76} ring="none" />
      </span>
      <span className="v8h-trc-body" aria-hidden="true">
        <b>
          {firstOf(item.reactor.displayName)} reacted to {firstOf(item.original.creator.displayName)}
        </b>
        {item.body.trim() !== '' && <span className="v8h-trc-q">“{item.body.trim()}”</span>}
        <span className="v8h-trc-meta">
          <span className="v8h-trc-ct">
            <V8Icon name="heart" size={14} stroke={2.2} />
            {compactCount(likes)}
          </span>
          {fifty && (
            <span className="v8h-fifty" data-testid="v8-home-top-fifty">
              <SplitGlyph size={20} />
              50/50
            </span>
          )}
        </span>
      </span>
    </Link>
  )
}

// ---------------------------------------------------------------------------
// The faces under a post.

const noun = (p: Post) => (p.media?.kind === 'photo' ? 'photo reaction' : 'reaction')

/** The names in the line under a post: "Lena reacted", "Lena and Marcus reacted", "Lena and 4 others reacted". */
export function facesLine(names: readonly string[], total: number): Array<{ name?: string; text?: string }> {
  // Short enough to be read whole on a small phone.
  const shown = names.slice(0, total > 2 ? 1 : 2)
  const others = Math.max(0, total - shown.length)
  if (shown.length === 0) return [{ text: total === 1 ? '1 reaction' : `${total} reactions` }]
  const rest = others > 0 ? ` and ${others} ${others === 1 ? 'other' : 'others'} reacted` : ' reacted'
  if (shown.length === 1) return [{ name: shown[0] }, { text: rest }]
  return [{ name: shown[0] }, { text: ' and ' }, { name: shown[1] }, { text: rest }]
}

/** The faces shown before the line. */
const FACES = 3

/**
 * On a post with reactions (`count`, from the cards' batched reaction read): the faces of whoever reacted and how many,
 * "Lena and Marcus reacted", with Watch beside it, in a row of its own under the picture (founder, Jan 1, 2027: on the video
 * people scrolled past it). A face opens that person's reaction; the line opens the first, and
 * from there the rest are a swipe away. The reactions are read once the row is near the screen (app_post_takes).
 *
 * The row registers itself (v8/homeFold.tsx), so reactions to this post that are also in Home's feed fold into it
 * instead of following it as posts of their own; those lead the faces.
 */
export function V8ReactionFaces({ post, count }: { post: Post; count: number }) {
  const api = useAppApi()
  const ref = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined')
  const [takes, setTakes] = useState<Post[] | null>(null)
  useRegisterRail(post.id)
  const folded = useFoldedInto(post.id)
  useEffect(() => {
    if (near || !ref.current) return
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setNear(true), { rootMargin: '400px' })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [near])
  useEffect(() => {
    if (!near || !api.postTakes) return
    let live = true
    api.postTakes(post.id).then(
      (t) => live && setTakes(t ?? []),
      () => live && setTakes([]),
    )
    return () => {
      live = false
    }
  }, [api, post.id, near])
  const list = strippedList(folded, takes ?? [])
  // One face for each person, however many times they reacted.
  const people = list.filter((t, i) => list.findIndex((x) => x.author.id === t.author.id) === i)
  const total = Math.max(count, list.length)
  const line = facesLine(people.map((t) => firstOf(t.author.displayName)), total)
  const said = line.map((l) => l.name ?? l.text).join('')
  return (
    <div ref={ref} className="v8f-rx" style={personStyle(people[0]?.author.id ?? post.id)} data-testid="v8-reaction-faces" data-count={total} data-folded={folded.length}>
      {people.length > 0 && (
        <ul className="v8f-rx-faces">
          {people.slice(0, FACES).map((t) => (
            <li key={t.id}>
              <Link to={`/app/post/${t.id}`} className="v8f-rx-face" style={personStyle(t.author.id)} aria-label={`${t.author.displayName}’s ${noun(t)}`} data-testid="v8-reaction-face" data-post-id={t.id}>
                <MemberAvatar member={t.author} size={34} ring="none" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Link to={list[0] ? `/app/post/${list[0].id}` : takesPath(post.id)} className="v8f-rx-line" aria-label={`${said}. ${total === 1 ? 'See the reaction' : 'See the reactions'}`} data-testid="v8-reaction-line">
        <span className="v8f-rx-who">
          {line.map((l, i) => (l.name ? <b key={i}>{l.name}</b> : <span key={i}>{l.text}</span>))}
        </span>
        <span className="v8f-rx-go">
          <V8Icon name="play" size={11} />
          Watch
        </span>
      </Link>
    </div>
  )
}

/** The post's reactions: those folded in from the feed first (feed order), then the read's, each once. */
export function strippedList(folded: readonly Post[], read: readonly Post[]): Post[] {
  const seen = new Set<string>()
  const out: Post[] = []
  for (const p of [...folded, ...read]) if (!seen.has(p.id)) (seen.add(p.id), out.push(p))
  return out
}
