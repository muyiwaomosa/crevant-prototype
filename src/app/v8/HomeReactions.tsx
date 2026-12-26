import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { MemberSummary, Post, PostMedia } from '../api'
import { useAppApi, useMaybeMyProfile } from '../AppApiContext'
import { MemberAvatar, PostItem, useLoad } from '../components'
import { V8RailSkeleton } from './HomeSkeletons'
import { PhotoThumb } from '../media'
import { useListCacheKey } from '../navigation'
import { takesPath, useReactionsOn } from '../reactions'
import { useReactionPointsNoteShown } from '../reactionIcon'
import { SplitGlyph } from '../designV3'
import { VideoThumb, useVideoLinks } from '../video'
import { V8Capsule, v8FieldStyle } from '../v8Primitives'
import { paletteField, ringFor, useV8Field, type V8Field, type V8Skin } from '../v8Colour'
import { PhotoSrc, V8Icon, clock, compactCount, firstOf, reducedMotion, useV8Skin } from './homeShared'
import { InlineReaction, useFoldedInto, useRegisterRail } from './homeFold'
import { useSequencePoster } from './reactionPoster'

/**
 * v8 Home (design_v3): the reactions.
 *
 * - V8ReactionsRail: "Reactions", newest first, from the people the member follows or has in their Clique (the server's
 *   app_reactions_feed), each a capsule: the reactor's face and the original's picture, a coloured ring, a corner badge
 *   (a video's length, or the reaction's likes) and "on Jules's post". See all opens Top reactions.
 * - V8TopReactionsRail: "Top reactions", the most-liked reactions in the last 24 hours (app_top_reactions 'today'),
 *   each a ranked colour card. The plain "50/50" chip only while live_points and reaction_identity are on (founder
 *   decision 1: no new points wording). See all opens the Top reactions page.
 * - V8ReactionStrip: under a post with reactions, "Noor and 2 others reacted", which opens into the reactions (a capsule
 *   rail, then one row each) and "Add your reaction".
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
// The strip under a card.

const noun = (p: Post) => (p.media?.kind === 'video' ? 'Video reaction' : p.media?.kind === 'photo' ? 'Photo reaction' : 'Written reaction')

/** "Noor reacted", "Noor and 1 other reacted", "Noor and 2 others reacted". */
export function stripLine(lead: string, total: number): string {
  const others = Math.max(0, total - 1)
  return others === 0 ? `${lead} reacted` : `${lead} and ${others} ${others === 1 ? 'other' : 'others'} reacted`
}

/**
 * Under a card with reactions (`count`, from the cards' batched reaction read): closed, the first reaction's picture,
 * "Noor and 2 others reacted" and its words; open (a spring on the grid rows), the reactions as capsules, one row each,
 * and "Add your reaction" with the React pill where the member may react. The reactions are read once the strip is
 * near the screen (app_post_takes, the post's own reactions list).
 *
 * v8.1, consolidated reactions (v8/homeFold.tsx): the strip registers itself, so reactions to this post that are also in
 * Home's feed fold into it instead of following it as separate cards; they lead the strip (people the member follows)
 * and are always in its list, whatever the read returns. Each row (and each capsule) opens its reaction INLINE, the
 * ordinary card with its players, attribution and controls (InlineReaction), and closes it again; a reaction is only
 * mounted, and so only ever tracked, while it is open.
 */
export function V8ReactionStrip({ postId, count, react, skin }: { postId: string; count: number; react: ReactNode; skin: V8Skin }) {
  const api = useAppApi()
  const ref = useRef<HTMLDivElement>(null)
  const bodyId = useId()
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined')
  const [open, setOpen] = useState(false)
  const [shown, setShown] = useState<string | null>(null)
  const [takes, setTakes] = useState<Post[] | null>(null)
  useRegisterRail(postId)
  const folded = useFoldedInto(postId)
  useEffect(() => {
    if (near || !ref.current) return
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setNear(true), { rootMargin: '400px' })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [near])
  useEffect(() => {
    if (!near || !api.postTakes) return
    let live = true
    api.postTakes(postId).then(
      (t) => live && setTakes(t ?? []),
      () => live && setTakes([]),
    )
    return () => {
      live = false
    }
  }, [api, postId, near])
  const list = strippedList(folded, takes ?? [])
  const lead = list[0]
  const total = Math.max(count, list.length)
  const line = lead ? stripLine(firstOf(lead.author.displayName), total) : total === 1 ? '1 reaction' : `${total} reactions`
  const toggleOne = (id: string) => setShown((s) => (s === id ? null : id))
  const close = () => {
    setOpen(false)
    setShown(null)
  }
  return (
    <div ref={ref} className="v8h-rs" data-open={open ? 'true' : 'false'} data-testid="v8-reaction-strip" data-count={total} data-folded={folded.length}>
      {!open && (
        <button type="button" className="v8h-rs-closed" aria-expanded={false} aria-controls={bodyId} onClick={() => setOpen(true)} data-testid="v8-reaction-strip-toggle">
          <span className="v8h-rs-f" aria-hidden="true">
            {lead ? <TakeThumb post={lead} /> : null}
          </span>
          <span className="v8h-rs-t">
            <b>{line}</b>
            {lead && lead.body.trim() !== '' && <span>{lead.body.trim()}</span>}
          </span>
          <span className="v8h-rs-c" aria-hidden="true">
            <V8Icon name="chev" size={20} />
          </span>
        </button>
      )}
      <div id={bodyId} className="v8h-rs-body" hidden={!open}>
        {open && (
          <div>
            <button type="button" className="v8h-rs-h" aria-expanded onClick={close} data-testid="v8-reaction-strip-close">
              <b>{total === 1 ? '1 reaction' : `${total} reactions`}</b>
              <span className="v8h-rs-c" aria-hidden="true">
                <V8Icon name="chev" size={20} />
              </span>
            </button>
            {list.length > 0 && (
              <ul className="v8h-rail v8h-caps" aria-label="Reactions">
                {list.map((t, i) => (
                  <li key={t.id}>
                    <V8Capsule
                      onClick={() => setShown(t.id)}
                      ring={ringFor(i, skin).ring}
                      ringText={ringFor(i, skin).text}
                      faces={[<MemberAvatar key="r" member={t.author} size={58} ring="none" />, <span key="t" className="v8h-face-fill"><TakeThumb post={t} /></span>]}
                      badge={t.likeCount > 0 ? (<><V8Icon name="heart" size={10} stroke={2.6} />{compactCount(t.likeCount)}</>) : null}
                      name={firstOf(t.author.displayName)}
                      sub={noun(t)}
                      label={`${watchVerb(t)} ${t.author.displayName}’s ${noun(t).toLowerCase()} here`}
                    />
                  </li>
                ))}
              </ul>
            )}
            <ul className="v8h-rr-list" data-testid="v8-reaction-rows">
              {list.map((t) => (
                <ReactionRow key={t.id} take={t} open={shown === t.id} onToggle={() => toggleOne(t.id)} />
              ))}
            </ul>
            {total > list.length && list.length > 0 && (
              <Link to={takesPath(postId)} className="v8h-rs-all" data-testid="v8-reaction-strip-all">
                See all {total} reactions
              </Link>
            )}
            {react && (
              <div className="v8h-rs-add" data-testid="v8-reaction-strip-add">
                <span>Add your reaction</span>
                {react}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/** The strip's reactions: those folded in from the feed first (feed order), then the read's, each once. */
export function strippedList(folded: readonly Post[], read: readonly Post[]): Post[] {
  const seen = new Set<string>()
  const out: Post[] = []
  for (const p of [...folded, ...read]) if (!seen.has(p.id)) (seen.add(p.id), out.push(p))
  return out
}

const watchVerb = (p: Post) => (p.media?.kind === 'video' ? 'Watch' : p.media?.kind === 'photo' ? 'See' : 'Read')

/** One reaction in the strip: its row opens the reaction inline (the ordinary card), and closes it. */
function ReactionRow({ take: t, open, onToggle }: { take: Post; open: boolean; onToggle: () => void }) {
  const panel = useId()
  const row = useRef<HTMLButtonElement>(null)
  const card = useRef<HTMLDivElement>(null)
  // Opened from its capsule (not its own row): bring it into view.
  useEffect(() => {
    if (open && card.current && document.activeElement !== row.current) card.current.scrollIntoView?.({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' })
  }, [open])
  return (
    <li data-open={open ? 'true' : 'false'}>
      <button
        ref={row}
        type="button"
        className="v8h-rr"
        aria-expanded={open}
        aria-controls={panel}
        aria-label={`${open ? 'Close' : watchVerb(t)} ${t.author.displayName}’s ${noun(t).toLowerCase()}${!open && t.body.trim() ? `: ${t.body.trim()}` : ''}`}
        onClick={onToggle}
        data-testid="v8-reaction-row"
        data-post-id={t.id}
      >
        <span aria-hidden="true">
          <MemberAvatar member={t.author} size={40} ring="none" />
        </span>
        <span className="v8h-rr-tx" aria-hidden="true">
          <b>{t.author.displayName}</b>
          <span>{t.body.trim() || noun(t)}</span>
        </span>
        {t.media && (
          <span className="v8h-rr-v" aria-hidden="true">
            <TakeThumb post={t} />
          </span>
        )}
        <span className="v8h-rr-c" aria-hidden="true">
          <V8Icon name="chev" size={18} />
        </span>
      </button>
      <div ref={card} id={panel} className="v8h-rr-open" hidden={!open} data-testid="v8-reaction-inline">
        {open && (
          <InlineReaction.Provider value>
            <PostItem post={t} />
          </InlineReaction.Provider>
        )}
      </div>
    </li>
  )
}

/** A reaction's picture in the strip: its photo or video poster, or its creator's face (a written or recorded take). */
function TakeThumb({ post }: { post: Post }) {
  if (post.media?.kind === 'photo') return <PhotoThumb post={post} />
  if (post.media?.kind === 'video') return <VideoThumb post={post} />
  // A written reaction: an open quote on the strip's colour.
  return (
    <span className="v8h-take-face v8h-take-words">
      <V8Icon name="quote" size={22} />
    </span>
  )
}

