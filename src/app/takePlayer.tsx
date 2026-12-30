import clsx from 'clsx'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Pause, Play, RotateCcw, SkipForward } from 'lucide-react'
import { buttonClass } from '../components/ui'
import type { PiecePlacement } from './api'
import { TEXT_SHOW_MS, playbackSteps, type Piece } from './takeSequence'
import { formatDuration } from './videoPrep'
import { measured } from './videoMeasure'

/**
 * SP-PRODUCT-004 3.3 (take_sequencing): a sequenced take played as one video. The pieces are stored separately (D1),
 * but the viewer sees one sequence: the intro, the original (with picture-in-picture pieces over it), pauses where the
 * original freezes while the member comments and then carries on from the same moment, and the closing.
 *
 * Plain video elements only: nothing here opens a viewing session or reports a completion, so neither the original
 * nor the clips earn anything from being watched inside a take (the take screen's rule, 3.1).
 */

export type PlayerPiece = { placement: PiecePlacement; atMs: number | null; text: string | null; clipSrc: string | null; durationMs: number | null; /** Its place in the reaction, for the watch time totals (videoMeasure.ts). */ position?: number }
export type PlayerOriginal =
  | { kind: 'video'; src: string | null; poster: string | null; durationMs: number }
  | { kind: 'still'; node: ReactNode }

/** How long an original that isn't a video (a photo or text post) stays on screen between the intro and the closing. */
export const STILL_MS = 5000

function play(el: HTMLMediaElement | null) {
  if (!el) return
  try {
    const p = el.play?.()
    if (p && typeof p.catch === 'function') p.catch(() => undefined)
  } catch {
    // Autoplay refused, or a browser without media playback: the member can press play.
  }
}
function pause(el: HTMLMediaElement | null) {
  try {
    el?.pause?.()
  } catch {
    // Nothing to pause.
  }
}

export function SequencePlayer({
  original,
  pieces,
  creditName,
  autoStart = false,
  renderText,
  measure,
}: {
  /** The original's post and the reaction's, for the watch time totals (videoMeasure.ts). */
  measure?: { original?: string | null; take: string }
  original: PlayerOriginal
  pieces: PlayerPiece[]
  creditName: string
  autoStart?: boolean
  /** SP-PRODUCT-005 B3.5: how a line of text shows (with @mention links in the feed); plain text otherwise. */
  renderText?: (text: string) => ReactNode
}) {
  const shown = (text: string) => (renderText ? renderText(text) : text)
  const originalMs = original.kind === 'video' ? original.durationMs : STILL_MS
  const steps = useMemo(() => {
    const asPieces: Piece[] = pieces.map((p, i) => ({
      placement: p.placement,
      ...(p.atMs !== null ? { atMs: p.atMs } : {}),
      ...(p.text !== null ? { text: p.text } : { clip: { uploadId: `clip-${i}`, durationMs: p.durationMs ?? TEXT_SHOW_MS } }),
    }))
    return playbackSteps(asPieces, originalMs)
  }, [pieces, originalMs])
  // -1: not started; steps.length: finished.
  const [at, setAt] = useState(autoStart ? 0 : -1)
  const [paused, setPaused] = useState(false)
  const [side, setSide] = useState<number | null>(null)
  const origRef = useRef<HTMLVideoElement>(null)
  const pieceRef = useRef<HTMLVideoElement>(null)
  const sideRef = useRef<HTMLVideoElement>(null)
  const startedSide = useRef(new Set<number>())
  const remaining = useRef(0)
  const step = at >= 0 && at < steps.length ? steps[at] : null
  const piece = step?.kind === 'piece' ? pieces[step.index] : null
  const next = () => setAt((a) => Math.min(a + 1, steps.length))

  // Text pieces, clips whose link isn't there, and an original that isn't a video are shown for a set time, which
  // only runs while the take is playing.
  const timed = step !== null && ((piece !== null && !piece.clipSrc) || (step.kind === 'original' && original.kind === 'still'))
  useEffect(() => {
    remaining.current = step?.kind === 'piece' ? step.ms : STILL_MS
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at])
  useEffect(() => {
    if (!timed || paused) return
    const began = Date.now()
    const t = setTimeout(next, Math.max(0, remaining.current))
    return () => {
      clearTimeout(t)
      remaining.current -= Date.now() - began
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, paused, timed])

  // Which media plays: the original only during its stretches, a piece only during its step.
  useEffect(() => {
    const o = origRef.current
    if (step?.kind === 'original' && original.kind === 'video') {
      if (o) {
        try {
          if (Math.abs(o.currentTime * 1000 - step.fromMs) > 250) o.currentTime = step.fromMs / 1000
        } catch {
          // Not seekable yet: it starts from where it is.
        }
        if (paused) pause(o)
        else play(o)
      }
    } else pause(o)
    if (piece?.clipSrc && !paused) play(pieceRef.current)
    else pause(pieceRef.current)
    if (step?.kind === 'original' && !paused && side !== null) play(sideRef.current)
    else pause(sideRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, paused])

  // A text piece alongside the original shows for a set time; while a clip alongside plays, the original is quieter.
  const sidePiece = side !== null ? pieces[side] : null
  useEffect(() => {
    if (!sidePiece || sidePiece.clipSrc) return
    const t = setTimeout(() => setSide(null), TEXT_SHOW_MS)
    return () => clearTimeout(t)
  }, [side, sidePiece])
  useEffect(() => {
    if (origRef.current) origRef.current.volume = sidePiece?.clipSrc ? 0.35 : 1
  }, [sidePiece])

  function start() {
    startedSide.current = new Set()
    setSide(null)
    setPaused(false)
    if (origRef.current) {
      try {
        origRef.current.currentTime = 0
      } catch {
        // Not loaded yet.
      }
    }
    setAt(0)
  }

  function onTime(el: HTMLVideoElement) {
    if (step?.kind !== 'original') return
    const ms = el.currentTime * 1000
    for (const a of step.alongside) {
      if (!startedSide.current.has(a.index) && ms >= a.atMs) {
        startedSide.current.add(a.index)
        setSide(a.index)
      }
    }
    if (step.toMs < originalMs && ms >= step.toMs) {
      pause(el)
      next()
    }
  }

  const showOriginal = at < 0 || step?.kind === 'original' || piece?.placement === 'pause'
  const label =
    step === null
      ? null
      : step.kind === 'original'
        ? `Original by ${creditName}`
        : piece!.placement === 'before'
          ? 'Intro'
          : piece!.placement === 'after'
            ? 'Closing'
            : `Comment at ${formatDuration(piece!.atMs ?? 0)}`
  const framed = piece?.placement === 'pause'

  return (
    <section
      className="grid gap-2"
      aria-label={`Reaction with the original by ${creditName}`}
      data-testid="sequence-player"
      data-step={at < 0 ? 'ready' : step === null ? 'done' : step.kind === 'original' ? 'original' : piece!.placement}
    >
      <div className="relative aspect-[4/5] max-h-[70vh] w-full overflow-hidden rounded-media bg-surface-media">
        {original.kind === 'video' ? (
          <video
            ref={origRef}
            src={original.src ?? undefined}
            poster={original.poster ?? undefined}
            {...measured(measure?.original)}
            playsInline
            preload="auto"
            className={clsx('absolute inset-0 h-full w-full object-contain', !showOriginal && 'opacity-0')}
            onTimeUpdate={(e) => onTime(e.currentTarget)}
            onEnded={() => {
              if (step?.kind === 'original') next()
            }}
            data-testid="sequence-original"
          />
        ) : (
          <div className={clsx('absolute inset-0 overflow-auto bg-paper p-3', !showOriginal && 'hidden')} data-testid="sequence-original">
            {original.node}
          </div>
        )}
        {piece &&
          (piece.clipSrc ? (
            <video
              key={at}
              ref={pieceRef}
              src={piece.clipSrc}
              {...measured(measure?.take, piece.position, true)}
              autoPlay
              playsInline
              onEnded={next}
              className={clsx(
                framed ? 'absolute bottom-3 right-3 w-[62%] rounded-xl border-2 border-on-media shadow-lg' : 'absolute inset-0 h-full w-full object-cover',
              )}
              data-testid="sequence-piece-clip"
            />
          ) : (
            <div
              key={at}
              className={clsx(
                framed ? 'absolute inset-x-3 bottom-3 rounded-xl bg-surface-media/85 p-3 text-on-media' : 'absolute inset-0 grid place-items-center bg-brand-900 p-6 text-center text-paper',
              )}
              data-testid="sequence-piece-text"
            >
              <p className="whitespace-pre-wrap break-words text-subhead font-semibold">{piece.text !== null ? shown(piece.text) : "This clip isn't available right now."}</p>
            </div>
          ))}
        {sidePiece && step?.kind === 'original' && (
          sidePiece.clipSrc ? (
            <video
              key={`side-${side}`}
              ref={sideRef}
              src={sidePiece.clipSrc}
              {...measured(measure?.take, sidePiece.position, true)}
              autoPlay
              playsInline
              onEnded={() => setSide(null)}
              className="absolute bottom-3 left-3 w-[36%] rounded-xl border-2 border-on-media shadow-lg"
              data-testid="sequence-alongside"
            />
          ) : (
            <p className="absolute inset-x-3 bottom-3 rounded-xl bg-surface-media/85 p-3 text-body font-semibold text-on-media" data-testid="sequence-alongside">
              {sidePiece.text !== null ? shown(sidePiece.text) : null}
            </p>
          )
        )}
        {label && (
          <p className="absolute left-2 top-2 rounded-full bg-scrim px-2.5 py-1 text-caption font-semibold text-on-media" aria-live="polite" data-testid="sequence-label">
            {label}
          </p>
        )}
        {(at < 0 || step === null) && (
          <div className="absolute inset-0 grid place-items-center bg-surface-media/40">
            <button type="button" onClick={start} className={clsx(buttonClass('primary', 'sm'), 'h-11')} data-testid={at < 0 ? 'sequence-play' : 'sequence-replay'}>
              {at < 0 ? <Play className="size-4" aria-hidden="true" /> : <RotateCcw className="size-4" aria-hidden="true" />}
              {at < 0 ? 'Play reaction' : 'Watch again'}
            </button>
          </div>
        )}
      </div>
      {step && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setPaused((p) => !p)} className={clsx(buttonClass('secondary', 'sm'), 'h-11')} data-testid="sequence-pause">
            {paused ? <Play className="size-4" aria-hidden="true" /> : <Pause className="size-4" aria-hidden="true" />}
            {paused ? 'Resume' : 'Pause'}
          </button>
          <button type="button" onClick={next} className={clsx(buttonClass('secondary', 'sm'), 'h-11')} data-testid="sequence-skip">
            <SkipForward className="size-4" aria-hidden="true" /> Skip
          </button>
          <ol className="ml-auto flex gap-1" aria-hidden="true">
            {steps.map((_, i) => (
              <li key={i} className={clsx('h-1.5 w-4 rounded-full', i < at ? 'bg-brand-600' : i === at ? 'bg-sp-secondary' : 'bg-ink-200')} />
            ))}
          </ol>
        </div>
      )}
    </section>
  )
}
