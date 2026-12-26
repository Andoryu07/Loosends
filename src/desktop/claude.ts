/** Runs one message through the Claude Code command line, in an existing session or a new one. */
import { type ChildProcess, execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, delimiter, join } from 'node:path'
import type { Mode } from '../core/model'
import type { Places } from './sessions'

export interface RunRequest {
  claude: string
  folder: string
  prompt: string
  sessionId: string
  copy: boolean
  mode: Mode
  title: string
  env?: NodeJS.ProcessEnv
}

export interface RunEvents {
  onSession(id: string): void
  onProgress(text: string): void
}

export interface RunResult {
  ok: boolean
  text: string
}

/** Look on PATH and in the usual install folders, then use the copy inside the desktop app. */
export async function findClaude(places: Places, env: NodeJS.ProcessEnv = process.env): Promise<string> {
  const exe = process.platform === 'win32' ? 'claude.exe' : 'claude'
  const dirs = (env.PATH ?? env.Path ?? '').split(delimiter).filter(Boolean)
  dirs.push(join(homedir(), '.local/bin'), join(homedir(), '.claude/local'))
  for (const dir of dirs) {
    if (existsSync(join(dir, exe))) return join(dir, exe)
    // An npm install leaves a claude.cmd behind; the program itself sits next to it.
    const npm = join(dir, 'node_modules/@anthropic-ai/claude-code/bin', exe)
    if (existsSync(npm)) return npm
  }
  for (const app of places.app) {
    const base = join(app, 'claude-code')
    const versions = await readdir(base).catch(() => [])
    versions.sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
    for (const v of versions) {
      const direct = join(base, v, exe)
      if (existsSync(direct)) return direct
      for (const inner of await readdir(join(base, v)).catch(() => [])) {
        const nested = join(base, v, inner, exe)
        if (existsSync(nested)) return nested
      }
    }
  }
  return ''
}

export function buildArgs(r: Pick<RunRequest, 'sessionId' | 'copy' | 'mode' | 'title'>): string[] {
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', r.mode]
  // Editing alone would leave the commit rules impossible to follow.
  if (r.mode === 'acceptEdits') args.push('--allowedTools', 'Bash(git *)')
  if (r.sessionId) {
    args.push('--resume', r.sessionId)
    if (r.copy) args.push('--fork-session')
  } else if (r.title) {
    args.push('--name', r.title)
  }
  return args
}

/** Settings a surrounding Claude session leaves behind would confuse the one we start. */
export function cleanEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(
      ([k]) => k === 'CLAUDE_CONFIG_DIR' || k === 'CLAUDE_CODE_GIT_BASH_PATH' || !/^(CLAUDE|ELECTRON_)/i.test(k),
    ),
  )
}

export function run(r: RunRequest, events: RunEvents): { done: Promise<RunResult>; stop(): void } {
  const child = spawn(r.claude, buildArgs(r), {
    cwd: r.folder,
    env: cleanEnv(r.env ?? process.env),
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  let stopped = false

  const done = new Promise<RunResult>((resolve) => {
    let result: RunResult | null = null
    let errors = ''
    let buffer = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) read(line)
    })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      errors = (errors + chunk).slice(-4000)
    })
    child.on('error', (e) => resolve({ ok: false, text: `Claude could not be started: ${e.message}` }))
    child.on('close', (code) => {
      if (buffer) read(buffer)
      if (stopped) resolve({ ok: false, text: 'Stopped' })
      else resolve(result ?? { ok: false, text: errors.trim() || `Claude stopped without an answer (code ${code}).` })
    })

    function read(line: string) {
      let d: any
      try {
        d = JSON.parse(line)
      } catch {
        return
      }
      if (typeof d.session_id === 'string') events.onSession(d.session_id)
      if (d.type === 'assistant' && !d.parent_tool_use_id) {
        for (const block of d.message?.content ?? []) {
          const text = describe(block)
          if (text) events.onProgress(text)
        }
      }
      if (d.type === 'result') {
        const text = typeof d.result === 'string' ? d.result : (d.errors ?? []).join('\n')
        result = { ok: d.is_error !== true && d.subtype === 'success', text: text || 'Claude finished without a message.' }
      }
    }
  })

  child.stdin.on('error', () => {})
  child.stdin.end(r.prompt)

  return {
    done,
    stop() {
      stopped = true
      killTree(child)
    },
  }
}

/** One line about what Claude is doing. */
export function describe(block: any): string {
  if (block?.type === 'text') return String(block.text).trim().slice(0, 400)
  if (block?.type !== 'tool_use') return ''
  const file = basename(String(block.input?.file_path ?? '').replaceAll('\\', '/'))
  switch (block.name) {
    case 'Edit':
    case 'Write':
    case 'NotebookEdit':
      return `Editing ${file}`
    case 'Read':
      return `Reading ${file}`
    case 'Bash':
    case 'PowerShell':
      return block.input?.description ? String(block.input.description).slice(0, 200) : 'Running a command'
    case 'Grep':
    case 'Glob':
      return 'Searching the code'
    default:
      return ''
  }
}

/** Claude starts programs of its own; stopping it has to stop those too. */
function killTree(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null) return
  if (process.platform === 'win32') execFile('taskkill', ['/pid', String(child.pid), '/t', '/f'], () => {})
  else child.kill()
}
