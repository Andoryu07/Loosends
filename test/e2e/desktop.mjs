/** Drives the real desktop app: add a project from a session, write notes, send, pair a phone. */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { _electron } from 'playwright'

const dir = mkdtempSync(join(process.cwd(), 'dist/e2e-'))
const work = join(dir, 'Tide Clock')
// Its own repository, or it would count as part of the one this test lives in.
mkdirSync(join(work, '.git'), { recursive: true })
writeFileSync(join(work, '.git/config'), '')
const sessions = join(dir, 'roaming/Claude/claude-code-sessions/a/b')
mkdirSync(sessions, { recursive: true })
writeFileSync(
  join(sessions, 'local_1.json'),
  JSON.stringify({
    sessionId: 'local_1',
    cliSessionId: '11111111-1111-4111-8111-111111111111',
    title: 'Build a tide clock',
    cwd: work,
    lastActivityAt: Date.now() - 5 * 86_400_000,
    turnWrapUp: { description: 'Version 1.0 is out.' },
  }),
)
const env = { ...process.env, APPDATA: join(dir, 'roaming'), LOCALAPPDATA: join(dir, 'local'), CLAUDE_CONFIG_DIR: join(dir, 'code'), LOOSENDS_DATA: join(dir, 'data'), LOOSENDS_HOST: '127.0.0.1', LOOSENDS_CLAUDE: join(dir, 'missing.exe') }
const start = () => _electron.launch(process.env.LOOSENDS_EXE ? { executablePath: process.env.LOOSENDS_EXE, env } : { args: ['.'], env })

let app = await start()
try {
  let page = await app.firstWindow()
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await page.locator('.empty').getByRole('button', { name: 'Add projects' }).click()
  await page.getByText('Tide Clock', { exact: false }).first().click()
  await page.getByRole('button', { name: 'Add 1 project' }).click()
  await page.locator('.row', { hasText: 'Tide Clock' }).click()
  await page.getByText('Version 1.0 is out.').waitFor()
  assert.match(await page.locator('.where').innerText(), /Quiet for 5 days/)

  const box = page.getByLabel('Add a note')
  for (const text of ['Dial jumps when turned', 'Bigger numbers', 'Příliš žluťoučký kůň']) {
    await box.fill(text)
    await box.press('Enter')
  }
  assert.equal(await page.locator('.notes li').count(), 3)
  assert.equal(await page.locator('.fray path').count(), 3)

  // Done, and back again.
  await page.getByRole('button', { name: 'Mark as done: Bigger numbers' }).click()
  assert.equal(await page.locator('.notes li').count(), 2)
  await page.getByRole('button', { name: 'Undo' }).click()
  assert.equal(await page.locator('.notes li').count(), 3)

  // Rules change the message, and stay changed for this project.
  await page.getByRole('button', { name: 'Send to Claude' }).click()
  const message = page.getByLabel('Message to Claude')
  assert.match(await message.inputValue(), /1\. Fix: Dial jumps when turned/)
  assert.match(await message.inputValue(), /Push to GitHub/)
  await page.getByRole('switch', { name: 'Push when done' }).click()
  assert.doesNotMatch(await message.inputValue(), /Push to GitHub/)

  // There is no Claude here, so it has to fail politely and keep the notes.
  await page.getByRole('button', { name: 'Send 3 notes' }).click()
  await page.getByText("3 notes didn't get through").waitFor()
  await page.getByText(/could not be started/).waitFor()
  assert.equal(await page.locator('.notes li').count(), 3)

  await page.getByRole('button', { name: 'Phones' }).click()
  await page.getByAltText('Code to connect a phone').waitFor()

  await page.waitForTimeout(700)
  assert.deepEqual(errors, [])

  // Everything is still there after a restart.
  await app.close()
  const saved = JSON.parse(readFileSync(join(dir, 'data/notes.json'), 'utf8')).recs.filter((r) => r.kind === 'note')
  assert.deepEqual(saved.map((r) => r.f.status), ['open', 'open', 'open'], 'notes on disk after closing')
  app = await start()
  page = await app.firstWindow()
  page.setDefaultTimeout(8000)
  if (process.env.SLOW) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.SLOW) })
  await page.locator('.row', { hasText: 'Tide Clock' }).click()
  // Counting doesn't wait, so first wait for a note to be on screen.
  await page.getByText('Příliš žluťoučký kůň').waitFor()
  assert.equal(await page.locator('.notes li').count(), 3)
  await page.setViewportSize({ width: 480, height: 800 }).catch(() => {})
  console.log('Desktop app works')
} catch (e) {
  const page = app.windows()[0]
  if (page && process.env.SHOT) await page.screenshot({ path: process.env.SHOT }).catch(() => {})
  throw e
} finally {
  await app.close().catch(() => {})
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
}
