import { execFile } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { hostname } from 'node:os'
import { extname, join, normalize, sep } from 'node:path'
import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, nativeTheme, Notification, protocol, screen, shell, Tray } from 'electron'
import type { Session } from '../core/model'
import { settings, SETTINGS_ID } from '../core/model'
import { seedRules } from '../core/rules'
import { newId, type Rec, type Snapshot, Store } from '../core/store'
import { DEFAULT_PORT, pairingLink } from '../core/wire'
import type { DesktopInfo } from '../ui/host'
import { findClaude } from './claude'
import { Sender } from './sender'
import { type Device, PhoneServer } from './server'
import { findPlaces, findSessions, isSessionId, type Places } from './sessions'
import { load, saver } from './vault'

const UI = join(__dirname, '../ui')
const ASSETS = join(__dirname, '../../assets')
const GREEN = '#0d4a40'
const SHORTCUT = 'Ctrl+Alt+N'

interface Prefs {
  device: string
  devices: Device[]
  shortcut: string
  port: number
  bounds?: { x: number; y: number; width: number; height: number }
  toldAboutTray?: boolean
}

if (process.env.LOOSENDS_DATA) app.setPath('userData', process.env.LOOSENDS_DATA)
app.setAppUserModelId('io.github.andoryu07.loosends')
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true } }])

if (!app.requestSingleInstanceLock()) app.quit()
else void app.whenReady().then(main)

async function main() {
  const dir = app.getPath('userData')
  const prefsFile = join(dir, 'prefs.json')
  const prefs: Prefs = { device: `pc${newId().slice(0, 6)}`, devices: [], shortcut: SHORTCUT, port: DEFAULT_PORT, ...load<Prefs>(prefsFile) }
  const prefsSaver = saver(prefsFile, () => prefs)
  prefsSaver.soon()

  const store = new Store(prefs.device)
  const saved = load<Snapshot>(join(dir, 'notes.json'))
  if (saved) store.load(saved)
  seedRules(store)
  const notesSaver = saver(join(dir, 'notes.json'), () => store.snapshot())
  notesSaver.soon()

  const places: Places = await findPlaces()
  let sessions: Session[] = []
  let quitting = false
  let win: BrowserWindow | null = null
  let capture: BrowserWindow | null = null

  const info: DesktopInfo = {
    version: app.getVersion(),
    claude: await findClaude(places),
    gitEmail: await gitEmail(),
    devices: [],
    serverError: '',
    shortcut: prefs.shortcut,
    shortcutWorks: true,
    // Windows compares the arguments too, so ask with the ones we set.
    autostart: app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin,
  }
  // The address already used for commits on this PC is the best first guess.
  if (!settings(store).email && store.get(SETTINGS_ID)?.t.email === undefined && info.gitEmail) {
    store.patch('settings', SETTINGS_ID, { email: info.gitEmail })
  }

  const tell = (name: string, value: unknown, except?: Electron.WebContents) => {
    for (const w of BrowserWindow.getAllWindows()) if (w.webContents !== except) w.webContents.send(name, value)
  }
  const showDevices = () => {
    info.devices = prefs.devices.map(({ id, name, seenAt }) => ({ id, name, seenAt }))
  }
  showDevices()

  store.subscribe((recs) => {
    notesSaver.soon()
    tell('recs', recs)
  })

  const server = new PhoneServer({
    store,
    port: prefs.port,
    devices: prefs.devices,
    // Phones have no use for other people's folders, but do need these to link a project.
    sessions: () => sessions.filter((s) => !s.archived).slice(0, 100),
    onDevices: (devices) => {
      prefs.devices = devices
      prefsSaver.soon()
      showDevices()
      tell('info', info)
    },
  })
  await server.listen(process.env.LOOSENDS_HOST)
  info.serverError = server.error
  if (server.port && server.port !== prefs.port && !prefs.devices.length) {
    prefs.port = server.port
    prefsSaver.soon()
  }

  const sender = new Sender({
    store,
    places,
    claude: process.env.LOOSENDS_CLAUDE,
    onFinished: (s, project) => {
      void refresh()
      if (win?.isFocused() || !Notification.isSupported()) return
      const n = new Notification({
        title: s.status === 'finished' ? `${project}: Claude is finished` : `${project}: message not delivered`,
        body: (s.status === 'finished' ? s.result : s.error).replace(/[#*`]/g, '').slice(0, 180),
      })
      n.on('click', () => show(`p/${s.projectId}`))
      n.show()
    },
  })

  const refresh = async () => {
    const next = await findSessions(places)
    if (JSON.stringify(next) === JSON.stringify(sessions)) return
    sessions = next
    tell('sessions', sessions)
  }
  await refresh()
  setInterval(() => void refresh(), 15_000)

  /* ---------- windows ---------- */

  protocol.handle('app', async (req) => {
    const path = normalize(join(UI, decodeURIComponent(new URL(req.url).pathname)))
    if (!path.startsWith(UI + sep)) return new Response('', { status: 403 })
    try {
      const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml' }
      return new Response(new Uint8Array(await readFile(path)), {
        headers: {
          'content-type': types[extname(path)] ?? 'application/octet-stream',
          'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        },
      })
    } catch {
      return new Response('', { status: 404 })
    }
  })

  const web = { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  app.on('web-contents-created', (_, c) => {
    c.setWindowOpenHandler(() => ({ action: 'deny' }))
    c.on('will-navigate', (e) => e.preventDefault())
  })

  function show(path?: string) {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
      if (path !== undefined) win.webContents.send('open', path)
      return
    }
    const b = prefs.bounds
    const visible = b && screen.getAllDisplays().some(({ workArea: a }) => b.x < a.x + a.width - 80 && b.x + b.width > a.x + 80 && b.y >= a.y - 10 && b.y < a.y + a.height - 80)
    win = new BrowserWindow({
      ...(visible ? b : { width: 1180, height: 780 }),
      minWidth: 420,
      minHeight: 520,
      title: 'Loosends',
      icon: join(ASSETS, 'icon.png'),
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#111413' : '#ffffff',
      titleBarStyle: 'hidden',
      titleBarOverlay: overlay(),
      autoHideMenuBar: true,
      show: false,
      webPreferences: web,
    })
    void win.loadURL(`app://loosends/index.html#/${path ?? ''}`)
    win.once('ready-to-show', () => win?.show())
    win.on('focus', () => void refresh())
    win.on('close', (e) => {
      if (win) prefs.bounds = win.getNormalBounds()
      prefsSaver.soon()
      if (quitting) return
      // Closing the window keeps Loosends reachable for the phone.
      e.preventDefault()
      win?.hide()
      if (!prefs.toldAboutTray && Notification.isSupported()) {
        prefs.toldAboutTray = true
        new Notification({ title: 'Loosends is still running', body: 'It stays in the tray for your phone and for messages on their way. Right-click the icon to quit.' }).show()
      }
    })
    win.on('closed', () => {
      win = null
    })
  }

  function overlay() {
    const dark = nativeTheme.shouldUseDarkColors
    return { color: dark ? '#111413' : '#ffffff', symbolColor: dark ? '#e9eeeb' : '#14201c', height: 40 }
  }
  nativeTheme.on('updated', () => win?.setTitleBarOverlay(overlay()))

  function openCapture() {
    if (!capture) {
      capture = new BrowserWindow({
        width: 560,
        height: 190,
        frame: false,
        resizable: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        show: false,
        backgroundColor: GREEN,
        webPreferences: web,
      })
      void capture.loadURL('app://loosends/index.html#/capture')
      capture.on('blur', () => capture?.hide())
      capture.on('close', (e) => {
        if (quitting) return
        e.preventDefault()
        capture?.hide()
      })
      capture.once('ready-to-show', place)
    } else if (capture.isVisible()) capture.hide()
    else place()
  }
  function place() {
    if (!capture) return
    const { workArea: a } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    capture.setPosition(Math.round(a.x + (a.width - 560) / 2), Math.round(a.y + a.height * 0.24))
    capture.show()
    capture.focus()
    capture.webContents.focus()
  }

  const setShortcut = (keys: string): boolean => {
    globalShortcut.unregisterAll()
    try {
      info.shortcutWorks = globalShortcut.register(keys, openCapture)
    } catch {
      info.shortcutWorks = false
    }
    info.shortcut = keys
    prefs.shortcut = keys
    prefsSaver.soon()
    tell('info', info)
    return info.shortcutWorks
  }
  setShortcut(prefs.shortcut)

  const tray = new Tray(join(ASSETS, 'tray.png'))
  tray.setToolTip('Loosends')
  tray.on('click', () => show())
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Loosends', click: () => show() },
      { label: 'Quick note', click: openCapture },
      { type: 'separator' },
      { label: 'Quit', click: () => void quit() },
    ]),
  )

  async function quit() {
    if (sender.active) {
      const { response } = await dialog.showMessageBox({
        type: 'warning',
        title: 'Loosends',
        message: 'Claude is still working on a message.',
        detail: 'Quitting now stops it partway through.',
        buttons: ['Keep running', 'Quit anyway'],
        defaultId: 0,
        cancelId: 0,
      })
      if (response === 0) return
    }
    app.quit()
  }

  app.on('second-instance', () => show())
  app.on('window-all-closed', () => {})
  app.on('before-quit', () => {
    quitting = true
    sender.close()
    void server.close()
    notesSaver.flush()
    prefsSaver.flush()
  })

  /* ---------- requests from the window ---------- */

  const openLink = (url: string) => void shell.openExternal(url).catch(() => {})
  const openSession = (s: Session) => {
    if (/^local_[\w-]+$/.test(s.hostId)) openLink(`claude://claude.ai/epitaxy/${s.hostId}`)
    // A terminal session has no page in the app yet; this makes the app take it over.
    else if (info.claude && isSessionId(s.id)) execFile(info.claude, ['--desktop', '--resume', s.id], { cwd: s.folder, windowsHide: true }, () => {})
  }

  ipcMain.handle('start', () => ({ snapshot: store.snapshot(), sessions, info }))
  ipcMain.on('write', (_, recs: Rec[]) => {
    store.merge(recs)
  })
  ipcMain.handle('startPairing', () => pairingLink(server.startPairing()))
  ipcMain.on('stopPairing', () => server.stopPairing())
  ipcMain.on('forget', (_, id: string) => server.forget(id))
  ipcMain.on('openSession', (_, id: string) => {
    const s = sessions.find((x) => x.id === id)
    if (s) openSession(s)
  })
  ipcMain.on('handOff', (_, prompt: string, id: string, folder: string) => {
    clipboard.writeText(prompt)
    const s = sessions.find((x) => x.id === id)
    if (s) return openSession(s)
    const q = new URLSearchParams({ q: prompt })
    if (folder) q.set('folder', folder)
    // URLSearchParams writes spaces as +, which Claude would show as they are.
    openLink(`claude://code/new?${q.toString().replaceAll('+', '%20')}`)
  })
  ipcMain.handle('pickFolder', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openDirectory'] })
    return r.filePaths[0] ?? ''
  })
  ipcMain.on('openUrl', (_, url: string) => {
    if (/^https?:\/\//.test(url)) openLink(url)
  })
  ipcMain.on('setAutostart', (_, on: boolean) => {
    app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] })
    info.autostart = on
    tell('info', info)
  })
  ipcMain.handle('setShortcut', (_, keys: string) => setShortcut(keys))
  ipcMain.on('closeCapture', () => capture?.hide())
  ipcMain.handle('backup', async () => {
    const d = new Date()
    const day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
    const r = await dialog.showSaveDialog({ defaultPath: `Loosends ${day}.json`, filters: [{ name: 'Loosends backup', extensions: ['json'] }] })
    if (!r.filePath) return false
    await writeFile(r.filePath, JSON.stringify(store.snapshot(), null, 2))
    return true
  })
  ipcMain.handle('restore', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Loosends backup', extensions: ['json'] }] })
    if (!r.filePaths[0]) return -1
    try {
      const { recs } = JSON.parse(await readFile(r.filePaths[0], 'utf8')) as Snapshot
      return store.merge(recs).length
    } catch {
      dialog.showErrorBox('Loosends', "That file isn't a Loosends backup.")
      return -1
    }
  })

  if (!process.argv.includes('--hidden')) show()
  console.log(`Loosends on ${hostname()}, port ${server.port}`)
}

function gitEmail(): Promise<string> {
  return new Promise((resolve) => {
    execFile('git', ['config', '--global', 'user.email'], { windowsHide: true, timeout: 4000 }, (e, out) => resolve(e ? '' : out.trim()))
  })
}
