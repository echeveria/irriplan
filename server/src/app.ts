import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify'
import cookie from '@fastify/cookie'
import { emptyPlan, sanitizePlan } from '../../core/src/model.ts'
import { openDb, type ProjectRow, type UserRow } from './db.ts'
import { DUMMY_HASH, hashPassword, hashToken, newToken, verifyPassword } from './auth.ts'

export interface Options {
  /** A file path, or ":memory:". */
  dbPath: string
  /** Whether anyone may make an account. Closed, only existing accounts can log in. */
  registrationOpen: boolean
  /** Send the session cookie over HTTPS only. */
  secureCookies: boolean
  logger?: boolean
}

const COOKIE = 'irriplan_session'
const SESSION_DAYS = 30
const DAY = 24 * 60 * 60 * 1000
const MAX_PROJECTS = 200
const MAX_BODY = 1024 * 1024

interface User { id: number; email: string }

// A fixed window per key. Kept in memory: enough for one process, and a
// restart only forgives.
function limiter(max: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>()
  return {
    blocked(key: string): boolean {
      const entry = hits.get(key)
      return !!entry && entry.resetAt > Date.now() && entry.count >= max
    },
    hit(key: string) {
      const now = Date.now()
      if (hits.size > 20000) for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k)
      const entry = hits.get(key)
      if (!entry || entry.resetAt <= now) hits.set(key, { count: 1, resetAt: now + windowMs })
      else entry.count++
    },
    clear(key: string) { hits.delete(key) }
  }
}

function field(body: unknown, key: string): unknown {
  return body && typeof body === 'object' ? (body as Record<string, unknown>)[key] : undefined
}

function emailOf(body: unknown): string | null {
  const raw = field(body, 'email')
  if (typeof raw !== 'string') return null
  const email = raw.trim().toLowerCase()
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null
}

function passwordOf(body: unknown): string | null {
  const raw = field(body, 'password')
  return typeof raw === 'string' && raw.length >= 8 && raw.length <= 200 ? raw : null
}

function nameOf(body: unknown): string | null {
  const raw = field(body, 'name')
  if (typeof raw !== 'string') return null
  // Control characters out, whitespace collapsed.
  const name = raw.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim()
  return name.length >= 1 && name.length <= 100 ? name : null
}

export async function buildApp(options: Options): Promise<FastifyInstance> {
  const db = openDb(options.dbPath)
  const app = Fastify({ logger: options.logger ?? false, bodyLimit: MAX_BODY })
  await app.register(cookie)
  // JSON is the only body the API reads; a plain HTML form cannot send it.
  app.removeContentTypeParser('text/plain')
  app.addHook('onClose', () => db.close())

  const sql = {
    userByEmail: db.prepare('SELECT id, email, password_hash FROM users WHERE email = ?'),
    addUser: db.prepare('INSERT INTO users (email, password_hash, created_at) VALUES (?, ?, ?)'),
    addSession: db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)'),
    userBySession: db.prepare('SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?'),
    dropSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
    dropExpired: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
    projects: db.prepare('SELECT id, name, updated_at FROM projects WHERE user_id = ? ORDER BY updated_at DESC'),
    countProjects: db.prepare('SELECT COUNT(*) AS n FROM projects WHERE user_id = ?'),
    project: db.prepare('SELECT * FROM projects WHERE id = ? AND user_id = ?'),
    addProject: db.prepare('INSERT INTO projects (id, user_id, name, plan, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'),
    saveProject: db.prepare('UPDATE projects SET name = ?, plan = ?, updated_at = ? WHERE id = ? AND user_id = ?'),
    dropProject: db.prepare('DELETE FROM projects WHERE id = ? AND user_id = ?')
  }

  const loginFailures = limiter(10, 15 * 60 * 1000)
  const loginFailuresByIp = limiter(100, 15 * 60 * 1000)
  const registrations = limiter(20, 60 * 60 * 1000)

  function currentUser(request: FastifyRequest): User | null {
    const token = request.cookies[COOKIE]
    if (!token || token.length > 100) return null
    return (sql.userBySession.get(hashToken(token), Date.now()) as unknown as User | undefined) ?? null
  }

  function startSession(reply: FastifyReply, userId: number) {
    const token = newToken()
    sql.dropExpired.run(Date.now())
    sql.addSession.run(hashToken(token), userId, Date.now() + SESSION_DAYS * DAY)
    // The cookie is the whole of the session on the browser's side. SameSite=Lax
    // keeps other sites from sending it with a POST, and the API reads only
    // JSON bodies, which a cross-site form cannot send.
    reply.setCookie(COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure: options.secureCookies, maxAge: SESSION_DAYS * 24 * 60 * 60 })
  }

  const fail = (reply: FastifyReply, status: number, error: string) => reply.code(status).send({ error })

  /** The logged-in user, or null after answering 401. */
  function requireUser(request: FastifyRequest, reply: FastifyReply): User | null {
    const user = currentUser(request)
    if (!user) fail(reply, 401, 'not-logged-in')
    return user
  }

  const projectOut = (row: ProjectRow) => ({ id: row.id, name: row.name, updatedAt: row.updated_at })

  app.get('/api/me', request => ({ user: currentUser(request), registrationOpen: options.registrationOpen }))

  app.post('/api/register', async (request, reply) => {
    if (!options.registrationOpen) return fail(reply, 403, 'registration-closed')
    if (registrations.blocked(request.ip)) return fail(reply, 429, 'too-many-attempts')
    const email = emailOf(request.body), password = passwordOf(request.body)
    if (!email) return fail(reply, 400, 'bad-email')
    if (!password) return fail(reply, 400, 'bad-password')
    registrations.hit(request.ip)
    const hash = await hashPassword(password)
    if (sql.userByEmail.get(email)) return fail(reply, 409, 'email-taken')
    const id = Number(sql.addUser.run(email, hash, Date.now()).lastInsertRowid)
    startSession(reply, id)
    return reply.code(201).send({ user: { id, email } })
  })

  app.post('/api/login', async (request, reply) => {
    const email = emailOf(request.body), password = field(request.body, 'password')
    if (!email || typeof password !== 'string' || password.length > 200) return fail(reply, 400, 'bad-credentials')
    // Ten wrong passwords for one account, or a hundred across accounts, from
    // one address, and it waits out the quarter hour.
    const key = request.ip + ' ' + email
    if (loginFailures.blocked(key) || loginFailuresByIp.blocked(request.ip)) return fail(reply, 429, 'too-many-attempts')
    const row = sql.userByEmail.get(email) as unknown as UserRow | undefined
    const ok = await verifyPassword(password, row ? row.password_hash : DUMMY_HASH)
    if (!row || !ok) {
      loginFailures.hit(key)
      loginFailuresByIp.hit(request.ip)
      return fail(reply, 401, 'bad-credentials')
    }
    loginFailures.clear(key)
    startSession(reply, row.id)
    return { user: { id: row.id, email: row.email } }
  })

  app.post('/api/logout', (request, reply) => {
    const token = request.cookies[COOKIE]
    if (token) sql.dropSession.run(hashToken(token))
    reply.clearCookie(COOKIE, { path: '/' })
    return reply.code(204).send()
  })

  app.get('/api/projects', (request, reply) => {
    const user = requireUser(request, reply)
    if (!user) return reply
    return { projects: (sql.projects.all(user.id) as unknown as ProjectRow[]).map(projectOut) }
  })

  app.post('/api/projects', (request, reply) => {
    const user = requireUser(request, reply)
    if (!user) return reply
    const name = nameOf(request.body)
    if (!name) return fail(reply, 400, 'bad-name')
    const count = sql.countProjects.get(user.id) as unknown as { n: number }
    if (count.n >= MAX_PROJECTS) return fail(reply, 409, 'too-many-projects')
    const raw = field(request.body, 'plan')
    const plan = raw === undefined ? emptyPlan() : sanitizePlan(raw)
    const id = newToken(12), now = Date.now()
    sql.addProject.run(id, user.id, name, JSON.stringify(plan), now, now)
    return reply.code(201).send({ project: { id, name, updatedAt: now, plan } })
  })

  app.get<{ Params: { id: string } }>('/api/projects/:id', (request, reply) => {
    const user = requireUser(request, reply)
    if (!user) return reply
    const row = sql.project.get(request.params.id, user.id) as unknown as ProjectRow | undefined
    // Someone else's project answers exactly as one that does not exist.
    if (!row) return fail(reply, 404, 'no-such-project')
    return { project: { ...projectOut(row), plan: sanitizePlan(JSON.parse(row.plan)) } }
  })

  app.put<{ Params: { id: string } }>('/api/projects/:id', (request, reply) => {
    const user = requireUser(request, reply)
    if (!user) return reply
    const row = sql.project.get(request.params.id, user.id) as unknown as ProjectRow | undefined
    if (!row) return fail(reply, 404, 'no-such-project')
    let name = row.name, plan = row.plan
    if (field(request.body, 'name') !== undefined) {
      const given = nameOf(request.body)
      if (!given) return fail(reply, 400, 'bad-name')
      name = given
    }
    const raw = field(request.body, 'plan')
    if (raw !== undefined) plan = JSON.stringify(sanitizePlan(raw))
    const now = Date.now()
    sql.saveProject.run(name, plan, now, row.id, user.id)
    return { project: { id: row.id, name, updatedAt: now } }
  })

  app.delete<{ Params: { id: string } }>('/api/projects/:id', (request, reply) => {
    const user = requireUser(request, reply)
    if (!user) return reply
    const done = sql.dropProject.run(request.params.id, user.id)
    return done.changes ? reply.code(204).send() : fail(reply, 404, 'no-such-project')
  })

  return app
}
