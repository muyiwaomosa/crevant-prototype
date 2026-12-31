import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { adPlaces, adRows, adSite, firstAd, isAdAddress, TEST_ADS } from './testAds'
import { adMoney } from './adTestResults'

const posts = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`)
const none = new Set<string>()

describe('where test ads go', () => {
  it('one after every 5 posts, never after the last', () => {
    expect(adPlaces(posts(4), 0, none, false, 5)).toEqual([])
    expect(adPlaces(posts(5), 0, none, false, 5)).toEqual([])
    expect(adPlaces(posts(5), 0, none, true, 5)).toEqual(['p5'])
    expect(adPlaces(posts(16), 0, none, false, 5)).toEqual(['p5', 'p10', 'p15'])
  })
  it('follows how often the founder set', () => {
    expect(adPlaces(posts(12), 0, none, true, 3)).toEqual(['p3', 'p6', 'p9', 'p12'])
    expect(adPlaces(posts(12), 0, none, true, 10)).toEqual(['p10'])
  })
  it('counts the Clique posts above, and still lets a post of the list go first', () => {
    expect(adPlaces(posts(12), 2, none, true, 5)).toEqual(['p3', 'p8'])
    expect(adPlaces(posts(8), 9, none, true, 5)).toEqual(['p1', 'p6'])
  })
  it('one already reached stays where it is when a post above folds away', () => {
    const left = posts(12).filter((p) => p !== 'p2')
    expect(adPlaces(left, 0, none, true, 5)).toEqual(['p6', 'p11'])
    expect(adPlaces(left, 0, new Set(['p5']), true, 5)).toEqual(['p5', 'p10'])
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
  it('works each way of paying out on its own, with the price that reaches CA$10', () => {
    const m = adMoney({ viewed: 200, clicks: 2, contentViewsAds: 1000 }, 6, 0.5)!
    expect(m.adsPer1000).toBeCloseTo(200)
    expect(m.cpm.perThousand).toBeCloseTo(1.2)
    expect(m.cpm.needed).toBeCloseTo(50)
    expect(m.cpc.perThousand).toBeCloseTo(1)
    expect(m.cpc.needed).toBeCloseTo(5)
  })
  it('has no price to name without a click, and says nothing before there are content views', () => {
    expect(adMoney({ viewed: 200, clicks: 0, contentViewsAds: 1000 }, 6, 1)!.cpc).toEqual({ perThousand: 0, needed: null })
    expect(adMoney({ viewed: 10, clicks: 1, contentViewsAds: 0 }, 6, 1)).toBeNull()
  })
})

describe('managed test ads', () => {
  it('start after the last one seen, so the same one never comes twice running', () => {
    expect(firstAd(['a', 'b', 'c'], 'a', 0)).toBe(1)
    expect(firstAd(['a', 'b', 'c'], 'c', 0.9)).toBe(0)
    expect(firstAd(['a', 'b', 'c'], null, 0.5)).toBe(1)
    expect(firstAd(['a', 'b', 'c'], 'gone', 0.99)).toBe(2)
    expect(firstAd(['a'], 'a', 0.5)).toBe(0)
  })
  it('go after full rows of the Discover grid, at least that many posts apart, never last and never where something else is', () => {
    expect(adRows(18, true, 5)).toEqual([6, 12, 18])
    expect(adRows(18, false, 5)).toEqual([6, 12])
    expect(adRows(18, true, 5, 12)).toEqual([6, 15])
    expect(adRows(18, true, 3)).toEqual([3, 6, 9, 12, 15, 18])
    expect(adRows(5, false, 5)).toEqual([])
    expect(adRows(40, false, 30)).toEqual([30])
  })
  it('open only plain addresses', () => {
    expect(isAdAddress('https://www.pesa.co/')).toBe(true)
    for (const bad of ['http://www.pesa.co/', 'https://www.pesa.co/?ref=ada', 'https://www.pesa.co/#a', 'https://ada@pesa.co/', 'javascript:alert(1)', '//pesa.co']) expect(isAdAddress(bad)).toBe(false)
    expect(adSite('https://www.pesa.co/')).toBe('pesa.co')
  })
})
