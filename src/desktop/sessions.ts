/**
 * Finds the Claude sessions on this computer. Everything here only reads: the desktop app's
 * session files, the transcripts Claude Code keeps for terminal sessions, and the list of
 * sessions that are open right now.
 */
import { existsSync } from 'node:fs'
import { open, readdir, readFile, stat } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, resolve, sep } from 'node:path'
import type { Session } from '../core/model'

export interface Places {
  /** Folders where the desktop app may keep its data. */
  app: string[]
  /** Claude Code's own folder, normally ~/.claude */
  code: string
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
export const isSessionId = (s: string) => UUID.test(s)

/** The Store version of Claude may have its AppData folder redirected into its package folder. */
export async function findPlaces(env: NodeJS.ProcessEnv = process.env): Promise<Places> {
  const home = homedir()
  const app: string[] = []
  if (process.platform === 'win32') {
    app.push(join(env.APPDATA ?? join(home, 'AppData/Roaming'), 'Claude'))
    const packages = join(env.LOCALAPPDATA ?? join(home, 'AppData/Local'), 'Packages')
    for (const name of await list(packages)) {
      if (/^(Anthropic)?Claude_/i.test(name)) app.push(join(packages, name, 'LocalCache/Roaming/Claude'))
    }
  } else if (process.platform === 'darwin') {
    app.push(join(home, 'Library/Application Support/Claude'))
  } else {
    app.push(join(env.XDG_CONFIG_HOME ?? join(home, '.config'), 'Claude'))
  }
  return { app, code: env.CLAUDE_CONFIG_DIR || join(home, '.claude') }
}

export async function findSessions(places: Places): Promise<Session[]> {
  const [fromApp, fromTerminal, live] = await Promise.all([
    appSessions(places),
    terminalSessions(places),
    liveSessions(places),
  ])
  const known = new Map<string, Session>()
  for (const s of [...fromTerminal, ...fromApp]) {
    const old = known.get(s.id)
    known.set(s.id, old ? { ...s, lastActive: Math.max(s.lastActive, old.lastActive) } : s)
  }
  await Promise.all(
    [...known.values()].map(async (s) => {
      s.live = live.get(s.id) ?? ''
      s.temporary = inside(s.folder, tmpdir())
      const git = await findRepo(s.folder)
      s.repo = git.repo
      // Folders the desktop app makes by itself have dated names that say nothing.
      const throwaway = /scratch-\d{4}-\d\d-\d\d-/.test(basename(s.folder))
      s.name = nameFromRepo(git.repo) || (git.nested ? basename(git.root) : throwaway ? s.title : basename(s.folder)) || s.title
    }),
  )
  return [...known.values()].sort((a, b) => b.lastActive - a.lastActive)
}

async function appSessions({ app }: Places): Promise<Session[]> {
  const files: string[] = []
  for (const root of app) {
    const base = join(root, 'claude-code-sessions')
    for (const a of await list(base)) {
      for (const b of await list(join(base, a))) {
        for (const f of await list(join(base, a, b))) {
          if (f.startsWith('local_') && f.endsWith('.json')) files.push(join(base, a, b, f))
        }
      }
    }
  }
  const found = await Promise.all(
    files.map(async (file): Promise<Session | null> => {
      const d = await readJson(file)
      const id = text(d?.cliSessionId)
      if (!d || !isSessionId(id)) return null
      return {
        id,
        hostId: text(d.sessionId),
        title: text(d.title) || 'Untitled session',
        folder: text(d.originCwd) || text(d.cwd),
        name: '',
        repo: '',
        lastActive: Number(d.lastActivityAt) || 0,
        source: 'app',
        archived: d.isArchived === true,
        temporary: false,
        live: '',
        mode: text(d.permissionMode),
        recap: (text(d.turnWrapUp?.description) || text(d.postTurnSummary?.status_detail)).slice(0, 500),
        needs: text(d.postTurnSummary?.needs_action).slice(0, 500),
      }
    }),
  )
  return found.filter((s) => s !== null)
}

const cache = new Map<string, { at: number; session: Session | null }>()

async function terminalSessions({ code }: Places): Promise<Session[]> {
  const base = join(code, 'projects')
  const files: string[] = []
  for (const dir of await list(base)) {
    for (const f of await list(join(base, dir))) {
      if (f.endsWith('.jsonl') && isSessionId(f.slice(0, -6))) files.push(join(base, dir, f))
    }
  }
  const found = await Promise.all(
    files.map(async (file) => {
      const info = await stat(file).catch(() => null)
      if (!info) return null
      const hit = cache.get(file)
      if (hit?.at === info.mtimeMs) return hit.session
      const session = await readTranscript(file, info.size, info.mtimeMs).catch(() => null)
      cache.set(file, { at: info.mtimeMs, session })
      return session
    }),
  )
  return found.filter((s) => s !== null)
}

/** Transcripts can be many megabytes, so look only at both ends. */
async function readTranscript(file: string, size: number, mtime: number): Promise<Session | null> {
  const chunk = 128 * 1024
  const handle = await open(file)
  let rows: any[]
  try {
    const head = Buffer.alloc(Math.min(chunk, size))
    await handle.read(head, 0, head.length, 0)
    const tail = Buffer.alloc(Math.max(0, Math.min(chunk, size - head.length)))
    if (tail.length) await handle.read(tail, 0, tail.length, size - tail.length)
    rows = `${head}\n${tail}`.split('\n').flatMap((line) => {
      try {
        return [JSON.parse(line)]
      } catch {
        return []
      }
    })
  } finally {
    await handle.close()
  }

  let title = ''
  let folder = ''
  let first = ''
  let lastActive = 0
  for (const r of rows) {
    if (r?.isSidechain) return null
    title = text(r?.customTitle) || text(r?.aiTitle) || title
    folder ||= text(r?.cwd)
    lastActive = Math.max(lastActive, Date.parse(text(r?.timestamp)) || 0)
    if (!first && r?.type === 'user' && !r.isMeta) first = promptText(r.message?.content)
  }
  // A transcript nobody wrote in is not a session worth offering.
  if (!folder || !first) return null
  return {
    id: basename(file, '.jsonl'),
    hostId: '',
    title: title || shorten(first, 60),
    folder,
    name: '',
    repo: '',
    lastActive: lastActive || mtime,
    source: 'terminal',
    archived: false,
    temporary: false,
    live: '',
    mode: '',
    recap: '',
    needs: '',
  }
}

function promptText(content: unknown): string {
  const raw = Array.isArray(content)
    ? content.map((c) => (c?.type === 'text' ? text(c.text) : '')).join(' ')
    : text(content)
  return raw
    .replace(/<([\w-]+)[^>]*>[\s\S]*?<\/\1>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const shorten = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

/** Which sessions are open in Claude right now, and whether Claude is working in them. */
export async function liveSessions({ code }: Places): Promise<Map<string, 'idle' | 'busy'>> {
  const live = new Map<string, 'idle' | 'busy'>()
  const base = join(code, 'sessions')
  for (const f of await list(base)) {
    if (!/^\d+\.json$/.test(f)) continue
    const d = await readJson(join(base, f))
    const id = text(d?.sessionId)
    if (!d || !isSessionId(id) || !isRunning(Number(d.pid))) continue
    const state = d.status === 'busy' ? 'busy' : 'idle'
    if (live.get(id) !== 'busy') live.set(id, state)
  }
  return live
}

function isRunning(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** The folder's own repository, or the only one directly inside it. */
export async function findRepo(folder: string): Promise<{ repo: string; root: string; nested: boolean }> {
  const none = { repo: '', root: folder, nested: false }
  if (!folder) return none
  for (let dir = folder, i = 0; i < 4; i++) {
    if (existsSync(join(dir, '.git'))) return { repo: await remote(dir), root: dir, nested: false }
    const up = dirname(dir)
    if (up === dir) break
    dir = up
  }
  const inside = (await list(folder, true)).filter((d) => existsSync(join(folder, d, '.git')))
  if (inside.length !== 1) return none
  const root = join(folder, inside[0])
  return { repo: await remote(root), root, nested: true }
}

async function remote(dir: string): Promise<string> {
  const config = await readFile(join(dir, '.git', 'config'), 'utf8').catch(() => '')
  const url = /\[remote "origin"\][^[]*?url\s*=\s*(\S+)/.exec(config)?.[1] ?? ''
  return webAddress(url)
}

/** git@github.com:me/thing.git and https://token@github.com/me/thing.git -> https://github.com/me/thing */
export function webAddress(url: string): string {
  const m = /^(?:https?:\/\/(?:[^@/]+@)?|ssh:\/\/(?:[^@/]+@)?|[^@/\s]+@)([\w.-]+)(?::\d+)?[:/](.+?)(?:\.git)?\/?$/.exec(url)
  return m ? `https://${m[1]}/${m[2]}` : ''
}

const inside = (path: string, dir: string) => resolve(path).toLowerCase().startsWith(resolve(dir).toLowerCase() + sep)

const nameFromRepo = (repo: string) => repo.split('/').pop() ?? ''

const text = (v: unknown) => (typeof v === 'string' ? v : '')

async function list(dir: string, onlyDirs = false): Promise<string[]> {
  try {
    const all = await readdir(dir, { withFileTypes: true })
    return all.filter((d) => !onlyDirs || d.isDirectory()).map((d) => d.name)
  } catch {
    return []
  }
}

async function readJson(file: string): Promise<any> {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return null
  }
}
