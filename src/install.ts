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

/** Where the steps differ: which menu holds "Add to Home Screen". */
export type InstallPlace = 'ios' | 'ios-browser' | 'in-app' | 'android' | 'mac-safari' | 'desktop'
export function installPlace(ua: string, touchPoints = 0): InstallPlace {
  // A browser inside another app (Instagram, Facebook, TikTok and the like) can't add to the home screen.
  if (/FBAN|FBAV|Instagram|Line\/|MicroMessenger|musical_ly|BytedanceWebview|LinkedInApp|Snapchat|; wv\)/.test(ua)) return 'in-app'
  // An iPad says it is a Mac; the touch screen tells them apart.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return /CriOS|FxiOS|EdgiOS|OPiOS|OPT\//.test(ua) ? 'ios-browser' : 'ios'
  if (/Android/.test(ua)) return 'android'
  if (/Macintosh/.test(ua) && /Version\/[\d.]+.*Safari/.test(ua) && !/Chrome|Chromium|Edg|Firefox/.test(ua)) return 'mac-safari'
  return 'desktop'
}
