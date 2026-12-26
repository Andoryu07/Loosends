/** Made-up projects for working on the interface in a browser, and for the pictures in the readme. */
import type { Session } from '../core/model'
import { seedRules } from '../core/rules'
import { Store } from '../core/store'
import { Changes, type Host } from './host'

const DAY = 86_400_000

export function demoHost(): Host {
  const now = Date.now()
  const store = new Store('demo')
  seedRules(store)
  store.patch('settings', 'settings', { email: 'you@users.noreply.github.com' })
  const id = (n: number) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`

  const sessions: Session[] = []
  const project = (n: number, name: string, color: number, days: number, more: Partial<Session> = {}) => {
    const folder = `C:\\Projects\\${name.replaceAll(' ', '')}`
    const repo = `https://github.com/you/${name.replaceAll(' ', '-').toLowerCase()}`
    sessions.push({ id: id(n), hostId: `local_${n}`, title: `${name} app`, folder, name, repo, lastActive: now - days * DAY - 3_600_000, source: 'app', archived: false, temporary: false, live: '', mode: 'auto', recap: '', needs: '', ...more })
    if (color >= 0) store.patch('project', `p${n}`, { name, color, folder, repo, sessionId: id(n), mode: 'auto', rules: {}, createdAt: now - 90 * DAY, archived: false })
  }
  let k = 0
  const note = (n: number, type: string, text: string, days: number, more = {}) =>
    store.patch('note', `n${++k}`, { projectId: n ? `p${n}` : '', type, text, status: 'open', createdAt: now - days * DAY - k * 60_000, doneAt: 0, sendId: '', ...more })

  project(1, 'Tide Clock', 2, 1, { recap: 'Version 1.2 is out with the new dial and the widget.', needs: 'Try the widget on a small home screen' })
  project(2, 'Recipe Box', 0, 9, { recap: 'Import from photos works for printed recipes. Handwriting is still unreliable.' })
  project(3, 'Night Bus', 1, 0)
  project(4, 'Plant Diary', 7, 34, { recap: 'Reminders moved to the evening and 1.0.3 is released.' })
  project(5, 'Pocket Synth', 5, 71)
  project(6, 'Chess Notes', 3, 16)
  project(7, 'Trail Maps', -1, 3)
  project(8, 'Budget Jar', -1, 22)

  note(1, 'fix', 'Low tide is an hour off after the clocks change', 1)
  note(1, 'improve', 'Bigger numbers on the small widget', 1)
  note(1, 'idea', 'Swipe between saved harbours', 1)
  note(1, 'improve', "Say which day it is when tomorrow's tide comes first", 1)
  note(1, 'fix', 'Dial jumps when the phone is turned', 1)
  note(1, 'fix', 'App forgot my harbour after the update', 9, { status: 'done', doneAt: now - 4 * DAY })
  note(1, 'improve', 'Use 24-hour time', 12, { status: 'done', doneAt: now - 4 * DAY })
  note(2, 'fix', 'Scaling to 3 portions gives 0.6666 eggs', 9)
  note(2, 'idea', 'Keep the screen on while cooking', 9)
  note(2, 'improve', 'Search should find ingredients too', 9)
  note(3, 'fix', 'Departures are blank after midnight', 0, { status: 'sent', sendId: 's1' })
  note(3, 'improve', 'Show the platform before the time', 0, { status: 'sent', sendId: 's1' })
  note(3, 'idea', 'Alert me one stop early', 0)
  for (const t of ['Photos come out sideways', 'Remember the last plant I opened', 'Export the diary as PDF', 'Watering list is empty offline', 'Darker dark mode', 'Rename a plant', 'Undo for watering']) note(4, t.length % 2 ? 'improve' : 'fix', t, 34)
  note(5, 'idea', 'Record a loop', 71)
  note(0, 'idea', 'Something that turns bus tickets into bookmarks', 2)

  store.patch('send', 's1', {
    projectId: 'p3', noteIds: ['n11', 'n12'], prompt: "We're picking Night Bus back up.", sessionId: id(3), sessionTitle: 'Night Bus app', copy: false, mode: 'auto',
    status: 'running', createdAt: now - 4 * 60_000, startedAt: now - 4 * 60_000, progress: 'Editing departures.ts', from: 'your phone',
  })
  store.patch('send', 's2', {
    projectId: 'p1', noteIds: ['n6', 'n7'], prompt: "We're picking Tide Clock back up.", sessionId: id(1), sessionTitle: 'Tide Clock app', mode: 'auto',
    status: 'finished', createdAt: now - 4 * DAY, from: 'PC',
    result: '1. **Forgotten harbour:** the update cleared old settings. They are now carried over.\n2. **24-hour time:** follows the phone, with a switch in Settings.\n\nBoth are pushed to `main`. Try updating from 1.1 to be sure.',
  })

  const changes = new Changes()
  const host: Host = {
    store,
    sessions,
    get version() {
      return changes.version
    },
    subscribe: (fn) => changes.subscribe(fn),
    write(kind, rec, fields) {
      store.patch(kind, rec, fields)
      changes.bump()
    },
    openUrl: (url) => void window.open(url, '_blank', 'noopener'),
  }
  const as = new URLSearchParams(location.search).get('as')
  if (as === 'phone') {
    host.phone = {
      status: 'ok', pc: 'STUDIO-PC', addresses: ['192.168.1.20'], lastSync: now, version: '1.0.0', incoming: {}, taken() {},
      pair: async () => 'offline', unpair() {}, sync() {}, addAddress() {},
    }
  } else {
    host.desktop = {
      info: { version: '1.0.0', claude: 'C:\\Users\\you\\.local\\bin\\claude.exe', gitEmail: '', devices: [{ id: 'd', name: 'Pixel 9', seenAt: now }], serverError: '', shortcut: 'Ctrl+Alt+N', shortcutWorks: true, autostart: true },
      startPairing: async () => 'loosends://pair?i=demodemodemo&k=thisisnotarealkeyitisonlyherefortheprettypic&n=STUDIO-PC&p=47615&a=192.168.1.20',
      stopPairing() {}, forget() {}, openSession() {}, handOff() {}, pickFolder: async () => '', setAutostart() {}, setShortcut: async () => true,
      backup: async () => true, restore: async () => 0, closeCapture() {},
    }
  }
  return host
}
