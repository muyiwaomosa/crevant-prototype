// TEST ONLY. Never deployed: it lives outside src and is served only by hand
// (npx vite --config e2e/harness/home.vite.config.ts, then /app).
//
// Mounts the REAL members area on Home with design_v2 (and the switches it is reviewed with) on, over an in-memory
// stand-in for the data layer: a Clique with unseen posts, and one post of each kind (statement, photo, headline,
// a take on a photo, a reading post). The tour's sample people and photos only; nothing is sent anywhere.
// ?clique=empty: nobody in the Clique yet. ?clique=seen: everything seen. ?v2=off: the design before design_v2.
import '@fontsource-variable/inter'
import '@fontsource-variable/archivo/wdth.css'
import '@fontsource-variable/bricolage-grotesque'
import './harness.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { MemberArea } from '../../../src/app/MemberArea'
import { FeedPage } from '../../../src/app/pages'
import type { AppApi, Comment, ConnectionProgress, Post, PostReactionInfo, Relationship } from '../../../src/app/api'

const q = new URLSearchParams(window.location.search)
const cliqueState = q.get('clique')
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const now = Date.now()
const ago = (h: number) => new Date(now - h * 3600_000).toISOString()
const person = (n: number, username: string, displayName: string) => ({ id: uid(n), username, displayName, avatarUrl: null })
const ME = person(1, 'maya', 'Maya Chen')
const P = {
  amara: person(2, 'amara', 'Amara Obi'),
  theo: person(3, 'theo', 'Theo Lindqvist'),
  priya: person(4, 'priya', 'Priya Nair'),
  kofi: person(5, 'kofi', 'Kofi Mensah'),
  hana: person(6, 'hana', 'Hana Sato'),
  jordan: person(7, 'jordan', 'Jordan Lee'),
  sofia: person(8, 'sofia', 'Sofia Reyes'),
}
const CLIQUE = [P.theo, P.amara, P.kofi, P.hana, P.jordan, P.sofia]
const unseen: Record<string, number> = cliqueState === 'seen' ? {} : { [P.theo.id]: 3, [P.amara.id]: 1, [P.kofi.id]: 2 }
const inClique = (id: string) => cliqueState !== 'empty' && CLIQUE.some((c) => c.id === id)

const post = (n: number, author: typeof ME, body: string, h: number, extra: Partial<Post> = {}): Post => ({
  id: uid(100 + n), author, body, createdAt: ago(h), likeCount: 0, commentCount: 0, likedByMe: false,
  authorInMyClique: inClique(author.id), isMine: false, media: null, ...extra,
})
const photo = (description: string, width = 1200, height = 900) => ({ kind: 'photo' as const, width, height, description })
const trail = post(2, P.theo, 'First light over the ridge. Worth the 4am start.', 0.6, { likeCount: 248, commentCount: 36, media: photo('A mountain trail at dawn', 1000, 1100) })
const posts: Post[] = [
  trail,
  post(1, P.priya, 'The best dal is the one you make on a Tuesday.', 1.2, { likeCount: 91, commentCount: 14 }),
  post(3, P.hana, 'He never says the garden is a person. He just lets you notice.', 2, { likeCount: 57, commentCount: 8 }),
  post(4, P.kofi, 'Second harvest from the balcony. Tomatoes, finally.', 4, { likeCount: 132, commentCount: 21, media: photo('A basket of vegetables from a balcony garden') }),
  post(5, P.amara, 'Three envelopes, one rule\nRent, food, joy. Money goes into joy before anything else gets clever. It is the only budget I have ever kept past February.', 6, { likeCount: 310, commentCount: 44, likedByMe: true }),
  post(6, P.jordan, 'I have been thinking about why some weeks feel longer than others. The long ones are rarely the busy ones. They are the ones where I never finished anything, where every day ended in the middle of a sentence. So this month I am trying something small: one thing, done, before lunch.', 9, { likeCount: 76, commentCount: 9 }),
]
// Three of the Clique answered Priya's supper post: the reactions rail.
const supper = { id: uid(160), author: P.priya, body: 'Tuesday supper, and there is plenty.', createdAt: ago(8), media: photo('A supper table', 1200, 900) }
posts.splice(1, 0,
  post(11, P.amara, 'The bread disappeared first.', 0.8, { likeCount: 12, commentCount: 2, media: photo('Bread and herbs', 900, 1200) }),
  post(12, P.kofi, 'I brought the tomatoes. Nobody thanked the tomatoes.', 1, { likeCount: 9 }),
  post(13, P.sofia, 'Saved you a plate.', 1.1, { likeCount: 5, media: photo('A plate of vegetables', 900, 1200) }),
)
// And one of Hana's own photo reactions, on its own: the original set into the corner.
posts.push(post(14, P.hana, 'Read it on the same trail you walked.', 12, { likeCount: 21, commentCount: 1, media: photo('An open book', 900, 1200) }))
const FILES: Record<string, string> = { [uid(102)]: 'theo-trail', [uid(104)]: 'kofi-harvest', [uid(111)]: 'hana-book', [uid(113)]: 'amara-budget', [uid(114)]: 'hana-book', [uid(160)]: 'kofi-harvest' }
const reactsTo = (original: { id: string; author: typeof ME; body: string; createdAt: string; media: ReturnType<typeof photo> }): PostReactionInfo => ({
  takes: 0, takeAllowed: true, reaction: { state: 'available', originalCreator: original.author, original },
})
const takes: Record<string, PostReactionInfo> = {
  [uid(111)]: reactsTo(supper), [uid(112)]: reactsTo(supper), [uid(113)]: reactsTo(supper),
  [uid(114)]: reactsTo({ id: uid(102), author: P.theo, body: '', createdAt: ago(0.6), media: photo('A mountain trail at dawn') }),
  [uid(102)]: { takes: 12, takeAllowed: true, reaction: null },
  [uid(101)]: { takes: 3, takeAllowed: true, reaction: null },
  [uid(103)]: {
    takes: 0, takeAllowed: false,
    reaction: { state: 'available', originalCreator: P.amara, original: { id: uid(150), author: P.amara, body: 'Which line in a book has stayed with you the longest?', createdAt: ago(20), media: photo('An open book', 1200, 900) } },
  },
  [uid(104)]: { takes: 1, takeAllowed: true, reaction: null },
  [uid(105)]: { takes: 28, takeAllowed: true, reaction: null },
}
FILES[uid(150)] = 'hana-book'
const takers: Record<string, Array<typeof ME>> = {
  [uid(102)]: [P.sofia, P.jordan, P.hana],
  [uid(101)]: [P.kofi, P.amara, P.theo],
  [uid(104)]: [P.priya],
  [uid(105)]: [P.priya, P.jordan, P.kofi],
}
const progress: ConnectionProgress = {
  score: 1240, today: 12, level: 3, levelName: 'Contributor', nextLevel: 4, nextName: 'Influencer', nextThreshold: 2500, remaining: 1260, progressPct: 37,
  qualificationTarget: 2500, cliqueMultiplier: 5, levels: [], thisMonth: 340, dailyLimit: 200, meetsQualificationTarget: false, unifiedEconomy: false,
  unsettled: 0, settled: 0, onHold: 0, qualified: false, qualificationState: null, eligibilityPaused: false,
  settledLockedCents: 0, settledUnlockedCents: 0, onHoldCents: 0,
}
const comments: Comment[] = []

const known: Partial<AppApi> = {
  accessState: async () => ({ status: 'active', expiresAt: null }),
  ownProfile: async () => ({ ...ME, createdAt: ago(480) }),
  myDetails: async () => ({ identity: null, bio: null, followReason: null, topics: ['food'], onboarded: true }),
  me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 9, followerCount: 2, cliqueCount: 6, postCount: 0 }),
  feedbackAccess: async () => ({ available: true, founder: false }),
  homeFeed: async () => posts,
  feed: async () => posts,
  homePriority: async () => [],
  following: async () => [],
  relationships: async () =>
    [...CLIQUE, P.priya].map((m, i) => ({ ...m, inMyClique: inClique(m.id), activeSupporter: false, muted: false, supportChoice: null, latestPostAt: ago(i + 1) }) as unknown as Relationship),
  unseenCreators: async () => CLIQUE.filter((c) => unseen[c.id] && inClique(c.id)).map((c, i) => ({ ...c, inMyClique: true, unseenCount: unseen[c.id], latestUnseenAt: ago(i + 0.5) }) as never),
  avatarLinks: async (ids: string[]) =>
    Object.fromEntries([ME, ...Object.values(P)].filter((m) => ids.includes(m.id) && m !== ME).map((m) => [m.id, { url: `/media/tour/people/${m.username}.jpg`, updatedAt: null }])),
  postMeta: async (ids: string[]) =>
    Object.fromEntries(ids.map((id, i) => [id, { topic: null, topicLabel: null, editedAt: null, savedByMe: false, repostCount: 4 + i, repostedByMe: false }])),
  postReactions: async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, takes[id] ?? { takes: 0, takeAllowed: false, reaction: null }])),
  postTakes: async (id: string) => (takers[id] ?? []).map((m, i) => post(200 + i, m, 'My take', i + 0.2)),
  like: async () => undefined,
  unlike: async () => undefined,
  save: async () => undefined,
  comments: async () => comments,
  photoLinks: async (ids: string[]) => Object.fromEntries(ids.filter((id) => FILES[id]).map((id) => [id, { feed: `/media/tour/posts/${FILES[id]}.jpg`, full: `/media/tour/posts/${FILES[id]}.jpg` }])),
  photoStatus: async () => true,
  topics: async () => [],
  features: async () => ({
    ads: false, sharing: true, videoPosts: false, videoPlayback: false, photos: true, rewards: true, homeOwnPosts: true,
    reactions: true, reactionsAvailable: true, activityCentre: true, activityCentreAvailable: true, designV2: q.get('v2') !== 'off',
  }),
  connectionProgress: async () => progress,
  moderationAccess: async () => ({ available: true, isModerator: false }) as never,
  activitySummary: async () => ({ fresh: 2, unreadReplies: 1 }) as never,
}
const api = new Proxy(known, { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null) }) as AppApi

try {
  for (const k of ['tour', 'welcome']) window.localStorage.setItem(`splitpost.${k}.${ME.id}`, 'seen')
  window.localStorage.setItem(`splitpost.first-steps.${ME.id}`, 'hidden')
  window.localStorage.setItem(`splitpost.guide.${ME.id}`, 'min')
} catch {
  // Private mode: the guides may show.
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/app" element={<MemberArea api={api} />}>
          <Route index element={<FeedPage />} />
          <Route path="*" element={<p data-testid="harness-elsewhere">Elsewhere</p>} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)
