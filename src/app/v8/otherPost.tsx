import { useState, type CSSProperties, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Camera, Film } from 'lucide-react'
import { LinkedText } from '../../lib/linkify'
import type { Post, PostReaction } from '../api'
import { MemberAvatarLink, MemberLink, When } from '../components'
import { useFeaturesState } from '../onboarding'
import { PostPhoto } from '../media'
import { PostVideo, useVideoStatus } from '../video'
import { takePath } from '../reactions'
import { canReactWithVideo, firstName, originalNoun, reactionPath, reactionWays, type ReactionHow } from '../reactionChooser'
import { startCameraRequest } from '../reactionRecorder'
import { usePermanenceDisplay } from '../reactionPermanence'
import { reactionLayout } from '../reactionCard'
import { useTakePiecesRead } from '../takeSequenceView'
import { PostMetaLine, RepostButton, SaveButton, ShareAction } from '../content'
import { V8_LIGHT_BLOCKS } from '../v8Colour'
import { V8Sheet } from '../v8Primitives'
import { usePostExtras } from '../postExtras'
import { isPostSkinId, skinField } from '../postSkins'
import { V8Story, readLabel } from './story'
import { V8BackBar, useV8Skin } from './otherShared'
import { V8Icon } from './homeShared'
import { CliqueBadge } from './HomeCard'
import { personStyle } from './person'
import { PostReactionsRail } from './postReactions'
import { V8ReactionCinema, V8ReactionLoading } from './reactionCinema'
import { frameRatio } from './tileShape'
import './feed.css'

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
  /** Repost, Save and Share. */
  share: ReactNode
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

/**
 * A post's own page (design_v3), the calmer look (founder approved, Dec 28, 2026): the same post as on Home, on its own.
 * Who it is by, the photo or video edge to edge at the Home card's shape (nothing over it), the actions, then the whole
 * caption in ordinary text; the reactions and the comments follow. A words post is on the person's soft tint, or the
 * colour its creator chose. A post with a long-form story reads like an article below its actions ("Story, 4 min read":
 * story.tsx).
 */
export function V8PostDetail(p: V8PostParts) {
  const { post, body } = p
  const skin = useV8Skin()
  const extras = usePostExtras(post.id)
  const story = extras?.story ?? null
  const media = post.media?.kind === 'photo' || post.media?.kind === 'video' ? post.media : null
  const chosen = !media && isPostSkinId(extras?.skin) ? skinField(extras.skin, skin, V8_LIGHT_BLOCKS[0]) : null
  const words = body.trim()
  return (
    <article
      ref={p.watch}
      aria-label={`Post by ${post.author.displayName}`}
      className="v8o-post v8f-post"
      data-testid="post"
      data-post-id={post.id}
      data-variant="v8-detail"
      data-media={media ? media.kind : 'text'}
      data-story={story ? '' : undefined}
      style={personStyle(post.author.id)}
    >
      <V8BackBar parent={p.parent} title="Post" testId="v8-post-bar" />
      <div className="v8f-card">
        <header className="v8f-head" data-testid="v8-post-who">
          <span className="v8f-face">
            <MemberAvatarLink member={post.author} size={46} ring="none" />
          </span>
          <span className="v8f-who v8f-chip-w">
            <span className="v8f-name">
              <b>
                <MemberLink member={post.author} />
              </b>
              {post.authorInMyClique && <CliqueBadge />}
            </span>
            <small>
              <When iso={post.createdAt} />
              {p.topic}
            </small>
          </span>
          <span className="v8f-more">{p.menu}</span>
        </header>
        {media && (
          // The picture at the Home card's shape and framing (frameRatio): opening a post never crops or zooms it.
          <div className="v8f-media" data-testid="v8-post-hero" data-ratio={frameRatio(media, true).toFixed(3)} style={{ '--v8h-ratio': String(frameRatio(media, true)) } as CSSProperties}>
            {media.kind === 'photo' ? <PostPhoto post={post} bleed={false} /> : <PostVideo post={post} />}
          </div>
        )}
        {!media && words !== '' && (
          <div className="v8f-words" data-long={words.length > 160 ? '' : undefined} data-skin-chosen={chosen ? '' : undefined} style={chosen ? ({ '--v8f-words': chosen.field, '--v8f-words-t': chosen.text } as CSSProperties) : undefined}>
            <p data-testid="post-caption">
              <LinkedText text={words} />
            </p>
          </div>
        )}
        <footer className="v8f-acts" data-testid="post-actions">
          {p.like}
          {p.comments}
          {p.share}
          {p.views}
          {p.canReact && (
            <button type="button" className="v8f-react" onClick={p.onReact} data-testid="v8-react">
              <V8Icon name="react" size={18} />
              React
            </button>
          )}
        </footer>
        {media && words !== '' && (
          <p className="v8f-cap v8f-cap-full">
            <b>{firstName(post.author.displayName)}</b>{' '}
            <span data-testid="post-caption">
              <LinkedText text={words} />
            </span>
          </p>
        )}
      </div>
      <div className="v8f-after">
        {p.tags}
        {p.after}
      </div>
      {story && (
        <section className="v8o-read" aria-label={`${post.author.displayName}’s story`} data-testid="v8-post-story">
          <p className="v8o-kicker" data-testid="v8-post-readtime">
            Story · {readLabel(story)}
          </p>
          <V8Story text={story} />
        </section>
      )}
      <PostReactionsRail post={post} canReact={p.canReact} onReact={p.onReact} />
    </article>
  )
}

// ---------------------------------------------------------------------------
// A reaction's own page.

export type V8ReactionParts = V8PostParts & {
  reaction: PostReaction
  /** Today's presentation (ReactionPostView), for the layouts the reaction view does not draw. */
  view: ReactNode
  /** A recorded reaction (its clips play in step with the original: reactionPlayer.tsx). */
  recorded: boolean
}

/**
 * A reaction that the Cinema cards don't draw: its original is gone, or it is words shown at a moment of a video. The
 * app's own presentation (`view`), which explains it, on the page's ground.
 */
export function V8ReactionDetail(p: V8ReactionParts) {
  const { post, reaction } = p
  const perm = usePermanenceDisplay(reaction)
  const original = perm && perm.kind !== 'kept' ? null : reaction.original
  return (
    <article ref={p.watch} aria-label={`Post by ${post.author.displayName}`} className="v8o-rx v8f-post" data-testid="post" data-post-id={post.id} data-variant="reaction" data-v8="reaction" style={personStyle(post.author.id)}>
      <V8BackBar parent={p.parent} title="Reaction" testId="v8-reaction-bar" />
      <div className="v8o-rx-stage v8f-rxview" data-testid="v8-reaction-stage">
        {p.view}
      </div>
      <footer className="v8f-acts" data-testid="post-actions">
        {p.like}
        {p.comments}
        {p.share}
        {p.views}
        {p.canReact && (
          <button type="button" className="v8f-react" onClick={p.onReact} data-testid="v8-react">
            <V8Icon name="react" size={18} />
            React
          </button>
        )}
      </footer>
      <div className="v8f-after">
        {p.tags}
        {p.after}
      </div>
      {original && <PostReactionsRail post={original} canReact={false} exclude={post.id} title="More reactions" />}
    </article>
  )
}

// ---------------------------------------------------------------------------
// O15: the React sheet.

const WAYS: Array<{ how: ReactionHow; title: string; sub: string; icon: ReactNode; tone: string }> = [
  { how: 'record', title: 'Record', sub: 'Film one now', icon: <Camera />, tone: 'coral' },
  { how: 'upload', title: 'Video', sub: 'From library', icon: <Film />, tone: 'saffron' },
]

/**
 * React: with take_v2 on, a sheet with the ways that are open (Record where recording is, a video from the library
 * where video posts are), each opening today's reaction screen. Founder decision (Dec 27): a reaction is a video, so
 * there is no Write; React itself is offered only while video posts are open (FullPost's takeAllowed), so the sheet
 * always has at least Video in it; with take_v2 off, today's reaction screen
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
    // Never a sheet with nothing in it (video posts went off since React was shown).
    else if (canReactWithVideo(ways)) setShown(true)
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
  const { pieces, settled } = useTakePiecesRead(post.id, !!reaction)
  const takeV2 = useFeaturesState()?.takeV2 === true
  const parts: V8PostParts = {
    post,
    body,
    parent,
    like,
    comments,
    share: (
      <>
        <RepostButton post={post} />
        <SaveButton post={post} />
        <ShareAction post={post} />
      </>
    ),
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
    // The Cinema cards for every reaction whose original is live (its video, photo or words): recorded, uploaded, a
    // photo or words. They wait for the take's pieces, so the page never flips from one to the other.
    const live = reaction.state === 'available' && !!reaction.original
    if (!settled && live) return <V8ReactionLoading parent={parent} label={`Post by ${post.author.displayName}`} />
    if (live && layout !== 'written' && layout !== 'sequenced') return <V8ReactionCinema {...parts} reaction={reaction} view={view} recorded={layout === 'recorded'} pieces={pieces} />
    return <V8ReactionDetail {...parts} reaction={reaction} view={view} recorded={layout === 'recorded'} />
  }
  return <V8PostDetail {...parts} />
}
