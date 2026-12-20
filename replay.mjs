import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {readFileSync, writeFileSync} from 'node:fs'
import {chromium} from 'playwright-core'

const fixture = readFileSync(new URL('./orders.html', import.meta.url), 'utf8')
// Hand-written oracle, independent of the page's return-focus implementation.
// For a missing or unavailable order the specified safe destination is All orders.
export const cases = {
  steady:  ['elm', 'elm', 'No change while the dialog is open.'],
  redraw:  ['elm', 'body', 'List redraw destroys and recreates the buttons in place.'],
  recycle: ['elm', 'oak', 'Row recycling keeps the opener connected but rebinds it to oak.'],
  gone:    ['all', 'body', 'The selected order is removed before dismissal.'],
  blocked: ['all', 'body', 'The opener remains connected but becomes disabled.']
}
export async function replay() {
  const browser = await chromium.launch({channel:'chrome', headless:true, chromiumSandbox:true})
  const rows = []
  try {
    const page = await browser.newPage({offline:true, serviceWorkers:'block'})
    page.setDefaultTimeout(3000)
    for (const [change, [want, stale]] of Object.entries(cases)) {
      for (const [mode, observed] of [['node',stale],['first',change === 'recycle' ? 'elm' : 'ash'],['key',want]]) {
        for (const close of ['Escape','Enter']) {
          await page.goto('about:blank')
          await page.setContent(fixture)
          await page.locator('#strategy').selectOption(mode)
          await page.locator('#change').selectOption(change)
          await page.getByRole('button', {name:'View elm'}).focus()
          await page.keyboard.press('Enter')
          await page.locator('dialog[open]').waitFor()
          assert.equal(await page.evaluate(() => document.activeElement.id), 'close')
          await page.keyboard.press(close)
          await page.locator('dialog').waitFor({state:'hidden'})
          await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
          const focus = await page.evaluate(() => {
            const el = document.activeElement
            return el.dataset.order || (el.id === 'orders' ? 'all' : el.localName)
          })
          await page.keyboard.press('Enter')
          const actions = await page.evaluate(() => window.activated)
          const context = [change, mode, close].join('/')
          assert.equal(focus, observed, context + ' focus')
          assert.deepEqual(actions, observed === 'body' ? ['elm'] : ['elm', observed],
            context + ' next action')
          rows.push({change, mode, close, want, focus, enter:actions[1] ?? 'none',
            pass:focus === want && actions[1] === want})
        }
      }
    }
  } finally { await browser.close() }
  return rows
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const rows = await replay()
  const path = new URL('./observations.json', import.meta.url)
  if (process.argv.includes('--record')) writeFileSync(path, JSON.stringify(rows, null, 2)+'\n')
  assert.deepEqual(rows, JSON.parse(readFileSync(path, 'utf8')))
  console.log('Reproduced all', rows.length, 'browser traces, including', rows.filter(x=>!x.pass).length, 'negative controls.')
}
