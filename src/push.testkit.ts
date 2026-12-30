// TEST ONLY: a browser that can show notifications, for push.test.ts and v8/push.test.tsx.
import { vi } from 'vitest'

export const KEY = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'
export const raw = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)).buffer

export function fakeBrowser(answer: NotificationPermission = 'granted', permission: NotificationPermission = 'default') {
  const order: string[] = []
  const state = { sub: null as null | Record<string, unknown>, made: 0, registered: null as string | null }
  const subscribe = (key: string) => {
    const n = ++state.made
    state.sub = {
      endpoint: `https://web.push.apple.com/${n}`,
      options: { applicationServerKey: raw(key) },
      getKey: (k: string) => (k === 'p256dh' ? raw(KEY) : new Uint8Array(16).buffer),
      unsubscribe: async () => (order.push('unsubscribe'), (state.sub = null), true),
    }
    return state.sub
  }
  const reg = {
    pushManager: {
      getSubscription: async () => state.sub,
      subscribe: async (o: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }) => {
        order.push(`subscribe ${o.userVisibleOnly}`)
        return subscribe(btoa(String.fromCharCode(...o.applicationServerKey)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''))
      },
    },
  }
  const listeners = new Set<(e: MessageEvent) => void>()
  const container = {
    register: async (url: string) => (order.push(`register ${url}`), (state.registered = url), reg),
    ready: Promise.resolve(reg),
    getRegistration: async () => reg,
    addEventListener: (_: string, l: (e: MessageEvent) => void) => listeners.add(l),
    removeEventListener: (_: string, l: (e: MessageEvent) => void) => listeners.delete(l),
  }
  const N = { permission, requestPermission: vi.fn(async () => (order.push('ask'), (N.permission = answer))) }
  vi.stubGlobal('Notification', N)
  vi.stubGlobal('PushManager', class {})
  Object.defineProperty(window.navigator, 'serviceWorker', { value: container, configurable: true })
  return { order, state, N, subscribe, message: (data: unknown) => listeners.forEach((l) => l({ data } as MessageEvent)) }
}
export function noBrowser() {
  vi.unstubAllGlobals()
  delete (window.navigator as { serviceWorker?: unknown }).serviceWorker
}
