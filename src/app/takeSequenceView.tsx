import clsx from 'clsx'
import { useEffect, useState } from 'react'
import { Clapperboard } from 'lucide-react'
import { buttonClass } from '../components/ui'
import type { ReactionOriginal, TakePiece, VideoLinks } from './api'
import { useAppApi } from './AppApiContext'
import { useFeaturesState } from './onboarding'
import { SequencePlayer, type PlayerOriginal } from './takePlayer'
import { useVideoLinks } from './video'
import { MentionText } from './mentionText'

/**
 * SP-PRODUCT-004 3.3 (take_sequencing): a sequenced take in the feed. The pieces of the takes on screen are read in
 * batches; the clips' links are signed only when the member presses Play, so scrolling past costs nothing. With the
 * switch off (or before the migration) nothing is read and takes show as ordinary takes.
 */

type Store = {
  pieces: Map<string, { value: TakePiece[] | null; at: number }>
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
    listeners.forEach((fn) => fn())
  }
  stores.set(api, store)
  return store
}

/** The pieces of a take, or null (an ordinary take, the switch off, or not read yet). */
export function useTakePieces(postId: string, isTake: boolean): TakePiece[] | null {
  const api = useAppApi()
  const on = useFeaturesState()?.takeSequencing === true && isTake
  const store = pieceStore(api)
  const [, bump] = useState(0)
  useEffect(() => (on ? store.subscribe(() => bump((v) => v + 1)) : undefined), [store, on])
  useEffect(() => {
    if (on) store.request(postId)
  }, [store, postId, on])
  if (!on) return null
  return store.pieces.get(postId)?.value ?? null
}

export function SequencedTake({
  takeId,
  original,
  pieces,
  creditName,
}: {
  takeId: string
  original: ReactionOriginal | null
  pieces: TakePiece[]
  creditName: string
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
      pieces={pieces.map((p) => ({ placement: p.placement, atMs: p.atMs, text: p.text, clipSrc: p.clip ? (clips?.[`${takeId}:${p.position}`]?.src ?? null) : null, durationMs: p.durationMs }))}
      creditName={creditName}
      autoStart
      {...(mentionLinks ? { renderText: (text: string) => <MentionText text={text} /> } : {})}
    />
  )
}
