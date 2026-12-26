import { useEffect } from 'react'
import { projects } from '../core/model'
import { AddProjects } from './add'
import { Toasts, usePath } from './bits'
import { Board, Capture } from './board'
import { Composer } from './composer'
import { useHost } from './host'
import { ProjectPage, Unsorted } from './project'
import { RulesPage } from './rules'
import { PhonesPage, SettingsPage } from './settings'

export function App() {
  const [page, id, sub] = usePath()
  // biome-ignore lint: a new page starts at its top
  useEffect(() => {
    document.querySelector('.paper')?.scrollTo(0, 0)
  }, [page, id, sub])

  if (page === 'capture') return <CaptureWindow />
  return (
    <div className={`app ${page ? 'deep' : 'home'}`}>
      <Board />
      {page === 'p' && id === 'unsorted' ? (
        <Unsorted />
      ) : page === 'p' && sub === 'send' ? (
        <Composer key={id} id={id} />
      ) : page === 'p' ? (
        <ProjectPage key={id} id={id} />
      ) : page === 'add' ? (
        <AddProjects />
      ) : page === 'rules' ? (
        <RulesPage />
      ) : page === 'phone' ? (
        <PhonesPage />
      ) : page === 'settings' ? (
        <SettingsPage />
      ) : (
        <Welcome />
      )}
      <Toasts />
    </div>
  )
}

function Welcome() {
  const h = useHost()
  const any = projects(h.store).length > 0
  return (
    <main className="paper welcome">
      <h2>{any ? 'Pick a project' : 'Tie up your loose ends'}</h2>
      <p>
        {any
          ? 'Each cord is a project. Loose strands are open notes, and a cord hangs lower the longer nobody touched it.'
          : 'Add the projects you work on with Claude, write down what you notice while using them, and send it to the right session when you feel like it.'}
      </p>
    </main>
  )
}

/** The small window the keyboard shortcut opens. */
function CaptureWindow() {
  const h = useHost()
  const close = () => h.desktop?.closeCapture()
  return (
    // biome-ignore lint: Escape closes the window from anywhere in it
    <div className="capture-window" onKeyDown={(e) => e.key === 'Escape' && close()}>
      <Capture projects={projects(h.store).filter((p) => !p.archived)} onSaved={close} focus />
    </div>
  )
}
