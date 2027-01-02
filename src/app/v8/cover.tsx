import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { Post } from '../api'
import { PostPhoto, usePhotoLinks } from '../media'
import { PostVideo } from '../video'
import { FRAME_MIN, TILE_LANDSCAPE_FROM, frameRatio } from './tileShape'
import { postLook } from './postLook'
import './feed.css'
import './mix.css'

/**
 * "The cover" (design_v3; founder approved, Dec 28, 2026): one post as one picture, on Home and on its own page. `head`
 * (who, and the menu) sits on the top of the picture and `children` (the caption, who reacted) on the foot, each on a
 * shade of its own, so white text reads on any photo (feed.css).
 *
 *   fill    a portrait or square photo or video is the cover, whole at its own shape (frameRatio)
 *   stage   a landscape one is shown whole at its own shape, never cropped to fit (founder, Dec 26), inside a tall cover;
 *           behind a photo is the same photo, blurred
 *   words   no picture: the words are the cover, on the standard blue or the colour the creator chose
 *
 * In "the mix" (postLook.ts) the head is above the picture, and who reacted and the caption are under it: nothing is on it,
 * and every picture is at its own shape.
 */
export function V8Cover({
  post,
  chosen,
  head,
  testId,
  caption,
  reactions,
  children,
}: {
  post: Post
  /** The colour a words post's creator chose for it (postSkins.ts). */
  chosen?: { field: string; text: string } | null
  head: ReactNode
  testId: string
  caption?: ReactNode
  /** Who reacted: a row of its own under the picture in the mix (founder, Jan 1, 2027), on the cover's foot otherwise. */
  reactions?: ReactNode
  children?: ReactNode
}) {
  const mix = postLook() === 'mix'
  const media = post.media?.kind === 'photo' || post.media?.kind === 'video' ? post.media : null
  const ratio = media ? frameRatio(media) : 0
  const fit = !media ? 'words' : ratio >= TILE_LANDSCAPE_FROM && !mix ? 'stage' : 'fill'
  // A tall photo can be taller than its frame (feed.css caps it on a computer, and past 9:16 anywhere): it stays whole, with
  // the same photo, blurred, beside it. "long" is past 9:16, where that shows on a phone too.
  const own = media?.kind === 'photo' && media.width > 0 && media.height > 0 ? media.width / media.height : null
  const tall = own === null || own >= 0.8 ? null : own < FRAME_MIN ? 'long' : 'tall'
  const cover = (
    <div
      className="v8f-cover"
      data-fit={fit}
      data-kind={media?.kind}
      data-skin-chosen={chosen ? '' : undefined}
      data-testid="v8-cover"
      style={chosen ? ({ '--v8f-words': chosen.field, '--v8f-words-t': chosen.text } as CSSProperties) : undefined}
    >
      {!mix && head}
      {fit === 'stage' && media?.kind === 'photo' && <Backdrop postId={post.id} />}
      {media && (
        // The picture at the same shape and framing everywhere (frameRatio): opening a post never crops or zooms it.
        <div className="v8f-media" data-testid={testId} data-ratio={ratio.toFixed(3)} data-tall={tall ?? undefined} style={{ '--v8h-ratio': String(ratio) } as CSSProperties}>
          {tall && <Backdrop postId={post.id} />}
          {media.kind === 'photo' ? <PostPhoto post={post} bleed={false} /> : <PostVideo post={post} />}
        </div>
      )}
      <div className="v8f-foot">
        {(!mix || !media) && caption}
        {!mix && reactions}
        {children}
      </div>
    </div>
  )
  if (!mix) return cover
  return (
    <>
      {head}
      {cover}
      {reactions}
      {media && caption}
    </>
  )
}

function Backdrop({ postId }: { postId: string }) {
  const { links } = usePhotoLinks(postId)
  return (
    <span className="v8f-back" aria-hidden="true">
      {links && <img src={links.feed} alt="" loading="lazy" decoding="async" />}
    </span>
  )
}

/** The caption on a cover: its first lines, and "more" when there is more of it (the link round it opens the post). */
export function CoverCaption({ children }: { children: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [cut, setCut] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (el) setCut(el.scrollHeight > el.clientHeight + 2)
  }, [children])
  return (
    <>
      <span className="v8f-cap-t" ref={ref} data-testid="post-caption">
        {children}
      </span>
      {cut && (
        <span className="v8f-cap-more" aria-hidden="true">
          more
        </span>
      )}
    </>
  )
}
