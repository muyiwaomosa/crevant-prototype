import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { Clock, Pause } from 'lucide-react'
import { prefersReducedMotion, useConnection } from './connection'
import { POINTS_COPY } from './pointsCopy'
import { fmtCp, postKey, type AwardTarget, type Pending } from './pointsStore'

/**
 * SP-UX-002 UX-41: the pieces that show the shared points store
 * (ConnectionProvider): the float beside an action, the polite announcement,
 * the counting score, the session counter, the pending line and the paused
 * note. All wording is in pointsCopy.ts.
 */

/** Rewards are paused for everyone (app_features().rewards false): no points indicator anywhere. */
export function usePointsPaused(): boolean {
  return useConnection()?.paused === true
}

/** One polite live region for points, saying each award once (never repeated on a re-read). */
export function PointsLiveRegion({ spoken }: { spoken: { id: number; text: string } | null }) {
  const [text, setText] = useState('')
  const id = spoken?.id
  useEffect(() => {
    if (!spoken) return
    setText(spoken.text)
    const t = window.setTimeout(() => setText(''), 7000)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  return (
    <div aria-live="polite" className="sr-only" data-testid="points-live">
      {text}
    </div>
  )
}

/**
 * The subtle "+X CP" beside an action, only for an award the server has
 * confirmed, by exactly its amount. Put it inside a positioned (relative)
 * element. Not shown with reduced motion (the score changes at once and the
 * award is said instead). Hidden from screen readers: the live region says it.
 */
export function PointsFloat({ target }: { target: AwardTarget }) {
  const ctx = useConnection()
  const key = postKey(target)
  const anchor = ctx?.anchor
  useEffect(() => (anchor ? anchor(key) : undefined), [anchor, key])
  const float = ctx?.floats.find((f) => f.anchor === key)
  const dismiss = ctx?.dismissFloat
  const id = float?.id
  useEffect(() => {
    if (id === undefined || !dismiss) return
    const t = window.setTimeout(() => dismiss(id), 1300)
    return () => window.clearTimeout(t)
  }, [id, dismiss])
  if (!float || ctx?.paused) return null
  return (
    <span
      key={float.id}
      aria-hidden="true"
      className="pointer-events-none absolute bottom-full left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full border border-brand-100 bg-brand-50 px-2 py-px text-caption font-extrabold text-brand-700 motion-safe:animate-float motion-reduce:hidden"
      data-testid="cp-float"
    >
      {float.text}
    </span>
  )
}

/** A number that counts up to its new value (600 ms, eased); at once with reduced motion or on the first value (undefined while loading). */
export function useCountUp(value: number | undefined): number {
  // Null when not counting: the value itself shows, so the first value (and every value with reduced motion) is never late.
  const [anim, setAnim] = useState<number | null>(null)
  const from = useRef(value)
  useEffect(() => {
    const start = from.current
    from.current = value
    if (value === undefined || start === undefined || start === value || prefersReducedMotion() || typeof window.requestAnimationFrame !== 'function') {
      setAnim(null)
      return
    }
    let raf = 0
    const t0 = performance.now()
    const step = (t: number) => {
      const k = Math.min(1, Math.max(0, (t - t0) / 600))
      setAnim(k >= 1 ? null : Math.round(start + (value - start) * (1 - Math.pow(1 - k, 3))))
      if (k < 1) raf = window.requestAnimationFrame(step)
    }
    setAnim(start)
    raf = window.requestAnimationFrame(step)
    return () => {
      window.cancelAnimationFrame(raf)
      setAnim(null)
    }
  }, [value])
  return anim ?? value ?? 0
}

/** The previous value of the bar, for the brief seafoam segment that shows what was just added. */
export function useGain(pct: number): { from: number; id: number } | null {
  const prev = useRef(pct)
  const [gain, setGain] = useState<{ from: number; id: number } | null>(null)
  useEffect(() => {
    const before = prev.current
    prev.current = pct
    if (pct > before && !prefersReducedMotion()) {
      const g = { from: before, id: Date.now() }
      setGain(g)
      const t = window.setTimeout(() => setGain((x) => (x === g ? null : x)), 2000)
      return () => window.clearTimeout(t)
    }
  }, [pct])
  return gain
}

/** "+12 this session" on the chip: points the server confirmed since this visit began. */
export function SessionPill({ n, className }: { n: number; className?: string }) {
  if (n <= 0) return null
  return (
    <span className={clsx('inline-flex items-center rounded-full bg-sp-secondary/25 px-[7px] py-px text-caption font-semibold motion-safe:animate-fade', className)} data-testid="points-session">
      <span aria-hidden="true">{POINTS_COPY.session(fmtCp(n))}</span>
      <span className="sr-only">{POINTS_COPY.sessionSpoken(fmtCp(n))}</span>
    </span>
  )
}

/** Pending points (dashed, muted), never part of the score. tone: on the cobalt chip, or on a light card. */
export function PendingPill({ pending, tone = 'dark', className }: { pending: Pending; tone?: 'dark' | 'light'; className?: string }) {
  if (pending.points <= 0 && pending.referrals <= 0) return null
  const text = pending.points > 0 ? POINTS_COPY.pending(fmtCp(pending.points)) : POINTS_COPY.pendingReferrals(pending.referrals)
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 rounded-full border border-dashed px-2 py-px text-caption font-semibold',
        tone === 'dark' ? 'border-on-header/60 text-on-header/90' : 'border-ink-300 text-ink-700',
        className,
      )}
      data-testid="points-pending"
    >
      <Clock className="size-3" aria-hidden="true" />
      <span aria-hidden="true">{text}</span>
      <span className="sr-only">{pending.points > 0 ? POINTS_COPY.pendingSpoken(fmtCp(pending.points)) : text}</span>
    </span>
  )
}

/** The pending line on My Split and Boost: apart from the confirmed score. */
export function PendingNote({ className }: { className?: string }) {
  const ctx = useConnection()
  if (!ctx || ctx.paused) return null
  const { pending } = ctx
  if (pending.points <= 0 && pending.referrals <= 0) return null
  return (
    <div className={clsx('flex items-start gap-2.5 rounded-[14px] border-[1.5px] border-dashed border-ink-300 bg-card px-3 py-2.5 text-meta text-ink-700', className)} data-testid="points-pending-note">
      <Clock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>
        <b className="text-ink-900">{pending.points > 0 ? POINTS_COPY.pending(fmtCp(pending.points)) : POINTS_COPY.pendingReferrals(pending.referrals)}.</b> {POINTS_COPY.pendingDetail}
      </span>
    </div>
  )
}

/** The paused note on My Split and Boost (light) or on cobalt (dark). */
export function PausedNote({ text = POINTS_COPY.pausedPage, tone = 'light', className, testId = 'points-paused' }: { text?: string; tone?: 'light' | 'dark'; className?: string; testId?: string }) {
  return (
    <p
      className={clsx(
        'm-0 flex items-start gap-2 text-meta font-semibold',
        tone === 'light' ? 'rounded-[14px] bg-brand-50 px-3 py-2.5 text-brand-800' : 'text-paper',
        className,
      )}
      data-testid={testId}
    >
      <Pause className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>{text}</span>
    </p>
  )
}

/** "Paused" beside a heading of rules (ways to earn, limits): the rules stay visible, labelled. */
export function PausedTag() {
  return (
    <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-ink-100 px-2 py-0.5 align-middle font-body text-caption font-semibold text-ink-700" data-testid="points-paused-tag">
      <Pause className="size-3" aria-hidden="true" />
      {POINTS_COPY.pausedRules}
    </span>
  )
}
