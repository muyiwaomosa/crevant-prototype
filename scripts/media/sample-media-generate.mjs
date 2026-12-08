// Generates the originals for a sample media batch with Gemini 3.1 Flash Lite Image on the PAID tier
// (founder authorization, Dec 8, 2026: test budget at most US$15 in total, paid tier only).
//
//   node scripts/media/sample-media-generate.mjs --spec <batch spec.json> --out <generated dir> [--only <name,...>]
//
// The key comes from GEMINI_API_KEY, or from the environment's network secret (the proxy then adds it; set
// GEMINI_API_KEY=proxy). EVERY request that is sent, whatever comes back (an image, a refusal, text, an error,
// a timeout, a retry), is recorded in docs/sp-act-001/media/generation-ledger.json and counted at a full image
// (US$0.0336 per 1K image, Google's published standard price on Dec 8, 2026) plus an allowance for the prompt,
// so the ledger can only overstate what Google bills. A run refuses to start, and stops, before the ledger's
// total would pass the budget, reserving every retry it might make. Retries: at most 2 more per image, only after
// a rate limit, a server error or a lost connection, with a pause. Files that already exist are skipped, so a run
// can be repeated after a stop. Output names match scripts/media/sample-media-prepare.mts.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const MODEL = 'gemini-3.1-flash-lite-image'
const PRICE_PER_IMAGE = 0.0336
const PROMPT_ALLOWANCE = 0.0014 // far above a prompt of a few hundred tokens at the published input price
const COST_PER_REQUEST = PRICE_PER_IMAGE + PROMPT_ALLOWANCE
const MAX_ATTEMPTS = 3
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

const ledger = existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER, 'utf8')) : { model: MODEL, cost_per_request_usd: COST_PER_REQUEST, budget_usd: BUDGET_USD, requests: [] }
const spent = () => ledger.requests.reduce((a, b) => a + b.usd, 0)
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
// The whole run, with every retry it could make, must fit in what is left of the budget.
const worst = spent() + todo.length * MAX_ATTEMPTS * COST_PER_REQUEST
console.log(`${todo.length} images to make; ledger so far US$${spent().toFixed(2)}; expected US$${(spent() + todo.length * COST_PER_REQUEST).toFixed(2)}, at most US$${worst.toFixed(2)} with every retry, of US$${BUDGET_USD}`)
if (worst > BUDGET_USD) fail(`this run, with its retries, could pass the US$${BUDGET_USD} budget; nothing was sent`)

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

const record = (name, attempt, outcome, extra = {}) => {
  ledger.requests.push({ batch: spec.batch, name, attempt, outcome, at: new Date().toISOString(), usd: COST_PER_REQUEST, ...extra })
  save()
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms))

let made = 0
for (const j of todo) {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    if (spent() + COST_PER_REQUEST > BUDGET_USD) fail(`stopped at the budget after ${made} images`)
    let res, body
    try {
      res = await fetch(ENDPOINT, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(120000),
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key, 'Api-Revision': '2026-05-20' },
        body: JSON.stringify({ model: MODEL, input: j.prompt, response_format: { type: 'image', mime_type: 'image/jpeg', aspect_ratio: j.ratio, image_size: '1K' } }),
      })
      body = await res.json().catch(() => ({}))
    } catch (e) {
      // Counted: the request may have reached Google before the connection was lost.
      record(j.name, attempt, `connection: ${e.name}`)
      if (attempt < MAX_ATTEMPTS) { await pause(5000 * attempt); continue }
      fail(`${j.name}: no answer after ${MAX_ATTEMPTS} attempts; ${made} made before it`)
    }
    if (!res.ok) {
      record(j.name, attempt, `HTTP ${res.status} ${body?.error?.status ?? ''}`.trim())
      if ((res.status === 429 || res.status >= 500) && attempt < MAX_ATTEMPTS) { await pause(10000 * attempt); continue }
      fail(`${j.name}: HTTP ${res.status} ${body?.error?.status ?? ''} ${String(body?.error?.message ?? '').slice(0, 160)}; ${made} made before it`)
    }
    const img = lastImage(body)
    if (!img) {
      // Counted, not retried: a declined prompt is rewritten by a person, not sent again.
      record(j.name, attempt, 'no image', { usage: body.usage ?? null })
      console.log(`no image for ${j.name} (the model declined or returned text); counted, not retried`)
      break
    }
    const bytes = Buffer.from(img.data, 'base64')
    writeFileSync(join(out, `${j.name}.jpg`), bytes)
    record(j.name, attempt, 'image', { bytes: bytes.length, usage: body.usage ?? null })
    made += 1
    console.log(`made ${j.name.padEnd(28)} ${(bytes.length / 1024).toFixed(0).padStart(5)} KB  total US$${spent().toFixed(2)}`)
    break
  }
}
const sent = ledger.requests.filter((r) => r.batch === spec.batch).length
console.log(`${made} images made from ${sent} requests in this batch so far; ledger total US$${spent().toFixed(2)} of US$${BUDGET_USD} (an upper estimate; the Google Cloud billing page is the record)`)
