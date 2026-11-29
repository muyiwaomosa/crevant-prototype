import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { buttonClass } from '../components/ui'
import { useAuth } from '../auth/AuthProvider'
import { AuthCard, Message, Spinner } from '../public/auth/AuthUi'
import { completePolicySet, type ApprovedPolicy } from '../public/policies/approved'
import { useAppApi } from './AppApiContext'
import { messageFor, type PolicyStatus } from './api'

/** The wording a member accepts here (recorded with each acceptance; new wording needs a new version). */
export const POLICY_REACCEPTANCE_WORDING = 'reaccept-v1'

/** The bullet points of a text's "What changed in version …" section, if it has one. */
export function whatChanged(text: string): string[] {
  const lines = text.split('\n')
  const start = lines.findIndex((l) => /^##\s+What changed/i.test(l))
  if (start < 0) return []
  const out: string[] = []
  for (const l of lines.slice(start + 1)) {
    if (/^##\s/.test(l)) break
    const m = /^\*\s+(.*)$/.exec(l.trim())
    if (m) out.push(m[1].replace(/\*\*/g, '').trim())
  }
  return out
}

/**
 * Terms of Service section 14 (20261231200000): when a required member
 * document has a version this member hasn't accepted, they accept it here
 * before anything else in the app. Nothing changes while nothing is
 * outstanding, on a database without the step, or if the status can't be
 * read (the app stays usable; the step comes back on the next visit).
 */
export function PolicyGate({ children, policies = completePolicySet() }: { children: ReactNode; policies?: ApprovedPolicy[] | null }) {
  const api = useAppApi()
  const [status, setStatus] = useState<PolicyStatus | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    api.myPolicyStatus().then(
      (s) => live && setStatus(s),
      () => live && setStatus(null),
    )
    return () => {
      live = false
    }
  }, [api])
  if (status === undefined)
    return (
      <main id="main" className="px-4 py-16">
        <div className="mx-auto max-w-md">
          <Spinner label="Loading…" />
        </div>
      </main>
    )
  if (!status || status.outstanding.length === 0) return <>{children}</>
  return <PolicyUpdate status={status} policies={policies} onAccepted={setStatus} />
}

function PolicyUpdate({ status, policies, onAccepted }: { status: PolicyStatus; policies: ApprovedPolicy[] | null; onAccepted: (s: PolicyStatus) => void }) {
  const api = useAppApi()
  const { client } = useAuth()
  const navigate = useNavigate()
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const docs = (policies ?? []).filter((p) => status.outstanding.includes(p.key))
  // The app can only ask for acceptance of the versions it publishes, and only when they are the ones required.
  const versions = policies ? Object.fromEntries(policies.map((p) => [p.key, p.version])) : null
  const matches = !!versions && !!status.required && Object.entries(status.required).every(([k, v]) => versions[k] === v)
  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (busy || !versions) return
    if (!checked) return setError('Please confirm that you have read and agree to the updated documents.')
    setBusy(true)
    setError(null)
    try {
      onAccepted(await api.acceptCurrentPolicies(POLICY_REACCEPTANCE_WORDING, versions))
    } catch (err) {
      setError(messageFor(err))
      setBusy(false)
    }
  }
  async function signOut() {
    if (!client) return
    await client.auth.signOut({ scope: 'local' })
    navigate('/sign-in', { replace: true })
  }
  return (
    <main id="main" className="px-4 py-12 sm:py-16">
      <AuthCard
        title="Updated Splitpost policies"
        intro={<p>We've updated {docs.length === 1 ? 'a document' : 'documents'} you agreed to. Please read what changed and accept to continue using Splitpost.</p>}
      >
        <div className="space-y-5" data-testid="policy-update">
          {!matches && (
            <Message tone="info">Splitpost's documents are being updated. Please reload this page in a few minutes.</Message>
          )}
          {matches && (
            <ul className="space-y-4">
              {docs.map((d) => {
                const changes = whatChanged(d.text)
                return (
                  <li key={d.key} data-testid={`policy-update-${d.key}`} className="rounded-2xl bg-paper p-4">
                    <a href={d.path} target="_blank" rel="noreferrer" className="font-semibold text-brand-700 underline underline-offset-2">
                      {d.title}, version {d.version}
                    </a>
                    {changes.length > 0 && (
                      <>
                        <p className="mt-2 text-[13px] font-semibold text-ink-800">What changed</p>
                        <ul className="mt-1 list-disc space-y-1 pl-5 text-[13.5px] leading-relaxed text-ink-700">
                          {changes.map((c) => (
                            <li key={c}>{c}</li>
                          ))}
                        </ul>
                      </>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          {matches && (
            <form onSubmit={onSubmit} className="space-y-4" noValidate>
              {error && <Message tone="error">{error}</Message>}
              <label className="flex items-start gap-3 text-sm text-ink-800">
                <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-1 h-4 w-4" />
                <span>I have read and agree to the updated {docs.map((d) => d.title).join(', ')}.</span>
              </label>
              <button type="submit" disabled={busy} className={`${buttonClass('primary')} w-full`}>
                {busy ? 'Saving…' : 'Accept and continue'}
              </button>
            </form>
          )}
          <p className="text-[13px] leading-relaxed text-ink-600">
            If you don't agree, you can{' '}
            <button type="button" onClick={signOut} className="font-semibold text-brand-700 underline underline-offset-2">
              sign out
            </button>
            , or delete your account from{' '}
            <Link to="/app/account" className="font-semibold text-brand-700 underline underline-offset-2">
              your account settings
            </Link>
            .
          </p>
        </div>
      </AuthCard>
    </main>
  )
}
