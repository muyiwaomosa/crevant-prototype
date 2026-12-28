// SP-PRODUCT-005A: the pilot waitlist application's fixed lists and the server function's checks of the answers
// (founder decisions of Dec 18, 2026; docs/sp-product-005/WAITLIST-DESIGN.md). Kept free of Deno APIs so the
// tests can import it. The database (ops.join_waitlist_v3, 20270129100000) repeats every check and is the authority;
// these checks only refuse a malformed request before it reaches the database. The public form keeps its own copy
// of the lists with their labels (src/public/waitlist/application.ts); a test keeps all three in step.

/** ISO 3166-1 alpha-2, every officially assigned code (249). Self-declared by the applicant; never inferred. */
export const COUNTRY_CODES: readonly string[] = [
  'AD', 'AE', 'AF', 'AG', 'AI', 'AL', 'AM', 'AO', 'AQ', 'AR', 'AS', 'AT', 'AU', 'AW', 'AX', 'AZ', 'BA', 'BB', 'BD', 'BE',
  'BF', 'BG', 'BH', 'BI', 'BJ', 'BL', 'BM', 'BN', 'BO', 'BQ', 'BR', 'BS', 'BT', 'BV', 'BW', 'BY', 'BZ', 'CA', 'CC', 'CD',
  'CF', 'CG', 'CH', 'CI', 'CK', 'CL', 'CM', 'CN', 'CO', 'CR', 'CU', 'CV', 'CW', 'CX', 'CY', 'CZ', 'DE', 'DJ', 'DK', 'DM',
  'DO', 'DZ', 'EC', 'EE', 'EG', 'EH', 'ER', 'ES', 'ET', 'FI', 'FJ', 'FK', 'FM', 'FO', 'FR', 'GA', 'GB', 'GD', 'GE', 'GF',
  'GG', 'GH', 'GI', 'GL', 'GM', 'GN', 'GP', 'GQ', 'GR', 'GS', 'GT', 'GU', 'GW', 'GY', 'HK', 'HM', 'HN', 'HR', 'HT', 'HU',
  'ID', 'IE', 'IL', 'IM', 'IN', 'IO', 'IQ', 'IR', 'IS', 'IT', 'JE', 'JM', 'JO', 'JP', 'KE', 'KG', 'KH', 'KI', 'KM', 'KN',
  'KP', 'KR', 'KW', 'KY', 'KZ', 'LA', 'LB', 'LC', 'LI', 'LK', 'LR', 'LS', 'LT', 'LU', 'LV', 'LY', 'MA', 'MC', 'MD', 'ME',
  'MF', 'MG', 'MH', 'MK', 'ML', 'MM', 'MN', 'MO', 'MP', 'MQ', 'MR', 'MS', 'MT', 'MU', 'MV', 'MW', 'MX', 'MY', 'MZ', 'NA',
  'NC', 'NE', 'NF', 'NG', 'NI', 'NL', 'NO', 'NP', 'NR', 'NU', 'NZ', 'OM', 'PA', 'PE', 'PF', 'PG', 'PH', 'PK', 'PL', 'PM',
  'PN', 'PR', 'PS', 'PT', 'PW', 'PY', 'QA', 'RE', 'RO', 'RS', 'RU', 'RW', 'SA', 'SB', 'SC', 'SD', 'SE', 'SG', 'SH', 'SI',
  'SJ', 'SK', 'SL', 'SM', 'SN', 'SO', 'SR', 'SS', 'ST', 'SV', 'SX', 'SY', 'SZ', 'TC', 'TD', 'TF', 'TG', 'TH', 'TJ', 'TK',
  'TL', 'TM', 'TN', 'TO', 'TR', 'TT', 'TV', 'TW', 'TZ', 'UA', 'UG', 'UM', 'US', 'UY', 'UZ', 'VA', 'VC', 'VE', 'VG', 'VI',
  'VN', 'VU', 'WF', 'WS', 'YE', 'YT', 'ZA', 'ZM', 'ZW',
]

export const PARTICIPATION = ['creating', 'supporting', 'both', 'exploring'] as const
export type Participation = (typeof PARTICIPATION)[number]
/** Participation answers that show the creator questions; the first two also require them. */
export const SHOWS_CREATOR_QUESTIONS: readonly string[] = ['creating', 'both', 'exploring']
export const REQUIRES_CREATOR_ANSWERS: readonly string[] = ['creating', 'both']

/** The member topic slugs (social.topics) without faith. */
export const CONTENT_INTERESTS = [
  'food', 'money', 'tech', 'learning', 'music', 'film', 'comedy', 'gaming', 'art', 'style', 'books',
  'fitness', 'sports', 'wellness', 'travel', 'family',
] as const
export const FEEDBACK = ['yes', 'maybe', 'no'] as const
export const PLATFORMS = ['youtube', 'tiktok', 'instagram', 'twitch', 'x', 'facebook', 'podcast', 'newsletter', 'other'] as const
export const AUDIENCE_SIZES = ['under_1k', '1k_5k', '5k_10k', '10k_50k', '50k_100k', '100k_500k', '500k_plus'] as const
export const PUBLISHING_FREQUENCIES = ['daily', 'several_weekly', 'weekly', 'monthly', 'occasionally'] as const
export const HEARD_VIA = ['friend', 'creator', 'social_media', 'search', 'news', 'event', 'other'] as const

export const MOTIVATION_MAX = 280
export const PROFILE_URL_MAX = 200

/** The answers as the database receives them. */
export interface ApplicationAnswers {
  country: string
  participation: Participation
  contentInterests: string[]
  motivation: string
  feedbackWilling: string
  platform: string | null
  audienceSize: string | null
  publishingFrequency: string | null
  creatorProfileUrl: string | null
  heardVia: string | null
}

const oneOf = (list: readonly string[], v: unknown): v is string => typeof v === 'string' && list.includes(v)
const optional = (v: unknown, max: number): string | null => {
  if (v === undefined || v === null || v === '') return null
  if (typeof v !== 'string' || v.length > max) throw new Error('shape')
  return v.trim() || null
}

/** Folds whitespace runs (line breaks included) to one space and trims, as the database does. */
export function foldMotivation(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** Plain short text: 1 to 280 characters after folding, no control characters, no < or >. */
export function motivationOk(text: string): boolean {
  const t = foldMotivation(text)
  // eslint-disable-next-line no-control-regex
  return [...t].length >= 1 && [...t].length <= MOTIVATION_MAX && !/[\u0000-\u001f\u007f<>]/.test(t)
}

/** The same rule as ops.waitlist_profile_url_ok. */
const PROFILE_URL = /^https:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:[0-9]{1,5})?([/?#][^\s\u0000-\u001f\u007f<>"'`\\]*)?$/

/**
 * A public https profile link, normalised by the URL parser (lowercase host, encoded path), or null when it can't
 * be one: another scheme, credentials, a bare host, or longer than 200 characters.
 */
export function normaliseProfileUrl(raw: string): string | null {
  const text = raw.trim()
  if (!text || text.length > PROFILE_URL_MAX) return null
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null
  const href = url.href
  return href.length >= 12 && href.length <= PROFILE_URL_MAX && PROFILE_URL.test(href) ? href : null
}

/**
 * Reads and checks the application answers from the browser's JSON. Throws 'shape' for anything the database
 * would refuse, so a malformed request never reaches it. Creator answers from someone who isn't creating, both
 * or exploring are refused rather than dropped, as the database does.
 */
export function readApplication(input: Record<string, unknown>): ApplicationAnswers {
  const country = typeof input.country === 'string' ? input.country.trim().toUpperCase() : ''
  if (!COUNTRY_CODES.includes(country)) throw new Error('shape')
  if (!oneOf(PARTICIPATION, input.participation)) throw new Error('shape')
  const participation = input.participation as Participation
  const raw = input.contentInterests
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > CONTENT_INTERESTS.length || raw.some((i) => !oneOf(CONTENT_INTERESTS, i))) {
    throw new Error('shape')
  }
  const contentInterests = [...new Set(raw as string[])].sort()
  if (typeof input.motivation !== 'string' || input.motivation.length > 2000 || !motivationOk(input.motivation)) throw new Error('shape')
  const motivation = foldMotivation(input.motivation)
  if (!oneOf(FEEDBACK, input.feedbackWilling)) throw new Error('shape')
  const heardVia = optional(input.heardVia, 20)
  if (heardVia !== null && !oneOf(HEARD_VIA, heardVia)) throw new Error('shape')

  const platform = optional(input.platform, 20)
  const audienceSize = optional(input.audienceSize, 20)
  const publishingFrequency = optional(input.publishingFrequency, 20)
  const rawUrl = optional(input.creatorProfileUrl, PROFILE_URL_MAX)
  const creatorProfileUrl = rawUrl === null ? null : normaliseProfileUrl(rawUrl)
  if (rawUrl !== null && creatorProfileUrl === null) throw new Error('shape')
  const anyCreator = platform !== null || audienceSize !== null || publishingFrequency !== null || creatorProfileUrl !== null
  if (anyCreator && !SHOWS_CREATOR_QUESTIONS.includes(participation)) throw new Error('shape')
  if (REQUIRES_CREATOR_ANSWERS.includes(participation) && (platform === null || audienceSize === null || publishingFrequency === null)) {
    throw new Error('shape')
  }
  if ((platform !== null && !oneOf(PLATFORMS, platform)) || (audienceSize !== null && !oneOf(AUDIENCE_SIZES, audienceSize)) ||
      (publishingFrequency !== null && !oneOf(PUBLISHING_FREQUENCIES, publishingFrequency))) {
    throw new Error('shape')
  }
  return {
    country, participation, contentInterests, motivation, feedbackWilling: input.feedbackWilling as string,
    platform, audienceSize, publishingFrequency, creatorProfileUrl, heardVia,
  }
}
