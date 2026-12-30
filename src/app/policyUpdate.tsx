import { leavePush } from '../push'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { buttonClass } from '../components/ui'
import { useAuth } from '../auth/AuthProvider'
import { AuthCard, Message, Spinner } from '../public/auth/AuthUi'
import { completePolicySet, type ApprovedPolicy } from '../public/policies/approved'
import { ARCHIVED_POLICY_TEXTS, POLICY_RELOAD_MESSAGE, POLICY_UPDATED_MESSAGE, offeredVersions } from '../public/policies/served'
import { requiredKey, usePolicyOffer } from '../public/policies/usePolicyOffer'
import { useAppApi } from './AppApiContext'
import { AppApiError, messageFor, type PolicyStatus } from './api'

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
export function PolicyGate({
  children,
  policies = completePolicySet(),
  archived = ARCHIVED_POLICY_TEXTS,
}: {
  children: ReactNode
  policies?: ApprovedPolicy[] | null
  archived?: Record<string, () => Promise<string>>
}) {
  const api = useAppApi()
  const [status, setStatus] = useState<PolicyStatus | null | undefined>(undefined)
  // Set when the required versions changed while the update was open, and the new ones are shown.
  const [notice, setNotice] = useState<string | null>(null)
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
  // SP-ACT-001 R1.9: each document at exactly the version required, the current text or an earlier one kept in the
  // app (served.ts); if this build doesn't carry a required version, nothing is offered and the member is asked to reload.
  const outstanding = !!status && status.outstanding.length > 0
  const offer = usePolicyOffer(outstanding ? (status?.required ?? null) : undefined, policies, archived)
  if (status === undefined || (outstanding && offer === undefined))
    return (
      <main id="main" className="px-4 py-16">
        <div className="mx-auto max-w-md">
          <Spinner label="Loading…" />
        </div>
      </main>
    )
  if (!status || status.outstanding.length === 0) return <>{children}</>
  const shown = offer?.state === 'offer' && status.required ? offer.policies : null
  return (
    <PolicyUpdate
      key={requiredKey(status.required)}
      status={status}
      shown={shown}
      notice={notice}
      onAccepted={setStatus}
      onChanged={(s) => {
        setNotice(POLICY_UPDATED_MESSAGE)
        setStatus(s)
      }}
    />
  )
}

function PolicyUpdate({
  status,
  shown,
  notice,
  onAccepted,
  onChanged,
}: {
  status: PolicyStatus
  /** The documents offered at exactly the required versions, or null when this build doesn't carry them. */
  shown: ApprovedPolicy[] | null
  notice: string | null
  onAccepted: (s: PolicyStatus) => void
  onChanged: (s: PolicyStatus) => void
}) {
  const api = useAppApi()
  const { client } = useAuth()
  const navigate = useNavigate()
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(notice)
  const docs = (shown ?? []).filter((p) => status.outstanding.includes(p.key))
  // Exactly the versions shown, which are exactly the ones required.
  const versions = shown ? offeredVersions(shown) : null
  const matches = !!versions
  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (busy || !versions) return
    if (!checked) return setError('Please confirm that you have read and agree to the updated documents.')
    setBusy(true)
    setError(null)
    try {
      onAccepted(await api.acceptCurrentPolicies(POLICY_REACCEPTANCE_WORDING, versions))
    } catch (err) {
      // The required versions changed while the page was open: show the new ones, unaccepted, to be read and accepted.
      if (err instanceof AppApiError && err.code === 'versions_changed') {
        const now = await api.myPolicyStatus().catch(() => null)
        if (now && now.outstanding.length === 0) return onAccepted(now)
        if (now && requiredKey(now.required) !== requiredKey(status.required)) return onChanged(now)
      }
      setError(messageFor(err))
      setBusy(false)
    }
  }
  async function signOut() {
    if (!client) return
    await leavePush((endpoint) => client.rpc('app_push_device_remove', { p_endpoint: endpoint }))
    await client.auth.signOut({ scope: 'local' })
    navigate('/sign-in', { replace: true })
  }
  return (
    <main id="main">
      <AuthCard
        title="Updated Splitpost policies"
        intro={<p>We've updated {docs.length === 1 ? 'a document' : 'documents'} you agreed to. Please read what changed and accept to continue using Splitpost.</p>}
      >
        <div className="space-y-5" data-testid="policy-update">
          {!matches && <Message tone="info">{POLICY_RELOAD_MESSAGE}</Message>}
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
                        <p className="mt-2 text-meta font-semibold text-ink-800">What changed</p>
                        <ul className="mt-1 list-disc space-y-1 pl-5 text-meta leading-relaxed text-ink-700">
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
          <p className="text-meta leading-relaxed text-ink-600">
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
