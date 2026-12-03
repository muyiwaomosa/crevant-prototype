// classify-posts: the meaningful-content eligibility check (SP-MVP-EXT-001
// B2, founder direction Dec 3 section 4 "Short content and media").
//
// Replaces any word count. Decides, before any provider call and at no cost,
// whether a post's own words say enough to be worth classifying. Ineligible
// posts are stored as unclassified with a reason and are never sent to a
// provider. Pure: no network, no Deno or Node APIs (runs in the Edge Function
// and in Vitest, eligibility.test.ts).
//
// How it reads a post (all segments together: body, photo description, video caption):
//   1. Whitespace tokens are sorted into links (http, https, www), hashtags,
//      mentions, symbol-only tokens (emoji, punctuation) and word tokens.
//   2. Content words are the distinct word tokens with at least two letters
//      that are neither filler ("lol", "omg") nor function words ("the",
//      "my"). Hashtag words count only when countHashtagWords is on.
//   3. Eligible when there are at least minContentWords content words with
//      at least minContentLetters letters between them.
// Reasons when ineligible: no_text, link_only, emoji_only, hashtags_only,
// mentions_only, no_meaningful_words (only links, tags and symbols mixed) and
// too_short (some words, not enough).
//
// The thresholds are UNAPPROVED provisional values (founder decision on
// "minimum words", 14-INTEGRATION-VERIFICATION.md (e)), versioned, and can be
// changed without a deploy through intel.settings.eligibility (20270109000000),
// which the gate returns. Documented in docs/sp-mvp-ext-001/15-D03-PROVIDER-PACKAGE.md.

export interface EligibilityConfig {
  /** A label for the rule set in force, recorded with nothing else (never post text). */
  version: string
  /** Distinct content words needed (provisional: 2). */
  minContentWords: number
  /** Letters across those content words (provisional: 6). */
  minContentLetters: number
  /** Whether the words of hashtags count as content words (provisional: off). */
  countHashtagWords: boolean
  /** Extra words never counted, added to the built-in filler and function words. */
  extraIgnoredWords: readonly string[]
}

export const DEFAULT_ELIGIBILITY: EligibilityConfig = Object.freeze({
  version: 'elig-0.1-unapproved',
  minContentWords: 2,
  minContentLetters: 6,
  countHashtagWords: false,
  extraIgnoredWords: Object.freeze([]) as readonly string[],
})

export type IneligibleReason =
  | 'no_text' | 'link_only' | 'emoji_only' | 'hashtags_only' | 'mentions_only' | 'no_meaningful_words' | 'too_short'

export type Eligibility =
  | { eligible: true; contentWords: number; letters: number }
  | { eligible: false; reason: IneligibleReason; contentWords: number; letters: number }

/** Reactions and fillers: say nothing about what a post is about on their own. */
const FILLER = new Set([
  'lol', 'lmao', 'rofl', 'haha', 'hahaha', 'hehe', 'omg', 'wow', 'ok', 'okay', 'yes', 'yeah', 'yay', 'nah', 'no', 'hi', 'hey',
  'hello', 'yo', 'gm', 'gn', 'ty', 'thx', 'pls', 'plz', 'nice', 'cool', 'lit', 'mood', 'same', 'this', 'facts', 'fr', 'tbh',
  'idk', 'smh', 'ugh', 'hmm', 'oh', 'ah', 'aw', 'aww', 'xoxo', 'xo', 'love', 'like', 'wtf', 'bruh',
])
/** Function words (English, the pilot language). */
const FUNCTION_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'so', 'if', 'of', 'to', 'in', 'on', 'at', 'by', 'for', 'with', 'from', 'up', 'out',
  'as', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'it', 'its', 'it’s', "it's", 'i', 'me', 'my', 'we', 'us', 'our',
  'you', 'your', 'he', 'she', 'they', 'them', 'his', 'her', 'their', 'that', 'these', 'those', 'there', 'here', 'just',
  'too', 'very', 'all', 'any', 'some', 'not', 'do', 'does', 'did', 'have', 'has', 'had', 'will', 'can', 'get', 'got',
])

const LINK = /^(https?:\/\/|www\.)\S+$/i
const HASHTAG = /^#[\p{L}\p{N}_]+[\p{P}\p{S}]*$/u
const MENTION = /^@[\p{L}\p{N}_.]+[\p{P}\p{S}]*$/u
const WORDY = /[\p{L}\p{N}]/u

/** A config from the database (intel.settings.eligibility), falling back field by field to the defaults; nonsense never loosens the rule below one word. */
export function eligibilityConfig(raw: unknown): EligibilityConfig {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const int = (v: unknown, d: number, min: number, max: number) =>
    typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : d
  return {
    version: typeof o.version === 'string' && /^[a-z0-9][a-z0-9.-]{0,39}$/.test(o.version) ? o.version : DEFAULT_ELIGIBILITY.version,
    minContentWords: int(o.min_content_words, DEFAULT_ELIGIBILITY.minContentWords, 1, 20),
    minContentLetters: int(o.min_content_letters, DEFAULT_ELIGIBILITY.minContentLetters, 1, 200),
    countHashtagWords: typeof o.count_hashtag_words === 'boolean' ? o.count_hashtag_words : DEFAULT_ELIGIBILITY.countHashtagWords,
    extraIgnoredWords: Array.isArray(o.extra_ignored_words)
      ? o.extra_ignored_words.filter((w): w is string => typeof w === 'string' && w.length > 0 && w.length <= 40).map((w) => w.toLowerCase()).slice(0, 200)
      : DEFAULT_ELIGIBILITY.extraIgnoredWords,
  }
}

const letters = (w: string) => (w.match(/\p{L}/gu) ?? []).length

/** Whether these segments are worth a provider call. Never throws. */
export function assessEligibility(segments: readonly string[], cfg: EligibilityConfig = DEFAULT_ELIGIBILITY): Eligibility {
  const text = segments.filter((s) => typeof s === 'string').join('\n').normalize('NFKC')
  if (text.trim() === '') return { eligible: false, reason: 'no_text', contentWords: 0, letters: 0 }
  const ignored = new Set(cfg.extraIgnoredWords)
  let links = 0, tags = 0, mentions = 0, wordTokens = 0
  const content = new Set<string>()
  const consider = (raw: string) => {
    for (const w of raw.toLowerCase().match(/[\p{L}\p{N}\p{M}’']+/gu) ?? []) {
      const word = w.replace(/^['’]+|['’]+$/g, '')
      if (letters(word) < 2 || FILLER.has(word) || FUNCTION_WORDS.has(word) || ignored.has(word)) continue
      content.add(word)
    }
  }
  for (const token of text.split(/\s+/).filter(Boolean)) {
    if (LINK.test(token)) links++
    else if (HASHTAG.test(token)) {
      tags++
      if (cfg.countHashtagWords) consider(token.slice(1).replace(/_/g, ' '))
    } else if (MENTION.test(token)) mentions++
    else if (WORDY.test(token)) {
      wordTokens++
      consider(token)
    }
  }
  const n = content.size
  const l = [...content].reduce((a, w) => a + letters(w), 0)
  if (n >= cfg.minContentWords && l >= cfg.minContentLetters) return { eligible: true, contentWords: n, letters: l }
  let reason: IneligibleReason = 'too_short'
  if (wordTokens === 0 && n === 0) {
    const kinds = [links > 0, tags > 0, mentions > 0].filter(Boolean).length
    reason = kinds === 0 ? 'emoji_only' : kinds > 1 ? 'no_meaningful_words' : links > 0 ? 'link_only' : tags > 0 ? 'hashtags_only' : 'mentions_only'
  }
  return { eligible: false, reason, contentWords: n, letters: l }
}
