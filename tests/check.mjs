import { chromium, webkit } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import os from 'node:os'
import http from 'node:http'
import assert from 'node:assert/strict'
import { fixtures } from './fixtures.mjs'
fs.mkdirSync('.work', { recursive: true })
const root = path.resolve(process.env.DIST || '.'),
  work = fs.mkdtempSync(path.resolve('.work/run-'))
const net = [],
  errors = []
let hits = []
const server = http.createServer((req, res) => {
  hits.push(req.url)
  const filename =
    req.url === '/sw.js'
      ? 'sw.js'
      : req.url === '/story'
        ? 'story'
        : req.url === '/index.html'
          ? 'index.html'
          : null
  if (!filename) {
    res.writeHead(404)
    res.end()
    return
  }
  res.writeHead(200, {
    'Content-Type': filename === 'sw.js' ? 'text/javascript' : 'text/html; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
  })
  res.end(
    filename === 'story'
      ? '<title>Lokaler Bericht</title><article><p>Schilfrohr am Ufer</p><img src="/tracker"></article>'
      : fs.readFileSync(path.join(root, filename)),
  )
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const origin = 'http://127.0.0.1:' + server.address().port
const files = await fixtures(work, origin)
const site = { file: pathToFileURL(root + '/index.html').href, http: origin + '/index.html' }
const sleep = (n) => new Promise((r) => setTimeout(r, n))
const out = path.resolve('screenshots')
fs.mkdirSync(out, { recursive: true })
for (const [id, engine] of Object.entries({ chromium, webkit })) {
  if (process.env.ENGINE && !process.env.ENGINE.includes(id)) continue
  const wk = path.join(os.homedir(), 'Library/Caches/ms-playwright/webkit-2405/pw_run.sh')
  const browser = await engine.launch({
    headless: true,
    ...(id === 'webkit' && !fs.existsSync(engine.executablePath()) && fs.existsSync(wk)
      ? { executablePath: wk }
      : {}),
  })
  try {
    for (const [kind, address] of Object.entries(site)) {
      if (process.env.MODE && !process.env.MODE.includes(kind)) continue
      console.log(id, browser.version(), kind)
      const context = async () => {
        let c = await browser.newContext({
          viewport: { width: 1360, height: 920 },
          acceptDownloads: true,
          locale: 'de-DE',
        })
        c.setDefaultTimeout(5000)
        c.on('request', (req) => {
          if (/^https?:/.test(req.url()) && !req.url().startsWith(origin + '/')) net.push(req.url())
        })
        c.on('page', (p) => {
          p.on('pageerror', (e) => {
            errors.push(e.message)
            console.log('error', e.message)
          })
          p.on('console', (m) => {
            if (['warning', 'error'].includes(m.type())) console.log(m.type(), m.text().slice(0, 250))
          })
        })
        return c
      }
      let c = await context(),
        p = await c.newPage()
      const $ = (s) => p.locator(s),
        click = (s) => $(s).first().click(),
        a = (s, ctx = '') => click(ctx + ' [data-a="' + s + '"]'),
        fill = (s, v) => $(s).fill(v)
      const load = async () => {
        await p.goto(address)
        await $('#q').waitFor()
      }
      const upload = async (fs) => {
        let wait = p.waitForEvent('filechooser')
        await a('files', '.welcome')
        await (await wait).setFiles(fs)
      }
      const shot = async (n) => {
        await sleep(250)
        await p.screenshot({ path: out + '/' + n + '.png' })
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Überbreite ' + n)
      }
      try {
        await load()
        console.log('storage', await $('#banner').innerText())
        if (id === 'chromium' && kind === 'file') await shot('01-Start')
        await upload(files)
        await $('.story').first().waitFor({ timeout: 23000 })
        await sleep(220)
        console.log(await $('.story strong').allTextContents(), await $('#modal').textContent())
        assert.equal(await $('.story').count(), 6)
        const selectTitle = async (s) => {
          await $('.story').filter({ hasText: s }).first().click()
          await $('#paper').waitFor()
        }
        const submit = () => click('dialog [type=submit]')
        const down = async (s) => {
          const pending = p.waitForEvent('download')
          await click(s)
          const d = await pending,
            f = work + '/' + id + kind + Date.now() + d.suggestedFilename()
          await d.saveAs(f)
          return f
        }
        const json = async (s) => JSON.parse(fs.readFileSync(await down(s), 'utf8'))
        const until = async (q, t) => {
          await p.waitForFunction(([q, t]) => document.querySelector(q)?.textContent.includes(t), [q, t])
        }
        const changed = async () => {
          await $('#modal').waitFor({ state: 'hidden' })
          await sleep(190)
        }
        const read = async (s) => {
          await selectTitle(s)
          await sleep(230)
        }
        const goBack = async () => {
          await a('leave')
          await $('#q').waitFor()
        }
        const checkTarget = async (q, phrase) => {
          await $('#paper .' + q)
            .first()
            .waitFor()
          const where = await p.evaluate(
            ([q, phrase]) => {
              const paper = document.querySelector('#paper'),
                hit = paper.querySelector('.' + q),
                r = document.createRange()
              r.selectNodeContents(paper)
              r.setEndBefore(hit)
              return [r.toString().length, paper.textContent.lastIndexOf(phrase), hit.textContent]
            },
            [q, phrase],
          )
          assert.deepEqual(where, [where[1], where[1], phrase])
        }
        const markLast = async (t, note, col, mouse = false) => {
          const b = await p.evaluate((t) => {
            const el = document.querySelector('#paper'),
              w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
            let k = el.textContent.lastIndexOf(t),
              n
            while ((n = w.nextNode())) {
              if (n.length > k) {
                const r = document.createRange()
                r.setStart(n, k)
                r.setEnd(n, k + t.length)
                let s = getSelection()
                s.removeAllRanges()
                s.addRange(r)
                const b = r.getBoundingClientRect()
                return [b.x, b.y + b.height / 2, b.right]
              }
              k -= n.length
            }
          }, t)
          if (mouse) {
            await p.evaluate(() => getSelection().removeAllRanges())
            await p.mouse.move(b[0] + 1, b[1])
            await p.mouse.down()
            await p.mouse.move(b[2] - 1, b[1], { steps: 14 })
            await p.mouse.up()
          }
          await a('mark')
          assert.equal(await $('blockquote').textContent(), t)
          await fill('#note', note)
          await click('input[value="' + col + '"]')
          await submit()
          await changed()
          await checkTarget(col, t)
        }
        const editTitle = async (s) =>
          $('.entry').filter({ hasText: s }).first().locator('[data-a=edit]').click()
        const setTab = async (tab) => {
          await click('#nav [data-v="' + tab + '"]')
        }
        await read('Forschung im Watt')
        await $('#paper.textLayer span').first().waitFor()
        await a('next')
        await until('#paper', 'Messpunkt 2')
        await sleep(250)
        assert(
          await $('.pdf canvas').evaluate((c) =>
            c
              .getContext('2d')
              .getImageData(0, 0, c.width, c.height)
              .data.some((x) => x < 80),
          ),
        )
        await markLast('Dieselbe Stelle im Watt', 'Tidenmarke', 'Minze', id === 'chromium')
        if (id === 'chromium' && kind === 'file') await shot('03-PDF')
        await a('flow')
        await $('#paper.prose').waitFor()
        await checkTarget('Minze', 'Dieselbe Stelle im Watt')
        await a('flow')
        await $('#paper.textLayer').waitFor()
        await checkTarget('Minze', 'Dieselbe Stelle im Watt')
        await a('prev')
        await until('#paper', 'Messpunkt 1')
        await sleep(210)
        await goBack()
        await read('flache Küste')
        await until('#paper', 'Felsen')
        assert.equal(await $('#paper img').evaluate((i) => i.naturalWidth), 1)
        await $('#chapter').selectOption('1')
        await until('#paper', 'Dünen')
        await sleep(230)
        await markLast('Auf dem Kamm', 'Küstenschutz', 'Lavendel')
        await a('notes')
        await a('changeMark', '#modal')
        await a('task')
        await fill('#taskName', 'Treibholz prüfen')
        await fill('#due', '2027-01-19')
        const task = await json('dialog [type=submit]')
        assert.equal(task.format, 'arbeitsschritte/1')
        assert.equal(task.tasks[0].due, '2027-01-19')
        assert.equal(task.tasks[0].title, 'Treibholz prüfen')
        assert.match(task.tasks[0].notes, /Auf dem Kamm/)
        await goBack()
        for (const [title, content] of [
          ['Flaschenpost', 'Seeigel'],
          ['Beobachtungen', 'Kuckuck'],
          ['feiner Sand', 'Strandhafer'],
        ]) {
          await read(title)
          await until('#paper', content)
          assert(!(await p.evaluate(() => window.pwn)))
          if (title === 'Beobachtungen') assert.equal(await $('#paper img').count(), 1)
          await goBack()
        }
        await read('Probe.txt')
        if (id === 'chromium' && kind === 'file') {
          await a('speech')
          await $('#rate').fill('0.8')
          await submit()
          await a('pause')
          await until('#audio', 'Weiter')
          await a('pause')
          await a('stop')
          assert(!(await $('#audio').isVisible()))
        }
        await $('#scroll').evaluate((el) => (el.scrollTop = (el.scrollHeight - el.clientHeight) * 0.54))
        await sleep(440)
        await p.close()
        p = await c.newPage()
        await load()
        await read('Probe.txt')
        assert(
          Math.abs(
            (await $('#scroll').evaluate((el) => el.scrollTop / (el.scrollHeight - el.clientHeight))) - 0.54,
          ) < 0.01,
        )
        await goBack()
        await fill('#q', 'Tidenmarke')
        await click('.result')
        await checkTarget('target', 'Dieselbe Stelle im Watt')
        assert.match(await $('#paper').textContent(), /Messpunkt 2/)
        await goBack()
        await fill('#q', 'Auf dem Kamm')
        await $('.result').nth(4).click()
        await checkTarget('target', 'Auf dem Kamm')
        await until('#paper', 'Dünen')
        await goBack()
        await setTab('Markierungen')
        assert.equal(await $('.entry').count(), 2)
        await a('quotes')
        const quotes = await json('[data-a=json]')
        assert.equal(quotes.quotes.length, 2)
        const x = quotes.quotes.find((q) => q.color === 'Minze')
        assert.equal(x.page, 2)
        assert.equal(x.author, 'Arbeitskreis Watt')
        assert.equal(x.source, 'Watt.pdf')
        await a('quotes')
        assert.match(fs.readFileSync(await down('[data-a=md]'), 'utf8'), /Atelier Wind · Buch.epub · Dünen/)
        console.log('Dateien, PDF, EPUB, Sprünge, Tababbruch, Zitate, Aufgabe geprüft')
        await setTab('Bibliothek')
        await editTitle('Probe.txt')
        await fill('#name', 'Blaue Stunde')
        await fill('#folder', 'Küsten')
        await fill('#tags', 'Watt, Dünen')
        await $('#stage').selectOption('Leseliste')
        await submit()
        await changed()
        await setTab('Leseliste')
        assert.equal(await $('.story').count(), 1)
        await a('folder', '#nav')
        assert.equal(await $('.story').count(), 1)
        await a('tag', '#nav')
        await until('.story', 'Blaue Stunde')
        await setTab('Bibliothek')
        await $('#kind').selectOption('EPUB')
        assert.equal(await $('.story').count(), 1)
        await $('#kind').selectOption('Alle Formate')
        await $('#sort').selectOption('Titel')
        assert.equal(await $('.story strong').first().textContent(), 'Beobachtungen')
        await a('add')
        await a('url', 'dialog')
        await fill('#link', origin + '/story')
        await fill('#name', 'URL Probe')
        await submit()
        await changed()
        await click('.story:has-text("URL Probe")')
        await a('loadLink')
        await a('downloadWeb')
        await changed()
        await read('URL Probe')
        await until('#paper', 'Schilfrohr')
        await goBack()
        await a('add')
        await a('paste', 'dialog')
        await fill('#clip', '<article>Eine Testseite<script>window.pwn=1</script></article>')
        await $('#format').selectOption('Artikel')
        await fill('#name', 'Zettelkasten')
        await submit()
        await changed()
        await read('Zettelkasten')
        assert.equal(await $('#paper').textContent(), 'Eine Testseite')
        await a('speech')
        console.log('Stimmen', await $('#voices option').count())
        await $('#rate').fill('1.5')
        await $('#local').uncheck()
        await $('#local').check()
        if (await $('#voices option').count()) {
          const names = await $('#voices option').allTextContents()
          const n = names.findIndex((s) => s.includes('de-'))
          await $('#voices').selectOption({ index: n >= 0 ? n : 0 })
          await submit()
          if (await $('#audio').isVisible()) {
            await a('stop')
            assert(!(await $('#audio').isVisible()))
          }
        } else {
          assert(await $('form [type=submit]').isDisabled())
          await a('close')
        }
        await a('notes')
        await a('locate')
        await fill('#find', 'Testseite')
        await a('manual')
        await submit()
        await changed()
        await a('notes')
        await a('changeMark', '#modal')
        await a('erase')
        await changed()
        assert.equal(await $('#markCount').textContent(), '0')
        await a('finished')
        await setTab('Archiv')
        await until('.story', 'Zettelkasten')
        await editTitle('Zettelkasten')
        await a('delete')
        await submit()
        await changed()
        assert.equal(await $('.story').count(), 0)
        await a('backup')
        await a('undo')
        await submit()
        await changed()
        await until('#results', 'Zettelkasten')
        await a('add')
        const choose = p.waitForEvent('filechooser')
        await a('files', 'dialog')
        await (await choose).setFiles(work + '/Gross.epub')
        await until('#modal', 'Archiv zu groß')
        await a('close')
        await a('backup')
        await $('#restore').setInputFiles(work + '/kaputt.json')
        await until('#error', 'Ungültig')
        const savedFile = await down('[data-a=export]'),
          saved = JSON.parse(fs.readFileSync(savedFile))
        assert.equal(saved.items.length, 8)
        const tampered = structuredClone(saved)
        tampered.items.find((i) => i.meta.marks.length).meta.marks[0].quote = 'Lüge'
        fs.writeFileSync(work + '/bad.json', JSON.stringify(tampered))
        await $('#restore').setInputFiles(work + '/bad.json')
        await sleep(220)
        await until('#error', 'Ungültig')
        await a('close')
        await a('help')
        await a('license')
        await until('pre', 'Apache License')
        await a('close')
        console.log('Filter, CORS, HTML, Archiv, Sicherung und ungültige Daten geprüft')
        await a('add')
        await a('url', 'dialog')
        await fill('#link', origin + '/story?key=example')
        await submit()
        await until('#error', 'Zugangsdaten')
        await a('close')
        await a('add')
        await a('url', 'dialog')
        await fill('#link', origin + '/blocked')
        await a('downloadWeb')
        await until('#error', kind === 'file' ? 'CORS' : 'Webartikel')
        await a('close')
        const original = p,
          other = await c.newPage()
        await other.goto(address)
        await other.locator('#q').waitFor()
        await other.locator('[data-a=add]').click()
        await other.locator('dialog [data-a=paste]').click()
        await other.locator('#clip').fill('Entwurf im anderen Tab')
        await editTitle('Zettelkasten')
        await fill('#name', 'Aus Tab A')
        await submit()
        await changed()
        await other.bringToFront()
        await other.waitForFunction(() =>
          document.querySelector('#results').textContent.includes('Aus Tab A'),
        )
        assert.equal(await other.locator('#clip').inputValue(), 'Entwurf im anderen Tab')
        await other.locator('dialog [data-a=close]').click()
        p = other
        await editTitle('Aus Tab A')
        await fill('#name', 'Aus Tab B')
        await submit()
        await changed()
        p = original
        await p.bringToFront()
        await until('#results', 'Aus Tab B')
        await a('backup')
        assert((await json('dialog [data-a=export]')).items.some((i) => i.meta.title === 'Aus Tab B'))
        await a('close')
        await editTitle('Aus Tab B')
        await fill('#name', 'Kollision')
        await other.bringToFront()
        p = other
        await editTitle('Aus Tab B')
        await fill('#folder', 'Andere Sammlung')
        await submit()
        await changed()
        p = original
        await p.bringToFront()
        await until('#nav', 'Andere Sammlung')
        await submit()
        await until('#error', 'Anderer Tab')
        assert.equal(await $('#name').inputValue(), 'Kollision')
        await a('close')
        await other.close()
        console.log('Tab A ↔ B')
        if (kind === 'http') await p.evaluate(() => navigator.serviceWorker.ready.then(() => true))
        await c.setOffline(true)
        await p.reload()
        await until('#results', 'Aus Tab B')
        await read('Forschung im Watt')
        await checkTarget('Minze', 'Dieselbe Stelle im Watt')
        await goBack()
        await c.close()
        c = await context()
        p = await c.newPage()
        await load()
        assert.equal(await $('.story').count(), 0)
        await a('backup')
        await $('#restore').setInputFiles(savedFile)
        await until('#heading', 'ersetzen')
        await submit()
        await changed()
        assert.equal(await $('.story').count(), 8)
        await read('Forschung im Watt')
        await checkTarget('Minze', 'Dieselbe Stelle im Watt')
        await goBack()
        await a('switch', '#tools')
        await until('#results', 'Wenn der See')
        await a('reset')
        await submit()
        await changed()
        if (id === 'chromium' && kind === 'file') {
          await p.mouse.move(0, 0)
          await shot('02-Bibliothek')
        }
        await read('Wenn der See')
        await a('settings', '#reading')
        await $('#theme').selectOption('Dunkel')
        await $('#contrast').check()
        await $('#font').selectOption('Sans')
        for (const [k, v] of [
          ['size', '23'],
          ['line', '2'],
          ['width', '800'],
        ])
          await $('#' + k).fill(v)
        await a('close')
        assert.equal(await $('#paper').evaluate((e) => getComputedStyle(e).fontSize), '23px')
        await a('settings', '#reading')
        await $('#contrast').uncheck()
        await $('#font').selectOption('Serif')
        await a('close')
        if (id === 'chromium' && kind === 'file') await shot('04-Lesen')
        await goBack()
        await a('settings', '#tools')
        await $('#theme').selectOption('Hell')
        await a('close')
        for (const [w, h] of [
          [320, 688],
          [390, 844],
          [756, 330],
        ]) {
          await p.setViewportSize({ width: w, height: h })
          const screen = async (tag) =>
            shot(
              id === 'webkit' && kind === 'file' && w === 390
                ? '05-' + tag
                : '../.work/' + id + '-' + kind + '-' + w + '-' + tag,
            )
          await p.mouse.move(0, 0)
          await screen('Mobil')
          await a('menu')
          await screen('Menü')
          await a('close')
          await read('Wenn der See')
          await screen('Leseansicht')
          await goBack()
        }
        await a('menu')
        await a('switch', 'dialog')
        await until('#results', 'Zettelkasten')
        assert.equal(await $('.story').count(), 8)
        console.log('Offline, frisches Profil, Einstellungen, Beispiele und Mobil geprüft')
        if (kind === 'file') {
          await p.setViewportSize({ width: 1360, height: 920 })
          await p.keyboard.press('Control+k')
          assert(await $('#q').evaluate((e) => e === document.activeElement))
          await fill('#q', 'Die blaue Stunde')
          await a('more')
          assert.equal(await $('.result').count(), 68)
          await p.keyboard.press('Escape')
          await read('flache Küste')
          await p.keyboard.press('ArrowLeft')
          await until('#paper', 'Felsen')
          await p.keyboard.press('ArrowRight')
          await until('#paper', 'Dünen')
          await a('stage', 'footer')
          await fill('#author', 'Uferheft')
          await submit()
          await changed()
          await until('.byline', 'Uferheft')
          await p.keyboard.press('Escape')
          await a('add')
          await a('url', 'dialog')
          await fill('#link', origin + '/source')
          await fill('#name', 'Kopie zum Lesen')
          await submit()
          await changed()
          await click('.story:has-text("Kopie zum Lesen")')
          await a('attach')
          await fill('#clip', 'Aus der Zwischenablage übernommen.')
          await submit()
          await changed()
          await read('Kopie zum Lesen')
          assert.equal(await $('.byline a').getAttribute('href'), origin + '/source')
          await goBack()
          await c.close()
          c = await context()
          await c.addInitScript(() => {
            Object.defineProperty(window, 'indexedDB', { value: undefined })
            Object.defineProperty(document, 'modelContext', { value: undefined })
            Object.defineProperty(navigator, 'modelContext', {
              value: {
                registerTool(tool) {
                  window.testTool = tool
                },
                unregisterTool() {
                  window.testTool = null
                },
              },
            })
          })
          p = await c.newPage()
          await load()
          await until('#banner', 'Begrenzter')
          await a('help')
          await a('agent')
          p.once('dialog', (d) => d.dismiss())
          assert.equal(
            await p.evaluate(async () => (await window.testTool.execute()).content[0].text),
            'Keine Freigabe',
          )
          p.once('dialog', (d) => d.accept())
          assert.equal(await p.evaluate(async () => (await window.testTool.execute()).content[0].text), '0')
          await a('agent')
          assert(await p.evaluate(() => window.testTool === null))
          await a('close')
          await a('paste', '.welcome')
          await fill('#clip', 'Test ohne IndexedDB')
          await submit()
          await changed()
          await p.reload()
          await until('#results', 'Test ohne IndexedDB')
          await c.close()
          c = await context()
          await c.addInitScript(() => {
            Object.defineProperty(window, 'indexedDB', { value: undefined })
            Object.defineProperty(window, 'localStorage', { value: undefined })
          })
          p = await c.newPage()
          await load()
          await until('#banner', 'Nur diese Sitzung')
          await a('paste', '.welcome')
          await fill('#clip', 'Test nur für diese Sitzung')
          await submit()
          await changed()
          await a('backup')
          assert.equal(
            (await json('dialog [data-a=export]')).items[0].body.pages[0].text,
            'Test nur für diese Sitzung',
          )
          console.log(
            'Tastatur, weitere Treffer, Linkergänzung, simuliertes WebMCP und Speicherausfall geprüft',
          )
        }
        await c.close()
      } catch (e) {
        console.log((await p.locator('body').innerText()).slice(0, 800))
        await p.screenshot({ path: work + '/error.png' })
        console.log(work)
        throw e
      }
    }
  } finally {
    await browser.close()
  }
}
server.close()
console.log({ errors, hits, net })

assert.deepEqual(net, [])
assert.deepEqual(errors, [])
assert(!hits.some((x) => !['/sw.js', '/story', '/blocked', '/index.html'].includes(x)))
