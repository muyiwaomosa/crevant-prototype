// TEST ONLY. Never deployed: it lives outside src and is built only by
// vite --config e2e/harness/journey.vite.config.ts.
//
// v8.3: the whole way in, from an invitation link to Home, with the REAL
// public account pages (PublicRoutes) and the REAL members area gate (the 18+
// check, finishing joining, the policy update, the welcome screens, the name
// step, interests and the profile picture step), over an in-memory stand-in
// for Supabase Auth and the data layer. Sample people only; nothing is sent
// anywhere. ?j= picks the members-area scenario; ?theme=dark picks the dark skin.
import '@fontsource-variable/inter'
import '@fontsource-variable/dm-sans'
import '@fontsource/dm-serif-display/400.css'
import '@fontsource/dm-serif-display/400-italic.css'
import '@fontsource-variable/archivo/wdth.css'
import '@fontsource-variable/bricolage-grotesque/opsz.css'
import './harness.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../../../src/auth/AuthProvider'
import { PublicRoutes } from '../../../src/public/PublicApp'
import MemberRoutes from '../../../src/app/MemberRoutes'
import { AuthV8Welcome } from '../../../src/public/auth/AuthV8Frame'
import { completePolicySet } from '../../../src/public/policies/approved'
import type { AppApi, Features } from '../../../src/app/api'

const q = new URLSearchParams(window.location.search)
const J = q.get('j') ?? ''
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ME = { id: id(1), username: 'ada', displayName: 'Ada Okafor' }
const now = Date.now()
const ago = (h: number) => new Date(now - h * 3600_000).toISOString()
const VERSIONS = Object.fromEntries((completePolicySet() ?? []).map((p) => [p.key, p.version]))

// The switches as member Production has them for this journey: the v8 look (design_v2 + design_v3) on.
const FEATURES = { ads: false, sharing: true, videoPosts: false, videoPlayback: false, photos: true, rewards: true, designV2: true, designV3: q.get('v3') !== '0' } as unknown as Features

const known: Partial<AppApi> = {
  accessState: async () =>
    J === 'adult'
      ? ({ status: 'attestation_required', expiresAt: null } as never)
      : J === 'finish'
        ? ({ status: 'none', expiresAt: null, registration: 'policies_required' } as never)
        : ({ status: 'active', expiresAt: null } as never),
  joiningStatus: async () => ({ required: VERSIONS, adultAttested: false, member: false }),
  ownProfile: async () =>
    (J === 'welcome' || J === 'setup' ? { id: ME.id, username: null, displayName: null, createdAt: ago(0.1) } : { ...ME, createdAt: ago(0.2) }) as never,
  myPolicyStatus: async () => (J === 'policy' ? { required: VERSIONS, outstanding: ['privacy'] } : { required: VERSIONS, outstanding: [] }),
  myDetails: async () => ({ identity: null, bio: null, followReason: null, topics: J === 'interests' ? ['art', 'books', 'food', 'travel'] : [], onboarded: J !== 'interests' }) as never,
  myMilestones: async () => ({ welcomeCompletedAt: ago(0.1), tourCompletedAt: null, tourDismissedAt: ago(0.1) }),
  features: async () => FEATURES,
  // The topics as member Production seeds them (social.topics).
  topics: async () => [
    { slug: 'art', label: 'Art & design' },
    { slug: 'books', label: 'Books & writing' },
    { slug: 'food', label: 'Food & cooking' },
    { slug: 'travel', label: 'Travel' },
    { slug: 'music', label: 'Music' },
    { slug: 'faith', label: 'Faith & Spirituality' },
    { slug: 'learning', label: 'Learning' },
    { slug: 'family', label: 'Family & parenting' },
    { slug: 'money', label: 'Money & business' },
    { slug: 'style', label: 'Fashion & beauty' },
    { slug: 'fitness', label: 'Fitness' },
    { slug: 'gaming', label: 'Gaming' },
  ] as never,
  avatarLinks: async () => ({}),
  me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 0, followerCount: 0, cliqueCount: 0, postCount: 0 }),
  feed: async () => [],
  officialAccount: async () => null,
  officialFeed: async () => [],
}
const api = new Proxy(known, { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null) }) as AppApi

const path = window.location.pathname
const signedIn = path.startsWith('/app') || path.startsWith('/auth/set-password')
const SESSION = { access_token: 't', refresh_token: 'r', user: { id: ME.id, email: 'ada@example.test', user_metadata: { display_name: 'Ada Okafor' } } }
const auth = {
  auth: {
    getSession: async () => ({ data: { session: signedIn ? SESSION : null }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signInWithPassword: async () => ({ data: {}, error: { status: 400, code: 'invalid_credentials' } }),
    signUp: async () => ({ data: { user: { id: ME.id, identities: [{}] } }, error: null }),
    resend: async () => ({ data: {}, error: null }),
    resetPasswordForEmail: async () => ({ data: {}, error: null }),
    verifyOtp: async () => new Promise(() => {}),
    updateUser: async () => ({ data: {}, error: null }),
    signOut: async () => ({ error: null }),
  },
  rpc: async (name: string) =>
    name === 'app_registration_link_status' ? { data: 'ok', error: null } : name === 'app_required_policies' ? { data: VERSIONS, error: null } : { data: null, error: { code: 'PGRST202' } },
} as unknown as SupabaseClient

try {
  window.localStorage.clear()
  if (q.get('theme') === 'dark' || q.get('theme') === 'light') window.localStorage.setItem('splitpost.theme', q.get('theme')!)
  // The welcome screens: from the start (?w=4 opens the fourth), or done for the later steps.
  if (J === 'welcome') window.localStorage.setItem(`splitpost.welcome-screens.${ME.id}`, String(Number(q.get('w') ?? '1') - 1))
  else window.localStorage.setItem(`splitpost.welcome-screens.${ME.id}`, 'done')
  if (J === 'photo') window.localStorage.setItem(`splitpost.first-run.${ME.id}`, 'photo')
  for (const k of [`splitpost.tour.${ME.id}`, `splitpost.welcome.${ME.id}`]) window.localStorage.setItem(k, 'seen')
  window.localStorage.setItem(`splitpost.first-steps.${ME.id}`, 'hidden')
  window.localStorage.setItem(`splitpost.guide.${ME.id}`, 'min')
} catch {
  // Private mode.
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider client={auth}>
      <BrowserRouter>
        <Routes>
          <Route path="/app/*" element={<MemberRoutes api={api} />} />
          {/* v8.3: the concept board's Welcome, not mounted in the app yet (a founder decision). */}
          <Route path="/welcome-preview" element={<AuthV8Welcome />} />
          <Route path="*" element={<PublicRoutes />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  </StrictMode>,
)
