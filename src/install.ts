/**
 * Adding Splitpost to the home screen. Browsers that can do it from a button (Chrome, Edge and Samsung Internet) offer
 * it once, early, with a beforeinstallprompt event: boot.tsx keeps that offer, and Settings uses it when the member taps
 * "Add to home screen". Nothing is asked by itself, and nothing is sent anywhere.
 */
export type InstallOffer = Event & { prompt: () => Promise<unknown>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

let offer: InstallOffer | null = null
let added = false
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((l) => l())

export function listenForInstall(w: Window = window): void {
  w.addEventListener('beforeinstallprompt', (e) => {
    // The browser's own banner stays away: the member asks from Settings.
    e.preventDefault()
    offer = e as InstallOffer
    tell()
  })
  w.addEventListener('appinstalled', () => {
    offer = null
    added = true
    installDone()
    tell()
  })
}

export const installOffer = () => offer
export const justInstalled = () => added
export function onInstallChange(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Opens the browser's own question. An offer can be used once, whatever the answer. */
export async function askToInstall(): Promise<'accepted' | 'dismissed'> {
  const o = offer
  if (!o) return 'dismissed'
  offer = null
  tell()
  await o.prompt()
  return (await o.userChoice).outcome
}

/** Whether Splitpost is open from the home screen now (no browser bar). */
export function openedAsApp(w: Window = window): boolean {
  return (w.navigator as Navigator & { standalone?: boolean }).standalone === true || w.matchMedia?.('(display-mode: standalone)').matches === true
}

/** Where the steps differ: each browser names its buttons its own way, and keeps them in its own corner. */
export type InstallPlace =
  | 'ios'
  | 'ios-old'
  | 'ipad'
  | 'ios-chrome'
  | 'ios-browser'
  | 'in-app-ios'
  | 'in-app-android'
  | 'chrome'
  | 'samsung'
  | 'edge'
  | 'firefox'
  | 'android'
  | 'mac-safari'
  | 'desktop-chrome'
  | 'desktop-edge'
  | 'desktop'
export function installPlace(ua: string, touchPoints = 0): InstallPlace {
  // An iPad says it is a Mac; the touch screen tells them apart.
  const pad = /iPad/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)
  const apple = pad || /iPhone|iPod/.test(ua)
  // A browser inside another app (Instagram, Facebook, TikTok and the like) can't add to the home screen.
  if (/FBAN|FBAV|Instagram|Line\/|MicroMessenger|musical_ly|BytedanceWebview|LinkedInApp|Snapchat|; wv\)/.test(ua)) return apple ? 'in-app-ios' : 'in-app-android'
  if (apple) {
    if (/CriOS/.test(ua)) return 'ios-chrome'
    if (/FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo|YaBrowser|GSA\//.test(ua)) return 'ios-browser'
    if (pad) return 'ipad'
    // Safari 26 moved Share into the menu beside the web address. An iPhone reports its Safari version truthfully.
    return Number(/Version\/(\d+)/.exec(ua)?.[1] ?? 0) >= 26 ? 'ios' : 'ios-old'
  }
  if (/Android/.test(ua)) {
    if (/SamsungBrowser/.test(ua)) return 'samsung'
    if (/EdgA/.test(ua)) return 'edge'
    if (/Firefox/.test(ua)) return 'firefox'
    return /Chrome\//.test(ua) && !/OPR\/|DuckDuckGo|YaBrowser|UCBrowser|Vivaldi/.test(ua) ? 'chrome' : 'android'
  }
  if (/Edg\//.test(ua)) return 'desktop-edge'
  if (/Chrome\//.test(ua) && !/OPR\//.test(ua)) return 'desktop-chrome'
  return /Macintosh/.test(ua) && /Version\/[\d.]+.*Safari/.test(ua) ? 'mac-safari' : 'desktop'
}
export const onComputer = (p: InstallPlace) => p === 'mac-safari' || p.startsWith('desktop')
/** What to call the thing in their hands. */
export const deviceWord = (p: InstallPlace) => (onComputer(p) ? 'computer' : p === 'ipad' ? 'iPad' : 'phone')

/**
 * When Home offers it: from the third visit (visits half an hour apart), never once Splitpost is on the home screen.
 * "Not now", or closing the guide, puts it off for 30 days; the second time is the last. Kept on this device only.
 */
export const INSTALL_KEY = 'splitpost.install'
const VISITS = 3
const APART = 30 * 60_000
const LATER = 30 * 24 * 60 * 60_000
type Kept = { visits: number; seen: number; put: number; until: number; done?: boolean }
function kept(): Kept | null {
  try {
    const k = JSON.parse(window.localStorage.getItem(INSTALL_KEY) ?? '{}') as Partial<Kept> | null
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
    return { visits: n(k?.visits), seen: n(k?.seen), put: n(k?.put), until: n(k?.until), done: k?.done === true }
  } catch {
    return null
  }
}
function keep(k: Kept): boolean {
  try {
    window.localStorage.setItem(INSTALL_KEY, JSON.stringify(k))
    return true
  } catch {
    return false
  }
}
/** Counts this visit to Home and says whether to offer it now. Without storage it never does: "Not now" couldn't be kept. */
export function countInstallVisit(now = Date.now()): boolean {
  const k = kept()
  if (!k || k.done) return false
  if (now - k.seen >= APART) k.visits += 1
  k.seen = now
  return keep(k) && k.visits >= VISITS && k.put < 2 && now >= k.until
}
export function putOffInstall(now = Date.now()): void {
  const k = kept()
  if (k) keep({ ...k, put: k.put + 1, until: now + LATER })
}
/** It is on the home screen: never offered here again. */
export function installDone(): void {
  const k = kept()
  if (k) keep({ ...k, done: true })
}
