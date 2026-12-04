// SP-MVP-EXT-001 stream C, LR-03 foundations: the member app's calls to the
// server-issued reading sessions (migration 20270106000000, switch
// reading_sessions, created off). Ahead of member Production: each call
// answers null when the function is missing (PGRST202) or the server refuses
// because the switch is off (not_available), so the reading tracker stays
// inert. Nothing here awards points; the server only records whether a view
// qualified, and that is never proof of attention or reading.
import type { SupabaseClient } from '@supabase/supabase-js'
import { isMissingFunction, toAppError } from '../api'

export type ReadingFormat = 'text' | 'photo'
export type ReadingStatus =
  | 'recording'
  | 'qualified'
  | 'already_qualified'
  | 'not_qualified'
  | 'expired'
  | 'artificial'
  | 'superseded'
  | 'rate_limited'
  | 'not_eligible'

/** What the server says about one session. */
export type ReadingState = {
  session: string
  status: ReadingStatus
  qualified: boolean
  visibleMs: number
  requiredMs: number
  replayed: boolean
}

/** The server's rules for the app, sent with a new session (illustrative until the founder approves values). */
export type ReadingRules = {
  maxSessionMs: number
  reportEveryMs: number
  visibleShare: number
  interactionWindowMs: number
  maxIntervals: number
}

export type ReadingStart =
  | { eligible: true; state: ReadingState; format: ReadingFormat; rules: ReadingRules }
  | { eligible: false; reason: string; qualified: boolean }

export type ReadingInterval = [number, number]

export interface ReadingApi {
  /** null: the functions are missing or the switch is off (stay inert). */
  start(postId: string, requestId: string): Promise<ReadingStart | null>
  report(session: string, requestId: string, intervals: ReadingInterval[]): Promise<ReadingState | null>
  end(session: string, requestId: string, intervals: ReadingInterval[]): Promise<ReadingState | null>
}

export const READING_RPCS = ['app_reading_session_start', 'app_reading_session_report', 'app_reading_session_end'] as const

const STATUSES: ReadonlySet<string> = new Set([
  'recording', 'qualified', 'already_qualified', 'not_qualified', 'expired', 'artificial', 'superseded', 'rate_limited', 'not_eligible',
])

const n = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)

export function toReadingState(raw: unknown): ReadingState | null {
  const r = (raw ?? null) as Record<string, unknown> | null
  if (!r || typeof r.session !== 'string') return null
  const status = (STATUSES.has(String(r.status)) ? r.status : 'not_eligible') as ReadingStatus
  return {
    session: r.session,
    status,
    qualified: r.qualified === true,
    visibleMs: n(r.visible_ms),
    requiredMs: n(r.required_ms),
    replayed: r.replayed === true,
  }
}

export function toReadingStart(raw: unknown): ReadingStart | null {
  const r = (raw ?? null) as Record<string, unknown> | null
  if (!r) return null
  if (r.eligible !== true) return { eligible: false, reason: String(r.reason ?? 'not_eligible'), qualified: r.qualified === true }
  const state = toReadingState(r)
  if (!state) return null
  return {
    eligible: true,
    state,
    format: r.format === 'photo' ? 'photo' : 'text',
    rules: {
      maxSessionMs: n(r.max_session_ms, 30 * 60 * 1000),
      reportEveryMs: Math.max(1000, n(r.report_every_ms, 5000)),
      visibleShare: Math.min(1, Math.max(0.01, n(r.visible_share, 0.5))),
      interactionWindowMs: Math.max(1000, n(r.interaction_window_ms, 30000)),
      maxIntervals: Math.max(1, n(r.max_intervals, 50)),
    },
  }
}

type Rpc = Pick<SupabaseClient, 'rpc'>
type PgError = { code?: string; message?: string; details?: string } | null

/** The switch is off on the server: the same answer as a missing function. */
const isOff = (error: PgError): boolean => !!error && error.message === 'not_available'

export function createReadingApi(client: Rpc): ReadingApi {
  // Each call names its function literally (scripts/check-rpc-compat.mjs checks them against member Production).
  function answer<T>(fn: (typeof READING_RPCS)[number], { data, error }: { data: unknown; error: PgError }, map: (raw: unknown) => T | null): T | null {
    if (error) {
      if (isMissingFunction(error, fn) || isOff(error)) return null
      throw toAppError(error)
    }
    return map(data)
  }
  return {
    async start(postId, requestId) {
      const r = await client.rpc('app_reading_session_start', { p_post: postId, p_request_id: requestId })
      return answer('app_reading_session_start', r, toReadingStart)
    },
    async report(session, requestId, intervals) {
      const r = await client.rpc('app_reading_session_report', { p_session: session, p_request_id: requestId, p_intervals: intervals })
      return answer('app_reading_session_report', r, toReadingState)
    },
    async end(session, requestId, intervals) {
      const r = await client.rpc('app_reading_session_end', { p_session: session, p_request_id: requestId, p_intervals: intervals })
      return answer('app_reading_session_end', r, toReadingState)
    },
  }
}
