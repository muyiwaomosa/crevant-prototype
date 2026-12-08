// Generates the originals for a sample media batch with Gemini 3.1 Flash Lite Image on the PAID tier
// (founder authorization, Dec 8, 2026: test budget at most US$15 in total, paid tier only).
//
//   NODE_USE_ENV_PROXY=1 node scripts/media/sample-media-generate.mjs --spec <batch spec.json> --out <generated dir> [--only <name,...>]
//
// Authentication: by default the environment's network proxy adds the key (network secret, x-goog-api-key header),
// so the script holds no secret and sends only a placeholder the proxy replaces; GEMINI_API_KEY, when set, is used
// instead. The key is never printed or recorded. Check it first with the free model list (no image is made):
//   NODE_USE_ENV_PROXY=1 node scripts/media/sample-media-generate.mjs --check
// EVERY request that is sent, whatever comes back (an image, a refusal, text, an error,
// a timeout, a retry), is recorded in docs/sp-act-001/media/generation-ledger.json and counted at a full image
// (US$0.0336 per 1K image, Google's published standard price on Dec 8, 2026) plus an allowance for the prompt;
// any text or thinking tokens the answer reports are added at the image rate (US$30 per million, above any text
// rate), so the ledger can only overstate what Google bills. A run refuses to start, and stops, before the ledger's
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
const OUTPUT_PER_TOKEN = 30 / 1e6 // the image output rate, used for any text or thinking tokens too
const RESERVE_PER_REQUEST = 0.01 // held back per possible request for such tokens when checking a run fits
const API = 'https://generativelanguage.googleapis.com/v1beta'
const ENDPOINT = `${API}/models/${MODEL}:generateContent`

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const fail = (msg) => {
  console.error(`REFUSED: ${msg}`)
  process.exit(1)
}
const envKey = (process.env.GEMINI_API_KEY ?? '').trim()
const proxied = !envKey || envKey === 'proxy'
// Placeholder only: the proxy replaces this header with the stored key on its way to Google.
const key = proxied ? 'proxy-injected' : envKey
// Node's own fetch ignores HTTPS_PROXY unless told; without it the proxy never sees the request to add the key.
if (proxied && (process.env.HTTPS_PROXY || process.env.https_proxy) && process.env.NODE_USE_ENV_PROXY !== '1')
  fail('the key is added by the network proxy: run with NODE_USE_ENV_PROXY=1 so Node sends requests through it')
console.log(`auth: ${proxied ? 'key added by the network proxy (none held here)' : 'GEMINI_API_KEY from the environment'}`)
if (process.argv.includes('--check')) {
  // Free: lists models, makes nothing.
  const res = await fetch(`${API}/models/${MODEL}`, { headers: { 'x-goog-api-key': key }, redirect: 'error' })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) fail(`authentication check: HTTP ${res.status} ${body?.error?.status ?? ''}`)
  console.log(`authentication OK: ${body.name} (${body.displayName}), methods ${body.supportedGenerationMethods?.join(', ')}`)
  process.exit(0)
}
// Source: the finalized opening manifest (--manifest, with --batch), or a batch spec (--spec).
let spec_batch = null
const manifestFile = arg('manifest')
const spec = manifestFile ? null : JSON.parse(readFileSync(arg('spec') ?? fail('--manifest with --batch, or --spec, is required'), 'utf8'))
// The prepaid balance can be below the US$15 authorization: --budget lowers the cap, never raises it.
const budget = Math.min(BUDGET_USD, Number(arg('budget') ?? BUDGET_USD))
if (!(budget > 0)) fail('--budget must be a positive number of US dollars')
const out = arg('out') ?? fail('--out is required')
const only = arg('only') ? new Set(arg('only').split(',')) : null
mkdirSync(out, { recursive: true })

const ledger = existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER, 'utf8')) : { model: MODEL, cost_per_request_usd: COST_PER_REQUEST, budget_usd: BUDGET_USD, requests: [] }
const spent = () => ledger.requests.reduce((a, b) => a + b.usd, 0)
const save = () => writeFileSync(LEDGER, JSON.stringify(ledger, null, 1) + '\n')

// What to make: name, prompt, aspect ratio (the closest the model offers to the stored size).
const jobs = []
if (manifestFile) {
  const m = JSON.parse(readFileSync(manifestFile, 'utf8'))
  const batch = arg('batch') ?? fail('--batch is required with --manifest')
  const rows = m.images.filter((r) => r.batch === batch)
  if (!rows.length) fail(`no images for batch ${batch} in ${manifestFile}`)
  // The model makes 1K images only: a 21:9 cover (about 1584 x 672) is the one shape wide enough for the
  // 1500 x 600 stored cover without enlarging. The prompt's own "Format: ..." sentence is for ChatGPT's sizes
  // and is left out; the API's aspect ratio sets the shape. Everything else is the manifest prompt, verbatim.
  const RATIO = { avatar: '1:1', cover: '21:9', photo: '3:2' }
  for (const r of rows) jobs.push({ id: r.id, name: r.filename.replace(/\.png$/, ''), ratio: RATIO[r.type],
    prompt: r.chatgpt_prompt.replace(/^Create a photorealistic image\. Format: [^.]*\. /, 'Create a photorealistic image. '),
    reference: r.reference_avatar ? `avatar-${r.username}` : null })
  spec_batch = batch
} else for (const c of spec.creators) {
  const style = `${spec.common.photo_style} Visual identity: ${c.visual_identity}. Avoid: ${spec.common.negative}.`
  jobs.push({ name: `avatar-${c.username}`, ratio: '1:1', prompt: `${c.avatar} ${style} Fictional person, not a real individual.` })
  jobs.push({ name: `cover-${c.username}`, ratio: '21:9', prompt: `${c.cover} ${style}` })
  for (const p of c.posts) jobs.push({ name: p.key, ratio: '4:3', prompt: `${p.prompt} ${style}` })
}
const made_already = (name) => ['jpg', 'png', 'webp'].some((x) => existsSync(join(out, `${name}.${x}`)))
const todo = jobs.filter((j) => (!only || only.has(j.name)) && !made_already(j.name))
// The whole run, with every retry it could make, must fit in what is left of the budget.
const worst = spent() + todo.length * MAX_ATTEMPTS * (COST_PER_REQUEST + RESERVE_PER_REQUEST)
console.log(`${todo.length} images to make; ledger so far US$${spent().toFixed(2)}; expected US$${(spent() + todo.length * COST_PER_REQUEST).toFixed(2)}, at most US$${worst.toFixed(2)} with every retry, of US$${budget.toFixed(2)}`)
if (worst > budget) fail(`this run, with its retries, could pass the US$${budget.toFixed(2)} cap; nothing was sent`)

// The image is the last inline image part of the answer (earlier ones can be thinking drafts).
const lastImage = (body) => {
  const parts = (body?.candidates ?? []).flatMap((c) => c?.content?.parts ?? [])
  const img = parts.filter((p) => p?.inlineData?.mimeType?.startsWith('image/') && !p.thought).pop()
  return img ? { data: img.inlineData.data, mime: img.inlineData.mimeType } : null
}
// Tokens billed beyond the one 1K image: anything else in the output, thinking included.
const extraTokens = (u) => {
  if (!u) return 0
  const image = (u.candidatesTokensDetails ?? []).filter((d) => d.modality === 'IMAGE').reduce((a, d) => a + (d.tokenCount ?? 0), 0)
  const other = Math.max(0, (u.candidatesTokenCount ?? 0) - Math.max(image, 1120))
  return other + (u.thoughtsTokenCount ?? 0)
}

const record = (name, attempt, outcome, extra = {}) => {
  ledger.requests.push({ batch: spec_batch ?? spec.batch, name, attempt, outcome, at: new Date().toISOString(), usd: COST_PER_REQUEST, ...extra })
  save()
}
// Text or thinking tokens on the answer just recorded, at the image rate.
const bill = (tokens) => {
  if (!tokens) return
  const last = ledger.requests[ledger.requests.length - 1]
  last.extra_tokens = tokens
  last.usd = Number((last.usd + tokens * OUTPUT_PER_TOKEN).toFixed(6))
  save()
}
// The creator's approved profile picture, sent with prompts that show the creator, for the same face.
const refPart = (j) => {
  if (!j.reference) return []
  const f = ['png', 'jpg', 'webp'].map((x) => join(out, `${j.reference}.${x}`)).find((x) => existsSync(x))
  if (!f) fail(`${j.name} needs ${j.reference} as its reference, and it is not in ${out} yet`)
  const mime = f.endsWith('.png') ? 'image/png' : f.endsWith('.webp') ? 'image/webp' : 'image/jpeg'
  return [{ inlineData: { mimeType: mime, data: readFileSync(f).toString('base64') } }]
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms))

let made = 0
for (const j of todo) {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    if (spent() + COST_PER_REQUEST + RESERVE_PER_REQUEST > budget) fail(`stopped at the budget after ${made} images`)
    let res, body
    try {
      res = await fetch(ENDPOINT, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(120000),
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [...refPart(j), { text: j.reference ? `The attached image is the approved profile picture of this fictional person: keep the same face, hair and build. ${j.prompt}` : j.prompt }] }],
          generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: j.ratio, imageSize: '1K' } },
        }),
      })
      body = await res.json().catch(() => ({}))
    } catch (e) {
      // Counted: the request may have reached Google before the connection was lost.
      record(j.name, attempt, `connection: ${e.name}`)
      if (attempt < MAX_ATTEMPTS) { await pause(5000 * attempt); continue }
      fail(`${j.name}: no answer after ${MAX_ATTEMPTS} attempts; ${made} made before it`)
    }
    if (!res.ok) {
      // Google's own details (quota metric, limit, tier), never the key.
      const quota = (body?.error?.details ?? []).flatMap((d) => d.violations ?? []).map((v) => ({ metric: v.quotaMetric, id: v.quotaId, value: v.quotaValue }))
      record(j.name, attempt, `HTTP ${res.status} ${body?.error?.status ?? ''}`.trim(), quota.length ? { quota } : {})
      // A spent or zero quota (plan or billing) is not a passing rate limit: retrying only adds requests.
      const quotaBlock = res.status === 429 && /quota|billing/i.test(String(body?.error?.message ?? ''))
      if (quota.length) console.log(`quota: ${JSON.stringify(quota)}`)
      if ((res.status === 429 || res.status >= 500) && !quotaBlock && attempt < MAX_ATTEMPTS) { await pause(10000 * attempt); continue }
      fail(`${j.name}: HTTP ${res.status} ${body?.error?.status ?? ''} ${String(body?.error?.message ?? '').slice(0, 160)}; ${made} made before it`)
    }
    const img = lastImage(body)
    if (!img) {
      // Counted, not retried: a declined prompt is rewritten by a person, not sent again.
      record(j.name, attempt, 'no image', { usage: body.usageMetadata ?? null, finish: body?.candidates?.[0]?.finishReason ?? body?.promptFeedback?.blockReason ?? null })
      bill(extraTokens(body.usageMetadata))
      console.log(`no image for ${j.name} (the model declined or returned text); counted, not retried`)
      break
    }
    const bytes = Buffer.from(img.data, 'base64')
    const ext = img.mime === 'image/png' ? 'png' : img.mime === 'image/webp' ? 'webp' : 'jpg'
    writeFileSync(join(out, `${j.name}.${ext}`), bytes)
    record(j.name, attempt, 'image', { bytes: bytes.length, mime: img.mime, usage: body.usageMetadata ?? null })
    bill(extraTokens(body.usageMetadata))
    made += 1
    console.log(`made ${j.name.padEnd(28)} ${(bytes.length / 1024).toFixed(0).padStart(5)} KB  total US$${spent().toFixed(2)}`)
    break
  }
}
const sent = ledger.requests.filter((r) => r.batch === (spec_batch ?? spec.batch)).length
console.log(`${made} images made from ${sent} requests in this batch so far; ledger total US$${spent().toFixed(2)} of US$${budget.toFixed(2)} (an upper estimate; the Google Cloud billing page is the record)`)
