/**
 * Watches for messages waiting to go out and delivers them, one at a time per session.
 * A send can be written on any device; only the PC acts on it.
 */
import { existsSync } from 'node:fs'
import { isActive, notes, projects, type Send, sends, type Session, toSend } from '../core/model'
import type { Rec, Store } from '../core/store'
import { findClaude, run, type RunEvents, type RunRequest, type RunResult } from './claude'
import { findSessions, isSessionId, liveSessions, type Places } from './sessions'

const RETRY = 5000
const PROGRESS_EVERY = 1000

export interface SenderOptions {
  store: Store
  places: Places
  onFinished?(send: Send, project: string): void
  /** Swapped out in tests. */
  start?(r: RunRequest, e: RunEvents): { done: Promise<RunResult>; stop(): void }
  claude?: string
  retry?: number
}

export class Sender {
  private running = new Map<string, { stop(): void }>()
  /** Sends being looked at right now, so two events can't start the same one twice. */
  private busy = new Set<string>()
  private timer: NodeJS.Timeout | undefined
  private unsubscribe: () => void

  constructor(private o: SenderOptions) {
    // Whatever was running when Loosends last closed is not running any more.
    for (const s of sends(o.store)) {
      if (s.status === 'running') this.fail(s, 'Loosends was closed while Claude was working on this. Check the session before you send it again.')
    }
    this.unsubscribe = o.store.subscribe((changed) => this.onChange(changed))
    this.timer = setInterval(() => void this.tick(), o.retry ?? RETRY)
    void this.tick()
  }

  get active() {
    return this.running.size
  }

  close() {
    this.unsubscribe()
    clearInterval(this.timer)
    for (const r of this.running.values()) r.stop()
  }

  private onChange(changed: Rec[]) {
    let look = false
    for (const r of changed) {
      if (r.kind !== 'send') continue
      const s = toSend(r)
      if (s.status === 'cancelled') this.running.get(s.id)?.stop()
      if (s.status === 'queued') look = true
    }
    // Let the change that triggered this finish first.
    if (look) queueMicrotask(() => void this.tick())
  }

  async tick() {
    const { store } = this.o
    const pending = sends(store)
      .filter((s) => (s.status === 'queued' || s.status === 'waiting') && !this.busy.has(s.id))
      .reverse()
    if (!pending.length) return
    for (const s of pending) this.busy.add(s.id)
    try {
      const live = await liveSessions(this.o.places)
      for (const s of pending) {
        const now = this.current(s.id)
        if (!now || (now.status !== 'queued' && now.status !== 'waiting')) continue
        const reason = this.whyWait(now, live)
        if (reason) {
          if (now.status !== 'waiting' || now.progress !== reason) this.set(now.id, { status: 'waiting', progress: reason })
        } else {
          await this.deliver(now)
        }
      }
    } finally {
      for (const s of pending) this.busy.delete(s.id)
    }
  }

  private whyWait(s: Send, live: Map<string, string>): string {
    const others = sends(this.o.store).filter((x) => x.id !== s.id && this.running.has(x.id))
    if (others.some((x) => x.projectId === s.projectId)) return 'Waiting for the previous message to this project to finish.'
    if (!s.sessionId || s.copy) return ''
    const state = live.get(s.sessionId)
    if (state === 'busy') return 'Claude is working in this session right now.'
    if (state) return 'This session is open in Claude.'
    return ''
  }

  private async deliver(s: Send) {
    const project = projects(this.o.store).find((p) => p.id === s.projectId)
    if (!project) return this.fail(s, 'The project for this message was deleted.')
    if (!s.prompt.trim()) return this.fail(s, 'The message is empty.')
    if (s.sessionId && !isSessionId(s.sessionId)) return this.fail(s, 'The linked session is not valid. Pick another one.')

    let session: Session | undefined
    if (s.sessionId) {
      session = (await findSessions(this.o.places)).find((x) => x.id === s.sessionId)
      if (!session) return this.fail(s, 'The linked session is no longer on this PC. Pick another one, or start a new session.')
    }
    // Claude only finds a session from the folder it was started in.
    const folder = session?.folder || project.folder
    if (!folder || !existsSync(folder)) return this.fail(s, `The project folder can't be found${folder ? `: ${folder}` : '.'}`)

    const claude = this.o.claude ?? (await findClaude(this.o.places))
    if (!claude) return this.fail(s, 'Claude Code was not found on this PC. Install it, sign in, then send again.')

    // It may have been cancelled while we were looking around.
    if (this.current(s.id)?.status === 'cancelled') return

    let last = 0
    let sessionId = ''
    const job = (this.o.start ?? run)(
      { claude, folder, prompt: s.prompt, sessionId: s.sessionId, copy: s.copy, mode: s.mode, title: project.name },
      {
        onSession: (id) => {
          sessionId = id
        },
        onProgress: (progress) => {
          if (Date.now() - last < PROGRESS_EVERY) return
          last = Date.now()
          if (this.current(s.id)?.status === 'running') this.set(s.id, { progress })
        },
      },
    )
    this.running.set(s.id, job)
    this.set(s.id, { status: 'running', startedAt: Date.now(), progress: 'Claude is reading the message' })

    void job.done.then((r) => {
      this.running.delete(s.id)
      // New and copied conversations get their own id. Later notes should go there.
      if (sessionId && sessionId !== s.sessionId) {
        this.set(s.id, { sessionId })
        const p = projects(this.o.store).find((x) => x.id === s.projectId)
        if (p && p.sessionId === s.sessionId) this.o.store.patch('project', p.id, { sessionId })
      }
      const now = this.current(s.id)
      if (!now || now.status === 'cancelled') {
        this.reopen(s)
      } else if (r.ok) {
        this.set(s.id, { status: 'finished', endedAt: Date.now(), result: r.text.slice(0, 12000), progress: '' })
      } else {
        this.fail(s, explain(r.text))
      }
      const after = this.current(s.id)
      if (after && !isActive(after) && after.status !== 'cancelled') this.o.onFinished?.(after, project.name)
      void this.tick()
    })
  }

  private current(id: string): Send | undefined {
    const r = this.o.store.get(id)
    return r && r.f.deleted !== true ? toSend(r) : undefined
  }

  private set(id: string, fields: Partial<Send>) {
    this.o.store.patch('send', id, fields as Record<string, unknown>)
  }

  private fail(s: Send, error: string) {
    this.set(s.id, { status: 'failed', endedAt: Date.now(), error: error.slice(0, 4000), progress: '' })
    this.reopen(s)
  }

  /** Notes that never got through are open again. */
  private reopen(s: Send) {
    for (const n of notes(this.o.store)) {
      if (n.sendId === s.id && n.status === 'sent') this.o.store.patch('note', n.id, { status: 'open', sendId: '' })
    }
  }
}

function explain(error: string): string {
  if (/\/login|not logged in|invalid api key|authentication/i.test(error)) {
    return `Claude Code is not signed in on this PC. Run "claude" in a terminal, sign in, then send again.\n\n${error}`
  }
  return error
}
