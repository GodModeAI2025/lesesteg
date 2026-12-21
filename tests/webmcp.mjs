import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import http from 'node:http'
fs.mkdirSync('.work', { recursive: true })
const root = path.resolve(process.env.DIST || '.')
const url = pathToFileURL(path.join(root, 'index.html')).href
const server = http.createServer((req, res) => {
  if (!['/index.html', '/sw.js'].includes(req.url)) {
    res.writeHead(404)
    res.end()
    return
  }
  res.writeHead(200, {
    'Content-Type': req.url.endsWith('html') ? 'text/html; charset=utf-8' : 'text/javascript',
  })
  res.end(fs.readFileSync(root + req.url))
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const origin = 'http://127.0.0.1:' + server.address().port
try {
  for (const enabled of [false, true]) {
    const dir = fs.mkdtempSync(path.resolve('.work/webmcp-'))
    const c = await chromium.launchPersistentContext(dir, {
      headless: true,
      args: enabled ? ['--enable-blink-features=WebMCP'] : [],
    })
    try {
      c.setDefaultTimeout(5000)
      for (const target of [url, origin + '/index.html']) {
        const p = await c.newPage()
        const errs = []
        p.on('pageerror', (e) => errs.push(e.message))
        await p.goto(target)
        const a = (k) =>
          p
            .locator('[data-a=' + k + ']:visible')
            .first()
            .click()
        const api = await p.evaluate(() =>
          Object.fromEntries(
            ['registerTool', 'getTools', 'executeTool'].map((k) => [k, typeof document.modelContext?.[k]]),
          ),
        )
        console.log(
          'Chromium',
          c.browser()?.version(),
          target.startsWith('file') ? 'Datei' : 'Loopback',
          enabled ? 'WebMCP an' : 'Normal',
          api,
        )
        await p.waitForSelector('#q')
        if (!enabled) {
          await a('help')
          assert.equal(await p.locator('[data-a=agent]').count(), 0)
          assert.match(await p.locator('#modal').textContent(), /ohne Agenten/)
          await p.close()
          continue
        }
        for (let f of Object.values(api)) assert.equal(f, 'function')
        const names = () =>
          p.evaluate(async () => (await document.modelContext.getTools()).map((tool) => tool.name))
        const exec = () =>
          p.evaluate(async () => {
            const tool = (await document.modelContext.getTools()).find((t) => t.name === 'lesesteg_count')
            window.registered = tool
            return document.modelContext.executeTool(tool, {})
          })
        const before = await names()
        assert.deepEqual(before, [])
        for (let title of ['Morgenlicht', 'Flusslauf']) {
          await a('add')
          await p.click('dialog [data-a=paste]')
          await p.fill('#clip', 'Synthetischer Text zum Test')
          await p.fill('#name', title)
          await p.click('form [type=submit]')
          await p.locator('#modal').waitFor({ state: 'hidden' })
        }
        assert.deepEqual(await names(), [])
        await a('help')
        await a('agent')
        await p.locator('#agentStatus').filter({ hasText: 'ist aktiv' }).waitFor()
        const allowed = await names()
        assert.deepEqual(allowed, ['lesesteg_count'])
        p.once('dialog', (d) => d.dismiss())
        const denied = await exec()
        p.once('dialog', (d) => d.accept())
        const result = await exec()
        await a('agent')
        await p.locator('#agentStatus').filter({ hasText: 'beendet' }).waitFor()
        const after = await names()
        console.log({ before, allowed, input: {}, denied, result, after })
        assert.deepEqual(after, [])
        assert.equal(denied, 'Keine Freigabe')
        assert.equal(result, '2')
        const stale = await p.evaluate(async () => {
          try {
            return await document.modelContext.executeTool(window.registered, {})
          } catch (e) {
            return 'abgewiesen'
          }
        })
        console.log('Nach Widerruf', stale)
        assert.notEqual(stale, '2')
        await a('agent')
        await p.reload()
        await p.waitForSelector('#q')
        assert.deepEqual(await names(), [])
        assert.deepEqual(errs, [])
        await p.close()
      }
    } finally {
      await c.close()
    }
  }
} finally {
  server.close()
}
