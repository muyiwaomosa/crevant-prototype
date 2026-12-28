import { type CSSProperties, type ReactNode, type Ref } from 'react'
import { Link } from 'react-router-dom'
import type { Post, PostTopicTag } from '../api'
import { MemberAvatar, profilePath, When } from '../components'
import { PostPhoto } from '../media'
import { PostVideo, useVideoStatus } from '../video'
import { takePath, usePostReaction } from '../reactions'
import { originalNoun, reactionWays, useOpenReaction } from '../reactionChooser'
import { useFeaturesState } from '../onboarding'
import { V8_LIGHT_BLOCKS } from '../v8Colour'
import { usePostExtras } from '../postExtras'
import { isPostSkinId, skinField } from '../postSkins'
import { V8ReactionFaces } from './HomeReactions'
import { personStyle } from './person'
import { readLabel } from './story'
import { V8Icon, clock, firstOf, useV8Skin } from './homeShared'
import { frameRatio } from './tileShape'
import './feed.css'

/**
 * Home (design_v3), the calmer feed (founder approved, Dec 28, 2026): a familiar post on the page's own ground. The
 * author line, the photo or video edge to edge, the faces of whoever reacted, one row of actions, then the caption in
 * ordinary text. The colour is the person's own (person.ts), on the React pill and the rings; a words post sits on the
 * soft tint, or on the colour its creator chose (postSkins.ts).
 *
 * The photo and video are the app's own (PostPhoto, PostVideo: the same links, lightbox, muted autoplay rules and
 * players); every control is the card's own, passed in by FullPost so it behaves exactly as before. After trying it live
 * (founder, Dec 28) the author line is a band of their colour, and Repost and Save are back in the row. A post with a long-form story says so above its caption ("Story · 4 min read").
 */

export { frameRatio }

type CardProps = {
  post: Post
  body: string
  watch: Ref<HTMLElement>
  tags: PostTopicTag[]
  /** The card's own Like, Comment and Share buttons (FullPost). */
  like: ReactNode
  comment: ReactNode
  repost: ReactNode
  save: ReactNode
  share: ReactNode
  /** More (repost, save, report, show fewer; edit, delete on your own). */
  menu: ReactNode
  takeAllowed: boolean
  identityOn: boolean
  onReactUse?: () => void
  /** Above the card: who reposted it, a suggestion's label. */
  above?: ReactNode
  /** Below: the reaction tip, the loyalty line, an error, the comments, the sheets. */
  below?: ReactNode
}

export function V8HomeCard({ post, body, watch, tags, like, comment, repost, save, share, menu, takeAllowed, identityOn, onReactUse, above, below }: CardProps) {
  const skin = useV8Skin()
  const photo = post.media?.kind === 'photo'
  const video = post.media?.kind === 'video'
  const media = photo || video ? post.media : null
  const extras = usePostExtras(post.id)
  const story = extras?.story ?? null
  // A words post keeps the colour its creator chose for it; without one it takes their soft tint.
  const chosen = !media && isPostSkinId(extras?.skin) ? skinField(extras.skin, skin, V8_LIGHT_BLOCKS[0]) : null
  const info = usePostReaction(post.id)
  const takes = info?.takes ?? 0
  const topic = tags[0]?.interestLabel || tags[0]?.label
  const to = profilePath(post.author)
  const words = body.trim()
  const chipBody = (
    <>
      <span aria-hidden="true" className="v8f-face">
        <MemberAvatar member={post.author} size={46} ring="none" />
      </span>
      <span className="v8f-who">
        <span className="v8f-name">
          <b>{post.author.displayName}</b>
          {post.authorInMyClique && <CliqueBadge />}
        </span>
        <small>
          <When iso={post.createdAt} />
          {topic ? ` · ${topic}` : ''}
        </small>
      </span>
    </>
  )
  const kicker = story ? (
    <span className="v8f-kicker" data-testid="v8-card-story">
      Story · {readLabel(story)}
    </span>
  ) : null
  const durationMs = post.media?.kind === 'video' ? post.media.durationMs : null
  return (
    <div className="v8f-post" data-testid="post-flat" data-design="v8" style={personStyle(post.author.id)}>
      <article ref={watch} aria-label={`Post by ${post.author.displayName}`} className="v8f-card" data-testid="post" data-post-id={post.id} data-variant="v8" data-skin={skin} data-media={media ? media.kind : 'text'}>
        {above && <div className="v8f-above">{above}</div>}
        <header className="v8f-head">
          {to ? (
            <Link to={to} className="v8f-chip" data-testid="v8-card-chip" aria-label={`${post.author.displayName}’s profile`}>
              {chipBody}
            </Link>
          ) : (
            <span className="v8f-chip" data-testid="v8-card-chip">
              {chipBody}
            </span>
          )}
          <span className="v8f-more">{menu}</span>
        </header>
        {media && (
          <div className="v8f-media" style={{ '--v8h-ratio': String(frameRatio(media, true)) } as CSSProperties} data-testid="v8-card-media">
            {photo ? <PostPhoto post={post} bleed={false} /> : <PostVideo post={post} />}
            {durationMs ? (
              <span className="v8f-time" aria-hidden="true" data-testid="v8-card-duration">
                {clock(durationMs / 1000)}
              </span>
            ) : null}
          </div>
        )}
        {!media && words !== '' && (
          <Link
            to={`/app/post/${post.id}`}
            className="v8f-words"
            data-testid="post-permalink"
            data-skin-chosen={chosen ? '' : undefined}
            data-long={words.length > 160 ? '' : undefined}
            style={chosen ? ({ '--v8f-words': chosen.field, '--v8f-words-t': chosen.text } as CSSProperties) : undefined}
          >
            {kicker}
            <span data-testid="post-caption">{words}</span>
          </Link>
        )}
        {takes > 0 && <V8ReactionFaces post={post} count={takes} />}
        <div className="v8f-acts" data-testid="post-actions">
          {like}
          {comment}
          {repost}
          {save}
          {share}
          {takeAllowed && <V8HomeReact post={post} identityOn={identityOn} onUse={onReactUse} />}
        </div>
        {media && (words !== '' || story) && (
          <Link
            to={`/app/post/${post.id}`}
            className="v8f-cap"
            data-testid="post-permalink"
            aria-label={words === '' && story ? `Read ${post.author.displayName}’s story, ${readLabel(story)}` : undefined}
          >
            {kicker}
            {words !== '' && (
              <span className="v8f-cap-t">
                <b>{firstOf(post.author.displayName)}</b> <span data-testid="post-caption">{words}</span>
              </span>
            )}
          </Link>
        )}
        {below}
      </article>
    </div>
  )
}

/** Beside the name of someone in your Clique. */
export const CliqueBadge = () => (
  <span className="v8f-badge" data-testid="v8-clique-badge">
    Clique
  </span>
)

/** The React pill, in the standard blue: the same way in as before (the reaction chooser with take_v2, else the reaction screen). */
export function V8HomeReact({ post, identityOn, onUse }: { post: Pick<Post, 'id' | 'author' | 'media'>; identityOn: boolean; onUse?: () => void }) {
  const f = useFeaturesState()
  const videos = useVideoStatus()?.enabled === true
  const openReaction = useOpenReaction()
  const testId = identityOn ? 'react-icon' : 'add-take'
  const label = `React to ${post.author.displayName}’s ${originalNoun(post.media)}`
  const inner = (
    <>
      <V8Icon name="react" size={18} />
      React
    </>
  )
  if (f?.takeV2 !== true)
    return (
      <Link to={takePath(post.id)} onClick={onUse} className="v8f-react" aria-label={label} data-testid={testId}>
        {inner}
      </Link>
    )
  return (
    <button
      type="button"
      className="v8f-react"
      aria-label={label}
      data-testid={testId}
      onClick={() => {
        onUse?.()
        openReaction(post.id, reactionWays(f, videos))
      }}
    >
      {inner}
    </button>
  )
}
