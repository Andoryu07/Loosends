import type { Note, Project, Rule, Settings } from './model'

const LABEL = { fix: 'Fix', improve: 'Improve', idea: 'Idea' }

export const ruleIsOn = (rule: Rule, project: Project) => project.rules[rule.id] ?? rule.on

/** What a rule still needs before it can be used, if anything. */
export function missing(rule: Rule, project: Project, settings: Settings): '' | 'email' | 'repo' {
  if (rule.body.includes('{email}') && !settings.email) return 'email'
  if (rule.body.includes('{repo}') && !project.repo) return 'repo'
  return ''
}

/** Build the message for Claude: introduction, the notes, how to work, how to report. */
export function compose(project: Project, notes: Note[], rules: Rule[], settings: Settings): string {
  const values: Record<string, string> = {
    project: project.name,
    notes: notes.length === 1 ? 'one thing' : `${notes.length} things`,
    count: String(notes.length),
    email: settings.email,
    repo: project.repo,
  }
  // One pass over the rule text only, so braces inside a note or a value are left alone.
  const fill = (s: string) => s.replace(/\{(\w+)\}/g, (all, key) => (Object.hasOwn(values, key) ? values[key] : all)).trim()

  const active = rules.filter((r) => ruleIsOn(r, project) && r.body.trim() && !missing(r, project, settings))
  const bullets = (list: Rule[]) => list.map((r) => `- ${indent(fill(r.body))}`).join('\n')

  const intro = active.filter((r) => r.group === 'intro')
  const work = active.filter((r) => r.group === 'work' || r.group === 'git' || r.group === 'release')
  const report = active.filter((r) => r.group === 'report')

  const parts = intro.map((r) => fill(r.body))
  if (notes.length) {
    parts.push('## Notes', notes.map((n, i) => `${i + 1}. ${LABEL[n.type]}: ${indent(n.text.trim())}`).join('\n'))
  }
  if (work.length) parts.push('## How to work', bullets(work))
  if (report.length) parts.push('## When you finish', bullets(report))
  return parts.join('\n\n')
}

const indent = (s: string) => s.replace(/\r?\n/g, '\n   ')
