// The background listener (public/sw.js), run as the browser would: something always shows, only pages of the app open,
// and it never handles a page request (no old copy of the app can ever be served).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const code = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
function load(windows = []) {
  const on = {}
  const shown = []
  const opened = []
  const self = {
    addEventListener: (k, f) => (on[k] = f),
    skipWaiting: () => {},
    registration: { showNotification: async (title, o) => shown.push({ title, ...o }) },
    clients: { claim: async () => {}, matchAll: async () => windows, openWindow: async (u) => opened.push(u) },
  }
  runInNewContext(code, { self, URL })
  const fire = async (k, e) => {
    let p
    on[k]({ ...e, waitUntil: (x) => (p = x) })
    await p
  }
  return { on, shown, opened, fire }
}
const click = (url) => ({ notification: { close() {}, data: { url } } })

test('listens for notifications only: no fetch handler, no caches', () => {
  assert.deepEqual(Object.keys(load().on).sort(), ['activate', 'install', 'notificationclick', 'push'])
  assert.doesNotMatch(code, /caches|importScripts|fetch\(/)
})

test('shows what came, and something even when nothing readable did', async () => {
  const w = load()
  await w.fire('push', { data: { json: () => ({ title: 'Theo reacted to your post', body: 'Tap to watch the reaction.', url: '/app/post/1', tag: 't', silent: true }) } })
  assert.deepEqual({ ...w.shown[0], data: { ...w.shown[0].data } }, { title: 'Theo reacted to your post', body: 'Tap to watch the reaction.', tag: 't', silent: true, icon: '/media/brand/app-icon-192.png', badge: '/media/brand/notification-badge.png', data: { url: '/app/post/1' } })
  await w.fire('push', { data: null })
  await w.fire('push', { data: { json: () => ({ title: 5, url: 'https://example.com' }) } })
  for (const s of w.shown.slice(1)) assert.deepEqual([s.title, s.data.url], ['New on Splitpost', '/app'])
})

test('the picture of the post takes the place of the logo; anything but a signed link to our own photos or covers is ignored', async () => {
  const w = load()
  const base = `https://${'a'.repeat(20)}.supabase.co/storage/v1/object/sign`
  const good = [`${base}/post-photos/m/p-feed.jpg?token=x`, `${base}/post-videos/m/p-poster.jpg?token=x`]
  const bad = ['https://example.com/x.jpg', `${base}/avatars/x.jpg`, `http://${'a'.repeat(20)}.supabase.co/storage/v1/object/sign/post-photos/x`, 'javascript:alert(1)', 5, undefined]
  for (const picture of [...good, ...bad]) await w.fire('push', { data: { json: () => ({ title: 'T', picture }) } })
  assert.deepEqual(w.shown.map((s) => s.icon), [...good, ...bad.map(() => '/media/brand/app-icon-192.png')])
  assert.ok(w.shown.every((s) => s.badge === '/media/brand/notification-badge.png'), 'the small Splitpost mark stays')
})

test('a tap goes to the open app, or opens it; never anywhere else', async () => {
  const sent = []
  const app = { url: 'https://app.splitpost.ca/app/discover', focus: async () => {}, postMessage: (m) => sent.push({ ...m }) }
  const w = load([{ url: 'https://app.splitpost.ca/sign-in' }, app])
  await w.fire('notificationclick', click('/app/activity'))
  assert.deepEqual(sent, [{ type: 'splitpost-open', url: '/app/activity' }])
  assert.deepEqual(w.opened, [])
  const closed = load()
  for (const u of ['/app/post/1?comment=2', '//example.com', 'https://example.com/app', '/application', undefined]) await closed.fire('notificationclick', click(u))
  assert.deepEqual(closed.opened, ['/app/post/1?comment=2', '/app', '/app', '/app', '/app'])
})
