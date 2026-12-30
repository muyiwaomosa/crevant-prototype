import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { adPlaces, TEST_ADS } from './testAds'
import { adMoney } from './adTestResults'

const posts = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`)
const none = new Set<string>()

describe('where test ads go', () => {
  it('one after every 5 posts, never after the last', () => {
    expect(adPlaces(posts(4), 0, none, false)).toEqual([])
    expect(adPlaces(posts(5), 0, none, false)).toEqual([])
    expect(adPlaces(posts(5), 0, none, true)).toEqual(['p5'])
    expect(adPlaces(posts(16), 0, none, false)).toEqual(['p5', 'p10', 'p15'])
  })
  it('counts the Clique posts above, and still lets a post of the list go first', () => {
    expect(adPlaces(posts(12), 2, none, true)).toEqual(['p3', 'p8'])
    expect(adPlaces(posts(8), 9, none, true)).toEqual(['p1', 'p6'])
  })
  it('one already reached stays where it is when a post above folds away', () => {
    const left = posts(12).filter((p) => p !== 'p2')
    expect(adPlaces(left, 0, none, true)).toEqual(['p6', 'p11'])
    expect(adPlaces(left, 0, new Set(['p5']), true)).toEqual(['p5', 'p10'])
  })
})

describe('the made up ads', () => {
  it('have their own ids the database takes, a picture that exists, words for it and no link', () => {
    expect(new Set(TEST_ADS.map((a) => a.id)).size).toBe(TEST_ADS.length)
    for (const a of TEST_ADS) {
      expect(a.id).toMatch(/^[a-z][a-z0-9_]{1,39}$/)
      expect(existsSync(`public${a.image}`)).toBe(true)
      expect(a.alt).not.toBe('')
      expect(JSON.stringify(a)).not.toMatch(/https?:/)
    }
  })
})

describe('what real ads would bring in', () => {
  it('works from ads per view, halves it for creators, and finds the price that reaches $10', () => {
    const m = adMoney({ seen: 200, postViews: 1000 })!
    expect(m.adsPerView).toBeCloseTo(0.2)
    expect(m.needed).toBeCloseTo(50)
    expect(m.rows[2]).toEqual({ price: 10, perThousand: expect.closeTo(2), creators: expect.closeTo(1) })
  })
  it('says nothing before there are both ads and views', () => {
    expect(adMoney({ seen: 0, postViews: 10 })).toBeNull()
    expect(adMoney({ seen: 10, postViews: 0 })).toBeNull()
  })
})
