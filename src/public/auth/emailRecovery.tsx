import { useCallback, useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { buttonClass } from '../../components/ui'
import { CaptchaBox, useCaptcha } from '../../auth/captcha'
import { Field, Message } from './AuthUi'
import { recordFunnelEvent } from '../../app/registrationFunnel'
import { PENDING_SIGNUP_KEY } from '../../auth/storedSignUp'

/**
 * SP-ACT-001 Release 1 (R1.2 to R1.4): getting a new confirmation link.
 *
 * A sign-up waiting for confirmation is remembered on this device (the email
 * address only, seven days), so an expired link or an unconfirmed sign-in can
 * ask for a new link without typing again. IR-1 (Dec 11, 2026): the display
 * name is no longer kept, because a name field can hold a password by mistake;
 * an entry kept by an earlier version loses its name the next time this
 * browser opens any Splitpost page (src/auth/storedSignUp.ts, run at boot). Nothing here reveals whether an address
 * has an account: a resend always gets the same reply, and Supabase only
 * sends to an address that is actually waiting for confirmation.
 */
const PENDING_KEY = PENDING_SIGNUP_KEY
const RESENT_KEY = 'splitpost.confirmation-sent-at'
const PENDING_TTL_MS = 7 * 24 * 60 * 60 * 1000

/** The confirmation resend cooldown (founder decision D6), in seconds. */
export const RESEND_COOLDOWN_S = 60

export type PendingSignUp = { email: string }

export function rememberPendingSignUp(p: PendingSignUp): void {
  try {
    window.localStorage.setItem(PENDING_KEY, JSON.stringify({ email: p.email, at: Date.now() }))
  } catch {
    // Not stored: recovery then asks for the email again.
  }
}

export function pendingSignUp(): PendingSignUp | null {
  try {
    const raw = window.localStorage.getItem(PENDING_KEY)
    if (!raw) return null
    const v = JSON.parse(raw) as { email?: unknown; at?: unknown }
    if (typeof v.email !== 'string' || !v.email || typeof v.at !== 'number' || Date.now() - v.at > PENDING_TTL_MS) return null
    return { email: v.email }
  } catch {
    return null
  }
}

export function forgetPendingSignUp(): void {
  try {
    window.localStorage.removeItem(PENDING_KEY)
    window.localStorage.removeItem(RESENT_KEY)
  } catch {
    // Nothing to do.
  }
}

/** a•••@example.com: enough to recognise your own address on a shared screen. */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@')
  if (!local || !domain) return email
  return `${local[0]}•••@${domain}`
}

function lastSentAt(): number {
  try {
    const n = Number(window.localStorage.getItem(RESENT_KEY))
    return Number.isFinite(n) ? n : 0
  } catch {
    return 0
  }
}

/** Notes that a confirmation email was just requested, which starts the cooldown. */
export function noteConfirmationSent(at: number = Date.now()): void {
  try {
    window.localStorage.setItem(RESENT_KEY, String(at))
  } catch {
    // The cooldown then lasts for this page only.
  }
}

/** Seconds left before another link can be requested (0 when ready). Survives a reload. */
export function useResendCooldown(seconds: number = RESEND_COOLDOWN_S) {
  const left = useCallback(() => Math.max(0, Math.ceil((lastSentAt() + seconds * 1000 - Date.now()) / 1000)), [seconds])
  const [remaining, setRemaining] = useState(left)
  const cooling = remaining > 0
  useEffect(() => {
    if (!cooling) return
    const t = window.setInterval(() => {
      const r = left()
      setRemaining(r)
      if (r <= 0) window.clearInterval(t)
    }, 1000)
    return () => window.clearInterval(t)
  }, [left, cooling])
  const start = useCallback(() => {
    noteConfirmationSent()
    setRemaining(seconds)
  }, [seconds])
  return { remaining, start }
}

export const RESEND_DONE_MESSAGE = "If this address is waiting to be confirmed, a new link is on its way. It works once, for one hour."
export const RESEND_LIMITED_MESSAGE = 'Too many requests for now. Please wait a few minutes and try again.'

function confirmRedirect(): string {
  return `${window.location.origin}/auth/confirm`
}

/** Asks Supabase to send the sign-up confirmation again. Same reply whatever the address. */
export async function resendConfirmation(client: SupabaseClient, email: string, captchaToken?: string | null): Promise<'sent' | 'limited'> {
  try {
    const { error } = await client.auth.resend({
      type: 'signup',
      email: email.trim(),
      options: { emailRedirectTo: confirmRedirect(), ...(captchaToken ? { captchaToken } : {}) },
    })
    if (error && (error.status === 429 || error.code === 'over_email_send_rate_limit' || error.code === 'over_request_rate_limit')) return 'limited'
  } catch {
    // Same reply either way.
  }
  return 'sent'
}

function formatWait(s: number): string {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/**
 * "Send a new link" with the 60 second cooldown. With no email given (a new
 * device), it asks for the address first.
 */
export function ResendConfirmation({
  client,
  email: known,
  label = 'Send a new link',
  variant = 'primary',
  startCooling = false,
}: {
  client: SupabaseClient
  email?: string | null
  label?: string
  variant?: 'primary' | 'secondary'
  startCooling?: boolean
}) {
  const captcha = useCaptcha()
  const { remaining, start } = useResendCooldown()
  const [email, setEmail] = useState(known ?? '')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  useEffect(() => {
    if (startCooling && lastSentAt() === 0) start()
    // Once, on mount: the email was just sent by the step before.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  async function send() {
    if (busy || remaining > 0) return
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setNote({ tone: 'error', text: 'Enter your email address.' })
    if (captcha.enabled && !captcha.token) return setNote({ tone: 'error', text: 'Complete the security check, then try again.' })
    setBusy(true)
    setNote(null)
    const result = await resendConfirmation(client, email, captcha.token)
    setBusy(false)
    captcha.reset()
    if (result === 'limited') return setNote({ tone: 'error', text: RESEND_LIMITED_MESSAGE })
    // SP-ACT-001 R1.8: kept only while the founder's switch is on; never delays the reply.
    void recordFunnelEvent(client, 'resend_requested')
    start()
    setNote({ tone: 'success', text: RESEND_DONE_MESSAGE })
  }
  return (
    <div className="space-y-3" data-testid="resend-confirmation">
      {note && <Message tone={note.tone}>{note.text}</Message>}
      {!known && (
        <Field id="resend-email" label="Email address" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      )}
      <CaptchaBox captcha={captcha} />
      <button
        type="button"
        onClick={send}
        disabled={busy || remaining > 0}
        aria-disabled={busy || remaining > 0}
        className={`${buttonClass(variant, 'lg')} w-full`}
        data-testid="resend-button"
      >
        {busy ? 'Sending…' : remaining > 0 ? `${label} in ${formatWait(remaining)}` : label}
      </button>
    </div>
  )
}
