// Fast end-to-end check over the demo core: the window opens, a chat opens, a message is sent,
// the demo reply arrives, search finds a message and the page logs no errors.
// Needs a build (npm run build) and the core (make core). Exit code 1 on any failure.
//   node scripts/smoke.mjs            ATRIUM_OUT=out-x for a build in another folder,
//   ATRIUM_EXE=release/win-unpacked/Atrium.exe to test a packaged app instead of the build,
//   ATRIUM_VERSION=1.2.3 to check that the app says it is that version
import { resolve } from 'node:path'
import { launch } from './drive.mjs'

const started = Date.now()
const results = []
const step = async (name, fn) => {
  try {
    await fn()
    results.push({ name, ok: true })
    console.log(`ok    ${name}`)
  } catch (error) {
    results.push({ name, ok: false })
    console.log(`FAIL  ${name}: ${error instanceof Error ? error.message : error}`)
  }
}
const assert = (condition, message) => {
  if (!condition) throw new Error(message)
}

// A hung app must not hang CI.
const watchdog = setTimeout(() => {
  console.error('FAIL  smoke test took longer than four minutes')
  process.exit(1)
}, 240_000)

const page = await launch({
  port: Number(process.env.ATRIUM_PORT ?? 9333),
  exe: process.env.ATRIUM_EXE ? resolve(process.env.ATRIUM_EXE) : undefined,
  // A portable build unpacks itself first, and macOS scans a new app before its first start.
  timeout: process.env.ATRIUM_EXE ? 150_000 : 20_000,
}).catch((error) => {
  console.error(`FAIL  the app did not start: ${error.message}`)
  process.exit(1)
})
const text = `smoke ${Date.now()}`

try {
  await page.size(1440, 900)

  await step('the inbox shows the demo chats', async () => {
    // The core may still be starting, which is slow on a busy machine.
    await page.waitFor(`document.querySelector('.inbox-list .row-name')`, 40_000)
    const rows = await page.evaluate(`document.querySelectorAll('.inbox-list .row').length`)
    assert(rows >= 3, `only ${rows} chats in the inbox`)
  })

  await step('the bridge and settings work', async () => {
    const info = await page.evaluate(`(async () => {
      const a = window.atrium
      const settings = await a.getDesktopSettings()
      const refused = await a.setDesktopSettings({ globalHotkey: 'banana' }).then(() => false, () => true)
      return { version: await a.getAppVersion(), keys: Object.keys(settings).sort().join(), refused }
    })()`)
    assert(/^\d+\.\d+/.test(info.version), `odd version ${info.version}`)
    const want = process.env.ATRIUM_VERSION
    assert(!want || info.version === want, `version ${info.version}, expected ${want}`)
    assert(
      info.keys === 'autoUpdate,betaUpdates,globalHotkey,openAtLogin,proxy,tray',
      `odd settings ${info.keys}`,
    )
    assert(info.refused, 'a wrong shortcut was accepted')
  })

  await step('open a chat', async () => {
    await page.click('.inbox-list .row', 'Sanne')
    await page.waitFor(`document.querySelector('textarea[aria-label="Message"]')`)
  })

  await step('send a message', async () => {
    await page.click('textarea[aria-label="Message"]')
    await page.type(text)
    await page.key('Enter')
    await page.waitFor(`document.body.innerText.includes(${JSON.stringify(text)})`)
  })

  await step('the reply arrives', async () => {
    await page.waitFor(`document.body.innerText.includes('automatic demo reply')`, 15_000)
  })

  await step('search finds a message', async () => {
    await page.click('.inbox-search')
    await page.waitFor(`document.querySelector('input[role="combobox"]')`)
    await page.type('swimming')
    await page.waitFor(
      `[...document.querySelectorAll('[role="listbox"] [role="option"]')].some((e) => e.innerText.toLowerCase().includes('swimming'))`,
      8000,
    )
    await page.key('Escape')
  })

  await step('no errors in the console', async () => {
    assert(page.problems.length === 0, page.problems.slice(0, 3).join(' | '))
  })
} finally {
  await page.close()
  clearTimeout(watchdog)
}

const failed = results.filter((r) => !r.ok).length
console.log(
  failed
    ? `${failed} of ${results.length} checks failed`
    : `all ${results.length} checks passed in ${((Date.now() - started) / 1000).toFixed(1)} s`,
)
process.exit(failed ? 1 : 0)
