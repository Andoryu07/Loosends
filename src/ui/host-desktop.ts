import type { Session } from '../core/model'
import { newId, Store } from '../core/store'
import type { Bridge } from '../desktop/bridge'
import { Changes, type Host } from './host'

/** The window keeps its own copy of the notes, so typing never waits for the main process. */
export async function desktopHost(): Promise<Host> {
  const bridge = (window as unknown as { loosends: Bridge }).loosends
  const { snapshot, sessions, info } = await bridge.start()
  const store = new Store(`ui${newId().slice(0, 6)}`)
  store.load(snapshot)
  const changes = new Changes()

  const host: Host = {
    store,
    sessions,
    get version() {
      return changes.version
    },
    subscribe: (fn) => changes.subscribe(fn),
    write(kind, id, fields) {
      const { f, t } = store.patch(kind, id, fields)
      bridge.write([{ id, kind, f, t }])
      changes.bump()
    },
    openUrl: bridge.openUrl,
    desktop: {
      info,
      startPairing: bridge.startPairing,
      stopPairing: bridge.stopPairing,
      forget: bridge.forget,
      openSession: (s: Session) => bridge.openSession(s.id),
      handOff: (prompt, s, folder) => bridge.handOff(prompt, s?.id ?? '', folder),
      pickFolder: bridge.pickFolder,
      setAutostart: bridge.setAutostart,
      setShortcut: bridge.setShortcut,
      backup: bridge.backup,
      restore: bridge.restore,
      closeCapture: bridge.closeCapture,
    },
  }
  bridge.onRecs((recs) => store.merge(recs).length && changes.bump())
  bridge.onSessions((s) => {
    host.sessions = s
    changes.bump()
  })
  bridge.onInfo((i) => {
    host.desktop!.info = i
    changes.bump()
  })
  bridge.onOpen((path) => {
    location.hash = `/${path}`
  })
  return host
}
