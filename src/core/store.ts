/**
 * Every device keeps a full copy of everything. A record is a bag of fields, and each field
 * remembers when and where it was last written, so two devices can edit the same note offline
 * and both edits survive. For a single field the later write wins.
 */

export type Kind = 'project' | 'note' | 'rule' | 'send' | 'settings'
export type Fields = Record<string, unknown>

export interface Rec {
  id: string
  kind: Kind
  /** field values */
  f: Fields
  /** field stamps */
  t: Record<string, string>
}

export interface Snapshot {
  epoch: string
  rev: number
  recs: Array<Rec & { rev: number }>
}

const KINDS: Kind[] = ['project', 'note', 'rule', 'send', 'settings']

/** Hybrid logical clock. Stamps sort as plain strings. */
export class Clock {
  private ms = 0
  private n = 0

  constructor(
    readonly device: string,
    private now: () => number = Date.now,
  ) {}

  next(): string {
    const t = this.now()
    if (t > this.ms) {
      this.ms = t
      this.n = 0
    } else {
      this.n++
    }
    return stamp(this.ms, this.n, this.device)
  }

  /** Never fall behind a stamp we have seen, even if the other device's clock is ahead. */
  see(s: string) {
    const ms = parseInt(s.slice(0, 9), 36)
    const n = parseInt(s.slice(10, 14), 36)
    if (!Number.isFinite(ms) || !Number.isFinite(n)) return
    if (ms > this.ms) {
      this.ms = ms
      this.n = n
    } else if (ms === this.ms && n > this.n) {
      this.n = n
    }
  }
}

export function stamp(ms: number, n: number, device: string) {
  return `${ms.toString(36).padStart(9, '0')}.${n.toString(36).padStart(4, '0')}.${device}`
}

/** Older than anything a person can write. Used for the rules that ship with the app. */
export const SEED_STAMP = stamp(0, 0, 'seed')

export function newId(): string {
  return crypto.randomUUID().replaceAll('-', '').slice(0, 20)
}

type Listener = (changed: Rec[]) => void

export class Store {
  epoch = newId()
  rev = 0
  private recs = new Map<string, Rec & { rev: number }>()
  private listeners = new Set<Listener>()
  readonly clock: Clock

  constructor(device: string, now?: () => number) {
    this.clock = new Clock(device, now)
  }

  get(id: string): Rec | undefined {
    return this.recs.get(id)
  }

  all(kind: Kind): Rec[] {
    return [...this.recs.values()].filter((r) => r.kind === kind)
  }

  /** Write fields of one record, creating it if needed. */
  patch(kind: Kind, id: string, fields: Fields): Rec {
    const at = this.clock.next()
    const old = this.recs.get(id)
    const next = { id, kind, f: { ...old?.f, ...fields }, t: { ...old?.t }, rev: ++this.rev }
    for (const key of Object.keys(fields)) next.t[key] = at
    this.recs.set(id, next)
    this.emit([next])
    return next
  }

  /** Take in records from another device. Returns the ones that changed something here. */
  merge(incoming: Rec[]): Rec[] {
    const changed: Rec[] = []
    for (const r of incoming) {
      if (!isRec(r)) continue
      const old = this.recs.get(r.id)
      if (old && old.kind !== r.kind) continue
      const f = { ...old?.f }
      const t = { ...old?.t }
      let touched = false
      for (const [key, at] of Object.entries(r.t)) {
        if (typeof at !== 'string' || key === '__proto__') continue
        this.clock.see(at)
        if (t[key] === undefined || at > t[key]) {
          f[key] = r.f[key]
          t[key] = at
          touched = true
        }
      }
      if (!touched) continue
      const next = { id: r.id, kind: r.kind, f, t, rev: ++this.rev }
      this.recs.set(r.id, next)
      changed.push(next)
    }
    if (changed.length) this.emit(changed)
    return changed
  }

  since(rev: number): Rec[] {
    return [...this.recs.values()]
      .filter((r) => r.rev > rev)
      .sort((a, b) => a.rev - b.rev)
      .map(({ id, kind, f, t }) => ({ id, kind, f, t }))
  }

  snapshot(): Snapshot {
    return { epoch: this.epoch, rev: this.rev, recs: [...this.recs.values()] }
  }

  load(s: Snapshot) {
    this.epoch = s.epoch
    this.rev = s.rev
    this.recs = new Map(s.recs.filter(isRec).map((r) => [r.id, r]))
    for (const r of s.recs) for (const at of Object.values(r.t)) this.clock.see(at)
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private emit(changed: Rec[]) {
    for (const fn of this.listeners) fn(changed)
  }
}

function isRec(r: unknown): r is Rec {
  const x = r as Rec
  return (
    !!x &&
    typeof x.id === 'string' &&
    x.id.length > 0 &&
    x.id.length < 100 &&
    KINDS.includes(x.kind) &&
    typeof x.f === 'object' &&
    x.f !== null &&
    typeof x.t === 'object' &&
    x.t !== null
  )
}
