import { createContext, useContext, useSyncExternalStore } from 'react'
import type { Session } from '../core/model'
import type { Fields, Kind, Store } from '../core/store'

export interface DeviceInfo {
  id: string
  name: string
  seenAt: number
}

export interface DesktopInfo {
  version: string
  claude: string
  gitEmail: string
  devices: DeviceInfo[]
  serverError: string
  shortcut: string
  shortcutWorks: boolean
  autostart: boolean
}

/** What only the PC can do. */
export interface DesktopActions {
  info: DesktopInfo
  startPairing(): Promise<string>
  stopPairing(): void
  forget(id: string): void
  openSession(s: Session): void
  handOff(prompt: string, session: Session | null, folder: string): void
  pickFolder(): Promise<string>
  setAutostart(on: boolean): void
  setShortcut(keys: string): Promise<boolean>
  backup(): Promise<boolean>
  restore(): Promise<number>
  closeCapture(): void
}

export type LinkStatus = 'none' | 'syncing' | 'ok' | 'offline' | 'refused'

/** What only the phone can do. */
export interface PhoneActions {
  status: LinkStatus
  pc: string
  addresses: string[]
  lastSync: number
  version: string
  pair(link: string): Promise<'ok' | 'offline' | 'refused' | 'blocked' | 'invalid'>
  unpair(): void
  sync(): void
  addAddress(address: string): void
  /** Text shared from another app, or a pairing code opened from the camera. */
  incoming: { text?: string; code?: string }
  taken(): void
}

/** Everything the interface needs from the device it runs on. */
export interface Host {
  store: Store
  sessions: Session[]
  version: number
  subscribe(fn: () => void): () => void
  write(kind: Kind, id: string, fields: Fields): void
  openUrl(url: string): void
  desktop?: DesktopActions
  phone?: PhoneActions
}

export const HostContext = createContext<Host>(null as never)

/** The host, re-rendering whenever anything in it changes. */
export function useHost(): Host {
  const host = useContext(HostContext)
  useSyncExternalStore(
    (fn) => host.subscribe(fn),
    () => host.version,
  )
  return host
}

/** Shared bookkeeping for the hosts. */
export class Changes {
  version = 0
  private fns = new Set<() => void>()
  subscribe(fn: () => void) {
    this.fns.add(fn)
    return () => {
      this.fns.delete(fn)
    }
  }
  bump() {
    this.version++
    for (const fn of this.fns) fn()
  }
}
