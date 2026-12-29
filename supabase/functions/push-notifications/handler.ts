// push-notifications: the worker (docs/PUSH-NOTIFICATIONS.md). Every outside call is injected (Deps), so
// handler.test.ts runs it with fakes.
//
// One pass, started every minute by the schedule with the worker key:
//   1. svc_push_claim: while the push_notifications switch is off it answers "off" and nothing is sent. On, it returns
//      each member's messages and browsers; the database decides who hears what (quiet hours, choices, blocks, the
//      daily summary) and records the claim first, so a pass that fails sends less, never twice.
//   2. Each message is encrypted for each browser and posted to that browser's own push service.
//   3. svc_push_gone forgets browsers their push service says are gone (404 or 410).
// Nothing here logs a name, a word, an address or a key: only counts.
import { encrypt, pushEndpointOk, vapidHeader, type Target, type Vapid } from './webpush.ts'

export type RpcResult = { ok: true; data: unknown } | { ok: false; status: number; code: string }

export interface Deps {
  serviceRpc(fn: string, body: Record<string, unknown>): Promise<RpcResult>
  /** Posts one encrypted message; resolves to the push service's status, or 0 when it could not be reached. */
  post(endpoint: string, headers: Record<string, string>, body: Uint8Array<ArrayBuffer>): Promise<number>
  vapid: Vapid
  /** True only for the exact worker key (constant time). */
  workerKeyMatches(presented: string): boolean
  now(): number
  log(event: string, detail?: Record<string, string | number | boolean>): void
}

export const WORKER_KEY_HEADER = 'x-push-worker-key'
/** Who sends the messages, for the push services (RFC 8292). */
export const SUBJECT = 'https://app.splitpost.ca'
/** A phone that stays off longer than this misses the message; it is in Activity. */
export const TTL_SECONDS = 4 * 3600
/** Stop starting sends after this long, so the schedule's 20 second call returns in time. */
export const RUN_BUDGET_MS = 12_000
const AT_ONCE = 20

interface Message { title: string; body: string; url: string; tag: string; silent: boolean }
interface Device extends Target { id: string }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function readSends(data: unknown): Array<{ device: Device; message: Message }> {
  if (!isObj(data) || !Array.isArray(data.sends)) return []
  const out: Array<{ device: Device; message: Message }> = []
  for (const s of data.sends) {
    if (!isObj(s) || !Array.isArray(s.devices) || !Array.isArray(s.messages)) continue
    for (const m of s.messages) {
      if (!isObj(m) || typeof m.title !== 'string' || typeof m.body !== 'string' || typeof m.url !== 'string' || typeof m.tag !== 'string') continue
      for (const d of s.devices) {
        if (!isObj(d) || typeof d.id !== 'string' || typeof d.endpoint !== 'string' || typeof d.p256dh !== 'string' || typeof d.auth !== 'string') continue
        out.push({ device: { id: d.id, endpoint: d.endpoint, p256dh: d.p256dh, auth: d.auth }, message: { title: m.title, body: m.body, url: m.url, tag: m.tag, silent: m.silent === true } })
      }
    }
  }
  return out
}

export async function run(deps: Deps): Promise<Response> {
  const started = deps.now()
  const claim = await deps.serviceRpc('svc_push_claim', { p_public_key: deps.vapid.publicKey })
  if (!claim.ok || !isObj(claim.data) || typeof claim.data.state !== 'string') {
    deps.log('claim_failed', { status: claim.ok ? 200 : claim.status })
    return json(503, { error: 'unavailable' })
  }
  const queue = readSends(claim.data)
  const counts = { sent: 0, failed: 0, gone: 0, late: 0 }
  const gone = new Set<string>()
  // One signature per push service and pass.
  const signatures = new Map<string, Promise<string>>()
  const send = async ({ device, message }: { device: Device; message: Message }) => {
    if (gone.has(device.id)) return
    if (deps.now() - started > RUN_BUDGET_MS) {
      counts.late++
      return
    }
    try {
      // Checked by the database when the browser was registered, and again here: requests go nowhere else.
      if (!pushEndpointOk(device.endpoint)) throw new Error('address')
      const origin = new URL(device.endpoint).origin
      if (!signatures.has(origin)) signatures.set(origin, vapidHeader(deps.vapid, device.endpoint, SUBJECT, deps.now()))
      const headers: Record<string, string> = {
        Authorization: await signatures.get(origin)!, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
        TTL: String(TTL_SECONDS), Urgency: 'normal',
      }
      // Still waiting for the phone: a newer message about the same thing takes its place.
      if (/^[A-Za-z0-9_-]{1,32}$/.test(message.tag)) headers.Topic = message.tag
      const status = await deps.post(device.endpoint, headers, await encrypt(JSON.stringify(message), device))
      if (status === 404 || status === 410) {
        gone.add(device.id)
        counts.gone++
      } else if (status >= 200 && status < 300) counts.sent++
      else counts.failed++
    } catch {
      counts.failed++
    }
  }
  let next = 0
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, async () => {
    while (next < queue.length) await send(queue[next++])
  }))
  if (gone.size > 0) {
    const r = await deps.serviceRpc('svc_push_gone', { p_devices: [...gone] })
    if (!r.ok) deps.log('gone_failed', { status: r.status })
  }
  if (queue.length > 0) deps.log('pass', { ...counts })
  return json(200, { state: claim.data.state, ...counts })
}

export async function handle(req: Request, action: string, deps: Deps): Promise<Response> {
  if (action !== 'run') return json(404, { error: 'not_found' })
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' })
  if (!deps.workerKeyMatches(req.headers.get(WORKER_KEY_HEADER) ?? '')) return json(401, { error: 'not_signed_in' })
  return await run(deps)
}
