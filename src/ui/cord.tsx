/** The threads. A project is a cord, and every open note is a strand that has come loose from it. */
import { type RefObject, useLayoutEffect, useRef, useState } from 'react'

/** Thread colors: on the green mat, and on paper in the light theme. */
export const THREADS: Array<[mat: string, paper: string, name: string]> = [
  ['#ff8a70', '#d94a2b', 'Coral'],
  ['#ffcb52', '#b97a00', 'Marigold'],
  ['#8fd0ff', '#1273bd', 'Sky'],
  ['#ffa8d0', '#c93b81', 'Pink'],
  ['#fff1d2', '#7b6a4b', 'Cotton'],
  ['#cbb2ff', '#7448cf', 'Lilac'],
  ['#ff6b74', '#c4233a', 'Red'],
  ['#c5ec6b', '#56800c', 'Lime'],
]
export const thread = (i: number) => THREADS[((Math.trunc(i) % THREADS.length) + THREADS.length) % THREADS.length]

export const cordStyle = (i: number) => ({ '--mat-thread': thread(i)[0], '--paper-thread': thread(i)[1] }) as React.CSSProperties

function useWidth(ref: RefObject<Element | null>) {
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el)
    setW(el.clientWidth)
    return () => ro.disconnect()
  }, [ref])
  return w
}

/** How far a cord hangs after so many quiet days: quickly at first, then slower. 0 to 1. */
export const slack = (days: number) => Math.min(1, Math.log2(1 + days) / Math.log2(1 + 90))

/** Small steady differences between strands, so they look like thread and not like a chart. */
const wobble = (i: number) => Math.sin(i * 12.9898 + 4.1) * 0.5 + Math.sin(i * 78.233) * 0.5

/** A project on the board. */
export function Cord({ open, days, moving, selected }: { open: number; days: number; moving: boolean; selected: boolean }) {
  const ref = useRef<SVGSVGElement>(null)
  const w = useWidth(ref)
  const top = 9
  const drop = slack(days) * 40
  const h = 50 + drop * 0.2
  const end = Math.max(60, w - 74)
  const cord = `M-6 ${top} C${end * 0.3} ${top + drop * 1.34} ${end * 0.7} ${top + drop * 1.34} ${end} ${top}`
  const n = Math.min(open, 9)
  const strands = Array.from({ length: n }, (_, i) => {
    const spread = n === 1 ? 0.35 : i / (n - 1)
    const y = selected ? 2 + spread * 26 : top - 5 + spread * 40
    const x = selected ? w + 4 : end + 56 - Math.abs(spread - 0.3) * 22 + wobble(i) * 8
    return `M${end} ${top} C${end + 20} ${top + (spread - 0.3) * 6} ${end + 26} ${y + wobble(i + 3) * 6} ${x} ${y}`
  })
  return (
    <svg ref={ref} className="cord" height={h} aria-hidden="true">
      {w > 0 && (
        <>
          {strands.map((d, i) => (
            <path key={i} d={d} className="strand" />
          ))}
          <path d={cord} className="ply-shadow" />
          <path d={cord} className="ply" />
          {/* Three rows of short dashes, each a little further along: together they read as plies. */}
          {[-2.4, 0, 2.4].map((dy, i) => (
            <g key={dy} transform={`translate(0 ${dy})`}>
              <path d={cord} className={`twist ${moving ? 'moving' : ''}`} style={{ '--at': `${i * -2.2}px` } as React.CSSProperties} />
            </g>
          ))}
          <Knot x={end} y={top} />
        </>
      )}
    </svg>
  )
}

function Knot({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`} className="knot">
      <ellipse rx="8" ry="9.5" className="knot-body" />
      <path d="M-5 -7 C4 -5 6 2 3 9 M4 -8 C-2 -3 -6 3 -5 7" className="knot-line" />
    </g>
  )
}

/**
 * The left edge of a project's notes. The cord comes down from the title and one strand
 * leaves it at every open note.
 */
export function Fray({ list, ids }: { list: RefObject<HTMLElement | null>; ids: string[] }) {
  const [ys, setYs] = useState<number[]>([])
  const key = ids.join()
  // biome-ignore lint: measured again when notes come and go
  useLayoutEffect(() => {
    const el = list.current
    if (!el) return
    const measure = () => setYs([...el.querySelectorAll<HTMLElement>('[data-strand]')].map((n) => n.offsetTop + 25))
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    measure()
    return () => ro.disconnect()
  }, [list, key])
  if (!ys.length) return null
  const n = ys.length
  const gap = Math.min(6, 26 / n)
  const height = ys[n - 1] + 12
  return (
    <svg className="fray" height={height} width="52" aria-hidden="true">
      {ys.map((y, i) => {
        // The first note takes the strand nearest to it, so strands never cross.
        const x = 4 + (n - 1 - i) * gap
        const r = Math.min(16, 40 - x)
        return (
          <path
            key={ids[i] ?? i}
            pathLength={1}
            style={{ animationDelay: `${Math.min(i, 8) * 35}ms` }}
            d={`M${x} -30 V${y - r} Q${x} ${y} ${x + r} ${y} H46`}
          />
        )
      })}
    </svg>
  )
}

/** A strand tied off. */
export function Tied() {
  return (
    <svg viewBox="0 0 28 24" className="tied" aria-hidden="true">
      <path d="M1 12 C8 12 9 5 14 5 C20 5 20 13 14 15 C8 17 7 9 13 9 C18 9 19 12 27 12" />
    </svg>
  )
}
