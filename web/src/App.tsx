import { useEffect, useMemo, useState } from 'react'
import { samplePlan, sanitizePlan } from '../../core/src/model.ts'
import { api, messageFor, type ProjectInfo, type User } from './api.ts'
import { Editor, type ProjectStore } from './Editor.tsx'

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
  note: 'Проба без акаунт: пази се само в този браузър',
  async load() {
    try {
      const saved = JSON.parse(window.localStorage.getItem(DEMO_KEY) ?? 'null')
      if (saved) return { name: String(saved.name).slice(0, 100), plan: sanitizePlan(saved.plan) }
    } catch { /* unreadable: start over */ }
    return { name: 'Примерен двор', plan: samplePlan() }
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
        <p className="quiet">Очертай двора, нареди дървета и храсти, сложи разпръсквачи и капково и виж какво остава сухо.</p>
        {registrationOpen && (
          <div className="tabs">
            <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => { setMode('login'); setError('') }}>Вход</button>
            <button type="button" className={mode === 'register' ? 'active' : ''} onClick={() => { setMode('register'); setError('') }}>Нов акаунт</button>
          </div>
        )}
        <label>Имейл<input type="email" required autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} /></label>
        <label>Парола
          <input
            type="password" required minLength={mode === 'register' ? 8 : undefined} maxLength={200}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={event => setPassword(event.target.value)}
          />
        </label>
        {mode === 'register' && <p className="quiet">Поне 8 знака.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{mode === 'login' ? 'Влез' : 'Направи акаунт'}</button>
        <button type="button" className="plain" onClick={onDemo}>Пробвай без акаунт</button>
      </form>
    </div>
  )
}

function Projects({ user, onOpen, onLogout }: { user: User; onOpen(id: string): void; onLogout(): void }) {
  const [projects, setProjects] = useState<ProjectInfo[] | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState('')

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
    if (!window.confirm(`Да изтрия ли „${project.name}“? Това не може да се върне.`)) return
    try {
      await api.deleteProject(project.id)
      await load()
    } catch (problem) {
      setError(messageFor(problem))
    }
  }

  const date = new Intl.DateTimeFormat('bg-BG', { dateStyle: 'medium', timeStyle: 'short' })
  return (
    <div className="page">
      <header>
        <strong className="brand">Irriplan</strong>
        <span className="gap" />
        <span className="quiet">{user.email}</span>
        <button onClick={onLogout}>Изход</button>
      </header>
      <section>
        <h1>Проекти</h1>
        <form className="new" onSubmit={event => { event.preventDefault(); void create(name.trim(), false) }}>
          <input placeholder="Име на нов проект, например „Градският парк“" value={name} maxLength={100} required onChange={event => setName(event.target.value)} />
          <button className="primary">Нов проект</button>
          <button type="button" onClick={() => void create('Примерен двор', true)}>Примерен двор</button>
        </form>
        {error && <p className="error" role="alert">{error}</p>}
        {projects === null ? <p className="quiet">Зарежда се…</p>
          : projects.length === 0 ? <p className="quiet">Още няма проекти. Направи нов или започни от примерния двор.</p>
          : (
            <ul className="projects">
              {projects.map(project => (
                <li key={project.id}>
                  <button className="open" onClick={() => onOpen(project.id)}>
                    <strong>{project.name}</strong>
                    <span className="quiet">променен {date.format(project.updatedAt)}</span>
                  </button>
                  <button className="danger" onClick={() => void remove(project)}>Изтрий</button>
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

  useEffect(() => { api.me().then(setSession, () => setSession('offline')) }, [])

  const projectId = route.startsWith('p/') ? route.slice(2) : null
  const store = useMemo(() => (projectId ? serverStore(projectId) : null), [projectId])

  if (route === 'demo') return <Editor store={demoStore} onBack={() => go('')} />
  if (session === 'loading') return <div className="center">Зарежда се…</div>
  if (session === 'offline') {
    return (
      <div className="center">
        <p>Няма връзка със сървъра.</p>
        <button onClick={() => go('demo')}>Пробвай без акаунт</button>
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
