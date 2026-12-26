import { useEffect, useMemo, useState } from 'react'
import { isActive, lastTouched, type NoteType, notes, projects, sends, type Project } from '../core/model'
import { addNote } from './actions'
import { count, daysSince, go, Grow, Icon, Pick, say, span, usePath } from './bits'
import { Cord, cordStyle } from './cord'
import { useHost } from './host'

export const TYPES: Array<[NoteType, string]> = [
  ['fix', 'Fix'],
  ['improve', 'Improve'],
  ['idea', 'Idea'],
]

type Order = 'recent' | 'open' | 'quiet'

export function Board() {
  const h = useHost()
  const [, current] = usePath()
  const [order, setOrder] = useState<Order>(() => (localStorage.getItem('order') as Order) || 'recent')
  const allNotes = notes(h.store)
  const allSends = sends(h.store)
  const list = projects(h.store)
  const loose = allNotes.filter((n) => n.status === 'open' && !list.some((p) => p.id === n.projectId)).length

  const rows = list
    .filter((p) => !p.archived)
    .map((p) => {
      const open = allNotes.filter((n) => n.projectId === p.id && n.status === 'open').length
      return { p, open, at: lastTouched(p, allNotes, h.sessions), working: allSends.some((s) => s.projectId === p.id && isActive(s)) }
    })
    .sort((a, b) => (order === 'open' ? b.open - a.open || b.at - a.at : order === 'quiet' ? a.at - b.at : b.at - a.at))

  return (
    <nav className="board" aria-label="Projects">
      <header>
        <h1>Loosends</h1>
        <div className="tools">
          <button type="button" className="tool" onClick={() => go('add')} aria-label="Add projects" title="Add projects">
            <Icon name="plus" />
          </button>
          <button type="button" className="tool" onClick={() => go('rules')} aria-label="Rules" title="Rules">
            <Icon name="rules" />
          </button>
          {h.desktop && (
            <button type="button" className="tool" onClick={() => go('phone')} aria-label="Phones" title="Phones">
              <Icon name="phone" />
            </button>
          )}
          <button type="button" className="tool" onClick={() => go('settings')} aria-label="Settings" title="Settings">
            <Icon name="gear" />
          </button>
        </div>
      </header>
      {h.phone && <LinkLine />}
      <Capture projects={list.filter((p) => !p.archived)} />
      <div className="rows">
        {loose > 0 && (
          <button type="button" className={`loose ${current === 'unsorted' ? 'here' : ''}`} onClick={() => go('p/unsorted')}>
            <b>Unsorted</b>
            <span>{count(loose, 'note')} without a project</span>
          </button>
        )}
        {rows.length > 1 && (
          <label className="order">
            Sort by
            <select
              value={order}
              onChange={(e) => {
                setOrder(e.target.value as Order)
                localStorage.setItem('order', e.target.value)
              }}
            >
              <option value="recent">latest activity</option>
              <option value="open">most open notes</option>
              <option value="quiet">longest quiet</option>
            </select>
          </label>
        )}
        {rows.map(({ p, open, at, working }) => (
          <Row key={p.id} p={p} open={open} days={daysSince(at)} working={working} here={current === p.id} />
        ))}
        {!rows.length && (
          <div className="empty">
            <p>No projects yet. Loosends can fill this in from your Claude sessions.</p>
            <button type="button" className="primary" onClick={() => go('add')}>
              Add projects
            </button>
          </div>
        )}
      </div>
    </nav>
  )
}

function Row({ p, open, days, working, here }: { p: Project; open: number; days: number; working: boolean; here: boolean }) {
  const quiet = working ? 'Claude is on it' : days === 0 ? 'active today' : days === 1 ? 'active yesterday' : `quiet for ${span(days)}`
  return (
    <button type="button" className={`row ${here ? 'here' : ''}`} style={cordStyle(p.color)} onClick={() => go(`p/${p.id}`)} aria-current={here || undefined}>
      <span className="name">{p.name}</span>
      <span className="state">
        {open > 0 && <b>{open} open</b>} {quiet}
      </span>
      <Cord open={open} days={days} moving={working} selected={here} />
    </button>
  )
}

function LinkLine() {
  const { phone } = useHost()
  if (!phone) return null
  const text = {
    none: 'Not connected to a PC yet',
    syncing: `Connecting to ${phone.pc}`,
    ok: `Connected to ${phone.pc}`,
    offline: `${phone.pc} is out of reach. Notes are kept here until it's back.`,
    refused: `${phone.pc} no longer knows this phone`,
  }[phone.status]
  return (
    <button type="button" className={`linkline ${phone.status}`} onClick={() => go('settings')}>
      <i /> {text}
    </button>
  )
}

/** Write it down first, decide where it goes second. */
export function Capture({ projects: list, onSaved, focus }: { projects: Project[]; onSaved?: () => void; focus?: boolean }) {
  const h = useHost()
  const [, here] = usePath()
  const [text, setText] = useState('')
  const [type, setType] = useState<NoteType>('fix')
  const [chosen, setChosen] = useState<string | null>(null)
  const inView = useMemo(() => list.find((p) => p.id === here)?.id, [list, here])
  const target = chosen ?? inView ?? ''
  const shared = h.phone?.incoming.text
  useEffect(() => {
    if (!shared) return
    setText((t) => (t ? `${t}\n${shared}` : shared))
    h.phone?.taken()
  }, [shared, h])
  const save = () => {
    if (!text.trim()) return
    addNote(h, text, type, target)
    say(target ? `Added to ${list.find((p) => p.id === target)?.name}` : 'Added to Unsorted')
    setText('')
    setChosen(null)
    onSaved?.()
  }
  return (
    <form
      className="capture"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <Grow id="capture" label="New note" placeholder="What did you notice?" value={text} set={setText} enter={save} focus={focus} />
      {(text || focus) && (
        <div className="capture-more">
          <Pick<NoteType> label="Type" value={type} set={setType} options={TYPES} />
          <select aria-label="Project" value={target} onChange={(e) => setChosen(e.target.value)}>
            <option value="">Sort later</option>
            {[...list]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
          <button type="submit" className="primary">
            Add note
          </button>
        </div>
      )}
    </form>
  )
}
