import { afterEach, beforeEach, expect, test } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../src/app.ts'

let app: FastifyInstance
beforeEach(async () => { app = await buildApp({ dbPath: ':memory:', registrationOpen: true, secureCookies: false }) })
afterEach(() => app.close())

const json = { 'content-type': 'application/json' }

async function call(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, body?: unknown, cookie?: string) {
  const response = await app.inject({
    method, url,
    headers: { ...(body === undefined ? {} : json), ...(cookie ? { cookie } : {}) },
    payload: body === undefined ? undefined : JSON.stringify(body)
  })
  return { status: response.statusCode, body: response.body ? response.json() : null, setCookie: String(response.headers['set-cookie'] ?? '') }
}

async function register(email: string, password = 'correct horse') {
  const response = await call('POST', '/api/register', { email, password })
  expect(response.status).toBe(201)
  return response.setCookie.split(';')[0]
}

test('an account is made, remembered by its cookie, and logged out', async () => {
  const made = await call('POST', '/api/register', { email: ' Ana@Example.com ', password: 'correct horse' })
  expect(made.status).toBe(201)
  expect(made.body.user.email).toBe('ana@example.com')
  expect(made.setCookie).toMatch(/HttpOnly/i)
  expect(made.setCookie).toMatch(/SameSite=Lax/i)
  const cookie = made.setCookie.split(';')[0]

  expect((await call('GET', '/api/me', undefined, cookie)).body.user.email).toBe('ana@example.com')
  expect((await call('GET', '/api/me')).body).toEqual({ user: null, registrationOpen: true })

  expect((await call('POST', '/api/logout', undefined, cookie)).status).toBe(204)
  expect((await call('GET', '/api/me', undefined, cookie)).body.user).toBe(null)

  const back = await call('POST', '/api/login', { email: 'ana@example.com', password: 'correct horse' })
  expect(back.status).toBe(200)
  expect(back.setCookie).toContain('irriplan_session=')
})

test('bad input and wrong passwords are turned away', async () => {
  await register('ana@example.com')
  expect((await call('POST', '/api/register', { email: 'ana@example.com', password: 'another one' })).body.error).toBe('email-taken')
  expect((await call('POST', '/api/register', { email: 'nope', password: 'long enough' })).body.error).toBe('bad-email')
  expect((await call('POST', '/api/register', { email: 'b@example.com', password: 'short' })).body.error).toBe('bad-password')
  expect((await call('POST', '/api/register', 'text')).status).toBe(400)
  const wrong = await call('POST', '/api/login', { email: 'ana@example.com', password: 'not the one' })
  const nobody = await call('POST', '/api/login', { email: 'ghost@example.com', password: 'not the one' })
  expect(wrong.status).toBe(401)
  expect(nobody).toEqual(wrong)
})

test('wrong passwords run out', async () => {
  await register('ana@example.com')
  let last = 0
  for (let i = 0; i < 11; i++) last = (await call('POST', '/api/login', { email: 'ana@example.com', password: 'guess ' + i })).status
  expect(last).toBe(429)
  expect((await call('POST', '/api/login', { email: 'ana@example.com', password: 'correct horse' })).status).toBe(429)
}, 30000)

test('registration can be closed while logging in still works', async () => {
  await app.close()
  app = await buildApp({ dbPath: ':memory:', registrationOpen: false, secureCookies: true })
  expect((await call('GET', '/api/me')).body.registrationOpen).toBe(false)
  expect((await call('POST', '/api/register', { email: 'b@example.com', password: 'correct horse' })).body.error).toBe('registration-closed')
})

test('projects are saved, cleaned, and kept apart between people', async () => {
  const ana = await register('ana@example.com'), boris = await register('boris@example.com')
  expect((await call('GET', '/api/projects')).status).toBe(401)
  expect((await call('POST', '/api/projects', { name: 'x' })).status).toBe(401)

  const made = await call('POST', '/api/projects', { name: '  Градината\n на баба ' }, ana)
  expect(made.status).toBe(201)
  expect(made.body.project.name).toBe('Градината на баба')
  expect(made.body.project.plan).toEqual({ version: 1, boundary: [], items: [] })
  const id = made.body.project.id

  const saved = await call('PUT', '/api/projects/' + id, {
    plan: {
      boundary: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 1e99 }],
      items: [{ kind: 'sprinkler', id: 's1', x: 2, y: 2, r: 9999, dir: 0, sweep: 90 }, { kind: 'rocket' }],
      extra: '<script>'
    }
  }, ana)
  expect(saved.status).toBe(200)
  const loaded = (await call('GET', '/api/projects/' + id, undefined, ana)).body.project
  expect(loaded.name).toBe('Градината на баба')
  expect(loaded.plan).toEqual({
    version: 1,
    boundary: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10000 }],
    items: [{ id: 's1', kind: 'sprinkler', x: 2, y: 2, r: 40, dir: 0, sweep: 90 }]
  })

  expect((await call('PUT', '/api/projects/' + id, { name: 'Парк' }, ana)).body.project.name).toBe('Парк')
  expect((await call('GET', '/api/projects/' + id, undefined, ana)).body.project.plan.items).toHaveLength(1)
  expect((await call('PUT', '/api/projects/' + id, { name: '' }, ana)).body.error).toBe('bad-name')

  expect((await call('GET', '/api/projects', undefined, ana)).body.projects.map((p: { name: string }) => p.name)).toEqual(['Парк'])
  expect((await call('GET', '/api/projects', undefined, boris)).body.projects).toEqual([])
  expect((await call('GET', '/api/projects/' + id, undefined, boris)).status).toBe(404)
  expect((await call('PUT', '/api/projects/' + id, { name: 'Мой' }, boris)).status).toBe(404)
  expect((await call('DELETE', '/api/projects/' + id, undefined, boris)).status).toBe(404)
  expect((await call('GET', '/api/projects/' + id, undefined, ana)).body.project.name).toBe('Парк')

  expect((await call('DELETE', '/api/projects/' + id, undefined, ana)).status).toBe(204)
  expect((await call('GET', '/api/projects/' + id, undefined, ana)).status).toBe(404)
})

test('a body that is too large is refused', async () => {
  const cookie = await register('ana@example.com')
  const response = await call('POST', '/api/projects', { name: 'x', plan: { pad: 'a'.repeat(1100000) } }, cookie)
  expect(response.status).toBe(413)
})
