import { HERO_POST, PHOTOS } from '../public/landing/photos'

/**
 * v8.3: the photographs on first run's interest tiles (the concept board's Choose interests). Only licensed, verified
 * stock from the landing page's asset register (src/public/landing/photos.ts) and the tour's own sample post photos
 * (objects and places, no people), each used where it plainly fits. An interest without a fitting photograph is a
 * colour block. More photographs need licensed, verified assets first (SP-BRAND-002, decision 6).
 */
const at = (p: { base: string; widths: readonly number[] }) => `${p.base}-${p.widths[0]}.webp`
const INTEREST_PHOTOS: Record<string, string> = {
  travel: '/media/tour/posts/theo-trail.jpg', // a trail through a valley at sunset
  art: at(PHOTOS.creatorEditing), // editing photos, a camera on the desk
  food: at(HERO_POST.media), // shaping a loaf of bread
  books: '/media/tour/posts/hana-book.jpg', // a notebook and tea on a table
  film: at(PHOTOS.useCaseBusiness), // filming on a phone on a tripod
  faith: at(PHOTOS.useCaseFaith), // friends reading their Bibles on the grass
  family: at(PHOTOS.communityTable), // everyone round a long table in the evening
  learning: at(PHOTOS.useCaseGrowth), // a small workshop
  money: '/media/tour/posts/amara-budget.jpg', // needs, wants and savings jars
  wellness: '/media/tour/posts/kofi-harvest.jpg', // fresh vegetables and herbs
  comedy: at(PHOTOS.supporterPhone), // laughing at her phone
}

/**
 * Interests with no fitting licensed photograph yet (v8.3 report): they show a colour tile until one is verified and
 * added to the asset register.
 */
export const INTERESTS_WITHOUT_PHOTO = ['music', 'sports', 'fitness', 'gaming', 'style', 'tech'] as const

/** The photo tiles' order: interests with a photograph first, each group in the server's order. */
export function withPhotosFirst<T extends { slug: string }>(topics: T[]): T[] {
  return [...topics.filter((t) => INTEREST_PHOTOS[t.slug]), ...topics.filter((t) => !INTEREST_PHOTOS[t.slug])]
}

/** The photograph for an interest (by its slug), or undefined for a colour block. */
export function interestPhoto(slug: string): string | undefined {
  return INTEREST_PHOTOS[slug]
}
