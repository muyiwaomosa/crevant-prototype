// Supabase Edge Function: classify-posts (SP-MVP-EXT-001 WP3). FOUNDATIONS
// ONLY: not deployed, not in scripts/functions/deploy.mjs's allowlist or the
// deployment ledger. Deploying it needs the founder's approval, like
// post-media. Even deployed, it does nothing while the database switch
// content_classification is off (the gate answers "off").
//
// Only the schedule calls it (POST /classify-posts/run with the worker key);
// members never do. It refuses to run in any project other than those
// ../_shared/policy.ts allows. Every response carries X-Splitpost-Build.
//
// Environment (function secrets; never in the repository, GitHub or Vercel):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY   provided by Supabase
//   CLASSIFY_WORKER_KEY        at least 32 characters; the same value is in
//                              Vault as classify_worker_key for the schedule
//   CLASSIFY_ANTHROPIC_ENABLED '1' to allow the Anthropic adapter at all
//   ANTHROPIC_API_KEY          the provider key (not set anywhere today)
//   CLASSIFY_ANTHROPIC_MODEL   optional model id override (default: the founder's
//                              setting when it names a Claude model, else
//                              claude-haiku-5-5; D03 decides)
import { handle, type Deps, type RpcResult } from './handler.ts'
import { anthropicProvider, stubProvider } from './providers.ts'
import { BUILD_HEADER, BUILD_ID, memberFunctionRole, refusalReason } from '../_shared/policy.ts'

const env = (k: string) => (Deno.env.get(k) ?? '').trim()
const url = env('SUPABASE_URL').replace(/\/+$/, '')
const service = env('SUPABASE_SERVICE_ROLE_KEY')
const workerKey = env('CLASSIFY_WORKER_KEY')
const role = memberFunctionRole(url)
const configured = role !== null && service !== '' && workerKey.length >= 32
const log = (event: string, detail: Record<string, string | number | boolean> = {}) => console.log(JSON.stringify({ fn: 'classify-posts', event, ...detail }))
if (!configured) log('refusing_to_run', { reason: role === null ? refusalReason(url) : 'missing keys' })

async function rpc(fn: string, body: Record<string, unknown>): Promise<RpcResult> {
  try {
    const res = await fetch(`${url}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const text = await res.text()
    let data: unknown = null
    try {
      data = text ? JSON.parse(text) : null
    } catch {
      data = null
    }
    if (res.ok) return { ok: true, data }
    return { ok: false, status: res.status, code: 'rpc_failed' }
  } catch {
    return { ok: false, status: 503, code: 'unavailable' }
  }
}

const deps: Deps = {
  serviceRpc: rpc,
  providers: {
    stub: stubProvider,
    // Refused unless the flag, the key, the classification_real_provider switch, both caps and
    // shadow mode are all in place (providers.ts realProviderRefusal, and the database gate).
    anthropic: anthropicProvider({
      enabled: env('CLASSIFY_ANTHROPIC_ENABLED') === '1',
      apiKey: env('ANTHROPIC_API_KEY'),
      model: env('CLASSIFY_ANTHROPIC_MODEL') || undefined,
    }),
  },
  // Deployed code never carries a taxonomy of its own: without the database's
  // taxonomy.classifier_snapshot() (or a founder-set version) nothing is classified.
  fallbackTaxonomy: null,
  workerKeyMatches(presented) {
    if (workerKey.length < 32 || presented.length !== workerKey.length) return false
    let diff = 0
    for (let i = 0; i < workerKey.length; i++) diff |= workerKey.charCodeAt(i) ^ presented.charCodeAt(i)
    return diff === 0
  },
  now: () => Date.now(),
  log,
}

Deno.serve(async (req) => {
  const headers: Record<string, string> = { [BUILD_HEADER]: BUILD_ID, 'X-Content-Type-Options': 'nosniff' }
  const respond = (res: Response) => {
    for (const [k, v] of Object.entries(headers)) res.headers.set(k, v)
    return res
  }
  if (!configured) {
    return respond(new Response(JSON.stringify({ error: 'unavailable' }), { status: 503, headers: { 'Content-Type': 'application/json' } }))
  }
  const action = new URL(req.url).pathname.split('/').filter(Boolean).pop() ?? ''
  try {
    return respond(await handle(req, action, deps))
  } catch {
    log('unexpected_error')
    return respond(new Response(JSON.stringify({ error: 'unknown' }), { status: 500, headers: { 'Content-Type': 'application/json' } }))
  }
})
