// The meaningful-content eligibility check (B2): short but meaningful
// captions, ordinary social posts, bare links, emoji only, hashtags only,
// mentions only and empty content; the configuration from the database.
import { describe, expect, it } from 'vitest'
import { DEFAULT_ELIGIBILITY, assessEligibility, eligibilityConfig } from './eligibility.ts'

const check = (text: string | string[], cfg = DEFAULT_ELIGIBILITY) => assessEligibility(Array.isArray(text) ? text : [text], cfg)
const reasonOf = (text: string | string[]) => {
  const e = check(text)
  return e.eligible ? 'eligible' : e.reason
}

describe('meaningful content, not a word count', () => {
  it('short but meaningful captions are eligible', () => {
    for (const t of ['New job!', 'Marathon done 🏃', 'Finally debt free', 'Baby girl arrived', 'Paid off my car', 'First sourdough loaf'])
      expect([t, reasonOf(t)]).toEqual([t, 'eligible'])
  })
  it('ordinary social posts are eligible (they are classified, usually without problems or outcomes)', () => {
    for (const t of ['Happy birthday to my sister, party tonight!', 'Good morning everyone', 'Watching the game with friends tonight',
      'Sunday brunch with the family #blessed'])
      expect([t, reasonOf(t)]).toEqual([t, 'eligible'])
  })
  it('empty and whitespace-only content: no_text', () => {
    expect(reasonOf('')).toBe('no_text')
    expect(reasonOf(['   ', '\n\t'])).toBe('no_text')
    expect(reasonOf([])).toBe('no_text')
  })
  it('bare links: link_only', () => {
    expect(reasonOf('https://example.com/some/article?id=3')).toBe('link_only')
    expect(reasonOf('www.example.com 👀')).toBe('link_only')
  })
  it('a link with a meaningful caption is eligible; a link with one word is not', () => {
    expect(reasonOf('Great read on saving for retirement https://example.com/a')).toBe('eligible')
    expect(reasonOf('Wow https://example.com/a')).toBe('too_short')
  })
  it('emoji only: emoji_only', () => {
    expect(reasonOf('🎉🎉🙌')).toBe('emoji_only')
    expect(reasonOf('❤️ 🔥 !!!')).toBe('emoji_only')
  })
  it('hashtags only: hashtags_only (hashtag words do not count by default)', () => {
    expect(reasonOf('#blessed #mondaymotivation')).toBe('hashtags_only')
    expect(reasonOf('#fitness #gym 💪')).toBe('hashtags_only')
  })
  it('mentions only, and mixtures of links, tags and mentions', () => {
    expect(reasonOf('@sam @alex')).toBe('mentions_only')
    expect(reasonOf('@sam #tbt https://example.com')).toBe('no_meaningful_words')
  })
  it('one word, fillers and function words: too_short', () => {
    for (const t of ['Wow', 'lol', 'lol lol lol', 'Same', 'omg yes', 'I am', 'Graduated!', 'so tired'])
      expect([t, reasonOf(t)]).toEqual([t, 'too_short'])
  })
  it('repeated words count once; numbers alone are not words', () => {
    expect(reasonOf('goal goal goal')).toBe('too_short')
    expect(reasonOf('2024 2025')).toBe('too_short')
  })
  it('reads every segment together (body plus photo description)', () => {
    expect(reasonOf(['Wow', 'Sunset over the harbour'])).toBe('eligible')
  })
  it('reports what it counted', () => {
    expect(check('New job!')).toEqual({ eligible: true, contentWords: 2, letters: 6 })
  })
})

describe('the configuration', () => {
  it('defaults are versioned and marked unapproved', () => {
    expect(DEFAULT_ELIGIBILITY).toMatchObject({ version: 'elig-0.1-unapproved', minContentWords: 2, minContentLetters: 6, countHashtagWords: false })
  })
  it('reads the database settings, field by field, ignoring nonsense', () => {
    expect(eligibilityConfig(null)).toEqual(DEFAULT_ELIGIBILITY)
    expect(eligibilityConfig({ min_content_words: 0, min_content_letters: -1, version: 'Bad Version!' })).toEqual(DEFAULT_ELIGIBILITY)
    const c = eligibilityConfig({ version: 'elig-0.2', min_content_words: 3, min_content_letters: 12, count_hashtag_words: true, extra_ignored_words: ['Giveaway', 5] })
    expect(c).toEqual({ version: 'elig-0.2', minContentWords: 3, minContentLetters: 12, countHashtagWords: true, extraIgnoredWords: ['giveaway'] })
  })
  it('stricter settings make short captions ineligible; counting hashtag words makes hashtag posts eligible', () => {
    expect(check('New job!', eligibilityConfig({ min_content_words: 3 }))).toMatchObject({ eligible: false, reason: 'too_short' })
    expect(check('#budgeting #familyfinance', eligibilityConfig({ count_hashtag_words: true }))).toMatchObject({ eligible: true })
    expect(check('Giveaway time friends', eligibilityConfig({ extra_ignored_words: ['giveaway', 'time'] }))).toMatchObject({ eligible: false })
  })
})
