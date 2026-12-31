import clsx from 'clsx'
import { useEffect, useState } from 'react'
import { Clapperboard, Play } from 'lucide-react'
import { buttonClass } from '../components/ui'
import type { Post, ReactionOriginal, TakePiece, VideoLinks } from './api'
import { useAppApi } from './AppApiContext'
import { useFeaturesState } from './onboarding'
import { SequencePlayer, type PlayerOriginal } from './takePlayer'
import { VideoThumb, useVideoLinks } from './video'
import { PhotoThumb } from './media'
import { REACTION_MEDIA_FRAME, immersiveAspect, reactionMediaStyle } from './reactionPlayer'
import { MentionText } from './mentionText'

/**
 * SP-PRODUCT-004 3.3 (take_sequencing): a sequenced take in the feed. The pieces of the takes on screen are read in
 * batches; the clips' links are signed only when the member presses Play, so scrolling past costs nothing. With the
 * switch off (or before the migration) nothing is read and takes show as ordinary takes.
 */

type Store = {
  pieces: Map<string, { value: TakePiece[] | null; at: number }>
  /** The takes whose read has come back (with pieces, without, or failed: then shown as ordinary takes). */
  settled: Set<string>
  request(id: string): void
  subscribe(fn: () => void): () => void
}
const TTL_MS = 60_000
const stores = new WeakMap<object, Store>()
function pieceStore(api: ReturnType<typeof useAppApi>): Store {
  const known = stores.get(api)
  if (known) return known
  const queue = new Set<string>()
  const listeners = new Set<() => void>()
  let timer: ReturnType<typeof setTimeout> | null = null
  const store: Store = {
    pieces: new Map(),
    settled: new Set(),
    request(id) {
      const have = store.pieces.get(id)
      if (!api.takeSegments || queue.has(id) || (have && Date.now() - have.at < TTL_MS)) return
      queue.add(id)
      timer ??= setTimeout(flush, 25)
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
  }
  async function flush() {
    timer = null
    const ids = [...queue]
    queue.clear()
    try {
      const got = (await api.takeSegments?.(ids)) ?? {}
      const at = Date.now()
      for (const id of ids) store.pieces.set(id, { value: got[id] ?? null, at })
    } catch {
      // An extra: the take still shows as an ordinary take.
    }
    for (const id of ids) store.settled.add(id)
    listeners.forEach((fn) => fn())
  }
  stores.set(api, store)
  return store
}

/** The pieces of a take, or null (an ordinary take, the switch off, or not read yet). */
export function useTakePieces(postId: string, isTake: boolean): TakePiece[] | null {
  return useTakePiecesRead(postId, isTake).pieces
}

/**
 * The pieces as useTakePieces gives them, and whether the read has settled: true once it has come back (or failed), or
 * straight away when nothing is read (the switches off, not a take, or the read missing). Splitpost v8.3: the reaction
 * page waits for it before choosing a layout, so a recorded reaction never shows another layout first.
 */
export function useTakePiecesRead(postId: string, isTake: boolean): { pieces: TakePiece[] | null; settled: boolean } {
  const api = useAppApi()
  const features = useFeaturesState()
  const on = features?.takeSequencing === true && isTake
  const store = pieceStore(api)
  const [, bump] = useState(0)
  useEffect(() => (on ? store.subscribe(() => bump((v) => v + 1)) : undefined), [store, on])
  useEffect(() => {
    if (on) store.request(postId)
  }, [store, postId, on])
  if (!on) return { pieces: null, settled: features !== undefined || !isTake }
  return { pieces: store.pieces.get(postId)?.value ?? null, settled: !api.takeSegments || store.settled.has(postId) || store.pieces.has(postId) }
}

export function SequencedTake({
  takeId,
  original,
  pieces,
  creditName,
  immersive = false,
}: {
  takeId: string
  original: ReactionOriginal | null
  pieces: TakePiece[]
  creditName: string
  /**
   * SP-PRODUCT-005B (reaction_identity): the immersive presentation. Before playback the original fills a media frame
   * (its poster or photo, in its own shape) with a translucent "Original · Mia" label, how many parts the reaction has,
   * and one Play button in the centre; the player is the same.
   */
  immersive?: boolean
}) {
  const api = useAppApi()
  const features = useFeaturesState()
  // SP-PRODUCT-005 B3.5: @handles in the lines link to the member while mentions and sequenced_mentions are on.
  const mentionLinks = features?.mentions === true && features?.sequencedMentions === true
  const [open, setOpen] = useState(false)
  const [clips, setClips] = useState<Record<string, VideoLinks> | null>(null)
  const isVideo = original?.media?.kind === 'video'
  const originalLinks = useVideoLinks(open && isVideo ? original!.id : null)
  const needsClips = pieces.some((p) => p.clip)
  useEffect(() => {
    if (!open || !needsClips || clips) return
    let live = true
    ;(api.takeClipLinks?.([takeId]) ?? Promise.resolve({})).then(
      (l) => live && setClips(l),
      () => live && setClips({}),
    )
    return () => {
      live = false
    }
  }, [api, open, needsClips, clips, takeId])

  if (!open && immersive) {
    const media = original?.media
    const visual = media && (media.kind === 'photo' || media.kind === 'video') ? media : null
    const thumb = { id: original?.id ?? takeId, media: visual } as Post
    const parts = `A reaction in ${pieces.length} ${pieces.length === 1 ? 'part' : 'parts'}`
    return (
      <div
        // The parts bar sits where the thumbnail's own duration badge would be.
        className={clsx('relative w-full overflow-hidden rounded-media bg-surface-media [&_[data-testid=video-thumb-badge]]:hidden', REACTION_MEDIA_FRAME)}
        style={reactionMediaStyle(immersiveAspect(visual?.width, visual?.height))}
        data-testid="sequenced-take"
        data-immersive=""
      >
        {visual ? (
          visual.kind === 'photo' ? <PhotoThumb post={thumb} /> : <VideoThumb post={thumb} />
        ) : (
          <p className="absolute inset-0 line-clamp-6 overflow-hidden whitespace-pre-wrap bg-surface-card p-4 text-body text-text-primary">
            {original ? original.body : 'The original post is no longer available.'}
          </p>
        )}
        <p className="absolute left-3 top-3 max-w-[70%] truncate rounded-full bg-scrim px-2.5 py-1 text-caption font-semibold leading-none text-on-media backdrop-blur-sm" data-testid="sequenced-take-credit">
          Original · {creditName.trim().split(/\s+/)[0] || creditName}
        </p>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Play reaction: ${parts} with the original by ${creditName}`}
          className="absolute left-1/2 top-1/2 z-10 grid size-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-scrim text-on-media shadow-lg backdrop-blur-sm focus-visible:outline-[2.5px] focus-visible:outline-offset-2 focus-visible:outline-on-media"
          data-testid="sequenced-take-play"
        >
          <Play className="ml-1 size-8 fill-current" aria-hidden="true" />
        </button>
        <p className="absolute inset-x-2 bottom-2 flex min-h-11 items-center gap-2 rounded-full bg-scrim px-4 text-caption font-semibold text-on-media backdrop-blur-md" aria-hidden="true">
          <Clapperboard className="size-4 shrink-0" />
          <span className="truncate">{parts}</span>
        </p>
      </div>
    )
  }
  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-media border border-card-edge bg-paper px-3.5 py-3" data-testid="sequenced-take">
        <Clapperboard className="size-5 text-brand-700" aria-hidden="true" />
        <p className="min-w-0 flex-1 text-meta text-sp-ink">
          A reaction in {pieces.length} {pieces.length === 1 ? 'part' : 'parts'} with the original by <span className="font-semibold">{creditName}</span>
        </p>
        <button type="button" onClick={() => setOpen(true)} className={clsx(buttonClass('primary', 'sm'), 'h-11')} data-testid="sequenced-take-play">
          Play reaction
        </button>
      </div>
    )
  }
  // Wait for the clips' links (or the answer that there are none) before starting, so it plays through.
  if (needsClips && clips === null) {
    return <p className="rounded-media border border-card-edge bg-paper px-3.5 py-3 text-meta text-sp-muted" data-testid="sequenced-take">Loading the reaction…</p>
  }
  const playerOriginal: PlayerOriginal =
    original?.media?.kind === 'video'
      ? { kind: 'video', src: originalLinks?.src ?? null, poster: originalLinks?.poster ?? null, durationMs: original.media.durationMs }
      : { kind: 'still', node: <p className="whitespace-pre-wrap text-body text-sp-ink">{original ? original.body : 'The original post is no longer available.'}</p> }
  return (
    <SequencePlayer
      original={playerOriginal}
      measure={{ original: original?.id, take: takeId }}
      pieces={pieces.map((p) => ({ position: p.position, placement: p.placement, atMs: p.atMs, text: p.text, clipSrc: p.clip ? (clips?.[`${takeId}:${p.position}`]?.src ?? null) : null, durationMs: p.durationMs }))}
      creditName={creditName}
      autoStart
      {...(mentionLinks ? { renderText: (text: string) => <MentionText text={text} /> } : {})}
    />
  )
}
