// Generates the originals for a sample media batch with Gemini 3.1 Flash Lite Image on the PAID tier
// (founder authorization, Dec 8, 2026: test budget at most US$15 in total, paid tier only).
//
//   node scripts/media/sample-media-generate.mjs --spec <batch spec.json> --out <generated dir> [--only <name,...>]
//
// The key comes from GEMINI_API_KEY, or from the environment's network secret (the proxy then adds it; set
// GEMINI_API_KEY=proxy). Every image is recorded in docs/sp-act-001/media/generation-ledger.json with its
// estimated cost (US$0.0336 per 1K image, Google's published standard price on Dec 8, 2026). A run refuses
// to start, and stops, before the ledger's total would pass the budget. Files that already exist are skipped,
// so a run can be repeated after a stop. Output names match scripts/media/sample-media-prepare.mts.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const MODEL = 'gemini-3.1-flash-lite-image'
const PRICE_PER_IMAGE = 0.0336
const BUDGET_USD = 15
const LEDGER = 'docs/sp-act-001/media/generation-ledger.json'
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions'

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const fail = (msg) => {
  console.error(`REFUSED: ${msg}`)
  process.exit(1)
}
const key = (process.env.GEMINI_API_KEY ?? '').trim()
if (!key) fail('GEMINI_API_KEY is not set (use the paid-tier key, or "proxy" when the environment adds it)')
const spec = JSON.parse(readFileSync(arg('spec') ?? fail('--spec is required'), 'utf8'))
const out = arg('out') ?? fail('--out is required')
const only = arg('only') ? new Set(arg('only').split(',')) : null
mkdirSync(out, { recursive: true })

const ledger = existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER, 'utf8')) : { model: MODEL, price_per_image_usd: PRICE_PER_IMAGE, budget_usd: BUDGET_USD, images: [] }
const spent = () => ledger.images.reduce((a, b) => a + b.usd, 0)
const save = () => writeFileSync(LEDGER, JSON.stringify(ledger, null, 1) + '\n')

// What to make: name, prompt, aspect ratio (the closest the model offers to the stored size).
const jobs = []
for (const c of spec.creators) {
  const style = `${spec.common.photo_style} Visual identity: ${c.visual_identity}. Avoid: ${spec.common.negative}.`
  jobs.push({ name: `avatar-${c.username}`, ratio: '1:1', prompt: `${c.avatar} ${style} Fictional person, not a real individual.` })
  jobs.push({ name: `cover-${c.username}`, ratio: '21:9', prompt: `${c.cover} ${style}` })
  for (const p of c.posts) jobs.push({ name: p.key, ratio: '4:3', prompt: `${p.prompt} ${style}` })
}
const todo = jobs.filter((j) => (!only || only.has(j.name)) && !existsSync(join(out, `${j.name}.jpg`)))
const projected = spent() + todo.length * PRICE_PER_IMAGE
console.log(`${todo.length} images to make; ledger so far US$${spent().toFixed(2)}; projected US$${projected.toFixed(2)} of US$${BUDGET_USD}`)
if (projected > BUDGET_USD) fail(`this run would pass the US$${BUDGET_USD} budget; nothing was generated`)

// The image is the last inline image block anywhere in the response (the API's own output_image).
const lastImage = (v) => {
  let found = null
  const walk = (x) => {
    if (Array.isArray(x)) x.forEach(walk)
    else if (x && typeof x === 'object') {
      if (x.type === 'image' && typeof x.data === 'string') found = x
      Object.values(x).forEach(walk)
    }
  }
  walk(v)
  return found
}

let made = 0
for (const j of todo) {
  if (spent() + PRICE_PER_IMAGE > BUDGET_USD) fail(`stopped at the budget after ${made} images`)
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key, 'Api-Revision': '2026-05-20' },
    body: JSON.stringify({ model: MODEL, input: j.prompt, response_format: { type: 'image', mime_type: 'image/jpeg', aspect_ratio: j.ratio, image_size: '1K' } }),
  })
  const body = await res.json().catch(() => ({}))
  // A refused request is not billed as an image; anything that returned an image is recorded.
  if (!res.ok) fail(`${j.name}: HTTP ${res.status} ${body?.error?.status ?? ''} ${String(body?.error?.message ?? '').slice(0, 160)}; ${made} made before it`)
  const img = lastImage(body)
  if (!img) {
    console.log(`no image for ${j.name} (the model declined or returned text); not recorded`)
    continue
  }
  const bytes = Buffer.from(img.data, 'base64')
  writeFileSync(join(out, `${j.name}.jpg`), bytes)
  ledger.images.push({ batch: spec.batch, name: j.name, at: new Date().toISOString(), bytes: bytes.length, usd: PRICE_PER_IMAGE, usage: body.usage ?? null })
  save()
  made += 1
  console.log(`made ${j.name.padEnd(28)} ${(bytes.length / 1024).toFixed(0).padStart(5)} KB  total US$${spent().toFixed(2)}`)
}
console.log(`${made} images made; ledger total US$${spent().toFixed(2)} of US$${BUDGET_USD} (estimate at the published price; the Google Cloud billing page is the record)`)
