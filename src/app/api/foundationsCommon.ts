// SP-MVP-EXT-001 stream A (foundations): what the taxonomy, focus and creator
// profile api modules share. No screen uses these yet.
import { AppApiError, isMissingFunction, toAppError } from '../api'

export type RpcError = { code?: string; message?: string; details?: string } | null

/** The codes these functions raise as their whole message (kept, so a screen can explain them later). */
const CODES = new Set([
  'focus_unavailable', 'invalid_focus', 'consent_required', 'rate_limited',
  'creator_profile_unavailable', 'invalid_creator_profile', 'description_invalid', 'description_claims_verification',
  // 20270108000000 (stream A2).
  'not_displayable', 'observed_summary_unavailable', 'invalid_request',
])

/** An error from one of these functions as an AppApiError; detail (e.g. the dimensions needing consent) when the server gave one. */
export function foundationsError(error: RpcError, fn: string, unavailable: string): AppApiError {
  if (isMissingFunction(error, fn)) return new AppApiError(unavailable)
  const msg = error?.message ?? ''
  if (CODES.has(msg)) {
    const e = new AppApiError(msg)
    if (error?.details) (e as AppApiError & { detail?: string }).detail = error.details
    return e
  }
  return toAppError(error)
}

export const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)
export const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
export const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
