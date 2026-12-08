import { useEffect, useMemo, useState } from 'react'
import { samplePlan, sanitizePlan } from '../../core/src/model.ts'
import { api, messageFor, type ProjectInfo, type User } from './api.ts'
import { Editor, type ProjectStore } from './Editor.tsx'
import { tr, useT } from './i18n.ts'
import { LanguagePicker } from './LanguagePicker.tsx'

// Which screen shows is in the address after #, so a reload or the back
// button lands where it should: "" the list, "p/<id>" a project, "demo" the
// editor without an account.
function useRoute(): [string, (route: string) => void] {
  const read = () => window.location.hash.replace(/^#\/?/, '')
  const [route, setRoute] = useState(read)
  useEffect(() => {
    const changed = () => setRoute(read())
    window.addEventListener('hashchange', changed)
    return () => window.removeEventListener('hashchange', changed)
  }, [])
  return [route, next => { window.location.hash = next ? '/' + next : '' }]
}

const DEMO_KEY = 'irriplan-demo'

const demoStore: ProjectStore = {
  local: true,
  async load() {
    try {
      const saved = JSON.parse(window.localStorage.getItem(DEMO_KEY) ?? 'null')
      if (saved) return { name: String(saved.name).slice(0, 100), plan: sanitizePlan(saved.plan) }
    } catch { /* unreadable: start over */ }
    return { name: tr().projects.sampleName, plan: samplePlan() }
  },
  async save(data) { window.localStorage.setItem(DEMO_KEY, JSON.stringify(data)) }
}

function serverStore(id: string): ProjectStore {
  return {
    load: async () => (await api.project(id)).project,
    save: async data => { await api.saveProject(id, { name: data.name.trim() || undefined, plan: data.plan }) }
  }
}

function Login({ registrationOpen, onUser, onDemo }: { registrationOpen: boolean; onUser(user: User): void; onDemo(): void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const t = useT()
  const l = t.login

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const { user } = await (mode === 'login' ? api.login(email, password) : api.register(email, password))
      onUser(user)
    } catch (problem) {
      setError(messageFor(problem))
    }
    setBusy(false)
  }

  return (
    <div className="center">
      <form className="card" onSubmit={submit}>
        <h1>Irriplan</h1>
        <p className="quiet">{l.tagline}</p>
        {registrationOpen && (
          <div className="tabs">
            <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => { setMode('login'); setError('') }}>{l.logIn}</button>
            <button type="button" className={mode === 'register' ? 'active' : ''} onClick={() => { setMode('register'); setError('') }}>{l.newAccount}</button>
          </div>
        )}
        <label>{l.email}<input type="email" required autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} /></label>
        <label>{l.password}
          <input
            type="password" required minLength={mode === 'register' ? 8 : undefined} maxLength={200}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={event => setPassword(event.target.value)}
          />
        </label>
        {mode === 'register' && <p className="quiet">{l.passwordRule}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{mode === 'login' ? l.submitLogin : l.submitRegister}</button>
        <button type="button" className="plain" onClick={onDemo}>{t.tryDemo}</button>
        <LanguagePicker />
      </form>
    </div>
  )
}

function Projects({ user, onOpen, onLogout }: { user: User; onOpen(id: string): void; onLogout(): void }) {
  const [projects, setProjects] = useState<ProjectInfo[] | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const t = useT()
  const p = t.projects

  const load = () => api.projects().then(result => setProjects(result.projects), problem => setError(messageFor(problem)))
  useEffect(() => { void load() }, [])

  async function create(title: string, sample: boolean) {
    setError('')
    try {
      const { project } = await api.createProject(title, sample ? samplePlan() : undefined)
      onOpen(project.id)
    } catch (problem) {
      setError(messageFor(problem))
    }
  }

  async function remove(project: ProjectInfo) {
    if (!window.confirm(p.confirmRemove(project.name))) return
    try {
      await api.deleteProject(project.id)
      await load()
    } catch (problem) {
      setError(messageFor(problem))
    }
  }

  const date = new Intl.DateTimeFormat(t.locale, { dateStyle: 'medium', timeStyle: 'short' })
  return (
    <div className="page">
      <header>
        <strong className="brand">Irriplan</strong>
        <span className="gap" />
        <span className="quiet">{user.email}</span>
        <LanguagePicker />
        <button onClick={onLogout}>{p.logOut}</button>
      </header>
      <section>
        <h1>{p.title}</h1>
        <form className="new" onSubmit={event => { event.preventDefault(); void create(name.trim(), false) }}>
          <input placeholder={p.placeholder} value={name} maxLength={100} required onChange={event => setName(event.target.value)} />
          <button className="primary">{p.create}</button>
          <button type="button" onClick={() => void create(p.sampleName, true)}>{p.sample}</button>
        </form>
        {error && <p className="error" role="alert">{error}</p>}
        {projects === null ? <p className="quiet">{t.loading}</p>
          : projects.length === 0 ? <p className="quiet">{p.none}</p>
          : (
            <ul className="projects">
              {projects.map(project => (
                <li key={project.id}>
                  <button className="open" onClick={() => onOpen(project.id)}>
                    <strong>{project.name}</strong>
                    <span className="quiet">{p.changed(date.format(project.updatedAt))}</span>
                  </button>
                  <button className="danger" onClick={() => void remove(project)}>{p.remove}</button>
                </li>
              ))}
            </ul>
          )}
      </section>
    </div>
  )
}

export function App() {
  const [route, go] = useRoute()
  const [session, setSession] = useState<{ user: User | null; registrationOpen: boolean } | 'loading' | 'offline'>('loading')
  const t = useT()

  useEffect(() => { api.me().then(setSession, () => setSession('offline')) }, [])

  const projectId = route.startsWith('p/') ? route.slice(2) : null
  const store = useMemo(() => (projectId ? serverStore(projectId) : null), [projectId])

  if (route === 'demo') return <Editor store={demoStore} onBack={() => go('')} />
  if (session === 'loading') return <div className="center">{t.loading}</div>
  if (session === 'offline') {
    return (
      <div className="center">
        <p>{t.offline}</p>
        <button onClick={() => go('demo')}>{t.tryDemo}</button>
      </div>
    )
  }
  if (!session.user) {
    return <Login registrationOpen={session.registrationOpen} onUser={user => setSession({ ...session, user })} onDemo={() => go('demo')} />
  }
  if (store) return <Editor key={projectId} store={store} onBack={() => go('')} />
  return (
    <Projects
      user={session.user} onOpen={id => go('p/' + id)}
      onLogout={() => { void api.logout().finally(() => { setSession({ ...session, user: null }); go('') }) }}
    />
  )
}
