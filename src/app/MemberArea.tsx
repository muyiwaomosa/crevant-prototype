import clsx from 'clsx'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { CheckCircle2, Compass, Home, Plus, User } from 'lucide-react'
import { MySplitIcon } from '../components/MySplitIcon'
import { Wordmark } from '../components/Wordmark'
import { ToastProvider, buttonClass } from '../components/ui'
import { useAuth } from '../auth/AuthProvider'
import { AuthCard, Field, Message, Spinner } from '../public/auth/AuthUi'
import { AccountPage } from '../public/auth/AccountPage'
import { AppApiProvider, ProfileProvider, useAppApi, useMyProfile, useProfileGate } from './AppApiContext'
import { ViewTrackerProvider } from './ViewTracker'
import { usePageFocus } from './pageFocus'
import { displayNameProblem, messageFor, usernameProblem, type AppApi, type MyDetails, type RegistrationOutcome } from './api'
import { DetailsSetup, SETUP_STEPS, SetupProgress } from './profileDetails'
import { ModerationProvider } from './moderation'
import { FeedbackProvider, SendFeedbackLink } from './feedback'
import { MediaProvider } from './media'
import { VideoProvider } from './video'
import { AvatarProvider, PictureAvatar } from './avatars'
import { PostMetaProvider } from './content'
import { RecognitionProvider } from './recognition'
import { ProgressProvider } from './journey'
import { ConnectionProvider } from './connection'
import { WelcomeIntro, markWelcomeSeen, welcomeSeen } from './welcome'
import { TourProvider } from './tour'
import { OfficialProvider } from './officialContext'
import { PolicyGate } from './policyUpdate'
import { ContextRail, ContextRailProvider, DESK_COLUMNS, LEFT_RAIL_WIDTH, barItemClass, navIconClass, railItemClass } from './shell'

/**
 * The members area (/app): invited, signed-in members only (RequireAuth wraps
 * it). Until a member has chosen a username and display name, every page
 * shows the setup step instead. /app/account (SP-UX-001 UX-16) is in this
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
  if (status.kind === 'incomplete') {
    // SP-UX-001 UX-01: the welcome comes once per account, right before setup.
    return (
      <WelcomeFirst id={status.profile.id}>
        <SetupProfile onSaved={reload} />
      </WelcomeFirst>
    )
  }
  return (
    <ProfileProvider value={{ profile: status.profile, refresh: reload }}>
      {/* Terms section 14 (20261231200000): a required document version not yet accepted comes first. */}
      <PolicyGate>
      <OfficialProvider>
      <AvatarProvider>
      <PostMetaProvider>
        <FirstTimeSetup>
          <ModerationProvider>
            <FeedbackProvider>
              <MediaProvider>
                <VideoProvider>
                  <ViewTrackerProvider userId={status.profile.id}>
                    <ProgressProvider>
                      <ConnectionProvider>
                        <RecognitionProvider>
                          <TourProvider>
                            <MemberLayout />
                          </TourProvider>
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
      </OfficialProvider>
      </PolicyGate>
    </ProfileProvider>
  )
}

/**
 * The welcome, once per account (SP-UX-001 UX-01). The account's record
 * (app_my_milestones) decides; this device's record is the fallback where the
 * server has none yet (null before the migration, or unreachable). Finishing
 * or skipping records it straight away, before setup starts, on the account
 * and on this device, so an abandoned setup never shows it again, on any
 * device. A welcome seen on this device before the account had a record is
 * copied to the account rather than shown twice.
 */
export function WelcomeFirst({ id, children }: { id: string; children: ReactNode }) {
  const api = useAppApi()
  const [show, setShow] = useState<boolean | undefined>(undefined)
  useEffect(() => {
    let live = true
    const local = welcomeSeen(id)
    api.myMilestones().then(
      (m) => {
        if (!live) return
        if (m === null) return setShow(!local)
        if (!m.welcomeCompletedAt && local) void api.markMilestone('welcome_completed').catch(() => undefined)
        setShow(!m.welcomeCompletedAt && !local)
      },
      () => live && setShow(!local),
    )
    return () => {
      live = false
    }
  }, [api, id])
  if (show === undefined)
    return (
      <Frame>
        <Spinner label="Checking your profile…" />
      </Frame>
    )
  if (show)
    return (
      <WelcomeIntro
        onDone={() => {
          markWelcomeSeen(id)
          setShow(false)
          // Best effort: this device's record covers a failed write.
          void api.markMilestone('welcome_completed').catch(() => undefined)
        }}
      />
    )
  return <>{children}</>
}

/**
 * The rest of first-time setup (identity, interests, about you, people to
 * follow), shown once, after the name step. Everything in it is optional, and
 * it never blocks the app: on a database without profile details, or if the
 * details can't be loaded, the member goes straight in.
 */
function FirstTimeSetup({ children }: { children: ReactNode }) {
  const api = useAppApi()
  const [details, setDetails] = useState<MyDetails | null | undefined>(undefined)
  const [done, setDone] = useState(false)
  const onAccount = useOnAccountPage()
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
  if (details && !details.onboarded && !done && !onAccount) return <DetailsSetup initial={details} onDone={() => setDone(true)} />
  return <>{children}</>
}

/**
 * Signed in, but not an active pilot member (never granted, revoked or
 * expired). The database refuses every member function for this account, so
 * nothing else is loaded; this only explains it.
 */
export const REGISTRATION_MESSAGES: Record<RegistrationOutcome, string> = {
  link_required: "Your account hasn't been approved for the Splitpost pilot yet. You can join with an invitation or referral link, or join the waitlist.",
  not_confirmed: 'Confirm your email address first, using the link we sent you.',
  invalid: "The invitation or referral link you used isn't valid any more. Ask for a new link, or join the waitlist.",
  paused: 'Registration is paused right now. Please try again later, or join the waitlist.',
  closed: "The Splitpost pilot isn't open to new members yet. Please check back soon.",
  full: 'The pilot is full for now. Please try again later, or join the waitlist.',
  referrer_limit: 'This link has been used a lot today. Please try again tomorrow.',
  retry: "We couldn't set up your access just now. Please try again.",
}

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
    await client.auth.signOut({ scope: 'local' })
    navigate('/sign-in', { replace: true })
  }
  return (
    <main id="main" className="px-4 py-12 sm:py-16">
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
    <main id="main" className="px-4 py-12 sm:py-16">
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
  const { session } = useAuth()
  const passwordSet = (useLocation().state as { passwordSet?: boolean } | null)?.passwordSet
  return (
    <main id="main" className="px-4 py-12 sm:py-16">
      <AuthCard
        title="Set up your profile"
        intro={
          <p>
            Signed in as <strong className="font-semibold text-ink-900">{session?.user.email}</strong>.
          </p>
        }
      >
        <div className="space-y-5">
          <SetupProgress step={1} total={SETUP_STEPS.length} label={SETUP_STEPS[0]} />
          {passwordSet && <Message tone="success">Your password is saved.</Message>}
          <div role="status" className="flex items-start gap-3 rounded-2xl bg-brand-50 px-4 py-3 text-brand-800 ring-1 ring-brand-100">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">Your profile is ready</p>
              <p className="text-sm">Choose how people will see you. Next, a few optional questions help you find people to follow.</p>
            </div>
          </div>
          <ProfileForm onSaved={onSaved} submitLabel="Continue" />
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

/** Username and display name. Used for setup and for editing later. */
export function ProfileForm({
  onSaved,
  submitLabel,
  initial,
}: {
  onSaved: () => void | Promise<void>
  submitLabel: string
  initial?: { username: string; displayName: string }
}) {
  const api = useAppApi()
  const [username, setUsername] = useState(initial?.username ?? '')
  const [displayName, setDisplayName] = useState(initial?.displayName ?? '')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const u = username.trim().toLowerCase()
    const p = usernameProblem(u) ?? displayNameProblem(displayName)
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

const NAV = [
  { to: '/app', label: 'Home', icon: Home, end: true, tour: 'home' },
  { to: '/app/discover', label: 'Discover', icon: Compass, tour: 'discover' },
  { to: '/app/new', label: 'Create', icon: Plus, primary: true, tour: 'create' },
  { to: '/app/split', label: 'My Split', icon: MySplitIcon, tour: 'split' },
  { to: '/app/profile', label: 'Profile', icon: User, tour: 'profile' },
]

/**
 * The members area's shell, Cobalt Signature (SP-UX-001 6.2): the cobalt
 * header band with the logo; on phones the floating pill bar, the current
 * destination cobalt on a brand-50 capsule and Create in the centre; from
 * 900px a left rail with labels, the 600px content column and the right
 * context rail. The skip link comes first; then the band, the rail, the
 * page, the context rail and, on phones, the bar.
 */
function MemberLayout() {
  usePageFocus()
  const { profile } = useMyProfile()
  // Your account lives under Profile: Profile keeps its capsule there (without claiming to be the page).
  const underProfile = useOnAccountPage()
  const lit = (item: (typeof NAV)[number], isActive: boolean) => isActive || (item.to === '/app/profile' && underProfile)
  const [railSlot, setRailSlot] = useState<HTMLElement | null>(null)
  return (
    <ToastProvider>
      <ContextRailProvider value={railSlot}>
        <div className="min-h-dvh bg-paper" data-testid="member-shell">
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-ink-900 focus:shadow"
          >
            Skip to content
          </a>

          {/* The cobalt band: one of the five cobalt fills (6.2). */}
          <header data-testid="member-header" className="sticky top-0 z-40 bg-brand-600 pt-[env(safe-area-inset-top)] text-paper">
            <div className={clsx('flex h-14 items-center justify-between gap-3 px-4 desk:h-16', DESK_COLUMNS)}>
              <Link
                to="/app"
                aria-label="Splitpost home"
                className={clsx('-mx-1 inline-flex h-11 items-center rounded-xl px-1 focus-visible:outline-white desk:mx-0 desk:justify-self-end desk:px-3', LEFT_RAIL_WIDTH)}
              >
                <Wordmark size="sm" tone="ivory" />
              </Link>
              <div className="flex items-center gap-1 desk:hidden">
                <SendFeedbackLink variant="header" />
              </div>
            </div>
          </header>

          <div className={clsx('desk:min-h-[calc(100dvh-4rem)]', DESK_COLUMNS)}>
            <nav
              aria-label="Main"
              className={clsx(
                'hidden desk:sticky desk:top-16 desk:flex desk:h-[calc(100dvh-4rem)] desk:flex-col desk:gap-1 desk:justify-self-end desk:self-start desk:py-6',
                LEFT_RAIL_WIDTH,
              )}
            >
              {NAV.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  title={item.label}
                  data-tour={item.tour}
                  className={({ isActive }) =>
                    item.primary
                      ? clsx(
                          'my-2 flex h-12 items-center gap-3 rounded-full px-4 text-body font-semibold text-white shadow-card transition-colors duration-150 ease-out',
                          isActive ? 'bg-brand-700' : 'bg-brand-600 hover:bg-brand-500',
                        )
                      : railItemClass(lit(item, isActive))
                  }
                >
                  {({ isActive }) => (
                    <>
                      {item.to === '/app/profile' ? (
                        <PictureAvatar id={profile.id} name={profile.displayName} size={22} ring={lit(item, isActive) ? 'cobalt' : 'none'} className="[--avatar-gap:var(--color-brand-50)]" />
                      ) : (
                        <item.icon className={navIconClass} strokeWidth={isActive || item.primary ? 2.4 : 2} aria-hidden="true" />
                      )}
                      <span>{item.primary ? 'Create post' : item.label}</span>
                    </>
                  )}
                </NavLink>
              ))}
              <SendFeedbackLink variant="sidebar" />
              {/* UX-01 (Nov 27): account settings live under Profile, Settings; the pilot disclosure stays. */}
              <p className="mt-auto px-3 text-caption leading-snug text-ink-500">Splitpost pilot. Invitation-only, for adults 18 and older.</p>
            </nav>

            <main
              id="main"
              tabIndex={-1}
              className="mx-auto w-full max-w-[600px] px-4 pb-[calc(env(safe-area-inset-bottom)+112px)] pt-5 outline-none desk:mx-0 desk:px-0 desk:pb-12 desk:pt-6"
            >
              <Outlet />
            </main>

            <ContextRail slotRef={setRailSlot} />
          </div>

          {/* The floating pill bar (phones and tablets). */}
          <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 px-2.5 pb-[max(10px,env(safe-area-inset-bottom))] desk:hidden">
            <div className="mx-auto grid max-w-md grid-cols-5 gap-0.5 rounded-card bg-card p-1.5 shadow-nav ring-1 ring-hairline">
              {NAV.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  data-tour={item.tour}
                  aria-label={item.primary ? item.label : undefined}
                  className={({ isActive }) => barItemClass(lit(item, isActive) && !item.primary)}
                >
                  {({ isActive }) =>
                    item.primary ? (
                      <>
                        {/* Create, the centre action: the cobalt fill of a primary action. */}
                        <span className={clsx('grid h-7 w-11 place-items-center rounded-full text-white', isActive ? 'bg-brand-700' : 'bg-brand-600')}>
                          <item.icon className="size-5" strokeWidth={2.6} aria-hidden="true" />
                        </span>
                        <span className={isActive ? 'text-brand-600' : undefined}>{item.label}</span>
                      </>
                    ) : item.to === '/app/profile' ? (
                      <>
                        {/* Approved design: your own photo (or initials) for Profile, its ring cobalt when current. */}
                        <span className="grid h-7 place-items-center">
                          <PictureAvatar
                            id={profile.id}
                            name={profile.displayName}
                            size={24}
                            ring={lit(item, isActive) ? 'cobalt' : 'surface'}
                            className={lit(item, isActive) ? '[--avatar-gap:var(--color-brand-50)]' : undefined}
                          />
                        </span>
                        {item.label}
                      </>
                    ) : (
                      <>
                        <span className="grid h-7 place-items-center">
                          <item.icon className={navIconClass} strokeWidth={isActive ? 2.4 : 2} aria-hidden="true" />
                        </span>
                        {item.label}
                      </>
                    )
                  }
                </NavLink>
              ))}
            </div>
          </nav>
        </div>
      </ContextRailProvider>
    </ToastProvider>
  )
}
