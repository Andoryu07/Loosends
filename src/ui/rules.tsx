import { useState } from 'react'
import { type Rule, type RuleGroup, rules, settings } from '../core/model'
import { seededBody } from '../core/rules'
import { newId } from '../core/store'
import { go, Grow, say, Switch } from './bits'
import { useHost } from './host'
import { Back } from './project'

const GROUPS: Array<[RuleGroup, string, string]> = [
  ['intro', 'Opening', 'The first thing Claude reads.'],
  ['work', 'Working', 'How Claude should go about it.'],
  ['git', 'Git', 'Branches, commits and pushing.'],
  ['release', 'Releases', 'What happens after the changes.'],
  ['report', 'Closing', 'What you get back.'],
]

export function RulesPage() {
  const h = useHost()
  const all = rules(h.store)
  const { email } = settings(h.store)
  return (
    <main className="paper">
      <header className="title">
        <Back />
        <h2>Rules</h2>
      </header>
      <p className="where">Added to every message, so you never type them again. Each project can switch them on or off when you send.</p>
      {!email && (
        <p className="notice">
          The commit email rule is waiting for your email.
          <button type="button" className="link" onClick={() => go('settings')}>
            Add it in Settings
          </button>
        </p>
      )}
      {GROUPS.map(([g, name, about]) => (
        <section key={g} className="rules">
          <h3>{name}</h3>
          <p className="hint">{about}</p>
          <ul>
            {all
              .filter((r) => r.group === g)
              .map((r) => (
                <RuleRow key={r.id} r={r} />
              ))}
          </ul>
          <button
            type="button"
            className="quiet"
            onClick={() => h.write('rule', newId(), { name: 'New rule', body: '', group: g, on: true, order: Date.now() })}
          >
            Add a rule
          </button>
        </section>
      ))}
      <p className="hint">
        In a rule, {'{project}'}, {'{notes}'}, {'{email}'} and {'{repo}'} are filled in for you.
      </p>
    </main>
  )
}

function RuleRow({ r }: { r: Rule }) {
  const h = useHost()
  const [open, setOpen] = useState(!r.body)
  const original = seededBody(r.id)
  const set = (f: Partial<Rule>) => h.write('rule', r.id, f as Record<string, unknown>)
  return (
    <li>
      <div className="rule-head">
        <button type="button" className="text" aria-expanded={open} onClick={() => setOpen(!open)}>
          <b>{r.name}</b>
          {!open && <span>{r.body}</span>}
        </button>
        <Switch label={`Use ${r.name} by default`} on={r.on} set={(on) => set({ on })} />
      </div>
      {open && (
        <div className="edit">
          <label>
            Name
            <input value={r.name} onChange={(e) => set({ name: e.target.value })} />
          </label>
          <label>
            What Claude is told
            <Grow label="What Claude is told" value={r.body} set={(body) => set({ body })} />
          </label>
          <div className="buttons">
            <button type="button" className="second" onClick={() => setOpen(false)}>
              Close
            </button>
            {original && original !== r.body && (
              <button type="button" className="quiet" onClick={() => set({ body: original })}>
                Restore the original
              </button>
            )}
            <button
              type="button"
              className="quiet"
              onClick={() => {
                h.write('rule', r.id, { deleted: true })
                say('Rule deleted', () => h.write('rule', r.id, { deleted: false }))
              }}
            >
              Delete
            </button>
          </div>
        </div>
      )}
    </li>
  )
}
