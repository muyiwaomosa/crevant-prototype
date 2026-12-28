// TEST ONLY. Never deployed: it lives outside src and is built only by scripts/e2e/champions-evidence.sh
// (vite --config e2e/harness/champions.vite.config.ts).
//
// SP-UX-002 v1.3 S7 Community Champions evidence. Mounts the REAL members area and the REAL Champions page with a
// stand-in data layer for everything except Champions. The two Champions calls are NOT mocked: they go to
// window.__championsDb, which e2e/champions-evidence.cjs provides (Playwright exposeFunction) and which calls
// public.app_champions / public.app_champions_set_show as the signed-in synthetic member in the LOCAL throwaway
// database seeded by scripts/db/champions-evidence.sh. The answer goes through the app's own toChampionsBoard,
// exactly as the Supabase data layer does. Synthetic test members only; nothing is sent to any hosted service.
// ?as=NN chooses the viewer (default 17, "Test Champion 07").
import '@fontsource-variable/inter'
// SP-PRODUCT-007 Porcelain: DM Sans for controls and text, DM Serif Display for editorial headings (OFL, self-hosted).
import '@fontsource-variable/dm-sans'
import '@fontsource/dm-serif-display/400.css'
import '@fontsource/dm-serif-display/400-italic.css'
import '@fontsource-variable/archivo/wdth.css'
import '@fontsource-variable/bricolage-grotesque'
import './harness.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { MemberArea } from '../../../src/app/MemberArea'
import { MySplitPage } from '../../../src/app/split'
import { ChampionsPage } from '../../../src/app/champions'
import { toChampionsBoard } from '../../../src/app/api'
import type { AppApi, ChampionsPeriod } from '../../../src/app/api'

type Bridge = (member: string, call: 'read' | 'set', arg: string | boolean) => Promise<unknown>
const db = (window as unknown as { __championsDb: Bridge }).__championsDb
const as = /^\d{2}$/.test(new URLSearchParams(window.location.search).get('as') ?? '') ? new URLSearchParams(window.location.search).get('as')! : '17'
const ME = {
  id: `00000000-0000-4000-8000-00000ce000${as}`,
  username: `test_champion_${as}`,
  displayName: Number(as) >= 11 && Number(as) <= 20 ? `Test Champion ${String(Number(as) - 10).padStart(2, '0')}` : `Test Member ${as}`,
}
const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()

const known: Partial<AppApi> = {
  accessState: async () => ({ status: 'active', expiresAt: null }),
  ownProfile: async () => ({ ...ME, createdAt: ago(48) }),
  myDetails: async () => ({ identity: null, bio: null, followReason: null, topics: ['food'], onboarded: true }),
  me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 3, followerCount: 2, cliqueCount: 1, postCount: 0 }),
  feedbackAccess: async () => ({ available: true, founder: false }),
  feed: async () => [],
  homePriority: async () => [],
  following: async () => [],
  unseenCreators: async () => [],
  avatarLinks: async () => ({}),
  postMeta: async () => ({}),
  photoLinks: async () => ({}),
  topics: async () => [],
  myStanding: async () => null,
  myNotices: async () => [],
  photoStatus: async () => false,
  features: async () => ({ ads: false, sharing: true, videoPosts: false, videoPlayback: false, photos: false, rewards: true, communityChampions: true, feedbackRecognition: true }),
  adFor: async () => null,
  myPoints: async () => ({ recognized: 120, redeemablePending: 0, redeemableApproved: 0, settled: 0, simulatedPointValueCents: 0, simulatedValueCents: 0 }),
  myPointsHistory: async () => [],
  // The real local database, as the signed-in member.
  champions: async (period: ChampionsPeriod) => toChampionsBoard(await db(as, 'read', period), period),
  setShowInChampions: async (show: boolean) => (await db(as, 'set', show)) === true,
}

const api = new Proxy(known, {
  get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null),
}) as AppApi

try {
  for (const k of [`splitpost.tour.${ME.id}`, `splitpost.welcome.${ME.id}`, `splitpost.first-steps.${ME.id}`]) window.localStorage.setItem(k, k.includes('first-steps') ? 'hidden' : 'seen')
  window.localStorage.setItem(`splitpost.guide.${ME.id}`, 'min')
} catch {
  // Private mode: the guides may show.
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/app" element={<MemberArea api={api} />}>
          <Route path="split" element={<MySplitPage />} />
          <Route path="split/champions" element={<ChampionsPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)
