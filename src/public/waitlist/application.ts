// SP-PRODUCT-005A: the pilot waitlist application's questions and their labels (founder decisions of Dec 18, 2026;
// docs/sp-product-005/WAITLIST-DESIGN.md). The codes come from the server function's own list
// (supabase/functions/join-waitlist/application.ts), which the database repeats (20270129100000), so the form can
// never offer an answer the server refuses; waitlist.test.tsx checks every code has exactly one label.
//
// The answers are for recruiting the pilot cohorts only. They never become an account type: everyone who joins
// Splitpost gets the same membership.
import {
  AUDIENCE_SIZES,
  CONTENT_INTERESTS,
  COUNTRY_CODES,
  FEEDBACK,
  HEARD_VIA,
  MOTIVATION_MAX,
  PARTICIPATION,
  PLATFORMS,
  PUBLISHING_FREQUENCIES,
  REQUIRES_CREATOR_ANSWERS,
  SHOWS_CREATOR_QUESTIONS,
  PROFILE_URL_MAX,
  foldMotivation,
  motivationOk,
  normaliseProfileUrl,
} from '../../../supabase/functions/join-waitlist/application'

export {
  AUDIENCE_SIZES, CONTENT_INTERESTS, COUNTRY_CODES, FEEDBACK, HEARD_VIA, MOTIVATION_MAX, PARTICIPATION, PLATFORMS, PROFILE_URL_MAX,
  PUBLISHING_FREQUENCIES, REQUIRES_CREATOR_ANSWERS, SHOWS_CREATOR_QUESTIONS, foldMotivation, motivationOk, normaliseProfileUrl,
}

export const FORM_HEADLINE = 'Be among the first to experience Splitpost.'
export const FORM_SUBLINE = 'Join a community where meaningful participation is rewarded.'

export const PARTICIPATION_LABELS: Record<(typeof PARTICIPATION)[number], string> = {
  creating: 'Primarily creating content',
  supporting: 'Primarily discovering and supporting creators',
  both: 'Both creating and supporting creators',
  exploring: 'Exploring becoming a creator',
}

/** The member topic labels (social.topics, 20261123000000), without faith. */
export const INTEREST_LABELS: Record<(typeof CONTENT_INTERESTS)[number], string> = {
  food: 'Food & cooking',
  money: 'Money & business',
  tech: 'Tech',
  learning: 'Learning',
  music: 'Music',
  film: 'Film & TV',
  comedy: 'Comedy',
  gaming: 'Gaming',
  art: 'Art & design',
  style: 'Fashion & beauty',
  books: 'Books & writing',
  fitness: 'Fitness',
  sports: 'Sports',
  wellness: 'Health & wellness',
  travel: 'Travel',
  family: 'Family & parenting',
}

export const PLATFORM_LABELS: Record<(typeof PLATFORMS)[number], string> = {
  youtube: 'YouTube',
  tiktok: 'TikTok',
  instagram: 'Instagram',
  twitch: 'Twitch',
  x: 'X',
  facebook: 'Facebook',
  podcast: 'Podcast',
  newsletter: 'Newsletter or blog',
  other: 'Other',
}

export const AUDIENCE_LABELS: Record<(typeof AUDIENCE_SIZES)[number], string> = {
  under_1k: 'Under 1,000',
  '1k_5k': '1,000 to 4,999',
  '5k_10k': '5,000 to 9,999',
  '10k_50k': '10,000 to 49,999',
  '50k_100k': '50,000 to 99,999',
  '100k_500k': '100,000 to 499,999',
  '500k_plus': '500,000 or more',
}

export const FREQUENCY_LABELS: Record<(typeof PUBLISHING_FREQUENCIES)[number], string> = {
  daily: 'Daily',
  several_weekly: 'A few times a week',
  weekly: 'Weekly',
  monthly: 'A few times a month',
  occasionally: 'Occasionally',
}

export const FEEDBACK_LABELS: Record<(typeof FEEDBACK)[number], string> = {
  yes: 'Yes',
  maybe: 'Maybe',
  no: 'No',
}

export const HEARD_VIA_LABELS: Record<(typeof HEARD_VIA)[number], string> = {
  friend: 'A friend or family member',
  creator: 'A creator I follow',
  social_media: 'Social media',
  search: 'Search',
  news: 'News or an article',
  event: 'An event',
  other: 'Somewhere else',
}

/**
 * Countries by name in English, for the select. The names come from the browser (Intl.DisplayNames); the value is
 * always the ISO code. Self-declared only: nothing here, on the server or in the database looks at the visitor's
 * network address to guess it.
 */
export function countryOptions(locale = 'en'): Array<[string, string]> {
  let names: Intl.DisplayNames | null = null
  try {
    names = new Intl.DisplayNames([locale], { type: 'region' })
  } catch {
    names = null
  }
  return COUNTRY_CODES.map((c): [string, string] => [c, names?.of(c) ?? c]).sort((a, b) => a[1].localeCompare(b[1], locale))
}

/** Emerging (under 10,000) or established (10,000 or more): how the founder balances the creator cohort. Never automatic. */
export function creatorTier(audience: string | null | undefined): 'emerging' | 'established' | null {
  if (!audience || !(AUDIENCE_SIZES as readonly string[]).includes(audience)) return null
  return ['under_1k', '1k_5k', '5k_10k'].includes(audience) ? 'emerging' : 'established'
}
