import { contextBridge, ipcRenderer as ipc } from 'electron'
import type { Bridge } from './bridge'

const on = (name: string) => (fn: (value: never) => void) => {
  ipc.on(name, (_, value) => fn(value as never))
}

const bridge: Bridge = {
  start: () => ipc.invoke('start'),
  write: (recs) => ipc.send('write', recs),
  onRecs: on('recs'),
  onSessions: on('sessions'),
  onInfo: on('info'),
  onOpen: on('open'),
  startPairing: () => ipc.invoke('startPairing'),
  stopPairing: () => ipc.send('stopPairing'),
  forget: (id) => ipc.send('forget', id),
  openSession: (id) => ipc.send('openSession', id),
  handOff: (prompt, sessionId, folder) => ipc.send('handOff', prompt, sessionId, folder),
  pickFolder: () => ipc.invoke('pickFolder'),
  openUrl: (url) => ipc.send('openUrl', url),
  setAutostart: (v) => ipc.send('setAutostart', v),
  setShortcut: (keys) => ipc.invoke('setShortcut', keys),
  backup: () => ipc.invoke('backup'),
  restore: () => ipc.invoke('restore'),
  closeCapture: () => ipc.send('closeCapture'),
}

contextBridge.exposeInMainWorld('loosends', bridge)
