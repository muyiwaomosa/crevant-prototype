import clsx from 'clsx'
import { Fragment, useCallback, useEffect, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { CheckCircle2 } from 'lucide-react'
import { SplitpostLogo } from '../logo/SplitpostLogo'
import { BRAND } from '../brand'
import { ToastProvider, buttonClass } from '../components/ui'
import { useAuth } from '../auth/AuthProvider'
import { AuthCard, Field, Message, Spinner } from '../public/auth/AuthUi'
import { AccountPage } from '../public/auth/AccountPage'
import { AppApiProvider, ProfileProvider, useAppApi, useProfileGate } from './AppApiContext'
import { ViewTrackerProvider } from './ViewTracker'
import { AdTestVisit } from './v8/testAdCard'
import { VideoMeasurement } from './videoMeasure'
import { usePageFocus } from './pageFocus'
import { looksLikePassword } from '../auth/credentialSafety'
import { AppApiError, displayNameProblem, messageFor, usernameProblem, type AppApi, type FinishJoiningOutcome, type JoiningStatus, type MyDetails, type RegistrationOutcome } from './api'
import { SETUP_STEPS, SetupProgress } from './profileDetails'
import { preferencesFlowFor } from './preferencesModel'
import { FirstRunFlow, pendingFirstRunStage } from './firstRun'
import { WelcomeGate } from './welcomeScreens'
import { useFeaturesState } from './onboarding'
import { ModerationProvider } from './moderation'
import { FeedbackProvider } from './feedback'
import { MediaProvider, usePhotosEnabled } from './media'
import { VideoProvider, useVideoStatus } from './video'
import { PublishingIndicator, PublishingProvider } from './publishingStore'
import { PushMoments } from './v8/pushV8'
import { leavePush } from '../push'
import { AvatarProvider } from './avatars'
import { PostMetaProvider } from './content'
import { RecognitionProvider } from './recognition'
import { ProgressProvider } from './journey'
import { ConnectionProvider, prefersReducedMotion } from './connection'
import { LoyaltyReadingProvider } from './loyaltyReading'
import { TourProvider, TourSandboxProvider } from './tour'
import { EducationMoments, EducationProvider } from './education'
import { GuideMoments } from './guideV2'
import { OfficialProvider } from './officialContext'
import { SampleCreatorsProvider } from './sampleCreators'
import { PolicyGate } from './policyUpdate'
import { usePageRefreshKey } from './pageRefresh'
import { PullToRefresh } from './pullToRefresh'
import { REGISTRATION_MESSAGES } from './registrationMessages'
import { clearFunnelSession, recordFunnelEvent } from './registrationFunnel'
import { REGISTRATION_CODE, storedRegistrationCode } from './registration'
import { completePolicySet, type ApprovedPolicy } from '../public/policies/approved'
import { ARCHIVED_POLICY_TEXTS, POLICY_RELOAD_MESSAGE, POLICY_UPDATED_MESSAGE, offeredVersions } from '../public/policies/served'
import { requiredKey, usePolicyOffer } from '../public/policies/usePolicyOffer'
import { ContextRail, ContextRailProvider, DESK_GRID, NavIcons, RAIL_STICKY, TAB_RAIL, barItemClass, railItemClass, tabRailItemClass } from './shell'
import { HistoryTracker, ScrollRestoration, ShellBack, useUx13 } from './navigation'
import { useSignatureOn } from './mosaicGrid'
import { HeaderActions, HeaderPoints, SignatureHeaderEnd } from './ux13Layout'
import { RailCreatorsCard, RailInterestsCard } from './discover13'
import { ActivityBell, MessagesLink } from './activity'
import { useDesignV2, useDesignV2On, useDesignV3On } from './designV2'
import { TabBar, useCompactTitle } from './designV3'
import { HeaderLeadContext } from './headerLead'
import { MemberChromeProvider } from './memberChrome'
import { CreateSheet } from './quickPicks'

/**
 * The members area (/app): invited, signed-in members only (RequireAuth wraps
 * it). Until a member has chosen a username and display name, every page
 * shows the setup step instead.
 *
 * First run (SP-ACT-001 R1.10, with the founder-approved onboarding
 * correction): the confirmation link, the four welcome screens (welcome.tsx,
 * once), the name (prefilled from registration), what brings you to
 * Splitpost, your interests, what matters to you right now (optional) and,
 * for members who create and share, what they share (firstRun.tsx; the
 * questions other than name and interests need the 08 switches), then
 * Discover. No tour on the way: it stays under Help. The optional consents
 * are asked later, where they matter (progressive.tsx). /app/account (SP-UX-001 UX-16) is in this
 * area's shell once the member can use the app; before that (no pilot
 * access, setup not finished) it stands alone, so members can always reach
 * sign-out.
 */
export function MemberArea({ api }: { api?: AppApi } = {}) {
  return (
    <AppApiProvider api={api}>
      <Gate />
    </AppApiProvider>
  )
}

/** Whether this is the account page, which every signed-in member can reach. */
function useOnAccountPage() {
  return useLocation().pathname.replace(/\/+$/, '') === '/app/account'
}

function Gate() {
  const { status, reload } = useProfileGate()
  const onAccount = useOnAccountPage()
  if (status.kind === 'loading') {
    return (
      <Frame>
        <Spinner label="Checking your profile…" />
      </Frame>
    )
  }
  if (onAccount && status.kind !== 'ready')
    return (
      <main id="main">
        <AccountPage />
      </main>
    )
  if (status.kind === 'no_access' && status.access.status === 'attestation_required') return <ConfirmAdult onConfirmed={reload} />
  if (status.kind === 'no_access') {
    const s = status.access.status
    const r = status.access.registration
    // SP-ACT-001 R1.6: an account that never finished joining (no link, a link no longer valid, or documents
    // required since it signed up) finishes here, when the database offers it.
    if (s === 'none' && (r === 'link_required' || r === 'invalid' || r === 'policies_required')) return <FinishJoining registration={r} onJoined={reload} />
    return <NoPilotAccess status={s === 'attestation_required' ? 'none' : s} registration={status.access.registration} onRetry={reload} />
  }
  if (status.kind === 'access_error') {
    return (
      <Frame>
        <Message tone="error">We couldn't verify your access right now. Please try again.</Message>
      </Frame>
    )
  }
  if (status.kind === 'missing') {
    return (
      <Frame>
        <Message tone="info">Your profile isn't ready yet. It's created when your email is confirmed; refresh this page in a moment.</Message>
      </Frame>
    )
  }
  if (status.kind === 'error') {
    return (
      <Frame>
        <Message tone="error">We couldn't check your profile right now. Please refresh to try again.</Message>
      </Frame>
    )
  }
  // Onboarding correction: a new member sees the four welcome screens once, then the name step.
  if (status.kind === 'incomplete')
    return (
      <WelcomeGate memberId={status.profile.id}>
        <SetupProfile onSaved={reload} />
      </WelcomeGate>
    )
  return (
    <ProfileProvider value={{ profile: status.profile, refresh: reload }}>
      {/* SP-ACT-001 R2.8: notes real follows for the first-follow moment (outside the tour's sandbox, so tour follows never count). */}
      <EducationProvider>
      {/* SP-UX-001 UX-21: while the tour is open, nothing below writes to the server (tour.tsx). */}
      <TourSandboxProvider>
      {/* Terms section 14 (20261231200000): a required document version not yet accepted comes first. */}
      <PolicyGate>
      <OfficialProvider>
      {/* SP-ACT-001 R2.5: who the Splitpost-managed sample creators are, read once, for their badge. */}
      <SampleCreatorsProvider>
      <AvatarProvider>
      <PostMetaProvider>
        <FirstTimeSetup memberId={status.profile.id}>
          <ModerationProvider>
            <FeedbackProvider>
              <MediaProvider>
                <VideoProvider>
                  <ViewTrackerProvider userId={status.profile.id}>
                    <ProgressProvider>
                      <ConnectionProvider>
                        <RecognitionProvider>
                          {/* L1, L2: reading sessions and the loyalty award (inert while reading_sessions is off). */}
                          <LoyaltyReadingProvider>
                            <TourProvider>
                              <MemberLayout />
                            </TourProvider>
                          </LoyaltyReadingProvider>
                        </RecognitionProvider>
                      </ConnectionProvider>
                    </ProgressProvider>
                  </ViewTrackerProvider>
                </VideoProvider>
              </MediaProvider>
            </FeedbackProvider>
          </ModerationProvider>
        </FirstTimeSetup>
      </PostMetaProvider>
      </AvatarProvider>
      </SampleCreatorsProvider>
      </OfficialProvider>
      </PolicyGate>
      </TourSandboxProvider>
      </EducationProvider>
    </ProfileProvider>
  )
}

/** Home, where a member who signs in lands; first run moves on from here to Discover. */
const onHome = (path: string) => path.replace(/\/+$/, '') === '/app'

/**
 * SP-PRODUCT-007B (Porcelain): Home tapped again while Home is open returns to the top of the feed in place: no
 * navigation (no history entry, no reload, nothing fetched again, no duplicate posts, nothing awarded again), only the
 * window scrolled to the top, smoothly, or at once under reduced motion. Anything else (another page, Home with a query
 * or a hash, a modified click that opens a new tab) goes on as an ordinary link.
 */
export function useHomeRetap() {
  const { pathname, search, hash } = useLocation()
  return useCallback(
    (e: MouseEvent<HTMLAnchorElement>) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.altKey || e.ctrlKey || e.shiftKey) return
      if (!onHome(pathname) || search !== '' || hash !== '') return
      e.preventDefault()
      try {
        window.scrollTo({ top: 0, left: 0, behavior: prefersReducedMotion() ? 'instant' : 'smooth' })
      } catch {
        /* scrolling is a nicety */
      }
    },
    [pathname, search, hash],
  )
}

/**
 * The rest of first run (firstRun.tsx), shown once, after the name step,
 * then Discover, or the page
 * the member was going to when they joined (a shared post or profile: the
 * confirmation link opens it, src/auth/joiningDestination.ts). A member is new
 * while their details are not marked onboarded (saving interests, or Skip for
 * now, marks them); the optional steps after interests are remembered on this
 * device until finished. It never blocks the app: on a database without
 * profile details, or if the details can't be loaded, the member goes
 * straight in. The 08 switches (focus_areas, member_preferences) decide the
 * interest limit and whether the preference questions are asked.
 */
function FirstTimeSetup({ memberId, children }: { memberId: string; children: ReactNode }) {
  const api = useAppApi()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [details, setDetails] = useState<MyDetails | null | undefined>(undefined)
  const [done, setDone] = useState(false)
  const onAccount = useOnAccountPage()
  const features = useFeaturesState()
  useDesignV2(features)
  const flow = preferencesFlowFor(features, api.memberPreferences)
  useEffect(() => {
    let live = true
    api.myDetails().then(
      (d) => live && setDetails(d),
      () => live && setDetails(null),
    )
    return () => {
      live = false
    }
  }, [api])
  if (details === undefined) {
    return (
      <Frame>
        <Spinner label="Getting things ready…" />
      </Frame>
    )
  }
  if (details && (!details.onboarded || pendingFirstRunStage(memberId)) && !done && !onAccount) {
    if (features === undefined)
      return (
        <Frame>
          <Spinner label="Getting things ready…" />
        </Frame>
      )
    const steps = (
      <FirstRunFlow
        memberId={memberId}
        details={details}
        flow={flow}
        onFinished={() => {
          setDone(true)
          // The last step: Discover. A member who arrived on another page (a shared link) stays there.
          if (onHome(pathname)) navigate('/app/discover', { replace: true })
        }}
      />
    )
    // No welcome screens here: they come before the name step, so a saved name (on the server) means they were
    // passed, on whichever device. Only the steps after the name show, and only while the server says setup is
    // not done (details.onboarded) or an optional step after it is mid-way on this device.
    return steps
  }
  return <>{children}</>
}

/**
 * Signed in, but not an active pilot member (never granted, revoked or
 * expired). The database refuses every member function for this account, so
 * nothing else is loaded; this only explains it.
 */
export { REGISTRATION_MESSAGES }

export function NoPilotAccess({
  status,
  registration,
  onRetry,
}: {
  status: 'none' | 'revoked' | 'expired' | 'active'
  registration?: RegistrationOutcome
  onRetry?: () => Promise<void>
}) {
  const { session, client } = useAuth()
  const navigate = useNavigate()
  const [signingOut, setSigningOut] = useState(false)
  const [retrying, setRetrying] = useState(false)
  // Revoked and expired read the same, so the screen never says why access ended.
  const detail =
    status !== 'none'
      ? 'Your pilot access has ended.'
      : registration
        ? REGISTRATION_MESSAGES[registration]
        : "Your account hasn't been approved for the Splitpost pilot yet."
  const canRetry = status === 'none' && !!onRetry && !!registration && ['retry', 'paused', 'full', 'referrer_limit', 'closed'].includes(registration)
  async function retry() {
    if (!onRetry || retrying) return
    setRetrying(true)
    await onRetry()
    setRetrying(false)
  }
  async function signOut() {
    if (!client || signingOut) return
    setSigningOut(true)
    await leavePush((endpoint) => client.rpc('app_push_device_remove', { p_endpoint: endpoint }))
    await client.auth.signOut({ scope: 'local' })
    navigate('/sign-in', { replace: true })
  }
  return (
    <main id="main">
      <AuthCard
        title="Your pilot access isn't active"
        intro={
          <p>
            Signed in as <strong className="font-semibold text-ink-900">{session?.user.email}</strong>.
          </p>
        }
      >
        <div className="space-y-5" data-testid="no-pilot-access" data-status={status} data-registration={registration ?? ''}>
          <Message tone="info">{detail}</Message>
          {canRetry && (
            <button type="button" onClick={retry} disabled={retrying} className={`${buttonClass('secondary')} w-full`}>
              {retrying ? 'Checking…' : 'Try again'}
            </button>
          )}
          <button type="button" onClick={signOut} disabled={signingOut} className={`${buttonClass('primary')} w-full`}>
            {signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </AuthCard>
    </main>
  )
}

/** The wording a member agrees to when finishing joining (recorded with each acceptance; new wording needs a new version). */
export const JOINING_WORDING = 'joining-v1'

/** A registration code typed or pasted: the code itself, or the last part of a /register/<code> link. */
export function joiningCode(input: string): string | null {
  const t = input.trim().toLowerCase()
  if (!t) return null
  const m = /([0-9a-f]{16})\/?$/.exec(t)
  return m ? m[1] : t
}

const JOINING_REFUSALS: Partial<Record<FinishJoiningOutcome, string>> = {
  adult_required: 'Please confirm that you are at least 18 years old and have reached the age of majority where you live.',
  revoked: 'Your pilot access has ended.',
  expired: 'Your pilot access has ended.',
  // An empty code: the account has no link to join through yet.
  link_required: 'Enter the invitation or referral code from your link, or open the link again.',
}

/**
 * SP-ACT-001 R1.6 (20270119000000): a signed-in account with no membership
 * (it signed up without a link that still works, or documents became
 * required after it signed up) finishes joining here: a registration code,
 * the 18+ confirmation if it has none, and the current documents when the
 * founder requires them. The database records them as given now, keeps the
 * link's attribution and claims membership through the same claim as
 * registration (app_finish_joining calls app_claim_access); a refusal keeps
 * nothing. On a database without it this is the no-access screen, as before.
 */
export function FinishJoining({
  registration,
  onJoined,
  policies = completePolicySet(),
  archived = ARCHIVED_POLICY_TEXTS,
}: {
  registration: 'link_required' | 'invalid' | 'policies_required'
  onJoined: () => Promise<void>
  policies?: ApprovedPolicy[] | null
  archived?: Record<string, () => Promise<string>>
}) {
  const api = useAppApi()
  const { session, client } = useAuth()
  const navigate = useNavigate()
  const [joining, setJoining] = useState<JoiningStatus | null | undefined>(undefined)
  const [code, setCode] = useState(() => {
    const meta = session?.user.user_metadata?.registration_code
    const fromMeta = typeof meta === 'string' && REGISTRATION_CODE.test(meta.toLowerCase()) ? meta.toLowerCase() : null
    // A link that is no longer valid isn't offered again.
    return registration === 'invalid' ? (storedRegistrationCode() ?? '') : (fromMeta ?? storedRegistrationCode() ?? '')
  })
  const [adult, setAdult] = useState(false)
  const [accepted, setAccepted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    api.joiningStatus().then(
      (j) => live && setJoining(j),
      () => live && setJoining(null),
    )
    return () => {
      live = false
    }
  }, [api])
  // SP-ACT-001 R1.9: each document at exactly the version required, the current text or an earlier one kept in the
  // app (served.ts); if this build doesn't carry a required version, nothing is offered and the member is asked to reload.
  const required = joining && !joining.member ? joining.required : undefined
  const offer = usePolicyOffer(required, policies, archived)
  if (joining === undefined || (joining && !joining.member && offer === undefined))
    return (
      <Frame>
        <Spinner label="Checking your account…" />
      </Frame>
    )
  // Before the migration, or unreadable: the screen as it was (documents required read as "try again").
  if (!joining || joining.member)
    return <NoPilotAccess status="none" registration={registration === 'policies_required' ? 'retry' : registration} onRetry={onJoined} />
  const shown = required && offer?.state === 'offer' ? offer.policies : null
  // Exactly the versions shown, which are exactly the ones required.
  const versions = shown ? offeredVersions(shown) : null
  const matches = !required || !!versions
  const docs = shown ?? []
  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (busy || !joining || !matches) return
    const c = joiningCode(code)
    if (!c) return setError(JOINING_REFUSALS.link_required ?? null)
    if (!joining.adultAttested && !adult) return setError(JOINING_REFUSALS.adult_required ?? null)
    if (required && !accepted) return setError('Please confirm that you have read and agree to the documents.')
    setBusy(true)
    setError(null)
    try {
      const outcome = await api.finishJoining({ code: c, adult: true, policyWording: JOINING_WORDING, versions: required ? versions : null })
      if (outcome === 'active') {
        await onJoined()
        return
      }
      void recordFunnelEvent(client, 'refused', outcome === 'retry' || outcome === 'revoked' || outcome === 'expired' || outcome === 'link_required' || outcome === 'not_confirmed' ? 'error' : outcome)
      setError(JOINING_REFUSALS[outcome] ?? REGISTRATION_MESSAGES[outcome as RegistrationOutcome])
    } catch (err) {
      // versions_changed: the documents changed while this page was open. Show the new ones here, unaccepted.
      if (err instanceof AppApiError && err.code === 'versions_changed') {
        const now = await api.joiningStatus().catch(() => null)
        if (now && !now.member && requiredKey(now.required) !== requiredKey(required ?? null)) {
          setJoining(now)
          setAccepted(false)
          setError(POLICY_UPDATED_MESSAGE)
          setBusy(false)
          return
        }
      }
      setError(messageFor(err))
    }
    setBusy(false)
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
        title="Finish joining Splitpost"
        intro={
          <p>
            Signed in as <strong className="font-semibold text-ink-900">{session?.user.email}</strong>.
          </p>
        }
      >
        <div className="space-y-5" data-testid="finish-joining" data-registration={registration}>
          <Message tone="info">
            {registration === 'policies_required'
              ? REGISTRATION_MESSAGES.policies_required
              : 'Your account was created, but joining the pilot wasn\'t finished. Enter the code from your invitation or referral link to finish.'}
          </Message>
          {!matches ? (
            <Message tone="info">{POLICY_RELOAD_MESSAGE}</Message>
          ) : (
            <form onSubmit={onSubmit} className="space-y-4" noValidate>
              {error && <Message tone="error">{error}</Message>}
              <Field
                label="Invitation or referral code"
                id="registration-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                autoComplete="off"
                hint="The last part of your link, after /register/."
              />
              {!joining.adultAttested && (
                <label className="flex items-start gap-3 text-sm text-ink-800">
                  <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} className="mt-1 h-4 w-4" data-testid="finish-joining-adult" />
                  <span>I am at least 18 years old and have reached the age of majority where I live.</span>
                </label>
              )}
              {required && (
                <label className="flex items-start gap-3 text-sm text-ink-800">
                  <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-1 h-4 w-4" data-testid="finish-joining-accept" />
                  <span>
                    I have read and agree to the{' '}
                    {docs.map((d, i) => (
                      <span key={d.key}>
                        {i > 0 && (i === docs.length - 1 ? ' and ' : ', ')}
                        <a href={d.path} target="_blank" rel="noreferrer" className="font-semibold text-brand-700 underline underline-offset-2">
                          {d.title}
                        </a>
                      </span>
                    ))}
                    .
                  </span>
                </label>
              )}
              <button type="submit" disabled={busy} className={`${buttonClass('primary')} w-full`}>
                {busy ? 'Joining…' : 'Finish joining'}
              </button>
            </form>
          )}
          <button type="button" onClick={signOut} className={`${buttonClass('secondary')} w-full`}>
            Sign out
          </button>
        </div>
      </AuthCard>
    </main>
  )
}

/**
 * Active membership, but no 18+ confirmation yet (members granted before
 * 20261130000000, or invited by the founder). The database refuses every
 * member function until the member confirms; this records it.
 */
export function ConfirmAdult({ onConfirmed }: { onConfirmed: () => Promise<void> }) {
  const api = useAppApi()
  const { session } = useAuth()
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!checked) return setError('Please confirm that you are at least 18 years old and have reached the age of majority where you live.')
    setBusy(true)
    setError(null)
    try {
      await api.attestAdult()
      await onConfirmed()
    } catch (err) {
      setError(messageFor(err))
      setBusy(false)
    }
  }
  return (
    <main id="main">
      <AuthCard
        title="One quick check"
        intro={
          <p>
            Signed in as <strong className="font-semibold text-ink-900">{session?.user.email}</strong>. The Splitpost pilot is for adults only.
          </p>
        }
      >
        <form onSubmit={onSubmit} className="space-y-5" data-testid="confirm-adult" noValidate>
          {error && <Message tone="error">{error}</Message>}
          <label className="flex items-start gap-3 text-sm text-ink-800">
            <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-1 h-4 w-4" />
            <span>I confirm that I am at least 18 years old and have reached the age of majority where I live.</span>
          </label>
          <button type="submit" disabled={busy} className={`${buttonClass('primary')} w-full`}>
            {busy ? 'Saving…' : 'Continue'}
          </button>
        </form>
      </AuthCard>
    </main>
  )
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <main id="main" className="px-4 py-16">
      <div className="mx-auto max-w-md">{children}</div>
    </main>
  )
}

/** First visit: the profile exists (created on confirmation); the member chooses how they appear. */
export function SetupProfile({ onSaved }: { onSaved: () => Promise<void> }) {
  const { session, client } = useAuth()
  const navigate = useNavigate()
  // IR-1: the registration name stays in the account's metadata (and so in its session) only until the member saves
  // their profile here. Nothing is changed on an account before the member acts (founder, Dec 11: no automatic change
  // to existing accounts); a password-like registration name is simply never offered as a suggestion.
  const { pathname } = useLocation()
  const passwordSet = (useLocation().state as { passwordSet?: boolean } | null)?.passwordSet
  return (
    <main id="main">
      <AuthCard
        title="Set up your profile"
        intro={
          <p>
            Signed in as <strong className="font-semibold text-ink-900">{session?.user.email}</strong>.
          </p>
        }
      >
        <div className="space-y-5">
          {/* No total: how many steps follow depends on switches that can't be read before the profile exists. */}
          <SetupProgress step={1} label={SETUP_STEPS[0]} />
          {passwordSet && <Message tone="success">Your password is saved.</Message>}
          <div role="status" className="flex items-start gap-3 rounded-2xl bg-brand-50 px-4 py-3 text-brand-800 ring-1 ring-brand-100">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">Your profile is ready</p>
              <p className="text-sm">Choose how people will see you. Next, pick a few interests if you like, then {onHome(pathname) ? 'Discover' : 'on to the page you opened'}.</p>
            </div>
          </div>
          <ProfileForm
            onSaved={async () => {
              // SP-ACT-001 R1.8: the last registration step (kept only while the founder's switch is on), then this tab's id is forgotten.
              await recordFunnelEvent(client, 'setup_completed')
              clearFunnelSession()
              await forgetRegistrationName(client)
              // SP-ACT-001 R1.10: first run ends on Discover, so the optional interests step (if any) is shown there.
              if (onHome(pathname)) navigate('/app/discover', { replace: true })
              await onSaved()
            }}
            submitLabel="Continue"
            suggested={suggestedProfile(session?.user.user_metadata)}
          />
          <p className="text-sm">
            <Link to="/app/account" className="font-semibold text-brand-700 underline underline-offset-2">
              Your account
            </Link>
          </p>
        </div>
      </AuthCard>
    </main>
  )
}

/**
 * IR-1: removes the registration name from the signed-in account's own metadata (display_name set to null; the
 * other keys are kept). Best effort: the next visit tries again while it is still there.
 */
export async function forgetRegistrationName(client: { auth: { updateUser: (a: { data: Record<string, unknown> }) => Promise<unknown> } } | null | undefined): Promise<void> {
  try {
    await client?.auth.updateUser({ data: { display_name: null } })
  } catch {
    // Not now: tried again on the next visit.
  }
}

/**
 * SP-ACT-001 R1.6: the name given at registration (user metadata) fills the
 * first profile step, with a username suggested from it. Both stay editable;
 * a taken username is reported on save as before.
 *
 * IR-1 (Dec 11, 2026): a registration name that looks like a password fills
 * nothing and suggests nothing, whoever wrote the metadata (an account made
 * before the form's checks, or a direct API call): the member chooses both.
 */
export function suggestedProfile(meta: Record<string, unknown> | undefined | null): { username: string; displayName: string } | undefined {
  const raw = typeof meta?.display_name === 'string' ? meta.display_name.trim() : ''
  if (!raw || displayNameProblem(raw) || looksLikePassword(raw)) return undefined
  return { displayName: raw, username: suggestUsername(raw) }
}

export function suggestUsername(name: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 30)
    .replace(/_+$/g, '')
  if (base.length >= 3 && !usernameProblem(base)) return base
  return ''
}

const DISPLAY_NAME_PASSWORD_LIKE = 'That looks like a password, not a name. Choose the name people will see.'

/** Username and display name. Used for setup and for editing later. */
export function ProfileForm({
  onSaved,
  submitLabel,
  initial,
  suggested,
}: {
  onSaved: () => void | Promise<void>
  submitLabel: string
  initial?: { username: string; displayName: string }
  /** Prefill for a new profile; unlike `initial`, not treated as saved values. */
  suggested?: { username: string; displayName: string }
}) {
  const api = useAppApi()
  const [username, setUsername] = useState(initial?.username ?? suggested?.username ?? '')
  const [displayName, setDisplayName] = useState(initial?.displayName ?? suggested?.displayName ?? '')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const u = username.trim().toLowerCase()
    // IR-1: a new display name that looks like a password is refused here and by app_set_profile; an unchanged
    // one is left alone, so saving a username never fails over a name the member already had.
    const newPasswordLikeName = displayName.trim() !== (initial?.displayName ?? '').trim() && looksLikePassword(displayName)
    const p = usernameProblem(u) ?? displayNameProblem(displayName) ?? (newPasswordLikeName ? DISPLAY_NAME_PASSWORD_LIKE : null)
    setSaved(false)
    if (p) {
      setProblem(p)
      return
    }
    setBusy(true)
    setProblem(null)
    try {
      await api.saveProfile({ username: u, displayName })
      setSaved(true)
      await onSaved()
    } catch (err) {
      setProblem(messageFor(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Field
        label="Username"
        id="username"
        value={username}
        onChange={(e) => setUsername(e.target.value.toLowerCase())}
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={30}
        hint="3 to 30 lowercase letters, numbers or underscores. Shown as @username."
      />
      <Field
        label="Display name"
        id="display-name"
        value={displayName}
        onChange={(e) => setDisplayName(e.target.value)}
        autoComplete="name"
        maxLength={50}
        hint="The name people see on your posts. You can change both later."
      />
      {problem && <Message tone="error">{problem}</Message>}
      {saved && !problem && initial && <Message tone="success">Saved.</Message>}
      <button type="submit" disabled={busy} className={`${buttonClass('primary')} w-full`}>
        {busy ? 'Saving…' : submitLabel}
      </button>
    </form>
  )
}

/**
 * SP-PRODUCT-006A (Signature), extended by SP-PRODUCT-007 Cobalt (Dec 23, final): on phones every member page's content
 * opens as a white sheet with softly rounded upper corners over the cobalt header. A page that draws its own cobalt band
 * (Discover, Saved, Activity: data-sig-band) opens its own sheet under that band instead, so the shell's sheet and skirt
 * step aside there (CSS :has, no route list to keep in step).
 */
const SHEET_PAGE = 'max-tab:[&:not(:has([data-sig-band]))]:relative max-tab:[&:not(:has([data-sig-band]))]:-mt-[18px] max-tab:[&:not(:has([data-sig-band]))]:min-h-[60dvh] max-tab:[&:not(:has([data-sig-band]))]:rounded-t-[20px] max-tab:[&:not(:has([data-sig-band]))]:bg-surface-card'

const NAV = [
  { to: '/app', label: 'Home', icon: NavIcons.home, end: true, tour: 'home' },
  { to: '/app/discover', label: 'Discover', icon: NavIcons.discover, tour: 'discover' },
  { to: '/app/new', label: 'Create', icon: NavIcons.create, tour: 'create' },
  { to: '/app/split', label: 'My Split', icon: NavIcons.split, tour: 'split' },
  { to: '/app/profile', label: 'Profile', icon: NavIcons.profile, tour: 'profile' },
]

/** The header's two utilities (SP-UX-001 r2): the one Insights hub and Settings. */
const HEADER_TOOLS = [
  { to: '/app/insights', label: 'Insights', icon: NavIcons.insights, testId: 'header-insights', tour: 'insights' },
  { to: '/app/settings', label: 'Settings', icon: NavIcons.settings, testId: 'header-settings', tour: 'settings' },
]

/**
 * The members area's shell, Cobalt Signature, as the approved preview
 * (SP-UX-001 A2): the cobalt header band (logo and wordmark; Insights and
 * Settings on the right since r2, Create in the navigation); on phones the floating bar of five equal destinations; from 900px
 * the band across the full width over a 232px rail, the content (a 600px
 * column) and the 300px context rail. The skip link comes first; then the
 * band, the rail, the page, the context rail and, on phones, the bar.
 * Send feedback lives in Help & getting started (founder decision, Dec 1).
 */
function MemberLayout() {
  const refreshKey = usePageRefreshKey()
  usePageFocus()
  // Your account lives under Profile: Profile keeps its capsule there (without claiming to be the page).
  const underProfile = useOnAccountPage()
  const lit = (item: (typeof NAV)[number], isActive: boolean) => isActive || (item.to === '/app/profile' && underProfile)
  const [railSlot, setRailSlot] = useState<HTMLElement | null>(null)
  // SP-UX-002 v1.3 S3: each behind its switch (absent means off, and the shell is exactly as before).
  const ux = useUx13()
  // SP-PRODUCT-004 (design_v2 tablet concept): from 700px a narrow icon rail instead of the floating bar.
  const v2 = useDesignV2On()
  // Premium redesign, PR A (design_v3, on top of design_v2): the ivory header with the wordmark and quiet points, the
  // floating glass tab bar with the split + Create, no cobalt band or sheet. Off: exactly as before.
  const v3 = useDesignV3On()
  const compactTitle = useCompactTitle()
  // The Saved page picks its Signature band (with its own Back) from the same reading, so the shell's Back never shows
  // beside it while the switches are still loading.
  const signature = useSignatureOn()
  // SP-PRODUCT-006A (Signature): on phones the content starts as a rounded sheet overlapping the cobalt band.
  const { pathname } = useLocation()
  // design_v3: Home's header collapses to the badge and a compact "Today" once the large title has scrolled away.
  const atHome = onHome(pathname)
  const compact = v3 && atHome && compactTitle
  const sheet = v2 && !v3
  // SP-PRODUCT-006A: on phones a page's cobalt band puts its top row (title or Back) here, in the header's row.
  const [leadSlot, setLeadSlot] = useState<HTMLElement | null>(null)
  // SP-PRODUCT-007F (Porcelain Create: composer_v2, design_v2 and live_camera on): Create, Capture, Publish. A tap on
  // Create asks for the camera inside the tap, and Create opens on the full-screen camera (Photo first). Off: a link.
  const features = useFeaturesState()
  const photosOn = usePhotosEnabled()
  const videosOn = useVideoStatus()?.enabled === true
  const cameraCreate = features?.composerV2 === true && features?.designV2 === true && features?.liveCamera === true && (photosOn || videosOn)
  // SP-PRODUCT-007 refinements (founder amendment, Dec 23), Quick Picks: the tap opens the Create sheet (Library, Photo,
  // Video) where the member is. Nothing else happens until a tile is tapped: no camera, no prompt, no picker.
  const [createSheet, setCreateSheet] = useState(false)
  const onCreateTap = cameraCreate
    ? (e: MouseEvent) => {
        e.preventDefault()
        // Focus goes back to this tab when the sheet closes (Safari doesn't focus a tapped link by itself).
        ;(e.currentTarget as HTMLElement).focus({ preventScroll: true })
        setCreateSheet(true)
      }
    : undefined
  // SP-PRODUCT-007B: Home again, on Home, returns to the top in place (every renderer of the five destinations).
  const homeRetap = useHomeRetap()
  const navClick = (to: string) => (to === '/app' ? homeRetap : to === '/app/new' ? onCreateTap : undefined)
  return (
    <ToastProvider>
      <PublishingProvider>
      <ContextRailProvider value={railSlot}>
      <HeaderLeadContext.Provider value={v2 && !v3 ? leadSlot : null}>
      {/* SP-PRODUCT-007F: a full-screen layer (Create's camera and review) hides the header and navigation. */}
      <MemberChromeProvider>
      {(chromeHidden) => (
        <div
          className={clsx(
            'min-h-dvh bg-paper text-body leading-[1.5]',
            // SP-PRODUCT-006A: on phones a page's own band (data-sig-band) continues the header with no line between.
            v2 && 'max-tab:[&:has([data-sig-band])>header]:border-b-0',
          )}
          data-testid="member-shell"
          data-chrome={chromeHidden ? 'hidden' : undefined}
        >
          {/* SP-UX-002 v1.3 (ux13_navigation): where each entry was opened from, and each entry's scroll position. */}
          {ux.navigation && (
            <>
              <HistoryTracker />
              <ScrollRestoration />
            </>
          )}
          {!chromeHidden && <PullToRefresh />}
          <a
            href="#main"
            hidden={chromeHidden}
            className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-ink-900 focus:shadow"
          >
            Skip to content
          </a>

          {/* The header band: 14px 16px 10px, full width on every screen. SP-PRODUCT-007 Cobalt (design_v2, Dec 23, final):
              Splitpost brand blue with white type and icons, the official badge in a fine white ring (no wordmark), the
              Connection Points control beside it, then Activity, Insights and Settings. */}
          <header
            hidden={chromeHidden}
            data-testid="member-header"
            data-design={v3 ? 'v3' : v2 ? 'signature' : undefined}
            data-compact={v3 ? (compact ? 'true' : 'false') : undefined}
            className={clsx(
              'sticky top-0 z-40 pt-[env(safe-area-inset-top)] text-on-header',
              // design_v3: a solid ivory (dark: navy) surface, so nothing scrolling under it shows through; the hairline
              // appears once compact (designV3.css).
              v3 ? clsx('relative sp3-header', compact && 'is-compact') : 'border-b border-header-edge bg-surface-header',
              sheet && 'max-tab:border-b-0',
            )}
          >
            <div className={clsx('flex items-center justify-between', v3 ? 'min-h-[52px] gap-1 py-1 pl-4 pr-2 max-[359.98px]:pl-3' : v2 ? 'gap-2 px-4 pb-2 pt-2.5 max-[359.98px]:gap-1 max-[359.98px]:px-3' : 'gap-3 px-4 pb-2.5 pt-3.5')}>
              {v3 ? (
                // design_v3: one title at a time. Once Home's large "Today" has scrolled away, the badge stays and the
                // compact "Today" takes the wordmark's place beside it (the page keeps the heading; this is decorative).
                <div className="flex min-w-0 items-center gap-2" data-testid="header-lead-v3">
                  <Link to="/app" aria-label="Splitpost home" className="flex shrink-0 items-center gap-2 rounded-xl sp3-focus" data-testid="member-brand">
                    <SplitpostLogo className="size-[30px]" />
                    <span aria-hidden="true" className="sp3-wordmark" data-testid="member-wordmark">
                      {BRAND.wordmark}
                    </span>
                  </Link>
                  {atHome && (
                    <span aria-hidden="true" className="sp3-compact-title pointer-events-none min-w-0 truncate" data-testid="header-compact-title">
                      Today
                    </span>
                  )}
                </div>
              ) : v2 ? (
                // SP-PRODUCT-006A: the lead slot (a band page's title or Back, phones only), then the wordmark, which a
                // page title stands in for (the bar's Home is the way home there).
                <div className="group/lead flex min-w-0 items-center gap-1 has-[[data-replaces-brand]]:shrink-0">
                  <div ref={setLeadSlot} className="flex min-w-0 empty:hidden" data-testid="header-lead" />
                  <Link to="/app" aria-label="Splitpost home" className="flex shrink-0 items-center gap-2 rounded-xl focus-visible:outline-accent-edge group-has-[[data-replaces-brand]]/lead:hidden" data-testid="member-brand">
                    <SplitpostLogo className="size-[30px]" />
                    <span aria-hidden="true" className="font-display text-wordmark font-extrabold leading-[1.5] tracking-[-0.02em] text-paper">
                      {BRAND.wordmark}
                    </span>
                  </Link>
                </div>
              ) : (
                <Link to="/app" aria-label="Splitpost home" className="flex shrink-0 items-center gap-2 rounded-xl focus-visible:outline-white" data-testid="member-brand">
                  <SplitpostLogo className="size-[30px]" />
                  <span aria-hidden="true" className="font-display text-wordmark font-extrabold leading-[1.5] tracking-[-0.02em] text-paper">
                    {BRAND.wordmark}
                  </span>
                </Link>
              )}
              {v2 && !v3 && <HeaderPoints />}
              <div className="flex min-w-0 shrink-0 items-center gap-1.5" data-testid="header-end">
              {v3 && <HeaderPoints quiet />}
              {/* SP-UX-002 v1.3 (ux13_layout; FA-04): Insights, Help Shape Splitpost and Settings; Create is in the navigation. */}
              {v2 ? (
                <SignatureHeaderEnd quiet={v3} />
              ) : ux.layout ? (
                <HeaderActions />
              ) : (
              /* SP-UX-001 r2: two quiet utilities, Insights and Settings (Create lives in the navigation). */
              <div className="flex gap-0.5">
                {/* SP-PRODUCT-005F: conversations beside the bell (nothing unless activity_feed and conversations are on). */}
                <MessagesLink
                  className={({ isActive }) =>
                    clsx(
                      'grid size-10 place-items-center rounded-xl text-paper transition-colors duration-150 ease-out hover:bg-white/12 focus-visible:outline-white [&_svg]:size-5.5',
                      isActive && 'bg-white/15',
                    )
                  }
                />
                {/* SP-PRODUCT-003 v3.1 Package E: the Activity Centre's bell (nothing while activity_centre is off). */}
                <ActivityBell
                  className={({ isActive }) =>
                    clsx(
                      'grid size-10 place-items-center rounded-xl text-paper transition-colors duration-150 ease-out hover:bg-white/12 focus-visible:outline-white [&_svg]:size-5.5',
                      isActive && 'bg-white/15',
                    )
                  }
                />
                {HEADER_TOOLS.map((t) => (
                  <NavLink
                    key={t.to}
                    to={t.to}
                    aria-label={t.label}
                    title={t.label}
                    data-testid={t.testId}
                    data-tour={t.tour}
                    className={({ isActive }) =>
                      clsx(
                        'grid size-10 place-items-center rounded-xl text-paper transition-colors duration-150 ease-out hover:bg-white/12 focus-visible:outline-white [&_svg]:size-5.5',
                        isActive && 'bg-white/15',
                      )
                    }
                  >
                    <t.icon />
                  </NavLink>
                ))}
              </div>
              )}
              </div>
            </div>
          </header>
          {/* SP-PRODUCT-006A: the band continues 18px below the sticky header (phones), under the content's rounded top. */}
          {sheet && !chromeHidden && <div aria-hidden="true" className="h-[18px] bg-surface-header tab:hidden [:has([data-sig-band])>&]:hidden" data-testid="header-skirt" />}

          <div className={clsx(v2 && 'tab:grid tab:grid-cols-[88px_minmax(0,1fr)]', DESK_GRID)} data-testid="member-grid">
            {v2 && (
              <nav aria-label="Main" hidden={chromeHidden} className={TAB_RAIL} data-testid="tablet-rail">
                {NAV.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    title={item.label}
                    data-tour={item.tour}
                    onClick={navClick(item.to)}
                    className={({ isActive }) => tabRailItemClass(lit(item, isActive), item.to === '/app/new')}
                  >
                    <item.icon />
                    <span>{item.label}</span>
                  </NavLink>
                ))}
              </nav>
            )}
            {/* The left rail (.rail): 16px 12px, a hairline on the right, the five destinations 4px apart. */}
            <nav
              aria-label="Main"
              hidden={chromeHidden}
              className={`hidden ${RAIL_STICKY} desk:grid desk:content-start desk:gap-1 desk:self-start desk:overflow-y-auto desk:border-r desk:border-hairline desk:px-3 desk:py-4`}
            >
              {NAV.map((item) => (
                <NavLink key={item.to} to={item.to} end={item.end} title={item.label} data-tour={item.tour} onClick={navClick(item.to)} className={({ isActive }) => railItemClass(lit(item, isActive))}>
                  <item.icon />
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </nav>

            {/* The content (.app-body, .view-inner): 0 8px from 900px, a 600px column; room for the floating bar on phones. */}
            <main id="main" tabIndex={-1} className={clsx('min-w-0 pb-[calc(env(safe-area-inset-bottom)+100px)] outline-none desk:px-2 desk:pb-12', v2 && 'tab:pb-12')}>
              <div
                className={clsx('mx-auto w-full max-w-[600px] px-3 pt-3', sheet && SHEET_PAGE)}
                data-testid="member-column"
                data-sheet={sheet ? 'true' : undefined}
              >
                {/* Publishing refinement: a post still on its way after the member left Create. */}
                <PublishingIndicator />
                {/* Phone notifications (push_notifications): offered once a post is up; nothing while off. */}
                <PushMoments />
                <AdTestVisit />
                {/* Video measurement (video_measurement): how long videos play, in totals; nothing while off. */}
                <VideoMeasurement />
                {/* SP-UX-002 v1.3 (ux13_navigation): Back where a page has none (Settings, its pages, Insights). */}
                {/* SP-PRODUCT-006A: Saved's Back is on its own cobalt band. */}
                {ux.navigation && !(signature && pathname === '/app/saved') && <ShellBack />}
                {/* A new key starts the open page over with fresh data (pull to refresh; after accepting an update). */}
                <Fragment key={refreshKey}>
                  <Outlet />
                </Fragment>
                {/* SP-ACT-001 R2.8: the first follow and first points moments (non-modal, once per account). */}
                <EducationMoments />
                {/* SP-PRODUCT-005E (guide_v2): milestone celebrations, once each, in the polite toast. Nothing while off. */}
                <GuideMoments />
              </div>
            </main>

            {/* SP-UX-002 v1.3 (ux13_layout, AC-3.5-3; baseline d01): My Interests (while ux13_my_interests is on), then
                Creators to Discover, except on Discover and its See All pages. */}
            <ContextRail slotRef={setRailSlot} hidden={chromeHidden}>
              {ux.layout && (
                <>
                  <RailInterestsCard />
                  <RailCreatorsCard />
                </>
              )}
            </ContextRail>
          </div>

          {/* The floating bar (.nav): white, five equal columns, 10px from the edges, radius 22. design_v3: the floating
              glass tab bar with the split + Create (designV3.tsx). */}
          {v3 ? (
            <TabBar items={NAV} lit={lit} onClick={navClick} hidden={chromeHidden} />
          ) : (
          <nav
            aria-label="Main"
            hidden={chromeHidden}
            data-testid="member-bar"
            className={clsx('fixed inset-x-2.5 bottom-2.5 z-40 grid grid-cols-5 rounded-[22px] border border-hairline bg-card px-1.5 pb-[calc(10px+env(safe-area-inset-bottom))] pt-1.5 shadow-nav desk:hidden', v2 && 'tab:hidden')}
          >
            {NAV.map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end} data-tour={item.tour} onClick={navClick(item.to)} className={({ isActive }) => barItemClass(lit(item, isActive))}>
                <item.icon />
                <span>{item.label}</span>
              </NavLink>
            ))}
          </nav>
          )}
        </div>
      )}
      </MemberChromeProvider>
      <CreateSheet open={createSheet && cameraCreate} onClose={() => setCreateSheet(false)} photos={photosOn} videos={videosOn} camera={features?.liveCamera === true} text={features?.visualFirst !== true} />
      </HeaderLeadContext.Provider>
      </ContextRailProvider>
      </PublishingProvider>
    </ToastProvider>
  )
}
