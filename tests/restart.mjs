import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { pathToFileURL } from 'node:url'
import { chromium, webkit } from 'playwright'
import assert from 'node:assert/strict'
fs.mkdirSync('.work', { recursive: true })
const url = pathToFileURL(path.resolve(process.env.DIST || '.', 'index.html')).href
for (let engine of [chromium, webkit]) {
  const dir = fs.mkdtempSync(path.resolve('.work/restart-'))
  const wk = path.join(os.homedir(), 'Library/Caches/ms-playwright/webkit-2405/pw_run.sh')
  for (let phase of [1, 2]) {
    const c = await engine.launchPersistentContext(dir, {
      offline: true,
      headless: true,
      viewport: { width: 980, height: 700 },
      ...(engine === webkit && !fs.existsSync(engine.executablePath()) && fs.existsSync(wk)
        ? { executablePath: wk }
        : {}),
    })
    try {
      const p = c.pages()[0] || (await c.newPage())
      p.setDefaultTimeout(5000)
      await p.goto(url)
      await p.waitForSelector('#q')
      if (phase === 1) {
        await p.click('.welcome [data-a=paste]')
        await p.fill('#clip', 'Langtext für den Neustart.\n\n'.repeat(240))
        await p.fill('#name', 'Neustart')
        await p.click('form [type=submit]')
      }
      await p.click('.story:has-text("Neustart")')
      await p.waitForSelector('#paper')
      await p.waitForTimeout(300)
      if (phase === 1) {
        await p
          .locator('#scroll')
          .evaluate((el) => (el.scrollTop = 0.61 * (el.scrollHeight - el.clientHeight)))
        await p.waitForTimeout(500)
      } else {
        const y = await p
          .locator('#scroll')
          .evaluate((el) => el.scrollTop / (el.scrollHeight - el.clientHeight))
        assert(Math.abs(y - 0.61) < 0.01)
        console.log(engine.name(), 'Offline-Prozessneustart', y)
      }
    } finally {
      await c.close()
    }
  }
}
