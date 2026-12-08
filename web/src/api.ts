import type { Plan } from '../../core/src/model.ts'
import { tr } from './i18n.ts'

export interface User { id: number; email: string }
export interface ProjectInfo { id: string; name: string; updatedAt: number }
export interface Project extends ProjectInfo { plan: Plan }

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string) {
    super(code)
    this.status = status
    this.code = code
  }
}

export function messageFor(error: unknown): string {
  const errors: Record<string, string> = tr().errors
  const code = error instanceof ApiError ? error.code : ''
  return (Object.hasOwn(errors, code) && errors[code]) || errors.other
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const payload = body === undefined ? undefined : JSON.stringify(body)
  let response: Response
  try {
    response = await fetch(url, {
      method,
      headers: payload === undefined ? undefined : { 'content-type': 'application/json' },
      body: payload,
      credentials: 'same-origin',
      // Lets a save that starts as the tab closes still arrive; browsers allow it only for small bodies.
      keepalive: payload !== undefined && payload.length < 60000
    })
  } catch {
    throw new ApiError(0, 'offline')
  }
  if (response.status === 204) return undefined as T
  let data: unknown = null
  try { data = await response.json() } catch { /* not JSON: handled below */ }
  if (!response.ok) {
    const code = data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string' ? (data as { error: string }).error : 'unknown'
    throw new ApiError(response.status, code)
  }
  return data as T
}

const at = (id: string) => '/api/projects/' + encodeURIComponent(id)

export const api = {
  me: () => call<{ user: User | null; registrationOpen: boolean }>('GET', '/api/me'),
  register: (email: string, password: string) => call<{ user: User }>('POST', '/api/register', { email, password }),
  login: (email: string, password: string) => call<{ user: User }>('POST', '/api/login', { email, password }),
  logout: () => call<void>('POST', '/api/logout'),
  projects: () => call<{ projects: ProjectInfo[] }>('GET', '/api/projects'),
  createProject: (name: string, plan?: Plan) => call<{ project: Project }>('POST', '/api/projects', { name, plan }),
  project: (id: string) => call<{ project: Project }>('GET', at(id)),
  saveProject: (id: string, data: { name?: string; plan?: Plan }) => call<{ project: ProjectInfo }>('PUT', at(id), data),
  deleteProject: (id: string) => call<void>('DELETE', at(id))
}
