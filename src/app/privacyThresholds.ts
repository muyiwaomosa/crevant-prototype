// Small-count suppression for what a creator sees about their audience.
//
// PROVISIONAL: the value below is not approved. The database holds the same
// value in ops.privacy_thresholds (follow_source_minimum, 20270115000000) and
// returns it with the audience read; the app uses that one where present. It follows the existing
// viewer suppression (app_my_audience_summary suppresses below 5 unique
// viewers, 20261231400000) until the founder approves a value.
//
// Follow sources (app_my_audience, follow_sources_28d) are per-channel counts
// of new follows. With no minimum, a creator with one new follower could tell
// which channel that person came through ("via Discover"). Any source counted
// below the minimum is folded into "other"; if "other" itself stays below the
// minimum it is not shown at all ("fewer than 5" is never broken down).
export const AUDIENCE_PRIVACY_CONFIG = Object.freeze({
  version: 'aud-priv-0.1',
  status: 'provisional' as const,
  /** The smallest per-source count a creator may see. */
  followSourceMinimum: 5,
})

/**
 * The minimum to apply: the database's value (ops.privacy_thresholds via
 * app_my_audience, 20270115000000) when it is a whole number from 1 to 100,
 * otherwise this file's. The database's row and this file start equal (5).
 */
export function followSourceMinimum(fromDatabase: unknown): number {
  return typeof fromDatabase === 'number' && Number.isInteger(fromDatabase) && fromDatabase >= 1 && fromDatabase <= 100
    ? fromDatabase
    : AUDIENCE_PRIVACY_CONFIG.followSourceMinimum
}

/** The bucket small sources are folded into. */
export const FOLDED_SOURCE = 'other'

/**
 * Follow source counts as a creator may see them: every count is at least
 * the minimum; smaller ones are folded into "other", which is dropped when it
 * is itself below the minimum. Never returns a count below the minimum.
 */
export function suppressFollowSources(
  sources: Record<string, number>,
  minimum: number = AUDIENCE_PRIVACY_CONFIG.followSourceMinimum,
): Record<string, number> {
  const min = Number.isFinite(minimum) && minimum >= 1 ? Math.ceil(minimum) : AUDIENCE_PRIVACY_CONFIG.followSourceMinimum
  const out: Record<string, number> = {}
  let folded = 0
  for (const [source, raw] of Object.entries(sources ?? {})) {
    const n = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0
    if (n === 0) continue
    if (source === FOLDED_SOURCE || n < min) folded += n
    else out[source] = n
  }
  if (folded >= min) out[FOLDED_SOURCE] = folded
  return out
}
