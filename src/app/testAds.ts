/**
 * Test ads in the feed (ad_test, 20270201000000; docs/AD-TEST.md): the made up advertisers, and where they go. No real
 * company, no price, no link out. Everyone gets the same ones: nothing about the member chooses them.
 */
export type TestAdCopy = { id: string; name: string; line: string; button: string; image: string; alt: string; focus?: string; pesa?: true; video?: string }

/** `id` is what is counted (ops.ad_test_views.ad): never reuse one for a different ad, or its results would mix. */
export const TEST_ADS: readonly TestAdCopy[] = [
  { id: 'baking', name: 'Nettlewood Bakes', line: 'Learn to bake your first sourdough', button: 'See the class', image: '/media/landing/photos/hero-bread-960.webp', alt: 'A fresh loaf of bread on a table', focus: '50% 60%' },
  { id: 'walks', name: 'Hollowfern Trails', line: 'Guided weekend walks for beginners', button: 'See the walks', image: '/media/tour/posts/theo-trail.jpg', alt: 'A trail through a valley at sunset' },
  { id: 'phone_stand', name: 'Tallowby Gear', line: 'The phone stand that stays put', button: 'See the stand', image: '/media/landing/photos/usecase-business-800.webp', alt: 'A phone on a stand, recording', focus: '50% 62%' },
  { id: 'notebooks', name: 'Inkmoss Paper', line: 'Notebooks that open flat', button: 'See the notebooks', image: '/media/tour/posts/hana-book.jpg', alt: 'A notebook and a cup of tea on a table' },
]
// Enable only after assets and the new disclosure are approved.
export const PESA_READY = false
export const PESA_ADS: readonly TestAdCopy[] = ['home', 'wallet', 'rate'].flatMap((key, i) => {
  const line = ['Send money home', 'Explore multi-currency wallets', 'Check today’s rate'][i]!
  const base = { name: 'pesa', line, button: 'Visit pesa.co ↗', image: '/media/pesa/' + key + '.webp', alt: line, pesa: true as const }
  return [{ ...base, id: 'pesa_' + key }, { ...base, id: 'pesa_' + key + '_video', video: '/media/pesa/' + key + '.mp4' }]
})
export const testAdName = (id: string) => [...TEST_ADS, ...PESA_ADS].find((a) => a.id === id)?.name ?? id

/** How often the founder can have one show (ops.ad_test_settings has the same bounds). */
export const EVERY_MIN = 3
export const EVERY_MAX = 30

/**
 * The posts an ad goes after (pure): one after `every` posts. `ids` are the posts on Home in order, without folded ones; `before` is how many the
 * member already passed above them (the Clique's new posts, which are never split by an ad). Places in `kept` are ones the
 * member has already reached: they stay where they are even when posts above fold away. Never after the last post.
 */
export function adPlaces(ids: readonly string[], before: number, kept: ReadonlySet<string>, more: boolean, every: number): string[] {
  const out: string[] = []
  // However many came first, at least one post of the list itself goes before an ad.
  let since = Math.min(before, every - 1)
  const lastKept = ids.reduce((at, id, i) => (kept.has(id) ? i : at), -1)
  ids.forEach((id, i) => {
    since += 1
    const last = i === ids.length - 1 && !more
    if (kept.has(id) || (i > lastKept && since >= every && !last)) {
      out.push(id)
      since = 0
    }
  })
  return out
}
