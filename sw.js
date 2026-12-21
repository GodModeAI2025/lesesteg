const root = new URL(self.registration.scope)
const prefix = 'lesesteg-v1-' + root.pathname + '-',
  cache = prefix + '3025384398301d21'
const index = new URL('index.html', root).href
self.oninstall = (e) =>
  e.waitUntil(
    caches
      .open(cache)
      .then((c) => c.add(new Request(index, { cache: 'reload' })))
      .then(() => self.skipWaiting()),
  )
self.onactivate = (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k.startsWith(prefix) && k !== cache).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  )
self.onfetch = (e) => {
  if (e.request.method === 'GET' && [root.href, index].includes(e.request.url))
    e.respondWith(
      caches
        .open(cache)
        .then((c) => c.match(index))
        .then((r) => r || fetch(e.request)),
    )
}
