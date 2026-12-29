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
  | 'ios-26'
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
    // Each of the last Safaris keeps Share somewhere else: 27 in the menu left of the web address (seen on a phone, Dec 29,
    // 2026), 26 behind the three dots right of it, earlier ones in the bar. The iPhone's own version is frozen in what
    // Safari says; Safari's is not.
    const safari = Number(/Version\/(\d+)/.exec(ua)?.[1] ?? 0)
    return safari >= 27 ? 'ios' : safari === 26 ? 'ios-26' : 'ios-old'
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
 * When Home offers it: from the first visit, until it is on the home screen. "Not now", or closing the guide, puts it off
 * for 30 days; the second time is the last. Kept on this device only.
 */
export const INSTALL_KEY = 'splitpost.install'
const LATER = 30 * 24 * 60 * 60_000
type Kept = { put: number; until: number; done?: boolean }
function kept(): Kept | null {
  try {
    const k = JSON.parse(window.localStorage.getItem(INSTALL_KEY) ?? '{}') as Partial<Kept> | null
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
    return { put: n(k?.put), until: n(k?.until), done: k?.done === true }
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
/** Whether Home offers it now. Without storage it never does: "Not now" couldn't be kept. */
export function shouldOfferInstall(now = Date.now()): boolean {
  const k = kept()
  return !!k && !k.done && k.put < 2 && now >= k.until && keep(k)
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
