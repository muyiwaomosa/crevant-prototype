/**
 * Test ads (ad_test, 20270201000000; docs/AD-TEST.md): what they show, and where they go. The founder's campaigns
 * (20270204000000) say which; the made up ones here are for a database without them. Everyone gets the same ones: nothing
 * about the member chooses them.
 */
export type TestAdCopy = {
  id: string
  name: string
  line: string
  button: string
  image: string
  alt: string
  focus?: string
  /** A real business's website, opened in a new tab. A made up one has none. */
  url?: string
}

/** One with a video, for videos (20270205000000). */
export type VideoAdCopy = TestAdCopy & { video: string }

/** `id` is what is counted (ops.ad_test_views.ad): never reuse one for a different ad, or its results would mix. */
export const TEST_ADS: readonly TestAdCopy[] = [
  { id: 'baking', name: 'Nettlewood Bakes', line: 'Learn to bake your first sourdough', button: 'See the class', image: '/media/landing/photos/hero-bread-960.webp', alt: 'A fresh loaf of bread on a table', focus: '50% 60%' },
  { id: 'walks', name: 'Hollowfern Trails', line: 'Guided weekend walks for beginners', button: 'See the walks', image: '/media/tour/posts/theo-trail.jpg', alt: 'A trail through a valley at sunset' },
  { id: 'phone_stand', name: 'Tallowby Gear', line: 'The phone stand that stays put', button: 'See the stand', image: '/media/landing/photos/usecase-business-800.webp', alt: 'A phone on a stand, recording', focus: '50% 62%' },
  { id: 'notebooks', name: 'Inkmoss Paper', line: 'Notebooks that open flat', button: 'See the notebooks', image: '/media/tour/posts/hana-book.jpg', alt: 'A notebook and a cup of tea on a table' },
]
export const testAdName = (id: string) => TEST_ADS.find((a) => a.id === id)?.name ?? id

/** A plain web address, with nothing after ? or # and nobody's name in it (the database takes no other): it can't carry who tapped. */
export const isAdAddress = (url: string) => url.length <= 200 && /^https:\/\/([a-z0-9-]+\.)+[a-z]{2,}(\/[A-Za-z0-9._~/-]*)?$/.test(url)

/** The website an ad opens, as people know it: pesa.co. */
export const adSite = (url: string) => new URL(url).hostname.replace(/^www\./, '')

/** Where a visit's turns start (pure): the ad after the last one seen, so the same one never comes twice running while there is another. */
export function firstAd(ids: readonly string[], last: string | null, chance: number): number {
  const at = last === null ? -1 : ids.indexOf(last)
  return at >= 0 ? (at + 1) % ids.length : Math.floor(chance * ids.length)
}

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

/**
 * How many tiles go before each ad in Discover's grid (pure): at least `every` posts apart and only after a full row of
 * three, so the grid has no holes; never where `not` says something else already goes, and never after the last post.
 */
export function adRows(count: number, more: boolean, every: number, not?: number): number[] {
  const out: number[] = []
  let last = 0
  for (let n = 3; n < count || (n === count && more); n += 3) {
    if (n - last < every || n === not) continue
    out.push(n)
    last = n
  }
  return out
}
