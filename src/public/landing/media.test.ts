import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SITE_MEDIA_BASE, SITE_MEDIA_FILES, SITE_PICTURES, siteMediaUrl } from './media'

// The homepage pictures (Dec 29 rebuild): a register of the files in the
// site-media bucket, never committed here. scripts/check-site-media.mjs checks
// a bucket against this register.
describe('homepage pictures (site-media bucket)', () => {
  const pictures = Object.values(SITE_PICTURES)

  it('requests every picture from the site itself, under /media/site/<version>', () => {
    expect(SITE_MEDIA_BASE).toBe('/media/site/v1')
    expect(siteMediaUrl('screen-home-780.webp')).toBe('/media/site/v1/screen-home-780.webp')
    // vercel.json forwards only this shape of path (scripts/vercel-headers.test.mjs).
    for (const name of Object.keys(SITE_MEDIA_FILES)) expect(siteMediaUrl(name)).toMatch(/^\/media\/site\/v\d{1,3}\/[a-z0-9-]{1,60}\.webp$/)
  })

  it('names no Supabase project or Storage address in its source (vercel.json does the forwarding)', () => {
    const src = readFileSync(join(__dirname, 'media.ts'), 'utf8')
    expect(src).not.toMatch(/[a-z0-9]{20}\.supabase\.co|storage\/v1/)
  })

  it('lists every file once, each used by a picture, small, with its size and SHA-256', () => {
    const used = pictures.flatMap((p) => p.files)
    expect(new Set(used).size).toBe(used.length)
    expect([...used].sort()).toEqual(Object.keys(SITE_MEDIA_FILES).sort())
    for (const [name, f] of Object.entries(SITE_MEDIA_FILES)) {
      expect(name).toMatch(/^[a-z0-9-]+-\d{3,4}\.webp$/)
      expect(Number(name.match(/-(\d+)\.webp$/)![1]), name).toBe(f.width)
      expect(f.sha256, name).toMatch(/^[0-9a-f]{64}$/)
      expect(f.bytes, name).toBeLessThan(120_000)
    }
  })

  it('has the four app screens HOW and the hook show, at phone size, and the eight AI-generated photos', () => {
    const screens = pictures.filter((p) => p.kind === 'app-screen')
    expect(screens.map((p) => p.id)).toEqual(['screen-reaction', 'screen-home', 'screen-insights', 'screen-split'])
    for (const s of screens) expect(SITE_MEDIA_FILES[s.files[0]]).toMatchObject({ width: 780, height: 1688 })
    const photos = pictures.filter((p) => p.kind === 'ai-generated')
    expect(photos.map((p) => p.id)).toEqual(['original', 'reaction', 'leader', 'full-time', 'original-creator', 'frustrated', 'hustle', 'together'])
    for (const p of photos) {
      expect(p.files, p.id).toHaveLength(2)
      const [small, large] = p.files.map((f) => SITE_MEDIA_FILES[f])
      expect(small.width / small.height, p.id).toBeCloseTo(large.width / large.height, 3)
    }
  })

  it('describes each picture by what it shows, never naming a person as a member or guessing who they are', () => {
    for (const p of pictures) {
      expect(p.alt.length, p.id).toBeGreaterThan(30)
      expect(p.alt, p.id).not.toMatch(/member|user|customer|testimonial/i)
      expect(p.alt, p.id).not.toMatch(/\b(black|white|asian|african|latin[ao]?|european|indian|arab|elderly)\b/i)
    }
  })
})
