import { belongs, type Note, type NoteType, type Project, type Session } from '../core/model'
import { newId } from '../core/store'
import type { Host } from './host'
import { say } from './bits'

export function addNote(h: Host, text: string, type: NoteType, projectId: string) {
  if (!text.trim()) return
  h.write('note', newId(), { text: text.trim(), type, projectId, status: 'open', createdAt: Date.now(), doneAt: 0, sendId: '' })
}

export function finishNote(h: Host, n: Note) {
  h.write('note', n.id, { status: 'done', doneAt: Date.now() })
  say('Done', () => h.write('note', n.id, { status: n.status, doneAt: n.doneAt }))
}

export const reopenNote = (h: Host, n: Note) => h.write('note', n.id, { status: 'open', doneAt: 0, sendId: '' })

export function deleteNote(h: Host, n: Note) {
  h.write('note', n.id, { deleted: true })
  say('Note deleted', () => h.write('note', n.id, { deleted: false }))
}

export function deleteProject(h: Host, p: Project) {
  h.write('project', p.id, { deleted: true })
  say(`${p.name} removed from Loosends`, () => h.write('project', p.id, { deleted: false }))
}

export function addProject(h: Host, from: { name: string; folder: string; repo?: string; sessionId?: string }, color: number): string {
  const id = newId()
  h.write('project', id, {
    name: from.name.trim() || 'Untitled',
    folder: from.folder,
    repo: from.repo ?? '',
    sessionId: from.sessionId ?? '',
    color,
    mode: 'auto',
    rules: {},
    createdAt: Date.now(),
    archived: false,
  })
  return id
}

/** The session a project's notes go to. */
export const linked = (p: Project, sessions: Session[]) => sessions.find((s) => s.id === p.sessionId)

export function sessionsFor(p: Project, sessions: Session[]) {
  const mine = sessions.filter((s) => belongs(p, s))
  return { mine, others: sessions.filter((s) => !mine.includes(s) && !s.archived) }
}

/** Sessions grouped into the projects they look like, skipping what is already added. */
export function suggestions(sessions: Session[], existing: Project[]) {
  const groups = new Map<string, Session[]>()
  for (const s of sessions) {
    if (s.archived || s.temporary || !s.folder || existing.some((p) => belongs(p, s) || (p.repo && p.repo === s.repo))) continue
    const key = s.repo || s.folder.toLowerCase()
    groups.set(key, [...(groups.get(key) ?? []), s])
  }
  return [...groups.values()].map((all) => ({ latest: all[0], all, key: all[0].id }))
}
