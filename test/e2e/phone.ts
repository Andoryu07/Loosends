/**
 * Drives the phone app on an emulator against the real PC side: pair, sync both ways, write
 * offline, send. Expects one emulator with the debug build installed.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { _android, type AndroidDevice, type Page } from 'playwright'
import { notes, sends, type Session } from '../../src/core/model'
import { seedRules } from '../../src/core/rules'
import { Store } from '../../src/core/store'
import { pairingLink } from '../../src/core/wire'
import { type Device, PhoneServer } from '../../src/desktop/server'

const PKG = 'io.github.andoryu07.loosends'
const OUT = 'dist/phone-shots'
mkdirSync(OUT, { recursive: true })
const adb = (...args: string[]) => execFileSync('adb', args, { encoding: 'utf8' })

const until = async (what: string, ok: () => unknown, ms = 20_000) => {
  const end = Date.now() + ms
  while (!(await ok())) {
    if (Date.now() > end) throw new Error(`Gave up waiting: ${what}`)
    await new Promise((r) => setTimeout(r, 200))
  }
}

const store = new Store('pc')
seedRules(store)
const DAY = 86_400_000
const now = Date.now()
const session: Session = {
  id: '11111111-1111-4111-8111-111111111111', hostId: 'local_1', title: 'Build a tide clock', folder: 'C:\\Tide', name: 'Tide Clock', repo: '',
  lastActive: now - DAY, source: 'app', archived: false, temporary: false, live: '', mode: 'auto', recap: 'Version 1.2 is out with the new dial.', needs: '',
}
const project = (id: string, name: string, color: number, days: number, open: string[]) => {
  store.patch('project', id, { name, color, folder: `C:\\${name}`, repo: '', sessionId: id === 'p1' ? session.id : '', mode: 'auto', rules: {}, createdAt: now - days * DAY, archived: false })
  open.forEach((text, i) => store.patch('note', `${id}n${i}`, { projectId: id, text, type: i % 2 ? 'improve' : 'fix', status: 'open', createdAt: now - days * DAY + i, doneAt: 0, sendId: '' }))
}
project('p1', 'Tide Clock', 2, 1, ['Low tide is an hour off after the clocks change', 'Bigger numbers on the small widget'])
project('p2', 'Recipe Box', 0, 9, ['Scaling to 3 portions gives 0.6666 eggs'])
project('p3', 'Plant Diary', 7, 34, ['Photos come out sideways', 'Rename a plant', 'Watering list is empty offline', 'Export as PDF'])

let devices: Device[] = []
const serve = async (port: number) => {
  const s = new PhoneServer({ store, port, devices, sessions: () => [session], onDevices: (d) => { devices = d } })
  await s.listen()
  return s
}
let server = await serve(0)
const { port } = server

let page: Page | undefined
let device: AndroidDevice | undefined
const shot = async (name: string) => {
  await new Promise((r) => setTimeout(r, 700))
  writeFileSync(`${OUT}/${name}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64 * 1024 * 1024 }))
}
const step = (text: string) => console.log(`- ${text}`)

try {
  ;[device] = await _android.devices()
  assert(device, 'no emulator')
  device.setDefaultTimeout(30_000)

  const sdk = Number(adb('shell', 'getprop', 'ro.build.version.sdk'))
  step(`Android API ${sdk}`)

  const link = pairingLink({ ...server.startPairing(), addresses: ['10.0.2.2'] })
  adb('shell', `am start -W -a android.intent.action.VIEW -d '${link}' ${PKG}`)
  page = await (await device.webView({ pkg: PKG })).page()
  page.setDefaultTimeout(15_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))

  step('a code opened from outside is filled in, not used')
  await page.locator('#pair-code').waitFor()
  assert.equal(await page.locator('#pair-code').inputValue(), link)
  assert.equal(devices.length, 0)
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  if (sdk >= 37) {
    step('Android asks about the local network')
    await device.tap({ res: 'com.android.permissioncontroller:id/permission_allow_button' })
  }

  step('the projects arrive')
  await page.locator('.row', { hasText: 'Plant Diary' }).waitFor()
  await page.locator('.linkline.ok').waitFor()
  assert.equal(devices.length, 1)
  await shot('board')

  step('a note goes to the PC')
  await page.locator('#capture').fill('Noticed on the bus')
  await page.getByLabel('Project', { exact: true }).selectOption({ label: 'Recipe Box' })
  await page.getByRole('button', { name: 'Add note' }).click()
  await until('the note on the PC', () => notes(store).some((n) => n.text === 'Noticed on the bus' && n.projectId === 'p2'))

  step('a note comes from the PC')
  store.patch('note', 'late', { projectId: 'p1', text: 'Swipe between harbours', type: 'idea', status: 'open', createdAt: now, doneAt: 0, sendId: '' })
  await page.locator('.row', { hasText: 'Tide Clock' }).click()
  await page.getByText('Swipe between harbours').waitFor()
  await page.getByText('Version 1.2 is out with the new dial.').waitFor()
  await shot('project')

  step('text shared from another app lands in the note field')
  adb('shell', `am start -W -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT 'Shared text' ${PKG}`)
  await until('the shared text', async () => (await page!.locator('#capture').inputValue()) === 'Shared text')
  await page.locator('#capture').fill('')

  step('the PC goes away, a send waits on the phone')
  await server.close()
  await page.locator('.row', { hasText: 'Tide Clock' }).click()
  await page.getByRole('button', { name: 'Send to Claude' }).click()
  await page.getByRole('button', { name: 'Send 3 notes' }).waitFor()
  await shot('send')
  await page.getByRole('button', { name: 'Send 3 notes' }).click()
  await page.getByText('It goes out as soon as your PC is reachable.').waitFor()
  assert.equal(sends(store).length, 0)

  step('it survives closing the app')
  await new Promise((r) => setTimeout(r, 1500))
  adb('shell', 'am', 'force-stop', PKG)
  // Otherwise the next line can still hand out the screen of the app that was just closed.
  await until('the old screen to go', () => device!.webViews().every((w) => w.pkg() !== PKG))
  adb('shell', 'am', 'start', '-W', '-n', `${PKG}/.MainActivity`)
  page = await (await device.webView({ pkg: PKG })).page()
  page.setDefaultTimeout(15_000)
  await page.getByText('is out of reach', { exact: false }).waitFor()
  await shot('offline')

  step('the PC is back, the send goes out')
  server = await serve(port)
  assert.equal(server.port, port)
  await until('the send on the PC', () => sends(store).length === 1, 40_000)
  const [s] = sends(store)
  assert.equal(s.status, 'queued')
  assert.equal(s.sessionId, session.id)
  assert.match(s.prompt, /Low tide is an hour off/)

  step('the answer shows up on the phone')
  store.patch('send', s.id, { status: 'finished', endedAt: Date.now(), result: '1. **Low tide:** follows the clock change now.\n2. **Widget:** numbers are twice as big.\n3. **Harbours:** swipe left or right.' })
  await page.locator('.row', { hasText: 'Tide Clock' }).click()
  await page.getByText('Claude finished 3 notes').waitFor()
  await shot('answer')
  await page.locator('.review').getByRole('button', { name: 'Done' }).first().click()
  await until('done on the PC', () => notes(store).some((n) => n.status === 'done'))

  step('Back returns to the board')
  adb('shell', 'input', 'keyevent', 'BACK')
  await page.locator('.board').waitFor()
  assert.deepEqual(errors, [])
  console.log('Phone app works')
} catch (e) {
  process.exitCode = 1
  console.error(e)
  await shot('failure').catch(() => {})
  if (page) console.log(await page.locator('body').innerText().catch(() => ''))
  console.log(adb('logcat', '-d', '-t', '300', '-s', 'Capacitor:*', 'Capacitor/Console:*', 'AndroidRuntime:*', 'chromium:*'))
}
// The connection to the emulator can stay open for good, and nothing after this point matters.
process.exit()
