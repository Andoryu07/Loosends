import type { Kind, Rec, Store } from './store'

export type NoteType = 'fix' | 'improve' | 'idea'
export type NoteStatus = 'open' | 'sent' | 'done'
export type RuleGroup = 'intro' | 'work' | 'git' | 'release' | 'report'

/** How much Claude may do without anyone there to say yes. */
export type Mode = 'auto' | 'acceptEdits' | 'plan'

export type SendStatus =
  | 'queued' // written down, the PC has not seen it yet
  | 'waiting' // the PC has it, the session is in use
  | 'running'
  | 'finished'
  | 'failed'
  | 'cancelled'
  | 'handed' // copied and opened in Claude, the person took it from there

export interface Project {
  id: string
  name: string
  color: number
  folder: string
  repo: string
  /** Claude session the notes go to. Empty means the next send starts a new one. */
  sessionId: string
  mode: Mode
  /** rule id -> on or off for this project, where it differs from the rule's default */
  rules: Record<string, boolean>
  createdAt: number
  archived: boolean
}

export interface Note {
  id: string
  projectId: string
  text: string
  type: NoteType
  status: NoteStatus
  createdAt: number
  doneAt: number
  sendId: string
}

export interface Rule {
  id: string
  name: string
  body: string
  group: RuleGroup
  on: boolean
  order: number
}

export interface Send {
  id: string
  projectId: string
  noteIds: string[]
  prompt: string
  sessionId: string
  sessionTitle: string
  /** Continue in a copy of the session, for when the original is open in Claude. */
  copy: boolean
  mode: Mode
  status: SendStatus
  createdAt: number
  startedAt: number
  endedAt: number
  /** What Claude is doing right now, or why the send is waiting. */
  progress: string
  result: string
  error: string
  from: string
}

export interface Settings {
  email: string
}

/** A Claude session found on the PC. Phones get a copy of this list with every sync. */
export interface Session {
  id: string
  /** The Claude desktop app's own id, if the session was made there. */
  hostId: string
  title: string
  folder: string
  /** Name of the repository or folder, for naming a project after it. */
  name: string
  repo: string
  lastActive: number
  source: 'app' | 'terminal'
  archived: boolean
  /** Made in the system's temporary folder, so most likely by a script. */
  temporary: boolean
  live: '' | 'idle' | 'busy'
  mode: string
  /** Claude's own summary of where things stood at the end of the last turn. */
  recap: string
  /** What Claude is waiting for the person to do, if anything. */
  needs: string
}

export const SETTINGS_ID = 'settings'

const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d)
const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d)
const bool = (v: unknown, d = false) => (typeof v === 'boolean' ? v : d)
const one = <T extends string>(v: unknown, all: readonly T[], d: T): T => (all.includes(v as T) ? (v as T) : d)

export const NOTE_TYPES = ['fix', 'improve', 'idea'] as const
export const GROUPS = ['intro', 'work', 'git', 'release', 'report'] as const
export const MODES = ['auto', 'acceptEdits', 'plan'] as const
const SEND_STATUS = ['queued', 'waiting', 'running', 'finished', 'failed', 'cancelled', 'handed'] as const

export function toProject({ id, f }: Rec): Project {
  return {
    id,
    name: str(f.name, 'Untitled'),
    color: num(f.color),
    folder: str(f.folder),
    repo: str(f.repo),
    sessionId: str(f.sessionId),
    mode: one(f.mode, MODES, 'auto'),
    rules: (f.rules && typeof f.rules === 'object' ? f.rules : {}) as Record<string, boolean>,
    createdAt: num(f.createdAt),
    archived: bool(f.archived),
  }
}

export function toNote({ id, f }: Rec): Note {
  return {
    id,
    projectId: str(f.projectId),
    text: str(f.text),
    type: one(f.type, NOTE_TYPES, 'improve'),
    status: one(f.status, ['open', 'sent', 'done'] as const, 'open'),
    createdAt: num(f.createdAt),
    doneAt: num(f.doneAt),
    sendId: str(f.sendId),
  }
}

export function toRule({ id, f }: Rec): Rule {
  return {
    id,
    name: str(f.name),
    body: str(f.body),
    group: one(f.group, GROUPS, 'work'),
    on: bool(f.on),
    order: num(f.order),
  }
}

export function toSend({ id, f }: Rec): Send {
  return {
    id,
    projectId: str(f.projectId),
    noteIds: Array.isArray(f.noteIds) ? f.noteIds.filter((x) => typeof x === 'string') : [],
    prompt: str(f.prompt),
    sessionId: str(f.sessionId),
    sessionTitle: str(f.sessionTitle),
    copy: bool(f.copy),
    mode: one(f.mode, MODES, 'auto'),
    status: one(f.status, SEND_STATUS, 'cancelled'),
    createdAt: num(f.createdAt),
    startedAt: num(f.startedAt),
    endedAt: num(f.endedAt),
    progress: str(f.progress),
    result: str(f.result),
    error: str(f.error),
    from: str(f.from),
  }
}

export function toSettings(r: Rec | undefined): Settings {
  return { email: str(r?.f.email) }
}

function list<T>(store: Store, kind: Kind, to: (r: Rec) => T): T[] {
  return store
    .all(kind)
    .filter((r) => r.f.deleted !== true)
    .map(to)
}

export const projects = (s: Store) => list(s, 'project', toProject)
export const notes = (s: Store) => list(s, 'note', toNote)
export const rules = (s: Store) =>
  list(s, 'rule', toRule).sort(
    (a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || a.order - b.order || (a.id < b.id ? -1 : 1),
  )
export const sends = (s: Store) => list(s, 'send', toSend).sort((a, b) => b.createdAt - a.createdAt)
export const settings = (s: Store) => toSettings(s.get(SETTINGS_ID))

export const isActive = (s: Send) => s.status === 'queued' || s.status === 'waiting' || s.status === 'running'

/** When something last happened in a project: Claude worked on it, or a note was written. */
export function lastTouched(p: Project, all: Note[], sessions: Session[]): number {
  let at = p.createdAt
  let fromSession = 0
  for (const s of sessions) if (belongs(p, s)) fromSession = Math.max(fromSession, s.lastActive)
  // Adding an old project to Loosends is not activity, so a known session outranks createdAt.
  if (fromSession) at = fromSession
  for (const n of all) if (n.projectId === p.id) at = Math.max(at, n.createdAt, n.doneAt)
  return at
}

export function belongs(p: Project, s: Session): boolean {
  if (p.sessionId && p.sessionId === s.id) return true
  return !!p.folder && samePath(p.folder, s.folder)
}

export function samePath(a: string, b: string): boolean {
  const n = (x: string) => x.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()
  return n(a) === n(b)
}

/**
 * A short list to start with, so a long backlog never has to be faced at once:
 * broken things first, then improvements, then ideas, oldest first.
 */
export function smallBatch(open: Note[], size = 3): Note[] {
  const rank = { fix: 0, improve: 1, idea: 2 }
  return [...open].sort((a, b) => rank[a.type] - rank[b.type] || a.createdAt - b.createdAt).slice(0, size)
}
