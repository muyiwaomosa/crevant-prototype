// Splitpost v8.1: the curated post colour skins. Every text pair of every skin, in both app skins, is at least 4.5:1
// (WCAG AA), Auto is today's colour, and the ids are exactly the ones the server accepts (20270131600000).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { POST_SKINS, POST_SKIN_IDS, POST_SKIN_LABELS, fieldContrasts, isPostSkinId, skinField } from './postSkins'
import { V8_DARK_BLOCKS, V8_LIGHT_BLOCKS, V8_INK, V8_WHITE } from './v8Colour'

const migration = readFileSync(join(__dirname, '../../supabase/migrations/20270131600000_v81_post_extras.sql'), 'utf8')

describe('post colour skins', () => {
  it('has Auto plus eight curated skins, cobalt and seafoam (the brand) first, each labelled', () => {
    expect(POST_SKIN_IDS).toHaveLength(8)
    expect(POST_SKIN_IDS.slice(0, 2)).toEqual(['cobalt', 'seafoam'])
    for (const id of POST_SKIN_IDS) expect(POST_SKIN_LABELS[id]).toMatch(/^[A-Z][a-z]+$/)
    expect(new Set(POST_SKIN_IDS.map((id) => POST_SKINS[id].light.field)).size).toBe(8)
    expect(new Set(POST_SKIN_IDS.map((id) => POST_SKINS[id].dark.field)).size).toBe(8)
  })

  for (const id of POST_SKIN_IDS) {
    for (const skin of ['light', 'dark'] as const) {
      it(`${id} (${skin}): the text on the block, its strip and its pill is at least 4.5:1`, () => {
        const f = POST_SKINS[id][skin]
        expect([V8_WHITE, V8_INK]).toContain(f.text)
        const c = fieldContrasts(f)
        expect(c.block).toBeGreaterThanOrEqual(4.5)
        expect(c.strip).toBeGreaterThanOrEqual(4.5)
        expect(c.pill).toBeGreaterThanOrEqual(4.5)
        expect(f.hue).toBeGreaterThanOrEqual(0)
        expect(f.hue).toBeLessThanOrEqual(360)
      })
    }
  }

  it('the palette colours Auto rotates through pass too (a skin of the palette is the palette colour itself)', () => {
    for (const f of [...V8_LIGHT_BLOCKS, ...V8_DARK_BLOCKS]) expect(fieldContrasts(f).block).toBeGreaterThanOrEqual(4.5)
    expect(POST_SKINS.cobalt.light).toBe(V8_LIGHT_BLOCKS[0])
    expect(POST_SKINS.cobalt.dark).toBe(V8_DARK_BLOCKS[0])
  })

  it('Auto (no skin, an unknown one) is the colour the post had before v8.1', () => {
    const auto = V8_LIGHT_BLOCKS[2]
    expect(skinField(null, 'light', auto)).toBe(auto)
    expect(skinField(undefined, 'dark', auto)).toBe(auto)
    expect(skinField('glitter' as never, 'light', auto)).toBe(auto)
    expect(skinField('berry', 'light', auto)).toBe(POST_SKINS.berry.light)
    expect(skinField('berry', 'dark', auto)).toBe(POST_SKINS.berry.dark)
    expect(isPostSkinId('midnight')).toBe(true)
    expect(isPostSkinId('Midnight')).toBe(false)
    expect(isPostSkinId(null)).toBe(false)
  })

  it('the ids are exactly the ones social.post_extras accepts', () => {
    const check = migration.match(/skin\s+text check \(skin is null or skin in \(([^)]*)\)\)/)
    expect(check).not.toBeNull()
    const ids = [...check![1].matchAll(/'([a-z]+)'/g)].map((m) => m[1])
    expect(ids).toEqual([...POST_SKIN_IDS])
  })
})
