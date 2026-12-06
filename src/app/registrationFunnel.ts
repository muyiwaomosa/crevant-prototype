import type { SupabaseClient } from '@supabase/supabase-js'
import { isMissingFunction } from './missingFunction'

/**
 * Registration funnel steps (SP-ACT-001 R1.8, 20270119000000), best effort.
 *
 * Each step is sent with a random session id for this browser tab and nothing
 * else: no account, email, address or device id. The database keeps it only
 * while the founder's registration_funnel switch is on (created off: the
 * privacy notice that discloses it isn't published yet); while off it stores
 * nothing and answers false, and this page then stops sending. A database
 * without the function (member Production before the migration) is the same.
 * A failure never affects registration.
 *
 * The id lives in sessionStorage (this tab only), is written there only once
 * the database said it records, and is cleared after the sign-up is
 * confirmed and after setup, so later visits are never linked.
 */
export type FunnelEvent =
  | 'link_opened'
  | 'form_submitted'
  | 'signup_sent'
  | 'resend_requested'
  | 'link_expired'
  | 'confirmed'
  | 'setup_completed'
  | 'refused'
export type FunnelReason =
  | 'invalid'
  | 'paused'
  | 'closed'
  | 'full'
  | 'referrer_limit'
  | 'adult_required'
  | 'policies_required'
  | 'email_invalid'
  | 'weak_password'
  | 'rate_limited'
  | 'captcha_failed'
  | 'signup_disabled'
  | 'expired'
  | 'error'

const KEY = 'splitpost.funnel'
const ID = /^[0-9a-f]{32}$/

/** False once the database said it isn't recording (or can't), for the rest of this page's life. */
let recording = true
/** The id for this tab when sessionStorage is unavailable, or before the database said it records. */
let memoryId: string | null = null

function newId(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function sessionId(): string {
  try {
    const stored = window.sessionStorage.getItem(KEY)
    if (stored && ID.test(stored)) return stored
  } catch {
    // Storage unavailable: this page keeps the id in memory.
  }
  memoryId ??= newId()
  return memoryId
}

function keep(id: string) {
  try {
    window.sessionStorage.setItem(KEY, id)
  } catch {
    // Not kept: the next page starts a new session.
  }
}

/** Sends one step; resolves when done, never rejects. */
export async function recordFunnelEvent(client: SupabaseClient | null | undefined, event: FunnelEvent, reason: FunnelReason | null = null): Promise<void> {
  if (!client || !recording) return
  const id = sessionId()
  try {
    const { data, error } = await client.rpc('app_record_funnel_event', { p_session: id, p_event: event, p_reason: reason })
    if (error) {
      if (isMissingFunction(error, 'app_record_funnel_event')) recording = false
      return
    }
    if (data === true) keep(id)
    else recording = false
  } catch {
    // Best effort.
  }
}

/** Forgets this tab's session id (after the sign-up is confirmed, and after setup). */
export function clearFunnelSession(): void {
  memoryId = null
  try {
    window.sessionStorage.removeItem(KEY)
  } catch {
    // Nothing to do.
  }
}

/** Tests only: start again as a fresh page. */
export function resetFunnelForTests(): void {
  recording = true
  clearFunnelSession()
}
