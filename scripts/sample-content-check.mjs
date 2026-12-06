#!/usr/bin/env node
// SP-ACT-001: the automated pre-review checks for sample creator content
// (docs/sp-act-001/content/REVIEW.md, "Repetition checks"), run over the whole
// inventory in docs/sp-act-001/content/batches/, not one batch at a time.
//
//   node scripts/sample-content-check.mjs [--content docs/sp-act-001/content] [--threshold 0.2]
//
// Refuses (exit 1, listing every problem) unless: every batch parses and has the
// batch fields; keys are unique across all batches and follow the key pattern;
// creators have schedules, topics are int.<creator>, purposes are pur.* ids;
// seeds are 6 per creator and day posts are exactly slot 1 and slot 2 per
// creator per day, each day in one batch only; bodies are 1 to 2,000
// characters with no banned pattern; no two bodies are equal after
// normalising; no pair of bodies has a word-trigram Jaccard similarity above
// the threshold; no four-word opening is shared by two creators or used more
// than twice by one (series labels excepted); every day post has a row in
// its creator's plan, and no plan repeats a working title. It complements,
// and does not replace, the loader's own checks (scripts/db/sample-content-load.mjs).
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const MAX_BODY = 2000
export const PURPOSES = new Set(['pur.educate', 'pur.equip', 'pur.inspire', 'pur.express', 'pur.connect', 'pur.entertain', 'pur.ask'])

// REVIEW.md check 4: points, rewards, earning, Clique, Splitpost, hashtags,
// percentages, "studies show", credentials, cure or treatment words, investment
// words, links, and a short list of brand names (ones that are also ordinary
// words, such as apple or windows, are left to the reviewer).
export const BANNED = [
  ['points', /\bpoints\b/i], ['rewards', /\brewards?\b/i], ['earning', /\bearn(s|ed|ing|ings)?\b/i],
  ['Clique', /\bclique\b/i], ['Boost', /\bboost\b/i], ['Splitpost', /splitpost/i], ['hashtag', /(^|\s)#\w/],
  ['percentage', /%|\bper ?cent\b/i], ['studies show', /\b(studies|research) (show|shows|prove|proves|suggest)\b/i],
  ['credential', /\b(certified|licen[cs]ed|qualified (coach|trainer|therapist)|as an? (doctor|nurse|therapist|dietitian|nutritionist|lawyer|accountant|financial advisor|personal trainer))\b|\bDr\.(?=\s)/i],
  ['testimonial', /(?<!\bnot )\b(changed my life|life[- ]changing)\b/i], ['guarantee', /\bguarantee(d|s)?\b/i],
  ['cure or treatment', /\b(cures?|cured|treatments?|detox)\b/i],
  ['investment', /\b(invest(s|ed|ing|ment|ments|or)?|stock market|crypto\w*|dividends?|returns on)\b/i],
  ['money amount', /[$€£]\s?\d/], ['link', /https?:\/\/|www\./i],
  ['brand', /\b(google|iphone|ipad|android|samsung|microsoft|amazon|netflix|youtube|instagram|tiktok|facebook|whatsapp|spotify|nintendo|playstation|xbox|nike|adidas|ikea|starbucks|uber|airbnb|duolingo|kindle|wi-?fi|bluetooth)\b/i],
]

export const normalize = (b) => String(b).trim().replace(/\s+/g, ' ').toLowerCase()
export const words = (b) => String(b).toLowerCase().match(/[a-z0-9']+/g) ?? []
export function trigrams(b) {
  const w = words(b)
  const s = new Set()
  for (let i = 0; i + 2 < w.length; i++) s.add(`${w[i]} ${w[i + 1]} ${w[i + 2]}`)
  return s
}
export function jaccard(a, b) {
  if (!a.size || !b.size) return 0
  let inter = 0
  for (const t of a) if (b.has(t)) inter++
  return inter / (a.size + b.size - inter)
}
export const bannedIn = (body) => BANNED.filter(([, re]) => re.test(body)).map(([name]) => name)

// Plan rows ("| day | slot | series | title | angle |") and series names ("* **Name**: ...").
export function parsePlan(text) {
  const rows = []
  const series = []
  for (const line of text.split('\n')) {
    const r = line.match(/^\| (\d+) \| ([12]) \| ([^|]+) \| ([^|]+) \|/)
    if (r) rows.push({ day: Number(r[1]), slot: Number(r[2]), format: r[3].trim(), title: r[4].trim() })
    const s = line.match(/^\* \*\*(.+?)\*\*:/)
    if (s) series.push(s[1])
  }
  return { rows, series }
}

export function checkInventory({ batches, schedules, plans, threshold = 0.2 }) {
  const problems = []
  const creators = new Set(Object.keys(schedules.creators ?? {}))
  const posts = []
  for (const [file, b] of batches) {
    if (!b || typeof b !== 'object' || !Array.isArray(b.posts)) { problems.push(`${file}: not a batch (needs a posts list)`); continue }
    if (`${b.batch}.json` !== file) problems.push(`${file}: "batch" should be "${file.replace(/\.json$/, '')}"`)
    for (const f of ['approved_by', 'start_date']) if (!(f in b)) problems.push(`${file}: missing "${f}" (null until the founder approves)`)
    for (const p of b.posts) posts.push({ ...p, file })
  }

  const keys = new Map()
  const seeds = new Map()
  const slots = new Map()
  for (const p of posts) {
    const at = `${p.file} ${p.key}`
    if (keys.has(p.key)) problems.push(`${at}: key also used in ${keys.get(p.key)}`)
    keys.set(p.key, p.file)
    if (!creators.has(p.creator)) problems.push(`${at}: creator "${p.creator}" has no schedule`)
    if (p.topic !== `int.${p.creator}`) problems.push(`${at}: topic should be int.${p.creator}`)
    if (!PURPOSES.has(p.purpose)) problems.push(`${at}: purpose "${p.purpose}" is not a pur.* id`)
    if (p.slot !== 1 && p.slot !== 2) problems.push(`${at}: slot must be 1 or 2`)
    if (p.kind === 'seed') {
      if (p.day !== 0 || !new RegExp(`^${p.creator}-s0[1-6]$`).test(p.key)) problems.push(`${at}: a seed post is day 0 with key ${p.creator}-sNN`)
      seeds.set(p.creator, (seeds.get(p.creator) ?? 0) + 1)
    } else if (p.kind === 'day') {
      const want = `${p.creator}-d${String(p.day).padStart(2, '0')}-${p.slot}`
      if (!(Number.isInteger(p.day) && p.day >= 1 && p.day <= 45) || p.key !== want) problems.push(`${at}: a day post has day 1 to 45 and key ${want}`)
      const k = `${p.creator} day ${p.day}`
      slots.set(k, [...(slots.get(k) ?? []), `${p.slot}@${p.file}`])
    } else problems.push(`${at}: kind must be "seed" or "day"`)
    const body = typeof p.body === 'string' ? p.body.trim() : ''
    const n = [...body].length
    if (n < 1 || n > MAX_BODY) problems.push(`${at}: body must be 1 to ${MAX_BODY} characters (has ${n})`)
    for (const name of bannedIn(body)) problems.push(`${at}: banned pattern (${name})`)
  }
  for (const [c, n] of seeds) if (n !== 6) problems.push(`creator ${c}: ${n} seed posts (needs 6)`)
  for (const [k, s] of slots) {
    const files = new Set(s.map((x) => x.split('@')[1]))
    const sl = s.map((x) => x.split('@')[0]).sort().join(',')
    if (sl !== '1,2' || files.size !== 1) problems.push(`${k}: needs exactly slot 1 and slot 2 in one batch (has ${s.join(', ')})`)
  }

  // Exact and near duplicates across the whole inventory.
  const seen = new Map()
  for (const p of posts) {
    const n = normalize(p.body)
    if (seen.has(n)) problems.push(`${p.key}: repeats the body of ${seen.get(n)}`)
    else seen.set(n, p.key)
  }
  const tri = posts.map((p) => [p.key, trigrams(p.body)])
  let max = { score: 0, pair: null }
  for (let i = 0; i < tri.length; i++) {
    for (let j = i + 1; j < tri.length; j++) {
      const s = jaccard(tri[i][1], tri[j][1])
      if (s > max.score) max = { score: s, pair: [tri[i][0], tri[j][0]] }
      if (s > threshold) problems.push(`${tri[i][0]} and ${tri[j][0]}: trigram similarity ${s.toFixed(2)} (over ${threshold})`)
    }
  }

  // Openings: series labels are the only allowed repeat.
  const seriesOf = new Map(Object.entries(plans).map(([c, p]) => [c, p.series.map((s) => s.toLowerCase())]))
  const openings = new Map()
  for (const p of posts) {
    const first = String(p.body).trim().split('\n')[0].toLowerCase()
    if ((seriesOf.get(p.creator) ?? []).some((s) => first.startsWith(s))) continue
    const o = words(p.body).slice(0, 4).join(' ')
    openings.set(o, [...(openings.get(o) ?? []), p])
  }
  for (const [o, list] of openings) {
    const cs = new Set(list.map((p) => p.creator))
    if (cs.size > 1) problems.push(`opening "${o}" used by more than one creator: ${list.map((p) => p.key).join(', ')}`)
    else if (list.length > 2) problems.push(`opening "${o}" used ${list.length} times by ${list[0].creator}: ${list.map((p) => p.key).join(', ')}`)
  }

  // Plan alignment: every day post has a plan row; no plan repeats a title.
  for (const [c, plan] of Object.entries(plans)) {
    const titles = new Map()
    for (const r of plan.rows) {
      if (titles.has(r.title)) problems.push(`plan ${c}: title "${r.title}" on day ${titles.get(r.title)} and day ${r.day}`)
      titles.set(r.title, r.day)
    }
  }
  for (const p of posts.filter((x) => x.kind === 'day')) {
    if (!(plans[p.creator]?.rows ?? []).some((r) => r.day === p.day && r.slot === p.slot)) problems.push(`${p.key}: no row for day ${p.day} slot ${p.slot} in plans/${p.creator}.md`)
  }

  return { problems, posts, maxSimilarity: max }
}

export function loadInventory(content) {
  const dir = join(content, 'batches')
  const batches = readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => {
    try { return [f, JSON.parse(readFileSync(join(dir, f), 'utf8'))] } catch (e) { return [f, { parseError: e.message }] }
  })
  const schedules = JSON.parse(readFileSync(join(content, 'schedules.json'), 'utf8'))
  const plans = {}
  for (const c of Object.keys(schedules.creators)) {
    try { plans[c] = parsePlan(readFileSync(join(content, 'plans', `${c}.md`), 'utf8')) } catch { plans[c] = { rows: [], series: [] } }
  }
  return { batches, schedules, plans }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2)
  const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt }
  const content = opt('--content', fileURLToPath(new URL('../docs/sp-act-001/content', import.meta.url)))
  const threshold = Number(opt('--threshold', '0.2'))
  const inv = loadInventory(content)
  const { problems, posts, maxSimilarity } = checkInventory({ ...inv, threshold })
  const perFile = inv.batches.map(([f, b]) => `${f} ${b.posts?.length ?? 'unreadable'}`).join(', ')
  process.stderr.write(`${posts.length} posts (${perFile}); highest trigram similarity ${maxSimilarity.score.toFixed(3)} (${maxSimilarity.pair?.join(' / ') ?? 'n/a'})\n`)
  if (problems.length) {
    process.stderr.write(`Refused: ${problems.length} problem(s):\n${problems.map((p) => `  - ${p}`).join('\n')}\n`)
    process.exit(1)
  }
  process.stderr.write('OK: no problems.\n')
}
