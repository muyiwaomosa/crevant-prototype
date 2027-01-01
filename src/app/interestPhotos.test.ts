// Every interest tile in first run has a photograph (founder, Dec 31, 2026), and every file exists.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { interestPhoto } from './interestPhotos'

const ROOT = join(__dirname, '../..')
const migrations = readdirSync(join(ROOT, 'supabase/migrations')).map((f) => readFileSync(join(ROOT, 'supabase/migrations', f), 'utf8'))
const seed = migrations.map((sql) => /insert into social\.topics[^;]*?values([^;]+);/i.exec(sql)?.[1]).find(Boolean) ?? ''
const slugs = [...seed.matchAll(/\(\s*'([a-z_]+)'\s*,/g)].map((m) => m[1])

it('each interest the database offers has its own picture', () => {
  expect(slugs.length).toBeGreaterThanOrEqual(17)
  const pictures = slugs.map((s) => interestPhoto(s))
  expect(slugs.filter((_, i) => !pictures[i])).toEqual([])
  expect(new Set(pictures).size).toBe(slugs.length)
  for (const p of pictures) expect(existsSync(join(ROOT, 'public', p!)), p).toBe(true)
})
