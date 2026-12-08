import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { buttonClass } from '../../components/ui'
import { useAuth } from '../../auth/AuthProvider'
import { AuthCard, Message, Unavailable } from './AuthUi'
import { clearFunnelSession, recordFunnelEvent } from '../../app/registrationFunnel'
import { ResendConfirmation, forgetPendingSignUp, maskEmail, pendingSignUp } from './emailRecovery'
import { takeJoiningDestination } from '../../auth/joiningDestination'

export type EmailLinkType = 'invite' | 'recovery' | 'email'
export type EmailLink = { tokenHash: string; type: EmailLinkType }

/**
 * Reads the one-time code from an invitation, reset or sign-up confirmation
 * email link (type 'email': the open beta's "confirm your email" message).
 *
 * The code travels in the fragment (the part after #), for example
 * /auth/confirm#token_hash=...&type=invite. Browsers never send the fragment
 * to the web server, so the code does not reach Vercel or its request logs,
 * and it is never included in a Referer header. A code in the query string
 * (?token_hash=) is deliberately ignored, so a misconfigured email template
 * fails safely instead of leaking codes to the server.
 */
export function readEmailLink(hash: string): EmailLink | null {
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash)
  const tokenHash = params.get('token_hash') ?? ''
  const type = params.get('type')
  if (!/^[A-Za-z0-9_-]{16,256}$/.test(tokenHash)) return null
  if (type !== 'invite' && type !== 'recovery' && type !== 'email') return null
  return { tokenHash, type }
}

/**
 * Landing page for invitation, password-reset and sign-up confirmation emails.
 *
 * Protection against email scanners: opening this page does nothing. The
 * one-time code is only sent to Supabase when a person presses Continue.
 * The code is removed from the address bar straight away, so it is not left
 * in this tab's back and forward history. (The browser's own history list can
 * still remember the original link; see docs/PHASE-1A.md.)
 */
export function ConfirmPage() {
  const { client, status } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  // Read once, before the address bar is cleaned.
  const [link] = useState<EmailLink | null>(() => readEmailLink(location.hash))
  const [state, setState] = useState<'ready' | 'verifying' | 'verified' | 'expired' | 'failed'>('ready')
  // A confirmed sign-up goes where joining started (a shared post, a creator profile), when this device kept it.
  const [destination, setDestination] = useState('/app')

  useEffect(() => {
    if (location.search || location.hash) navigate('/auth/confirm', { replace: true })
  }, [location.search, location.hash, navigate])

  // Move on only once the new sign-in is registered, so the next page never
  // sees a signed-out visitor. A confirmed sign-up already has its password,
  // so it goes straight to the members area, which claims membership. First run
  // (the name, the optional interests) is shown on that page, and ends there.
  useEffect(() => {
    if (state === 'verified' && status === 'signed-in' && link) {
      if (link.type === 'email') navigate(destination, { replace: true })
      else navigate('/auth/set-password', { replace: true, state: { reason: link.type } })
    }
  }, [state, status, link, navigate, destination])

  if (!client) return <Unavailable />

  if (!link) {
    return (
      <AuthCard
        title="Open the link from your email"
        intro={<p>This page works with the link in your Splitpost confirmation, invitation or password reset email. If the link has already been used, you can ask for a new one.</p>}
      >
        <div className="flex flex-col gap-3 min-[380px]:flex-row">
          <Link to="/forgot-password" className={buttonClass('primary')}>
            Get a new link
          </Link>
          <Link to="/sign-in" className={buttonClass('secondary')}>
            Sign in
          </Link>
        </div>
      </AuthCard>
    )
  }

  const isInvite = link.type === 'invite'
  const isSignUp = link.type === 'email'

  async function onContinue() {
    if (!client || !link || state === 'verifying' || state === 'verified') return
    setState('verifying')
    const { error } = await client.auth.verifyOtp({ token_hash: link.tokenHash, type: link.type })
    const expired = !!error && (error.code === 'otp_expired' || error.status === 403)
    // SP-ACT-001 R1.8, sign-up links only: confirmed (then this tab's funnel id is forgotten) or expired.
    // Best effort, kept only while the founder's switch is on, and never delays the next page.
    if (link.type === 'email' && (!error || expired)) {
      void recordFunnelEvent(client, error ? 'link_expired' : 'confirmed', error ? 'expired' : null).finally(() => {
        if (!error) clearFunnelSession()
      })
    }
    if (!error) {
      if (link.type === 'email') {
        forgetPendingSignUp()
        setDestination(takeJoiningDestination() ?? '/app')
      }
      setState('verified')
      return
    }
    setState(expired ? 'expired' : 'failed')
  }

  return (
    <AuthCard
      title={isSignUp ? 'Confirm your email' : isInvite ? 'Welcome to Splitpost' : 'Reset your password'}
      intro={
        // An expired or used link shows no Continue button (only how to get a new link), so the intro doesn't mention it.
        state === 'expired' ? undefined : (
        <p>
          {isSignUp
            ? 'Press Continue to confirm your email address and start using Splitpost.'
            : isInvite
              ? 'Press Continue to accept your invitation. Next, you will choose a password.'
              : 'Press Continue, then choose a new password.'}
        </p>
        )
      }
    >
      <div className="space-y-4">
        {state === 'expired' && isSignUp && <ExpiredSignUp />}
        {state === 'expired' && !isSignUp && (
          <Message tone="error">
            This link has expired or was already used. Links work once and last one hour.{' '}
            {isInvite ? (
              'Ask the person who invited you to send a new invitation.'
            ) : (
              <Link to="/forgot-password" className="font-semibold underline">Request a new reset link.</Link>
            )}
          </Message>
        )}
        {state === 'failed' && <Message tone="error">Something went wrong. Please try again in a moment.</Message>}
        {state !== 'expired' && (
          <button type="button" onClick={onContinue} disabled={state === 'verifying' || state === 'verified'} className={`${buttonClass('primary', 'lg')} w-full`}>
            {state === 'verifying' || state === 'verified' ? 'Checking your link…' : 'Continue'}
          </button>
        )}
      </div>
    </AuthCard>
  )
}

/**
 * SP-ACT-001 R1.3: an expired or used sign-up link recovers here, without
 * starting registration again. The invitation stays with the account created
 * at sign-up, so a new link keeps it. The address comes from this device when
 * it was used to register; otherwise the member types it.
 */
function ExpiredSignUp() {
  const { client } = useAuth()
  const [pending] = useState(() => pendingSignUp())
  if (!client) return null
  return (
    <div className="space-y-4" data-testid="expired-signup">
      <Message tone="info">
        This link has expired or was already used. Links work once and last one hour.{' '}
        {pending ? (
          <>
            We can send a new one to <strong className="font-semibold">{maskEmail(pending.email)}</strong>. Your invitation and details are kept.
          </>
        ) : (
          'Enter the email you joined with and we\'ll send a new one. Your invitation and details are kept.'
        )}
      </Message>
      <ResendConfirmation client={client} email={pending?.email ?? null} />
      <div className="flex flex-col gap-3 text-center text-sm">
        <p>
          Already confirmed on another device?{' '}
          <Link to="/sign-in" className="font-semibold text-brand-700 underline underline-offset-2">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  )
}
