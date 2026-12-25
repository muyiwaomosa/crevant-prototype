import { useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Camera, Film, Heart, PenLine, Play } from 'lucide-react'
import { LinkedText } from '../../lib/linkify'
import type { Post, PostReaction, ReactionOriginal } from '../api'
import { useAppApi } from '../AppApiContext'
import { MemberAvatar, MemberAvatarLink, MemberLink, When, useLoad } from '../components'
import { useFeaturesState } from '../onboarding'
import { PhotoThumb, PostPhoto, usePhotoLinks } from '../media'
import { PostVideo, VideoThumb, useVideoStatus } from '../video'
import { takePath } from '../reactions'
import { firstName, originalNoun, reactionPath, reactionWays, type ReactionHow } from '../reactionChooser'
import { startCameraRequest } from '../reactionRecorder'
import { useReactionSplit } from '../reactionIcon'
import { usePermanenceDisplay } from '../reactionPermanence'
import { reactionLayout } from '../reactionCard'
import { useTakePieces } from '../takeSequenceView'
import { PostMetaLine, RepostButton, SaveButton, ShareAction } from '../content'
import { paletteField, ringFor, useV8Field, type V8Field } from '../v8Colour'
import { V8Capsule, V8ReactPill, V8Sheet, v8FieldStyle } from '../v8Primitives'
import { usePostExtras } from '../postExtras'
import { isPostSkinId, skinField } from '../postSkins'
import { V8Story, readLabel } from './story'
import { V8BackBar, clock, shortCount, splitHeadline, useV8Skin, useV8StatusOverMedia } from './otherShared'
import { TOP_REACTIONS_PATH } from './topReactionsPath'

/**
 * v8 redesign (design_v3): a post's own page (O3 to O8) and a reaction's own page (O9 to O13), and the React sheet
 * (O15). FullPost (components.tsx) keeps every behaviour (like, comment count, repost, share, save, menus, edit,
 * delete, view and reading tracking) and hands its controls in; this only lays them out as the prototype draws them.
 */

/** The parts of a post FullPost builds, laid out here. */
export type V8PostParts = {
  post: Post
  body: string
  /** The post's own Back target (Discover when it was opened there). */
  parent: string
  like: ReactNode
  comments: ReactNode
  repost: ReactNode
  share: ReactNode
  save: ReactNode
  views: ReactNode
  /** The post's "···" menu (report, or edit and delete for your own). */
  menu: ReactNode
  /** Under the actions: the reaction tip, the loyalty line, the take lines, an error, the delete and edit sheets. */
  after: ReactNode
  /** The topic chips. */
  tags: ReactNode
  topic: ReactNode
  /** Whether the member may react here (switch on, allowed, not their own). */
  canReact: boolean
  /** The view tracker. */
  watch: (el: Element | null) => void
  onReact?: () => void
}

/** O3 to O8. Light: the coral block (the prototype's post page); Dark: the colour sampled from the photo. */
export function V8PostDetail(p: V8PostParts) {
  return p.post.media?.kind === 'photo' ? <PhotoPostDetail {...p} /> : <PostDetail {...p} src={null} />
}

function PhotoPostDetail(p: V8PostParts) {
  return <WithPhotoSrc id={p.post.id}>{(src) => <PostDetail {...p} src={src} />}</WithPhotoSrc>
}

/** A photo post's feed link (the same one PostPhoto asks for: one request), which the dark skin samples. */
function WithPhotoSrc({ id, children }: { id: string; children: (src: string | null) => ReactNode }) {
  const { links } = usePhotoLinks(id)
  return <>{children(links?.feed ?? null)}</>
}

/**
 * The post page as a reading page (Splitpost v8.1, the blog-style experience). The media fully first (FA-05 on the
 * post page: no words over it, a video at its own shape with its controls clear), then on the post's colour the author
 * line, the caption as a headline and the rest of the caption as a standfirst. A post with a long-form story then
 * reads like an article: "Story · N min read", the story on the page's own ground set to a ~65 character measure
 * (story.tsx: headings, pull quotes, section breaks, and hidden future ad slots that render nothing), then the
 * actions, the reactions and the comments. The colour is the creator's skin, else Auto: sampled from the picture
 * (both skins, as the Home card), the palette for a text post.
 */
function PostDetail(p: V8PostParts & { src: string | null }) {
  const { post, body } = p
  const skin = useV8Skin()
  const pictured = !!post.media
  const auto = useV8Field({ id: pictured ? post.id : null, src: p.src, index: 1, skin: pictured ? 'dark' : skin })
  const extras = usePostExtras(post.id)
  const field = skinField(isPostSkinId(extras?.skin) ? extras.skin : null, skin, auto)
  const story = extras?.story ?? null
  const { head, rest } = splitHeadline(body)
  const media = post.media?.kind === 'photo' || post.media?.kind === 'video' ? post.media : null
  useV8StatusOverMedia(!!media)
  const acts = (
    <footer className="v8o-acts" data-testid="post-actions">
      <span className="v8o-counts">
        {p.like}
        {p.comments}
        {p.repost}
        {p.share}
        {p.views}
      </span>
      {p.canReact && <V8ReactPill onClick={p.onReact} />}
    </footer>
  )
  return (
    <article
      ref={p.watch}
      aria-label={`Post by ${post.author.displayName}`}
      className="v8o-post"
      data-testid="post"
      data-post-id={post.id}
      data-variant="v8-detail"
      data-media={media ? media.kind : 'text'}
      data-story={story ? '' : undefined}
      style={v8FieldStyle(field)}
    >
      <V8BackBar parent={p.parent} clear={!!media} end={<span className="v8o-glass-slot">{p.save}</span>} testId="v8-post-bar" />
      {media && (
        <div className="v8o-hero" data-testid="v8-post-hero">
          {media.kind === 'photo' ? <PostPhoto post={post} bleed /> : <PostVideo post={post} bleed />}
          <div aria-hidden="true" className="v8o-hero-fade" />
        </div>
      )}
      <div className="v8o-post-body">
        <header className="v8o-who" data-testid="v8-post-who">
          <MemberAvatarLink member={post.author} size={44} ring={post.authorInMyClique ? 'clique' : 'none'} />
          <div className="v8o-who-text">
            <b className="v8o-who-name">
              <MemberLink member={post.author} />
            </b>
            <small className="v8o-who-meta">
              <When iso={post.createdAt} />
              {p.topic}
            </small>
          </div>
          {p.menu}
        </header>
        {story && (
          <p className="v8o-kicker" data-testid="v8-post-readtime">
            Story · {readLabel(story)}
          </p>
        )}
        {head && (
          <h2 className="v8o-head" data-testid="post-caption">
            <span className="sr-only">{body}</span>
            <span aria-hidden="true">{head}</span>
          </h2>
        )}
        {rest && (
          <p className="v8o-text" aria-hidden="true" data-testid="v8-post-text">
            <LinkedText text={rest} />
          </p>
        )}
        {!story && p.tags}
        {!story && acts}
        {!story && p.after}
      </div>
      {story && (
        <section className="v8o-read" aria-label={`${post.author.displayName}’s story`} data-testid="v8-post-story">
          <V8Story text={story} />
          <div className="v8o-read-end">
            {p.tags}
            {acts}
            {p.after}
          </div>
        </section>
      )}
      <PostReactionsRail post={post} canReact={p.canReact} onReact={p.onReact} field={field} />
    </article>
  )
}

// ---------------------------------------------------------------------------
// The reactions on a post: "3 reactions" and the capsule rail, or an empty line.

function reactionBadge(r: Post): ReactNode {
  const d = r.media?.kind === 'video' ? clock(r.media.durationMs / 1000) : null
  if (d)
    return (
      <>
        <Play aria-hidden="true" className="fill-current" />
        {d}
      </>
    )
  return r.likeCount > 0 ? (
    <>
      <Heart aria-hidden="true" />
      {shortCount(r.likeCount)}
    </>
  ) : null
}

const kindLabel = (r: Post) => (r.media?.kind === 'video' ? 'Video reaction' : r.media?.kind === 'photo' ? 'Photo reaction' : 'Written reaction')

function ReactionCapsules({ list, testId }: { list: Post[]; testId: string }) {
  const skin = useV8Skin()
  return (
    <ul className="v8o-caps" data-testid={testId}>
      {list.map((r, i) => {
        const { ring, text } = ringFor(i, skin, skin === 'dark' ? paletteField(i, 'dark') : undefined)
        return (
          <li key={r.id}>
            <V8Capsule
              ring={ring}
              ringText={text}
              to={`/app/post/${r.id}`}
              faces={[
                <MemberAvatar key="a" member={r.author} size={72} />,
                r.media?.kind === 'video' ? <VideoThumb key="m" post={r} /> : r.media?.kind === 'photo' ? <PhotoThumb key="m" post={r} /> : <MemberAvatar key="m" member={r.author} size={72} />,
              ]}
              badge={reactionBadge(r)}
              name={firstName(r.author.displayName)}
              sub={kindLabel(r)}
              label={`${r.author.displayName}'s ${kindLabel(r).toLowerCase()}`}
            />
          </li>
        )
      })}
    </ul>
  )
}

/** O6: the post's reactions (app_post_takes, the first page). Nothing while reactions are off or the read is missing. */
export function PostReactionsRail({ post, canReact, onReact, exclude, title, field }: { post: Pick<Post, 'id' | 'author'>; canReact: boolean; onReact?: () => void; exclude?: string; title?: string; field?: V8Field }) {
  const api = useAppApi()
  const on = useFeaturesState()?.reactions === true
  const takes = useLoad(async () => (on && api.postTakes ? await api.postTakes(post.id) : null), [api, post.id, on])
  if (!on || takes.data === null || takes.error !== null) return null
  const list = (takes.data ?? []).filter((r) => r.id !== exclude)
  const loading = takes.data === undefined
  const n = list.length
  return (
    <section className="v8o-rxrail" aria-labelledby={`rx-${post.id}`} data-testid="v8-post-reactions" style={field ? v8FieldStyle(field) : undefined}>
      <div className="v8-sh">
        <h2 id={`rx-${post.id}`} className="v8-sh-title">
          {title ?? (loading || n === 0 ? 'Reactions' : n === 1 ? '1 reaction' : `${n} reactions`)}
        </h2>
        {title ? (
          <Link to={TOP_REACTIONS_PATH} className="v8-sh-link" data-testid="v8-top-reactions-link">
            Top reactions
          </Link>
        ) : (
          canReact &&
          onReact && (
            <button type="button" className="v8-sh-link" onClick={onReact} data-testid="v8-add-yours">
              Add yours
            </button>
          )
        )}
      </div>
      {loading ? (
        <p className="v8o-muted" role="status">
          Loading reactions…
        </p>
      ) : n === 0 ? (
        <p className="v8o-muted" data-testid="v8-reactions-empty">
          {title ? 'No other reactions yet.' : 'No reactions yet.'}
        </p>
      ) : (
        <ReactionCapsules list={list} testId="v8-reaction-capsules" />
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// A reaction's own page.

export type V8ReactionParts = V8PostParts & {
  reaction: PostReaction
  /** Today's presentation (ReactionPostView), for every layout but photo on photo. */
  view: ReactNode
  /**
   * The v8 card: "pair" for a photo reaction on a photo or video original (the 50/50 split card, O9), "pip" for an
   * uploaded video reaction on a photo or video original (the original large, the reaction playing in a window, O10),
   * or null for every other layout (recorded, written at a moment, sequenced, written), which keep today's player.
   */
  card: 'pair' | 'pip' | null
  /** The picture the dark skin samples (the reaction's photo), when there is one. */
  src?: string | null
}

export function V8ReactionDetail(p: V8ReactionParts) {
  const { post, reaction, body } = p
  const skin = useV8Skin()
  const field = useV8Field({ id: post.media ? post.id : null, src: p.src ?? null, index: 3, skin })
  const split = useReactionSplit(post, reaction)
  const perm = usePermanenceDisplay(reaction)
  const original = perm && perm.kind !== 'kept' ? null : reaction.original
  const creator = original?.author ?? reaction.originalCreator ?? null
  const quoted = original ? splitHeadline(original.body).head : ''
  return (
    <article ref={p.watch} aria-label={`Post by ${post.author.displayName}`} className="v8o-rx" data-testid="post" data-post-id={post.id} data-variant="reaction" data-v8="reaction" style={v8FieldStyle(field)}>
      <V8BackBar parent={p.parent} title="Reaction" end={<span className="v8o-glass-slot">{p.share}</span>} testId="v8-reaction-bar" />
      {p.card && original ? (
        <V8SplitCard post={post} original={original} chip={split?.chip ?? null} pip={p.card === 'pip'} />
      ) : (
        <div className="v8o-rx-stage" data-testid="v8-reaction-stage">
          {p.view}
        </div>
      )}
      {p.card && split?.panel}
      <section className="v8o-rx-box" aria-label={`${post.author.displayName}'s reaction`} data-testid="v8-reaction-box">
        {p.card && (
          <header className="v8o-who">
            <MemberAvatarLink member={post.author} size={40} ring={post.authorInMyClique ? 'clique' : 'none'} />
            <div className="v8o-who-text">
              <b className="v8o-who-name">
                <MemberLink member={post.author} />
              </b>
              <small className="v8o-who-meta" data-testid="v8-reacted-to">
                {creator ? (quoted ? <>reacted to “{quoted}”</> : <>reacted to {creator.displayName}’s {originalNoun(original?.media)}</>) : 'reacted to a post'} · <When iso={post.createdAt} />
              </small>
            </div>
            {p.menu}
          </header>
        )}
        {p.card && body && (
          <h2 className="v8o-head" data-testid="post-caption">
            <LinkedText text={body} />
          </h2>
        )}
        {p.tags}
        <footer className="v8o-acts" data-testid="post-actions">
          <span className="v8o-counts">
            {p.like}
            {p.comments}
            {p.repost}
            {p.save}
            {p.views}
          </span>
          {p.canReact && <V8ReactPill onClick={p.onReact} />}
        </footer>
        {p.after}
      </section>
      {original && <PostReactionsRail post={original} canReact={false} exclude={post.id} title="More reactions" />}
    </article>
  )
}

/**
 * O9: the 50/50 split card. The original on top and the reaction below, meeting on a diagonal seam, each labelled
 * with its creator, the 50/50 chip (today's, only while live_points and reaction_identity are on) on the seam.
 */
export function V8SplitCard({ post, original, chip, pip = false }: { post: Post; original: ReactionOriginal; chip: ReactNode; pip?: boolean }) {
  const originalPost = { id: original.id, media: original.media, author: original.author } as Post
  if (pip)
    return (
      <div className="v8o-split" data-mode="pip" data-testid="v8-split-card">
        <Link to={`/app/post/${original.id}`} className="v8o-split-half" data-half="original" data-testid="v8-split-original">
          <span className="sr-only">{`Open ${original.author.displayName}'s original ${originalNoun(original.media)}`}</span>
          {original.media?.kind === 'video' ? <VideoThumb post={originalPost} /> : <PhotoThumb post={originalPost} />}
          <span className="v8o-split-label" data-pos="top" aria-hidden="true">
            <MemberAvatar member={original.author} size={28} />
            <span>
              <b>{original.author.displayName}</b>
              <small>Original post</small>
            </span>
          </span>
        </Link>
        <span className="v8o-split-label" data-pos="pip" aria-hidden="true">
          <MemberAvatar member={post.author} size={28} />
          <span>
            <b>{post.author.displayName}</b>
            <small>Video reaction</small>
          </span>
        </span>
        <div className="v8o-split-pip" data-testid="v8-split-reaction">
          <PostVideo post={post} bleed />
        </div>
        {chip && (
          <span className="v8o-split-chip" data-mode="pip" data-testid="v8-split-chip">
            {chip}
          </span>
        )}
      </div>
    )
  return (
    <div className="v8o-split" data-testid="v8-split-card">
      <Link to={`/app/post/${original.id}`} className="v8o-split-half" data-half="original" data-testid="v8-split-original">
        <span className="sr-only">{`Open ${original.author.displayName}'s original ${originalNoun(original.media)}`}</span>
        {original.media?.kind === 'video' ? <VideoThumb post={originalPost} /> : <PhotoThumb post={originalPost} />}
        <span className="v8o-split-label" data-pos="top" aria-hidden="true">
          <MemberAvatar member={original.author} size={28} />
          <span>
            <b>{original.author.displayName}</b>
            <small>Original post</small>
          </span>
        </span>
      </Link>
      <div className="v8o-split-half" data-half="reaction" data-testid="v8-split-reaction">
        <PostPhoto post={post} bleed />
        <span className="v8o-split-label" data-pos="bottom" aria-hidden="true">
          <MemberAvatar member={post.author} size={28} />
          <span>
            <b>{post.author.displayName}</b>
            <small>Reaction</small>
          </span>
        </span>
      </div>
      <span aria-hidden="true" className="v8o-split-seam" />
      {chip && (
        <span className="v8o-split-chip" data-testid="v8-split-chip">
          {chip}
        </span>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// O15: the React sheet.

const WAYS: Array<{ how: ReactionHow; title: string; sub: string; icon: ReactNode; tone: string }> = [
  { how: 'record', title: 'Record', sub: 'Film one now', icon: <Camera />, tone: 'coral' },
  { how: 'upload', title: 'Video', sub: 'From library', icon: <Film />, tone: 'saffron' },
  { how: 'write', title: 'Write', sub: 'In your words', icon: <PenLine />, tone: 'seafoam' },
]

/**
 * React: with take_v2 on, a sheet with the ways that are open (Record where recording is, a video from the library
 * where video posts are, and words), each opening today's reaction screen; with take_v2 off, today's reaction screen
 * straight away. Points text: none here (founder decision 1: today's wording only, and today's React has none).
 */
export function useV8React(post: Pick<Post, 'id' | 'author' | 'media'>, onUse?: () => void): { open: () => void; sheet: ReactNode } {
  const f = useFeaturesState()
  const videos = useVideoStatus()?.enabled === true
  const navigate = useNavigate()
  const [shown, setShown] = useState(false)
  const ways = reactionWays(f, videos)
  const go = (how: ReactionHow) => {
    if (how === 'record') startCameraRequest()
    setShown(false)
    navigate(reactionPath(post.id, how))
  }
  const open = () => {
    onUse?.()
    if (f?.takeV2 !== true) navigate(takePath(post.id))
    else setShown(true)
  }
  const name = firstName(post.author.displayName)
  const sheet = (
    <V8Sheet open={shown} onClose={() => setShown(false)} title="React" sub={`React to ${name}’s ${originalNoun(post.media)}.`} testId="v8-react-sheet">
      <div className="v8o-ways" role="group" aria-label="Ways to react">
        {WAYS.filter((w) => ways[w.how]).map((w) => (
          <button key={w.how} type="button" className="v8o-way v8-press" data-tone={w.tone} onClick={() => go(w.how)} data-testid={`v8-react-${w.how}`}>
            <span className="v8o-way-icon" aria-hidden="true">
              {w.icon}
            </span>
            <b>{w.title}</b>
            <small>{w.sub}</small>
          </button>
        ))}
      </div>
    </V8Sheet>
  )
  return { open, sheet }
}

/** Where the post page's Back goes: Discover when the post was opened there, else Home. */
export function usePostParent(): string {
  const state = useLocation().state as { from?: string } | null
  return state?.from === 'discover' ? '/app/discover' : '/app'
}

// ---------------------------------------------------------------------------
// The entry FullPost uses on a post's own page with design_v3 on.

export function V8PostPage({
  post,
  body,
  watch,
  reaction,
  like,
  comments,
  menu,
  canReact,
  onUse,
  tags,
  views,
  after,
  view,
}: {
  post: Post
  body: string
  watch: (el: Element | null) => void
  reaction: PostReaction | null
  like: ReactNode
  comments: ReactNode
  menu: ReactNode
  canReact: boolean
  onUse?: () => void
  tags: ReactNode
  views: ReactNode
  after: ReactNode
  view: ReactNode
}) {
  const parent = usePostParent()
  const react = useV8React(post, onUse)
  const pieces = useTakePieces(post.id, !!reaction)
  const takeV2 = useFeaturesState()?.takeV2 === true
  const parts: V8PostParts = {
    post,
    body,
    parent,
    like,
    comments,
    repost: <RepostButton post={post} />,
    share: <ShareAction post={post} />,
    save: <SaveButton post={post} />,
    views,
    menu,
    after: (
      <>
        {after}
        {react.sheet}
      </>
    ),
    tags,
    topic: <PostMetaLine postId={post.id} />,
    canReact,
    watch,
    onReact: react.open,
  }
  if (reaction) {
    const layout = reactionLayout(post, reaction, pieces, takeV2)
    const visualOriginal = reaction.state === 'available' && (reaction.original?.media?.kind === 'photo' || reaction.original?.media?.kind === 'video')
    const card = layout === 'photo-pair' ? 'pair' : layout === 'split' && post.media?.kind === 'video' && visualOriginal ? 'pip' : null
    if (post.media?.kind === 'photo') return <WithPhotoSrc id={post.id}>{(src) => <V8ReactionDetail {...parts} reaction={reaction} view={view} card={card} src={src} />}</WithPhotoSrc>
    return <V8ReactionDetail {...parts} reaction={reaction} view={view} card={card} />
  }
  return <V8PostDetail {...parts} />
}
