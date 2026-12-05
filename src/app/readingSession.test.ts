import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReadingApi, ReadingInterval, ReadingStart, ReadingState } from './api/reading'
import { FINAL_RETRIES, START_AFTER_MS, TICK_MS, createIntervalClock, createReadingSession, type ReadingSignals } from './readingSession'

const RULES = { maxSessionMs: 60000, reportEveryMs: 5000, visibleShare: 0.6, viewportShare: 0.6, interactionWindowMs: 30000, maxIntervals: 50, minStretchMs: 1500, scrollSettleShare: 0.25 }

function state(over: Partial<ReadingState> = {}): ReadingState {
  return { session: 's1', status: 'recording', qualified: false, visibleMs: 0, requiredMs: 6000, replayed: false, ...over }
}

type Call = { fn: 'start' | 'report' | 'end'; id: string; intervals?: ReadingInterval[]; at: number }

/** A fake server: records calls; answers with `answer` (or rejects when it throws). */
function fakeApi(answer: (c: Call) => ReadingStart | ReadingState | null | Error = (c) =>
  c.fn === 'start' ? { eligible: true, state: state(), format: 'text', rules: RULES } : state()) {
  const calls: Call[] = []
  const reply = async <T,>(c: Call) => {
    calls.push(c)
    const a = answer(c)
    if (a instanceof Error) throw a
    return a as T
  }
  const api: ReadingApi = {
    start: (_post, id) => reply<ReadingStart | null>({ fn: 'start', id, at: Date.now() }),
    report: (_s, id, intervals) => reply<ReadingState | null>({ fn: 'report', id, intervals, at: Date.now() }),
    end: (_s, id, intervals) => reply<ReadingState | null>({ fn: 'end', id, intervals, at: Date.now() }),
  }
  return { api, calls }
}

let ids = 0
const newId = () => `req-${++ids}`

function setup(answer?: Parameters<typeof fakeApi>[0]) {
  const { api, calls } = fakeApi(answer)
  const sig: ReadingSignals = { onScreen: false, pageVisible: true, activeUntil: Number.POSITIVE_INFINITY }
  const states: ReadingState[] = []
  const s = createReadingSession({ api, postId: 'p1', now: () => Date.now(), newId, signals: () => sig, onState: (x) => states.push(x) })
  return { s, sig, calls, states }
}

const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(0)
  ids = 0
})
afterEach(() => vi.useRealTimers())

describe('createIntervalClock', () => {
  it('records counting intervals, splits an open one when taken, and merges touching ones', () => {
    const c = createIntervalClock()
    c.set(true, 0)
    c.set(false, 1000)
    c.set(true, 1000)
    c.set(true, 1500)
    expect(c.take(2500)).toEqual([[0, 2500]])
    c.set(false, 4000)
    expect(c.take(9000)).toEqual([[2500, 4000]])
    expect(c.take(9000)).toEqual([])
  })
  it('closes at an earlier end (a lapsed activity window) and honours a maximum per report', () => {
    const c = createIntervalClock()
    c.set(true, 0)
    c.set(false, 10000, 3000)
    c.set(true, 5000)
    c.set(false, 6000)
    c.set(true, 7000)
    c.set(false, 8000)
    expect(c.take(9000, 2)).toEqual([[0, 3000], [5000, 6000]])
    expect(c.take(9000, 2)).toEqual([[7000, 8000]])
  })
  it('drops a stretch shorter than the minimum (a 1.2 s glimpse), and takes a long one only once it is long enough', () => {
    const c = createIntervalClock(1500)
    c.set(true, 0)
    c.set(false, 1200)
    expect(c.take(2000)).toEqual([])
    expect(c.pending).toBe(false)
    c.set(true, 3000)
    // Still a glimpse at 4 s: nothing taken yet, nothing lost.
    expect(c.take(4000)).toEqual([])
    expect(c.take(4500)).toEqual([[3000, 4500]])
    // The continuation of a long stretch is kept however short its last piece is.
    c.set(false, 4700)
    expect(c.take(9000)).toEqual([[4500, 4700]])
    // Exactly the minimum counts.
    c.set(true, 10000)
    c.set(false, 11500)
    expect(c.take(12000)).toEqual([[10000, 11500]])
  })
})

describe('createReadingSession', () => {
  it('never starts a session for a post scrolled past in under a second', async () => {
    const { s, sig, calls } = setup()
    sig.onScreen = true
    s.poke()
    await advance(START_AFTER_MS - 200)
    sig.onScreen = false
    s.poke()
    await advance(10000)
    expect(calls).toEqual([])
    s.dispose()
    expect(s.phase).toBe('done')
    expect(calls).toEqual([])
  })

  it('starts after a second on screen, reports visible time on the session timeline, and stops once qualified', async () => {
    let visible = 0
    const { s, sig, calls, states } = setup((c) => {
      if (c.fn === 'start') return { eligible: true, state: state(), format: 'text', rules: RULES }
      visible += (c.intervals ?? []).reduce((a, [x, y]) => a + y - x, 0)
      return state({ visibleMs: visible, status: visible >= 6000 ? 'qualified' : 'recording', qualified: visible >= 6000 })
    })
    sig.onScreen = true
    s.poke()
    await advance(START_AFTER_MS)
    expect(calls.map((c) => c.fn)).toEqual(['start'])
    expect(s.phase).toBe('recording')
    await advance(RULES.reportEveryMs)
    expect(calls[1]).toMatchObject({ fn: 'report', intervals: [[0, 5000]] })
    await advance(RULES.reportEveryMs)
    expect(calls[2]).toMatchObject({ fn: 'report', intervals: [[5000, 10000]] })
    expect(states.at(-1)?.status).toBe('qualified')
    expect(s.phase).toBe('done')
    await advance(30000)
    s.dispose()
    expect(calls).toHaveLength(3)
    // Every report has its own request id.
    expect(new Set(calls.map((c) => c.id)).size).toBe(3)
  })

  it('counts nothing while the page is hidden, and reports at once when it is hidden', async () => {
    const { s, sig, calls } = setup()
    sig.onScreen = true
    s.poke()
    await advance(START_AFTER_MS)
    await advance(2000)
    sig.pageVisible = false
    s.poke()
    await advance(0)
    expect(calls[1]).toMatchObject({ fn: 'report', intervals: [[0, 2000]] })
    await advance(20000)
    expect(calls).toHaveLength(2)
    sig.pageVisible = true
    s.poke()
    await advance(3000)
    s.dispose()
    await advance(0)
    expect(calls[2]).toMatchObject({ fn: 'end', intervals: [[22000, 25000]] })
    expect(s.phase).toBe('done')
  })

  it('stops counting when the member has been inactive for the interaction window, ending at the window', async () => {
    const { s, sig, calls } = setup()
    sig.onScreen = true
    sig.activeUntil = Date.now() + 4000
    s.poke()
    await advance(START_AFTER_MS)
    await advance(10000)
    expect(calls[1]).toMatchObject({ fn: 'report', intervals: [[0, 3000]] })
    expect(calls).toHaveLength(2)
  })

  it('does not depend on scrolling: a focused post on the post page counts with no further input', async () => {
    const { s, sig, calls } = setup()
    // The component reports focus or the post page as on screen; activity was the page opening.
    sig.onScreen = true
    sig.activeUntil = Date.now() + RULES.interactionWindowMs
    s.poke()
    await advance(START_AFTER_MS + 10000)
    expect(calls.filter((c) => c.fn === 'report').flatMap((c) => c.intervals)).toEqual([[0, 5000], [5000, 10000]])
  })

  it('retries a failed report with the same request id and the same intervals (replay safe)', async () => {
    let fail = true
    const { s, sig, calls } = setup((c) => {
      if (c.fn === 'start') return { eligible: true, state: state(), format: 'text', rules: RULES }
      if (fail) {
        fail = false
        return new Error('network')
      }
      return state()
    })
    sig.onScreen = true
    s.poke()
    await advance(START_AFTER_MS + RULES.reportEveryMs)
    await advance(TICK_MS)
    const reports = calls.filter((c) => c.fn === 'report')
    expect(reports).toHaveLength(2)
    expect(reports[1].id).toBe(reports[0].id)
    expect(reports[1].intervals).toEqual(reports[0].intervals)
    // The next report is new: a new id, the time since.
    await advance(RULES.reportEveryMs)
    const next = calls.filter((c) => c.fn === 'report')[2]
    expect(next.id).not.toBe(reports[0].id)
    expect(next.intervals?.[0][0]).toBe(5000)
    s.dispose()
  })

  it('retries a failed start with the same request id', async () => {
    let fail = true
    const { s, sig, calls } = setup((c) => {
      if (c.fn === 'start' && fail) {
        fail = false
        return new Error('network')
      }
      return c.fn === 'start' ? { eligible: true, state: state(), format: 'text', rules: RULES } : state()
    })
    sig.onScreen = true
    s.poke()
    await advance(START_AFTER_MS)
    await advance(TICK_MS + START_AFTER_MS)
    const starts = calls.filter((c) => c.fn === 'start')
    expect(starts).toHaveLength(2)
    expect(starts[1].id).toBe(starts[0].id)
    expect(s.phase).toBe('recording')
    s.dispose()
  })

  it('stays inert when the functions are missing or the switch is off (null)', async () => {
    const { s, sig, calls } = setup(() => null)
    sig.onScreen = true
    s.poke()
    await advance(START_AFTER_MS)
    expect(s.phase).toBe('inert')
    await advance(60000)
    s.poke()
    s.dispose()
    expect(calls).toHaveLength(1)
  })

  it('does nothing more for a post that is not eligible (own post, already qualified, rate limited)', async () => {
    const { s, sig, calls } = setup(() => ({ eligible: false, reason: 'own_post', qualified: false }))
    sig.onScreen = true
    s.poke()
    await advance(START_AFTER_MS)
    expect(s.phase).toBe('done')
    await advance(60000)
    expect(calls).toHaveLength(1)
  })

  it('stops after any terminal answer (artificial, expired, superseded)', async () => {
    const { s, sig, calls } = setup((c) => (c.fn === 'start' ? { eligible: true, state: state(), format: 'text', rules: RULES } : state({ status: 'superseded' })))
    sig.onScreen = true
    s.poke()
    await advance(START_AFTER_MS + RULES.reportEveryMs)
    expect(s.phase).toBe('done')
    await advance(60000)
    s.dispose()
    expect(calls).toHaveLength(2)
  })

  it('sends one final report when the post leaves, and retries it a bounded number of times', async () => {
    const { s, sig, calls } = setup((c) => (c.fn === 'start' ? { eligible: true, state: state(), format: 'text', rules: RULES } : c.fn === 'end' ? new Error('down') : state()))
    sig.onScreen = true
    s.poke()
    await advance(START_AFTER_MS + 2000)
    s.dispose()
    s.dispose()
    await advance(TICK_MS * 10)
    const ends = calls.filter((c) => c.fn === 'end')
    expect(ends).toHaveLength(FINAL_RETRIES + 1)
    expect(new Set(ends.map((c) => c.id)).size).toBe(1)
    expect(ends[0].intervals).toEqual([[0, 2000]])
    expect(s.phase).toBe('done')
  })

  it('closes a session whose start answer arrives after the post left, with nothing counted', async () => {
    let release: (v: ReadingStart) => void = () => undefined
    const { api, calls } = fakeApi()
    const slow: ReadingApi = { ...api, start: (_p, id) => new Promise<ReadingStart>((r) => { calls.push({ fn: 'start', id, at: Date.now() }); release = r }) }
    const sig: ReadingSignals = { onScreen: true, pageVisible: true, activeUntil: Number.POSITIVE_INFINITY }
    const s = createReadingSession({ api: slow, postId: 'p1', now: () => Date.now(), newId, signals: () => sig })
    s.poke()
    await advance(START_AFTER_MS)
    s.dispose()
    release({ eligible: true, state: state(), format: 'text', rules: RULES })
    await advance(0)
    expect(calls.map((c) => c.fn)).toEqual(['start', 'end'])
    expect(calls[1].intervals).toEqual([])
  })

  it('ends at the maximum session length', async () => {
    const short = { ...RULES, maxSessionMs: 8000, reportEveryMs: 60000 }
    const { s, sig, calls } = setup((c) => (c.fn === 'start' ? { eligible: true, state: state(), format: 'text', rules: short } : state()))
    sig.onScreen = true
    s.poke()
    await advance(START_AFTER_MS + 9000)
    expect(calls.map((c) => c.fn)).toEqual(['start', 'end'])
    expect(calls[1].intervals).toEqual([[0, 8000]])
    expect(s.phase).toBe('done')
  })

  it('never reports a 1.2 s glimpse (reading-v3 minimum stretch 1.5 s), and reports the next real stretch', async () => {
    const { s, sig, calls } = setup()
    sig.onScreen = true
    s.poke()
    await advance(START_AFTER_MS)
    expect(calls.map((c) => c.fn)).toEqual(['start'])
    await advance(1200)
    sig.onScreen = false
    s.poke()
    await advance(10000)
    expect(calls.map((c) => c.fn)).toEqual(['start'])
    sig.onScreen = true
    s.poke()
    await advance(2000)
    s.dispose()
    await advance(0)
    expect(calls.at(-1)).toMatchObject({ fn: 'end', intervals: [[11200, 13200]] })
  })

  it('counts nothing while the feed scrolls fast, and resumes once it settles', async () => {
    const { s, sig, calls } = setup()
    sig.onScreen = true
    sig.settled = false
    s.poke()
    await advance(10000)
    // Scrolling past never starts a session.
    expect(calls).toEqual([])
    sig.settled = true
    s.poke()
    await advance(START_AFTER_MS + 3000)
    sig.settled = false
    s.poke()
    await advance(5000)
    expect(calls.map((c) => c.fn)).toEqual(['start', 'report'])
    expect(calls[1].intervals).toEqual([[0, 3000]])
    sig.settled = true
    s.poke()
    await advance(2000)
    s.dispose()
    await advance(0)
    expect(calls.at(-1)).toMatchObject({ fn: 'end', intervals: [[8000, 10000]] })
  })

  it('never starts while the page is hidden (a background tab or a locked phone)', async () => {
    const { s, sig, calls } = setup()
    sig.onScreen = true
    sig.pageVisible = false
    s.poke()
    await advance(60000)
    s.poke()
    expect(calls).toEqual([])
    s.dispose()
    expect(calls).toEqual([])
  })
})
