// Splitpost's background listener, only for phone notifications (docs/PUSH-NOTIFICATIONS.md). It is registered only when
// a member turns them on. It keeps no copy of any page and handles no page request, so it can never show an old app.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

// Only ever a page of this app.
const page = (url) => (typeof url === 'string' && /^\/app(?:[/?#]|$)/.test(url) ? url : '/app')

// The post's own picture, only ever a signed link to the members' photos or video covers.
const picture = (url) => (typeof url === 'string' && /^https:\/\/[a-z0-9]{20}\.supabase\.co\/storage\/v1\/object\/sign\/post-(?:photos|videos)\//.test(url) ? url : '')

self.addEventListener('push', (e) => {
  let m = {}
  try {
    m = e.data.json() || {}
  } catch {
    // Something always shows: browsers take the permission away from a site that shows nothing.
  }
  const text = (v) => (typeof v === 'string' ? v : '')
  e.waitUntil(
    self.registration.showNotification(text(m.title) || 'New on Splitpost', {
      body: text(m.body),
      tag: text(m.tag) || undefined,
      silent: m.silent === true,
      // The phone already shows Splitpost's logo (the badge, or the installed app's icon): the post's picture goes beside the words.
      icon: picture(m.picture) || '/media/brand/app-icon-192.png',
      badge: '/media/brand/notification-badge.png',
      data: { url: page(m.url) },
    }),
  )
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = page(e.notification.data && e.notification.data.url)
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
      // Splitpost is open already: it goes to the page itself (src/push.ts), keeping what is loaded.
      const open = windows.find((w) => page(new URL(w.url).pathname) === new URL(w.url).pathname)
      if (!open) return self.clients.openWindow(url)
      await open.focus().catch(() => {})
      open.postMessage({ type: 'splitpost-open', url })
    }),
  )
})
