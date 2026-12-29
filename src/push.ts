/**
 * Phone notifications on this device: whether this browser can show them, turning them on and off, and the one offer
 * after a post goes up. The browser is asked only when the member taps "Turn on notifications"; the address it gives
 * goes to the database (app_push_device_add) and is taken back when they are turned off or the member signs out.
 * public/sw.js shows them. docs/PUSH-NOTIFICATIONS.md.
 */
import { installPlace, onComputer, openedAsApp } from './install'

export type PushDevice = { endpoint: string; p256dh: string; auth: string }
export type PushServer = {
  add(device: PushDevice, timeZone: string | null): Promise<void>
  remove(endpoint: string): Promise<void>
}

const WORKER = '/sw.js'
const canPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

/** ready: can be turned on here; install: an iPhone or iPad, where only the home screen app can; none: not in this browser. */
export function pushSupport(): 'ready' | 'install' | 'none' {
  if (canPush()) return 'ready'
  const place = installPlace(navigator.userAgent, navigator.maxTouchPoints)
  const apple = !onComputer(place) && (place === 'ipad' || place === 'in-app-ios' || place.startsWith('ios'))
  return apple && !openedAsApp() ? 'install' : 'none'
}
/** The device refuses notifications from Splitpost: only its owner can change that, in its own settings. */
export const pushBlocked = () => canPush() && Notification.permission === 'denied'

/** Which member turned them on here, and when the database last heard from this device. */
export const PUSH_KEY = 'splitpost.push'
type Mine = { member: string; at: number }
function mine(): Mine | null {
  try {
    const k = JSON.parse(window.localStorage.getItem(PUSH_KEY) ?? 'null') as Partial<Mine> | null
    return typeof k?.member === 'string' ? { member: k.member, at: typeof k.at === 'number' ? k.at : 0 } : null
  } catch {
    return null
  }
}
function setMine(m: Mine | null): void {
  try {
    if (m) window.localStorage.setItem(PUSH_KEY, JSON.stringify(m))
    else window.localStorage.removeItem(PUSH_KEY)
  } catch {
    // Without storage the next visit can't check this device by itself; Settings still shows the truth.
  }
}

async function subscription(): Promise<PushSubscription | null> {
  if (!canPush()) return null
  const reg = await navigator.serviceWorker.getRegistration('/')
  return (await reg?.pushManager.getSubscription()) ?? null
}
/** This browser's address, if notifications were turned on in it. */
export const pushEndpoint = async (): Promise<string | null> => (await subscription().catch(() => null))?.endpoint ?? null

const bytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const text = (b: ArrayBuffer | null) => (b ? btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '')
function timeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null
  } catch {
    return null
  }
}

async function subscribe(publicKey: string, server: PushServer, member: string): Promise<void> {
  await navigator.serviceWorker.register(WORKER)
  const reg = await navigator.serviceWorker.ready
  let sub = await reg.pushManager.getSubscription()
  // One made for another sender key can't be used: it starts again.
  if (sub?.options?.applicationServerKey && text(sub.options.applicationServerKey) !== publicKey) {
    await sub.unsubscribe()
    sub = null
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(publicKey) })
  await server.add({ endpoint: sub.endpoint, p256dh: text(sub.getKey('p256dh')), auth: text(sub.getKey('auth')) }, timeZone())
  setMine({ member, at: Date.now() })
}

/**
 * Turns notifications on here. Call it straight from the tap: the browser's question is the first thing it does, which
 * iPhones require. 'dismissed' when the member closed that question without answering.
 */
export async function turnOnPush(publicKey: string, server: PushServer, member: string): Promise<'on' | 'blocked' | 'dismissed'> {
  const answer = await Notification.requestPermission()
  if (answer !== 'granted') return answer === 'denied' ? 'blocked' : 'dismissed'
  await subscribe(publicKey, server, member)
  return 'on'
}
/** Turns them off here. The browser stops first, so nothing shows even if the database can't be told. */
export async function turnOffPush(server: Pick<PushServer, 'remove'>): Promise<void> {
  const sub = await subscription()
  setMine(null)
  if (!sub) return
  const { endpoint } = sub
  await sub.unsubscribe()
  await server.remove(endpoint)
}

const DAY = 24 * 60 * 60_000
/**
 * When the members area opens: a device this member turned on is kept working (a new sender key, an address the browser
 * changed, a move to another time zone), at most once a day; one another account left behind is silenced.
 */
export async function keepPush(member: string, state: () => Promise<{ publicKey: string } | null>, server: PushServer, now = Date.now()): Promise<void> {
  const m = mine()
  if (!m || !canPush()) return
  if (m.member !== member) {
    setMine(null)
    await (await subscription())?.unsubscribe()
    return
  }
  if (Notification.permission !== 'granted' || now - m.at < DAY) return
  const s = await state()
  if (s) await subscribe(s.publicKey, server, member)
}

/**
 * Before signing out: this browser is forgotten (or, signing out everywhere, all of the member's), so nothing more shows
 * on it. Never holds up signing out for more than two seconds, and never fails it.
 */
export async function leavePush(remove: (endpoint: string | null) => PromiseLike<unknown>, everywhere = false): Promise<void> {
  if (!everywhere && !mine()) return
  const work = async () => {
    const sub = await subscription().catch(() => null)
    setMine(null)
    await sub?.unsubscribe().catch(() => false)
    if (everywhere || sub) await remove(everywhere ? null : sub!.endpoint)
  }
  await Promise.race([work().catch(() => {}), new Promise((r) => setTimeout(r, 2000))])
}

/** A tapped notification while Splitpost is open: public/sw.js names the page, the app goes there. */
export function onPushOpen(go: (path: string) => void): () => void {
  if (!('serviceWorker' in navigator)) return () => {}
  const from = navigator.serviceWorker
  const l = (e: MessageEvent) => {
    const d = e.data as { type?: unknown; url?: unknown } | null
    if (d?.type === 'splitpost-open' && typeof d.url === 'string' && /^\/app(?:[/?#]|$)/.test(d.url)) go(d.url)
  }
  from.addEventListener('message', l)
  return () => from.removeEventListener('message', l)
}

/** The offer after a post goes up: "Not now" puts it off for 30 days, and the second time is the last. On this device only. */
export const PUSH_ASK_KEY = 'splitpost.push.ask'
type Asked = { put: number; until: number }
function asked(): Asked | null {
  try {
    const k = JSON.parse(window.localStorage.getItem(PUSH_ASK_KEY) ?? '{}') as Partial<Asked> | null
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
    return { put: n(k?.put), until: n(k?.until) }
  } catch {
    return null
  }
}
function keepAsked(a: Asked): boolean {
  try {
    window.localStorage.setItem(PUSH_ASK_KEY, JSON.stringify(a))
    return true
  } catch {
    return false
  }
}
/** Whether it may be offered now. Without storage it never is: "Not now" couldn't be kept. */
export function shouldOfferPush(now = Date.now()): boolean {
  const a = asked()
  return !!a && a.put < 2 && now >= a.until && keepAsked(a)
}
export function putOffPush(now = Date.now()): void {
  const a = asked()
  if (a) keepAsked({ put: a.put + 1, until: now + 30 * DAY })
}

/** They answered it, or chose in Settings: never offered here again. */
export const pushAnswered = () => void keepAsked({ put: 2, until: 0 })

/** A post of this member's just went up (publishingStore.tsx). */
const published = new Set<() => void>()
export const notePublished = () => published.forEach((l) => l())
export function onPublished(l: () => void): () => void {
  published.add(l)
  return () => published.delete(l)
}
