import { pasted, fromFile, fetchArticle, doc, ensure, url, uid, kinds, renderPDF, b64, MB } from './import.js'
import {
  connect,
  update,
  checkBackup,
  addItems,
  rev,
  list,
  bodies,
  backup,
  history,
  mode,
  colors,
  stages,
} from './store.js'
import { art, icon } from './art.js'
const $ = (s) => document.querySelector(s),
  all = (s) => [...document.querySelectorAll(s)]
const esc = (v) =>
  String(v ?? '').replace(
    /[<>"'&]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const demo = location.hash === '#probe',
  dialog = $('#modal'),
  reader = $('#reader'),
  library = $('#library')
const btn = (a, t, i = '', v = '', cls = '', disabled = false) =>
  `<button type="button" class="${cls}" data-a="${a}" data-v="${esc(v)}" ${disabled ? 'disabled' : ''}>${i ? icon(i) : ''}${esc(t)}</button>`
const ib = (a, t, i, v = '', disabled = false) =>
  `<button class="square" title="${esc(t)}" aria-label="${esc(t)}" data-a="${a}" data-v="${esc(v)}" ${disabled ? 'disabled' : ''} type="button">${icon(i)}</button>`
const options = (arr, val) =>
  arr.map((x, i) => `<option value="${esc(x)}" ${x === val ? 'selected' : ''}>${esc(x)}</option>`).join('')
const field = (s, id, t = '', extra = '') =>
  `<label>${s}<input id="${id}" autocomplete="off" maxlength="300" value="${esc(t)}" ${extra}></label>`
const val = (id) => $('#' + id).value.trim()
const group = (arr) => [...new Set(arr.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'))
const get = (id) => list.find((d) => d.id === id),
  body = (d) => bodies.get(d.id),
  book = () => get(openId),
  pg = (d, p) => body(d).pages[p]
const source = (d) => d.url || d.file || 'Eigener Text'
const detail = (d, p) => [d.author || 'Unbekannter Autor', source(d), pg(d, p).name].join(' · ')
const external = (s) =>
  `<a href="${esc(s)}" rel="noopener noreferrer" target="_blank">${icon('link')}Original öffnen</a>`
const submit = (t = 'Speichern') => `<button class="primary" type="submit">${esc(t)}</button>`
let filter = 'Bibliothek',
  groupVal = '',
  query = '',
  sort = 'Neueste zuerst',
  type = 'Alle Formate',
  openId = '',
  page = 0,
  toastTimer,
  submitFn,
  paint = 0,
  searchVersion = 0,
  sel = null,
  writing = false,
  limit = 60
let info = '',
  localAgent = null
let pref = {
  theme: 'Automatisch',
  contrast: false,
  size: 21,
  width: 665,
  line: 1.75,
  font: 'Serif',
  flow: false,
  rate: 1,
  local: true,
  voice: '',
}
try {
  const stored = JSON.parse(localStorage.getItem('lesesteg.1.settings'))
  if (stored) Object.assign(pref, stored)
} catch {}
function prefs() {
  const root = document.documentElement
  root.dataset.theme = pref.theme
  root.classList.toggle('strong', pref.contrast)
  for (let [k, v] of Object.entries({
    size: pref.size + 'px',
    measure: pref.width + 'px',
    leading: pref.line,
    face: pref.font === 'Serif' ? 'Literatur, Georgia, serif' : 'Sans, system-ui',
  }))
    root.style.setProperty('--' + k, v)
  try {
    localStorage.setItem('lesesteg.1.settings', JSON.stringify(pref))
  } catch {}
}
function toast(t) {
  const el = $('#toast')
  el.hidden = false
  el.textContent = t
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (el.hidden = true), 4500)
}
function error(e) {
  const msg =
    e.name === 'QuotaExceededError'
      ? 'Speicher voll. Bitte Sicherung herunterladen und Browserplatz freigeben.'
      : e.message || 'Aktion fehlgeschlagen.'
  if (dialog.open) $('#error').textContent = msg
  else toast(msg)
}
function safe(fn) {
  return (...args) =>
    Promise.resolve()
      .then(() => fn(...args))
      .catch(error)
}
function close() {
  dialog.close()
  submitFn = null
  if (synth) synth.onvoiceschanged = null
}
function modal(title, html, fn) {
  submitFn = fn
  dialog.innerHTML = `<div class="row modalhead"><h2 id="heading">${esc(title)}</h2>${ib('close', 'Schließen', 'close')}</div><form><div class="stack">${html}</div><div role="alert" id="error"></div></form>`
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
  dialog.querySelector('[autofocus]')?.focus()
}
dialog.onsubmit = (e) => {
  e.preventDefault()
  if (!writing && submitFn) {
    writing = true
    const b = e.submitter
    if (b) b.disabled = true
    safe(submitFn)().finally(() => {
      writing = false
      if (b) b.disabled = false
    })
  }
}
const confirmDo = (title, msg, action, fn) => modal(title, '<p>' + esc(msg) + '</p>' + submit(action), fn)
function download(name, data, mime = 'application/json') {
  const a = document.createElement('a'),
    blob = new Blob([typeof data === 'string' ? data : JSON.stringify(data)], {
      type: mime + ';charset=utf-8',
    })
  if (name.includes('Sicherung'))
    ensure(blob.size <= 160 * MB, 'Sicherung zu groß. Bitte kleinere Bestände verwenden.')
  a.href = URL.createObjectURL(blob)
  a.download = 'Lesesteg-' + name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}
const navigation = () =>
  [
    ['Bibliothek', 'all'],
    ['Eingang', 'inbox'],
    ['Leseliste', 'later'],
    ['Archiv', 'archive'],
    ['Markierungen', 'quote'],
  ]
    .map(
      ([n, i]) =>
        `<button data-a="filter" data-v="${n}" class="${filter === n && !query ? 'current' : ''}">${icon(i)}${n}<small>${n === 'Bibliothek' ? list.length : n === 'Markierungen' ? list.reduce((s, d) => s + d.marks.length, 0) : list.filter((d) => d.status === n).length}</small></button>`,
    )
    .join('') +
  ['Sammlungen', 'Schlagworte']
    .map((name, i) => {
      const items = group(i ? list.flatMap((d) => d.tags) : list.map((d) => d.collection))
      return `<h3>${name}</h3>${items.map((x) => btn(i ? 'tag' : 'folder', x, i ? 'tag' : 'folder', x, filter === name && groupVal === x ? 'current' : '')).join('') || '<p class="hint">Über „Bearbeiten“ zuweisen</p>'}`
    })
    .join('')
const tools = () =>
  btn('switch', demo ? 'Eigene Bibliothek' : 'Beispiele ansehen', 'book') +
  btn('settings', 'Einstellungen', 'settings') +
  btn('backup', 'Sicherungen', 'save') +
  `<div class="row">${btn('help', 'Hilfe', 'help')}<a class="square" aria-label="GitHub" title="Privates Projekt auf GitHub" href="https://github.com/GodModeAI2025/lesesteg" target="_blank" rel="noopener noreferrer">${icon('github')}</a></div>`
function top() {
  $('#top').innerHTML =
    ib('menu', 'Menü', 'menu') +
    `<label class="search">${icon('search')}<input type="search" id="q" value="${esc(query)}" placeholder="${innerWidth < 390 ? 'Suchen' : 'Bibliothek durchsuchen'}" aria-label="Bibliothek durchsuchen"><kbd>⌘ K</kbd></label>` +
    btn('add', 'Hinzufügen', 'plus', '', 'primary')
  $('#q').oninput = (e) => {
    query = e.target.value
    limit = 60
    draw()
  }
}
const intro =
  () => `<div class="welcome">${art(0, true)}<h2>Dein Platz zum Lesen</h2><p>Lege Dateien hier ab oder füge einen Artikel ein.<br>Deine Bibliothek bleibt in diesem Browser.</p>
<div class="row center">${btn('files', 'Dateien wählen', 'file', '', 'primary')}${btn('paste', 'Text einfügen', 'edit', '', 'border')}${btn('url', 'URL speichern', 'link', '', 'border')}</div><p class="hint">PDF · EPUB · HTML · Markdown · TXT · EML</p>${btn('switch', 'Mit Beispielen erkunden', 'book', '', 'quiet')}</div>`
function row(d) {
  let p = Math.round(d.pos.progress * 100),
    count = d.marks.length
  const data = body(d),
    snippet = data.pages
      .find((p) => p.text)
      ?.text.slice(0, 200)
      .replace(/\s+/g, ' '),
    pic = data.pages.find((p) => p.pics.length)?.pics[0]?.src
  let time = Math.max(1, Math.ceil(data.pages.reduce((s, t) => s + t.text.length, 0) / 1300))
  return `<div class="entry"><button class="story" data-a="read" data-v="${d.id}"><span class="cover">${pic ? '<img alt="" src="' + pic + '">' : art((kinds.indexOf(d.kind) + d.title.length) % 5)}</span><span class="details"><span class="eyebrow">${esc([d.kind, d.author || d.collection || d.status, d.kind !== 'Link' ? time + ' Min.' : ''].filter(Boolean).join('  ·  '))}</span><strong>${esc(d.title)}</strong><span class="clamp">${esc(snippet || d.url)}</span><span class="pills">${esc(d.tags.map((x) => '#' + x).join('   '))} ${count ? ' · ' + count + (count === 1 ? ' Markierung' : ' Markierungen') : ''}</span></span></button><div class="controls">${ib('edit', 'Bearbeiten', 'more', d.id)}${d.kind === 'Link' ? '' : `<span class="meter"><progress value="${p}" max="100"></progress>${p}%</span>`}</div></div>`
}
const focusKey = (d, p, a, z) => [d.id, p, a, z].join(',')
function quoteRow(d, x) {
  return `<div class="entry"><button class="result" data-a="jump" data-v="${focusKey(d, x.page, x.a, x.z)}"><span class="eyebrow">${esc(d.title + ' · ' + pg(d, x.page).name)}</span><strong><mark class="${x.color}">${esc(x.quote)}</mark></strong><span>${esc(x.note)}</span></button>${ib('changeMark', 'Markierung bearbeiten', 'edit', d.id + ',' + x.id)}</div>`
}
function draw() {
  const ticket = ++searchVersion
  $('#banner').innerHTML =
    (demo ? 'Beispielbibliothek · getrennt von deinen Texten ' + btn('reset', 'Zurücksetzen') : '') +
    (mode === 'Dauerhaft'
      ? ''
      : mode === 'Sitzung'
        ? ' Nur diese Sitzung. Bitte vor dem Schließen sichern.'
        : ' Begrenzter Speicher. Regelmäßig sichern.')
  $('#nav').innerHTML = navigation()
  $('#tools').innerHTML = tools()
  const q = query.trim(),
    marks = filter === 'Markierungen' && !q
  const arr = list
    .filter(
      (d) =>
        q ||
        marks ||
        filter === 'Bibliothek' ||
        d.status === filter ||
        (filter === 'Sammlungen'
          ? d.collection === groupVal
          : filter === 'Schlagworte' && d.tags.includes(groupVal)),
    )
    .filter((d) => q || type === 'Alle Formate' || type === d.kind)
  arr.sort((a, b) =>
    sort === 'Titel'
      ? a.title.localeCompare(b.title, 'de')
      : sort === 'Fortschritt'
        ? b.pos.progress - a.pos.progress
        : b.created - a.created,
  )
  const title = q ? 'Suche' : groupVal || filter
  const total = marks ? arr.reduce((s, d) => s + d.marks.length, 0) : arr.length
  $('#shelf').innerHTML =
    `<div class="row title"><div><div class="eyebrow">${q ? 'Alle Inhalte' : demo ? 'Beispiele' : groupVal ? filter : 'Mein Lesesteg'}</div><h1>${esc(title)}</h1></div>${marks && total ? btn('quotes', 'Exportieren', 'save', '', 'border') : ''}</div>${!q && list.length ? `<div class="row filters"><label><select aria-label="Format" id="kind">${options(['Alle Formate', ...group(list.map((d) => d.kind)), ...(type !== 'Alle Formate' && !list.some((d) => d.kind === type) ? [type] : [])], type)}</select></label><select aria-label="Sortierung" id="sort">${options(['Neueste zuerst', 'Titel', 'Fortschritt'], sort)}</select></div>` : ''}<div id="results"></div>`
  if ($('#kind')) {
    $('#kind').onchange = (e) => {
      type = e.target.value
      draw()
    }
    $('#sort').onchange = (e) => {
      sort = e.target.value
      draw()
    }
  }
  const place = $('#results')
  if (q) {
    place.textContent = 'Suche läuft …'
    search(ticket, place, q)
    return
  }
  const items = marks ? arr.flatMap((d) => d.marks.map((x) => [d, x])) : arr
  place.innerHTML = !total
    ? !list.length && !demo && filter === 'Bibliothek'
      ? intro()
      : `<p class="nothing">${marks ? 'Wähle beim Lesen eine Textstelle und tippe auf „Markieren“.' : 'Hier liegen noch keine Texte.'}</p>`
    : items
        .slice(0, limit)
        .map((t) => (marks ? quoteRow(...t) : row(t)))
        .join('') + (total > limit ? btn('more', 'Mehr anzeigen', '', '', 'border') : '')
}
async function search(ticket, place, q) {
  let rows = [],
    more = false,
    last = performance.now()
  const re = new RegExp(q.replace(/[.*+?^$${}()|[\]\\]/g, '\\$&'), 'giu')
  outer: for (let d of list) {
    const targets = [
      [d.title + ' · ' + [d.author, d.file, d.url, d.collection, ...d.tags].join(' '), 'Titel und Quelle', 0],
      ...d.marks.map((x) => [x.note + '\n' + x.quote, 'Markierung', x.page, x]),
      ...body(d).pages.map((p, i) => [p.text, p.name, i]),
    ]
    for (let [t, name, p, x] of targets) {
      if (performance.now() - last > 8) {
        await new Promise((r) => setTimeout(r, 0))
        if (ticket !== searchVersion) return
        last = performance.now()
      }
      for (const m of t.matchAll(re)) {
        const a = m.index,
          z = a + m[0].length,
          meta = name === 'Titel und Quelle' && !x
        if (rows.length >= limit) {
          more = true
          break outer
        }
        rows.push(
          `<button class="result" data-a="${meta ? 'read' : 'jump'}" data-v="${meta ? d.id : focusKey(d, p, x?.a ?? a, x?.z ?? z)}"><span class="eyebrow">${esc(d.title + ' · ' + name)}</span><span>${esc(t.slice(Math.max(0, a - 55), a))}<mark>${esc(m[0])}</mark>${esc(t.slice(z, z + 74))}</span></button>`,
        )
      }
    }
  }
  if (ticket === searchVersion)
    place.innerHTML =
      `<p role="status">${rows.length}${more ? '+' : ''} Treffer</p>` +
      rows.join('') +
      (more ? btn('more', 'Weitere Treffer', '', '', 'border') : '')
}
function go(name = 'Bibliothek', v = '') {
  filter = name
  groupVal = v
  query = ''
  limit = 60
  type = 'Alle Formate'
  close()
  top()
  draw()
  window.scrollTo(0, 0)
}

let filesBusy = false
function adding() {
  modal(
    'Hinzufügen',
    `<p>Was möchtest du lesen?</p>${btn('files', 'Dateien wählen', 'file', '', 'primary')}<small>PDF, EPUB, EML, HTML, Markdown und TXT · je bis 25 MiB. Bilder zum HTML im selben Schritt auswählen.</small>${btn('paste', 'Text oder HTML einfügen', 'edit', '', 'border')}${btn('url', 'Adresse speichern oder abrufen', 'link', '', 'border')}`,
  )
}
function files() {
  if (filesBusy) return
  const input = document.createElement('input')
  input.type = 'file'
  input.multiple = true
  input.accept = '.html,.htm,.xhtml,.txt,.text,.md,.markdown,.eml,.epub,.pdf,.jpg,.png,.jpeg,.gif,.webp'
  input.onchange = safe(() => importFiles([...input.files]))
  input.click()
}
async function importFiles(input) {
  if (!input.length || filesBusy) return
  ensure(
    input.length <= 100 && input.reduce((s, f) => s + f.size, 0) <= 80 * MB,
    'Bitte höchstens 100 Dateien mit zusammen 80 MiB wählen.',
  )
  filesBusy = true
  try {
    modal('Dateien einlesen', '<progress id="loading"></progress><p id="fileStatus"></p>')
    const images = new Map(),
      items = [],
      errors = []
    for (let f of input.filter((f) => /\.(jpe?g|png|gif|webp)$/i.test(f.name))) {
      if (f.size > 3 * MB) {
        errors.push(f.name + ' zu groß.')
        continue
      }
      images.set(
        f.name,
        'data:image/' +
          f.name.split('.').pop().toLowerCase().replace(/^jpg$/, 'jpeg') +
          ';base64,' +
          b64(new Uint8Array(await f.arrayBuffer())),
      )
    }
    for (let f of input.filter((f) => !images.has(f.name))) {
      if (!dialog.open || !$('#loading')) return
      $('#fileStatus').textContent = f.name
      try {
        const item = await fromFile(f, images)
        checkBackup({ format: 'lesesteg/1', items: [item] })
        items.push(item)
      } catch (e) {
        errors.push(f.name + ' · ' + e.message)
      }
    }
    if (!dialog.open || !$('#loading')) return
    if (items.length) {
      await addItems(items)
      go('Eingang')
      toast(items.length + ' im Eingang')
    }
    if (errors.length || !items.length)
      modal(
        'Importhinweis',
        '<p>' +
          esc(errors.join('\n') || 'Bilder bitte gemeinsam mit einem HTML-Artikel wählen.') +
          '</p>' +
          btn('files', 'Andere Dateien wählen', 'file', '', 'border'),
      )
  } finally {
    filesBusy = false
  }
}
const address = (v = '') =>
  field('Quelle (URL ohne Zugangsdaten)', 'link', v, 'type="url" placeholder="https://…"')
function inserting(asUrl = false, existing) {
  const s = existing
  modal(
    asUrl ? 'Webadresse' : 'Text einfügen',
    `${address(s?.url)}${asUrl ? '' : `<label>Format<select id="format">${options(['Text', 'Markdown', 'Artikel'], 'Text').replace('>Artikel<', '>HTML-Artikel<')}</select></label><small>Füge kopierten Text mit ⌘ V oder Strg + V ein. Im HTML-Modus wird auch die formatierte Zwischenablage ausgewertet.</small><label>Inhalt<textarea id="clip" rows="7" required autofocus placeholder="Hier einfügen …"></textarea></label>`}${field('Titel', 'name', s?.title)}${field('Autor oder Autorin', 'author', s?.author)}
 ${asUrl ? `<p>Nur beim Abruf sieht die Zielseite deine IP-Adresse. Ohne Cookies, Weiterleitungen oder Proxy. Bitte nur frei zugängliche Adressen verwenden.</p><div class="row">${!s ? submit('Nur URL speichern') : ''}${btn('downloadWeb', 'Artikel abrufen', 'link', '', 'border')}</div>` : submit('In den Eingang')}`,
    () => insert(false),
  )
  async function insert(fetching) {
    const link = val('link'),
      title = val('name'),
      author = val('author')
    ensure(!asUrl || link, 'Adresse fehlt.')
    const item = fetching
      ? await fetchArticle(link, title, author)
      : pasted(asUrl ? '' : val('clip'), asUrl ? 'Link' : val('format'), title, author, link)
    if (!dialog.open || !$('#link') || submitFn !== requestSave) return
    if (s) {
      ensure(get(s.id)?.kind === 'Link', 'Dieser Link wurde verändert.')
      Object.assign(item.meta, { tags: s.tags, collection: s.collection, status: s.status })
      checkBackup({ format: 'lesesteg/1', items: [item] })
      await update(
        (root) => {
          root.list = root.list.map((d) => (d.id === s.id ? item.meta : d))
        },
        true,
        [item],
      )
    } else await addItems([item])
    go()
    toast('Gespeichert')
  }
  if (!asUrl)
    $('#clip').onpaste = (e) => {
      const rich = e.clipboardData?.getData('text/html')
      if (rich && val('format') === 'Artikel') {
        e.preventDefault()
        const el = e.target
        el.setRangeText(rich, el.selectionStart, el.selectionEnd, 'end')
      }
    }
  const requestSave = submitFn
  if (asUrl)
    $('[data-a="downloadWeb"]').onclick = safe(async (e) => {
      const b = e.target.closest('button')
      b.disabled = true
      b.textContent = 'Wird abgerufen …'
      try {
        await insert(true)
      } finally {
        b.disabled = false
        b.textContent = 'Artikel abrufen'
      }
    })
}
function edit(id) {
  const d = get(id)
  modal(
    'Bearbeiten',
    `${field('Titel', 'name', d.title, 'required')}${field('Autor oder Autorin', 'author', d.author)}${address(d.url)}
 <label>Ablage<select id="stage">${options(stages, d.status)}</select></label>
 ${field('Sammlung', 'folder', d.collection, 'list="folders" placeholder="Bestehende oder neue Sammlung"')}<datalist id="folders">${options(group(list.map((d) => d.collection)))}</datalist>
 ${field('Schlagworte mit Komma trennen', 'tags', d.tags.join(', '), 'placeholder="Wald, Forschung"')}
 ${d.file ? '<small>' + esc(d.file) + '</small>' : ''}
 ${submit()}<div class="row">${btn('delete', 'Entfernen', '', id, 'danger')}${d.url ? external(d.url) : ''}</div>`,
    async () => {
      const data = {
        title: val('name'),
        author: val('author'),
        url: url(val('link')),
        status: val('stage'),
        collection: val('folder'),
        tags: group(
          val('tags')
            .split(',')
            .map((s) => s.trim()),
        ),
      }
      ensure(data.title && (d.kind !== 'Link' || data.url), 'Titel und bei Links auch die Quelle angeben.')
      ensure(data.tags.length <= 100, 'Höchstens 100 Schlagworte.')
      const changed = get(id)
      ensure(
        changed && Object.keys(data).every((k) => JSON.stringify(d[k]) === JSON.stringify(changed[k])),
        'Anderer Tab hat diesen Eintrag geändert. Bitte Entwurf kopieren und neu öffnen.',
      )
      await change(id, (m) => Object.assign(m, data))
      close()
      refresh()
    },
  )
}
async function change(id, fn, snapshot = true) {
  await update((root) => {
    const d = root.list.find((d) => d.id === id)
    ensure(d, 'Dieser Titel ist nicht mehr verfügbar.')
    fn(d)
  }, snapshot)
}
function refresh() {
  draw()
  if (openId) {
    if (!book()) {
      leave(false)
      toast('Eintrag wurde entfernt.')
      return
    }
    if ($('#documentTitle')) $('#documentTitle').textContent = book().title
    if ($('.byline')) $('.byline').innerHTML = byline(book(), page, !!$('.original'))
    if ($('#markCount')) $('#markCount').textContent = book().marks.length
    decorate()
  }
}
function examples() {
  const titles = [
    'Wenn der See den Himmel spiegelt',
    'Warum wir im Gehen anders denken',
    'Das Gedächtnis der Bäume',
    'Die Kunst der kleinen Pause',
    'Eine Karte aus Geräuschen',
  ]
  return titles.map((title, i) => {
    const text = [
      'Am frühen Morgen ist der Steg eine Linie aus Holz zwischen zwei Hälften eines Bildes. Die untere zittert. Wo eine Libelle das Wasser berührt, zerfällt der Himmel in Ringe.\n\nZum Beobachten braucht es manchmal nur einen festen Punkt. Ich lege das Notizbuch auf die letzte Planke und zeichne alle fünf Minuten dieselbe Bucht. Auf der ersten Skizze reicht das Schilf bis tief in den See. Auf der zweiten ist der Wind schon da.\n\nEine kleine Übung\n\nSuche dir einen Ort, an den du an mehreren Tagen zurückkehren kannst. Beschreibe zuerst, was du siehst. Schließe dann die Augen und zeichne die Grenze zwischen Land und Wasser aus der Erinnerung.\n\nSpäter, im Vergleich der Bilder, zeigt sich etwas Überraschendes. Was ich für einen Umriss hielt, war nur die Grenze eines Schattens.',
      'Ein Weg hat ein eigenes Tempo. Die Schritte geben einen Takt vor, aber die Gedanken dürfen abbiegen. Auf der Bank am Ende der Allee steht ein Satz im Heft, der sich am Schreibtisch nicht zeigen wollte.\n\nNimm eine offene Frage mit nach draußen. Halte an der nächsten Kreuzung fest, wie sie sich verändert hat.',
      'Im Querschnitt einer alten Kiefer liegen die Sommer als helle Bänder nebeneinander. An einer Stelle werden sie schmal. Es ist verlockend, sofort an trockene Jahre zu denken.\n\nErst wenn sich das gleiche Muster in mehreren Stämmen der Umgebung zeigt, wird aus einer Vermutung eine Spur.',
      'Zwischen der letzten Zeile und dem nächsten Buch lasse ich heute eine Tasse Tee lang Zeit. Welche Wörter aus dem Text sind geblieben?\n\nEine Pause ist auch eine Gelegenheit, das Gelesene mit eigenen Worten festzuhalten.',
      'Der Bach liegt links vom Weg, aber man hört ihn erst in der Kurve. Ich markiere diese Stelle auf der Karte mit einem kleinen Kreis.\n\nNach einer Stunde ist das Blatt voller Kreise. Auch die leeren Stellen erzählen etwas.',
    ][i]
    const item = pasted(
      text,
      ['Artikel', 'Text', 'Markdown', 'Newsletter', 'Text'][i],
      title,
      'Redaktion Uferheft',
    )
    if (i === 0) item.body.pages[0].text = text
    const d = item.meta
    Object.assign(d, {
      collection: i % 2 ? 'Denkwege' : 'Feldnotizen',
      tags: [i % 2 ? 'Alltag' : 'Natur'],
      status: stages[i % 3],
      created: Date.now() - i * 1000,
    })
    d.pos.progress = [0.37, 0.64, 1, 0.12, 0][i]
    if (i === 0 || i === 2) {
      const quote = i === 0 ? 'Die untere zittert.' : 'eine Spur',
        a = text.indexOf(quote)
      d.marks.push({
        id: uid(),
        a,
        z: a + quote.length,
        quote,
        note: 'Perspektive wechseln',
        color: colors[i],
        page: 0,
      })
    }
    return item
  })
}
function quoteExport(kind, id) {
  let quotes = []
  for (const d of list.filter((d) => (id ? d.id === id : type === 'Alle Formate' || type === d.kind)))
    for (let x of d.marks)
      quotes.push({
        ...x,
        title: d.title,
        author: d.author || 'Unbekannter Autor',
        source: source(d),
        file: d.file,
        section: pg(d, x.page).name,
        page: x.page + 1,
      })
  ensure(quotes.length, 'Noch keine Markierungen.')
  const md = (s) => s.replace(/[\\*_#[\]<>()!|`~]/g, '\\$&').replace(/\n/g, '\n> ')
  if (kind === 'json') download('Zitate.json', { format: 'lesesteg-zitate/1', quotes })
  else
    download(
      'Zitate.md',
      quotes
        .map(
          (x) =>
            `## ${md(x.title)}\n\n> ${md(x.quote)}\n\n${md(x.author)} · ${md(x.source)} · ${md(x.section)}\n\n${md(x.note)}`,
        )
        .join('\n\n---\n\n'),
      'text/markdown',
    )
  close()
}
function annotation(target) {
  const [id, mid] = target ? target.split(',') : [openId],
    d = get(id),
    match = d.marks.find((m) => m.id === mid)
  const x = match || { ...sel, id: uid(), note: '', color: colors[0] }
  ensure(x.quote, 'Bitte zuerst Text auswählen.')
  modal(
    match ? 'Markierung bearbeiten' : 'Markierung',
    `<blockquote>${esc(x.quote)}</blockquote><small>${esc(detail(d, x.page))}</small><div class="colors">${colors.map((c) => `<label class="${c}"><input type="radio" name="color" value="${c}" ${c === x.color ? 'checked' : ''}>${c}</label>`).join('')}</div>
 <label>Notiz<textarea id="note" rows="3" maxlength="10000">${esc(x.note)}</textarea></label>
 ${submit()}<div class="row">${btn('task', 'Als Aufgabe', 'save')}${match ? btn('erase', 'Löschen', '', '', 'danger') : ''}</div>`,
    () => apply(false),
  )
  async function apply(remove) {
    const next = { ...x, note: val('note'), color: $('input[name=color]:checked').value }
    await change(id, (m) => {
      const current = m.marks.find((k) => k.id === x.id)
      ensure(JSON.stringify(match) === JSON.stringify(current), 'Markierung wurde bereits geändert.')
      m.marks = m.marks.filter((k) => k.id !== x.id)
      if (!remove) {
        ensure(m.marks.length < 5000)
        m.marks.push(next)
      }
    })
    close()
    clearSelection()
    refresh()
    toast(remove ? 'Markierung gelöscht' : 'Markierung gespeichert')
  }
  if (match) $('[data-a=erase]').onclick = safe(() => apply(true))
  $('[data-a=task]').onclick = () => taskDialog(d, { ...x, note: val('note') })
}
function taskDialog(d, x) {
  modal(
    'Aufgabe exportieren',
    field('Titel', 'taskName', (x.note || x.quote).slice(0, 120), 'required') +
      `<label>Fällig am<input type="date" id="due" max="9999-12-31"></label><label>Priorität (1 ist am wichtigsten)<select id="priority">${options([1, 2, 3, 4], 2)}</select></label><small>Die Datei enthält die Textstelle, deine Notiz und die Quelle. Die Aufgabe bleibt außerhalb der Bibliothek.</small>` +
      submit('JSON herunterladen'),
    () => {
      const title = val('taskName'),
        due = val('due')
      ensure(title && (!due || /^\d{4}-\d\d-\d\d$/.test(due)))
      download('Aufgabe.json', {
        format: 'arbeitsschritte/1',
        tasks: [
          {
            id: 'lesesteg-' + x.id,
            title,
            notes: [x.note, x.quote, d.title, detail(d, x.page)].filter(Boolean).join('\n'),
            due,
            priority: Number(val('priority')),
            durationMinutes: 30,
            assignee: '',
            project: d.collection,
            done: false,
          },
        ],
      })
      close()
    },
  )
}

let positionTimer,
  scrollReady = false,
  focusRange = null,
  priorScroll = 0,
  pendingFlush = Promise.resolve()
function scrollRatio() {
  const view = $('#scroll')
  if (!view) return 0
  return Math.max(0, Math.min(1, view.scrollTop / Math.max(1, view.scrollHeight - view.clientHeight)))
}
function position() {
  const d = book(),
    view = $('#scroll'),
    y = scrollRatio(),
    fraction = view.scrollHeight <= view.clientHeight ? 1 : y
  return { page, y, progress: Math.min(1, (page + fraction) / body(d).pages.length) }
}
function savePos() {
  clearTimeout(positionTimer)
  if (!book() || !scrollReady) return pendingFlush
  const next = position(),
    id = openId
  if (JSON.stringify(book().pos) === JSON.stringify(next)) return pendingFlush
  pendingFlush = change(id, (m) => (m.pos = next), false).catch(error)
  return pendingFlush
}
window.addEventListener('pagehide', savePos)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) savePos()
})
async function leave(save = true) {
  stopSpeech()
  if (save) await savePos()
  ++paint
  scrollReady = false
  openId = ''
  clearSelection()
  close()
  reader.hidden = true
  reader.replaceChildren()
  library.hidden = false
  draw()
  window.scrollTo(0, priorScroll)
}
function textPage(p) {
  const el = document.createElement('article')
  el.id = 'paper'
  el.className = 'prose'
  el.dir = 'auto'
  let heads = new Set(p.heads),
    pics = new Map()
  for (let item of p.pics) {
    if (!pics.has(item.at)) pics.set(item.at, [])
    pics.get(item.at).push(item)
  }
  let offsets = Array.from(new Set([0, ...heads, ...pics.keys(), p.text.length])).sort((a, b) => a - b)
  offsets.forEach((start, i) => {
    for (let img of pics.get(start) || []) {
      const e = new Image()
      e.alt = 'Abbildung im Dokument'
      e.src = img.src
      el.append(e)
    }
    const t = p.text.slice(start, offsets[i + 1])
    if (heads.has(start)) {
      let part = t.split('\n')[0],
        h = document.createElement('b')
      h.textContent = part
      el.append(h, t.slice(part.length))
    } else el.append(t)
  })
  return el
}
function byline(d, p, visual) {
  const current = pg(d, p)
  return `<div class="eyebrow">${esc(d.kind + '  ·  ' + d.status)}</div>
 ${p === 0 && !visual ? '<h1>' + esc(d.title) + '</h1>' : ''}
 <small>${esc([d.author, d.file, current.name !== d.title ? current.name : ''].filter(Boolean).join(' · '))}</small> ${d.url ? external(d.url) : ''}`
}
async function read(id, index, hit, scale = 1, y) {
  const d = get(id)
  ensure(d, 'Eintrag fehlt.')
  if (d.kind === 'Link') {
    modal(
      d.title,
      `<p>${esc(d.url)}</p>${external(d.url)}${btn('loadLink', 'Abruf vorbereiten', 'link', id, 'border')}${btn('attach', 'Text hinzufügen', 'edit', id)}${btn('edit', 'Bearbeiten', 'settings', id)}`,
    )
    return
  }
  const seq = ++paint
  stopSpeech()
  clearSelection()
  close()
  const data = body(d),
    p = index ?? d.pos.page,
    current = data.pages[p],
    pdf = d.kind === 'PDF',
    visual = pdf && !pref.flow
  if (!openId) priorScroll = window.scrollY
  openId = id
  page = p
  scrollReady = false
  focusRange = hit || null
  library.hidden = true
  reader.hidden = false
  reader.innerHTML = `<header id="reading"><div class="row">${ib('leave', 'Zur Bibliothek', 'back')}<strong id="documentTitle">${esc(d.title)}</strong></div><div class="row">${ib('edit', 'Bearbeiten', 'edit', d.id)}${btn('settings', 'Aa')}${ib('speech', 'Vorlesen', 'listen')}<button data-a="notes" aria-label="Markierungen">${icon('quote')}<span id="markCount">${d.marks.length}</span></button></div></header>
 <div id="audio" hidden></div>
 <div id="scroll" tabindex="0" aria-label="Leseansicht"><div id="pageBody" class="${visual ? 'original' : ''}">
 <div class="byline">${byline(d, p, visual)}</div>
 <div id="sheet">${visual ? 'Seite wird geladen …' : ''}</div>
 <div class="end">${p + 1 < data.pages.length ? btn('next', 'Weiter', 'next', '', 'border') : btn('finished', d.status === 'Archiv' ? 'Gelesen' : 'Gelesen und archivieren', 'check', '', 'border')}</div></div></div>
 <div id="selection" hidden>${btn('mark', 'Markieren', 'edit', '', 'primary')}${ib('clear', 'Auswahl schließen', 'close')}</div>
 <footer><span id="percentage"></span><div class="row">${ib('prev', 'Vorherige Seite', 'prev', '', p === 0)}<select id="chapter" aria-label="Seite oder Kapitel">${data.pages.map((k, i) => `<option value="${i}" ${i === p ? 'selected' : ''}>${esc(pdf ? k.name + ' / ' + data.pages.length : i + 1 + ' · ' + k.name)}</option>`).join('')}</select>${ib('next', 'Nächste Seite', 'next', '', p + 1 === data.pages.length)}</div>
 ${pdf ? btn('flow', visual ? 'Text' : 'PDF') : ib('stage', 'Ablage ändern', d.status === 'Leseliste' ? 'archive' : 'later')}<progress id="progress" max="1"></progress></footer>`
  const view = $('#scroll'),
    sheet = $('#sheet')
  $('#chapter').onchange = (e) => safe(() => read(id, +e.target.value))()
  if (visual) {
    sheet.className = 'pdf'
    try {
      await renderPDF(data, sheet, p, Math.min(view.clientWidth - 26, 980) * scale)
    } catch (e) {
      if (seq !== paint) return
      toast(e.message + ' Textmodus aktiv.')
      sheet.style.cssText = ''
      sheet.className = ''
      sheet.replaceChildren(textPage(current))
    }
  } else sheet.append(textPage(current))
  if (seq !== paint) return
  decorate()
  await Promise.all([...sheet.querySelectorAll('img')].map((img) => img.decode().catch(() => {})))
  await document.fonts.ready
  if (seq !== paint) return
  view.scrollTop = (view.scrollHeight - view.clientHeight) * (y ?? (index === undefined ? d.pos.y : 0))
  if (hit) $('#paper .target')?.scrollIntoView({ block: 'center' })
  view.focus({ preventScroll: true })
  scrollReady = true
  const track = () => {
    if (!scrollReady || seq !== paint) return
    let pos = position()
    $('#percentage').textContent = Math.round(pos.progress * 100) + '%'
    $('#progress').value = pos.progress
    clearTimeout(positionTimer)
    positionTimer = setTimeout(savePos, 120)
  }
  view.onscroll = track
  track()
}
function decorate() {
  let paper = $('#paper'),
    d = book()
  if (!paper || !d) return
  paper.querySelectorAll('mark').forEach((el) => el.replaceWith(el.textContent))
  paper.normalize()
  let spans = d.marks.filter((m) => m.page === page)
  if (focusRange) spans.push({ ...focusRange, hit: true })
  if (!spans.length) return
  spans.sort((x, y) => x.a - y.a)
  let walker = document.createTreeWalker(paper, NodeFilter.SHOW_TEXT),
    n,
    nodes = [],
    offset = 0
  while ((n = walker.nextNode())) nodes.push(n)
  for (const node of nodes) {
    const hi = offset + node.length
    const active = spans.filter((x) => x.z > offset && x.a < hi)
    if (active.length) {
      let cuts = [
        ...new Set([offset, hi, ...active.flatMap((x) => [Math.max(x.a, offset), Math.min(x.z, hi)])]),
      ].sort((a, b) => a - b)
      const frag = document.createDocumentFragment()
      for (let k = 0; k < cuts.length - 1; k++) {
        const a = cuts[k],
          t = node.data.slice(a - offset, cuts[k + 1] - offset),
          at = active.filter((x) => x.a <= a && x.z > a)
        if (!at.length) frag.append(t)
        else {
          let mark = document.createElement('mark'),
            m = at.find((x) => x.id)
          mark.className = (m?.color || '') + (at.some((x) => x.hit) ? ' target' : '')
          mark.textContent = t
          if (m) {
            mark.dataset.a = 'changeMark'
            mark.dataset.v = d.id + ',' + m.id
            mark.title = m.note || 'Markierung bearbeiten'
          }
          frag.append(mark)
        }
      }
      node.replaceWith(frag)
    }
    offset = hi
  }
}
function clearSelection() {
  sel = null
  getSelection()?.removeAllRanges()
  if ($('#selection')) $('#selection').hidden = true
}
document.addEventListener('selectionchange', () => {
  let s = getSelection(),
    el = $('#paper')
  if (!el || dialog.open || !scrollReady) return
  if (s.isCollapsed || !s.rangeCount || !el.contains(s.anchorNode) || !el.contains(s.focusNode)) {
    if (!$('#selection').matches(':focus-within')) $('#selection').hidden = true
    return
  }
  const range = s.getRangeAt(0)
  const before = range.cloneRange()
  before.selectNodeContents(el)
  before.setEnd(range.startContainer, range.startOffset)
  const a = before.toString().length,
    z = a + range.toString().length
  const quote = pg(book(), page).text.slice(a, z)
  if (quote.length > 20000) {
    toast('Bitte höchstens 20.000 Zeichen markieren.')
    clearSelection()
    return
  }
  sel = { a, z, quote, page }
  $('#selection').hidden = !quote.trim()
})
document.addEventListener('mousedown', (e) => {
  if (e.target.closest('#selection')) e.preventDefault()
})
function notes() {
  const d = book()
  modal(
    'Markierungen',
    d.marks.length
      ? btn('quotes', 'Zitate exportieren', 'save', d.id, 'border') +
          d.marks.map((x) => quoteRow(d, x)).join('')
      : '<p>Wähle beim Lesen eine Textstelle aus und tippe auf „Markieren“. Mit der Tastatur kannst du auch „Textstelle suchen“ verwenden.</p>',
  )
  $('form .stack').insertAdjacentHTML('beforeend', btn('locate', 'Textstelle suchen', 'search', '', 'border'))
}
function locate() {
  modal(
    'Textstelle suchen',
    field('Wortlaut auf dieser Seite', 'find', '', 'autofocus') + '<div id="found"></div>',
  )
  $('#find').oninput = () => {
    let text = pg(book(), page).text,
      q = val('find'),
      index = -1,
      rows = []
    if (q)
      while ((index = text.indexOf(q, index + 1)) >= 0 && rows.length < 100)
        rows.push(
          btn(
            'manual',
            text.slice(Math.max(0, index - 24), index + q.length + 26),
            'edit',
            index + ',' + (index + q.length),
          ),
        )
    $('#found').innerHTML = rows.join('') || 'Keine passende Textstelle.'
  }
}

let utter,
  paused = false,
  token = 0
const synth = window.speechSynthesis
function stopSpeech() {
  token++
  if (utter) {
    if (paused) synth.resume()
    synth.cancel()
  }
  paused = false
  utter = null
  if ($('#audio')) $('#audio').hidden = true
}
function speech() {
  const local = () => synth?.getVoices().filter((v) => !pref.local || v.localService) || []
  modal(
    'Vorlesen',
    `<label class="inline"><input id="local" type="checkbox" ${pref.local ? 'checked' : ''}>Nur lokale Stimmen</label>
 <small>Online-Stimmen können Text an Dritte übertragen. Lokal bedeutet, dass dein Browser die Stimme als lokal meldet.</small>
 <label>Stimme<select id="voices"></select></label>
 <label>Tempo <output id="rateVal">${pref.rate}×</output><input type="range" min="0.5" max="2" step="0.1" id="rate" value="${pref.rate}"></label>
 <p id="missing"></p>${submit('Ab hier vorlesen')}`,
    () => {
      const voice = local().find((v) => v.voiceURI === val('voices'))
      ensure(voice, 'Bitte Stimme wählen.')
      pref.voice = voice.voiceURI
      prefs()
      close()
      const d = book(),
        text = pg(d, page).text
      let start = focusRange?.a ?? 0
      if (!focusRange && $('#paper')) {
        let top = $('#scroll').getBoundingClientRect().top + 12
        const w = document.createTreeWalker($('#paper'), NodeFilter.SHOW_TEXT)
        let n
        while ((n = w.nextNode())) {
          const r = document.createRange()
          r.selectNodeContents(n)
          if (r.getBoundingClientRect().bottom >= top) {
            let lo = 0,
              hi = n.length
            while (lo < hi) {
              const k = (lo + hi) >> 1
              r.setEnd(n, k + 1)
              if (r.getBoundingClientRect().bottom < top) lo = k + 1
              else hi = k
            }
            start += lo
            break
          }
          start += n.length
        }
      }
      if (start >= text.length) start = 0
      stopSpeech()
      const run = token
      const bar = $('#audio')
      bar.innerHTML =
        '<small>Vorlesen</small>' + btn('pause', 'Pause', 'pause') + btn('stop', 'Stopp', 'stop')
      bar.hidden = false
      function next() {
        if (token !== run) return
        if (start >= text.length) {
          stopSpeech()
          return
        }
        let t = text.slice(start, start + 190)
        if (start + t.length < text.length) {
          const end = Math.max(t.lastIndexOf(' '), t.lastIndexOf('\n'))
          if (end > 30) t = t.slice(0, end + 1)
        }
        start += t.length
        if (!t.trim()) return setTimeout(next, 0)
        const u = (utter = new SpeechSynthesisUtterance(t))
        u.voice = voice
        u.rate = pref.rate
        u.lang = voice.lang
        u.onend = () => {
          if (token === run) next()
        }
        u.onerror = () => {
          if (token === run) {
            stopSpeech()
            toast('Vorlesen fehlgeschlagen. Andere Stimme wählen.')
          }
        }
        synth.speak(u)
      }
      next()
    },
  )
  const refreshVoices = () => {
    if (!dialog.open || !$('#voices') || !book()) return
    let voices = local()
    $('#voices').innerHTML = voices
      .map(
        (v) =>
          `<option value="${esc(v.voiceURI)}" ${pref.voice === v.voiceURI ? 'selected' : ''}>${esc(v.name + ' · ' + v.lang + (v.localService ? ' · lokal' : ' · online'))}</option>`,
      )
      .join('')
    const enabled = voices.length && !!pg(book(), page).text.trim()
    $('#missing').textContent = enabled
      ? 'Liest die aktuelle Seite oder das Kapitel ab der Fundstelle oder sichtbaren Zeile.'
      : !voices.length
        ? 'Keine passende Stimme. Bitte im System ein Sprachpaket installieren oder einen Browser mit Sprachausgabe wählen.'
        : 'Kein lesbarer Text auf dieser Seite.'
    $('form [type=submit]').disabled = !enabled
  }
  refreshVoices()
  if (synth) synth.onvoiceschanged = refreshVoices
  $('#local').onchange = (e) => {
    pref.local = e.target.checked
    prefs()
    refreshVoices()
  }
  $('#rate').oninput = (e) => {
    pref.rate = +e.target.value
    $('#rateVal').value = pref.rate + '×'
    prefs()
  }
}
function settings() {
  modal(
    'Einstellungen',
    `<label>Erscheinungsbild<select id="theme">${options(['Automatisch', 'Hell', 'Dunkel'], pref.theme)}</select></label>
 <label class="inline"><input type="checkbox" id="contrast" ${pref.contrast ? 'checked' : ''}>Kontrast erhöhen</label>
 <label>Leseschrift<select id="font">${options(['Serif', 'Sans'], pref.font)}</select></label>
 ${[
   ['size', 'Schriftgröße', 16, 34, 1],
   ['line', 'Zeilenabstand', 1.25, 2.25, 0.05],
   ['width', 'Textbreite', 440, 940, 20],
 ]
   .map(
     ([k, l, min, max, step]) =>
       `<label>${l} <output>${pref[k]}</output><input type="range" min="${min}" max="${max}" step="${step}" value="${pref[k]}" id="${k}"></label>`,
   )
   .join('')}
 <div class="prose sample">Die Wellen erreichen den Steg.</div><small>Die Leseschrift gilt für Fließtext. Wechsle bei PDF dafür zu „Text“.</small>${btn('close', 'Fertig', '', '', 'primary')}`,
  )
  all('form input,form select').forEach(
    (el) =>
      (el.oninput = () => {
        pref[el.id] = el.type === 'checkbox' ? el.checked : el.type === 'range' ? +el.value : el.value
        if (el.type === 'range') el.previousElementSibling.value = el.value
        prefs()
      }),
  )
}
function backups() {
  const versions = history.slice()
  modal(
    'Sicherungen',
    `<p>Speicher · ${mode}. Browserdaten können gelöscht werden. Sichere deine Bibliothek regelmäßig in einer Datei. Die unverschlüsselte Kopie enthält Texte, lokale Bilder, PDF und Notizen.</p>
 ${btn('export', 'Sicherung herunterladen', 'save', '', 'primary')}<label>Lesesteg-Sicherung einlesen<input type="file" id="restore" accept=".json"></label>
 <h3>Automatische Sicherungen</h3><small>Bis zu drei Stände vor Änderungen. Lesefortschritt allein erzeugt keine neue Version.</small>${versions.map((v, i) => btn('undo', new Date(v.at).toLocaleString('de-DE') + ' · ' + v.list.length + ' Titel', 'back', i, 'border')).join('') || '<small>Noch kein früherer Stand</small>'}`,
  )
  const savedRev = rev
  all('[data-a=undo]').forEach(
    (b) =>
      (b.onclick = () =>
        confirmDo(
          'Stand wiederherstellen?',
          'Der gewählte Stand ersetzt die aktuelle Bibliothek.',
          'Wiederherstellen',
          async () => {
            ensure(rev === savedRev, 'Bibliothek inzwischen geändert. Bitte neu öffnen.')
            await update((root) => (root.list = versions[+b.dataset.v].list))
            go()
            toast('Wiederhergestellt')
          },
        )),
  )
  $('#restore').onchange = safe(async (e) => {
    const file = e.target.files[0]
    if (!file) return
    ensure(file.size <= 160 * MB, 'Sicherung größer als 160 MiB.')
    let items
    try {
      items = checkBackup(JSON.parse(await file.text()))
    } catch {
      throw Error('Ungültige Sicherung. Bibliothek unverändert.')
    }
    confirmDo(
      'Bibliothek ersetzen?',
      items.length + ' Titel aus der Sicherung übernehmen und die jetzige Bibliothek ersetzen.',
      'Ersetzen',
      async () => {
        ensure(rev === savedRev, 'Bibliothek inzwischen geändert. Bitte neu öffnen.')
        await addItems(items, true)
        go()
        toast('Sicherung eingelesen')
      },
    )
  })
}
function modelAPI() {
  if (typeof document.modelContext?.registerTool === 'function' && typeof AbortController === 'function')
    return { api: document.modelContext, modern: true }
  if (
    typeof navigator.modelContext?.registerTool === 'function' &&
    typeof navigator.modelContext?.unregisterTool === 'function'
  )
    return { api: navigator.modelContext, modern: false }
}
async function revokeAgent() {
  const active = localAgent
  localAgent = null
  if (!active) return
  active.controller.abort()
  if (!active.modern) await active.api.unregisterTool('lesesteg_count')
}
window.addEventListener('pagehide', () => {
  revokeAgent().catch(() => {})
})
async function toggleAgent(_, button) {
  button.disabled = true
  try {
    if (localAgent) await revokeAgent()
    else {
      const ctx = modelAPI()
      ensure(ctx, 'WebMCP ist hier nicht verfügbar.')
      const controller = new AbortController()
      const registration = { ...ctx, controller }
      const tool = {
        name: 'lesesteg_count',
        description:
          'Zählt nach Einzelbestätigung die Titel der aktiven Lesesteg-Bibliothek. Gibt keine Inhalte aus.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        annotations: { readOnlyHint: true },
        execute: async (_params, options) => {
          const allowed = () =>
            localAgent === registration && !controller.signal.aborted && !options?.signal?.aborted
          const text =
            allowed() &&
            confirm('Nur die Anzahl der Titel der aktuellen Bibliothek mit einem Assistenten teilen?') &&
            allowed()
              ? String(list.length)
              : 'Keine Freigabe'
          return ctx.modern ? text : { content: [{ type: 'text', text }] }
        },
      }
      try {
        if (ctx.modern) await ctx.api.registerTool(tool, { signal: controller.signal })
        else await ctx.api.registerTool(tool)
        localAgent = registration
      } catch {
        controller.abort()
        throw Error('WebMCP konnte nicht registriert werden. Es wurden keine Daten freigegeben.')
      }
    }
    button.textContent = localAgent ? 'Zugriff beenden' : 'Für diesen Tab erlauben'
    $('#agentStatus').textContent = localAgent
      ? 'lesesteg_count ist aktiv. Jeder Aufruf braucht deine Zustimmung.'
      : 'Zugriff beendet.'
  } finally {
    button.disabled = false
  }
}
function help() {
  const can = modelAPI()
  modal(
    'Lesesteg · Hilfe',
    `<p>Öffne „Hinzufügen“ oder ziehe Dateien in die Bibliothek. Ein Titel öffnet die Leseansicht. Über die drei Punkte änderst du Ablage, Quelle, Sammlung und Schlagworte.</p>
 <p>Wähle Text und dann „Markieren“. Über das Zitatsymbol erreichst du alle Stellen im Text, den Export und die Tastatursuche. Bei einem PDF kannst du zwischen Originalseite und Text wechseln.</p>
 <p>⌘ oder Strg + K sucht in der Bibliothek. Esc schließt Fenster oder die Leseansicht. Pfeile links und rechts wechseln die Seite. Alt + M markiert die Auswahl.</p>
 <h3>Privat auf diesem Gerät</h3><p>${esc(info)} Speicher · ${esc(mode)}. Die Daten sind an Browser und Öffnungsort gebunden. Vor einem Umzug eine Sicherung exportieren.</p>
 <p>HTML wird als Text gelesen. Keine Skripte oder externen Bilder. Nur eingebettete Rasterbilder und ausgewählte Begleitbilder. Kein DRM, keine Texterkennung für Scans. Komplexe PDF-Schriften und Layouts können abweichen. EPUB bis 48 MiB entpackt · ${typeof DecompressionStream === 'function' ? 'Dekompression vorhanden' : 'Dekompression fehlt, bitte aktuellen Browser wählen'}.</p>
 <p>Vorlesen · ${synth ? 'Browserfunktion vorhanden, Stimmen abhängig vom System' : 'nicht verfügbar, bitte Systemvorlesefunktion nutzen'}.</p>
 <h3>WebMCP</h3><p role="status" id="agentStatus">${localAgent ? 'lesesteg_count ist aktiv. Jeder Aufruf braucht deine Zustimmung.' : ''}</p><p>${can ? 'Optional kann ein verbundener Assistent in diesem Tab nach Bestätigung die Anzahl der Titel erfahren. Keine Titel oder Textinhalte.' : 'In diesem Browser fehlt die Schnittstelle zur An- und Abmeldung. Die Bibliothek funktioniert ohne Agenten.'}</p>
 ${can ? btn('agent', localAgent ? 'Zugriff beenden' : 'Für diesen Tab erlauben', 'lock', '', 'border') : ''}${btn('license', 'Lizenzen anzeigen', 'file')}`,
  )
}
function jump(v) {
  const [id, p, a, z] = v.split(',')
  return read(id, +p, { a: +a, z: +z })
}
const actions = {
  close,
  menu: () => modal('Bibliothek', '<nav>' + navigation() + '</nav><div>' + tools() + '</div>'),
  filter: (v) => go(v),
  tag: (v) => go('Schlagworte', v),
  folder: (v) => go('Sammlungen', v),
  more: () => {
    limit += 60
    draw()
  },
  switch: () => {
    location.hash = demo ? '' : 'probe'
    location.reload()
  },
  reset: () =>
    confirmDo(
      'Beispiele zurücksetzen?',
      'Änderungen in der Beispielbibliothek werden ersetzt.',
      'Zurücksetzen',
      async () => {
        await addItems(examples(), true)
        go()
      },
    ),
  settings,
  help,
  license: () => modal('Lizenzen', $('#lic').innerHTML),
  agent: toggleAgent,
  backup: backups,
  export: () => download('Sicherung.json', backup()),
  add: adding,
  files,
  paste: () => inserting(),
  url: () => inserting(true),
  loadLink: (v) => inserting(true, get(v)),
  attach: (v) => inserting(false, get(v)),
  edit,
  delete: (id) =>
    confirmDo('Titel entfernen?', get(id).title + ' samt Markierungen entfernen?', 'Entfernen', async () => {
      await update((root) => (root.list = root.list.filter((d) => d.id !== id)))
      close()
      refresh()
    }),
  read: (v) => read(v),
  jump,
  leave: () => leave(),
  prev: () => page && read(openId, page - 1),
  next: () => page + 1 < body(book()).pages.length && read(openId, page + 1),
  finished: async () => {
    await change(openId, (d) => {
      d.status = 'Archiv'
      d.pos.progress = 1
    })
    await leave(false)
    toast('Im Archiv')
  },
  stage: () => edit(openId),
  flow: () => {
    pref.flow = !pref.flow
    prefs()
    return read(openId, page, null, 1, scrollRatio())
  },
  speech,
  pause: (_, el) => {
    paused = !paused
    if (paused) synth.pause()
    else synth.resume()
    el.innerHTML = icon(paused ? 'play' : 'pause') + (paused ? 'Weiter' : 'Pause')
  },
  stop: stopSpeech,
  mark: () => annotation(),
  clear: clearSelection,
  changeMark: annotation,
  notes,
  locate,
  manual: (v) => {
    const [a, z] = v.split(',').map(Number)
    sel = { page, a, z, quote: pg(book(), page).text.slice(a, z) }
    annotation()
  },
  quotes: (id) =>
    modal(
      'Zitate exportieren',
      '<p>' +
        (id ? 'Alle Markierungen dieses Titels.' : 'Markierungen der gewählten Formate.') +
        '</p>' +
        btn('md', 'Markdown', 'save', id, 'primary') +
        btn('json', 'JSON', 'save', id, 'border'),
    ),
  md: (v) => quoteExport('md', v),
  json: (v) => quoteExport('json', v),
}
document.addEventListener(
  'click',
  safe(async (e) => {
    const el = e.target.closest('[data-a]')
    if (!el || el.disabled || (el.tagName === 'MARK' && !getSelection().isCollapsed)) return
    const fn = actions[el.dataset.a]
    if (typeof fn === 'function') await fn(el.dataset.v || '', el)
  }),
)
document.addEventListener('keydown', (e) => {
  if (dialog.open) return
  if (e.key === 'Escape') {
    if (openId) safe(() => leave())()
    else go()
    return
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    safe(async () => {
      if (openId) await leave()
      $('#q').focus()
    })()
    return
  }
  if (!openId || e.target.matches('input,textarea,select')) return
  if (e.altKey && e.code === 'KeyM' && sel) safe(actions.mark)()
  if (e.key === 'ArrowRight') safe(actions.next)()
  if (e.key === 'ArrowLeft') safe(actions.prev)()
})
window.addEventListener('dragover', (e) => e.preventDefault())
window.addEventListener('drop', (e) => {
  e.preventDefault()
  if (!openId && !dialog.open) safe(() => importFiles([...e.dataTransfer.files]))()
})
let resizeTimer
window.addEventListener('resize', () => {
  if ($('#q')) $('#q').placeholder = innerWidth < 390 ? 'Suchen' : 'Bibliothek durchsuchen'
  clearTimeout(resizeTimer)
  resizeTimer = setTimeout(() => {
    if (!dialog.open && book()?.kind === 'PDF' && !pref.flow)
      safe(() => read(openId, page, focusRange, 1, scrollRatio()))()
  }, 240)
})
async function init() {
  prefs()
  ensure(
    crypto.randomUUID && window.HTMLDialogElement,
    'Bitte einen aktuellen Browser und eine lokale Datei, localhost oder HTTPS verwenden.',
  )
  await connect(demo, () => {
    refresh()
    toast('Änderung aus anderem Tab übernommen')
  })
  if (demo && !list.length && !rev) await addItems(examples(), true)
  top()
  draw()
  info =
    location.protocol === 'file:'
      ? 'Die HTML-Datei läuft offline.'
      : 'Diese Adresse zum Offline-Lesen als HTML-Datei sichern.'
  if (location.protocol !== 'file:' && 'serviceWorker' in navigator)
    try {
      await navigator.serviceWorker.register('./sw.js')
      await navigator.serviceWorker.ready
      info = 'Offline-Kopie der App im Browser verfügbar.'
    } catch {}
}
init().catch((e) => ($('#shelf').textContent = 'Start fehlgeschlagen. ' + e.message))
