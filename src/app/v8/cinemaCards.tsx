import { createContext, useContext, useRef, useState, type ReactNode, type TouchEvent } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeftRight, ChevronLeft, ChevronRight, Pause, Play, RotateCcw, Volume1, Volume2, VolumeX } from 'lucide-react'
import { personStyle } from './person'

/**
 * "Cinema cards" (design_v3; founder approved, Dec 28, 2026): a reaction and its original as two equal cards on a dark
 * stage, one control for both on the seam. This is only the look: the clock, the videos and their rules stay with
 * whoever draws it (reactionPlayer.tsx for a recorded reaction, reactionCinema.tsx for an uploaded one).
 *
 * A tap on a card shows it full, a second tap brings both back; the hidden one stays mounted, so the two stay in step.
 */

/** What the page around the cards gives them: its Close and More, and the other reactions to the same post. */
export type Cinema = {
  close: ReactNode
  menu: ReactNode
  /** The reactions to this post, as segments along the top; `go` opens the one before or after. */
  count: number
  at: number
  go: (by: 1 | -1) => void
  reactor: { id: string; name: string; to: string | null }
  original: { id: string; authorId: string; name: string; noun: string }
}
export const CinemaContext = createContext<Cinema | null>(null)

export type CinemaState = 'ready' | 'playing' | 'paused' | 'ended'
export type CinemaSound = { level: 'full' | 'lowered' | 'muted'; label: string; onClick: () => void }
type Side = 'reaction' | 'original'

const first = (name: string) => name.trim().split(/\s+/)[0] || name
const SWIPE = 56

export function CinemaCards({
  cinema,
  label,
  reaction,
  original,
  state,
  onToggle,
  t,
  total,
  onSeek,
  spoken,
  sound,
}: {
  cinema: Cinema
  /** "Theo's reaction to Marcus's video". */
  label: string
  reaction: ReactNode
  original: ReactNode
  /** Null when neither is a video: no play control and no clock. */
  state: CinemaState | null
  onToggle: () => void
  t: number
  total: number
  onSeek: (ms: number) => void
  spoken: (ms: number) => string
  sound: CinemaSound | null
}) {
  const [lead, setLead] = useState<Side>('reaction')
  const [full, setFull] = useState<Side | null>(null)
  const [said, setSaid] = useState('')
  const start = useRef<{ x: number; y: number } | null>(null)
  const swiped = useRef(false)
  const { reactor, original: o, count, at, go } = cinema
  const names: Record<Side, string> = { reaction: `${first(reactor.name)}’s reaction`, original: `${first(o.name)}’s ${o.noun}` }
  const swap = () => {
    if (full) {
      const to: Side = full === 'reaction' ? 'original' : 'reaction'
      setFull(to)
      setSaid(`Showing ${names[to]}`)
      return
    }
    const to: Side = lead === 'reaction' ? 'original' : 'reaction'
    setLead(to)
    setSaid(`${names[to]} first`)
  }
  const open = (side: Side) => {
    if (swiped.current) {
      swiped.current = false
      return
    }
    setFull(full ? null : side)
    setSaid(full ? 'Showing both' : `Showing ${names[side]}`)
  }
  const onTouchStart = (e: TouchEvent) => {
    swiped.current = false
    const inRange = e.target instanceof HTMLInputElement
    start.current = e.touches.length === 1 && !inRange ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null
  }
  const onTouchEnd = (e: TouchEvent) => {
    const s = start.current
    const p = e.changedTouches[0]
    start.current = null
    if (!s || !p || count < 2) return
    const dx = p.clientX - s.x
    if (Math.abs(dx) < SWIPE || Math.abs(dx) < 1.5 * Math.abs(p.clientY - s.y)) return
    swiped.current = true
    go(dx < 0 ? 1 : -1)
  }
  const done = total > 0 ? Math.min(1, t / total) : 0
  const card = (side: Side, body: ReactNode) => (
    <div className="cine-card" data-side={side} data-testid={side === 'reaction' ? 'reaction-own' : 'reaction-original'} style={personStyle(side === 'reaction' ? reactor.id : o.authorId)}>
      {/* Words sit above the card's own button, so they scroll and their links open; a tap on them does what it does. */}
      <div className="cine-media" onClick={(e) => (e.target as Element).closest('.cine-words') && !(e.target as Element).closest('a') && open(side)}>
        {body}
      </div>
      <button type="button" className="cine-tap" aria-label={full ? 'Show both' : `Show ${names[side]} full`} aria-pressed={full === side} onClick={() => open(side)} data-testid={`v8-cinema-open-${side}`} />
      {side === 'original' ? (
        <Link to={`/app/post/${o.id}`} className="cine-tag" aria-label={`Open ${o.name}’s ${o.noun}`} data-testid="watch-original">
          {names.original}
        </Link>
      ) : reactor.to ? (
        <Link to={reactor.to} className="cine-tag" aria-label={`${reactor.name}’s profile`} data-testid="v8-cinema-reactor">
          <i aria-hidden="true" />
          {first(reactor.name)}
        </Link>
      ) : (
        <span className="cine-tag" data-testid="v8-cinema-reactor">
          <i aria-hidden="true" />
          {first(reactor.name)}
        </span>
      )}
    </div>
  )
  const cards = { reaction: card('reaction', reaction), original: card('original', original) }
  const second: Side = lead === 'reaction' ? 'original' : 'reaction'
  return (
    <section
      className="cine-player"
      aria-label={label}
      data-testid="reaction-player"
      data-state={state ?? 'still'}
      data-layout="cinema"
      data-lead={lead}
      data-full={full ?? undefined}
      data-no-swipe
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      {/* Keyed, so a swap moves the cards without remounting their videos. */}
      <div className="cine-cards">
        <div key="reaction" className="cine-slot" data-lead={lead === 'reaction' ? '' : undefined} data-off={full === 'original' ? '' : undefined}>
          {cards.reaction}
        </div>
        <div key="original" className="cine-slot" data-lead={second === 'reaction' ? '' : undefined} data-off={full === 'reaction' ? '' : undefined}>
          {cards.original}
        </div>
        <div className="cine-pill" data-testid="reaction-controls">
          <button type="button" onClick={swap} aria-label={full ? `Show ${names[full === 'reaction' ? 'original' : 'reaction']}` : `Swap ${names.reaction} and ${names.original}`} title="Swap" data-testid="v8-cinema-swap">
            <ArrowLeftRight aria-hidden="true" />
          </button>
          {state && (
            <button
              type="button"
              className="cine-play"
              onClick={onToggle}
              aria-label={state === 'playing' ? 'Pause' : state === 'ended' ? `Watch ${label} again` : state === 'paused' ? 'Resume' : `Play ${label}`}
              data-testid="reaction-toggle"
            >
              {state === 'playing' ? <Pause className="fill-current" aria-hidden="true" /> : state === 'ended' ? <RotateCcw aria-hidden="true" /> : <Play className="fill-current" aria-hidden="true" />}
            </button>
          )}
          {sound && (
            <button type="button" onClick={sound.onClick} aria-label={sound.label} title={sound.label} data-testid="reaction-original-sound" data-level={sound.level}>
              {sound.level === 'muted' ? <VolumeX aria-hidden="true" /> : sound.level === 'lowered' ? <Volume1 aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
            </button>
          )}
        </div>
      </div>
      <div className="cine-top">
        <div className="cine-segs" data-testid="v8-cinema-segments" data-count={count} data-at={at}>
          {Array.from({ length: count }, (_, k) => (
            <span key={k} className="cine-seg" data-on={k === at ? '' : undefined}>
              <i style={{ width: k < at ? '100%' : k === at ? `${(done * 100).toFixed(1)}%` : 0 }} />
              {k === at && state && total > 0 && (
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, Math.round(total))}
                  step={Math.min(1000, Math.max(100, Math.round(total / 20)))}
                  value={Math.min(t, total)}
                  onChange={(e) => onSeek(Number(e.currentTarget.value))}
                  aria-label="Reaction timeline"
                  aria-valuetext={`${spoken(t)} of ${spoken(total)}`}
                  data-testid="reaction-scrubber"
                />
              )}
            </span>
          ))}
        </div>
        <div className="cine-tools">
          {cinema.close}
          {count > 1 && (
            <span className="cine-count" data-testid="v8-cinema-count">
              <button type="button" onClick={() => go(-1)} disabled={at === 0} aria-label="Previous reaction">
                <ChevronLeft aria-hidden="true" />
              </button>
              <span>
                {at + 1} of {count}
              </span>
              <button type="button" onClick={() => go(1)} disabled={at === count - 1} aria-label="Next reaction">
                <ChevronRight aria-hidden="true" />
              </button>
            </span>
          )}
          <span className="cine-menu">{cinema.menu}</span>
        </div>
      </div>
      <p className="sr-only" aria-live="polite" data-testid="reaction-announce">
        {said}
      </p>
    </section>
  )
}

/** The page's Cinema, or null anywhere else (Home's previews, the recorder, design_v3 off). */
export const useCinema = () => useContext(CinemaContext)
