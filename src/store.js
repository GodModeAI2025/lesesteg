import { ensure, url, kinds, MB, raster, uid } from './import.js'
export const stages = ['Eingang', 'Leseliste', 'Archiv'],
  colors = ['Honig', 'Minze', 'Lavendel', 'Koralle']
const id = (s) => typeof s === 'string' && /^[a-f0-9-]{36}$/.test(s)
const str = (s, max = 300) => typeof s === 'string' && s.length <= max
const exact = (obj, keys) => obj && Object.keys(obj).sort().join(' ') == keys.split(' ').sort().join(' ')
export function valid({ meta: m, body: b }) {
  ensure(
    exact(m, 'id title author file url kind created status collection tags marks pos') &&
      id(m.id) &&
      [m.title, m.author, m.file, m.collection].every((x) => str(x)) &&
      m.title.trim() &&
      url(m.url) === m.url &&
      kinds.includes(m.kind) &&
      Number.isSafeInteger(m.created) &&
      stages.includes(m.status) &&
      Array.isArray(m.tags) &&
      m.tags.length <= 100 &&
      m.tags.every((x) => str(x)),
  )
  ensure(
    exact(b, 'pages source') &&
      Array.isArray(b.pages) &&
      b.pages.length > 0 &&
      b.pages.length <= 800 &&
      str(b.source, 34 * MB) &&
      (m.kind === 'PDF' ? /^JVBERi0[A-Za-z0-9+/]+=*$/.test(b.source) && b.pages.length <= 500 : !b.source),
  )
  for (let p of b.pages) {
    ensure(
      exact(p, 'name text heads pics') &&
        str(p.text, 5000000) &&
        str(p.name) &&
        Array.isArray(p.heads) &&
        p.heads.every((n) => Number.isInteger(n) && n >= 0 && n <= p.text.length) &&
        Array.isArray(p.pics) &&
        p.pics.length <= 180 &&
        p.pics.every(
          (i) =>
            exact(i, 'at src') &&
            Number.isInteger(i.at) &&
            i.at >= 0 &&
            i.at <= p.text.length &&
            str(i.src, 4.2 * MB) &&
            raster.test(i.src),
        ),
    )
  }
  ensure(
    exact(m.pos, 'page y progress') &&
      Number.isInteger(m.pos.page) &&
      b.pages[m.pos.page] &&
      [m.pos.y, m.pos.progress].every((n) => Number.isFinite(n) && n >= 0 && n <= 1),
  )
  ensure(
    Array.isArray(m.marks) &&
      m.marks.length <= 5000 &&
      new Set(m.marks.map((x) => x.id)).size === m.marks.length,
  )
  for (let x of m.marks)
    ensure(
      exact(x, 'page a z quote note color id') &&
        id(x.id) &&
        colors.includes(x.color) &&
        str(x.note, 10000) &&
        str(x.quote, 20000) &&
        x.quote.trim() &&
        Number.isInteger(x.page) &&
        Number.isInteger(x.a) &&
        Number.isInteger(x.z) &&
        x.a >= 0 &&
        x.z > x.a &&
        x.z <= b.pages[x.page].text.length &&
        b.pages[x.page].text.slice(x.a, x.z) === x.quote,
      'Markierung passt nicht zur Fundstelle.',
    )
}
export function checkBackup(raw) {
  ensure(
    exact(raw, 'format items') &&
      raw.format === 'lesesteg/1' &&
      Array.isArray(raw.items) &&
      raw.items.length <= 5000 &&
      new Set(raw.items.map((i) => i.meta.id)).size === raw.items.length,
    'Keine gültige Lesesteg-Sicherung.',
  )
  for (let item of raw.items) {
    ensure(exact(item, 'meta body'))
    valid(item)
  }
  return raw.items
}
export let list = [],
  history = [],
  bodies = new Map(),
  mode = 'Dauerhaft',
  rev = 0
let db,
  space,
  channel,
  watch,
  serial = Promise.resolve()
const sizes = new WeakMap()
function bytesOf(obj) {
  if (!sizes.has(obj)) sizes.set(obj, new Blob([JSON.stringify(obj)]).size)
  return sizes.get(obj)
}
const empty = () => ({ rev: 0, list: [], history: [] })
function adopt(root, data) {
  list = root.list
  history = root.history
  rev = root.rev
  if (data) bodies = data
}
function request(req) {
  return new Promise((ok, no) => {
    req.onsuccess = () => ok(req.result)
    req.onerror = () => no(req.error)
  })
}
function queue(fn) {
  const result = serial.then(fn)
  serial = result.catch(() => {})
  return result
}
export async function connect(demo, changed) {
  space = 'lesesteg.1.' + (demo ? 'probe' : 'eigen')
  try {
    const open = indexedDB.open(space, 1)
    open.onupgradeneeded = () => open.result.createObjectStore('books')
    db = await request(open)
    await sync(true)
  } catch {
    mode = 'Sitzung'
    try {
      localStorage.setItem(space + '.test', '1')
      localStorage.removeItem(space + '.test')
      mode = 'Kleinspeicher'
      db = null
      await sync(true)
    } catch {
      mode = 'Sitzung'
      db = null
    }
  }
  watch = () => {
    if (!document.hidden)
      queue(async () => {
        if (await sync()) changed()
      }).catch(() => {})
  }
  if ('BroadcastChannel' in window)
    try {
      channel = new BroadcastChannel(space)
      channel.onmessage = watch
    } catch {}
  window.addEventListener('focus', watch)
  document.addEventListener('visibilitychange', watch)
  setInterval(watch, 1800)
}
async function sync(force = false) {
  if (mode === 'Sitzung') return
  if (!db) {
    const state = JSON.parse(localStorage.getItem(space) || 'null')
    if (state && (force || state.root.rev !== rev)) {
      adopt(state.root, new Map(state.data))
      return true
    }
    return
  }
  const tx = db.transaction('books'),
    s = tx.objectStore('books'),
    root = (await request(s.get('root'))) || empty()
  if (!force && root.rev === rev) return false
  const data = new Map()
  await Promise.all(
    root.list.map(async (d) => data.set(d.id, bodies.get(d.id) || (await request(s.get(d.id))))),
  )
  adopt(root, data)
  return true
}
// A single transaction compares revisions, retains three prior catalogues,
// and removes payloads only after the last snapshot referring to them expires.
export function update(fn, snapshot = true, add = []) {
  const expected = rev
  return queue(async () => {
    const exec = async () => {
      if (!db && mode !== 'Sitzung') await sync()
      const tx = db?.transaction('books', 'readwrite'),
        s = tx?.objectStore('books')
      const root = s ? (await request(s.get('root'))) || empty() : structuredClone({ list, history, rev })
      ensure(expected === root.rev, 'Die Bibliothek hat sich geändert. Bitte nochmals prüfen und speichern.')
      const ids = (state) =>
        new Set([...state.list, ...state.history.flatMap((h) => h.list)].map((m) => m.id))
      const old = ids(root),
        data = new Map(bodies)
      if (snapshot && root.list.length)
        root.history = [{ at: Date.now(), list: structuredClone(root.list) }, ...root.history].slice(0, 3)
      fn(root)
      root.rev++
      for (let item of add) {
        ensure(!old.has(item.meta.id))
        data.set(item.meta.id, item.body)
      }
      const keep = ids(root)
      for (let k of old) if (!keep.has(k)) data.delete(k)
      if (snapshot) {
        const known = root.list.filter((d) => data.has(d.id))
        if (known.length === root.list.length)
          ensure(
            root.list.length <= 5000 &&
              bytesOf(root.list) + known.reduce((sum, d) => sum + bytesOf(data.get(d.id)), 0) <= 158 * MB,
            'Bibliothek zu groß. Bitte zuerst sichern und Platz schaffen. Höchstens 5.000 Titel oder 158 MiB als JSON.',
          )
      }
      if (s) {
        for (let item of add) s.put(item.body, item.meta.id)
        for (let k of old) if (!keep.has(k)) s.delete(k)
        for (let m of root.list) if (!data.has(m.id)) data.set(m.id, await request(s.get(m.id)))
        s.put(root, 'root')
        await new Promise((ok, no) => {
          tx.oncomplete = ok
          tx.onabort = () => no(tx.error)
        })
      } else if (mode !== 'Sitzung') localStorage.setItem(space, JSON.stringify({ root, data: [...data] }))
      adopt(root, data)
      channel?.postMessage(rev)
    }
    try {
      return !db && navigator.locks ? await navigator.locks.request(space, exec) : await exec()
    } catch (e) {
      watch()
      throw e
    }
  })
}
export async function addItems(items, replace = false) {
  for (let item of items) {
    item.meta.id = uid()
    valid(item)
  }
  await update(
    (root) => {
      root.list = [...items.map((i) => i.meta), ...(replace ? [] : root.list)]
    },
    true,
    items,
  )
}
export function backup() {
  return { format: 'lesesteg/1', items: list.map((meta) => ({ meta, body: bodies.get(meta.id) })) }
}
