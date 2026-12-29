// TEST ONLY (never deployed): v8.1 Discover and the Clique member screen, for local screenshots on top of ?sp=premium.
//   &disc=long   the member's interests have long names (Faith & Spirituality, Family & parenting), as in the founder's
//                Production screenshots, with a words post trending and Popular posts that carry their topic.
// Always: app_catch_up for the Clique (Priya has three new posts, one a words post), which the base scenario lacks.
// Sample people and photos only; nothing is sent anywhere.
import type { AppApi, Post } from '../../../src/app/api'

type Person = { id: string; username: string; displayName: string }

export function withV8Discover(
  api: Partial<AppApi>,
  x: { post: (n: number, a: Person, body: string, h: number, over?: Partial<Post>) => Post; photo: (p: Post, src: string) => Post; priya: Person; marcus: Person; noor: Person; lena: Person },
): Partial<AppApi> {
  const q = new URLSearchParams(window.location.search)
  const priyaNew = [
    x.photo(x.post(61, x.priya, 'Saturday market haul: heirloom tomatoes, wild garlic and the last of the figs.', 0.3, { commentCount: 3 }), '/media/tour/posts/kofi-harvest.jpg'),
    x.post(62, x.priya, 'Hot take: the best rasam is the one you make with yesterday’s tomatoes. Fight me.', 1.4, { likeCount: 41 }),
    x.photo(x.post(63, x.priya, 'Lemon rice, beans poriyal and a quick tomato rasam. Twenty minutes, start to finish.', 2.2), '/media/tour/posts/amara-budget.jpg'),
  ]
  const out: Partial<AppApi> = {
    ...api,
    catchUp: async (creatorId: string, before?: { createdAt: string; id: string }) => (before ? [] : creatorId === x.priya.id ? [...priyaNew].reverse() : []),
  }
  if (q.get('disc') !== 'long') return out
  const topic = (id: string, label: string) => ({ id, label, sensitivity: 'standard' as const, synonyms: [] })
  const interest = (id: string, label: string, description: string, topics: Array<[string, string]>) => ({ ...topic(id, label), description, legacySlug: null, topics: topics.map(([i, l]) => topic(i, l)) })
  const catalog = [
    interest('int.faith', 'Faith & Spirituality', 'Worship, scripture, choirs and the communities around them.', [['int.faith.gospel', 'Gospel'], ['int.faith.study', 'Bible study']]),
    interest('int.family', 'Family & parenting', 'Raising kids, family days out and the funny bits in between.', [['int.family.kids', 'Kids'], ['int.family.days', 'Days out']]),
    interest('int.money', 'Money & business', 'Budgets, side projects and first jobs.', [['int.money.budget', 'Budgeting']]),
    interest('int.food', 'Food & cooking', 'Recipes, markets and the people who cook.', [['int.food.bread', 'Baking']]),
    interest('int.photo', 'Photography', 'Light, places and the stories behind each shot.', [['int.photo.film', 'Film']]),
  ]
  const sam: Person = { id: '00000000-0000-4000-8000-000000000009', username: 'sam', displayName: 'Sam Okoro' }
  const faith = [
    x.photo(x.post(71, x.marcus, 'Sunday rehearsal from the back row: forty voices, one old piano.', 5, { authorInMyClique: false, topic: 'int.faith.gospel' }), '/media/tour/posts/hana-book.jpg'),
    x.post(72, sam, 'Such a cutie', 8, { authorInMyClique: false, likeCount: 12, topic: 'int.family.kids' }),
    x.photo(x.post(73, x.noor, 'Bible study on the balcony before the heat arrives.', 9, { authorInMyClique: false, topic: 'int.faith.study' }), '/media/tour/posts/theo-trail.jpg'),
    x.post(74, x.marcus, 'The hymn we sang tonight has been in my head for three days. In the best way.', 14, { authorInMyClique: false, topic: 'int.faith.gospel' }),
  ]
  const family = [
    x.photo(x.post(81, sam, 'A cozy winter with the offspring: thirty stories, one blanket fort.', 4, { authorInMyClique: false, topic: 'int.family.kids', likeCount: 30 }), '/media/tour/posts/amara-budget.jpg'),
    x.photo(x.post(82, x.lena, 'Day out at the canal. Two ducks, one ice cream, zero tantrums.', 11, { authorInMyClique: false, topic: 'int.family.days' }), '/media/tour/posts/kofi-harvest.jpg'),
  ]
  const popular = [faith[1], family[0], faith[0], faith[3], family[1], faith[2]]
  const topics = api.ux13Topics!
  return {
    ...out,
    discoverTopicPosts: async (t: { id: string }) => (t.id === 'int.faith' ? faith : t.id === 'int.family' ? family : []),
    post: async (pid: string) => [...faith, ...family, ...priyaNew].find((p) => p.id === pid) ?? ((await api.post!(pid)) as Post | null),
    ux13Topics: {
      ...topics,
      topicCatalog: async () => ({ available: true, interests: catalog }),
      myInterests: async () => ({ available: true, nodes: [{ id: 'int.faith', consented: true }, { id: 'int.family', consented: true }, { id: 'int.money.budget', consented: true }], suggestionsOn: true }),
      popularPosts: async () => popular,
      topicPosts: async (node: string) => (node.startsWith('int.faith') ? faith : node.startsWith('int.family') ? family : []),
    },
  } as Partial<AppApi>
}
