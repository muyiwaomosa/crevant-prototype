// Client side of qualified viewing for text and photo posts (SP-MVP-EXT-001
// LR-03 foundations, migration 20270106000000, switch reading_sessions,
// created off). FOUNDATIONS ONLY: not mounted on any member screen yet.
//
// The server decides. It issues a session (app_reading_session_start), knows
// the rule for the post (text: by words, between a floor and a cap; photo: a
// fixed time; values illustrative and not approved), merges the intervals
// this module reports (app_reading_session_report, app_reading_session_end),
// refuses any interval that ends after its own elapsed time, and records a
// qualification once per member and post. This module only records when the
// post counted as viewed on the session's own timeline (milliseconds since the
// server's answer arrived, so every interval is within the server's elapsed
// time):
//
//   * the post is on screen and the one most in view (the component decides:
//     at least the rule's share of the post visible, or its visible part
//     covering the rule's share of the viewport height, or holding keyboard
//     or screen reader focus, or the post's own page is open; only one post
//     counts at a time);
//   * the feed is settled (counting pauses while it scrolls faster than the
//     rule allows, and resumes once it settles);
//   * the page is visible (a background tab or a locked phone never counts);
//   * the member was active recently (a scroll, tap, key or focus change
//     within the interaction window), so a page left open does not count.
//
// A post scrolled past in under a second never starts a session, and an
// on-screen stretch shorter than the rule's minimum (reading-v3: 1.5 s) is
// never reported (the server drops one too). Each report carries a new
// request id; a report that fails is retried with the same id and the same
// intervals, so the server applies it at most once. The server also credits
// each moment to at most one post per member, whatever the app reports.
//
// Visibility reports are not proof that anyone read anything. Never present
// them as such: member text says "viewed", never "read".

import type { ReadingApi, ReadingInterval, ReadingRules, ReadingState } from './api/reading'

/** A post must count as viewed this long before a session is asked for (scrolling past never starts one). */
export const START_AFTER_MS = 1000
/** How often the session re-checks its signals while it may be counting. */
export const TICK_MS = 1000
/** A failed final report is retried this many times. */
export const FINAL_RETRIES = 3

export type ReadingSignals = {
  /** The post counts as on screen (see the component for the accessibility rules). */
  onScreen: boolean
  /** document.visibilityState is 'visible'. */
  pageVisible: boolean
  /** The time (same clock as `now`) until which the member counts as active. */
  activeUntil: number
  /** False while the feed scrolls faster than the rule allows (absent: settled). */
  settled?: boolean
}

export type ReadingPhase = 'idle' | 'starting' | 'recording' | 'ending' | 'done' | 'inert'

/**
 * Intervals on a timeline: open while counting, closed when counting stops.
 * A stretch shorter than `minStretchMs` (a glimpse) is dropped: nothing of it
 * is taken until it is long enough, and it is forgotten if it ends sooner.
 */
export function createIntervalClock(minStretchMs = 0) {
  let openAt: number | null = null
  // The part of the open stretch already taken (it continues from here).
  let takenTo = 0
  let closed: ReadingInterval[] = []
  const push = (s: number, e: number) => {
    if (e <= s) return
    const tail = closed[closed.length - 1]
    if (tail && tail[1] >= s) tail[1] = Math.max(tail[1], e)
    else closed.push([s, e])
  }
  return {
    /** The shortest stretch that counts (the server's rule, once known). */
    minStretchMs,
    /** Counting (or not) from time t; `endAt` closes an open interval earlier than t (an activity window that lapsed). */
    set(counting: boolean, t: number, endAt = t) {
      if (counting && openAt === null) {
        openAt = t
        takenTo = t
      } else if (!counting && openAt !== null) {
        const end = Math.min(t, Math.max(openAt, endAt))
        // A glimpse is dropped; nothing of it was taken.
        if (end - openAt >= this.minStretchMs) push(takenTo, end)
        openAt = null
      }
    },
    /** The intervals recorded up to t (an open one long enough is split at t and continues), then forgets them. */
    take(t: number, max = Infinity): ReadingInterval[] {
      if (openAt !== null && t > takenTo && t - openAt >= this.minStretchMs) {
        push(takenTo, t)
        takenTo = t
      }
      const out = closed
        .map(([s, e]) => [Math.max(0, Math.floor(s)), Math.floor(e)] as ReadingInterval)
        .filter(([s, e]) => e > s)
      const sent = out.slice(0, max)
      closed = closed.slice(sent.length === out.length ? closed.length : sent.length)
      return sent
    },
    get counting() {
      return openAt !== null
    },
    /** Something is recorded and not yet taken. */
    get pending() {
      return openAt !== null || closed.length > 0
    },
  }
}

export type ReadingSessionOptions = {
  api: ReadingApi
  postId: string
  /** Read whenever the session re-checks (on poke and on each tick). */
  signals: () => ReadingSignals
  now?: () => number
  newId?: () => string
  /** Each answer from the server (for a future UI; nothing is shown yet). */
  onState?: (state: ReadingState) => void
  /** The server's rules for this session, once known. */
  onRules?: (rules: ReadingRules) => void
}

export type ReadingSession = {
  /** Re-check the signals now (call on any visibility, focus, scroll or activity change). */
  poke(): void
  /** The post left the screen or the page is closing: the final report, once. */
  dispose(): void
  readonly phase: ReadingPhase
}

const defaultNow = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now())
const defaultId = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16))

/** Every status but recording ends the session for this view. */
const isTerminal = (s: ReadingState) => s.status !== 'recording'

export function createReadingSession(o: ReadingSessionOptions): ReadingSession {
  const now = o.now ?? defaultNow
  const newId = o.newId ?? defaultId
  let phase: ReadingPhase = 'idle'
  let disposed = false
  let candidateSince: number | null = null
  let startRequest: string | null = null
  let session: string | null = null
  let origin = 0
  let rules: ReadingRules | null = null
  let lastReport = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  const clock = createIntervalClock()
  // A report on its way, or one that failed and must be retried exactly as it was.
  let inflight = false
  let retry: { id: string; intervals: ReadingInterval[]; final: boolean } | null = null
  let finalWanted = false
  let finalAttempts = 0

  const stopTimer = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
  const schedule = () => {
    if (timer !== null || phase === 'done' || phase === 'inert') return
    timer = setTimeout(() => {
      timer = null
      tick()
    }, TICK_MS)
  }
  const finish = (p: 'done' | 'inert') => {
    phase = p
    stopTimer()
    retry = null
  }

  function counting(t: number): { on: boolean; endAt: number } {
    const s = o.signals()
    const active = t < s.activeUntil
    return { on: s.onScreen && s.pageVisible && s.settled !== false && active, endAt: active ? t : s.activeUntil }
  }

  function send(final: boolean) {
    if (!session || inflight) {
      if (final) finalWanted = true
      return
    }
    const t = now()
    let payload = retry
    if (!payload) {
      const intervals = clock.take(t - origin, rules?.maxIntervals ?? 50)
      if (intervals.length === 0 && !final) return
      payload = { id: newId(), intervals, final }
    } else if (final) {
      // The retried report goes first, unchanged; the final one follows.
      finalWanted = true
    }
    retry = null
    inflight = true
    lastReport = t
    const id = session
    const call = payload.final ? o.api.end(id, payload.id, payload.intervals) : o.api.report(id, payload.id, payload.intervals)
    const sent = payload
    call.then(
      (state) => {
        inflight = false
        if (state === null) return finish('inert')
        o.onState?.(state)
        if (isTerminal(state) || sent.final) return finish('done')
        if (finalWanted) {
          finalWanted = false
          send(true)
        } else if (!disposed) schedule()
      },
      () => {
        inflight = false
        retry = sent
        if (sent.final || finalWanted || disposed) {
          finalAttempts++
          if (finalAttempts > FINAL_RETRIES) return finish('done')
        }
        schedule()
      },
    )
  }

  function begin() {
    phase = 'starting'
    startRequest ??= newId()
    o.api.start(o.postId, startRequest).then(
      (r) => {
        if (r === null) return finish('inert')
        if (!r.eligible) return finish('done')
        session = r.state.session
        rules = r.rules
        clock.minStretchMs = r.rules.minStretchMs
        o.onRules?.(r.rules)
        origin = now()
        lastReport = origin
        if (disposed) {
          // Left before the answer arrived: close it, nothing counted.
          phase = 'ending'
          send(true)
          return
        }
        phase = 'recording'
        tick()
      },
      () => {
        // Unavailable for now: try again later with the same request id (the server returns the same session).
        phase = 'idle'
        candidateSince = null
        if (!disposed) schedule()
      },
    )
  }

  function tick() {
    if (phase === 'done' || phase === 'inert') return
    const t = now()
    if (phase === 'idle') {
      if (disposed) return finish('done')
      const c = counting(t)
      if (!c.on) {
        candidateSince = null
        return
      }
      candidateSince ??= t
      if (t - candidateSince >= START_AFTER_MS) return begin()
      return schedule()
    }
    if (phase === 'recording') {
      const c = counting(t)
      // Counting again after a pause: the next report is a full period away.
      if (c.on && !clock.counting && !clock.pending) lastReport = t
      clock.set(c.on, t - origin, c.endAt - origin)
      if (rules && t - origin >= rules.maxSessionMs) {
        clock.set(false, rules.maxSessionMs, rules.maxSessionMs)
        phase = 'ending'
        return send(true)
      }
      // Every few seconds while counting, and at once when counting stops (hidden, scrolled away, inactive).
      if (retry || (clock.pending && (!c.on || t - lastReport >= (rules?.reportEveryMs ?? 5000)))) send(false)
      if (c.on || retry) schedule()
      return
    }
    if (phase === 'ending' && retry) send(true)
  }

  return {
    poke() {
      if (disposed) return
      tick()
      if (phase === 'idle' && candidateSince !== null) schedule()
    },
    dispose() {
      if (disposed) return
      disposed = true
      if (phase === 'recording') {
        const t = now()
        const c = counting(t)
        clock.set(false, t - origin, c.on ? t - origin : c.endAt - origin)
        phase = 'ending'
        send(true)
      } else if (phase === 'idle') {
        finish('done')
      }
      // 'starting': begin() closes the session when the answer arrives.
    },
    get phase() {
      return phase
    },
  }
}
