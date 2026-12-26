/** What the window can ask of the main process. Kept small on purpose. */
import type { Session } from '../core/model'
import type { Rec, Snapshot } from '../core/store'
import type { DesktopInfo } from '../ui/host'

export interface Bridge {
  start(): Promise<{ snapshot: Snapshot; sessions: Session[]; info: DesktopInfo }>
  write(recs: Rec[]): void
  onRecs(fn: (recs: Rec[]) => void): void
  onSessions(fn: (s: Session[]) => void): void
  onInfo(fn: (i: DesktopInfo) => void): void
  onOpen(fn: (path: string) => void): void
  startPairing(): Promise<string>
  stopPairing(): void
  forget(id: string): void
  openSession(id: string): void
  handOff(prompt: string, sessionId: string, folder: string): void
  pickFolder(): Promise<string>
  openUrl(url: string): void
  setAutostart(on: boolean): void
  setShortcut(keys: string): Promise<boolean>
  backup(): Promise<boolean>
  restore(): Promise<number>
  closeCapture(): void
}
