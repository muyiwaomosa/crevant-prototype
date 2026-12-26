import { useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeftRight, Move } from 'lucide-react'
import type { Post, ReactionOriginal } from '../api'
import { MemberAvatar } from '../components'
import { PhotoThumb } from '../media'
import { PostVideo, VideoThumb } from '../video'
import { originalNoun } from '../reactionChooser'
import { paletteField } from '../v8Colour'
import { v8FieldStyle } from '../v8Primitives'
import { usePostExtras } from '../postExtras'
import { isPostSkinId, skinField } from '../postSkins'
import { ReactionLayoutBar, useReactionLayoutMode } from '../reactionLayout'
import { useV8Skin } from './otherShared'

/**
 * Splitpost v8.3 (design_v3): the reaction view. The founder's "Create and React" board (last column, "Reaction view,
 * video PiP") with the founder's Dec 26 correction ("both screens must not obstruct each other"):
 *
 * - Stacked (the default): the ORIGINAL in its own frame at its true shape (landscape full width on top; portrait and
 *   square side by side with the reaction, both the original's height), the reaction in a frame of its own, each with
 *   its creator's chip ("Original post" links to its page; "Video reaction" or "Photo reaction"). Nothing covers
 *   anything, and each video keeps its own controls. Swap changes their places.
 * - Picture in picture: the original fills the frame (fitted, never cropped), the reaction in a small window (30% of
 *   the width) with a white border in a corner away from the video controls; a tap on the window swaps the two, Move
 *   puts it in the next corner.
 * - The row under the frame: the 50/50 chip (today's, only while live_points and reaction_identity are on), Stacked |
 *   PiP (remembered on this device, shared with the reaction player) and Swap.
 * - A written reaction has no window: the original alone, the words in the colour block (otherPost.tsx). A written
 *   original is shown as its words on its own colour; with it there is no PiP (a window would cover the words).
 *
 * Nothing new is read. The original's video plays here as a preview (counted = false: never a new place to earn,
 * SP-PRODUCT-004 3.1); the reaction's own video counts as on the post's own page before.
 */

type Side = 'original' | 'reaction'
export type PipCorner = 'top-right' | 'bottom-right' | 'bottom-left' | 'top-left'
const NEXT_CORNER: Record<PipCorner, PipCorner> = { 'top-right': 'bottom-right', 'bottom-right': 'bottom-left', 'bottom-left': 'top-left', 'top-left': 'top-right' }
const CORNER_WORDS: Record<PipCorner, string> = { 'top-right': 'top right', 'bottom-right': 'bottom right', 'bottom-left': 'bottom left', 'top-left': 'top left' }

const reactionKind = (post: Post) => (post.media?.kind === 'video' ? 'Video reaction' : 'Photo reaction')

const ratioOf = (m: Post['media'] | null | undefined): number | null =>
  m && (m.kind === 'photo' || m.kind === 'video') && m.width > 0 && m.height > 0 ? Math.min(16 / 9, Math.max(9 / 16, m.width / m.height)) : null

/**
 * The original's frame: its own aspect ratio (landscape 16:9, square, portrait 4:5 or 9:16), held between 9:16 and
 * 16:9, so the whole original shows with nothing cropped (its picture is fitted, never filled). A written original is 4:5.
 */
export function frameRatio(original: ReactionOriginal): number {
  return ratioOf(original.media) ?? 0.8
}

/** Landscape originals stack above the reaction; portrait and square ones sit beside it. */
export function frameShape(ratio: number): 'landscape' | 'square' | 'portrait' {
  return ratio > 1.05 ? 'landscape' : ratio >= 0.9 ? 'square' : 'portrait'
}

function Chip({ who, sub, testId }: { who: Post['author']; sub: string; testId: string }) {
  return (
    <>
      <MemberAvatar member={who} size={28} />
      <span className="v8o-rxf-chip-text">
        <b>{who.displayName}</b>
        <small data-testid={`${testId}-sub`}>{sub}</small>
      </span>
    </>
  )
}

/** The original's words on its own colour (its creator's skin, else the palette). */
function OriginalWords({ original }: { original: ReactionOriginal }) {
  const skin = useV8Skin()
  const extras = usePostExtras(original.id)
  const field = skinField(isPostSkinId(extras?.skin) ? extras.skin : null, skin, paletteField(0, skin))
  return (
    <span className="v8o-rxf-words" style={v8FieldStyle(field)} data-testid="v8-rxf-words">
      <span className="v8o-rxf-words-text" aria-hidden="true">
        {original.body}
      </span>
    </span>
  )
}

export function V8ReactionFrame({ post, original, chip }: { post: Post; original: ReactionOriginal; chip: ReactNode }) {
  const [mode, setMode] = useReactionLayoutMode()
  const [swapped, setSwapped] = useState(false)
  const [corner, setCorner] = useState<PipCorner>('top-right')
  const [said, setSaid] = useState('')
  const own = post.media?.kind === 'photo' || post.media?.kind === 'video' ? post.media : null
  const visual = original.media?.kind === 'photo' || original.media?.kind === 'video' ? original.media : null
  const originalPost = { id: original.id, media: original.media, author: original.author, body: original.body, createdAt: original.createdAt } as Post
  const noun = originalNoun(original.media)
  const originalName = original.author.displayName
  const reactorName = post.author.displayName
  const kind = reactionKind(post)
  const ratio = frameRatio(original)
  const shape = visual ? frameShape(ratio) : 'text'
  // PiP only where there are two pictures and the original is a picture (a window would cover a written original).
  const layout = own && visual && mode === 'pip' ? 'pip' : 'stacked'
  const openOriginal = `Open ${originalName}’s original ${noun}`
  const reactionFirst = !!own && swapped
  const swapLabel =
    layout === 'pip' ? (reactionFirst ? `Show ${originalName}’s original ${noun} larger` : `Show ${reactorName}’s ${kind.toLowerCase()} larger`) : `Swap ${originalName}’s original and ${reactorName}’s reaction`
  const swap = () => {
    setSwapped((s) => !s)
    setSaid(
      layout === 'pip'
        ? reactionFirst
          ? `Showing ${originalName}’s original ${noun} larger`
          : `Showing ${reactorName}’s ${kind.toLowerCase()} larger`
        : reactionFirst
          ? `${originalName}’s original first`
          : `${reactorName}’s reaction first`,
    )
  }

  const originalChip = (linked: boolean) =>
    linked ? (
      <Link to={`/app/post/${original.id}`} className="v8o-rxf-chip" aria-label={openOriginal} data-testid="v8-rxf-original-chip">
        <Chip who={original.author} sub="Original post" testId="v8-rxf-original-chip" />
      </Link>
    ) : (
      <span className="v8o-rxf-chip" aria-hidden="true" data-testid="v8-rxf-original-chip">
        <Chip who={original.author} sub="Original post" testId="v8-rxf-original-chip" />
      </span>
    )
  const reactionChip = (
    <span className="v8o-rxf-chip" aria-hidden="true" data-testid="v8-rxf-reaction-chip">
      <Chip who={post.author} sub={kind} testId="v8-rxf-reaction-chip" />
    </span>
  )

  // The two pictures, each able to fill a frame (with its own controls, for a video).
  const originalMedia = visual ? (
    visual.kind === 'video' ? (
      <PostVideo post={originalPost} bleed counted={false} />
    ) : (
      <span className="v8o-rxf-fill" role="img" aria-label={`${originalName}’s original photo${visual.description ? `: ${visual.description}` : ''}`}>
        <PhotoThumb post={originalPost} />
      </span>
    )
  ) : null
  const reactionMedia = own ? (
    own.kind === 'video' ? (
      <PostVideo post={post} bleed />
    ) : (
      <span className="v8o-rxf-fill" role="img" aria-label={`${reactorName}’s photo reaction${own.description ? `: ${own.description}` : ''}`}>
        <PhotoThumb post={post} />
      </span>
    )
  ) : null

  const split = chip ? (
    <span className="v8o-rxf-split" data-testid="v8-split-chip">
      {chip}
    </span>
  ) : undefined
  const moveWindow = (
    <button
      type="button"
      className="v8o-rxf-move"
      onClick={() => {
        const c = NEXT_CORNER[corner]
        setCorner(c)
        setSaid(`Window moved to the ${CORNER_WORDS[c]}`)
      }}
      aria-label={`Move the window to the ${CORNER_WORDS[NEXT_CORNER[corner]]}`}
      title="Move the window"
      data-testid="v8-rxf-move"
    >
      <Move aria-hidden="true" />
    </button>
  )
  const bar = own ? (
    <ReactionLayoutBar
      mode={layout}
      onMode={(m) => {
        setMode(m)
        setSaid(m === 'pip' ? 'Picture in picture' : 'Stacked: both shown in full')
      }}
      onSwap={swap}
      swapLabel={swapLabel}
      pipAvailable={!!visual}
      start={
        layout === 'pip' ? (
          <>
            {split}
            {moveWindow}
          </>
        ) : (
          split
        )
      }
      className="v8o-rxf-bar"
    />
  ) : split ? (
    <div className="v8o-rxf-bar flex items-center">{split}</div>
  ) : null

  const status = (
    <span className="sr-only" role="status" data-testid="v8-rxf-status">
      {said}
    </span>
  )

  if (layout === 'pip') {
    const main: Side = reactionFirst ? 'reaction' : 'original'
    const mainKind = main === 'reaction' ? own!.kind : visual!.kind
    const pipSide: Side = main === 'reaction' ? 'original' : 'reaction'
    const pipRatio = (pipSide === 'reaction' ? ratioOf(post.media) : ratioOf(original.media)) ?? 0.8
    const pipFace =
      pipSide === 'reaction' ? (
        own!.kind === 'video' ? <VideoThumb post={post} /> : <PhotoThumb post={post} />
      ) : visual!.kind === 'video' ? (
        <VideoThumb post={originalPost} />
      ) : (
        <PhotoThumb post={originalPost} />
      )
    return (
      <div
        className="v8o-rxf"
        role="group"
        aria-label={`${reactorName}’s reaction to ${originalName}’s ${noun}`}
        style={{ '--rxf-r': ratio.toFixed(4) } as CSSProperties}
        data-testid="v8-reaction-frame"
        data-layout="pip"
        data-shape={shape}
        data-main={main}
        data-main-kind={mainKind}
        data-pip=""
      >
        <div className="v8o-rxf-box" data-testid="v8-rxf-box">
          <div className="v8o-rxf-main" data-testid="v8-rxf-main" data-side={main} data-kind={mainKind}>
            {main === 'reaction' ? reactionMedia : originalMedia}
          </div>
          <span className="v8o-rxf-at" data-pos={corner === 'top-left' ? 'top-right' : 'top-left'}>
            {main === 'reaction' ? reactionChip : originalChip(true)}
          </span>
          <button
            type="button"
            className="v8o-rxf-pip"
            data-corner={corner}
            style={{ aspectRatio: pipRatio.toFixed(4) }}
            data-ratio={pipRatio.toFixed(3)}
            onClick={swap}
            aria-label={swapLabel}
            title={swapLabel}
            data-testid="v8-rxf-swap"
            data-side={pipSide}
          >
            {pipFace}
            <span className="v8o-rxf-swapmark" aria-hidden="true">
              <ArrowLeftRight />
            </span>
            <span className="v8o-rxf-piplabel" aria-hidden="true" data-testid="v8-rxf-pip-label">
              {pipSide === 'reaction' ? `Reaction · ${reactorName.split(' ')[0]}` : `Original · ${originalName.split(' ')[0]}`}
            </span>
          </button>
        </div>
        {bar}
        {status}
      </div>
    )
  }

  // Stacked: each picture in its own frame, nothing over either.
  const originalCell = visual ? (
    <div className="v8o-rxf-cell" data-side="original" data-kind={visual.kind} style={{ aspectRatio: ratio.toFixed(4) }} data-testid="v8-rxf-original">
      <div className="v8o-rxf-media">{originalMedia}</div>
      <span className="v8o-rxf-at" data-pos="top-left">
        {originalChip(true)}
      </span>
    </div>
  ) : (
    <Link to={`/app/post/${original.id}`} className="v8o-rxf-cell v8o-rxf-textmain" data-side="original" data-kind="text" aria-label={`${openOriginal}: ${original.body}`} data-testid="v8-rxf-original">
      <span className="v8o-rxf-at" data-pos="top-left">
        {originalChip(false)}
      </span>
      <OriginalWords original={original} />
    </Link>
  )
  // Beside a portrait or square original the reaction takes the original's height; under a landscape one it is 4:3, no
  // taller than needed (filled and centred on the face); under a written one, its own shape held to 4:5 at the tallest.
  const side = !!own && (shape === 'portrait' || shape === 'square')
  const reactionRatio = side ? ratio : visual ? 4 / 3 : Math.max(0.8, ratioOf(post.media) ?? 0.8)
  const reactionCell = own ? (
    <div className="v8o-rxf-cell" data-side="reaction" data-kind={own.kind} style={{ aspectRatio: reactionRatio.toFixed(4) }} data-testid="v8-rxf-reaction">
      <div className="v8o-rxf-media">{reactionMedia}</div>
      <span className="v8o-rxf-at" data-pos="top-left">
        {reactionChip}
      </span>
    </div>
  ) : null
  return (
    <div
      className="v8o-rxf"
      role="group"
      aria-label={`${reactorName}’s reaction to ${originalName}’s ${noun}`}
      data-testid="v8-reaction-frame"
      data-layout="stacked"
      data-shape={shape}
      data-flow={side ? 'side' : 'stack'}
      data-first={reactionFirst ? 'reaction' : 'original'}
      data-pip={own ? '' : undefined}
    >
      <div className="v8o-rxf-cells" data-testid="v8-rxf-cells">
        {reactionFirst ? (
          <>
            {reactionCell}
            {originalCell}
          </>
        ) : (
          <>
            {originalCell}
            {reactionCell}
          </>
        )}
      </div>
      {bar}
      {status}
    </div>
  )
}
