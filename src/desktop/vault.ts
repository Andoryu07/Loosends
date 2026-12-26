/** Keeps things on disk. A crash or power cut never leaves a half-written file behind. */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export function load<T>(file: string): T | null {
  for (const f of [file, `${file}.old`]) {
    if (!existsSync(f)) continue
    try {
      return JSON.parse(readFileSync(f, 'utf8')) as T
    } catch {
      // Damaged. Fall back to the copy before it.
    }
  }
  return null
}

export function save(file: string, data: unknown) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(`${file}.new`, JSON.stringify(data), { flush: true })
  if (existsSync(file)) renameSync(file, `${file}.old`)
  renameSync(`${file}.new`, file)
}

/** Save soon, but not on every keystroke. */
export function saver(file: string, data: () => unknown, wait = 400) {
  let timer: NodeJS.Timeout | undefined
  const now = () => {
    clearTimeout(timer)
    timer = undefined
    save(file, data())
  }
  return {
    soon() {
      timer ??= setTimeout(now, wait)
    },
    flush() {
      if (timer) now()
    },
  }
}
