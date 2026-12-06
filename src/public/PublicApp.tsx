import { lazy, Suspense, useState } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom'
import { ExternalLink } from 'lucide-react'
import { PUBLIC_SITE_URL } from './member-host'
import { AuthProvider } from '../auth/AuthProvider'
import { PublicLayout } from './PublicLayout'
import { MemberHostLayout } from './MemberHostLayout'
import { onMemberAppHost } from './member-host'
import { MemberLinksContext } from './member-links'
import { AccountNavLink } from './auth/AccountNavLink'
import { LandingPage } from './LandingPage'
import { RequestInvitePage } from './RequestInvitePage'
import { JoinPage } from './JoinPage'
import { VerifyEmailPage } from './waitlist/VerifyEmailPage'
import { PublicNotFound } from './PublicNotFound'
import { PrivacyPage } from './PrivacyPage'
import { PilotAccessPage } from './PilotAccessPage'
import { PolicyPage, PolicyVersionPage } from './policies/PolicyPage'
import type { ApprovedPolicy } from './policies/approved'
import { SignInPage } from './auth/SignInPage'
import { PublicPostPage } from './PublicPostPage'
import { RegisterPage, registrationPolicies } from './auth/RegisterPage'
import { ForgotPasswordPage } from './auth/ForgotPasswordPage'
import { ConfirmPage } from './auth/ConfirmPage'
import { SetPasswordPage } from './auth/SetPasswordPage'
import { RequireAuth } from './auth/AuthUi'
import { AuthLayout } from './auth/AuthLayout'
import { MemberAreaBoundary, MemberAreaLoading } from './MemberAreaLoading'
import { loadMemberRoutes, loadedMemberRoutes } from './memberAreaChunk'

const LazyMemberRoutes = lazy(loadMemberRoutes)

/**
 * The members area, /app/account included (SP-UX-001 UX-16: inside the
 * members area's shell, not the public layout): straight away when its code has already arrived (the
 * usual case, since it starts downloading early), otherwise behind a short
 * loading state. Skipping Suspense when it isn't needed also skips React's
 * delay before revealing a suspended page.
 */
function MemberRoutes() {
  // Chosen once: switching later would remount the whole members area.
  const [Loaded] = useState(loadedMemberRoutes)
  if (Loaded) return <Loaded />
  return (
    <Suspense fallback={<MemberAreaLoading />}>
      <LazyMemberRoutes />
    </Suspense>
  )
}

/**
 * The public site, invited members' account pages and the members area
 * (/app: posts, follows, the Clique, likes and comments). There is no sign-up
 * page: accounts are created by invitation only. The invitation request form
 * stays closed until the privacy notice is approved.
 */
export function PublicApp() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <PublicRoutes />
      </BrowserRouter>
    </AuthProvider>
  )
}

/**
 * Routes without a router or auth provider, so tests can supply their own.
 * On the member app address (app.splitpost.ca) only the member experience is
 * served (MemberHostRoutes); everywhere else (Previews, local) the public site
 * pages are served too, as before.
 */
export function PublicRoutes() {
  return <MemberLinksContext.Provider value>{onMemberAppHost() ? <MemberHostRoutes /> : <AllRoutes />}</MemberLinksContext.Provider>
}

/**
 * The members area (Release 1: the social core), with its own layout. Its
 * code loads only when a member opens /app, so the landing page, sign in and
 * public previews stay small.
 */
function memberAreaRoute() {
  return (
    <Route
      path="app/*"
      element={
        <RequireAuth>
          <MemberAreaBoundary>
            <MemberRoutes />
          </MemberAreaBoundary>
        </RequireAuth>
      }
    />
  )
}

/**
 * The member documents (src/public/policies), each at its own path (and each
 * version at /<path>/<version>), only once published: today there are none, so these paths are served as before
 * (not found, or /app on the member app address).
 */
function policyRoutes(backTo: string, policies: ApprovedPolicy[] | null = registrationPolicies()) {
  return (policies ?? []).flatMap((p) => [
    <Route key={p.key} path={p.path.slice(1)} element={<PolicyPage policy={p} backTo={backTo} />} />,
    // Each version at its own address (SP-ACT-001 R1.9): what registration and the update step link to while the
    // database still requires an earlier version (src/public/policies/served.ts).
    <Route key={`${p.key}-version`} path={`${p.path.slice(1)}/:version`} element={<PolicyVersionPage doc={p} backTo={backTo} />} />,
  ])
}

/** Under the account screens on Previews and local builds: the privacy notice and the way back to the site. */
function PublicAuthLinks() {
  return (
    <>
      <Link to="/privacy">Privacy</Link>
      <Link to="/">Back to Splitpost</Link>
    </>
  )
}

/** Under the account screens on the member app address: what its footer offered (privacy, the member documents, the public website). */
function MemberHostAuthLinks() {
  return (
    <>
      <Link to="/privacy">Privacy</Link>
      {registrationPolicies()?.map((p) => (
        <Link key={p.key} to={p.path}>
          {p.title}
        </Link>
      ))}
      <a href={PUBLIC_SITE_URL} data-testid="public-site-link">
        Splitpost website <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="sr-only"> (www.splitpost.ca)</span>
      </a>
    </>
  )
}

/** Previews and local builds: the public site pages, the account pages and the members area. */
function AllRoutes() {
  return (
    <Routes>
      {/* The account screens: the approved Join screen's layout, no site header or footer (SP-UX-001 A2). */}
      <Route element={<AuthLayout links={<PublicAuthLinks />} />}>
        <Route path="sign-in" element={<SignInPage />} />
        <Route path="register/:code?" element={<RegisterPage />} />
        <Route path="forgot-password" element={<ForgotPasswordPage />} />
        <Route path="auth/confirm" element={<ConfirmPage />} />
        <Route
          path="auth/set-password"
          element={
            <RequireAuth>
              <SetPasswordPage />
            </RequireAuth>
          }
        />
      </Route>
      <Route element={<PublicLayout account={<AccountNavLink />} />}>
        <Route index element={<LandingPage />} />
        <Route path="request-invite" element={<RequestInvitePage />} />
        <Route path="join" element={<JoinPage />} />
        <Route path="waitlist/verify" element={<VerifyEmailPage />} />
        <Route path="privacy" element={<PrivacyPage />} />
        <Route path="pilot-access" element={<PilotAccessPage />} />
        {policyRoutes('/')}
        {/* The earlier creator and supporter pages now point to the one waitlist. */}
        <Route path="join/creator" element={<Navigate to="/join" replace />} />
        <Route path="join/supporter" element={<Navigate to="/join" replace />} />
        <Route path="p/:id" element={<PublicPostPage />} />
        <Route path="*" element={<PublicNotFound />} />
      </Route>
      {memberAreaRoute()}
    </Routes>
  )
}

/**
 * The member app address: sign in, password reset, the invitation link
 * (scanner-safe, unchanged), setting a password, the account page, the
 * privacy notice and the members area. Any other path (the landing page, the
 * waitlist, the pilot access page, anything unknown) goes to /app, which asks
 * signed-out visitors to sign in. So client-side navigation can never show a
 * public site page here.
 */
function MemberHostRoutes() {
  return (
    <Routes>
      {/* The account screens: the approved Join screen's layout, no site header or footer (SP-UX-001 A2). */}
      <Route element={<AuthLayout links={<MemberHostAuthLinks />} />}>
        <Route path="sign-in" element={<SignInPage />} />
        <Route path="register/:code?" element={<RegisterPage />} />
        <Route path="forgot-password" element={<ForgotPasswordPage />} />
        <Route path="auth/confirm" element={<ConfirmPage />} />
        <Route
          path="auth/set-password"
          element={
            <RequireAuth>
              <SetPasswordPage />
            </RequireAuth>
          }
        />
      </Route>
      <Route element={<MemberHostLayout account={<AccountNavLink />} />}>
        <Route path="p/:id" element={<PublicPostPage />} />
        <Route path="privacy" element={<PrivacyPage backTo="/app" />} />
        {policyRoutes('/app')}
        <Route path="*" element={<Navigate to="/app" replace />} />
      </Route>
      {memberAreaRoute()}
    </Routes>
  )
}
