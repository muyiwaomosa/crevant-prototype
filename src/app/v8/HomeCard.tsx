import type { ReactNode, Ref } from 'react'
import { Link } from 'react-router-dom'
import type { Post } from '../api'
import { MemberAvatar, profilePath, When } from '../components'
import { useVideoStatus } from '../video'
import { takePath, usePostReaction } from '../reactions'
import { originalNoun, reactionWays, useOpenReaction } from '../reactionChooser'
import { useFeaturesState } from '../onboarding'
import { V8_LIGHT_BLOCKS } from '../v8Colour'
import { usePostExtras } from '../postExtras'
import { isPostSkinId, skinField } from '../postSkins'
import { V8ReactionFaces } from './HomeReactions'
import { personStyle } from './person'
import { readLabel } from './story'
import { V8Icon, clock, useV8Skin } from './homeShared'
import { CoverCaption, V8Cover } from './cover'
import { postLook } from './postLook'
import './feed.css'

/**
 * Home (design_v3), "The cover" (founder approved, Dec 28, 2026): the photo or video is the whole post, with who it is
 * by, the caption and who reacted on it (cover.tsx), and one row of actions under it. A words post is a cover of its own.
 *
 * The photo and video are the app's own (PostPhoto, PostVideo: the same links, lightbox, muted autoplay rules and
 * players); every control is the card's own, passed in by FullPost so it behaves exactly as before. A post with a
 * long-form story says so above its caption ("Story · 4 min read").
 */

type CardProps = {
  post: Post
  body: string
  watch: Ref<HTMLElement>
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

export function V8HomeCard({ post, body, watch, like, comment, repost, save, share, menu, takeAllowed, identityOn, onReactUse, above, below }: CardProps) {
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
  const to = profilePath(post.author)
  const words = body.trim()
  const durationMs = media?.kind === 'video' ? media.durationMs : null
  const look = postLook()
  const chipBody = (
    <>
      <span aria-hidden="true" className="v8f-face">
        <MemberAvatar member={post.author} size={38} ring="none" />
      </span>
      <span className="v8f-who">
        <b>{post.author.displayName}</b>
        <small>
          <When iso={post.createdAt} />
          {durationMs ? (
            <span aria-hidden="true" data-testid="v8-card-duration">
              {' · '}
              {clock(durationMs / 1000)}
            </span>
          ) : null}
          {look === 'mix' && post.authorInMyClique && ' · In your Clique'}
        </small>
      </span>
    </>
  )
  const kicker = story ? (
    <span className="v8f-kicker" data-testid="v8-card-story">
      Story · {readLabel(story)}
    </span>
  ) : null
  return (
    <div className="v8f-post" data-testid="post-flat" data-design="v8" data-look={look} style={personStyle(post.author.id)}>
      <article ref={watch} aria-label={`Post by ${post.author.displayName}`} className="v8f-card" data-testid="post" data-post-id={post.id} data-variant="v8" data-skin={skin} data-media={media ? media.kind : 'text'}>
        {above && <div className="v8f-above">{above}</div>}
        <V8Cover
          post={post}
          chosen={chosen}
          testId="v8-card-media"
          head={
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
          }
          caption={(words !== '' || story) && (
            <Link
              to={`/app/post/${post.id}`}
              className="v8f-cap"
              data-testid="post-permalink"
              data-long={!media && words.length > 160 ? '' : undefined}
              aria-label={words === '' && story ? `Read ${post.author.displayName}’s story, ${readLabel(story)}` : undefined}
            >
              {kicker}
              {words !== '' && <CoverCaption>{words}</CoverCaption>}
            </Link>
          )}
          reactions={takes > 0 && <V8ReactionFaces post={post} count={takes} />}
        />
        <div className="v8f-acts" data-testid="post-actions">
          {like}
          {comment}
          {repost}
          {save}
          {share}
          {takeAllowed && <V8HomeReact post={post} identityOn={identityOn} onUse={onReactUse} />}
        </div>
        {below}
      </article>
    </div>
  )
}

/** What a React button shows: the word on the standard blue, its mark across a slanted split (founder, Jan 1, 2027). */
export function ReactLabel() {
  return (
    <>
      <span className="v8f-react-t">React</span>
      <V8Icon name="react" size={19} />
    </>
  )
}

/** React: the same way in as before (the reaction chooser with take_v2, else the reaction screen). */
export function V8HomeReact({ post, identityOn, onUse }: { post: Pick<Post, 'id' | 'author' | 'media'>; identityOn: boolean; onUse?: () => void }) {
  const f = useFeaturesState()
  const videos = useVideoStatus()?.enabled === true
  const openReaction = useOpenReaction()
  const testId = identityOn ? 'react-icon' : 'add-take'
  const label = `React to ${post.author.displayName}’s ${originalNoun(post.media)}`
  const inner = <ReactLabel />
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
