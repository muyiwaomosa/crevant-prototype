import { type CSSProperties, type ReactNode, type Ref } from 'react'
import { Link } from 'react-router-dom'
import type { Post, PostTopicTag } from '../api'
import { MemberAvatar, profilePath, When } from '../components'
import { PostPhoto } from '../media'
import { PostVideo, useVideoLinks, useVideoStatus } from '../video'
import { takePath, usePostReaction } from '../reactions'
import { originalNoun, reactionWays, useOpenReaction } from '../reactionChooser'
import { useFeaturesState } from '../onboarding'
import { V8ColourBlock } from '../v8Primitives'
import { useV8Field, type V8Field } from '../v8Colour'
import { usePostExtras } from '../postExtras'
import { isPostSkinId, skinField } from '../postSkins'
import { V8ReactionStrip } from './HomeReactions'
import { readLabel } from './story'
import { PhotoSrc, V8Icon, clock, useHomeCards, useV8Skin } from './homeShared'

/**
 * v8 Home (design_v3): a post card as a colour block (V8ColourBlock).
 *
 * A photo or video post is laid out as its post page (Splitpost v8.2; founder, Dec 2026: on Home "the colors are
 * overshadowing the post", make it "how it does when you click in"): the picture first, full width and clean (no tint or
 * scrim over it; a photo meets the colour with a short soft edge only, a video with none, so its controls are never
 * covered), then the solid colour block: the author line (picture, name, time) and More, the caption in big Archivo
 * capitals cut with "…" after three lines (the cue that the post opens in full: the caption is the link to the reading
 * page), then the counts pill and the white React pill. "The color is intentional in amplifying the text." A text post
 * is the colour block (caption in capitals on the colour).
 *
 * The colour is the creator's chosen skin (postSkins.ts, 20270131600000) when there is one; otherwise Auto, today's
 * colour: sampled from the picture (in both skins since v8.1; the light skin keeps its own tinted ground around the
 * card), the rotating palette for a text post. Every older post is Auto. A post with a long-form story says so above
 * its caption ("Story · 4 min read").
 *
 * Under it, where it has reactions, the reactions strip. The photo and video are the app's own (PostPhoto, PostVideo:
 * the same links, lightbox, muted autoplay rules and players); every control is the card's own (like, comments,
 * repost, save, share, the menu), passed in by FullPost so they behave exactly as before.
 */

/** The shape of the media frame in the block: a portrait is shown square (cropped from the centre), or 4:5 in the immersive card. */
export function frameRatio(media: Post['media'], dark: boolean): number {
  const w = media?.width ?? 0
  const h = media?.height ?? 0
  const r = w > 0 && h > 0 ? w / h : 4 / 3
  return Math.min(1.91, Math.max(dark ? 0.8 : 1, r))
}

type CardProps = {
  post: Post
  body: string
  watch: Ref<HTMLElement>
  tags: PostTopicTag[]
  /** The card's own Like and Comment buttons (FullPost), then Repost, Save and Share. */
  like: ReactNode
  comment: ReactNode
  actions: ReactNode
  /** More (report, show fewer; edit, delete on your own). */
  menu: ReactNode
  takeAllowed: boolean
  identityOn: boolean
  onReactUse?: () => void
  /** On the ground above the card: who reposted it, a suggestion's label. */
  above?: ReactNode
  /** On the ground below: the reaction tip, the loyalty line, an error, top comments, the comments, the sheets. */
  below?: ReactNode
}

export function V8HomeCard(props: CardProps) {
  // The card samples the picture it already shows (the photo's feed link, or the video's poster), in both skins.
  return <PhotoSrc id={props.post.media?.kind === 'photo' ? props.post.id : null}>{(src) => <CardBody {...props} photoSrc={src} />}</PhotoSrc>
}

function CardBody({
  post,
  body,
  watch,
  tags,
  like,
  comment,
  actions,
  menu,
  takeAllowed,
  identityOn,
  onReactUse,
  above,
  below,
  photoSrc,
}: CardProps & { photoSrc: string | null }) {
  const skin = useV8Skin()
  const cards = useHomeCards()
  const index = cards?.indexOf(post.id) ?? 0
  const pictured = post.media?.kind === 'photo' || post.media?.kind === 'video'
  // Pictures fade into a sampled colour in both skins, so neighbours avoid each other's hue in both.
  const avoidHue = skin === 'dark' || pictured ? cards?.hues.get(index - 1) : undefined
  const photo = post.media?.kind === 'photo'
  const video = post.media?.kind === 'video'
  const videoLinks = useVideoLinks(video ? post.id : null)
  const src = photo ? photoSrc : video ? (videoLinks?.poster ?? null) : null
  // A picture's Auto colour is the full-colour (dark) field sampled from it, white or navy text tuned for AA, in both
  // skins; a text post's is the skin's palette colour.
  const auto: V8Field = useV8Field({ id: src ? `post:${post.id}` : null, src, index, skin: pictured ? 'dark' : skin, avoidHue })
  // v8.1: the creator's chosen skin replaces it.
  const extras = usePostExtras(post.id)
  const field = skinField(isPostSkinId(extras?.skin) ? extras.skin : null, skin, auto)
  const story = extras?.story ?? null
  cards?.hues.set(index, field.hue)
  const info = usePostReaction(post.id)
  const media = post.media && (photo || video) ? post.media : null
  // A picture post: the picture full width over its colour block (V8ColourBlock's "dark" layout, restyled for Home in
  // home.css as the post page) in both skins.
  const layout = media ? 'dark' : 'light'
  const topic = tags[0]?.interestLabel || tags[0]?.label
  const to = profilePath(post.author)
  const chipBody = (
    <>
      <span aria-hidden="true" className="v8-chip-avatar">
        <MemberAvatar member={post.author} size={media ? 40 : 30} ring="none" />
      </span>
      <span className="v8-chip-text">
        <b className="v8-chip-name">{post.author.displayName}</b>
        <small className="v8-chip-meta">
          <When iso={post.createdAt} />
          {post.authorInMyClique ? ' · Clique' : ''}
          {topic ? ` · ${topic}` : ''}
        </small>
      </span>
    </>
  )
  // v8.2: the author line is on the colour in every card (under the picture on a picture post), never on the picture.
  const chipOn = 'block'
  const chip = to ? (
    <Link to={to} className="v8-chip" data-on={chipOn} data-testid="v8-card-chip" aria-label={`${post.author.displayName}’s profile`}>
      {chipBody}
    </Link>
  ) : (
    <span className="v8-chip" data-on={chipOn} data-testid="v8-card-chip">
      {chipBody}
    </span>
  )
  const head = (
    <>
      {chip}
      <span className="v8h-more" data-on={chipOn}>
        {menu}
      </span>
    </>
  )
  const words = body.trim()
  const kicker = story ? (
    <span className="v8h-kicker" data-testid="v8-card-story">
      Story · {readLabel(story)}
    </span>
  ) : null
  // The caption (cut with "…" after three lines) is the way into the reading page; a story with no caption is reached
  // by its kicker.
  const caption =
    words !== '' ? (
      <Link to={`/app/post/${post.id}`} className="v8h-cap-link" data-testid="post-permalink">
        {kicker}
        <h3 className="v8-cap v8h-caption" data-clamp="" data-testid="post-caption" data-v8-caption="">
          {words}
        </h3>
      </Link>
    ) : story ? (
      <Link to={`/app/post/${post.id}`} className="v8h-cap-link" data-testid="post-permalink" aria-label={`Read ${post.author.displayName}’s story, ${readLabel(story)}`}>
        {kicker}
      </Link>
    ) : null
  const durationMs = video && post.media?.kind === 'video' ? post.media.durationMs : null
  const mediaNode = media ? (
    <div className="v8h-media" style={{ '--v8h-ratio': String(frameRatio(media, true)) } as CSSProperties} data-testid="v8-card-media">
      {photo ? <PostPhoto post={post} bleed={false} /> : <PostVideo post={post} />}
      {durationMs ? (
        <span className="v8-vid v8h-vid" aria-hidden="true" data-testid="v8-card-duration">
          <V8Icon name="play" size={11} />
          {clock(durationMs / 1000)}
        </span>
      ) : null}
    </div>
  ) : undefined
  const react = takeAllowed ? <V8HomeReact post={post} identityOn={identityOn} onUse={onReactUse} /> : null
  const counts = (
    <div className="v8-counts v8h-counts" data-testid="post-actions">
      {like}
      {comment}
      {actions}
    </div>
  )
  const takes = info?.takes ?? 0
  return (
    <div className="v8h-pw" data-testid="post-flat" data-design="v8" style={{ '--v8-fs': field.strip, '--v8-t': field.text, '--v8-pill': field.pill, '--v8-f': field.field } as CSSProperties}>
      <article ref={watch} aria-label={`Post by ${post.author.displayName}`} data-testid="post" data-post-id={post.id} data-variant="v8" data-skin={skin} data-media={media ? media.kind : 'text'}>
        {above && <div className="v8h-above">{above}</div>}
        <V8ColourBlock
          field={field}
          layout={layout}
          head={head}
          media={mediaNode}
          counts={counts}
          react={react}
          label={`Post by ${post.author.displayName}`}
          className="v8h-card"
          testId="v8-block"
        >
          {caption}
        </V8ColourBlock>
        {takes > 0 && <V8ReactionStrip postId={post.id} count={takes} react={react} skin={skin} />}
        {below}
      </article>
    </div>
  )
}

/** The white React pill: the same way in as before (the reaction chooser with take_v2, else the reaction screen). */
export function V8HomeReact({ post, identityOn, onUse }: { post: Post; identityOn: boolean; onUse?: () => void }) {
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
      <Link to={takePath(post.id)} onClick={onUse} className="v8-pill" data-tone="white" aria-label={label} data-testid={testId}>
        {inner}
      </Link>
    )
  return (
    <button
      type="button"
      className="v8-pill"
      data-tone="white"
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
