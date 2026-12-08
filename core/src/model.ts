// The plan and everything computed from it. No DOM and no server in here: the
// browser draws from it, the server cleans saved plans with it, and the tests
// run it alone. Distances are metres, angles degrees, y grows downwards as on
// screen.

export interface Point { x: number; y: number }
export interface Rect extends Point { w: number; h: number }
/** A sprinkler's reach: `dir` is the middle of the arc, `sweep` its full angle. */
export interface Arc extends Point { r: number; dir: number; sweep: number }

// `height` on a tree, shrub or obstacle is for the isometric view alone: the
// coverage is worked out in plan, as seen from above.

/** Only the trunk stops water; the canopy is drawn, not computed. */
export interface Tree extends Point { id: string; kind: 'tree'; canopy: number; trunk: number; height: number }
/** Stops water across its whole width. */
export interface Shrub extends Point { id: string; kind: 'shrub'; r: number; height: number }
/** A shed, a path: stops water and needs none. x, y is its top left corner. */
export interface Obstacle extends Rect { id: string; kind: 'obstacle'; height: number }
export interface Sprinkler extends Arc { id: string; kind: 'sprinkler' }
/** `width` is the strip of ground the line wets. */
export interface Drip { id: string; kind: 'drip'; pts: Point[]; width: number }

export type Item = Tree | Shrub | Obstacle | Sprinkler | Drip
export type Kind = Item['kind']
export interface Plan { version: 1; boundary: Point[]; items: Item[] }
/** What the calculations need of a plan. */
export type PlanShape = Pick<Plan, 'boundary' | 'items'>

export interface SprinklerReport { target: number; blocked: number; blockers: string[]; overspray: number }
export interface Coverage {
  cell: number; x0: number; y0: number; cols: number; rows: number
  counts: Uint8Array; flags: Uint8Array
  stats: { yard: number; plantable: number; watered: number; dry: number; overlap: number; drip: number }
  sprinklers: Record<string, SprinklerReport>
}
export type CellState = 'out' | 'ground' | 'dry' | 'drip' | 'once' | 'twice'

export const KINDS: readonly Kind[] = ['tree', 'shrub', 'obstacle', 'sprinkler', 'drip']

export const DEFAULTS = {
  tree: { canopy: 2, trunk: 0.2, height: 5 },
  shrub: { r: 0.6, height: 1.2 },
  obstacle: { w: 2, h: 2, height: 2.5 },
  sprinkler: { r: 4, dir: 0, sweep: 360 },
  drip: { width: 0.6 }
} as const

/** The ranges sanitizePlan clamps to; the editor keeps its handles inside them. */
export const LIMITS = {
  canopy: [0.2, 30], trunk: [0.02, 3], shrub: [0.1, 10], side: [0.1, 500],
  reach: [0.3, 40], sweep: [10, 360], dripWidth: [0.1, 5], height: [0, 40]
} as const

export function emptyPlan(): Plan {
  return { version: 1, boundary: [], items: [] }
}

const YARD = 1
const BLOCKED_GROUND = 2
const DRIP = 4

let nextId = 1
export function newId(kind: Kind): string {
  return kind + '-' + Date.now().toString(36) + '-' + (nextId++)
}

export function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

export function polygonArea(points: Point[]): number {
  let sum = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length]
    sum += a.x * b.y - b.x * a.y
  }
  return Math.abs(sum) / 2
}

export function pointInPolygon(p: Point, points: Point[]): boolean {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i], b = points[j]
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

export function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y
  const length2 = dx * dx + dy * dy
  const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

export function distToPolyline(p: Point, points: Point[], closed = false): number {
  let best = points.length === 1 ? dist(p, points[0]) : Infinity
  const last = closed ? points.length : points.length - 1
  for (let i = 0; i < last; i++) best = Math.min(best, distToSegment(p, points[i], points[(i + 1) % points.length]))
  return best
}

export function segmentHitsCircle(a: Point, b: Point, center: Point, r: number): boolean {
  return distToSegment(center, a, b) < r
}

export function pointInRect(p: Point, rect: Rect): boolean {
  return p.x >= rect.x && p.x <= rect.x + rect.w && p.y >= rect.y && p.y <= rect.y + rect.h
}

// Liang-Barsky: whether any part of the segment lies inside the rectangle.
export function segmentHitsRect(a: Point, b: Point, rect: Rect): boolean {
  let t0 = 0, t1 = 1
  const dx = b.x - a.x, dy = b.y - a.y
  const edges = [[-dx, a.x - rect.x], [dx, rect.x + rect.w - a.x], [-dy, a.y - rect.y], [dy, rect.y + rect.h - a.y]]
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false
      continue
    }
    const t = q / p
    if (p < 0) {
      if (t > t1) return false
      if (t > t0) t0 = t
    } else {
      if (t < t0) return false
      if (t < t1) t1 = t
    }
  }
  return t0 < t1
}

// Whether a sprinkler's arc reaches p, with nothing in the way considered.
export function inSector(sprinkler: Arc, p: Point): boolean {
  const dx = p.x - sprinkler.x, dy = p.y - sprinkler.y
  if (dx * dx + dy * dy > sprinkler.r * sprinkler.r) return false
  if (sprinkler.sweep >= 360 || (dx === 0 && dy === 0)) return true
  const angle = Math.atan2(dy, dx) * 180 / Math.PI
  const off = ((angle - sprinkler.dir + 540) % 360 + 360) % 360 - 180
  return Math.abs(off) <= sprinkler.sweep / 2
}

// What stands between a sprinkler and the ground: hits() for a line of spray,
// contains() for the ground under the thing itself, which it does not shade.
interface Blocker { id: string; hits(a: Point, b: Point): boolean; contains(p: Point): boolean }

function blockersOf(plan: PlanShape): Blocker[] {
  const out: Blocker[] = []
  for (const item of plan.items) {
    if (item.kind === 'shrub' || item.kind === 'tree') {
      const r = item.kind === 'shrub' ? item.r : item.trunk
      out.push({ id: item.id, hits: (a, b) => segmentHitsCircle(a, b, item, r), contains: p => dist(p, item) <= r })
    } else if (item.kind === 'obstacle') {
      out.push({ id: item.id, hits: (a, b) => segmentHitsRect(a, b, item), contains: p => pointInRect(p, item) })
    }
  }
  return out
}

// The share of a sprinkler's arc, by area, that lands outside the yard.
export function overspray(sprinkler: Arc, boundary: Point[]): number {
  if (boundary.length < 3) return 0
  const rings = 12, rays = Math.max(8, Math.ceil(sprinkler.sweep / 6))
  let total = 0, outside = 0
  for (let i = 0; i < rings; i++) {
    const r = sprinkler.r * (i + 0.5) / rings
    for (let j = 0; j < rays; j++) {
      const angle = (sprinkler.dir - sprinkler.sweep / 2 + sprinkler.sweep * (j + 0.5) / rays) * Math.PI / 180
      total += r
      if (!pointInPolygon({ x: sprinkler.x + r * Math.cos(angle), y: sprinkler.y + r * Math.sin(angle) }, boundary)) outside += r
    }
  }
  return total > 0 ? outside / total : 0
}

// Lays a grid over the yard and works out, cell by cell, how many sprinklers
// reach it with a clear line of spray, and whether a drip line wets it.
//
// Returns the grid ({ cell, x0, y0, cols, rows, counts, flags }), the areas in
// `stats`, and per sprinkler in `sprinklers[id]`: `target` cells in its arc,
// `blocked` of them shaded, `blockers` the ids doing it, `overspray` 0..1.
export function computeCoverage(plan: PlanShape, maxCells = 160000): Coverage {
  const boundary = plan.boundary
  const result: Coverage = {
    cell: 0.2, x0: 0, y0: 0, cols: 0, rows: 0, counts: new Uint8Array(0), flags: new Uint8Array(0),
    stats: { yard: 0, plantable: 0, watered: 0, dry: 0, overlap: 0, drip: 0 },
    sprinklers: {}
  }
  if (boundary.length < 3) return result

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const p of boundary) {
    minX = Math.min(minX, p.x); minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y)
  }
  const width = maxX - minX, height = maxY - minY
  if (!(width > 0 && height > 0)) return result
  const cell = Math.max(0.2, Math.sqrt(width * height / maxCells))
  const cols = Math.ceil(width / cell), rows = Math.ceil(height / cell)
  const counts = new Uint8Array(cols * rows), flags = new Uint8Array(cols * rows)
  const center = (col: number, row: number): Point => ({ x: minX + (col + 0.5) * cell, y: minY + (row + 0.5) * cell })
  const span = (low: number, high: number, origin: number, limit: number): [number, number] =>
    [Math.max(0, Math.floor((low - origin) / cell)), Math.min(limit - 1, Math.floor((high - origin) / cell))]

  const obstacles = plan.items.filter((item): item is Obstacle => item.kind === 'obstacle')
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const p = center(col, row)
      if (!pointInPolygon(p, boundary)) continue
      flags[row * cols + col] = YARD | (obstacles.some(rect => pointInRect(p, rect)) ? BLOCKED_GROUND : 0)
    }
  }

  for (const drip of plan.items) {
    if (drip.kind !== 'drip' || drip.pts.length === 0) continue
    const reach = drip.width / 2
    const xs = drip.pts.map(p => p.x), ys = drip.pts.map(p => p.y)
    const [c0, c1] = span(Math.min(...xs) - reach, Math.max(...xs) + reach, minX, cols)
    const [r0, r1] = span(Math.min(...ys) - reach, Math.max(...ys) + reach, minY, rows)
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const i = row * cols + col
        if (flags[i] === YARD && distToPolyline(center(col, row), drip.pts) <= reach) flags[i] |= DRIP
      }
    }
  }

  const blockers = blockersOf(plan)
  for (const sprinkler of plan.items) {
    if (sprinkler.kind !== 'sprinkler') continue
    const info: SprinklerReport = { target: 0, blocked: 0, blockers: [], overspray: overspray(sprinkler, boundary) }
    const [c0, c1] = span(sprinkler.x - sprinkler.r, sprinkler.x + sprinkler.r, minX, cols)
    const [r0, r1] = span(sprinkler.y - sprinkler.r, sprinkler.y + sprinkler.r, minY, rows)
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const i = row * cols + col
        if ((flags[i] & YARD) === 0 || (flags[i] & BLOCKED_GROUND) !== 0) continue
        const p = center(col, row)
        if (!inSector(sprinkler, p)) continue
        info.target++
        const blocker = blockers.find(b => !b.contains(p) && b.hits(sprinkler, p))
        if (blocker) {
          info.blocked++
          if (!info.blockers.includes(blocker.id)) info.blockers.push(blocker.id)
        } else if (counts[i] < 255) {
          counts[i]++
        }
      }
    }
    result.sprinklers[sprinkler.id] = info
  }

  const area = cell * cell
  const stats = result.stats
  stats.yard = polygonArea(boundary)
  for (let i = 0; i < flags.length; i++) {
    if ((flags[i] & YARD) === 0 || (flags[i] & BLOCKED_GROUND) !== 0) continue
    stats.plantable += area
    const dripped = (flags[i] & DRIP) !== 0
    if (dripped) stats.drip += area
    if (counts[i] > 0 || dripped) stats.watered += area
    else stats.dry += area
    if (counts[i] > 1) stats.overlap += area
  }
  return Object.assign(result, { cell, x0: minX, y0: minY, cols, rows, counts, flags })
}

// What a grid cell is, for drawing: 'out', 'ground' (an obstacle), 'dry',
// 'drip', 'once' or 'twice' (two sprinklers or more).
export function cellState(coverage: Coverage, i: number): CellState {
  const flag = coverage.flags[i]
  if ((flag & YARD) === 0) return 'out'
  if ((flag & BLOCKED_GROUND) !== 0) return 'ground'
  if (coverage.counts[i] > 1) return 'twice'
  if (coverage.counts[i] === 1) return 'once'
  return (flag & DRIP) !== 0 ? 'drip' : 'dry'
}

function number(value: unknown, fallback: number, [low, high]: readonly [number, number]): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback
  return Math.max(low, Math.min(high, n))
}

const FIELD = [-10000, 10000] as const

function point(raw: unknown): Point {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return { x: number(p.x, 0, FIELD), y: number(p.y, 0, FIELD) }
}

// A plan from anywhere (a request, the database, storage) made safe to use:
// unknown items dropped, numbers clamped to sane ranges, counts capped.
export function sanitizePlan(raw: unknown): Plan {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const plan = emptyPlan()
  if (Array.isArray(source.boundary)) plan.boundary = source.boundary.slice(0, 500).map(point)
  const seen = new Set<string>()
  for (const raw of Array.isArray(source.items) ? source.items.slice(0, 2000) : []) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as Record<string, unknown>
    const kind = KINDS.find(k => k === item.kind)
    if (!kind) continue
    let id = typeof item.id === 'string' && /^[\w-]{1,64}$/.test(item.id) ? item.id : newId(kind)
    if (seen.has(id)) id = newId(kind)
    seen.add(id)
    const base = { id, ...point(item) }
    const d = DEFAULTS
    if (kind === 'tree') {
      plan.items.push({ ...base, kind, canopy: number(item.canopy, d.tree.canopy, LIMITS.canopy), trunk: number(item.trunk, d.tree.trunk, LIMITS.trunk), height: number(item.height, d.tree.height, LIMITS.height) })
    } else if (kind === 'shrub') {
      plan.items.push({ ...base, kind, r: number(item.r, d.shrub.r, LIMITS.shrub), height: number(item.height, d.shrub.height, LIMITS.height) })
    } else if (kind === 'obstacle') {
      plan.items.push({ ...base, kind, w: number(item.w, d.obstacle.w, LIMITS.side), h: number(item.h, d.obstacle.h, LIMITS.side), height: number(item.height, d.obstacle.height, LIMITS.height) })
    } else if (kind === 'sprinkler') {
      plan.items.push({
        ...base, kind, r: number(item.r, d.sprinkler.r, LIMITS.reach),
        dir: number(item.dir, d.sprinkler.dir, [-360, 360]), sweep: number(item.sweep, d.sprinkler.sweep, LIMITS.sweep)
      })
    } else if (Array.isArray(item.pts) && item.pts.length >= 2) {
      plan.items.push({ id, kind, pts: item.pts.slice(0, 500).map(point), width: number(item.width, d.drip.width, LIMITS.dripWidth) })
    }
  }
  return plan
}

// A small yard to start from: a shed, two trees, a hedge, and watering that
// leaves something to fix.
export function samplePlan(): Plan {
  return sanitizePlan({
    boundary: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 9 }, { x: 14, y: 13 }, { x: 0, y: 13 }],
    items: [
      { id: 'obstacle-shed', kind: 'obstacle', x: 15, y: 0.5, w: 4, h: 3, height: 2.4 },
      { id: 'tree-1', kind: 'tree', x: 5, y: 4, canopy: 2.5, trunk: 0.25, height: 6 },
      { id: 'tree-2', kind: 'tree', x: 11, y: 9, canopy: 2, trunk: 0.2, height: 4.5 },
      { id: 'shrub-1', kind: 'shrub', x: 8.2, y: 5.6, r: 0.8, height: 1.5 },
      { id: 'shrub-2', kind: 'shrub', x: 3, y: 9.5, r: 0.6, height: 1 },
      { id: 'sprinkler-1', kind: 'sprinkler', x: 0.5, y: 0.5, r: 6, dir: 45, sweep: 90 },
      { id: 'sprinkler-2', kind: 'sprinkler', x: 10, y: 0.5, r: 5.5, dir: 90, sweep: 180 },
      { id: 'sprinkler-3', kind: 'sprinkler', x: 6.5, y: 7, r: 4.5, dir: 0, sweep: 360 },
      { id: 'sprinkler-4', kind: 'sprinkler', x: 19.5, y: 8, r: 6, dir: 180, sweep: 120 },
      { id: 'drip-1', kind: 'drip', pts: [{ x: 0.6, y: 12.4 }, { x: 13.6, y: 12.4 }], width: 0.8 }
    ]
  })
}
