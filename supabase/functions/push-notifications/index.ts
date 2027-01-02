// Supabase Edge Function: push-notifications, the phone notifications worker (docs/PUSH-NOTIFICATIONS.md).
// NOT DEPLOYED: deploying it is a separate founder approval (pushNotificationsFunctionApproved in
// config/member-production.json for member Production). Even deployed, it sends nothing while the database switch
// push_notifications is off.
//
// Only the schedule calls it (POST /push-notifications/run with the worker key); members never do. It refuses to run
// in any project other than those ../_shared/policy.ts allows. Every response carries X-Splitpost-Build.
//
// Environment (function secrets; never in the repository, GitHub or Vercel):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY   provided by Supabase
//   PUSH_WORKER_KEY     at least 32 characters; the same value is in Vault as push_worker_key for the schedule
//   VAPID_PUBLIC_KEY    the sender's key pair (node scripts/push-keys.mjs makes one). Changing it means every
//   VAPID_PRIVATE_KEY   member's browser registers again the next time they open Splitpost.
import { handle, type Deps, type RpcResult } from './handler.ts'
import { vapidKeys, type Vapid } from './webpush.ts'
import { BUILD_HEADER, BUILD_ID, memberFunctionRole, refusalReason } from '../_shared/policy.ts'

const env = (k: string) => (Deno.env.get(k) ?? '').trim()
const url = env('SUPABASE_URL').replace(/\/+$/, '')
const service = env('SUPABASE_SERVICE_ROLE_KEY')
const workerKey = env('PUSH_WORKER_KEY')
const role = memberFunctionRole(url)
const log = (event: string, detail: Record<string, string | number | boolean> = {}) => console.log(JSON.stringify({ fn: 'push-notifications', event, ...detail }))
const vapid: Vapid | null = await vapidKeys(env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY')).catch(() => null)
const configured = role !== null && service !== '' && workerKey.length >= 32 && vapid !== null
if (!configured) log('refusing_to_run', { reason: role === null ? refusalReason(url) : 'missing or mismatched keys' })

async function rpc(fn: string, body: Record<string, unknown>): Promise<RpcResult> {
  try {
    const res = await fetch(`${url}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const text = await res.text()
    if (!res.ok) return { ok: false, status: res.status, code: 'rpc_failed' }
    return { ok: true, data: text ? JSON.parse(text) : null }
  } catch {
    return { ok: false, status: 503, code: 'unavailable' }
  }
}

function deps(v: Vapid): Deps {
  return {
    serviceRpc: rpc,
    async post(endpoint, headers, body) {
      try {
        // Never follows a redirect: the message goes to the push service or nowhere.
        const res = await fetch(endpoint, { method: 'POST', headers, body, redirect: 'manual', signal: AbortSignal.timeout(5000) })
        await res.body?.cancel()
        return res.status
      } catch {
        return 0
      }
    },
    async sign(bucket, paths, seconds) {
      try {
        // Only the two media buckets, spelled out.
        const res = await fetch(`${url}/storage/v1${bucket === 'post-videos' ? '/object/sign/post-videos' : '/object/sign/post-photos'}`, {
          method: 'POST', headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ expiresIn: seconds, paths }), signal: AbortSignal.timeout(3000),
        })
        if (!res.ok) {
          await res.body?.cancel()
          return null
        }
        const out: Record<string, string> = {}
        for (const r of (await res.json()) as Array<{ path?: string; signedURL?: string | null; error?: string | null }>) {
          if (r.path && r.signedURL && !r.error) out[r.path] = `${url}/storage/v1${r.signedURL}`
        }
        return out
      } catch {
        return null
      }
    },
    vapid: v,
    workerKeyMatches(presented) {
      if (workerKey.length < 32 || presented.length !== workerKey.length) return false
      let diff = 0
      for (let i = 0; i < workerKey.length; i++) diff |= workerKey.charCodeAt(i) ^ presented.charCodeAt(i)
      return diff === 0
    },
    now: () => Date.now(),
    log,
  }
}

Deno.serve(async (req) => {
  const respond = (res: Response) => {
    res.headers.set(BUILD_HEADER, BUILD_ID)
    res.headers.set('X-Content-Type-Options', 'nosniff')
    return res
  }
  const error = (status: number, code: string) => respond(new Response(JSON.stringify({ error: code }), { status, headers: { 'Content-Type': 'application/json' } }))
  if (!configured || !vapid) return error(503, 'unavailable')
  const action = new URL(req.url).pathname.split('/').filter(Boolean).pop() ?? ''
  try {
    return respond(await handle(req, action, deps(vapid)))
  } catch {
    log('unexpected_error')
    return error(500, 'unknown')
  }
})
