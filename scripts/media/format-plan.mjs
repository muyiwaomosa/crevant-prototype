// Chooses which sample posts are photo posts and which stay text (founder decision, Dec 8, 2026):
// 1,478 photo and 634 text across the 2,112 posts (70:30), 92 photo and 40 text among the 132 opening
// posts, the mix varied by subject, and the posts chosen by relevance (how-to and personal posts before
// questions). Deterministic: the same content always gives the same plan.
//
//   node scripts/media/format-plan.mjs            writes docs/sp-act-001/media/format-plan.json and prints a summary
//   node scripts/media/format-plan.mjs --check    exits 1 unless the committed plan matches
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const DIR = 'docs/sp-act-001/content/batches/'
const OUT = 'docs/sp-act-001/media/format-plan.json'

// Photos out of each creator's 96 posts, by how visual the subject is. Sums to 1,478.
export const TOTAL = {
  food: 86, style: 84, travel: 84, art: 84, fitness: 76, sports: 76, music: 69, family: 69,
  books: 69, community: 69, gaming: 65, film: 65, wellness: 65, tech: 61, stories: 61,
  learning: 59, growth: 58, faith: 58, career: 56, comedy: 56, money: 54, relationships: 54,
}
// Photos among each creator's 6 opening posts. Sums to 92.
export const OPENING = {
  food: 5, style: 5, travel: 5, art: 5, fitness: 5, sports: 5, music: 5, family: 5,
  books: 4, community: 4, gaming: 4, film: 4, wellness: 4, tech: 4, stories: 4, learning: 4, growth: 4, faith: 4,
  career: 3, comedy: 3, money: 3, relationships: 3,
}
// The 22 openers (-s01) are already published, and members may have read them. A photo is added only where
// the introduction describes a concrete scene the picture can show; the others stay text.
export const PUBLISHED_PHOTO = new Set(['food', 'music', 'art', 'style', 'travel', 'sports', 'books', 'gaming'])
// How well a post's purpose suits a photo.
const PURPOSE = { 'pur.equip': 5, 'pur.express': 4, 'pur.entertain': 4, 'pur.inspire': 3, 'pur.educate': 2, 'pur.connect': 1, 'pur.ask': 0 }

const posts = readdirSync(DIR).flatMap((f) => JSON.parse(readFileSync(DIR + f, 'utf8')).posts.map((p) => ({ ...p, batch: f.replace(/\.json$/, '') })))
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0)
if (posts.length !== 2112 || sum(TOTAL) !== 1478 || sum(OPENING) !== 92) throw new Error(`totals: ${posts.length} posts, ${sum(TOTAL)} photo, ${sum(OPENING)} opening photo`)

const tie = (k) => createHash('sha256').update(k).digest('hex')
// A question ("what's yours?") reads naturally as text even under a how-to purpose.
const score = (p) => (PURPOSE[p.purpose] ?? 0) * 10 - (/\?\s*$/.test(p.body.trim()) ? 15 : 0) - (/^(honest question|quick question|question)/i.test(p.body.trim()) ? 10 : 0)
const pick = (list, n) => new Set([...list].sort((a, b) => score(b) - score(a) || (tie(a.key) < tie(b.key) ? -1 : 1)).slice(0, n).map((p) => p.key))

const plan = {}
for (const creator of Object.keys(TOTAL)) {
  const mine = posts.filter((p) => p.creator === creator)
  if (mine.length !== 96) throw new Error(`${creator}: ${mine.length} posts`)
  const opener = mine.find((p) => p.key === `${creator}-s01`)
  const opening = mine.filter((p) => p.kind === 'seed' && p !== opener)
  const rest = mine.filter((p) => p.kind !== 'seed')
  const openerPhoto = PUBLISHED_PHOTO.has(creator)
  const photos = new Set([...(openerPhoto ? [opener.key] : []), ...pick(opening, OPENING[creator] - (openerPhoto ? 1 : 0)),
                          ...pick(rest, TOTAL[creator] - OPENING[creator])])
  for (const p of mine) plan[p.key] = photos.has(p.key) ? 'photo' : 'text'
}

const keys = Object.keys(plan).sort()
const json = JSON.stringify({ generated_by: 'scripts/media/format-plan.mjs', photo: keys.filter((k) => plan[k] === 'photo').length, text: keys.filter((k) => plan[k] === 'text').length, formats: Object.fromEntries(keys.map((k) => [k, plan[k]])) }, null, 1) + '\n'
if (process.argv.includes('--check')) {
  if (readFileSync(OUT, 'utf8') !== json) { console.error('format plan out of date: run node scripts/media/format-plan.mjs'); process.exit(1) }
  console.log('format plan up to date')
} else {
  writeFileSync(OUT, json)
  const seed = posts.filter((p) => p.kind === 'seed')
  const sp = seed.filter((p) => plan[p.key] === 'photo')
  console.log(`all: ${keys.filter((k) => plan[k] === 'photo').length} photo, ${keys.filter((k) => plan[k] === 'text').length} text; opening: ${sp.length} photo, ${seed.length - sp.length} text`)
  console.log(`published openers (s01) as photo: ${seed.filter((p) => p.key.endsWith('-s01') && plan[p.key] === 'photo').map((p) => p.creator).join(', ')}`)
  const byPurpose = {}
  for (const p of posts) { const k = `${p.purpose} ${plan[p.key]}`; byPurpose[k] = (byPurpose[k] || 0) + 1 }
  console.log(byPurpose)
}
