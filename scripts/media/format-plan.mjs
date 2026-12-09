// Chooses which sample posts are photo posts and which stay text (founder decision, Dec 8, 2026):
// 1,476 photo and 636 text across the 2,112 posts (about 70:30), 90 photo and 42 text among the 132 opening
// posts, the mix varied by subject, and the posts chosen by relevance (how-to and personal posts before
// questions), then the founder's named text-only posts below. Deterministic: the same content always gives
// the same plan. Gate 4 (founder, Dec 8, 2026, option A): the posts after the opening go back to text, as
// written and approved, so the plan is 90 photo and 2,022 text, photo exactly where the reviewed opening
// manifest has an approved image.
//
//   node scripts/media/format-plan.mjs            writes docs/sp-act-001/media/format-plan.json, the owner's
//                                                 03-set-formats.sql (ops.sample_set_formats) and prints a summary
//   node scripts/media/format-plan.mjs --check    exits 1 unless the committed plan and SQL match
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const DIR = 'docs/sp-act-001/content/batches/'
const OUT = 'docs/sp-act-001/media/format-plan.json'
const SQL = 'docs/sp-act-001/media/03-set-formats.sql'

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
// Founder decision, Dec 8, 2026 (Gate 2 close): these two opening posts are text-only, by name. No image
// met the standard within the opening budget, so their format changes; their text, creator and schedule do
// not. This is not a fallback: any other photo post without an image still waits for it, and a new entry
// here needs its own founder decision.
export const TEXT_BY_DECISION = { 'travel-s05': 'Gate 2: no compliant image (branded backpacks); text-only by founder decision, Dec 8, 2026', 'family-s06': 'Gate 2: no compliant image (branded key fob); text-only by founder decision, Dec 8, 2026' }
// Founder decision, Dec 8, 2026 (Gate 4, option A): the 1,386 later posts the selection made photo posts have
// no image and none will be generated, so they publish as text, the format they were written and approved in
// (R2.7). Their text, creator and schedule do not change. Photo stays only where an approved image exists.
export const LATER_POSTS_TEXT = 'Gate 4 option A: posts after the opening publish as text, as approved (founder decision, Dec 8, 2026)'
const MANIFEST = 'docs/sp-act-001/media/opening-manifest.json'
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
// Only an opening post the selection made a photo post, and never a published one, can be named.
for (const k of Object.keys(TEXT_BY_DECISION)) {
  const p = posts.find((x) => x.key === k)
  if (!p || p.kind !== 'seed' || k.endsWith('-s01') || plan[k] !== 'photo') throw new Error(`${k}: not a queued opening photo post`)
  plan[k] = 'text'
}
const openingPhotos = posts.filter((p) => p.kind === 'seed' && plan[p.key] === 'photo').length
if (openingPhotos !== 92 - Object.keys(TEXT_BY_DECISION).length) throw new Error(`opening photo posts: ${openingPhotos}`)
const laterPhotos = posts.filter((p) => p.kind !== 'seed' && plan[p.key] === 'photo')
if (laterPhotos.length !== 1386) throw new Error(`later photo posts before the Gate 4 decision: ${laterPhotos.length}`)
for (const p of laterPhotos) plan[p.key] = 'text'
// Every photo post has exactly one approved image in the reviewed manifest, and every manifest photo is a photo post.
const imaged = JSON.parse(readFileSync(MANIFEST, 'utf8')).images.filter((i) => i.type === 'photo').map((i) => i.post_key).sort()
const photoKeys = Object.keys(plan).filter((k) => plan[k] === 'photo').sort()
if (imaged.length !== new Set(imaged).size || JSON.stringify(imaged) !== JSON.stringify(photoKeys)) throw new Error('photo posts and the manifest photos differ')

const keys = Object.keys(plan).sort()
const json = JSON.stringify({ generated_by: 'scripts/media/format-plan.mjs', text_by_decision: TEXT_BY_DECISION, later_posts: LATER_POSTS_TEXT, photo: keys.filter((k) => plan[k] === 'photo').length, text: keys.filter((k) => plan[k] === 'text').length, formats: Object.fromEntries(keys.map((k) => [k, plan[k]])) }, null, 1) + '\n'
const photoN = keys.filter((k) => plan[k] === 'photo').length
const formats = JSON.stringify(Object.fromEntries(keys.map((k) => [k, plan[k]])))
if (formats.includes('$formats$')) throw new Error('the plan cannot contain the quoting tag')
const sql = [
  '-- SP-ACT-001: sets every sample post to text or photo from docs/sp-act-001/media/format-plan.json. Generated by',
  '-- scripts/media/format-plan.mjs; do not edit. Owner, SQL Editor of the target project (staging first), after',
  '-- 20270125000000 (sample media) is applied and before any image batch is applied. Only rows whose format differs',
  '-- change; running it again changes nothing.',
  `-- ${photoN} photo and ${keys.length - photoN} text; ${Object.keys(TEXT_BY_DECISION).join(' and ')} are text-only by founder decision (Dec 8, 2026);`,
  '-- the posts after the opening are text, as approved (Gate 4 option A, founder decision, Dec 8, 2026).',
  'begin;',
  `select ops.sample_set_formats('founder', $formats$${formats}$formats$::jsonb,`,
  `  'SP-ACT-001 format plan: ${photoN} photo, ${keys.length - photoN} text (format-plan.json)') as changed;`,
  'commit;',
  `-- Expected on a first run: changed ${photoN} (text is the default). Where the earlier plan (1,476 photo) was set,`,
  `-- as on staging: changed 1386 (those posts back to text). Then ops.sample_actions holds 'formats_set' with`,
  `-- photo ${photoN} and text ${keys.length - photoN}. On a second run: changed 0.`,
  '',
].join('\n')
if (process.argv.includes('--check')) {
  if (readFileSync(OUT, 'utf8') !== json || readFileSync(SQL, 'utf8') !== sql) { console.error('format plan out of date: run node scripts/media/format-plan.mjs'); process.exit(1) }
  console.log('format plan up to date')
} else {
  writeFileSync(OUT, json)
  writeFileSync(SQL, sql)
  const seed = posts.filter((p) => p.kind === 'seed')
  const sp = seed.filter((p) => plan[p.key] === 'photo')
  console.log(`all: ${keys.filter((k) => plan[k] === 'photo').length} photo, ${keys.filter((k) => plan[k] === 'text').length} text; opening: ${sp.length} photo, ${seed.length - sp.length} text`)
  console.log(`published openers (s01) as photo: ${seed.filter((p) => p.key.endsWith('-s01') && plan[p.key] === 'photo').map((p) => p.creator).join(', ')}`)
  const byPurpose = {}
  for (const p of posts) { const k = `${p.purpose} ${plan[p.key]}`; byPurpose[k] = (byPurpose[k] || 0) + 1 }
  console.log(byPurpose)
}
