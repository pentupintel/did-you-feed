self.addEventListener('push', (event) => {
  let data = { title: 'Did You Feed?', body: 'A barn notice', tag: 'barn' }
  try {
    if (event.data) data = { ...data, ...event.data.json() }
  } catch {
    // A notice with no JSON still shows the default line.
  }
  const url = typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/#/today'
  event.waitUntil(
    self.registration.showNotification(data.title || 'Did You Feed?', {
      body: data.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: data.tag || 'barn',
      renotify: true,
      data: { url },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const path = event.notification.data && event.notification.data.url
  const target = new URL(typeof path === 'string' && path.startsWith('/') ? path : '/#/today', self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
      for (const client of clients) {
        if (!('focus' in client)) continue
        await client.focus()
        if ('navigate' in client && typeof client.navigate === 'function') {
          try {
            await client.navigate(target)
          } catch {
            // Older browsers focus the open app and leave its current page.
          }
        }
        return
      }
      await self.clients.openWindow(target)
    }),
  )
})
