import { useState } from 'react'
import { projects } from '../core/model'
import { addProject, suggestions } from './actions'
import { ago, count, go, swap } from './bits'
import { cordStyle, THREADS } from './cord'
import { useHost } from './host'
import { Back } from './project'

export function AddProjects() {
  const h = useHost()
  const existing = projects(h.store)
  const found = suggestions(h.sessions, existing)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [name, setName] = useState('')
  const [folder, setFolder] = useState('')

  const addPicked = () => {
    const list = found.filter((f) => picked.has(f.key))
    list.forEach(({ latest: s }, i) => {
      addProject(h, { name: s.name, folder: s.folder, repo: s.repo, sessionId: s.id }, (existing.length + i) % THREADS.length)
    })
    swap('')
  }

  return (
    <main className="paper" style={cordStyle(existing.length)}>
      <header className="title">
        <Back />
        <h2>Add projects</h2>
      </header>
      {found.length > 0 ? (
        <section>
          <h3>
            Found in your Claude sessions
            <button type="button" className="link" onClick={() => setPicked(picked.size === found.length ? new Set() : new Set(found.map((f) => f.key)))}>
              {picked.size === found.length ? 'Pick none' : 'Pick all'}
            </button>
          </h3>
          <ul className="checks">
            {found.map(({ latest: s, all, key }) => (
              <li key={key}>
                <label>
                  <input
                    type="checkbox"
                    checked={picked.has(key)}
                    onChange={() => {
                      const next = new Set(picked)
                      if (!next.delete(key)) next.add(key)
                      setPicked(next)
                    }}
                  />
                  <span>
                    {s.name}
                    <small>
                      {s.title !== s.name && `${s.title}, `}
                      {ago(s.lastActive)}
                      {all.length > 1 && `, ${count(all.length, 'session')}`}
                    </small>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <button type="button" className="primary" disabled={!picked.size} onClick={addPicked}>
            {picked.size ? `Add ${count(picked.size, 'project')}` : 'Add projects'}
          </button>
        </section>
      ) : (
        <p className="hint">
          {h.phone && h.phone.status === 'none'
            ? 'Connect to your PC in Settings to see your Claude sessions here.'
            : 'Every Claude session on this PC already belongs to a project.'}
        </p>
      )}
      <section>
        <h3>Or add one yourself</h3>
        <form
          className="edit"
          onSubmit={(e) => {
            e.preventDefault()
            if (!name.trim()) return
            swap(`p/${addProject(h, { name, folder }, existing.length % THREADS.length)}`)
          }}
        >
          <label>
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          {h.desktop && (
            <label>
              Folder
              <span className="with-button">
                <input value={folder} onChange={(e) => setFolder(e.target.value)} spellCheck={false} />
                <button
                  type="button"
                  className="second"
                  onClick={async () => {
                    const f = await h.desktop?.pickFolder()
                    if (!f) return
                    setFolder(f)
                    if (!name) setName(f.split(/[\\/]/).filter(Boolean).pop() ?? '')
                  }}
                >
                  Browse
                </button>
              </span>
            </label>
          )}
          <div className="buttons">
            <button type="submit" className="second" disabled={!name.trim()}>
              Add project
            </button>
            <button type="button" className="quiet" onClick={() => go('')}>
              Cancel
            </button>
          </div>
        </form>
      </section>
    </main>
  )
}
