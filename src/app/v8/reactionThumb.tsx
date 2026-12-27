import { useEffect, useState, type ReactNode } from 'react'
import { CornerDownRight, Play } from 'lucide-react'
import type { MemberSummary, Post, PostMedia, PostReaction, ReactionItem, ReactionMediaInfo } from '../api'
import { MemberAvatar } from '../components'
import { usePhotoLinks } from '../media'
import { useVideoLinks } from '../video'
import { markMediaBroken } from '../mosaicGrid'
import type { V8Field } from '../v8Colour'
import { v8FieldStyle } from '../v8Primitives'
import { useSequencePoster, useTakeClipPicture, type TakeClipPicture } from './reactionPoster'
import { useFeaturesState } from '../onboarding'
import { VideoFrame } from './videoFrame'
import './reactionThumb.css'

/**
 * v8.3 (design_v3; founder, Dec 25: "the reactions posts don't have thumbnails" and "we need a unique thumbnail to
 * capture the essence of the reaction and what it stands for"): the reaction thumbnail. It says at a glance "someone
 * responded to someone else's post", in the brand's own reaction language: the two-tone split (cobalt and seafoam, the
 * logo's and the + button's), the branded reaction icon, and both people.
 *
 * Only what the existing reads give: app_reactions_feed and app_top_reactions carry the reaction's own media (signed by
 * the reaction's id) and the original's (signed by the original's id); the interest page's takes carry the original
 * through app_post_reactions (the batched read its tiles already make). No new read.
 */

/** What a reaction thumbnail needs, from any of the reads. */
export type ReactionThumbData = {
  id: string
  /** The reaction's own words ('' when none). */
  body: string
  likeCount: number
  reactor: MemberSummary
  /** The original's creator (null when the original is gone or not shown). */
  creator: MemberSummary | null
  /** The reaction's own picture, as a post the media hooks sign (its own id), or null (words, a sequence). */
  own: Post | null
  /** The original's picture, as a post (the original's id), or null (a words post, or not shown). */
  original: Post | null
  /** The reaction's own video length (ms) when it is a video. */
  durationMs: number
  /** v8.3: a sequenced video reaction's media (its clips are pieces, so `own` is null): its first clip's poster is the
   * front card's picture (reactionPoster.ts). Absent for every other reaction. */
  sequence?: ReactionMediaInfo | null
  /** v8.3: a take with no media of its own, from a read that does not say whether it is a recorded video reaction
   * (thumbFromTake): its clip links are asked for (reactionPoster.ts useTakeClipPicture), and its first clip's poster or
   * frame is the front card. Only a take with no clips keeps the words card. */
  askClips?: boolean
}

const asPost = (id: string, author: MemberSummary, media: PostMedia | null): Post | null => (media ? ({ id, author, media, body: '' } as unknown as Post) : null)

/** A row of app_reactions_feed or app_top_reactions as a thumbnail. A sequenced take has no single picture to sign. */
export function thumbFromItem(r: ReactionItem): ReactionThumbData {
  const m = r.media
  const own: PostMedia | null =
    m && m.source === 'post'
      ? m.kind === 'video'
        ? { kind: 'video', width: m.width ?? 720, height: m.height ?? 1280, description: null, durationMs: (m.durationSeconds ?? 0) * 1000, poster: m.hasPoster }
        : { kind: 'photo', width: m.width ?? 1200, height: m.height ?? 1500, description: null }
      : null
  return {
    id: r.id,
    body: r.body,
    likeCount: r.likeCount,
    reactor: r.reactor,
    creator: r.original.creator,
    own: asPost(r.id, r.reactor, own),
    original: asPost(r.original.id, r.original.creator, r.original.media),
    durationMs: m?.kind === 'video' ? (m.durationSeconds ?? 0) * 1000 : 0,
    sequence: m && m.source === 'sequence' ? m : null,
  }
}

/** A take (a post that is a reaction) with what app_post_reactions says of its original. */
export function thumbFromTake(p: Post, reaction: PostReaction | null): ReactionThumbData {
  const orig = reaction?.state === 'available' ? reaction.original : null
  return {
    id: p.id,
    body: p.body,
    likeCount: p.likeCount,
    reactor: p.author,
    creator: orig?.author ?? reaction?.originalCreator ?? null,
    own: p.media ? p : null,
    original: orig ? asPost(orig.id, orig.author, orig.media) : null,
    durationMs: p.media?.kind === 'video' && p.media.durationMs > 0 ? p.media.durationMs : 0,
    askClips: !p.media,
  }
}

const first = (m: MemberSummary) => m.displayName.trim().split(/\s+/)[0] || m.displayName

/** "Priya reacted to Marcus's post", for the link's name (the thumbnail itself is decoration). */
export function reactionLabel(d: ReactionThumbData): string {
  const what = d.creator ? `reacted to ${d.creator.displayName}'s post` : 'reacted to a post'
  const words = d.body.trim() ? `: ${d.body.trim()}` : ''
  const likes = d.likeCount > 0 ? `. ${d.likeCount === 1 ? '1 like' : `${d.likeCount.toLocaleString('en')} likes`}` : ''
  return `${d.reactor.displayName} ${what}${words}${likes}`
}

// ---------------------------------------------------------------------------
// The pictures: a photo's feed variant or a video's poster (never the file). A failure closes the tile up (the
// failed-media registry) only for the reaction's own picture; a failed original just falls back to the people.

/** `frame`: a poster-less video's signed link, for its own still frame (videoFrame.tsx) over the navy card. */
type Pic = { src: string | null; video: boolean; placeholder: boolean; frame?: string | null }
function PicOf({ post, onFail, children }: { post: Post | null; onFail?: boolean; children: (p: Pic) => ReactNode }) {
  if (!post) return <>{children({ src: null, video: false, placeholder: false })}</>
  return post.media?.kind === 'video' ? <PosterPic post={post} onFail={onFail}>{children}</PosterPic> : <PhotoPic post={post} onFail={onFail}>{children}</PhotoPic>
}
function PhotoPic({ post, onFail, children }: { post: Post; onFail?: boolean; children: (p: Pic) => ReactNode }) {
  const { links } = usePhotoLinks(post.id)
  useEffect(() => {
    if (links === null && onFail) markMediaBroken(post.id)
  }, [links, post.id, onFail])
  return <>{children({ src: links?.feed ?? null, video: false, placeholder: false })}</>
}
function PosterPic({ post, onFail, children }: { post: Post; onFail?: boolean; children: (p: Pic) => ReactNode }) {
  const media = post.media?.kind === 'video' ? post.media : null
  // v8.3: every video asks for its links (the shared, batched cache): the poster, else the file for its own frame.
  const links = useVideoLinks(media ? post.id : null)
  void onFail
  const frame = links && !links.poster && links.src ? links.src : null
  return <>{children({ src: links?.poster ?? null, video: true, placeholder: !media?.poster, frame })}</>
}

function Img({ pic, className }: { pic: Pic; className?: string }) {
  if (pic.src) return <img src={pic.src} alt="" decoding="async" loading="lazy" className={className ?? 'v8rt-img'} data-testid="v8-reaction-picture" />
  if (pic.video) return <VideoCard frame={pic.frame ?? null} className={className} />
  return null
}

/** The navy video card; a poster-less video's own still frame over it. A failed frame leaves the navy card (the
 * reaction is never closed up for it). */
function VideoCard({ frame, className }: { frame: string | null; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  return (
    <>
      <span className={`v8rt-vidph ${className ?? ''}`} data-testid="v8-reaction-video-neutral"><Play className="size-5 fill-current" strokeWidth={2} /></span>
      {frame && failed !== frame && <VideoFrame src={frame} onError={() => setFailed(frame)} className="v8rt-frame" testId="v8-reaction-frame" />}
    </>
  )
}

const hasPic = (p: Pic) => !!p.src || p.video

function Ribbon({ d }: { d: ReactionThumbData }) {
  return (
    <span className="v8rt-ribbon" data-testid="v8-reaction-ribbon">
      <CornerDownRight className="size-3.5 shrink-0" strokeWidth={2.6} aria-hidden="true" />
      <span className="truncate">{d.creator ? `Reacted to ${first(d.creator)}` : 'Reaction'}</span>
    </span>
  )
}

export type ThumbSize = 'tile' | 'hero' | 'mini'

/** A take's first clip, when it may be a recorded video reaction (askClips) and take_sequencing is on; else null. */
export function useTakeClip(d: ReactionThumbData): TakeClipPicture | null | undefined {
  const sequencing = useFeaturesState()?.takeSequencing === true
  return useTakeClipPicture(!d.own && d.askClips && sequencing ? d.id : null)
}

/** Whether the front card shows a picture (its own photo or video, or a recorded reaction's clip), not its words. */
export function useFrontIsPicture(d: ReactionThumbData): boolean {
  const clip = useTakeClip(d)
  return !!d.own || d.sequence?.kind === 'video' || !!clip
}

/**
 * The thumbnail's picture area (it fills its box), the founder's pick of three (Dec 26, "Stacked"): the original as a
 * smaller card tilted behind (its picture, else its creator's face), the reaction in front (its picture or poster, else
 * its words in navy on white), the reactor's face ringed in seafoam and, from tile size up, a "Reacted to X" ribbon.
 * Words to words: the two faces and the quote. The tilt is slight, so a full grid stays calm.
 */
export function ReactionThumbArt({ d, size, field }: { d: ReactionThumbData; size: ThumbSize; field: V8Field }) {
  // v8.3: a sequenced video reaction has no own media to sign; its first clip's poster stands in, so the front card
  // always has a picture when the database says there is one (else the neutral video card, as for any video).
  const seq = useSequencePoster(d.own ? null : d.id, d.sequence)
  // A take that may be a recorded video reaction (no own media, nothing said): its first clip's poster, else that
  // clip's own frame, with a play badge. A take with no clips is a words reaction and keeps the words card.
  const clip = useTakeClip(d)
  const seqPic: Pic | null =
    !d.own && d.sequence?.kind === 'video'
      ? { src: seq, video: true, placeholder: !seq }
      : !d.own && clip
        ? { src: clip.poster, video: true, placeholder: !clip.poster, frame: clip.poster ? null : clip.frame }
        : null
  return (
    <PicOf post={d.original}>
      {(orig) => (
        <PicOf post={d.own} onFail>
          {(ownPic) => {
            const own = seqPic ?? ownPic
            return (
            <span className="v8rt" data-size={size} data-has-original={hasPic(orig) ? '' : undefined} data-has-own={hasPic(own) ? '' : undefined} style={v8FieldStyle(field)} aria-hidden="true" data-testid="v8-reaction-thumb">
              <Stack d={d} size={size} orig={orig} own={own} />
            </span>
            )
          }}
        </PicOf>
      )}
    </PicOf>
  )
}

/** (B) Stacked: the original as a smaller tilted card behind, the reaction in front with its maker's ring. */
function Stack({ d, size, orig, own }: { d: ReactionThumbData; size: ThumbSize; orig: Pic; own: Pic }) {
  return (
    <>
      <span className="v8rt-stack-back">{hasPic(orig) ? <Img pic={orig} /> : <span className="v8rt-stack-none"><MemberAvatar member={d.creator ?? d.reactor} size={size === 'mini' ? 18 : 44} /></span>}</span>
      <span className="v8rt-stack-front" data-words={hasPic(own) ? undefined : ''}>
        {hasPic(own) ? <Img pic={own} /> : <span className="v8rt-stack-quote">{size === 'mini' ? '“”' : `“${d.body.trim() || 'Reacted'}”`}</span>}
      </span>
      {size !== 'mini' && (
        <>
          <span className="v8rt-stack-face">
            <MemberAvatar member={d.reactor} size={size === 'hero' ? 56 : 40} />
          </span>
          <Ribbon d={d} />
          {d.durationMs > 0 ? <Dur ms={d.durationMs} /> : own.video && (own.src || own.frame) ? <PlayBadge /> : null}
        </>
      )}
    </>
  )
}

/** A video front card whose length is not known here (a recorded reaction's first clip): a play mark only. */
function PlayBadge() {
  return (
    <span className="v8rt-dur" data-testid="v8-reaction-play">
      <Play className="size-3 fill-current" strokeWidth={2} />
    </span>
  )
}

function Dur({ ms }: { ms: number }) {
  const s = Math.round(ms / 1000)
  return (
    <span className="v8rt-dur">
      <Play className="size-3 fill-current" strokeWidth={2} />
      {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}
    </span>
  )
}

