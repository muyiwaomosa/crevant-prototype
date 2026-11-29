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
  const by = post.author.displayName
  return (
    // Named from what's on the tile plus screen-reader words, with no aria-label
    // over it, so the spoken name contains the visible text (WCAG 2.5.3):
    // "Post by X: <the text on the tile>", "How Splitpost works, the welcome post by X".
    // A photo or video tile shows no words, so its name is all screen-reader text.
    <Link
      to={`/app/post/${post.id}`}
      data-testid="post-tile"
      data-kind={kind ?? 'text'}
      className={clsx('relative block aspect-square overflow-hidden focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-300', className)}
      style={kind || welcome ? undefined : { background: t.bg, color: t.fg }}
    >
      {welcome && (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-brand-600 p-3 text-center text-white">
          <SplitpostLogo className="h-12 w-12" />
          <span className="font-display text-[14px] font-extrabold leading-snug">
            How Splitpost works<span className="sr-only">{`, the welcome post by ${by}`}</span>
          </span>
        </span>
      )}
      {kind === 'photo' && <PhotoThumb post={post} />}
      {kind === 'video' && <VideoThumb post={post} />}
      {kind && <span className="sr-only">{`${kind === 'photo' ? 'Photo post' : 'Video post'} by ${by}${post.body ? `: ${post.body.slice(0, 80)}` : ''}`}</span>}
      {!kind && !welcome && (
        <>
          <span className="sr-only">{`Post by ${by}${post.body ? ': ' : ''}`}</span>
          <span className="absolute inset-0 p-3 font-display text-[14px] font-extrabold leading-snug [display:-webkit-box] [-webkit-line-clamp:5] [-webkit-box-orient:vertical] overflow-hidden">
            {post.body}
          </span>
        </>
      )}
    </Link>
  )
}
