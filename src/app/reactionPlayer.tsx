import clsx from 'clsx'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeftRight, Maximize2, Minimize2, Move, Pause, Play, RotateCcw, Volume1, Volume2, VolumeX } from 'lucide-react'
import type { Post, ReactionOriginal, TakePiece, VideoLinks } from './api'
import { useAppApi } from './AppApiContext'
import { clock, originalAt, reactionTimeline, segmentAt, spokenTime, type Timeline } from './reactionTimeline'
import { useVideoLinks } from './video'
import { measured } from './videoMeasure'
import { PhotoThumb } from './media'
import { TEXT_SHOW_MS } from './takeSequence'
import { LOWERED_VOLUME } from './reactionQuestions'
import { takeHandoff, useIsPostPage, writeHandoff } from './playbackHandoff'
import { NEXT_REACTION_ORIGINAL_SOUND, reactionOriginalSound, setReactionOriginalSound, type ReactionOriginalSound } from './videoAutoplay'
import { LinkedText } from '../lib/linkify'
import { CinemaCards, useCinema } from './v8/cinemaCards'
import { ReactionLayoutBar, reactionLayoutMode, useReactionLayoutMode } from './reactionLayout'

/**
 * SP-PRODUCT-004B: a recorded reaction played as one video. The original is the main picture (founder decision, Dec 16,
 * 2026), credited, and plays, pauses and jumps exactly as it did while the member recorded; the member's clips play in
 * a small window in a corner, one after another on one timeline (the joins don't show). Both show before playback (their
 * posters, and the original's frame at the moment the reaction begins). A tap on the small window swaps the two, a drag
 * (or its Move menu, from the keyboard or a screen reader) puts it in another corner, and one control (play and pause,
 * one timeline, full screen) drives both. Neither video is ever stretched: the main picture is whole (object-contain); with
 * the switch on the small window is filled (object-cover, reactionVideoFit), and full screen shows both whole. The small window never
 * covers the credit or a control. The same player is the preview before sharing and the reaction in Home, so what the member previews is what
 * others see.
 *
 * Plain video elements only: nothing here opens a viewing session or reports a completion, so neither the original
 * nor the clips earn anything from being watched inside a reaction (the reaction screen's rule).
 */

export type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
export const CORNERS: Corner[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right']
export const CORNER_CLASS: Record<Corner, string> = {
  'top-left': 'left-3 top-3',
  'top-right': 'right-3 top-3',
  'bottom-left': 'bottom-3 left-3',
  'bottom-right': 'bottom-3 right-3',
}
export const CORNER_NAME: Record<Corner, string> = { 'top-left': 'top left', 'top-right': 'top right', 'bottom-left': 'bottom left', 'bottom-right': 'bottom right' }

/**
 * The player's frame in Home is never taller than the screen leaves between the app's header and its floating bar,
 * with the player's own controls under it: the whole player can be seen at once, down to a 360 x 640 phone.
 */
const FRAME_MAX_H = 'max-h-[min(68dvh,calc(100dvh-240px-env(safe-area-inset-top)-env(safe-area-inset-bottom)))]'

/**
 * SP-PRODUCT-005 UI corrections (founder review, Dec 19; reaction_identity): every reaction's media frame follows the
 * height the screen has, so the reaction's header, both videos, the playback controls and the post's actions are seen
 * together above the member bar without scrolling. The frame is at most about 58% of the viewport's height (svh where
 * the browser has it, vh otherwise), less on a short phone (the screen less 290px for the app's header, the reaction's
 * header, the action row and the floating member bar, and the safe areas), never under 180px. Its width follows from
 * its shape, so the picture keeps its proportions (object-contain inside, never stretched). index.css holds the rule.
 */
export const REACTION_MEDIA_FRAME = 'reaction-media-frame mx-auto'
export function reactionMediaStyle(aspect: number): CSSProperties {
  return { aspectRatio: String(aspect), width: `min(100%, calc(var(--reaction-media-max-h) * ${aspect}))` }
}

/**
 * SP-PRODUCT-005 UI corrections (reaction_identity): the floating window's geometry, pure so it is tested on its own.
 * Before playback the window is locked in its corner and a touch on it scrolls the feed; while playing it moves only by
 * a deliberate drag on its move handle, held inside the main picture (PIP_INSET from each edge) and above the timeline
 * bar (PIP_CONTROLS_RESERVE, the bar's 64px), and on release it settles in the nearest corner, always inside.
 */
export type Box = { left: number; top: number; width: number; height: number }
export const PIP_INSET = 12
export const PIP_CONTROLS_RESERVE = 64
const clampTo = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi))
/** Whether the window can be moved now: always with the switch off (as before); with it, only while playing. */
export function pipMovable(identity: boolean, playing: boolean): boolean {
  return !identity || playing
}
/** The drag offset held so the window stays inside the frame and clear of the timeline bar. */
export function clampPipOffset(frame: Box, pip: Box, dx: number, dy: number, reserveBottom = PIP_CONTROLS_RESERVE, inset = PIP_INSET): { dx: number; dy: number } {
  return {
    dx: clampTo(dx, frame.left + inset - pip.left, frame.left + frame.width - inset - pip.width - pip.left),
    dy: clampTo(dy, frame.top + inset - pip.top, frame.top + frame.height - reserveBottom - pip.height - pip.top),
  }
}
/** The corner nearest a point of the frame (the window's centre on release). */
export function nearestCorner(frame: Box, x: number, y: number): Corner {
  const top = y < frame.top + frame.height / 2
  const left = x < frame.left + frame.width / 2
  return `${top ? 'top' : 'bottom'}-${left ? 'left' : 'right'}` as Corner
}
/** The corner an arrow key moves the window to (the move handle, from the keyboard, while playing). */
export function cornerByKey(c: Corner, key: string): Corner | null {
  const [v, h] = c.split('-') as ['top' | 'bottom', 'left' | 'right']
  if (key === 'ArrowLeft') return `${v}-left` as Corner
  if (key === 'ArrowRight') return `${v}-right` as Corner
  if (key === 'ArrowUp') return `top-${h}` as Corner
  if (key === 'ArrowDown') return `bottom-${h}` as Corner
  return null
}
const toBox = (r: DOMRect): Box => ({ left: r.left, top: r.top, width: r.width, height: r.height })


/**
 * SP-PRODUCT-005B (approved reaction design, reaction_identity): the immersive presentation. The original fills the
 * frame in its own shape (held between 3:4 and 16:9), the reaction floats in a picture-in-picture window with rounded
 * corners and a thin white border, both carry translucent name labels ("Original · Mia", "Jordan"), and the one
 * synchronized timeline (play and pause, scrubber, time, full screen) runs across the bottom of the picture on a
 * translucent bar, with the window kept clear above it.
 */
const ON_MEDIA_FOCUS = 'focus-visible:outline-[2.5px] focus-visible:outline-offset-[-2px] focus-visible:outline-on-media'
/**
 * Splitpost v8.3 (founder report, Dec 26: "the reactor blocks most of the screen"): in picture in picture the window is
 * small, 30% of the frame's width, and never taller than the frame less the 0.75rem inset and the controls bar's 4rem
 * (PIP_INSET + PIP_CONTROLS_RESERVE), so on a short frame (a 16:9 video at 320px) it stays inside the video in every
 * corner and never reaches the controls. (It was 64% of the frame's height, which covered half a landscape original.)
 */
export const PIP_IMMERSIVE_SIZE = 'w-[30%] max-h-[calc(100%-4.75rem)]'
/** The stacked layout's controls: under both pictures, on the player's own dark bar (never over either video). */
const STACKED_BAR = 'flex items-center gap-1 rounded-full bg-surface-media px-1 text-on-media'
/** Over this shape (wider than square) the original sits above the reaction; otherwise they sit side by side. */
export const STACK_ABOVE_FROM = 1.05
/** Under a landscape original the reaction's frame is 4:3, no taller than needed, filled and centred on the face. */
export const STACKED_REACTION_UNDER = 4 / 3
const IMMERSIVE_CORNER: Record<Corner, string> = {
  'top-left': 'left-3 top-3',
  'top-right': 'right-3 top-3',
  'bottom-left': 'bottom-16 left-3',
  'bottom-right': 'bottom-16 right-3',
}
const IMMERSIVE_LABEL = 'truncate rounded-full bg-scrim py-1 text-caption font-semibold leading-none text-on-media backdrop-blur-sm'
/**
 * SP-PRODUCT-007 refinements (Floating, founder approved Dec 23): the floating window has a refined ivory border and
 * soft rounded corners, and its label is an ivory pill in midnight type ("Reaction · Jordan"), the same in light and
 * dark (it sits on the media, not on the page).
 */
export const FLOATING_WINDOW = 'rounded-2xl border-[3px] border-floating-edge'
export const FLOATING_LABEL = 'bg-floating-edge text-on-floating-edge shadow-sm'
const FLOATING_SMALL_LABEL = 'truncate rounded-full py-1 text-caption font-semibold leading-none ' + FLOATING_LABEL
/** The centre of the picture above the immersive controls bar (2.75rem high, 0.5rem from the foot). */
export const PLAY_ABOVE_BAR = 'top-[calc(50%-1.625rem)]'
const IMMERSIVE_BAR = 'absolute inset-x-2 bottom-2 z-30 flex items-center gap-1 rounded-full bg-scrim px-1 text-on-media backdrop-blur-md'
/** The original's shape for the frame, held between 3:4 and 16:9 (a missing size reads as 4:3). */
export function immersiveAspect(width: number | null | undefined, height: number | null | undefined): number {
  const r = width && height && width > 0 && height > 0 ? width / height : 4 / 3
  return Math.min(16 / 9, Math.max(3 / 4, r))
}

/**
 * Founder request (Dec 24, the Floating card): a video in the floating window fills it edge to edge (object-fit:
 * cover, centred), as feed videos do (#415, docs/sp-product-007/MEDIA-CONSISTENCY.md), so a landscape clip is no
 * longer a thin strip on navy. The main picture keeps its whole frame (contain), and full screen always shows each
 * video whole (contain). With the switch off the player is as before (contain).
 */
export function reactionVideoFit(identity: boolean, small: boolean, expanded: boolean): 'cover' | 'contain' {
  return identity && small && !expanded ? 'cover' : 'contain'
}
const FIT_CLASS = { cover: 'object-cover', contain: 'object-contain' } as const
/**
 * A remote clip without a poster shows its first frame from its header (a media fragment, as the feed's video tiles do,
 * UX-38), so browsers that draw nothing for preload="metadata" alone (iOS Safari) still show a picture before Play.
 */
export function clipSource(src: string, poster: string | null | undefined): string {
  return poster || src.startsWith('blob:') || src.includes('#') ? src : `${src}#t=0.1`
}
/** The original's level for each choice of the original-sound control. */
export const ORIGINAL_SOUND_VOLUME: Record<ReactionOriginalSound, number> = { full: 1, lowered: LOWERED_VOLUME, muted: 0 }
export const ORIGINAL_SOUND_WORD: Record<ReactionOriginalSound, string> = { full: 'full', lowered: 'lowered', muted: 'muted' }
const first = (name: string) => name.trim().split(/\s+/)[0] || name

export type PlayerOriginal004B =
  | { kind: 'video'; src: string | null; poster: string | null; durationMs: number; aspect?: number }
  | { kind: 'still'; node: ReactNode; aspect?: number; bare?: boolean }
  | { kind: 'gone' }

function play(el: HTMLMediaElement | null, refused?: () => void) {
  if (!el) return
  try {
    const p = el.play?.()
    if (p && typeof p.catch === 'function') p.catch((e: unknown) => (e as { name?: string } | null)?.name === 'NotAllowedError' && refused?.())
  } catch {
    // Autoplay refused, or no media playback: the member can press play.
  }
}
function pause(el: HTMLMediaElement | null) {
  try {
    el?.pause?.()
  } catch {
    // Nothing to pause.
  }
}
function seek(el: HTMLMediaElement | null, ms: number) {
  if (!el) return
  try {
    el.currentTime = ms / 1000
  } catch {
    // Not seekable yet: it plays from where it is.
  }
}
const nowMs = (el: HTMLMediaElement | null) => {
  const t = el ? Number(el.currentTime) : 0
  return Number.isFinite(t) ? t * 1000 : 0
}

export function ReactionPlayer({
  clips,
  clipPosters = [],
  timeline,
  original,
  creditName,
  reactorName: reactorNameGiven,
  label,
  corner,
  autoStart = false,
  fill = false,
  identity = false,
  leadWithReaction = false,
  handoffId,
  measure,
}: {
  /** What each video is, for the watch time totals (videoMeasure.ts): the original's post, the reaction's post and each clip's place in it. */
  measure?: { original?: string | null; take: string; pieces: number[] }
  /** One per segment of the timeline, in order: the clip's link (null when it can't be played now); null while they load. */
  clips: Array<string | null> | null
  /** The clips' posters where the server has them (the first is shown in the small window before playback). */
  clipPosters?: Array<string | null>
  timeline: Timeline
  original: PlayerOriginal004B
  creditName: string
  /** Who reacted, for the small window's name ("Sam Moreau"). */
  reactorName?: string
  /** The player's name, e.g. "Sam Moreau's reaction to Priya Nair's video". */
  label: string
  /**
   * Where the small window sits (picture in picture): the bottom right unless given, held above the controls bar.
   */
  corner?: Corner
  autoStart?: boolean
  /** Fill the height it is given (the full-screen preview) instead of its own frame. */
  fill?: boolean
  /**
   * SP-PRODUCT-005B2 (reaction_identity): both pictures labelled in the reaction colours (seafoam "Original · Grace",
   * cobalt "Reaction · Rosa"), the swap and move controls always visible on the small window with tooltips, focus rings
   * on the controls, and playback held together while either video waits for data. Off, the player is as before.
   */
  identity?: boolean
  /**
   * Premium redesign (design_v3): the reaction leads (the main picture) and the original is the small inset, until the
   * viewer swaps them. Off: the original leads, as before.
   */
  leadWithReaction?: boolean
  /** Playback hand-off (playbackHandoff.ts): the reaction's id, so its moment carries between Home and its own page. */
  handoffId?: string
}) {
  const reactorName = reactorNameGiven ?? 'The reaction'
  // The calmer look (design_v3): on the reaction's own page, the two as Cinema cards (v8/reactionCinema.tsx).
  const cinema = useCinema()
  // In a preview (no reactor named) the reaction is the member's own.
  const reactorChip = reactorNameGiven ?? 'Your reaction'
  const originalMs = original.kind === 'video' ? original.durationMs : null
  const noun = original.kind === 'video' ? 'video' : 'post'
  const [t, setT] = useState(0)
  const [playing, setPlaying] = useState(autoStart)
  const [started, setStarted] = useState(autoStart)
  const [ended, setEnded] = useState(false)
  // Founder decision (Dec 16): the original is the main picture and the reaction the small window, until the viewer
  // swaps them (a tap on the small window) or opens the player full screen.
  // Splitpost v8.3: stacked (the default with reaction_identity on) or picture in picture, remembered on this device.
  // Stacked always starts with the original first (the founder's default); leadWithReaction applies in PiP.
  const [layoutMode, setLayoutMode] = useReactionLayoutMode()
  const stacked = identity && layoutMode === 'stacked' && original.kind !== 'gone'
  const [swapped, setSwapped] = useState(() => leadWithReaction && !(identity && reactionLayoutMode() === 'stacked'))
  const [clipAspect, setClipAspect] = useState<number | null>(null)
  const [expanded, setExpanded] = useState(false)
  // Founder request (Dec 24): the original's sound under the reaction (full, lowered or muted), remembered on this
  // device. Only the original changes; the reaction's own sound is untouched.
  const [origSound, setOrigSound] = useState<ReactionOriginalSound>(() => reactionOriginalSound())
  // The viewer can put the small window in any corner (a drag, or its Move menu); a new corner from outside (the
  // recorder's, in the preview) wins.
  const [pos, setPos] = useState<Corner>(corner ?? 'bottom-right')
  useEffect(() => {
    if (corner) setPos(corner)
  }, [corner])
  const [menu, setMenu] = useState(false)
  const [said, setSaid] = useState('')
  const [drag, setDrag] = useState<{ x: number; y: number; dx: number; dy: number; frame?: Box; pip?: Box } | null>(null)
  const dragged = useRef(false)
  const frameRef = useRef<HTMLDivElement>(null)
  const pipHitRef = useRef<HTMLDivElement>(null)
  // 005 UI corrections: with the switch on, the window moves only while playing (locked before playback).
  const movable = pipMovable(identity, playing)
  const moveRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const clipRefs = useRef<Array<HTMLVideoElement | null>>([])
  const origRef = useRef<HTMLVideoElement>(null)
  const expandRef = useRef<HTMLButtonElement>(null)
  const tRef = useRef(0)
  tRef.current = t
  // The original's level follows the choice (silent before Play, as before).
  useEffect(() => {
    const o = origRef.current
    if (!o) return
    try {
      o.muted = !started || origSound === 'muted'
      o.volume = origSound === 'lowered' ? ORIGINAL_SOUND_VOLUME.lowered : 1
    } catch {
      // A browser that fixes the level (iOS Safari): muted still applies.
    }
  }, [origSound, started, original.kind])
  function changeOrigSound() {
    const nextLevel = NEXT_REACTION_ORIGINAL_SOUND[origSound]
    setOrigSound(nextLevel)
    setReactionOriginalSound(nextLevel)
    setSaid(`${creditName}'s original sound ${ORIGINAL_SOUND_WORD[nextLevel]}`)
  }
  const { i } = segmentAt(timeline, t)
  const seg = timeline.segments[i]
  const list = clips ?? []
  const src = list[i] ?? null

  /** Puts the original where it should be at a moment of the reaction (and playing or paused as it was). */
  const syncOriginal = useCallback(
    (ms: number, run: boolean, force = false) => {
      const o = origRef.current
      if (!o || original.kind !== 'video') return
      const want = originalAt(timeline, ms, originalMs)
      if (force || Math.abs(nowMs(o) - want.atMs) > 400) seek(o, want.atMs)
      if (run && want.playing) play(o)
      else pause(o)
    },
    [timeline, original.kind, originalMs],
  )

  // The active clip plays (from where the reaction is), every other clip waits.
  useEffect(() => {
    clipRefs.current.forEach((el, k) => {
      if (k !== i) return pause(el)
      if (!el) return
      if (Math.abs(nowMs(el) - (tRef.current - (seg?.startMs ?? 0))) > 400) seek(el, tRef.current - (seg?.startMs ?? 0))
      // A browser that refuses to start it by itself (opened from Home) leaves it paused, with Play to press.
      if (playing) play(el, cinema ? () => setPlaying(false) : undefined)
      else pause(el)
    })
    syncOriginal(tRef.current, playing, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, playing, clips])

  const next = useCallback(() => {
    const s = timeline.segments[i]
    if (!s) return
    if (i >= timeline.segments.length - 1) {
      setT(timeline.totalMs)
      setPlaying(false)
      setEnded(true)
      pause(origRef.current)
      return
    }
    setT(timeline.segments[i + 1].startMs)
  }, [i, timeline])

  const syncRef = useRef(syncOriginal)
  syncRef.current = syncOriginal
  const identityRef = useRef(identity)
  identityRef.current = identity
  // A clip that can't be played now is shown as a line for its length, on the wall clock, so the reaction carries on.
  useEffect(() => {
    if (!playing || !clips || src || !seg) return
    const began = Date.now()
    const from = tRef.current
    const timer = setInterval(() => {
      const at = from + (Date.now() - began)
      if (at >= seg.startMs + seg.durationMs) {
        clearInterval(timer)
        next()
      } else {
        setT(at)
        // 005B2: the original keeps to the reaction's clock here too (as a playing clip keeps it).
        if (identityRef.current) syncRef.current(at, true)
      }
    }, 200)
    return () => clearInterval(timer)
  }, [playing, clips, src, seg, next])

  // 005B2: while either video waits for data the other holds, so neither runs ahead; both go on together.
  function clipWaiting(k: number) {
    if (!identity || k !== i || !playing) return
    pause(origRef.current)
  }
  function clipPlaying(k: number) {
    if (!identity || k !== i || !playing) return
    syncOriginal(tRef.current, true)
  }
  function originalWaiting() {
    if (!identity || !playing || original.kind !== 'video') return
    if (originalAt(timeline, tRef.current, originalMs).playing) pause(clipRefs.current[i] ?? null)
  }
  function originalPlaying() {
    if (!identity || !playing) return
    const el = clipRefs.current[i]
    if (el && el.paused) play(el)
  }

  const menuOpenRef = useRef(false)
  menuOpenRef.current = menu
  // The Move menu: its first choice takes focus; Escape closes it and focus goes back to Move.
  useEffect(() => {
    if (!menu) return
    menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus()
  }, [menu])
  function closeMenu() {
    setMenu(false)
    moveRef.current?.focus()
  }
  function moveTo(c: Corner) {
    setPos(c)
    setMenu(false)
    setSaid(`${swapped ? creditName + "'s " + noun : reactorName + "'s reaction"} moved to the ${CORNER_NAME[c]}`)
    moveRef.current?.focus()
  }

  // A drag on the small window puts it in the nearest corner of the frame; a tap (no real movement) swaps.
  function onDragStart(e: ReactPointerEvent<HTMLButtonElement>) {
    dragged.current = false
    e.currentTarget.setPointerCapture?.(e.pointerId)
    setDrag({ x: e.clientX, y: e.clientY, dx: 0, dy: 0 })
  }
  function onDragMove(e: ReactPointerEvent<HTMLButtonElement>) {
    if (!drag) return
    const dx = e.clientX - drag.x
    const dy = e.clientY - drag.y
    if (Math.abs(dx) >= 8 || Math.abs(dy) >= 8) dragged.current = true
    setDrag({ ...drag, dx, dy })
  }
  function onDragEnd(e: ReactPointerEvent<HTMLButtonElement>) {
    if (!drag) return
    setDrag(null)
    if (!dragged.current) return
    const r = frameRef.current?.getBoundingClientRect()
    if (!r || !r.width) return
    const top = e.clientY < r.top + r.height / 2
    const left = e.clientX < r.left + r.width / 2
    const c = `${top ? 'top' : 'bottom'}-${left ? 'left' : 'right'}` as Corner
    setPos(c)
    setSaid(`Moved to the ${CORNER_NAME[c]}`)
  }

  // 005 UI corrections (identity): the move handle, while playing. A deliberate drag on it moves the window, held inside
  // the main picture and above the timeline bar; on release it settles in the nearest corner. A press without real
  // movement opens the Move menu, and the arrow keys move it from corner to corner.
  function onHandleDown(e: ReactPointerEvent<HTMLButtonElement>) {
    if (!movable) return
    const f = frameRef.current?.getBoundingClientRect()
    const p = pipHitRef.current?.getBoundingClientRect()
    dragged.current = false
    e.currentTarget.setPointerCapture?.(e.pointerId)
    setDrag({ x: e.clientX, y: e.clientY, dx: 0, dy: 0, frame: f ? toBox(f) : undefined, pip: p ? toBox(p) : undefined })
  }
  function onHandleMove(e: ReactPointerEvent<HTMLButtonElement>) {
    if (!drag) return
    const rawX = e.clientX - drag.x
    const rawY = e.clientY - drag.y
    if (Math.abs(rawX) >= 8 || Math.abs(rawY) >= 8) dragged.current = true
    const held = drag.frame && drag.pip && drag.frame.width > 0 ? clampPipOffset(drag.frame, drag.pip, rawX, rawY) : { dx: rawX, dy: rawY }
    setDrag({ ...drag, ...held })
  }
  function onHandleUp() {
    if (!drag) return
    setDrag(null)
    if (!dragged.current || !drag.frame || !drag.pip || !drag.frame.width) return
    const c = nearestCorner(drag.frame, drag.pip.left + drag.pip.width / 2 + drag.dx, drag.pip.top + drag.pip.height / 2 + drag.dy)
    setPos(c)
    setSaid(`Moved to the ${CORNER_NAME[c]}`)
  }
  function onHandleKey(e: ReactKeyboardEvent<HTMLButtonElement>) {
    if (!movable || menu) return
    const c = cornerByKey(pos, e.key)
    if (!c) return
    e.preventDefault()
    if (c !== pos) moveTo(c)
  }
  // Locked again when playback stops: no drag or menu is left open.
  useEffect(() => {
    if (movable) return
    setDrag(null)
    setMenu(false)
  }, [movable])

  // Full screen: Escape closes it, the page under it doesn't scroll, and focus stays on its control.
  useEffect(() => {
    if (!expanded) return
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !menuOpenRef.current) setExpanded(false)
    }
    window.addEventListener('keydown', onKey)
    expandRef.current?.focus()
    return () => {
      document.body.style.overflow = before
      window.removeEventListener('keydown', onKey)
    }
  }, [expanded])

  function onTime(k: number, el: HTMLVideoElement) {
    if (k !== i || !seg) return
    const at = seg.startMs + Math.min(nowMs(el), seg.durationMs)
    setT(at)
    syncOriginal(at, playing)
  }

  function start() {
    setEnded(false)
    setStarted(true)
    setT(0)
    clipRefs.current.forEach((el) => seek(el, 0))
    syncOriginal(0, true, true)
    setPlaying(true)
  }
  function scrub(ms: number) {
    const { i: k, offsetMs } = segmentAt(timeline, ms)
    setEnded(false)
    setStarted(true)
    setT(ms)
    seek(clipRefs.current[k], offsetMs)
    syncOriginal(ms, playing, true)
  }

  // Playback hand-off (founder report, Dec 26): where the reaction was when it left the screen carries to its next
  // player (Home to the reaction's page, and back). Its page carries on playing if it was; elsewhere it only takes the
  // moment. Nothing inside a reaction is counted, so nothing here can count anything.
  const handoffKey = handoffId ? `take:${handoffId}` : null
  const handoffLead = useIsPostPage(handoffId)
  const leaving = useRef({ started, playing, ended })
  leaving.current = { started, playing, ended }
  useEffect(
    () => () => {
      const l = leaving.current
      if (handoffKey && l.started && !l.ended) writeHandoff(handoffKey, handoffKey, { time: tRef.current / 1000, muted: false, playing: l.playing, engaged: true })
    },
    [handoffKey],
  )
  const handedOff = useRef(false)
  useEffect(() => {
    if (!handoffKey || clips === null || handedOff.current) return
    handedOff.current = true
    const h = takeHandoff(handoffKey, handoffKey)
    if (!h || h.time * 1000 >= timeline.totalMs) return
    scrub(h.time * 1000)
    if (handoffLead && h.playing) setPlaying(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clips, handoffKey])

  const totalLabel = spokenTime(timeline.totalMs)
  // The main picture fills the frame; the small window is 35% of its height in a 3:4 shape (at most 40% of its width),
  // about an eighth of a 3:4 frame, so the main picture keeps over 85% of what is seen. Its size keeps it clear of the
  // centre Play button at every width from 360 (at 40% its top edge reached into Play at 360 px; the reaction journey
  // measures it at 360, 390, 430 and 1280).
  const MAIN = 'absolute inset-0'
  // 005B: a larger floating window, rounded with a thin white border, clear of the timeline bar.
  const PIP_BOX = identity
    ? clsx('absolute aspect-[4/5]', PIP_IMMERSIVE_SIZE, IMMERSIVE_CORNER[pos])
    : clsx('absolute aspect-[3/4] h-[35%] max-w-[40%]', CORNER_CLASS[pos])
  const PIP = clsx(PIP_BOX, 'z-10 overflow-hidden shadow-lg', identity ? FLOATING_WINDOW : 'rounded-xl')
  const pipStyle = drag && dragged.current ? { transform: `translate(${drag.dx}px, ${drag.dy}px)` } : undefined
  // The original's frame at the moment the reaction begins (its poster when that is the very start): a media fragment
  // the browser seeks to when it reads the video's header, so nothing plays and nothing beyond the header is read.
  const startAt = original.kind === 'video' ? originalAt(timeline, 0, originalMs).atMs : 0
  const originalSrc = original.kind === 'video' && original.src ? (startAt > 0 ? `${original.src}#t=${(startAt / 1000).toFixed(3)}` : original.src) : undefined
  // The credit sits on the side away from the small window, so the window never covers it.
  const creditRight = !stacked && !swapped && pos.endsWith('left')
  const ownRight = !stacked && swapped && pos.endsWith('left')
  // Stacked: neither is small; each has a frame of its own.
  const originalSmall = !stacked && swapped
  const reactionSmall = !stacked && !swapped
  // Before playback nothing is fetched beyond posters (or a local file's first frame); a remote clip without a poster
  // reads only its header for its first frame.
  const preload = (poster: string | null | undefined) => (started ? 'auto' : poster ? 'none' : 'metadata')
  const swapLabel = swapped ? `Show ${creditName}'s ${noun} larger` : `Show ${reactorName}'s reaction larger`
  // The row's Swap (both layouts): named for what it does, apart from the window's own "Show … larger".
  const barSwapLabel = `Swap ${creditName}'s ${noun} and ${reactorName}'s reaction`
  const smallName = swapped ? `${creditName}'s ${noun}` : `${reactorName}'s reaction`
  const onMedia = expanded
  // Premium redesign (design_v3, PR B; the hosted reaction-pip run, Dec 24): where the reaction leads, the frame takes
  // the reaction clip's own shape once its header is read (upright 3:4 until then), so the reaction is not shown small
  // inside a wide original's frame. Nothing is stretched: the main picture stays whole (object-contain).
  const aspect = identity && original.kind !== 'gone' ? (leadWithReaction ? (clipAspect ?? 3 / 4) : (original.aspect ?? 4 / 3)) : null
  // Stacked: the original at its own shape; above the reaction when it is wider than square, beside it otherwise.
  const originalAspect = original.kind !== 'gone' ? (original.aspect ?? 4 / 3) : 4 / 3
  const stackAbove = originalAspect > STACK_ABOVE_FROM
  const big = expanded || fill
  const fitOf = (isOriginal: boolean, small: boolean) => (stacked ? (isOriginal || expanded ? 'contain' : 'cover') : reactionVideoFit(identity, small, expanded))
  const cell = 'relative w-full overflow-hidden rounded-media bg-surface-media'
  const originalFirst = first(creditName)
  const reactorFirst = reactorNameGiven === undefined ? reactorChip : first(reactorChip)
  const controls = (
    <div className={identity ? (stacked ? STACKED_BAR : IMMERSIVE_BAR) : 'flex shrink-0 items-center gap-2'} data-testid={identity ? 'reaction-controls' : undefined} data-layout={identity ? (stacked ? 'stacked' : 'pip') : undefined}>
      <button
        type="button"
        onClick={() => (!started || ended ? start() : setPlaying((p) => !p))}
        className={clsx(
          'grid size-11 shrink-0 place-items-center rounded-full',
          identity ? clsx('text-on-media hover:bg-on-media/15', ON_MEDIA_FOCUS) : onMedia ? 'bg-on-media/15 text-on-media' : 'bg-surface-inset text-text-primary',
        )}
        aria-label={playing ? 'Pause reaction' : started && !ended ? 'Resume reaction' : 'Play reaction'}
        title={identity ? (playing ? 'Pause' : 'Play') : undefined}
        data-testid="reaction-toggle"
      >
        {playing ? <Pause className={clsx('size-5', identity && 'fill-current')} aria-hidden="true" /> : <Play className={clsx('size-5', identity && 'fill-current')} aria-hidden="true" />}
      </button>
      <input
        type="range"
        min={0}
        max={Math.max(1, timeline.totalMs)}
        step={1000}
        value={Math.min(t, timeline.totalMs)}
        onChange={(e) => scrub(Number(e.currentTarget.value))}
        aria-label="Reaction timeline"
        aria-valuetext={`${spokenTime(t)} of ${totalLabel}`}
        className={clsx('h-11 min-w-0 flex-1', identity ? clsx('accent-on-media', ON_MEDIA_FOCUS) : 'accent-accent')}
        data-testid="reaction-scrubber"
      />
      <span className={clsx('shrink-0 text-caption tabular-nums', identity || onMedia ? 'text-on-media' : 'text-text-secondary', identity && 'px-1')} aria-hidden="true">
        {clock(t)} / {clock(timeline.totalMs)}
      </span>
      {/* Founder request (Dec 24): the original's sound, full, lowered or muted, while the reaction plays. */}
      {identity && original.kind === 'video' && (
        <button
          type="button"
          onClick={changeOrigSound}
          className={clsx('grid size-11 shrink-0 place-items-center rounded-full text-on-media hover:bg-on-media/15', ON_MEDIA_FOCUS)}
          aria-label={`Original sound: ${ORIGINAL_SOUND_WORD[origSound]}`}
          title={`Original sound: ${ORIGINAL_SOUND_WORD[origSound]}. Change to ${ORIGINAL_SOUND_WORD[NEXT_REACTION_ORIGINAL_SOUND[origSound]]}`}
          data-testid="reaction-original-sound"
          data-level={origSound}
        >
          {origSound === 'muted' ? <VolumeX className="size-5" aria-hidden="true" /> : origSound === 'lowered' ? <Volume1 className="size-5" aria-hidden="true" /> : <Volume2 className="size-5" aria-hidden="true" />}
        </button>
      )}
      <button
        ref={expandRef}
        type="button"
        onClick={() => setExpanded((x) => !x)}
        className={clsx(
          'grid size-11 shrink-0 place-items-center rounded-full',
          identity ? clsx('text-on-media hover:bg-on-media/15', ON_MEDIA_FOCUS) : onMedia ? 'bg-on-media/15 text-on-media' : 'bg-surface-inset text-text-primary',
        )}
        aria-label={expanded ? 'Exit full screen' : 'Full screen'}
        title={identity ? (expanded ? 'Exit full screen' : 'Full screen') : undefined}
        aria-pressed={expanded}
        data-testid="reaction-expand"
      >
        {expanded ? <Minimize2 className="size-5" aria-hidden="true" /> : <Maximize2 className="size-5" aria-hidden="true" />}
      </button>
    </div>
  )
  const originalVideo = original.kind !== 'video' ? null : (
    <video
      ref={origRef}
      src={originalSrc}
      poster={startAt > 0 ? undefined : (original.poster ?? undefined)}
      playsInline
      muted={!started || origSound === 'muted'}
      preload={startAt > 0 && !started ? 'metadata' : preload(original.poster)}
      aria-label={`Original by ${creditName}`}
      {...measured(measure?.original)}
      onWaiting={originalWaiting}
      onPlaying={originalPlaying}
      className={clsx('absolute inset-0 h-full w-full', FIT_CLASS[cinema ? 'cover' : fitOf(true, originalSmall)])}
      data-fit={cinema ? 'cover' : fitOf(true, originalSmall)}
      data-start-ms={startAt}
      data-testid="reaction-original-video"
    />
  )
  const clipVideos = clips === null ? (
    <div className="absolute inset-0 animate-pulse bg-on-media/10 motion-reduce:animate-none" aria-hidden="true" data-testid="reaction-clips-loading" />
  ) : (
    list.map((c, k) =>
      c ? (
        <video
          key={k}
          ref={(el) => {
            clipRefs.current[k] = el
          }}
          src={k === 0 ? clipSource(c, clipPosters[0]) : c}
          {...measured(measure?.take, measure?.pieces[k], true)}
          poster={k === 0 ? (clipPosters[0] ?? undefined) : undefined}
          playsInline
          preload={k === 0 ? preload(clipPosters[0]) : started ? 'auto' : 'none'}
          onLoadedMetadata={k === 0 && leadWithReaction ? (e) => e.currentTarget.videoWidth > 0 && setClipAspect(immersiveAspect(e.currentTarget.videoWidth, e.currentTarget.videoHeight)) : undefined}
          onTimeUpdate={(e) => onTime(k, e.currentTarget)}
          onWaiting={() => clipWaiting(k)}
          onPlaying={() => clipPlaying(k)}
          onEnded={() => k === i && next()}
          className={clsx('absolute inset-0 h-full w-full', FIT_CLASS[cinema ? 'cover' : fitOf(false, reactionSmall)], k !== i && 'invisible')}
          data-fit={cinema ? 'cover' : fitOf(false, reactionSmall)}
          data-testid="reaction-clip"
          data-active={k === i ? '' : undefined}
        />
      ) : (
        k === i && (
          <p key={k} className={clsx('absolute inset-0 grid place-items-center p-2 text-center text-on-media', reactionSmall ? 'text-caption' : 'text-body')} data-testid="reaction-clip-missing">
            This part isn&apos;t available right now.
          </p>
        )
      ),
    )
  )
  if (cinema)
    return (
      <CinemaCards
        cinema={cinema}
        label={label}
        reaction={clipVideos}
        original={original.kind === 'video' ? originalVideo : original.kind === 'still' ? <div className="cine-fill">{original.node}</div> : null}
        state={ended ? 'ended' : playing ? 'playing' : started ? 'paused' : 'ready'}
        onToggle={() => (!started || ended ? start() : setPlaying((p) => !p))}
        t={t}
        total={timeline.totalMs}
        onSeek={scrub}
        spoken={spokenTime}
        sound={original.kind === 'video' ? { level: origSound, label: `${creditName}’s sound: ${ORIGINAL_SOUND_WORD[origSound]}`, onClick: changeOrigSound } : null}
      />
    )
  return (
    <section
      className={clsx(
        expanded
          ? 'fixed inset-0 z-[70] flex flex-col gap-2 bg-surface-media px-3 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-[calc(env(safe-area-inset-top)+12px)]'
          : fill
            ? 'flex min-h-0 flex-1 flex-col gap-2'
            : 'grid gap-2',
      )}
      aria-label={label}
      role={expanded ? 'dialog' : undefined}
      aria-modal={expanded ? true : undefined}
      data-testid="reaction-player"
      data-state={ended ? 'ended' : playing ? 'playing' : started ? 'paused' : 'ready'}
      data-segment={i}
      data-primary={swapped ? 'reaction' : 'original'}
      data-expanded={expanded ? '' : undefined}
      data-corner={pos}
      data-layout={identity ? (stacked ? 'stacked' : 'pip') : undefined}
    >
      <div
        className={clsx(
          stacked
            ? clsx('relative grid w-full gap-1.5', big ? 'min-h-[180px] flex-1 grid-cols-1 grid-rows-2' : stackAbove ? 'grid-cols-1' : 'grid-cols-2 items-start')
            : clsx('relative w-full overflow-hidden rounded-media bg-surface-media', big ? 'min-h-[180px] flex-1' : aspect !== null ? REACTION_MEDIA_FRAME : clsx('aspect-[3/4]', FRAME_MAX_H)),
        )}
        style={!stacked && aspect !== null && !big ? reactionMediaStyle(aspect) : undefined}
        ref={frameRef}
        data-testid="reaction-frame"
        data-stack={stacked ? (big || stackAbove ? 'above' : 'beside') : undefined}
      >
        {/* The original: the main picture by default, credited wherever it is. */}
        <div
          className={clsx(stacked ? clsx(cell, big && 'h-full') : originalSmall ? clsx(PIP, !identity && 'ring-2 ring-sp-secondary') : MAIN, 'bg-surface-media', stacked && swapped && 'order-last')}
          style={stacked ? (big ? undefined : { aspectRatio: String(originalAspect) }) : originalSmall ? pipStyle : undefined}
          data-testid="reaction-original"
          data-position={originalSmall ? 'small' : 'main'}
          data-corner={originalSmall ? pos : undefined}
        >
          {original.kind === 'video' ? originalVideo :  original.kind === 'still' ? (
            <div className={clsx('absolute inset-0 overflow-hidden', original.bare ? 'bg-surface-media' : 'bg-surface-card p-4 text-body text-text-primary')}>{original.node}</div>
          ) : (
            <p className="absolute inset-0 grid place-items-center bg-surface-card p-3 text-center text-meta text-text-secondary" data-testid="reaction-original-gone">
              The original is no longer available
            </p>
          )}
          {identity ? (
            <p
              className={clsx(
                'absolute',
                originalSmall ? FLOATING_SMALL_LABEL : IMMERSIVE_LABEL,
                originalSmall
                  ? 'bottom-1.5 left-1.5 max-w-[calc(100%-0.75rem)] px-2'
                  : stacked
                    ? 'left-2 top-2 max-w-[calc(100%-1rem)] px-2.5'
                    : clsx('top-3 max-w-[calc(60%-1.5rem)] px-2.5', creditRight ? 'right-3' : 'left-3'),
              )}
              data-testid="reaction-original-credit"
              data-side={originalSmall ? 'small' : creditRight ? 'right' : 'left'}
            >
              Original · {originalFirst}
            </p>
          ) : (
            <p
              className={clsx(
                'absolute top-2 truncate rounded-full bg-scrim px-2.5 py-0.5 font-semibold text-on-media',
                originalSmall ? 'left-2 max-w-[calc(100%-1rem)] text-caption' : clsx('max-w-[calc(56%-1.5rem)] text-caption', creditRight ? 'right-2' : 'left-2'),
              )}
              data-testid="reaction-original-credit"
              data-side={originalSmall ? 'small' : creditRight ? 'right' : 'left'}
            >
              Original · {creditName}
            </p>
          )}
        </div>
        {/* The reaction: the small window by default. */}
        <div
          className={clsx(
            stacked ? clsx(cell, big ? 'h-full' : stackAbove && 'max-h-[min(46vh,420px)]') : reactionSmall ? clsx(PIP, !identity && 'ring-2 ring-on-media/90') : MAIN,
            'bg-surface-media',
          )}
          style={stacked ? (big ? undefined : { aspectRatio: String(stackAbove ? STACKED_REACTION_UNDER : originalAspect) }) : reactionSmall ? pipStyle : undefined}
          data-testid="reaction-own"
          data-position={reactionSmall ? 'small' : 'main'}
          data-corner={reactionSmall ? pos : undefined}
        >
          {clipVideos}
          {identity && (
            <p
              className={clsx(
                'absolute',
                reactionSmall ? FLOATING_SMALL_LABEL : IMMERSIVE_LABEL,
                reactionSmall
                  ? 'bottom-1.5 left-1.5 max-w-[calc(100%-0.75rem)] px-2'
                  : stacked
                    ? 'left-2 top-2 max-w-[calc(100%-1rem)] px-2.5'
                    : clsx('top-3 max-w-[calc(60%-1.5rem)] px-2.5', ownRight ? 'right-3' : 'left-3'),
              )}
              aria-hidden="true"
              data-testid="reaction-own-credit"
              data-side={reactionSmall ? 'small' : ownRight ? 'right' : 'left'}
            >
              {reactorNameGiven === undefined ? reactorFirst : `Reaction · ${reactorFirst}`}
            </p>
          )}
        </div>
        {/* A tap on the small window swaps the two (it plays on, in step); a drag moves it to another corner. With the
            switch on (005 UI corrections) the window itself never drags: a touch on it scrolls the feed (pan-y), and it
            moves only by its handle while playing. */}
        {!stacked && (
        <div
          ref={pipHitRef}
          className={clsx(PIP_BOX, 'group z-20')}
          style={pipStyle}
          data-testid="reaction-pip-hit"
          data-locked={identity && !movable ? '' : undefined}
          data-dragging={drag && dragged.current ? '' : undefined}
        >
          <button
            type="button"
            onClick={() => {
              if (dragged.current) {
                dragged.current = false
                return
              }
              setSwapped((s) => !s)
            }}
            onPointerDown={identity ? undefined : onDragStart}
            onPointerMove={identity ? undefined : onDragMove}
            onPointerUp={identity ? undefined : onDragEnd}
            onPointerCancel={identity ? undefined : () => setDrag(null)}
            className={clsx(
              'absolute inset-0 bg-transparent focus-visible:outline-[2.5px] focus-visible:outline-offset-2 focus-visible:outline-on-media',
              identity ? 'touch-pan-y rounded-2xl' : 'touch-none rounded-xl',
            )}
            aria-label={swapLabel}
            title={identity ? swapLabel : undefined}
            data-testid="reaction-swap"
          />
          {/* 005B2: a visible swap mark, so a tap on the small window is discoverable (the button above names it). */}
          {identity && (
            <span
              className="pointer-events-none absolute left-2 top-2 grid size-7 place-items-center rounded-full bg-scrim text-on-media backdrop-blur-sm"
              aria-hidden="true"
              data-testid="reaction-swap-mark"
            >
              <ArrowLeftRight className="size-3.5" />
            </span>
          )}
          {/* Move, for the keyboard and screen readers (and a mouse): shown when the small window has focus or a pointer.
              With the switch on it is the move handle, shown only while playing (the window is locked before playback). */}
          {(!identity || movable) && (
          <button
            ref={moveRef}
            type="button"
            onClick={() => {
              if (identity && dragged.current) {
                dragged.current = false
                return
              }
              setMenu((m) => !m)
            }}
            onPointerDown={identity ? onHandleDown : undefined}
            onPointerMove={identity ? onHandleMove : undefined}
            onPointerUp={identity ? onHandleUp : undefined}
            onPointerCancel={identity ? () => setDrag(null) : undefined}
            onKeyDown={identity ? onHandleKey : undefined}
            aria-haspopup="menu"
            aria-expanded={menu}
            aria-keyshortcuts={identity ? 'ArrowUp ArrowDown ArrowLeft ArrowRight' : undefined}
            className={
              identity
                ? 'absolute right-0 top-0 grid size-11 cursor-grab touch-none place-items-center rounded-full text-on-media active:cursor-grabbing focus-visible:outline-[2.5px] focus-visible:outline-offset-[-2px] focus-visible:outline-on-media'
                : clsx(
                    'absolute right-0 top-0 grid size-11 place-items-center rounded-full bg-scrim text-on-media transition-opacity motion-reduce:transition-none focus-visible:outline-[2.5px] focus-visible:outline-offset-2 focus-visible:outline-on-media',
                    menu ? 'opacity-100' : 'opacity-0 focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100',
                  )
            }
            aria-label={`Move ${smallName}`}
            title={identity ? `Move ${smallName}` : undefined}
            data-testid="reaction-move"
            data-visible={identity ? '' : undefined}
          >
            {/* 005B2: always shown, a 28px mark in a 44px target. */}
            {identity ? (
              <span className="grid size-7 place-items-center rounded-full bg-scrim" aria-hidden="true">
                <Move className="size-3.5" />
              </span>
            ) : (
              <Move className="size-4" aria-hidden="true" />
            )}
          </button>
          )}
        </div>
        )}
        {menu && !stacked && (
          <div
            ref={menuRef}
            role="menu"
            aria-label={`Move ${smallName}`}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                closeMenu()
              }
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])
                const k = items.indexOf(document.activeElement as HTMLButtonElement)
                items[(k + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus()
              }
            }}
            className="absolute inset-x-6 top-1/2 z-40 grid -translate-y-1/2 gap-1 rounded-media bg-surface-elevated p-1.5 text-text-primary shadow-sheet"
            data-testid="reaction-move-menu"
          >
            {CORNERS.filter((c) => c !== pos).map((c) => (
              <button key={c} type="button" role="menuitem" onClick={() => moveTo(c)} className="min-h-11 rounded-xl px-3 text-left text-body font-semibold hover:bg-surface-inset" data-testid={`reaction-move-${c}`}>
                Move to {CORNER_NAME[c]}
              </button>
            ))}
          </div>
        )}
        {(!started || ended) && (
          <button
            type="button"
            onClick={start}
            className={clsx(
              'absolute left-1/2 z-30 grid size-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-scrim text-on-media shadow-lg focus-visible:outline-[2.5px] focus-visible:outline-offset-2 focus-visible:outline-on-media',
              // SP-PRODUCT-005 UI corrections: with the controls bar along the foot of the frame, Play is centred in the
              // picture above it, so on a short frame (a 16:9 video at 320px) it never reaches into the bar.
              identity && !stacked ? PLAY_ABOVE_BAR : 'top-1/2',
            )}
            aria-label={ended ? `Watch ${label} again` : `Play ${label}`}
            data-testid={ended ? 'reaction-replay' : 'reaction-play'}
          >
            {ended ? <RotateCcw className="size-7" aria-hidden="true" /> : <Play className="ml-1 size-8" aria-hidden="true" />}
          </button>
        )}
        {identity && !stacked && controls}
      </div>
      <p className="sr-only" aria-live="polite" data-testid="reaction-announce">
        {said}
      </p>
      {/* One control for both: play and pause, one timeline, and full screen (on the picture itself with 005B in picture
          in picture; under both pictures when stacked, so it never covers either). */}
      {(!identity || stacked) && controls}
      {/* Splitpost v8.3: Stacked | Picture in picture (remembered on this device) and Swap, in both layouts. */}
      {identity && original.kind !== 'gone' && (
        <ReactionLayoutBar
          mode={stacked ? 'stacked' : 'pip'}
          onMode={(m) => {
            setLayoutMode(m)
            setSaid(m === 'pip' ? 'Picture in picture' : 'Stacked: both shown in full')
          }}
          onSwap={() => {
            setSwapped((x) => !x)
            setSaid(stacked ? (swapped ? `${creditName}'s ${noun} first` : `${reactorName}'s reaction first`) : swapped ? `${creditName}'s ${noun} larger` : `${reactorName}'s reaction larger`)
          }}
          swapLabel={barSwapLabel}
          className={expanded ? 'text-on-media' : undefined}
        />
      )}
    </section>
  )
}

/**
 * SP-PRODUCT-004B: a recorded reaction in Home and on its post (take_v2 and take_sequencing on). Both show at once,
 * before anyone presses Play (founder decision, Dec 16, 2026): the original as the main picture and the reaction in its
 * small window, from their posters. The links are signed when the reaction is shown, as an ordinary video post's are;
 * nothing plays, downloads beyond posters, opens a viewing session or reports anything until the viewer presses Play,
 * and nothing inside a reaction ever earns. "Watch <name>'s original" opens the original.
 */
export function RecordedReaction({
  takeId,
  original,
  pieces,
  creditName,
  reactorName,
  identity = false,
  leadWithReaction = false,
  autoStart = false,
}: {
  takeId: string
  original: ReactionOriginal | null
  pieces: TakePiece[]
  creditName: string
  reactorName: string
  /** SP-PRODUCT-005B2 (reaction_identity), passed to the player. */
  identity?: boolean
  /** Premium redesign (design_v3), passed to the player: the reaction leads, the original is the inset. */
  leadWithReaction?: boolean
  /** Opened to be watched (Home's Play): it starts at once. */
  autoStart?: boolean
}) {
  const api = useAppApi()
  const cinema = useCinema()
  const [clips, setClips] = useState<Record<string, VideoLinks> | null>(null)
  const isVideo = original?.media?.kind === 'video'
  const links = useVideoLinks(isVideo ? original!.id : null)
  const originalMs = original?.media?.kind === 'video' ? original.media.durationMs : null
  const timeline = useMemo(() => reactionTimeline(pieces, originalMs), [pieces, originalMs])
  useEffect(() => {
    let live = true
    setClips(null)
    ;(api.takeClipLinks?.([takeId]) ?? Promise.resolve({})).then(
      (l) => live && setClips(l),
      () => live && setClips({}),
    )
    return () => {
      live = false
    }
  }, [api, takeId])
  const noun = original?.media?.kind === 'video' ? 'video' : original?.media?.kind === 'photo' ? 'photo' : 'post'
  const label = `${reactorName}'s reaction to ${creditName}'s ${noun}`
  const media = original?.media
  // 005B (reaction_identity): the frame takes the original's shape, and a photo original is shown as the picture.
  const aspect = identity && media && (media.kind === 'video' || media.kind === 'photo') ? immersiveAspect(media.width, media.height) : undefined
  const playerOriginal: PlayerOriginal004B = !original
    ? { kind: 'gone' }
    : isVideo
      ? { kind: 'video', src: links?.src ?? null, poster: links?.poster ?? null, durationMs: originalMs ?? 0, aspect }
      : identity && media?.kind === 'photo'
        ? { kind: 'still', node: <PhotoThumb post={{ id: original.id, media } as Post} />, aspect, bare: true }
        : { kind: 'still', node: cinema ? <p className="cine-words" data-long={original.body.length > 140 ? '' : undefined}><LinkedText text={original.body} /></p> : <p className="line-clamp-6 whitespace-pre-wrap">{original.body}</p>, aspect }
  const linksFor = (s: Timeline['segments'][number]) => clips?.[`${takeId}:${pieces[s.index].position}`] ?? null
  const player = (
      <ReactionPlayer
        clips={clips === null ? null : timeline.segments.map((s) => linksFor(s)?.src ?? null)}
        clipPosters={timeline.segments.map((s) => linksFor(s)?.poster ?? null)}
        timeline={timeline}
        original={playerOriginal}
        creditName={creditName}
        reactorName={reactorName}
        label={label}
        identity={identity}
        leadWithReaction={leadWithReaction}
        handoffId={takeId}
        measure={{ original: original?.id, take: takeId, pieces: timeline.segments.map((s) => pieces[s.index].position) }}
        autoStart={autoStart}
      />
  )
  if (cinema) return player
  return (
    <div className="grid gap-1" data-testid="recorded-reaction">
      {player}
      {original && (
        <Link to={`/app/post/${original.id}`} className="inline-flex min-h-11 items-center text-meta font-semibold text-sp-link hover:underline" data-testid="watch-original">
          Watch {creditName}&apos;s original
        </Link>
      )}
    </div>
  )
}

/**
 * SP-PRODUCT-004B: a written reaction shown at a moment of a video ("Show at" on the Write screen) in the same synced
 * player as a recorded one. There is no clip, so the original fills the frame, seafoam-ringed and credited, and the
 * member's words appear over it at their moment for TEXT_SHOW_MS, on the original's own clock: scrubbing, pausing or
 * the original buffering can never put them out of step. Stored unchanged: one text piece alongside the original at
 * that moment (app_create_sequenced_reaction), read with the take's other pieces.
 */
export function WrittenReactionPlayer({
  original,
  text,
  atMs,
  reactorName,
  creditName,
  label,
  autoStart = false,
  identity = false,
  measureOriginal,
}: {
  /** The original's post, for the watch time totals (videoMeasure.ts). */
  measureOriginal?: string | null
  original: PlayerOriginal004B
  text: string
  /** The moment of the original the words belong to. */
  atMs: number
  reactorName: string
  creditName: string
  label: string
  autoStart?: boolean
  /**
   * SP-PRODUCT-005B2 (reaction_identity): the original's label in seafoam and the reaction author's in cobalt (as in
   * the recorded player), focus rings and tooltips on the controls, and full screen, as every reaction player has.
   */
  identity?: boolean
}) {
  const ref = useRef<HTMLVideoElement>(null)
  const expandRef = useRef<HTMLButtonElement>(null)
  const [expanded, setExpanded] = useState(false)
  // Full screen: Escape closes it, the page under it doesn't scroll, and focus stays on its control.
  useEffect(() => {
    if (!expanded) return
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false)
    }
    window.addEventListener('keydown', onKey)
    expandRef.current?.focus()
    return () => {
      document.body.style.overflow = before
      window.removeEventListener('keydown', onKey)
    }
  }, [expanded])
  const durationMs = original.kind === 'video' ? original.durationMs : 0
  // Within the original (when it is known; a gone original keeps the stored moment for its line).
  const at = durationMs > 0 ? Math.min(Math.max(0, atMs), durationMs) : Math.max(0, atMs)
  const [t, setT] = useState(0)
  const [playing, setPlaying] = useState(autoStart)
  const [started, setStarted] = useState(autoStart)
  const [ended, setEnded] = useState(false)
  const showing = started && t >= at && t < at + TEXT_SHOW_MS
  const src = original.kind === 'video' ? original.src : null

  // The video follows the player's state (also once its link arrives after Play).
  useEffect(() => {
    if (playing) play(ref.current)
    else pause(ref.current)
  }, [playing, src])

  function start() {
    setEnded(false)
    setStarted(true)
    setT(0)
    seek(ref.current, 0)
    setPlaying(true)
  }
  function scrub(ms: number) {
    setEnded(false)
    setStarted(true)
    setT(ms)
    seek(ref.current, ms)
  }

  const writtenControls = (
      <div className={identity ? IMMERSIVE_BAR : 'flex items-center gap-2'} data-testid={identity ? 'reaction-controls' : undefined}>
        {started && !ended && (
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className={clsx(
              'grid size-11 shrink-0 place-items-center rounded-full',
              identity ? clsx('text-on-media hover:bg-on-media/15', ON_MEDIA_FOCUS) : expanded ? 'bg-on-media/15 text-on-media' : 'bg-surface-inset text-text-primary',
            )}
            aria-label={playing ? 'Pause reaction' : 'Resume reaction'}
            title={identity ? (playing ? 'Pause' : 'Play') : undefined}
            data-testid="reaction-toggle"
          >
            {playing ? <Pause className="size-5" aria-hidden="true" /> : <Play className="size-5" aria-hidden="true" />}
          </button>
        )}
        <div className="relative min-w-0 flex-1">
          {/* Where the words are, on the timeline. */}
          {durationMs > 0 && (
            <span
              className={clsx('pointer-events-none absolute top-0.5 h-2 w-1 -translate-x-1/2 rounded-full', identity ? 'bg-mint' : 'bg-sp-secondary')}
              style={{ left: `${(at / durationMs) * 100}%` }}
              aria-hidden="true"
              data-testid="written-reaction-mark"
            />
          )}
          <input
            type="range"
            min={0}
            max={Math.max(1, durationMs)}
            step={1000}
            value={Math.min(t, durationMs)}
            onChange={(e) => scrub(Number(e.currentTarget.value))}
            aria-label="Reaction timeline"
            aria-valuetext={`${spokenTime(t)} of ${spokenTime(durationMs)}, ${reactorName}'s words at ${spokenTime(at)}`}
            className={clsx('h-11 w-full', identity ? clsx('accent-on-media', ON_MEDIA_FOCUS) : 'accent-accent')}
            data-testid="reaction-scrubber"
          />
        </div>
        <span className={clsx('shrink-0 text-caption tabular-nums', identity || expanded ? 'text-on-media' : 'text-text-secondary', identity && 'px-1')} aria-hidden="true">
          {clock(t)} / {clock(durationMs)}
        </span>
        {identity && (
          <button
            ref={expandRef}
            type="button"
            onClick={() => setExpanded((x) => !x)}
            className={clsx('grid size-11 shrink-0 place-items-center rounded-full text-on-media hover:bg-on-media/15', ON_MEDIA_FOCUS)}
            aria-label={expanded ? 'Exit full screen' : 'Full screen'}
            aria-pressed={expanded}
            title={expanded ? 'Exit full screen' : 'Full screen'}
            data-testid="reaction-expand"
          >
            {expanded ? <Minimize2 className="size-5" aria-hidden="true" /> : <Maximize2 className="size-5" aria-hidden="true" />}
          </button>
        )}
      </div>
  )
  if (original.kind !== 'video')
    return (
      <section className="grid gap-2 rounded-media bg-surface-inset p-3" aria-label={label} data-testid="written-reaction-player" data-state="gone">
        <p className="text-meta text-text-secondary" data-testid="reaction-original-gone">
          The original is no longer available
        </p>
        <p className="whitespace-pre-wrap break-words text-body font-semibold text-text-primary">
          {reactorName} at {clock(at)}: {text}
        </p>
      </section>
    )
  return (
    <section
      className={
        expanded
          ? 'fixed inset-0 z-[70] flex flex-col gap-2 bg-surface-media px-3 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-[calc(env(safe-area-inset-top)+12px)]'
          : 'grid gap-2'
      }
      aria-label={label}
      role={expanded ? 'dialog' : undefined}
      aria-modal={expanded ? true : undefined}
      data-testid="written-reaction-player"
      data-state={ended ? 'ended' : playing ? 'playing' : started ? 'paused' : 'ready'}
      data-at-ms={at}
      data-expanded={expanded ? '' : undefined}
    >
      <div
        className={clsx(
          'relative w-full overflow-hidden rounded-media bg-surface-media',
          !identity && 'ring-2 ring-inset ring-sp-secondary',
          expanded ? 'min-h-[180px] flex-1' : identity && original.aspect ? REACTION_MEDIA_FRAME : clsx('aspect-[9/16]', FRAME_MAX_H),
        )}
        style={identity && original.aspect && !expanded ? reactionMediaStyle(original.aspect) : undefined}
        data-testid="written-reaction-frame"
      >
        <video
          ref={ref}
          src={src ?? undefined}
          poster={original.poster ?? undefined}
          playsInline
          preload={started ? 'auto' : original.poster ? 'none' : 'metadata'}
          aria-label={`Original by ${creditName}`}
          {...measured(measureOriginal)}
          onTimeUpdate={(e) => setT(nowMs(e.currentTarget))}
          onEnded={() => {
            setPlaying(false)
            setEnded(true)
            setT(durationMs)
          }}
          className="absolute inset-0 h-full w-full object-contain"
          data-testid="written-reaction-original"
        />
        <p
          className={clsx('absolute max-w-[70%]', identity ? clsx('left-3 top-3 px-2.5', IMMERSIVE_LABEL) : 'left-2 top-2 truncate rounded-full bg-scrim px-2.5 py-0.5 text-caption font-semibold text-on-media')}
          data-testid="written-reaction-credit"
        >
          Original · {identity ? first(creditName) : creditName}
        </p>
        {showing && (
          <div className={clsx('absolute inset-x-3 rounded-xl bg-surface-media/85 p-3 text-on-media', identity ? 'bottom-16 backdrop-blur-sm' : 'bottom-3')} data-testid="written-reaction-words">
            {identity ? (
              <p className="flex min-w-0 items-center gap-1.5 text-caption font-semibold text-on-media-secondary">
                <span className="truncate rounded-full bg-accent-fill px-2 py-px text-on-accent" data-testid="written-reaction-author">
                  {reactorName}
                </span>
                <span className="shrink-0 tabular-nums">at {clock(at)}</span>
              </p>
            ) : (
              <p className="text-caption font-semibold text-sp-secondary">
                {reactorName} at {clock(at)}
              </p>
            )}
            <p className="whitespace-pre-wrap break-words text-body font-semibold">{text}</p>
          </div>
        )}
        {(!started || ended) && (
          <button
            type="button"
            onClick={start}
            className={clsx(
              'absolute left-1/2 z-30 grid size-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-scrim text-on-media shadow-lg focus-visible:outline-[2.5px] focus-visible:outline-offset-2 focus-visible:outline-on-media',
              // SP-PRODUCT-005 UI corrections: with the controls bar along the foot of the frame, Play is centred in the
              // picture above it, so on a short frame (a 16:9 video at 320px) it never reaches into the bar.
              identity ? PLAY_ABOVE_BAR : 'top-1/2',
            )}
            aria-label={ended ? `Watch ${label} again` : `Play ${label}`}
            data-testid={ended ? 'reaction-replay' : 'reaction-play'}
          >
            {ended ? <RotateCcw className="size-7" aria-hidden="true" /> : <Play className="ml-1 size-8" aria-hidden="true" />}
          </button>
        )}
        {identity && writtenControls}
      </div>
      {/* Said once as the words appear. */}
      <p className="sr-only" aria-live="polite" data-testid="written-reaction-announce">
        {showing ? `${reactorName} at ${spokenTime(at)}: ${text}` : ''}
      </p>
      {!identity && writtenControls}
    </section>
  )
}

/**
 * SP-PRODUCT-004B: a written reaction at a moment of a video, in Home and on its post (take_v2 and take_sequencing
 * on). The original shows at once from its poster (its link is signed when shown, as an ordinary video post's is);
 * nothing plays or opens a session until the viewer presses Play. "Watch <name>'s original" opens it.
 */
export function WrittenReaction({
  original,
  text,
  atMs,
  creditName,
  reactorName,
  identity = false,
}: {
  original: ReactionOriginal | null
  text: string
  atMs: number
  creditName: string
  reactorName: string
  /** SP-PRODUCT-005B2 (reaction_identity), passed to the player. */
  identity?: boolean
}) {
  const isVideo = original?.media?.kind === 'video'
  const links = useVideoLinks(isVideo ? original!.id : null)
  const label = `${reactorName}'s reaction to ${creditName}'s video`
  const playerOriginal: PlayerOriginal004B =
    original?.media?.kind === 'video'
      ? { kind: 'video', src: links?.src ?? null, poster: links?.poster ?? null, durationMs: original.media.durationMs, aspect: identity ? immersiveAspect(original.media.width, original.media.height) : undefined }
      : { kind: 'gone' }
  return (
    <div className="grid gap-1" data-testid="written-reaction">
      <WrittenReactionPlayer measureOriginal={original?.id} original={playerOriginal} text={text} atMs={atMs} reactorName={reactorName} creditName={creditName} label={label} identity={identity} />
      {original && (
        <Link to={`/app/post/${original.id}`} className="inline-flex min-h-11 items-center text-meta font-semibold text-sp-link hover:underline" data-testid="watch-original">
          Watch {creditName}&apos;s original
        </Link>
      )}
    </div>
  )
}
