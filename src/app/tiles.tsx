import clsx from 'clsx'
import { Link } from 'react-router-dom'
import type { Post } from './api'
import { hueFor } from './api'
import { PhotoThumb } from './media'
import { VideoThumb } from './video'
import { useIsOfficial } from './officialContext'
import { isWelcomeText } from './officialWelcome'
import { SplitpostLogo } from '../logo/SplitpostLogo'

/**
 * Brand tints for designed surfaces that have no photo (SP-UAT-001 finding 3):
 * text-only posts, initials and empty tiles. Apricot, seafoam, cobalt and
 * sand, each with the ink that reads on it (WCAG AA). Chosen from an id, so a
 * member or post keeps its tint everywhere.
 */
export const TINTS = [
  { bg: '#fde6d3', fg: '#5a2a0b' },
  { bg: '#d8efe9', fg: '#173f37' },
  { bg: '#dce4f6', fg: '#172f70' },
  { bg: '#f1e8d6', fg: '#46391c' },
] as const

export function tintFor(id: string) {
  return TINTS[hueFor(id) % TINTS.length]
}

/**
 * The start of a text post for a tile (UX-17): at most `max` characters, cut
 * at a word boundary and ended with an ellipsis, so a tile never shows half
 * a word or half a line. The tile's line clamp then trims it to what fits.
 */
export function excerpt(body: string, max = 140): string {
  const text = body.replace(/\s+/g, ' ').trim()
  if (text.length <= max) return text
  const cut = text.slice(0, max + 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > max * 0.5 ? cut.slice(0, space) : text.slice(0, max)).replace(/[\s.,;:!?'"“”‘’-]+$/u, '')}…`
}

/**
 * One post as a square grid tile (Discover's "Posts you might value", a
 * profile's posts). A photo fills the tile; a video shows its poster or first
 * frame with a small video mark (cobalt until it loads); a text post is set in the display face on its tint. The link names
 * the post, so the picture itself is decorative.
 */
export function PostTile({ post, className }: { post: Post; className?: string }) {
  const kind = post.media?.kind
  const t = tintFor(post.id)
  // The official welcome post: the first face of "How Splitpost works" (welcome.tsx), not its raw text.
  const welcome = useIsOfficial(post.author.id) && !kind && isWelcomeText(post.body)
  const text = !kind && !welcome ? excerpt(post.body) : ''
  // A text tile's name holds exactly the words it shows (WCAG 2.5.3).
  const label = welcome
    ? `How Splitpost works, the welcome post by ${post.author.displayName}`
    : text
      ? `Post by ${post.author.displayName}: ${text}`
      : `${kind === 'photo' ? 'Photo post' : kind === 'video' ? 'Video post' : 'Post'} by ${post.author.displayName}${post.body ? `: ${excerpt(post.body, 80)}` : ''}`
  return (
    <Link
      to={`/app/post/${post.id}`}
      aria-label={label}
      data-testid="post-tile"
      data-kind={kind ?? 'text'}
      className={clsx('@container relative block aspect-square overflow-hidden focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-300', className)}
      style={kind || welcome ? undefined : { background: t.bg, color: t.fg }}
    >
      {welcome && (
        <span aria-hidden="true" className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-brand-600 p-3 text-center text-white">
          <SplitpostLogo className="h-12 w-12" />
          <span className="font-display text-meta font-extrabold leading-snug">How Splitpost works</span>
        </span>
      )}
      {kind === 'photo' && <PhotoThumb post={post} />}
      {kind === 'video' && <VideoThumb post={post} />}
      {!kind && !welcome && (
        // UX-17: the padding sits outside the clamped text, so no part of a further line shows; the
        // number of lines follows the tile's size (a third of a phone, or of the 600px column).
        <span aria-hidden="true" className="absolute inset-0 overflow-hidden p-3">
          <span
            data-testid="tile-text"
            className="line-clamp-3 font-display text-body font-extrabold leading-snug break-words @[7rem]:line-clamp-4 @[8.5rem]:line-clamp-5 @[10rem]:line-clamp-6 @[11.5rem]:line-clamp-7"
          >
            {text}
          </span>
        </span>
      )}
    </Link>
  )
}

/**
 * The branded default cover (SP-UX-001 UX-10 step 1): the split seam over a
 * cobalt field, as in the mark. Varied by member id with brand colours only
 * (the cobalt field, its raised and deep shades, and the apricot seam), so each member
 * keeps the same cover everywhere until custom covers arrive.
 */
export const COVER_COLOURS = {
  field: '#2447a6',
  raised: '#3156b5',
  deep: '#172f70',
  seam: '#f6b888',
} as const

export type CoverVariant = { angle: number; seamY: number; mirror: boolean; raisedX: number; raisedY: number; deepX: number }

/** The preview's default cover, varied a little by member id: the seam's angle and height, the two shapes, and which way it runs. */
export function coverFor(id: string): CoverVariant {
  const a = hueFor(id)
  const b = hueFor(`${id}:cover`)
  return {
    angle: [-8, -6, -10, -7, -9][a % 5],
    seamY: 72 + (b % 4) * 4,
    mirror: Math.floor(a / 5) % 2 === 1,
    raisedX: 300 + (Math.floor(a / 10) % 4) * 20,
    raisedY: 30 + (Math.floor(b / 4) % 3) * 10,
    deepX: 40 + (Math.floor(b / 12) % 4) * 20,
  }
}

/**
 * The default cover as a decorative SVG that fills its 150px band (the
 * approved preview's art: the apricot seam over the cobalt field, with the
 * raised and deep cobalt shapes at 35%). No custom cover yet (January).
 */
export function ProfileCover({ id, className }: { id: string; className?: string }) {
  const v = coverFor(id)
  const c = COVER_COLOURS
  return (
    <svg
      viewBox="0 0 400 150"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
      className={clsx('block h-full w-full', className)}
      data-testid="profile-cover"
    >
      <rect width="400" height="150" fill={c.field} />
      <g transform={v.mirror ? 'translate(400 0) scale(-1 1)' : undefined}>
        <g opacity="0.35">
          <circle cx={v.raisedX} cy={v.raisedY} r="90" fill={c.raised} />
          <circle cx={v.deepX} cy="150" r="80" fill={c.deep} />
        </g>
        <rect x="-20" y={v.seamY} width="460" height="7" fill={c.seam} transform={`rotate(${v.angle} 200 ${v.seamY + 2})`} />
      </g>
    </svg>
  )
}
