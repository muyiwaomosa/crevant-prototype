import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { buttonClass } from '../../components/ui'
import { useAuth } from '../../auth/AuthProvider'
import { safeNext } from '../../auth/safeNext'
import { forgetJoiningDestination, rememberJoiningDestination } from '../../auth/joiningDestination'
import { preloadMemberArea } from '../memberAreaChunk'
import { AuthCard, Field, Message, PasswordField, Spinner, Unavailable, chosenSignOutPending, noteChosenSignOut } from './AuthUi'
import { SplitpostLogo } from '../../logo/SplitpostLogo'
import { PUBLIC_SITE_URL, onMemberAppHost } from '../member-host'
import { JOIN_PATH } from '../waitlist/status'
import { ResendConfirmation } from './emailRecovery'
import { useInAuthV8Frame } from './authV8'

/**
 * Email and password sign-in for members. There is no open sign-up: the pilot
 * is invitation-only. "Have an invitation? Join Splitpost" goes to
 * registration, which needs an invitation or referral link (RegisterPage);
 * "Don't have an invitation? Join the waitlist" goes to the waitlist.
 * Every failed sign-in gets the same message, so the page never reveals
 * whether an email address has an account.
 */
export function SignInPage() {
  useEffect(() => preloadMemberArea(), [])
  const { status, client } = useAuth()
  // UX-39: once a chosen sign-out has landed here, later visits to /app pages come back after signing in.
  useEffect(() => {
    if (status === 'signed-out') noteChosenSignOut(false)
  }, [status])
  const navigate = useNavigate()
  const [params] = useSearchParams()
  // UX-39: arriving from Sign out, a short confirmation (until the form is used).
  const signedOut = (useLocation().state as { signedOut?: boolean } | null)?.signedOut === true
  const next = safeNext(params.get('next'))
  // A visitor sent here from a members-area page (a shared creator profile or post) may not have an account yet:
  // the page is kept on this device, so if they join here instead, first run ends on it (joiningDestination.ts).
  const rawNext = params.get('next')
  useEffect(() => {
    if (status === 'signed-out') rememberJoiningDestination(rawNext)
  }, [status, rawNext])
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // SP-ACT-001 R1.4: the right password for an address still waiting to be confirmed.
  const [unconfirmed, setUnconfirmed] = useState<string | null>(null)
  // v8.3: inside the v8 frame the promise is on its brand panel; the page is the card with the form and the disclosure.
  const v8 = useInAuthV8Frame()

  if (status === 'unavailable' || !client) return <Unavailable />
  // UX-39: just signed out here; the session's end is on its way, so wait for it rather than bounce back in.
  if (status === 'signed-in' && signedOut && chosenSignOutPending()) return <AuthCard title="Sign in"><Spinner label="Signing you out…" /></AuthCard>
  if (status === 'signed-in') return <Navigate to={next} replace />

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!client || busy) return
    if (!email.trim() || !password) {
      setError('Enter your email address and password.')
      return
    }
    setBusy(true)
    setError(null)
    setUnconfirmed(null)
    const { error: err } = await client.auth.signInWithPassword({ email: email.trim(), password })
    setBusy(false)
    if (!err) {
      // A member: nothing to keep for joining.
      forgetJoiningDestination()
      navigate(next, { replace: true })
      return
    }
    // Supabase says so only after checking the password, so this reveals nothing to someone without it.
    if (err.code === 'email_not_confirmed') setUnconfirmed(email.trim())
    else if (err.status === 429 || err.code === 'over_request_rate_limit') setError('Too many attempts. Please wait a few minutes and try again.')
    else setError("That email and password don't match an account. Check them and try again.")
  }

  const form =
    status === 'loading' ? (
      <Spinner label="Checking your sign-in…" />
    ) : (
      <form onSubmit={onSubmit} className="grid gap-[18px]" noValidate>
        {error ? <Message tone="error">{error}</Message> : !unconfirmed && signedOut && <Message tone="success">You've signed out. See you soon.</Message>}
        {unconfirmed && (
          <div className="space-y-3" data-testid="signin-unconfirmed">
            <Message tone="info">
              Confirm your email to finish joining. Open the link we sent to <strong className="font-semibold">{unconfirmed}</strong>, or get a new one.
            </Message>
            <ResendConfirmation client={client} email={unconfirmed} variant="secondary" />
          </div>
        )}
        <Field id="email" label="Email address" type="email" autoComplete="username" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <div className="grid gap-1.5">
          <PasswordField id="password" label="Password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          <p className="text-right text-meta">
            <Link to="/forgot-password" className="font-semibold text-brand-700 underline underline-offset-2" data-testid="signin-forgot">
              Forgot password?
            </Link>
          </p>
        </div>
        <button type="submit" disabled={busy} className={`${buttonClass('primary', 'lg')} w-full`}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        {/* Founder decisions (Dec 15): the way in for someone new, with the invitation requirement said up front.
            Join Splitpost goes to registration, which still needs an invitation or referral link (/register uses one
            opened earlier on this device, or explains that one is needed); without one, the waitlist. */}
        <div className="grid gap-1.5 text-center text-sm text-muted" data-testid="signin-new">
          <p>
            Have an invitation?{' '}
            <Link to="/register" className="font-semibold text-brand-700 underline underline-offset-2">
              Join Splitpost
            </Link>
          </p>
          <p>
            Don't have an invitation?{' '}
            {onMemberAppHost() ? (
              <a href={`${PUBLIC_SITE_URL}${JOIN_PATH}`} className="font-semibold text-brand-700 underline underline-offset-2">
                Join the waitlist
              </a>
            ) : (
              <Link to={JOIN_PATH} className="font-semibold text-brand-700 underline underline-offset-2">
                Join the waitlist
              </Link>
            )}
          </p>
        </div>
      </form>
    )

  if (v8)
    return (
      <AuthCard title="Sign in">
        <div className="grid gap-[18px]">
          {form}
          <p className="text-meta leading-[1.5] text-muted" data-testid="signin-disclosure">
            {PILOT_DISCLOSURE}
          </p>
        </div>
      </AuthCard>
    )

  // SP-PRODUCT-004 (founder decision Dec 15): Sign in sells the promise. The logo, "Don't just post. Get your split.",
  // what Splitpost is for, then the form and an accurate pilot disclosure. On a wide screen the promise sits on a
  // cobalt panel beside the form. The form, its checks and its messages are unchanged.
  return (
    <section aria-labelledby="auth-title" data-testid="auth-screen" data-variant="promise" className="lg:grid lg:min-h-dvh lg:grid-cols-[1.15fr_1fr]">
      <div className="mx-auto grid w-full max-w-[440px] content-start gap-4 px-[22px] pt-8 lg:max-w-none lg:content-between lg:bg-brand-600 lg:px-14 lg:py-12 lg:text-paper">
        <span className="flex items-center gap-2.5">
          <SplitpostLogo className="size-14 lg:size-12" />
          <span aria-hidden="true" className="hidden font-sp-display text-[30px] font-black leading-none tracking-[-0.02em] lg:inline">
            splitpost
          </span>
        </span>
        <div className="grid gap-3 lg:max-w-[34rem]">
          <p className="font-sp-display text-[38px] font-black leading-[1.02] tracking-[-0.02em] text-brand-600 lg:text-[60px] lg:text-paper" data-testid="signin-headline">
            <span className="block">Don't just post.</span>
            <span className="block lg:text-sp-accent">Get your split.</span>
          </p>
          <p className="text-base leading-[1.5] text-ink-700 lg:text-lg lg:text-paper/90">
            Create what you love. Connect with people who value it. Be rewarded for the connections you build.
          </p>
          <p className="hidden text-meta leading-[1.5] text-paper/80 lg:block" data-testid="signin-disclosure-wide">
            {PILOT_DISCLOSURE}
          </p>
        </div>
      </div>
      <div className="mx-auto grid w-full max-w-[440px] content-start gap-[18px] px-[22px] py-6 lg:content-center lg:py-12">
        <h1 id="auth-title" className="font-display text-[26px] font-extrabold leading-[1.1] tracking-[-0.01em] text-ink-900 max-lg:sr-only">
          Sign in
        </h1>
        {form}
        <p className="text-meta leading-[1.5] text-muted lg:hidden" data-testid="signin-disclosure">
          {PILOT_DISCLOSURE}
        </p>
      </div>
    </section>
  )
}

/** The pilot disclosure on Sign in: who it is for, how people join, and what simulated earnings are. */
export const PILOT_DISCLOSURE =
  "Splitpost is a controlled pilot for adults. Joining needs an invitation or a member's referral link. Simulated earnings are a calculation, not money."
