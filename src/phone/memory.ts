/**
 * What the phone keeps between starts. Two promises, whenever Android closes the app:
 * a note is never saved without the mark that it still has to go to the PC, and we never
 * claim to have received something from the PC before it is saved.
 */
import { type Snapshot, Store } from '../core/store'
import { emptyLink, type LinkState } from './link'

export interface Disk {
  get(key: string): Promise<string | null>
  set(key: string, value: string): Promise<void>
}

const NOTES_AFTER = 300

export class Memory {
  private timer: ReturnType<typeof setTimeout> | undefined

  private constructor(
    private disk: Disk,
    readonly store: Store,
    readonly link: LinkState,
  ) {
    store.subscribe(() => {
      this.timer ??= setTimeout(() => void this.saveNotes(), NOTES_AFTER)
    })
  }

  static async open(disk: Disk, device: string): Promise<Memory> {
    const read = async <T>(key: string): Promise<T | null> => {
      try {
        return JSON.parse((await disk.get(key)) ?? 'null') as T | null
      } catch {
        return null
      }
    }
    const [notes, link] = await Promise.all([read<Snapshot & { dirty?: string[] }>('notes'), read<LinkState>('link')])
    const store = new Store(device)
    if (notes) store.load(notes)
    const state = { ...emptyLink(), ...link }
    // Sending something twice does no harm. Forgetting to send it does.
    state.dirty = [...new Set([...state.dirty, ...(notes?.dirty ?? [])])]
    return new Memory(disk, store, state)
  }

  /** Notes and their marks go in one piece, so one can't be there without the other. */
  async saveNotes() {
    clearTimeout(this.timer)
    this.timer = undefined
    await this.disk.set('notes', JSON.stringify({ ...this.store.snapshot(), dirty: this.link.dirty }))
  }

  /** Save the notes first if they changed, then how far the sync got. */
  async save() {
    if (this.timer) await this.saveNotes()
    await this.disk.set('link', JSON.stringify(this.link))
  }

  flush() {
    if (this.timer) void this.saveNotes()
  }
}
