import { parseDocument, DomUtils } from 'htmlparser2'
import { marked } from 'marked'
import PostalMime from 'postal-mime'
import * as pdf from 'pdfjs-dist'

export const MB = 1024 ** 2
export function ensure(ok, msg = 'Datei oder Sicherung ist ungültig.') {
  if (!ok) throw Error(msg)
}
export const uid = () => crypto.randomUUID()
export function url(s) {
  if (!s) return ''
  let u
  try {
    u = new URL(s)
  } catch {
    throw Error('Bitte eine vollständige Webadresse eingeben.')
  }
  ensure(
    (u.protocol === 'https:' || u.protocol === 'http:') &&
      !u.username &&
      !u.password &&
      !u.hash &&
      !Array.from(u.searchParams.keys()).some((k) =>
        /token|secret|signature|key|auth|passwd|password|credential|session|code|^sig$/i.test(k),
      ) &&
      u.href.length <= 2048,
    'Nur öffentliche HTTP(S)-Adressen ohne Zugangsdaten, Schlüssel oder Fragment verwenden.',
  )
  return u.href
}
export function b64(raw) {
  let s = ''
  for (let i = 0; i < raw.length; i += 16384) s += String.fromCharCode(...raw.subarray(i, i + 16384))
  return btoa(s)
}
export const bytes = (s) =>
  Uint8Array.fromBase64 ? Uint8Array.fromBase64(s) : Uint8Array.from(atob(s), (x) => x.charCodeAt(0))
const decode = (raw) => new TextDecoder(raw[0] === 255 && raw[1] === 254 ? 'utf-16le' : 'utf-8').decode(raw)
export const raster = /^data:image\/(?:jpeg|png|gif|webp);base64,[a-z0-9+/]+={0,2}$/i
function picture(path, data) {
  let type = path.split('.').pop().toLowerCase().replace(/^jpg$/, 'jpeg')
  if (data?.length && data.length <= 3 * MB && ['jpeg', 'png', 'gif', 'webp'].includes(type))
    return 'data:image/' + type + ';base64,' + b64(data)
}
function xml(raw) {
  return parseDocument(decode(raw), { xmlMode: true })
}
const nodes = (root, tag) => DomUtils.findAll((n) => n.name.split(':').pop() === tag, root.children)
const field = (root, tag) =>
  DomUtils.textContent(nodes(root, tag)[0] || [])
    .trim()
    .replace(/\s+/g, ' ')
function article(html, resolve = () => '', fallback = 'Artikel') {
  const doc = parseDocument(html),
    root = nodes(doc, 'article')[0] || nodes(doc, 'main')[0] || nodes(doc, 'body')[0] || doc
  let title = field(doc, 'title') || field(root, 'h1')
  let author = nodes(doc, 'meta').find((n) => n.attribs.name?.toLowerCase() === 'author')?.attribs.content
  let text = '',
    pics = [],
    heads = [],
    cost = 0,
    count = 0
  const line = () => {
    if (text && !text.endsWith('\n\n')) {
      text = text.trimEnd()
      if (text) text += '\n\n'
    }
  }
  function visit(n, depth = 0) {
    ensure(depth <= 100 && ++count <= 120000, 'HTML zu komplex.')
    if (n.type === 'text') {
      text += n.data
        .replace(/\s+/g, ' ')
        .replace(/^\s+/, text.endsWith('\n') || text.endsWith(' ') || !text ? '' : ' ')
      return
    }
    let tag = n.name
    if (
      [
        'script',
        'style',
        'head',
        'template',
        'noscript',
        'iframe',
        'video',
        'audio',
        'svg',
        'object',
        'embed',
        'canvas',
        'form',
        'nav',
        'aside',
        'footer',
        'button',
      ].includes(tag) ||
      n.attribs?.hidden !== undefined ||
      n.attribs?.['aria-hidden'] === 'true'
    )
      return
    if (tag === 'img') {
      const src = n.attribs.src || '',
        pic = raster.test(src) ? src : resolve(src)
      if (pic && raster.test(pic) && pic.length <= 4.2 * MB) {
        ensure((cost += pic.length) < 32 * MB && pics.length < 180, 'Zu viele Bilder.')
        line()
        pics.push({ at: text.length, src: pic })
      } else if (n.attribs.alt) text += ' [' + n.attribs.alt + '] '
      return
    }
    let block = /^(p|div|section|h[1-6]|blockquote|li|br|tr|pre|figcaption|figure|hr)$/.test(tag)
    if (block) line()
    if (/^h[1-6]$/.test(tag)) heads.push(text.length)
    if (tag === 'li') text += '• '
    for (let child of n.children || []) visit(child, depth + 1)
    if (tag === 'td' || tag === 'th') text += '  '
    if (block) line()
  }
  visit(root)
  text = text.trimEnd()
  return {
    title,
    author,
    page: {
      name: field(root, 'h1') || field(root, 'h2') || title || fallback,
      text,
      heads: heads.filter((h) => h < text.length),
      pics: pics.map((i) => ({ ...i, at: Math.min(i.at, text.length) })),
    },
  }
}
async function limited(stream, limit) {
  const reader = stream.getReader(),
    chunks = []
  let size = 0
  while (true) {
    let { done, value } = await reader.read()
    if (done) break
    if ((size += value.length) > limit) {
      reader.cancel()
      throw Error('Größenlimit überschritten.')
    }
    chunks.push(value)
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer())
}
// Never trust the ZIP size declarations. Count every emitted byte as well.
async function unzip(raw) {
  const v = new DataView(raw.buffer, raw.byteOffset, raw.length),
    u = (i) => v.getUint16(i, true),
    w = (i) => v.getUint32(i, true)
  let i = raw.length - 22
  while (i >= 0 && i >= raw.length - 65557 && w(i) !== 0x06054b50) i--
  ensure(
    i >= 0 && w(i) === 0x06054b50 && u(i + 10) > 0 && u(i + 10) <= 2000,
    'EPUB-Archiv fehlt oder enthält über 2.000 Dateien.',
  )
  const total = u(i + 10),
    out = new Map()
  let budget = 48 * MB
  i = w(i + 16)
  for (let k = 0; k < total; k++) {
    ensure(w(i) === 0x02014b50 && !(u(i + 8) & 1), 'Archiv defekt oder verschlüsselt.')
    const len = u(i + 28),
      path = decode(raw.slice(i + 46, i + 46 + len)),
      packed = w(i + 20),
      n = w(i + 24),
      off = w(i + 42),
      method = u(i + 10)
    ensure(
      !out.has(path) && !/(^\/|\\|(^|\/)\.\.(\/|$)|\0)/.test(path) && w(off) === 0x04034b50,
      'Ungültiger Archivpfad.',
    )
    ensure(
      n <= 12 * MB && (budget -= n) >= 0 && n <= Math.max(1024 * 128, packed * 160),
      'Archiv zu groß oder zu stark komprimiert.',
    )
    i += 46 + len + u(i + 30) + u(i + 32)
    const start = off + 30 + u(off + 26) + u(off + 28)
    ensure(start + packed <= raw.length && (method === 0 || method === 8), 'Unbekannte ZIP-Kompression.')
    let data = raw.subarray(start, start + packed)
    if (method === 8)
      data = await limited(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')), n)
    ensure(data.length === n, 'Falsche Dateilänge im Archiv.')
    out.set(path, data)
  }
  return out
}
async function epub(raw) {
  let files = await unzip(raw)
  const get = (name) => {
    ensure(files.has(name), 'Buchteil fehlt im EPUB.')
    return files.get(name)
  }
  ensure(!files.has('META-INF/encryption.xml'), 'Dieses Buch enthält geschützte oder verschleierte Inhalte.')
  const opf = nodes(xml(get('META-INF/container.xml')), 'rootfile')[0]?.attribs['full-path']
  const pack = xml(get(opf))
  function rel(base, href) {
    try {
      const u = new URL(href, new URL(base, 'https://book.invalid/'))
      return u.origin === 'https://book.invalid' ? decodeURIComponent(u.pathname.slice(1)) : ''
    } catch {
      return ''
    }
  }
  const refs = new Map(nodes(pack, 'item').map((n) => [n.attribs.id, rel(opf, n.attribs.href)]))
  let pages = [],
    size = 0
  for (const item of nodes(pack, 'itemref')) {
    let path = refs.get(item.attribs.idref)
    let { page } = article(
      decode(get(path)),
      (s) => {
        const file = rel(path, s)
        return file && picture(file, files.get(file))
      },
      'Kapitel ' + (pages.length + 1),
    )
    if (!page.text && !page.pics.length) continue
    ensure((size += JSON.stringify(page).length) <= 48 * MB && pages.length < 800, 'Buch zu groß.')
    pages.push(page)
  }
  return { title: field(pack, 'title'), author: field(pack, 'creator'), pages }
}
let pdfPort
async function openPDF(raw) {
  if (!pdfPort) {
    let src = URL.createObjectURL(new Blob([PDF_WORKER], { type: 'text/javascript' }))
    pdf.GlobalWorkerOptions.workerSrc = src
    pdfPort = new Worker(src)
    pdf.GlobalWorkerOptions.workerPort = pdfPort
  }
  let task = pdf.getDocument({
    data: raw,
    isEvalSupported: false,
    useWorkerFetch: false,
    useWasm: false,
    enableXfa: false,
    maxImageSize: 16000000,
    useSystemFonts: true,
    verbosity: 0,
  })
  task.onPassword = () => task.destroy()
  let timer
  try {
    return await Promise.race([
      task.promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error()), 20000)
      }),
    ])
  } catch {
    task.destroy()
    throw Error('PDF nicht lesbar oder passwortgeschützt. Bitte eine freie Datei mit Textschicht wählen.')
  } finally {
    clearTimeout(timer)
  }
}
function runs(content) {
  return content.items.map((i) => i.str + (i.hasEOL && i.str ? '\n' : ''))
}
async function readPDF(raw) {
  const source = b64(raw),
    book = await openPDF(raw)
  try {
    ensure(book.numPages <= 500, 'Höchstens 500 PDF-Seiten.')
    const meta = await book.getMetadata(),
      pages = []
    let size = 0
    for (let i = 1; i <= book.numPages; i++) {
      const page = await book.getPage(i),
        text = runs(await page.getTextContent()).join('')
      ensure((size += text.length) <= 5000000, 'Zu viel PDF-Text.')
      pages.push({ name: 'Seite ' + i, text, pics: [], heads: [] })
      page.cleanup()
    }
    return { title: meta.info.Title, author: meta.info.Author, pages, source }
  } finally {
    await book.destroy()
  }
}
export async function renderPDF(content, panel, index, width) {
  const book = await openPDF(bytes(content.source))
  try {
    const page = await book.getPage(index + 1),
      base = page.getViewport({ scale: 1 }),
      scale = width / base.width,
      viewport = page.getViewport({ scale })
    ensure(
      viewport.height > 0 && viewport.height < 6000 && viewport.height * width < 5000000,
      'Diese Seite ist zu groß. Bitte im Textmodus lesen.',
    )
    const canvas = document.createElement('canvas'),
      layer = document.createElement('div')
    const density = Math.min(2, Math.sqrt(10000000 / (width * viewport.height)))
    canvas.width = width * density
    canvas.height = viewport.height * density
    layer.className = 'textLayer'
    layer.id = 'paper'
    panel.style.cssText =
      'width:' + width + 'px;height:' + viewport.height + 'px;--total-scale-factor:' + scale * page.userUnit
    panel.replaceChildren(canvas, layer)
    const data = await page.getTextContent(),
      parts = runs(data)
    ensure(
      parts.join('') === content.pages[index].text,
      'Die Textschicht weicht ab. Bitte Textmodus verwenden.',
    )
    await page.render({
      canvasContext: canvas.getContext('2d'),
      viewport,
      transform: [density, 0, 0, density, 0, 0],
      annotationMode: pdf.AnnotationMode.DISABLE,
    }).promise
    const tl = new pdf.TextLayer({ container: layer, viewport, textContentSource: data })
    await tl.render()
    tl.textDivs.forEach((div, i) => {
      div.textContent = parts[i]
    })
    ensure(layer.textContent === parts.join(''), 'Textschicht zu komplex.')
  } finally {
    await book.destroy()
  }
}
export const kinds = ['Artikel', 'Text', 'Markdown', 'Newsletter', 'EPUB', 'PDF', 'Link']
export function doc(kind, title, author, file, link, data) {
  const pages = data.pages || [data.page]
  ensure(
    pages.some((p) => p?.text.trim() || p?.pics.length) || kind === 'Link',
    'Kein lesbarer Inhalt. Bei Scans zuerst eine Texterkennung durchführen.',
  )
  const cut = (s) =>
    String(s || '')
      .trim()
      .slice(0, 300)
  pages.forEach((p) => (p.name = cut(p.name) || kind))
  return {
    meta: {
      id: uid(),
      title: cut(title) || cut(data.title) || cut(file) || cut(link) || 'Ohne Titel',
      author: cut(author) || cut(data.author),
      file: cut(file),
      url: url(link),
      kind,
      created: Date.now(),
      status: 'Eingang',
      collection: '',
      tags: [],
      marks: [],
      pos: { page: 0, y: 0, progress: 0 },
    },
    body: { pages, source: data.source || '' },
  }
}
export function pasted(value, format, title = '', author = '', link = '', file = '', resolve) {
  ensure(value.length <= 5000000, 'Text zu groß.')
  let text = value.trim().replace(/\r\n?/g, '\n')
  const data =
    format === 'Artikel'
      ? article(text, resolve)
      : format === 'Markdown'
        ? article(marked.parse(text))
        : { page: { name: format, text, heads: [], pics: [] } }
  return doc(format, title, author, file, link, data)
}
export async function fromFile(file, images) {
  ensure(file.size > 0 && file.size <= 25 * MB, 'Leere Datei oder größer als 25 MiB.')
  let ext = file.name.split('.').pop().toLowerCase(),
    raw = new Uint8Array(await file.arrayBuffer())
  const make = (k, d) => doc(k, '', '', file.name, '', d)
  if (ext === 'pdf') return make('PDF', await readPDF(raw))
  if (ext === 'epub') return make('EPUB', await epub(raw))
  if (ext === 'eml') {
    const mail = await PostalMime.parse(raw, {
      maxNestingDepth: 24,
      maxHeadersSize: 512 * 1024,
      maxPartCount: 300,
    })
    ensure((mail.headers.length && mail.subject) || mail.from, 'Keine lesbare EML-Nachricht.')
    const parts = new Map()
    for (let a of mail.attachments)
      if (a.contentId && a.mimeType.startsWith('image/'))
        parts.set(
          'cid:' + a.contentId.replace(/[<>]/g, ''),
          picture('.' + a.mimeType.slice(6), new Uint8Array(a.content)),
        )
    let data = mail.html
      ? article(mail.html, (s) => parts.get(s), 'Nachricht')
      : { page: { name: 'Nachricht', text: mail.text || '', heads: [], pics: [] } }
    return make('Newsletter', { ...data, title: mail.subject, author: mail.from?.name })
  }
  let kind = {
    txt: 'Text',
    text: 'Text',
    md: 'Markdown',
    markdown: 'Markdown',
    html: 'Artikel',
    htm: 'Artikel',
    xhtml: 'Artikel',
  }[ext]
  ensure(kinds.includes(kind), 'Dateiformat nicht unterstützt.')
  const text = decode(raw)
  ensure(!text.includes('\0'), 'Binärdaten statt Text.')
  return pasted(text, kind, '', '', '', file.name, (s) => images.get(s.replace(/^\.\//, '')))
}
export async function fetchArticle(link, title, author) {
  const u = new URL(url(link))
  ensure(
    u.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(u.hostname),
    'Abruf nur per HTTPS oder vom lokalen Testserver.',
  )
  let response
  try {
    response = await fetch(u, {
      mode: 'cors',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    })
  } catch {
    throw Error(
      'Kein Zugriff. Die Seite muss CORS zulassen und direkt erreichbar sein. Alternativ HTML-Datei oder Text einfügen.',
    )
  }
  const type = response.headers.get('Content-Type') || ''
  ensure(
    response.ok && /^(?:text\/(?:html|plain)|application\/xhtml\+xml)/i.test(type),
    'Kein lesbarer Webartikel. Bitte HTML oder Text einfügen.',
  )
  return pasted(
    decode(await limited(response.body, 5 * MB)),
    type.includes('plain') ? 'Text' : 'Artikel',
    title,
    author,
    u.href,
  )
}
