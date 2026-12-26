import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { projects, toNote, toSend } from '../src/core/model'
import { Store } from '../src/core/store'
import { buildArgs, cleanEnv, describe as line, type RunEvents, type RunRequest, type RunResult } from '../src/desktop/claude'
import { Sender } from '../src/desktop/sender'
import { findSessions, type Places, webAddress } from '../src/desktop/sessions'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
let dir: string
let places: Places
const senders: Sender[] = []

const put = (path: string, data: unknown) => {
  const file = join(dir, path)
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data))
}
const lines = (...rows: unknown[]) => rows.map((r) => JSON.stringify(r)).join('\n')

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'loosends-'))
  places = { app: [join(dir, 'app')], code: join(dir, 'code') }
  mkdirSync(join(dir, 'work'))
  put('app/claude-code-sessions/o/u/local_a.json', {
    sessionId: 'local_a',
    cliSessionId: A,
    title: 'Fix the launcher',
    cwd: join(dir, 'work'),
    lastActivityAt: 50,
    permissionMode: 'auto',
    turnWrapUp: { description: 'Pushed 1.2.' },
    postTurnSummary: { needs_action: 'Try the build' },
  })
})
afterEach(() => {
  for (const s of senders.splice(0)) s.close()
  rmSync(dir, { recursive: true, force: true })
})

test('finds sessions from the app and the terminal', async () => {
  put('work/Tool/.git/config', '[remote "origin"]\n\turl = git@github.com:me/Tool.git\n')
  put(
    `code/projects/x/${B}.jsonl`,
    lines(
      { type: 'user', cwd: dir, timestamp: '2026-01-02T00:00:00Z', message: { content: '<note>skip</note> Make a timer app' } },
      { type: 'assistant', timestamp: '2026-01-03T00:00:00Z', cwd: dir },
    ),
  )
  put(`code/projects/x/33333333-3333-4333-8333-333333333333.jsonl`, lines({ type: 'summary' }))
  put('code/sessions/1.json', { pid: process.pid, sessionId: A, status: 'busy' })
  const found = await findSessions(places)
  expect(found).toHaveLength(2)
  expect(found.find((s) => s.id === B)).toMatchObject({ title: 'Make a timer app', source: 'terminal', lastActive: Date.parse('2026-01-03T00:00:00Z') })
  expect(found.find((s) => s.id === A)).toMatchObject({
    title: 'Fix the launcher',
    name: 'Tool',
    repo: 'https://github.com/me/Tool',
    recap: 'Pushed 1.2.',
    needs: 'Try the build',
    live: 'busy',
    temporary: true,
  })
})

test('turns git remotes into web addresses without leaking tokens', () => {
  expect(webAddress('https://github.com/me/thing.git')).toBe('https://github.com/me/thing')
  expect(webAddress('https://user:secret@github.com/me/thing')).toBe('https://github.com/me/thing')
  expect(webAddress('git@github.com:me/thing.git')).toBe('https://github.com/me/thing')
  expect(webAddress('ssh://git@host.dev:22/me/thing.git')).toBe('https://host.dev/me/thing')
  expect(webAddress('')).toBe('')
})

test('builds the right command', () => {
  expect(buildArgs({ sessionId: A, copy: false, mode: 'auto', title: 'x' }).join(' ')).toContain(`--permission-mode auto --resume ${A}`)
  expect(buildArgs({ sessionId: A, copy: true, mode: 'plan', title: 'x' })).toContain('--fork-session')
  expect(buildArgs({ sessionId: '', copy: false, mode: 'acceptEdits', title: 'Tool' })).toEqual(
    expect.arrayContaining(['--name', 'Tool', 'Bash(git *)']),
  )
  expect(cleanEnv({ PATH: 'x', CLAUDECODE: '1', CLAUDE_CONFIG_DIR: 'y', ELECTRON_RUN_AS_NODE: '1' })).toEqual({ PATH: 'x', CLAUDE_CONFIG_DIR: 'y' })
  expect(line({ type: 'tool_use', name: 'Edit', input: { file_path: 'C:\\a\\b.ts' } })).toBe('Editing b.ts')
})

function sender(store: Store) {
  const runs: Array<{ r: RunRequest; e: RunEvents; finish(x: RunResult): void; stopped: boolean }> = []
  const s = new Sender({
    store,
    places,
    claude: 'claude',
    retry: 30,
    start: (r, e) => {
      let finish!: (x: RunResult) => void
      const done = new Promise<RunResult>((ok) => {
        finish = ok
      })
      const run = { r, e, finish, stopped: false }
      runs.push(run)
      return {
        done,
        stop: () => {
          run.stopped = true
          finish({ ok: false, text: 'Stopped' })
        },
      }
    },
  })
  senders.push(s)
  return runs
}

function world() {
  const store = new Store('pc')
  store.patch('project', 'p', { name: 'Tool', folder: join(dir, 'work'), sessionId: A })
  store.patch('note', 'n', { projectId: 'p', text: 'x', status: 'sent', sendId: 's' })
  const send = (id: string, more = {}) =>
    store.patch('send', id, { projectId: 'p', noteIds: ['n'], prompt: 'Do it', sessionId: A, mode: 'auto', status: 'queued', createdAt: Date.now(), ...more })
  const status = (id: string) => toSend(store.get(id)!).status
  return { store, send, status, note: () => toNote(store.get('n')!) }
}

test('delivers a send and stores the answer', async () => {
  const w = world()
  const runs = sender(w.store)
  w.send('s')
  await vi.waitFor(() => expect(w.status('s')).toBe('running'))
  expect(runs[0].r).toMatchObject({ prompt: 'Do it', sessionId: A, folder: join(dir, 'work') })
  runs[0].e.onProgress('Editing a.ts')
  expect(toSend(w.store.get('s')!).progress).toBe('Editing a.ts')
  runs[0].finish({ ok: true, text: 'All done' })
  await vi.waitFor(() => expect(w.status('s')).toBe('finished'))
  expect(toSend(w.store.get('s')!).result).toBe('All done')
  expect(w.note().status).toBe('sent')
  expect(runs).toHaveLength(1)
})

test('waits while the session is open in Claude, then goes ahead', async () => {
  put('code/sessions/1.json', { pid: process.pid, sessionId: A, status: 'idle' })
  const w = world()
  const runs = sender(w.store)
  w.send('s')
  await vi.waitFor(() => expect(w.status('s')).toBe('waiting'))
  expect(runs).toHaveLength(0)
  rmSync(join(dir, 'code/sessions/1.json'))
  await vi.waitFor(() => expect(w.status('s')).toBe('running'))
})

test('a copy does not have to wait, and the project moves to it', async () => {
  put('code/sessions/1.json', { pid: process.pid, sessionId: A, status: 'busy' })
  const w = world()
  const runs = sender(w.store)
  w.send('s', { copy: true })
  await vi.waitFor(() => expect(runs).toHaveLength(1))
  runs[0].e.onSession(B)
  runs[0].finish({ ok: true, text: 'ok' })
  await vi.waitFor(() => expect(w.status('s')).toBe('finished'))
  expect(projects(w.store)[0].sessionId).toBe(B)
})

test('sends to one project go one after another', async () => {
  const w = world()
  const runs = sender(w.store)
  w.send('s', { createdAt: 1 })
  w.send('s2', { createdAt: 2 })
  await vi.waitFor(() => expect(w.status('s2')).toBe('waiting'))
  expect(w.status('s')).toBe('running')
  runs[0].finish({ ok: true, text: '' })
  await vi.waitFor(() => expect(w.status('s2')).toBe('running'))
})

test('stopping a send opens its notes again', async () => {
  const w = world()
  const runs = sender(w.store)
  w.send('s')
  await vi.waitFor(() => expect(w.status('s')).toBe('running'))
  w.store.patch('send', 's', { status: 'cancelled' })
  await vi.waitFor(() => expect(w.note().status).toBe('open'))
  expect(runs[0].stopped).toBe(true)
  expect(w.status('s')).toBe('cancelled')
})

test('a send that fails says why and opens its notes again', async () => {
  const w = world()
  sender(w.store)
  w.send('s', { sessionId: B })
  await vi.waitFor(() => expect(w.status('s')).toBe('failed'))
  expect(toSend(w.store.get('s')!).error).toMatch(/no longer on this PC/)
  expect(w.note().status).toBe('open')
})

test('a send cut off by closing Loosends is marked as failed, not run twice', async () => {
  const w = world()
  w.send('s', { status: 'running' })
  const runs = sender(w.store)
  expect(w.status('s')).toBe('failed')
  await new Promise((r) => setTimeout(r, 80))
  expect(runs).toHaveLength(0)
})
