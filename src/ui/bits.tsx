import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react'

/* ---------- where we are ---------- */

const onHash = (fn: () => void) => {
  window.addEventListener('hashchange', fn)
  return () => window.removeEventListener('hashchange', fn)
}
export const usePath = () => useSyncExternalStore(onHash, () => location.hash.slice(2)).split('/')
export const go = (path: string) => {
  location.hash = `/${path}`
}
/** Swap the current screen, so Back doesn't return to it. */
export const swap = (path: string) => location.replace(`#/${path}`)

/* ---------- time ---------- */

const DAY = 86_400_000

export function ago(t: number, now = Date.now()): string {
  const d = now - t
  if (d < 90_000) return 'just now'
  if (d < 3_600_000) return `${Math.round(d / 60_000)} minutes ago`
  if (d < DAY && new Date(t).getDate() === new Date(now).getDate()) {
    return `today at ${new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
  }
  const days = daysSince(t, now)
  if (days === 1) return 'yesterday'
  return `${span(days)} ago`
}

export function daysSince(t: number, now = Date.now()): number {
  const day = (x: number) => {
    const d = new Date(x)
    return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY)
  }
  return Math.max(0, day(now) - day(t))
}

export function span(days: number): string {
  const [n, unit] =
    days < 14 ? [days, 'day'] : days < 60 ? [Math.round(days / 7), 'week'] : days < 700 ? [Math.round(days / 30), 'month'] : [Math.round(days / 365), 'year']
  return `${n} ${unit}${n === 1 ? '' : 's'}`
}

export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/* ---------- toasts ---------- */

interface Toast {
  text: string
  undo?: () => void
}
let toast: Toast | null = null
let toastTimer = 0
const toastFns = new Set<() => void>()
const setToast = (t: Toast | null) => {
  toast = t
  for (const f of toastFns) f()
}
export function say(text: string, undo?: () => void) {
  setToast({ text, undo })
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => setToast(null), undo ? 6000 : 3500)
}
export function Toasts() {
  const t = useSyncExternalStore(
    (f) => {
      toastFns.add(f)
      return () => toastFns.delete(f)
    },
    () => toast,
  )
  return (
    <div className="toasts" role="status">
      {t && (
        <div className="toast">
          {t.text}
          {t.undo && (
            <button
              type="button"
              onClick={() => {
                t.undo?.()
                setToast(null)
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/* ---------- controls ---------- */

export function Switch({ on, set, label, id }: { on: boolean; set(v: boolean): void; label: string; id?: string }) {
  return (
    <button type="button" id={id} role="switch" aria-checked={on} aria-label={label} className="switch" onClick={() => set(!on)}>
      <i />
    </button>
  )
}

export function Pick<T extends string>(p: { value: T; set(v: T): void; options: Array<[T, string]>; label: string }) {
  return (
    <div className="pick" role="radiogroup" aria-label={p.label}>
      {p.options.map(([v, name]) => (
        <button type="button" key={v} role="radio" aria-checked={v === p.value} onClick={() => p.set(v)}>
          {name}
        </button>
      ))}
    </div>
  )
}

/** A text box that grows with its text. */
export function Grow(p: {
  value: string
  set(v: string): void
  label: string
  placeholder?: string
  enter?: () => void
  escape?: () => void
  blur?: () => void
  focus?: boolean
  className?: string
  id?: string
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  // biome-ignore lint: measured again whenever the text changes
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    // The border is not part of the scroll height.
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`
  }, [p.value])
  useEffect(() => {
    if (!p.focus || !ref.current) return
    ref.current.focus()
    ref.current.setSelectionRange(ref.current.value.length, ref.current.value.length)
  }, [p.focus])
  return (
    <textarea
      ref={ref}
      id={p.id}
      rows={1}
      className={p.className}
      value={p.value}
      aria-label={p.label}
      placeholder={p.placeholder}
      onChange={(e) => p.set(e.target.value)}
      onBlur={p.blur}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && p.enter) {
          e.preventDefault()
          p.enter()
        }
        if (e.key === 'Escape' && p.escape) p.escape()
      }}
    />
  )
}

/** Asks twice instead of opening a dialog. */
export function Sure({ children, sure, act, className }: { children: ReactNode; sure: string; act(): void; className?: string }) {
  const [asked, setAsked] = useState(false)
  useEffect(() => {
    if (!asked) return
    const t = setTimeout(() => setAsked(false), 4000)
    return () => clearTimeout(t)
  }, [asked])
  return (
    <button type="button" className={`${className ?? 'quiet'} ${asked ? 'danger' : ''}`} onClick={() => (asked ? act() : setAsked(true))}>
      {asked ? sure : children}
    </button>
  )
}

/** Just enough formatting for Claude's answers: lists, headings, bold and code. Never HTML. */
export function Prose({ text }: { text: string }) {
  const out: ReactNode[] = []
  let items: ReactNode[] = []
  let code: string[] | null = null
  const flush = () => {
    if (items.length) out.push(<ul key={out.length}>{items}</ul>)
    items = []
  }
  for (const line of text.split('\n')) {
    if (line.trimStart().startsWith('```')) {
      flush()
      if (code) {
        out.push(<pre key={out.length}>{code.join('\n')}</pre>)
        code = null
      } else code = []
      continue
    }
    if (code) {
      code.push(line)
      continue
    }
    const item = /^\s*(?:[-*]|\d+[.)])\s+(.*)/.exec(line)
    const head = /^#{1,6}\s+(.*)/.exec(line)
    if (item) items.push(<li key={items.length}>{inline(item[1])}</li>)
    else {
      flush()
      if (head) out.push(<h4 key={out.length}>{inline(head[1])}</h4>)
      else if (line.trim()) out.push(<p key={out.length}>{inline(line)}</p>)
    }
  }
  flush()
  if (code) out.push(<pre key={out.length}>{(code as string[]).join('\n')}</pre>)
  return <div className="prose">{out}</div>
}

function inline(s: string): ReactNode[] {
  return s.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/).map((part, i) => {
    if (part.startsWith('**') && part.length > 4) return <strong key={i}>{part.slice(2, -2)}</strong>
    if (part.startsWith('`') && part.length > 2) return <code key={i}>{part.slice(1, -1)}</code>
    const link = /^\[([^\]]+)\]\(/.exec(part)
    return link ? link[1] : part
  })
}

const PATHS = {
  back: 'M15 5l-7 7 7 7',
  plus: 'M12 5v14M5 12h14',
  gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 4.5v5M6 14.5v5',
  phone: 'M8 3h8a1 1 0 011 1v16a1 1 0 01-1 1H8a1 1 0 01-1-1V4a1 1 0 011-1zM11 18h2',
  rules: 'M5 6h14M5 12h14M5 18h9',
  send: 'M5 12h13M13 6l6 6-6 6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  close: 'M6 6l12 12M18 6L6 18',
}
export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg viewBox="0 0 24 24" className="icon" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  )
}
