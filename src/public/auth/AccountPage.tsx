import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Card, PageHeader, buttonClass } from '../../components/ui'
import { useAuth } from '../../auth/AuthProvider'
import { AuthCard, Message, noteChosenSignOut } from './AuthUi'
import { leavePush } from '../../push'

/**
 * Account details and sign-out. Signed-in members only, at /app/account.
 * SP-UX-016: inside the members area's shell (`inShell`), with its
 * navigation and no marketing header or waitlist footer. Before the member
 * can use the app (no pilot access, setup not finished), the same page
 * stands alone, so sign-out is always within reach. `extra` (in the shell)
 * is the members area's replays of the tour and the welcome (SP-UX-001 UX-03).
 */
/** Where sign-out lands: the sign-in page, which then says so (UX-39). */
export type SignedOutState = { signedOut: true }

/**
 * Sign-out, shared by Your account and Settings (UX-39). `local` signs out
 * this browser only; `global` every device. `beforeLeave` runs once the
 * session is gone, before the redirect (the members area clears its caches
 * there). Then sign in, with a short confirmation.
 */
export function useSignOut(beforeLeave?: () => void) {
  const { client } = useAuth()
  const navigate = useNavigate()
  const [busy, setBusy] = useState<'local' | 'global' | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function signOut(scope: 'local' | 'global') {
    if (!client || busy) return
    setBusy(scope)
    setError(null)
    noteChosenSignOut()
    // Phone notifications stop here first (everywhere, when signing out everywhere): it needs the session.
    await leavePush((endpoint) => client.rpc('app_push_device_remove', { p_endpoint: endpoint }), scope === 'global')
    const { error: err } = await client.auth.signOut({ scope })
    setBusy(null)
    if (err && scope === 'global') {
      noteChosenSignOut(false)
      setError("We couldn't sign you out of your other devices. Please try again.")
      return
    }
    beforeLeave?.()
    navigate('/sign-in', { replace: true, state: { signedOut: true } satisfies SignedOutState })
  }
  return { signOut, busy, error }
}

export function AccountPage({ inShell = false, extra }: { inShell?: boolean; extra?: ReactNode } = {}) {
  const { session } = useAuth()
  const { signOut, busy, error } = useSignOut()

  const actions = (
    <div className="space-y-4" data-testid="account-actions">
      {error && <Message tone="error">{error}</Message>}
      <button type="button" onClick={() => signOut('local')} disabled={busy !== null} className={`${buttonClass('primary')} w-full`}>
        {busy === 'local' ? 'Signing out…' : 'Sign out'}
      </button>
      <div className="rounded-2xl bg-paper p-4 ring-1 ring-ink-100">
        <p className="text-sm leading-relaxed text-ink-600">
          Signed in somewhere you don't recognise, or on a shared computer? This signs you out everywhere, including here.
        </p>
        <button type="button" onClick={() => signOut('global')} disabled={busy !== null} className={`${buttonClass('secondary')} mt-3 w-full`}>
          {busy === 'global' ? 'Signing out everywhere…' : 'Sign out of all devices'}
        </button>
      </div>
      <p className="text-sm">
        <Link to="/app" className="font-semibold text-brand-700 underline underline-offset-2">
          Back to your home
        </Link>
        {' · '}
        <Link to="/forgot-password" className="font-semibold text-brand-700 underline underline-offset-2">
          Change password
        </Link>
      </p>
    </div>
  )

  if (inShell)
    return (
      <div data-testid="account-page">
        <PageHeader title="Your account" subtitle="Sign out here, or everywhere you're signed in." />
        <Card className="p-5 sm:p-6">
          <p className="mb-5 text-body leading-relaxed text-ink-600">
            Email address: <strong className="font-semibold text-ink-900">{session?.user.email}</strong>
          </p>
          {actions}
        </Card>
        {extra && (
          <section aria-labelledby="account-guides-title" className="mt-6">
            <h2 id="account-guides-title" className="mb-2 font-display text-title font-bold text-ink-900">
              Tour and welcome
            </h2>
            {extra}
          </section>
        )}
      </div>
    )

  return (
    <AuthCard title="Your account" intro={<p>Email address: <strong className="font-semibold text-ink-900">{session?.user.email}</strong></p>}>
      {actions}
    </AuthCard>
  )
}
