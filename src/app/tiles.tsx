import clsx from 'clsx'
import { useId } from 'react'
import { Link } from 'react-router-dom'
import type { Post } from './api'
import { hueFor } from './api'
import { PhotoThumb } from './media'
import { VideoThumb } from './video'
import { useIsOfficial } from './officialContext'
import { useSampleLabelSuffix } from './sampleCreators'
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
 *
 * @deprecated SP-UX-002 v1.3 S2: retired from the app. Its only caller, the
 * profile grid branch of PostList (never switched on), is gone; every post
 * now renders through PostItem (full or preview size). Kept only while its
 * unit tests (tiles.test.tsx, sampleCreators.test.tsx) still cover it; delete
 * it together with them once that removal is approved.
 */
export function PostTile({ post, className }: { post: Post; className?: string }) {
  const kind = post.media?.kind
  const t = tintFor(post.id)
  // The official welcome post: the first face of "How Splitpost works" (welcome.tsx), not its raw text.
  const welcome = useIsOfficial(post.author.id) && !kind && isWelcomeText(post.body)
  const text = !kind && !welcome ? excerpt(post.body) : ''
  // SP-ACT-001 R2.5: the tile shows no name, so its label says when the author is a sample creator.
  const by = `${post.author.displayName}${useSampleLabelSuffix(post.author.id)}`
  // A text tile's name holds exactly the words it shows (WCAG 2.5.3).
  const label = welcome
    ? `How Splitpost works, the welcome post by ${by}`
    : text
      ? `Post by ${by}: ${text}`
      : `${kind === 'photo' ? 'Photo post' : kind === 'video' ? 'Video post' : 'Post'} by ${by}${post.body ? `: ${excerpt(post.body, 80)}` : ''}`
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
 * The branded default cover (SP-UX-002 UX-37, option A "Split line"): a soft
 * cobalt gradient, lit faintly from the top left, crossed by one fine split
 * line at the logo's angle (an ivory hairline over a seafoam one). No text and
 * no photo; the picture overlaps its lower edge. Brand colours only, and the
 * same drawing for every member (it replaces UX-10's per-member seam).
 */
export const COVER_COLOURS = {
  /** The gradient: raised cobalt at the top left, the cobalt field, a deeper cobalt at the bottom right. */
  raised: '#3156b5',
  field: '#2447a6',
  deep: '#1e3c94',
  /** The soft light from the top left (white at 12%). */
  glow: '#ffffff',
  /** The split line: ivory over seafoam, both translucent. */
  line: '#faf7f1',
  lineSecond: '#a8d9cf',
} as const

export type CoverVariant = { angle: number; lineY: number; gap: number }

/** The logo's split angle, in degrees (the seam rises to the right). */
export const COVER_ANGLE = -14

/**
 * The default cover's geometry in its 600 x 200 drawing. Takes the member id
 * so callers keep one signature, but option A is the same for everyone.
 */
export function coverFor(_id: string): CoverVariant {
  return { angle: COVER_ANGLE, lineY: 112, gap: 7 }
}

/**
 * The default cover as a decorative SVG that fills its band (about 2.4:1 on
 * phones, 3:1 on computers), cropped from the centre so the line keeps its
 * angle at every width. Gradient ids are unique per instance.
 */
export function ProfileCover({ id, className }: { id: string; className?: string }) {
  const v = coverFor(id)
  const c = COVER_COLOURS
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const fill = `cover-fill-${uid}`
  const glow = `cover-glow-${uid}`
  return (
    <svg
      viewBox="0 0 600 200"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
      className={clsx('block h-full w-full', className)}
      style={{ background: c.field }}
      data-testid="profile-cover"
      data-cover="split-line"
    >
      <defs>
        <linearGradient id={fill} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={c.raised} />
          <stop offset="0.55" stopColor={c.field} />
          <stop offset="1" stopColor={c.deep} />
        </linearGradient>
        <radialGradient id={glow} cx="0.15" cy="0" r="0.9">
          <stop offset="0" stopColor={c.glow} stopOpacity="0.12" />
          <stop offset="1" stopColor={c.glow} stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="600" height="200" fill={`url(#${fill})`} />
      <rect width="600" height="200" fill={`url(#${glow})`} />
      <g transform={`rotate(${v.angle} 300 100)`} strokeWidth="1.25" data-testid="cover-split-line">
        <line x1="-120" y1={v.lineY} x2="720" y2={v.lineY} stroke={c.line} strokeOpacity="0.38" />
        <line x1="-120" y1={v.lineY + v.gap} x2="720" y2={v.lineY + v.gap} stroke={c.lineSecond} strokeOpacity="0.5" />
      </g>
    </svg>
  )
}
