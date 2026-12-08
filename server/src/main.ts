import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import fastifyStatic from '@fastify/static'
import { buildApp } from './app.ts'

// Settings, all optional:
//   PORT, HOST                   where to listen (3001 on 127.0.0.1)
//   IRRIPLAN_DB                  the database file (server/irriplan.sqlite)
//   IRRIPLAN_REGISTRATION=closed stop new accounts; existing ones still log in
//   IRRIPLAN_SECURE_COOKIES=0|1  cookie over HTTPS only (on in production)
const env = process.env
const production = env.NODE_ENV === 'production'

const app = await buildApp({
  dbPath: env.IRRIPLAN_DB ?? fileURLToPath(new URL('../irriplan.sqlite', import.meta.url)),
  registrationOpen: env.IRRIPLAN_REGISTRATION !== 'closed',
  secureCookies: env.IRRIPLAN_SECURE_COOKIES ? env.IRRIPLAN_SECURE_COOKIES === '1' : production,
  logger: true
})

// Built, the web app is served from here too, so one process is the whole site.
const dist = fileURLToPath(new URL('../../web/dist', import.meta.url))
if (existsSync(dist)) await app.register(fastifyStatic, { root: dist })

await app.listen({ port: Number(env.PORT) || 3001, host: env.HOST ?? '127.0.0.1' })

// Asked to stop (Ctrl+C, a container shutting down): finish what is in
// flight and close the database, rather than be killed mid-write.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => { void app.close().then(() => process.exit(0)) })
}
