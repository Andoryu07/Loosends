import { useMemo, useState } from 'react'
import { compose, missing, ruleIsOn } from '../core/compose'
import { type Mode, notes, projects, rules, settings, smallBatch } from '../core/model'
import { newId } from '../core/store'
import { linked, sessionsFor } from './actions'
import { ago, go, Grow, Icon, say, swap, Switch } from './bits'
import { TYPES } from './board'
import { cordStyle } from './cord'
import { useHost } from './host'
import { Back } from './project'

const MODES: Array<[Mode, string, string]> = [
  ['auto', 'Decide by itself', 'Runs what it considers safe and skips the rest.'],
  ['acceptEdits', 'Edit files and use git', "Can change code and commit, but can't run other commands."],
  ['plan', 'Only make a plan', 'Changes nothing and writes down what it would do.'],
]

export function Composer({ id }: { id: string }) {
  const h = useHost()
  const p = projects(h.store).find((x) => x.id === id)
  const open = notes(h.store)
    .filter((n) => n.projectId === id && n.status === 'open')
    .sort((a, b) => a.createdAt - b.createdAt)
  const [picked, setPicked] = useState<Set<string>>(() => new Set((open.length > 3 ? smallBatch(open) : open).map((n) => n.id)))
  const [edited, setEdited] = useState<string | null>(null)
  const [showMessage, setShowMessage] = useState(false)

  const allRules = rules(h.store)
  const prefs = settings(h.store)
  const chosen = open.filter((n) => picked.has(n.id))
  const written = useMemo(() => (p ? compose(p, chosen, allRules, prefs) : ''), [p, chosen, allRules, prefs])
  if (!p) return <main className="paper"><Back /></main>

  const message = edited ?? written
  const session = linked(p, h.sessions)
  const { mine, others } = sessionsFor(p, h.sessions)
  const setProject = (f: Record<string, unknown>) => h.write('project', id, f)
  const toggle = (n: string) => {
    const next = new Set(picked)
    if (!next.delete(n)) next.add(n)
    setPicked(next)
  }

  const record = (status: 'queued' | 'handed') => {
    const sendId = newId()
    h.write('send', sendId, {
      projectId: id,
      noteIds: chosen.map((n) => n.id),
      prompt: message,
      sessionId: session?.id ?? p.sessionId,
      sessionTitle: session?.title ?? '',
      copy: false,
      mode: p.mode,
      status,
      createdAt: Date.now(),
      endedAt: status === 'handed' ? Date.now() : 0,
      from: h.phone ? 'your phone' : 'PC',
    })
    for (const n of chosen) h.write('note', n.id, { status: 'sent', sendId })
    swap(`p/${id}`)
  }

  const noFolder = !session && !p.sessionId && !p.folder
  const nothing = !chosen.length || !message.trim()

  return (
    <main className="paper composer" style={cordStyle(p.color)}>
      <header className="title">
        <Back to={`p/${id}`} />
        <h2>Send to Claude</h2>
      </header>
      <p className="where">{p.name}</p>

      <div className="columns">
        <div className="choices">
          <section>
            <h3>
              Notes
              {open.length > 3 && (
                <button type="button" className="link" onClick={() => setPicked(new Set((chosen.length === open.length ? smallBatch(open) : open).map((n) => n.id)))}>
                  {chosen.length === open.length ? 'Just 3' : `All ${open.length}`}
                </button>
              )}
            </h3>
            {open.length > 3 && chosen.length <= 3 && <p className="hint">Three to start with, broken things first. Change them as you like.</p>}
            <ul className="checks">
              {open.map((n) => (
                <li key={n.id}>
                  <label>
                    <input type="checkbox" checked={picked.has(n.id)} onChange={() => toggle(n.id)} />
                    <span>{n.text}</span>
                    <em>{TYPES.find(([t]) => t === n.type)?.[1]}</em>
                  </label>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h3>Where it goes</h3>
            <select aria-label="Claude session" value={session?.id ?? ''} onChange={(e) => setProject({ sessionId: e.target.value })}>
              {mine.concat(others).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} ({mine.includes(s) ? ago(s.lastActive) : s.name})
                </option>
              ))}
              <option value="">Start a new session</option>
            </select>
            {session?.live && (
              <p className="hint">This session is open in Claude. A message sent in the background waits until it's closed{h.desktop ? ', or you can copy it over yourself' : ''}.</p>
            )}
            {noFolder && <p className="error">Pick a folder for this project first, under Edit.</p>}
            <h4>What Claude may do</h4>
            <div className="modes" role="radiogroup" aria-label="What Claude may do">
              {MODES.map(([m, name, about]) => (
                <label key={m}>
                  <input type="radio" name="mode" checked={p.mode === m} onChange={() => setProject({ mode: m })} />
                  <span>
                    {name}
                    <small>{about}</small>
                  </span>
                </label>
              ))}
            </div>
          </section>

          <section>
            <h3>
              Rules
              <button type="button" className="link" onClick={() => go('rules')}>
                Edit rules
              </button>
            </h3>
            <ul className="toggles">
              {allRules.map((r) => {
                const lacks = missing(r, p, prefs)
                const on = ruleIsOn(r, p)
                return (
                  <li key={r.id}>
                    <span>
                      {r.name}
                      {on && lacks && (
                        <small>
                          {lacks === 'email' ? 'Left out until you add an email in Settings' : 'Left out until the project has a repository'}
                        </small>
                      )}
                    </span>
                    <Switch label={r.name} on={on} set={(v) => setProject({ rules: { ...p.rules, [r.id]: v } })} />
                  </li>
                )
              })}
            </ul>
            <p className="hint">Switches here are remembered for {p.name}.</p>
          </section>
        </div>

        <section className={`message ${showMessage ? 'shown' : ''}`}>
          <h3>
            Message
            {edited !== null && (
              <button type="button" className="link" onClick={() => setEdited(null)}>
                Undo my edits
              </button>
            )}
            <button type="button" className="link only-narrow" aria-expanded={showMessage} onClick={() => setShowMessage(!showMessage)}>
              {showMessage ? 'Hide' : 'Read and edit'}
            </button>
          </h3>
          <Grow label="Message to Claude" value={message} set={setEdited} />
          {edited !== null && <p className="hint">You've edited this by hand, so changes to notes and rules no longer show up in it.</p>}
        </section>
      </div>

      <footer className="send-foot">
        <button type="button" className="primary big" disabled={nothing || noFolder} onClick={() => record('queued')}>
          {chosen.length === 1 ? 'Send 1 note' : `Send ${chosen.length} notes`} <Icon name="send" />
        </button>
        {h.desktop && (
          <button
            type="button"
            className="second"
            disabled={nothing}
            onClick={() => {
              h.desktop?.handOff(message, session ?? null, p.folder)
              record('handed')
              say(session ? 'Copied. Paste it into the session.' : 'Opened in Claude, ready to send.')
            }}
          >
            {session ? 'Copy and open the session' : 'Open in Claude'}
          </button>
        )}
      </footer>
    </main>
  )
}
