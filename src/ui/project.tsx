import { useRef, useState } from 'react'
import { isActive, lastTouched, type Note, type NoteType, notes, type Project, projects, type Send, sends } from '../core/model'
import { addNote, deleteNote, deleteProject, finishNote, linked, reopenNote, sessionsFor } from './actions'
import { ago, count, daysSince, go, Grow, Icon, Pick, Prose, say, span, Sure } from './bits'
import { TYPES } from './board'
import { cordStyle, Fray, THREADS, Tied } from './cord'
import { useHost } from './host'

export function Back({ to = '' }: { to?: string }) {
  return (
    <button type="button" className="back" onClick={() => go(to)} aria-label="Back">
      <Icon name="back" />
    </button>
  )
}

export function ProjectPage({ id }: { id: string }) {
  const h = useHost()
  const [editing, setEditing] = useState(false)
  const p = projects(h.store).find((x) => x.id === id)
  if (!p) {
    return (
      <main className="paper">
        <Back />
        <p className="hint">This project was removed.</p>
      </main>
    )
  }
  const all = notes(h.store)
  const mine = all.filter((n) => n.projectId === id)
  const open = mine.filter((n) => n.status === 'open').sort((a, b) => a.createdAt - b.createdAt)
  const done = mine.filter((n) => n.status === 'done').sort((a, b) => b.doneAt - a.doneAt)
  const history = sends(h.store).filter((s) => s.projectId === id)
  const session = linked(p, h.sessions)
  const days = daysSince(lastTouched(p, all, h.sessions))
  // The latest message always shows; older ones only while they still need something.
  const current = history.filter((s, i) => i === 0 || isActive(s) || mine.some((n) => n.sendId === s.id && n.status === 'sent'))
  const older = history.filter((s) => !current.includes(s))

  return (
    <main className="paper" style={cordStyle(p.color)}>
      <header className="title">
        <Back />
        <h2>{p.name}</h2>
        <button type="button" className="quiet" aria-expanded={editing} onClick={() => setEditing(!editing)}>
          {editing ? 'Close' : 'Edit'}
        </button>
      </header>
      <p className="where">
        {days > 1 ? `Quiet for ${span(days)}` : days ? 'Active yesterday' : 'Active today'}
        {p.repo && (
          <button type="button" className="link" onClick={() => h.openUrl(p.repo)}>
            {p.repo.replace(/^https:\/\/(github\.com\/)?/, '')}
          </button>
        )}
        {session && h.desktop && (
          <button type="button" className="link" onClick={() => h.desktop?.openSession(session)}>
            Open in Claude
          </button>
        )}
      </p>

      {editing && <Edit p={p} />}

      {session && (session.recap || session.needs) && (
        <section className="left-off">
          <h3>Where you left off</h3>
          {session.recap && <p>{session.recap}</p>}
          {session.needs && (
            <p>
              <b>Waiting for you:</b> {session.needs}
            </p>
          )}
        </section>
      )}

      <Notes open={open} projectId={id} />

      {open.length > 0 && (
        <div className="send-bar">
          <button type="button" className="primary big" onClick={() => go(`p/${id}/send`)}>
            Send to Claude <Icon name="send" />
          </button>
          {open.length > 3 && <span>You don't have to send all {open.length}. Start with a few.</span>}
        </div>
      )}

      {current.map((s) => (
        <Sent key={s.id} s={s} all={mine} />
      ))}

      {done.length > 0 && (
        <details className="done">
          <summary>{count(done.length, 'note')} done</summary>
          <ul>
            {done.map((n) => (
              <li key={n.id}>
                <Tied />
                <span>{n.text}</span>
                <button type="button" className="quiet" onClick={() => reopenNote(h, n)}>
                  Reopen
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {older.length > 0 && (
        <details className="done">
          <summary>{count(older.length, 'earlier message')}</summary>
          {older.map((s) => (
            <Sent key={s.id} s={s} all={mine} />
          ))}
        </details>
      )}
    </main>
  )
}

export function Unsorted() {
  const h = useHost()
  const list = projects(h.store)
  const open = notes(h.store)
    .filter((n) => n.status === 'open' && !list.some((p) => p.id === n.projectId))
    .sort((a, b) => a.createdAt - b.createdAt)
  return (
    <main className="paper" style={cordStyle(4)}>
      <header className="title">
        <Back />
        <h2>Unsorted</h2>
      </header>
      <p className="where">Notes you wrote down without picking a project.</p>
      <Notes open={open} projectId="" />
    </main>
  )
}

function Notes({ open, projectId }: { open: Note[]; projectId: string }) {
  const h = useHost()
  const ref = useRef<HTMLUListElement>(null)
  const [text, setText] = useState('')
  const [type, setType] = useState<NoteType>('fix')
  const add = () => {
    addNote(h, text, type, projectId)
    setText('')
  }
  return (
    <section className="notes">
      <div className="lines">
        <ul ref={ref}>
          {open.map((n) => (
            <NoteRow key={n.id} n={n} />
          ))}
        </ul>
        {/* After the list, because it measures the list as soon as both are there. */}
        <Fray list={ref} ids={open.map((n) => n.id)} />
      </div>
      <form
        className="add"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <Grow label="Add a note" placeholder={open.length ? 'Add another note' : 'What should change?'} value={text} set={setText} enter={add} />
        <Pick<NoteType> label="Type" value={type} set={setType} options={TYPES} />
        <button type="submit" className="second" disabled={!text.trim()}>
          Add
        </button>
      </form>
    </section>
  )
}

function NoteRow({ n }: { n: Note }) {
  const h = useHost()
  const [draft, setDraft] = useState<string | null>(null)
  const list = projects(h.store).filter((p) => !p.archived)
  const save = () => {
    if (draft?.trim() && draft.trim() !== n.text) h.write('note', n.id, { text: draft.trim() })
    setDraft(null)
  }
  const next = TYPES[(TYPES.findIndex(([t]) => t === n.type) + 1) % TYPES.length]
  return (
    <li data-strand className={draft === null ? '' : 'editing'}>
      <button type="button" className="loop" aria-label={`Mark as done: ${n.text}`} title="Mark as done" onClick={() => finishNote(h, n)} />
      <div className="body">
        {draft === null ? (
          <button type="button" className="text" onClick={() => setDraft(n.text)} title="Edit">
            {n.text}
          </button>
        ) : (
          <>
            <Grow label="Edit note" value={draft} set={setDraft} enter={save} escape={() => setDraft(null)} focus />
            <div className="note-tools">
              <button type="button" className="second" onClick={save}>
                Save
              </button>
              <button type="button" className="quiet" onClick={() => setDraft(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="quiet"
                onClick={() => {
                  setDraft(null)
                  deleteNote(h, n)
                }}
              >
                Delete
              </button>
            </div>
          </>
        )}
        {(draft !== null || !list.some((p) => p.id === n.projectId)) && (
          <label className="move">
            Project
            <select
              value={list.some((p) => p.id === n.projectId) ? n.projectId : ''}
              onChange={(e) => {
                const to = e.target.value
                h.write('note', n.id, { projectId: to })
                say(to ? `Moved to ${list.find((p) => p.id === to)?.name}` : 'Moved to Unsorted', () =>
                  h.write('note', n.id, { projectId: n.projectId }),
                )
              }}
            >
              <option value="">Unsorted</option>
              {list.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <button
        type="button"
        className={`type ${n.type}`}
        title={`Change to ${next[1]}`}
        aria-label={`Type: ${n.type}. Change to ${next[1]}`}
        onClick={() => h.write('note', n.id, { type: next[0] })}
      >
        {TYPES.find(([t]) => t === n.type)?.[1]}
      </button>
    </li>
  )
}

function Sent({ s, all }: { s: Send; all: Note[] }) {
  const h = useHost()
  const [showPrompt, setShowPrompt] = useState(false)
  const mine = s.noteIds.map((id) => all.find((n) => n.id === id)).filter((n) => n !== undefined)
  const waiting = mine.filter((n) => n.sendId === s.id && n.status === 'sent')
  const session = h.sessions.find((x) => x.id === s.sessionId)
  const what = s.noteIds.length ? count(s.noteIds.length, 'note') : 'Message'
  const head: Record<Send['status'], string> = {
    queued: h.phone ? `${what} ready to send` : `${what} on the way`,
    waiting: `${what} waiting to go out`,
    running: `Claude is working on ${what.toLowerCase()}`,
    finished: `Claude finished ${what.toLowerCase()}`,
    failed: `${what} didn't get through`,
    cancelled: `${what} stopped`,
    handed: `${what} handed to Claude`,
  }
  const blocked = s.status === 'waiting' && !!s.sessionId && !s.copy && /open in Claude|in this session/.test(s.progress)

  return (
    <section className={`sent ${s.status}`}>
      <h3>{head[s.status]}</h3>
      <p className="hint">
        {s.sessionTitle ? `${s.sessionTitle}, ` : 'New session, '}
        {ago(s.createdAt)}
        {s.from && h.desktop && !s.from.startsWith('PC') ? `, from ${s.from}` : ''}
      </p>
      {s.status === 'queued' && h.phone && <p>It goes out as soon as your PC is reachable.</p>}
      {(s.status === 'waiting' || s.status === 'running') && s.progress && <p className="progress">{s.progress}</p>}
      {blocked && (
        <div className="blocked">
          <p>Loosends sends it as soon as the session is closed. If you don't want to wait:</p>
          <div className="buttons">
            {h.desktop && session && (
              <button
                type="button"
                className="second"
                onClick={() => {
                  h.desktop?.handOff(s.prompt, session, session.folder)
                  h.write('send', s.id, { status: 'handed', endedAt: Date.now(), progress: '' })
                  say('Copied. Paste it into the session.')
                }}
              >
                Copy and open the session
              </button>
            )}
            <button type="button" className="second" onClick={() => h.write('send', s.id, { copy: true, status: 'queued', progress: '' })}>
              Continue in a copy of it
            </button>
          </div>
        </div>
      )}
      {s.status === 'failed' && <p className="error">{s.error}</p>}
      {s.status === 'finished' && <Prose text={s.result} />}

      {waiting.length > 0 && (s.status === 'finished' || s.status === 'handed') && (
        <div className="review">
          <p>
            <b>{s.status === 'finished' ? 'Is it fixed?' : 'How did it go?'}</b>
          </p>
          <ul>
            {waiting.map((n) => (
              <li key={n.id}>
                <span>{n.text}</span>
                <button type="button" className="second" onClick={() => finishNote(h, n)}>
                  Done
                </button>
                <button type="button" className="quiet" onClick={() => reopenNote(h, n)}>
                  Not yet
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="buttons">
        {isActive(s) && (
          <Sure
            sure={s.status === 'running' ? 'Stop Claude?' : 'Take it back?'}
            act={() => {
              h.write('send', s.id, { status: 'cancelled', endedAt: Date.now(), progress: '' })
              if (s.status !== 'running') for (const n of waiting) reopenNote(h, n)
            }}
          >
            {s.status === 'running' ? 'Stop' : "Don't send"}
          </Sure>
        )}
        {h.desktop && session && s.status === 'finished' && (
          <button type="button" className="quiet" onClick={() => h.desktop?.openSession(session)}>
            Open the session
          </button>
        )}
        {s.prompt && (
          <button type="button" className="quiet" aria-expanded={showPrompt} onClick={() => setShowPrompt(!showPrompt)}>
            {showPrompt ? 'Hide the message' : 'Show the message'}
          </button>
        )}
      </div>
      {showPrompt && <pre className="prompt">{s.prompt}</pre>}
    </section>
  )
}

function Edit({ p }: { p: Project }) {
  const h = useHost()
  const set = (f: Partial<Project>) => h.write('project', p.id, f as Record<string, unknown>)
  const { mine, others } = sessionsFor(p, h.sessions)
  return (
    <section className="edit">
      <label>
        Name
        <input value={p.name} onChange={(e) => set({ name: e.target.value })} />
      </label>
      <fieldset>
        <legend>Thread</legend>
        <div className="threads">
          {THREADS.map(([mat, , name], i) => (
            <button key={name} type="button" aria-label={name} title={name} aria-pressed={i === p.color} style={{ background: mat }} onClick={() => set({ color: i })} />
          ))}
        </div>
      </fieldset>
      <label>
        Claude session
        <select value={mine.concat(others).some((s) => s.id === p.sessionId) ? p.sessionId : ''} onChange={(e) => set({ sessionId: e.target.value })}>
          <option value="">Start a new one with the next message</option>
          {mine.length > 0 && (
            <optgroup label="In this project">
              {mine.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} ({ago(s.lastActive)})
                </option>
              ))}
            </optgroup>
          )}
          {others.length > 0 && (
            <optgroup label="Other sessions">
              {others.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} ({s.name})
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>
      <label>
        Folder
        <span className="with-button">
          <input value={p.folder} onChange={(e) => set({ folder: e.target.value })} spellCheck={false} />
          {h.desktop && (
            <button
              type="button"
              className="second"
              onClick={async () => {
                const folder = await h.desktop?.pickFolder()
                if (folder) set({ folder })
              }}
            >
              Browse
            </button>
          )}
        </span>
      </label>
      <label>
        Repository
        <input value={p.repo} placeholder="https://github.com/you/project" onChange={(e) => set({ repo: e.target.value.trim() })} spellCheck={false} />
      </label>
      <div className="buttons">
        <button
          type="button"
          className="quiet"
          onClick={() => {
            set({ archived: true })
            say(`${p.name} archived. Find it in Settings.`, () => set({ archived: false }))
            go('')
          }}
        >
          Archive
        </button>
        <Sure
          sure="Remove the project and its notes?"
          act={() => {
            deleteProject(h, p)
            go('')
          }}
        >
          Remove
        </Sure>
      </div>
      <p className="hint">Removing a project here never touches its files or its Claude session.</p>
    </section>
  )
}
