// TEST ONLY. Never deployed: it lives outside src and is built only for the
// UX-004 screenshots (vite --config e2e/harness/discover.vite.config.ts, then
// node e2e/harness/discover/shoot.cjs).
//
// Mounts the REAL members area (MemberArea and the real pages) with an
// in-memory data layer holding fictional sample members and posts, so the
// Discover tabs and a repost on Home can be photographed without a backend.
// Anything the screens don't need answers "not available" (null).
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
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../../../src/auth/AuthProvider'
import { MemberArea } from '../../../src/app/MemberArea'
import { DiscoverPage, FeedPage, MemberPage, PostPage } from '../../../src/app/pages'
import type { AppApi, DiscoverMember, MemberSummary, Post } from '../../../src/app/api'

const TOPICS = [
  { slug: 'food', label: 'Food & cooking' },
  { slug: 'money', label: 'Money & business' },
  { slug: 'tech', label: 'Tech' },
  { slug: 'learning', label: 'Learning' },
  { slug: 'music', label: 'Music' },
  { slug: 'travel', label: 'Travel' },
]
const label = (slug: string) => TOPICS.find((t) => t.slug === slug)?.label ?? slug

const me: MemberSummary = { id: 'me', username: 'mia_reads', displayName: 'Mia Reads' }
const people: Array<MemberSummary & { bio: string; topics: string[]; followed: boolean }> = [
  { id: 'u1', username: 'ola_cooks', displayName: 'Ola Cooks', bio: 'Weeknight dinners for under £10.', topics: ['food', 'money'], followed: true },
  { id: 'u2', username: 'bo_travels', displayName: 'Bo Travels', bio: 'Slow travel, cheap trains, long walks.', topics: ['travel'], followed: false },
  { id: 'u3', username: 'nia_numbers', displayName: 'Nia Numbers', bio: 'Plain-English money tips for first jobs.', topics: ['money', 'learning'], followed: false },
  { id: 'u4', username: 'theo_codes', displayName: 'Theo Codes', bio: 'Small tools, explained step by step.', topics: ['tech', 'learning'], followed: false },
  { id: 'u5', username: 'ama_sings', displayName: 'Ama Sings', bio: 'Covers, originals and vocal warm-ups.', topics: ['music'], followed: false },
  { id: 'u6', username: 'kai_bakes', displayName: 'Kai Bakes', bio: 'Sourdough, mostly. Sometimes cake.', topics: ['food'], followed: false },
]
const myTopics = ['money', 'food', 'learning']
const hours = (n: number) => new Date(Date.now() - n * 3600_000).toISOString()

function post(id: string, author: MemberSummary, body: string, h: number, extra: Partial<Post> = {}): Post {
  return { id, author, body, createdAt: hours(h), likeCount: 3, commentCount: 1, likedByMe: false, authorInMyClique: false, isMine: false, ...extra }
}
const by = (id: string) => people.find((p) => p.id === id)!
const discoverPosts: Array<Post & { topic: string }> = [
  { ...post('d1', by('u3'), 'Your first payslip, line by line: what each deduction is and which ones you can change.', 2), topic: 'money' },
  { ...post('d2', by('u6'), 'A no-knead loaf you can start before work and bake after dinner.', 5), topic: 'food' },
  { ...post('d3', by('u4'), 'Learning to code? Build one tiny thing you use every day.', 7), topic: 'learning' },
  { ...post('d4', by('u3'), 'Three questions to ask before any subscription renews.', 26), topic: 'money' },
  { ...post('d5', by('u2'), 'Night trains are back. Here is how I booked Vienna for less than a flight.', 9), topic: 'travel' },
]
const home: Post[] = [
  post('h1', by('u2'), 'The cheapest way across Europe is still the slow one. A thread of my favourite routes.', 1, {
    activityAt: hours(0.5),
    repostedBy: by('u1'),
    likeCount: 12,
    commentCount: 4,
  }),
  post('h2', by('u1'), 'Tonight: one-pan lemon chickpeas. Ten minutes of prep, one pan to wash.', 3, { authorInMyClique: true, likeCount: 8 }),
]

const member = (p: (typeof people)[number]): DiscoverMember => ({
  id: p.id,
  username: p.username,
  displayName: p.displayName,
  postCount: discoverPosts.filter((d) => d.author.id === p.id).length + 2,
  followerCount: 14,
  followedByMe: p.followed,
  inMyClique: false,
  details: { identity: null, bio: p.bio, followReason: null, topics: p.topics },
  sharedTopics: p.topics.filter((t) => myTopics.includes(t)).length,
})

const impl: Partial<AppApi> = {
  accessState: async () => ({ status: 'active', expiresAt: null }),
  ownProfile: async () => ({ id: me.id, createdAt: hours(400), username: me.username, displayName: me.displayName }),
  me: async () => ({ ...me, complete: true, followingCount: 1, followerCount: 3, cliqueCount: 1, postCount: 2 }) as never,
  topics: async () => TOPICS,
  myDetails: async () => ({ identity: null, bio: null, followReason: null, topics: myTopics, onboarded: true }),
  feed: async () => home,
  discover: async (q, topic) =>
    people
      .filter((p) => !q || p.displayName.toLowerCase().includes(q.toLowerCase()) || p.username.includes(q.toLowerCase()))
      .filter((p) => !topic || p.topics.includes(topic))
      .map(member)
      .sort((a, b) => (b.sharedTopics ?? 0) - (a.sharedTopics ?? 0)),
  discoverPosts: async (topic) =>
    discoverPosts
      .filter((d) => (topic ? d.topic === topic : myTopics.includes(d.topic)))
      .map((d) => ({ ...d, reason: topic ? `In ${label(d.topic)}, the topic you chose` : `Because you're interested in ${label(d.topic)}` })),
  searchPosts: async () => [],
  postMeta: async (ids) => Object.fromEntries(ids.map((id) => [id, { topic: null, topicLabel: null, editedAt: null, savedByMe: false, repostCount: id === 'h1' ? 2 : 0, repostedByMe: false }])),
  noteSearch: async () => undefined,
  noteSearchSelection: async () => undefined,
  noteOpen: async () => undefined,
  markViewed: async () => undefined,
  avatarLinks: async () => ({}),
  follow: async () => undefined,
  cliqueAdd: async () => undefined,
}
const api = new Proxy(impl, {
  get: (target, key: string) => (key in target ? target[key as keyof AppApi] : async () => null),
}) as AppApi

const client = {
  auth: {
    getSession: async () => ({ data: { session: { access_token: 't', refresh_token: 'r', user: { id: me.id, email: 'mia@example.test' } } }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  },
} as unknown as SupabaseClient

// The guide, tour and welcome are seen already: the screenshots show the pages themselves.
for (const k of [`splitpost.guide.${me.id}`, `splitpost.tour.${me.id}`]) localStorage.setItem(k, k.includes('guide') ? 'min' : '1')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider client={client}>
      <BrowserRouter>
        <Routes>
          <Route path="app" element={<MemberArea api={api} />}>
            <Route index element={<FeedPage />} />
            <Route path="discover" element={<DiscoverPage />} />
            <Route path="post/:id" element={<PostPage />} />
            <Route path="u/:username" element={<MemberPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  </StrictMode>,
)
