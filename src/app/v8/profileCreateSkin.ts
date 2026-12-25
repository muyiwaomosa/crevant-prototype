import { resolvesDark, useDeviceDark, useThemeChoice } from '../theme'
import type { V8Skin } from '../v8Colour'

/**
 * v8 redesign (design_v3): the skin a screen draws in, from the app's own theme setting (Settings, Appearance: Light,
 * Dark or System), exactly as useDesignV2 sets data-theme on the root. Light is the default skin, Dark the alternative.
 */
export function useV8Skin(): V8Skin {
  return resolvesDark(useThemeChoice(), useDeviceDark()) ? 'dark' : 'light'
}

/** A stable small number for an id (the palette slot of a profile's cover fallback and ring). */
export function v8IndexFor(id: string): number {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0
  return Math.abs(h)
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/**
 * "Member since March 2026": the month and year of the join time the server gives (memberSince: an ISO timestamp, or a
 * "YYYY-MM" month). Null for anything it can't read, so the line is left out.
 */
export function memberSinceLabel(since: string | null | undefined): string | null {
  if (typeof since !== 'string') return null
  const m = /^(\d{4})-(\d{2})/.exec(since.trim())
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2])
  if (!Number.isInteger(year) || month < 1 || month > 12) return null
  return `Member since ${MONTHS[month - 1]} ${year}`
}
