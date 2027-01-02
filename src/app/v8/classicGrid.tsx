import { useEffect, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Play } from 'lucide-react'
import type { Post } from '../api'
import { usePhotoLinks } from '../media'
import { markMediaBroken } from '../mosaicGrid'
import { usePostExtras } from '../postExtras'
import { isPostSkinId, skinField } from '../postSkins'
import { tileExcerpt } from '../profileGrid'
import { usePostReaction } from '../reactions'
import { VideoThumb } from '../video'
import { formatDuration } from '../videoPrep'
import { V8_LIGHT_BLOCKS } from '../v8Colour'
import { useV8Skin } from './homeShared'
import { personStyle } from './person'
import { ReactionThumbArt, reactionLabel, thumbFromTake, type ReactionThumbData } from './reactionThumb'
import './classicGrid.css'

/**
 * The classic grid (design_v3; founder approved, Dec 28, 2026): three square pictures across with a hairline gap, as
 * everyone knows it, on Discover and on every profile. A post is a square corner picture; a reaction is the corner
 * frame (reactionThumb.tsx), so the two are told apart without a word; a post of words is on its maker's soft tint, or
 * the colour they chose. `lead`: the first tile twice the size (Discover). `tall`: 3:4 tiles, the shape of a phone's photo, so
 * one shows whole; anything else fills the tile, its crop kept near the top, where faces are (profiles; founder, Jan 1, 2027).
 */
export function ClassicGrid({ label, testId, lead = false, tall = false, children }: { label: string; testId?: string; lead?: boolean; tall?: boolean; children: ReactNode }) {
  return (
    <ul className="v8g" aria-label={label} data-testid={testId} data-lead={lead ? '' : undefined} data-tall={tall ? '' : undefined} data-layout="classic">
      {children}
    </ul>
  )
}

export function ClassicTile({
  post,
  label,
  state,
  mark = null,
  unavailable = false,
  action,
  onClick,
  testId = 'grid-tile',
}: {
  post: Post
  /** The tile's name (its picture is decoration). */
  label: string
  state?: unknown
  /** A corner word where the picture can't say it ("Story", "Repost"). */
  mark?: string | null
  unavailable?: boolean
  /** A control on the tile (Saved: Remove). */
  action?: ReactNode
  onClick?: () => void
  testId?: string
}) {
  const reaction = usePostReaction(post.id)?.reaction ?? null
  return (
    <li className="v8g-cell" style={personStyle(post.author.id)}>
      <Link
        to={`/app/post/${post.id}`}
        state={state}
        onClick={onClick}
        aria-label={label}
        className="v8g-tile"
        data-testid={testId}
        data-kind={reaction ? 'reaction' : (post.media?.kind ?? 'text')}
        data-post-id={post.id}
        data-unavailable={unavailable ? 'true' : undefined}
      >
        {reaction ? <ReactionThumbArt d={thumbFromTake(post, reaction)} size="tile" /> : <PostTileArt post={post} unavailable={unavailable} />}
        {mark && (
          <span className="v8g-mark" aria-hidden="true" data-testid="grid-tile-badges" data-mark={mark.toLowerCase()}>
            {mark}
          </span>
        )}
      </Link>
      {action && <span className="v8g-action">{action}</span>}
    </li>
  )
}

/** A reaction read on its own (the reactions feed, the interest page's Reactions): the corner frame, named in full. */
export function ClassicReactionTile({ d, state }: { d: ReactionThumbData; state?: unknown }) {
  return (
    <li className="v8g-cell" style={personStyle(d.reactor.id)}>
      <Link to={`/app/post/${d.id}`} state={state} aria-label={reactionLabel(d)} className="v8g-tile" data-testid="mosaic-tile" data-kind="reaction" data-post-id={d.id}>
        <ReactionThumbArt d={d} size="tile" />
      </Link>
    </li>
  )
}

export function ClassicGridSkeleton({ label = 'Loading posts', lead = false }: { label?: string; lead?: boolean }) {
  return (
    <div className="v8g" role="status" aria-label={label} data-lead={lead ? '' : undefined} data-testid="v8-grid-skeleton">
      {Array.from({ length: lead ? 6 : 9 }, (_, i) => (
        <span key={i} className="v8g-cell v8g-skel" />
      ))}
    </div>
  )
}

function PostTileArt({ post, unavailable = false }: { post: Post; unavailable?: boolean }) {
  const skin = useV8Skin()
  const chosen = usePostExtras(post.media ? null : post.id)?.skin
  const field = isPostSkinId(chosen) ? skinField(chosen, skin, V8_LIGHT_BLOCKS[0]) : null
  if (unavailable) return <WordsArt text="This post is no longer available" />
  if (post.media?.kind === 'photo') return <PhotoArt post={post} />
  if (post.media?.kind === 'video')
    return (
      <span className="v8g-pic" aria-hidden="true">
        <VideoThumb post={post} badge={false} />
        <span className="v8g-time">
          <Play className="fill-current" />
          {formatDuration(post.media.durationMs)}
        </span>
      </span>
    )
  return <WordsArt text={tileExcerpt(post.body)} style={field ? { background: field.field, color: field.text } : undefined} />
}

function WordsArt({ text, style }: { text: string; style?: CSSProperties }) {
  return (
    <span className="v8g-words" aria-hidden="true" data-testid="grid-tile-text-box" style={style}>
      <span data-testid="grid-tile-text">{text}</span>
    </span>
  )
}

/** A photo's feed picture. One that can't load is reported (mosaicGrid.tsx), so Discover's grid closes up around it; anywhere
    else its words stand in for it (or its maker's name), never an empty tile. */
function PhotoArt({ post }: { post: Post }) {
  const postId = post.id
  const { links, failed } = usePhotoLinks(postId)
  useEffect(() => {
    if (links === null) markMediaBroken(postId)
  }, [links, postId])
  if (links === null) return <WordsArt text={tileExcerpt(post.body) || post.author.displayName} />
  return (
    <span className="v8g-pic" aria-hidden="true">
      {links && <img src={links.feed} alt="" loading="lazy" decoding="async" onError={() => (markMediaBroken(postId), failed())} data-testid="grid-photo" />}
    </span>
  )
}
