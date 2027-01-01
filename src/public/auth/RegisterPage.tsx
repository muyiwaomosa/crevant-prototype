import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { buttonClass } from '../../components/ui'
import { useAuth } from '../../auth/AuthProvider'
import { CAPTCHA_NEEDED, CaptchaBox, useCaptcha } from '../../auth/captcha'
import { preloadMemberArea } from '../memberAreaChunk'
import { AuthCard, Field, Message, PasswordField, Unavailable } from './AuthUi'
import { NAME_LOOKS_LIKE_PASSWORD, nameAndPasswordProblem } from '../../auth/credentialSafety'
import { MIN_PASSWORD_LENGTH, passwordProblem, weakPasswordMessage } from './SetPasswordPage'
import { REGISTRATION_CODE, forgetRegistrationCode, rememberRegistrationCode, storedRegistrationCode } from '../../app/registration'
import { MEMBER_APP_HOSTS } from '../../entry'
import { completePolicySet, type ApprovedPolicy } from '../policies/approved'
import { POLICIES_PUBLISHED } from '../policies/published'
import { ARCHIVED_POLICY_TEXTS, POLICY_RELOAD_MESSAGE, POLICY_UPDATED_MESSAGE, offerPolicies, offeredVersions, type PolicyOffer, type RequiredVersions } from '../policies/served'
import { requiredPolicyVersions } from '../policies/required'
import { requiredKey, usePolicyOffer } from '../policies/usePolicyOffer'
import { REGISTRATION_MESSAGES } from '../../app/registrationMessages'
import { recordFunnelEvent, type FunnelReason } from '../../app/registrationFunnel'
import { registrationLinkStatus, type LinkStatus } from './linkStatus'
import { ResendConfirmation, noteConfirmationSent, pendingSignUp, rememberPendingSignUp } from './emailRecovery'
import { rememberJoiningDestination, storedJoiningDestination } from '../../auth/joiningDestination'

/**
 * Controlled registration through an invitation or referral link
 * (foundation v2, 20261130000000; founder decision D2): /register/<code>.
 *
 * Only people with a valid link can create an account. The code and the 18+
 * confirmation travel with the sign-up, and Supabase Auth's account creation
 * hook (public.hook_before_user_created) refuses the account unless the link
 * is valid, registration is not paused or full, and external access is open.
 * After the email is confirmed, the members area claims membership through
 * the same link (public.app_claim_access), which checks everything again.
 *
 * Attribution is first touch: the first link this browser opened is kept for
 * seven days and used even if another link is opened later.
 *
 * On the production member app address the page stays closed until the
 * member documents are published (POLICIES_PUBLISHED in
 * src/public/policies/published.ts, changed only in a reviewed pull request;
 * docs/policies/PUBLISHING.md). Previews and local builds show the form for
 * testing; the database still decides who may register.
 *
 * Once published, the form links the four documents in docs/policies (Terms
 * of Use, Member Privacy Notice, Community Standards, Rewards Rules) with the
 * version each text states, and requires the member to accept them. The
 * versions accepted and the wording shown travel with the sign-up
 * (policies_accepted), and the database enforces and records them once the
 * founder requires those versions (20261229000000). Publishing needs all four
 * texts publishable (1.0 or later, not draft, no unfilled placeholder); with
 * any missing, registration stays closed.
 *
 * SP-ACT-001 R1.9 (20270120000000): the page asks which versions the database
 * requires and offers exactly those: the current text, or an earlier one kept
 * in the app when the requirement hasn't moved to the newly deployed text yet
 * (src/public/policies/served.ts). If this build doesn't carry a required
 * version, it asks the visitor to reload instead of offering a sign-up the
 * hook would refuse. The versions sent are always the ones shown when the
 * visitor chose Create account; if they change before or during the sign-up,
 * the new ones are shown, unaccepted, to be read and accepted again.
 */
export { POLICIES_PUBLISHED }

/** The acceptance wording shown at registration. A new wording needs a new version. */
export const POLICY_ACCEPTANCE_WORDING = 'policies-v1'

/** The four documents registration shows and requires, or null while they aren't published (today). */
export function registrationPolicies(published: boolean = POLICIES_PUBLISHED, policies: ApprovedPolicy[] | null = completePolicySet()): ApprovedPolicy[] | null {
  return published ? policies : null
}

/** How long the page waits for a link's status before showing the form anyway (the sign-up still checks). */
export const LINK_STATUS_WAIT_MS = 4000

/** Whether joining is open on this address: the documents are published, or this isn't the production address. */
export function registrationOpenHere(): boolean {
  return registrationPolicies() !== null || !onProductionHost()
}

/** What the sign-up records: the wording shown and the version of each document accepted. */
export function policyAcceptance(policies: ApprovedPolicy[]): Record<string, string> {
  return { wording: POLICY_ACCEPTANCE_WORDING, ...Object.fromEntries(policies.map((p) => [p.key, p.version])) }
}

/** Whether an offer shows exactly these documents at these versions. */
export function sameOffer(offer: PolicyOffer, shown: ApprovedPolicy[]): boolean {
  return offer.state === 'offer' && requiredKey(offeredVersions(offer.policies)) === requiredKey(offeredVersions(shown))
}

/** The hook refused the link itself (unknown, revoked, expired or used up), not the registration state. */
export function linkRefused(message: string | undefined): boolean {
  return (message ?? '').toLowerCase().includes('link is not valid')
}

/**
 * First-touch recovery (P1, Nov 29). The first code this browser opened is
 * kept for attribution, so a later link doesn't replace it. When the server
 * refuses that stored code as not valid, and the link in the address bar
 * carries a different code, that link's code is the one to use: it becomes
 * the remembered code and the sign-up is retried once with it. Only a refused
 * link triggers this; a paused, closed or full registration and the
 * per-link limit are shown as they are, and the server checks the new code
 * like any other.
 */
export function replacementCode(usedCode: string, linkCode: string | undefined, message: string | undefined): string | null {
  const c = (linkCode ?? '').trim().toLowerCase()
  if (!linkRefused(message) || !REGISTRATION_CODE.test(c) || c === usedCode) return null
  return c
}

export const REGISTER_SENT_MESSAGE =
  "Check your email. If this address can be used for Splitpost, we've sent a link to confirm it. The link works once and expires in one hour."

/** SP-ACT-001 R1.5: shown for every address, new or not, so the page reveals nothing. */
export const REGISTER_EXISTING_HINT =
  "Nothing there? Check spam or promotions. If this address already has an account, the email we sent will help you sign in or reset your password instead."

/** The display name asked at registration (D3): the profile's own rules still apply when it is saved. */
export function registrationNameProblem(raw: string): string | null {
  const d = raw.trim()
  if (!d) return 'Add the name people will see on your profile.'
  if ([...d].length > 50) return 'Names are at most 50 characters.'
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001F\u007F-\u009F]/.test(d)) return 'Remove any special control characters.'
  return null
}

/**
 * Supabase answers a sign-up for an address that already has a confirmed
 * account with a stand-in user that has no identities, and sends nothing.
 * The page still shows the same reply; the owner gets a password reset email
 * instead, so the email in their inbox helps them sign in.
 */
export function alreadyRegistered(data: unknown, err: { code?: string } | null): boolean {
  if (err?.code === 'user_already_exists') return true
  const identities = (data as { user?: { identities?: unknown[] } | null } | null)?.user?.identities
  return Array.isArray(identities) && identities.length === 0
}

/** Plain messages for the account creation hook's refusals (matched on the hook's wording). */
export function registrationProblem(message: string | undefined): string | null {
  const m = (message ?? '').toLowerCase()
  if (m.includes('paused')) return 'Registration is paused right now. Please try again later, or join the waitlist.'
  if (m.includes('not open to new members')) return "The Splitpost pilot isn't open to new members yet. Please check back soon."
  if (m.includes('is full')) return 'The pilot is full for now. Please try again later, or join the waitlist.'
  if (m.includes('used a lot today')) return 'This link has been used a lot today. Please try again tomorrow.'
  if (m.includes('not valid')) return "This invitation or referral link isn't valid. Ask the person who shared it for a new one."
  if (m.includes('permanent email')) return 'Please use a permanent email address.'
  if (m.includes('18 or older')) return 'Splitpost is for people who are at least 18 years old and have reached the age of majority where they live.'
  if (m.includes('terms and policies')) return 'Please accept the current Splitpost terms and policies. Reload this page to see the latest versions.'
  // IR-1: the account creation hook refuses a name that looks like a password (ops.name_looks_like_password).
  if (m.includes('looks like a password')) return NAME_LOOKS_LIKE_PASSWORD
  return null
}

/** The funnel reason code for a refused sign-up (R1.8): the same cases as registrationProblem and the Auth error codes. */
export function refusalReason(message: string | undefined, code: string | undefined, status: number | undefined): FunnelReason {
  const m = (message ?? '').toLowerCase()
  if (m.includes('paused')) return 'paused'
  if (m.includes('not open to new members')) return 'closed'
  if (m.includes('is full')) return 'full'
  if (m.includes('used a lot today')) return 'referrer_limit'
  if (m.includes('not valid')) return 'invalid'
  if (m.includes('permanent email') || code === 'email_address_invalid') return 'email_invalid'
  if (m.includes('18 or older')) return 'adult_required'
  if (m.includes('terms and policies')) return 'policies_required'
  if (status === 429 || code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit') return 'rate_limited'
  if (code === 'signup_disabled') return 'signup_disabled'
  if (code === 'weak_password') return 'weak_password'
  if (code === 'captcha_failed') return 'captcha_failed'
  return 'error'
}

/** A link status that stops registration before the password (R1.7), with the members area's wording. */
export function linkRefusal(status: LinkStatus | null): Exclude<LinkStatus, 'ok'> | null {
  return status && status !== 'ok' ? status : null
}

export function confirmRedirect(): string {
  return `${window.location.origin}/auth/confirm`
}

export function onProductionHost(): boolean {
  try {
    return MEMBER_APP_HOSTS.includes(window.location.hostname)
  } catch {
    return false
  }
}

export function RegisterPage({
  open = registrationOpenHere(),
  policies = registrationPolicies(),
  archived = ARCHIVED_POLICY_TEXTS,
}: { open?: boolean; policies?: ApprovedPolicy[] | null; archived?: Record<string, () => Promise<string>> } = {}) {
  useEffect(() => preloadMemberArea(), [])
  const { status, client } = useAuth()
  const { code: fromLink } = useParams()
  // Where joining started (?next=, a members-area page on this site only): kept on this device, so the confirmed
  // sign-up lands there after first run (ConfirmPage). Without one, any page kept earlier stays (sign in, a post).
  const [params] = useSearchParams()
  const [destination] = useState(() => rememberJoiningDestination(params.get('next')) ?? storedJoiningDestination())
  const captcha = useCaptcha()
  const [code, setCode] = useState<string | null>(() => storedRegistrationCode())
  const [email, setEmail] = useState(() => pendingSignUp()?.email ?? '')
  const [password, setPassword] = useState('')
  // IR-1: the name is never kept on this device, so it is never filled from storage either.
  const [displayName, setDisplayName] = useState('')
  const [adult, setAdult] = useState(false)
  const [accepted, setAccepted] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  // R1.7 (20270119000000): the link's coarse status, asked when it opens; null while unknown (or before the migration).
  const [linkStatus, setLinkStatus] = useState<LinkStatus | null>(null)
  // The code whose status has been answered (or given up on): until then the page says it is checking, so a full or
  // paused link is told before any password field is shown (R1.7), never after a flash of the form.
  const [checkedCode, setCheckedCode] = useState<string | null>(null)
  // R1.9 (20270120000000): the versions the database requires; undefined until read, 'unknown' if it can't be read.
  const [required, setRequired] = useState<RequiredVersions | null | 'unknown' | undefined>(undefined)
  const requiredRead = useRef<Promise<RequiredVersions | null | 'unknown'> | null>(null)
  const offer = usePolicyOffer(required === undefined ? undefined : required === 'unknown' ? null : required, policies, archived)
  // What the page shows: the offer, or the published texts while the requirement is being read (as before R1.9).
  const shown = !policies ? null : offer === undefined ? policies : offer.state === 'offer' ? offer.policies : null
  const reloadNeeded = !!policies && offer?.state === 'reload'

  useEffect(() => {
    if (!open || !client || !policies) return
    let live = true
    const read = requiredPolicyVersions(client)
    requiredRead.current = read
    void read.then((r) => live && setRequired(r))
    return () => {
      live = false
    }
    // Read once per page (and again after a refusal, below).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, client])

  useEffect(() => {
    if (fromLink) setCode(rememberRegistrationCode(fromLink) ?? (REGISTRATION_CODE.test(fromLink.toLowerCase()) ? fromLink.toLowerCase() : null))
  }, [fromLink])

  // R1.8: the link was opened (recorded only while the founder's switch is on).
  useEffect(() => {
    if (open && fromLink) void recordFunnelEvent(client, 'link_opened')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!open || !client || !code) return
    let live = true
    void (async () => {
      const s = await Promise.race([
        registrationLinkStatus(client, code),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), LINK_STATUS_WAIT_MS)),
      ])
      // First-touch recovery, as at sign-up: a stored code that isn't valid gives way to a valid link opened now.
      const linkCode = (fromLink ?? '').trim().toLowerCase()
      if (s === 'invalid' && REGISTRATION_CODE.test(linkCode) && linkCode !== code) {
        const other = await registrationLinkStatus(client, linkCode)
        if (!live) return
        if (other !== null && other !== 'invalid') {
          forgetRegistrationCode()
          rememberRegistrationCode(linkCode)
          setCode(linkCode)
          return
        }
      }
      if (!live) return
      setLinkStatus(s)
      setCheckedCode(code)
      const refusal = linkRefusal(s)
      if (refusal) void recordFunnelEvent(client, 'refused', refusal)
    })()
    return () => {
      live = false
    }
  }, [open, client, code, fromLink])

  if (status === 'unavailable' || !client) return <Unavailable />
  if (status === 'signed-in') return <Navigate to="/app" replace />
  if (!open) {
    return (
      <AuthCard
        title="Splitpost isn't open to new members yet"
        intro={
          <p>
            {code
              ? 'Your invitation is saved on this device, so this link will still work when joining opens. Nothing else is needed from you now.'
              : 'Joining through invitation and referral links opens with the pilot.'}
          </p>
        }
      >
        <div className="space-y-3 text-center text-sm" data-testid="register-closed">
          <p>
            Already have an account?{' '}
            <Link to="/sign-in" className="font-semibold text-brand-700 underline underline-offset-2">
              Sign in
            </Link>
          </p>
          <p>
            <a href="https://www.splitpost.ca/" className="font-semibold text-brand-700 underline underline-offset-2">
              Read about Splitpost
            </a>{' '}
            or see{' '}
            <a href="https://www.splitpost.ca/join" className="font-semibold text-brand-700 underline underline-offset-2">
              when the waitlist opens
            </a>
            .
          </p>
        </div>
      </AuthCard>
    )
  }
  if (code && checkedCode !== code && !sent) {
    return (
      <AuthCard title="Join Splitpost early access" intro={<p>You've been invited to a controlled pilot for adults.</p>}>
        <p role="status" className="text-center text-sm text-ink-700" data-testid="register-checking">
          Checking your link…
        </p>
      </AuthCard>
    )
  }
  const refusedEarly = linkRefusal(linkStatus)
  if (code && refusedEarly && !sent) {
    return (
      <AuthCard
        title={refusedEarly === 'invalid' ? "This link can't be used" : "You can't join just now"}
        intro={<p>Splitpost is a controlled pilot for adults. You can join through an invitation or a member's referral link.</p>}
      >
        <div className="space-y-4" data-testid="register-unavailable" data-status={refusedEarly}>
          <Message tone="info">{REGISTRATION_MESSAGES[refusedEarly]}</Message>
          <p className="text-center text-sm">
            Already have an account?{' '}
            <Link to="/sign-in" className="font-semibold text-brand-700 underline underline-offset-2">
              Sign in
            </Link>
          </p>
        </div>
      </AuthCard>
    )
  }
  if (!code) {
    return (
      <AuthCard title="You need an invitation link" intro={<p>Splitpost is a controlled pilot for adults. You can join through an invitation or a member's referral link.</p>}>
        <p className="text-center text-sm">
          Already have an account?{' '}
          <Link to="/sign-in" className="font-semibold text-brand-700 underline underline-offset-2">
            Sign in
          </Link>
        </p>
      </AuthCard>
    )
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!client || busy || !code) return
    // In the order of the fields (IR-1: name, email, password).
    const nameProblem = registrationNameProblem(displayName)
    if (nameProblem) return setError(nameProblem)
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setError('Enter your email address.')
    const problem = passwordProblem(password, password)
    if (problem) return setError(problem)
    // IR-1: checked here, on what the form holds when it is sent, so a value put in by autofill, a password
    // manager or a script is checked exactly like a typed one. A name holding the password is cleared from the
    // screen at once (it would otherwise sit there in plain text), and nothing is sent.
    const credential = nameAndPasswordProblem(displayName, password)
    if (credential) {
      if (credential.field === 'name') {
        setDisplayName('')
        document.getElementById('display-name')?.focus()
      } else document.getElementById('password')?.focus()
      return setError(credential.message)
    }
    if (!adult) return setError('Splitpost is for people who are at least 18 years old and have reached the age of majority where they live.')
    if (policies && !shown) return setError(POLICY_RELOAD_MESSAGE)
    if (policies && !accepted) return setError('Please read and accept the Splitpost terms and policies to continue.')
    if (captcha.enabled && !captcha.token) return setError(CAPTCHA_NEEDED)
    setBusy(true)
    setError(null)
    // R1.9: the versions shown must be the ones the database requires. While the requirement was still being read,
    // finish reading it; if it differs from what was shown, show the required versions instead, unaccepted.
    let accepting = shown
    if (policies && shown && offer === undefined) {
      const r = await (requiredRead.current ?? requiredPolicyVersions(client))
      const o = await offerPolicies(r === 'unknown' ? null : r, policies, archived)
      if (!sameOffer(o, shown)) {
        setRequired(r)
        setAccepted(false)
        setBusy(false)
        return setError(o.state === 'offer' ? POLICY_UPDATED_MESSAGE : POLICY_RELOAD_MESSAGE)
      }
      accepting = o.state === 'offer' ? o.policies : shown
    }
    void recordFunnelEvent(client, 'form_submitted')
    // R1.7: the link is checked again just before the sign-up (the hook checks again too). An invalid stored
    // code with a different link in the address bar goes on, so first-touch recovery below can use that link.
    const early = linkRefusal(await registrationLinkStatus(client, code))
    const linkCode = (fromLink ?? '').trim().toLowerCase()
    if (early && !(early === 'invalid' && REGISTRATION_CODE.test(linkCode) && linkCode !== code)) {
      setBusy(false)
      void recordFunnelEvent(client, 'refused', early)
      return setError(REGISTRATION_MESSAGES[early])
    }
    const signUpWith = (registrationCode: string) =>
      client.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: confirmRedirect(),
          data: {
            registration_code: registrationCode,
            adult_attested: true,
            display_name: displayName.trim(),
            ...(accepting ? { policies_accepted: policyAcceptance(accepting) } : {}),
          },
          ...(captcha.token ? { captchaToken: captcha.token } : {}),
        },
      })
    let { data, error: err } = await signUpWith(code)
    const replacement = err ? replacementCode(code, fromLink, err.message) : null
    if (replacement) {
      forgetRegistrationCode()
      rememberRegistrationCode(replacement)
      setCode(replacement)
      // A CAPTCHA token works once, so with CAPTCHA on the member submits again with the new code.
      if (!captcha.enabled) ({ data, error: err } = await signUpWith(replacement))
    }
    setBusy(false)
    captcha.reset()
    const done = async () => {
      rememberPendingSignUp({ email: email.trim() })
      noteConfirmationSent()
      // An existing account: the reset email is what helps its owner. Same screen either way.
      if (alreadyRegistered(data, err as { code?: string } | null) && !captcha.enabled) {
        try {
          await client.auth.resetPasswordForEmail(email.trim(), { redirectTo: confirmRedirect() })
        } catch {
          // Same reply either way.
        }
      }
      setSent(true)
    }
    if (!err) {
      void recordFunnelEvent(client, 'signup_sent')
      return done()
    }
    if (replacement && captcha.enabled) return setError('We updated your invitation to the link you opened. Complete the check and choose Create account again.')
    const errCode = (err as { code?: string }).code
    const refusal = registrationProblem(err.message)
    const reason = refusalReason(err.message, errCode, err.status)
    void recordFunnelEvent(client, 'refused', reason)
    // R1.9: refused for the documents, so the requirement changed since it was read. Read it again and show the
    // required versions, unaccepted; or, if this build doesn't carry them, ask for a reload.
    if (reason === 'policies_required' && policies && accepting) {
      const r = await requiredPolicyVersions(client)
      if (r && r !== 'unknown' && requiredKey(r) !== requiredKey(offeredVersions(accepting))) {
        const o = await offerPolicies(r, policies, archived)
        setRequired(r)
        setAccepted(false)
        return setError(o.state === 'offer' && !sameOffer(o, accepting) ? POLICY_UPDATED_MESSAGE : POLICY_RELOAD_MESSAGE)
      }
    }
    if (refusal) setError(refusal)
    else if (err.status === 429 || errCode === 'over_request_rate_limit' || errCode === 'over_email_send_rate_limit') setError('Too many attempts. Please wait a few minutes and try again.')
    else if (errCode === 'signup_disabled') setError("Registration isn't open yet. Please check back soon.")
    else if (errCode === 'weak_password') setError(weakPasswordMessage(err))
    else if (errCode === 'captcha_failed') setError("The security check didn't pass. Please try again.")
    else if (errCode === 'email_address_invalid') setError('Enter a valid email address.')
    // Anything else (including an address that already has an account) gets
    // the same reply as a success, so the page reveals nothing.
    else return done()
  }

  if (sent) {
    return (
      <AuthCard title="Check your email" intro={<p>One more step to join.</p>}>
        <div className="space-y-4" data-testid="register-sent">
          <p className="text-[15px] text-ink-800">
            We've sent a link to <strong className="font-semibold text-ink-900" data-testid="sent-to">{email.trim()}</strong>. Open it to finish joining. It works once, for one hour.
          </p>
          <ResendConfirmation client={client} email={email.trim()} label="Resend link" variant="secondary" startCooling />
          <button
            type="button"
            onClick={() => {
              setSent(false)
              setError(null)
            }}
            className={`${buttonClass('secondary', 'lg')} w-full`}
          >
            Use a different email
          </button>
          <Message tone="info">{REGISTER_EXISTING_HINT}</Message>
          <p className="text-center text-sm">
            Already confirmed?{' '}
            <Link to={destination ? `/sign-in?next=${encodeURIComponent(destination)}` : '/sign-in'} className="font-semibold text-brand-700 underline underline-offset-2">
              Sign in
            </Link>
          </p>
        </div>
      </AuthCard>
    )
  }

  return (
    <AuthCard
      title="Join Splitpost early access"
      intro={<p>You've been invited to a controlled pilot for adults. It takes under a minute; you'll confirm your email next.</p>}
    >
      <form onSubmit={onSubmit} className="grid gap-[18px]" noValidate data-testid="register-form">
        {error && <Message tone="error">{error}</Message>}
        {/* IR-1: the name comes first, so the field after the password is never a text field that autofill or a
            password manager could take for "confirm password". Each field says what it is (name and autocomplete). */}
        <Field
          id="display-name"
          name="name"
          label="Your name"
          hint="Shown on your profile. We'll suggest a username, and you can change both later."
          autoComplete="name"
          autoCapitalize="words"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          maxLength={50}
          required
        />
        <Field id="email" name="email" label="Email address" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <PasswordField id="password" label="Password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} hint={`At least ${MIN_PASSWORD_LENGTH} characters.`} required />
        <label className="flex items-start gap-3 text-sm text-ink-800">
          <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} className="mt-1 h-4 w-4" />
          <span>I confirm that I am at least 18 years old and have reached the age of majority where I live.</span>
        </label>
        {reloadNeeded ? (
          <div data-testid="policies-reload">
            <Message tone="info">{POLICY_RELOAD_MESSAGE}</Message>
          </div>
        ) : shown ? (
          <div className="space-y-2 text-sm text-ink-800" data-testid="policies">
            <p>Please read these before you join:</p>
            <ul className="list-disc space-y-1 pl-6">
              {shown.map((p) => (
                <li key={p.key}>
                  <a href={p.path} target="_blank" rel="noopener" className="font-semibold text-brand-700 underline underline-offset-2">
                    {p.title}
                  </a>{' '}
                  <span className="text-ink-600">(version {p.version})</span>
                </li>
              ))}
            </ul>
            <label className="flex items-start gap-3">
              <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-1 h-4 w-4" />
              <span>I have read and agree to the Terms of Service, the Community Standards and the Rewards Rules, and I have read the Member Privacy Notice.</span>
            </label>
          </div>
        ) : (
          <p className="rounded-xl bg-paper px-3 py-2 text-[12.5px] text-ink-700" data-testid="policies-pending">
            Preview: the pilot terms and member privacy notice are being reviewed and will be shown here before registration opens.
          </p>
        )}
        <CaptchaBox captcha={captcha} />
        <button type="submit" disabled={busy || reloadNeeded} className={`${buttonClass('primary', 'lg')} w-full`}>
          {busy ? 'Creating your account…' : 'Create account'}
        </button>
        <p className="text-center text-sm">
          Already have an account?{' '}
          <Link to="/sign-in" className="font-semibold text-brand-700 underline underline-offset-2">
            Sign in
          </Link>
        </p>
      </form>
    </AuthCard>
  )
}
