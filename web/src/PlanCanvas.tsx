import { useEffect, useRef, useState } from 'react'
import {
  DEFAULTS, LIMITS, cellState, dist, distToPolyline, distToSegment, newId, pointInRect,
  type Coverage, type Drip, type Item, type Plan, type Point
} from '../../core/src/model.ts'
import { fmt, itemNumber, type Tool } from './labels.ts'

// The drawing surface. The plan lives in the editor; this component turns
// pointer gestures into new plans and paints the current one. What is still
// being drawn (a half-made boundary, a rubber rectangle) stays in here until
// it is finished.

interface Props {
  plan: Plan
  coverage: Coverage
  showCoverage: boolean
  tool: Tool
  selectedId: string | null
  /** Changes when the view should be fitted to the plan again. */
  fitKey: number
  onSelect(id: string | null): void
  onTool(tool: Tool): void
  /** Called once before a gesture's first change, for undo. */
  onGesture(): void
  onPlan(plan: Plan): void
  onDragging(active: boolean): void
}

interface Handle extends Point { name: string }

type Drag =
  | { type: 'pan'; sx: number; sy: number; ox: number; oy: number }
  | { type: 'item'; start: Point; original: Item; moved: boolean }
  | { type: 'handle'; id: string; name: string; moved: boolean }
  | { type: 'vertex'; index: number; moved: boolean }
  | { type: 'rect'; start: Point; end: Point }

const COLORS = {
  paper: '#f5f2ea', yard: '#fbfaf5', gridFine: 'rgba(60, 70, 60, 0.07)', gridBold: 'rgba(60, 70, 60, 0.16)',
  ink: '#26302b', muted: '#6c7770', accent: '#d9730d', boundary: '#3d4a42',
  once: [52, 140, 219, 97], twice: [28, 78, 170, 140], drip: [34, 160, 100, 128], dry: [214, 69, 65, 102]
} as const

const HIT = 9 // pixels within which a click counts as on a thing

const clamp = (value: number, [low, high]: readonly [number, number]) => Math.max(low, Math.min(high, value))
const snap = (value: number) => Math.round(value * 10) / 10
const snapPoint = (p: Point): Point => ({ x: snap(p.x), y: snap(p.y) })
const rad = (degrees: number) => degrees * Math.PI / 180
const polar = (center: Point, r: number, degrees: number): Point =>
  ({ x: center.x + r * Math.cos(rad(degrees)), y: center.y + r * Math.sin(rad(degrees)) })
const angleTo = (from: Point, to: Point) => Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI
/** The difference between two directions, in -180..180. */
const turn = (a: number, b: number) => ((a - b + 540) % 360 + 360) % 360 - 180

function handlesOf(item: Item): Handle[] {
  switch (item.kind) {
    case 'tree': return [{ name: 'canopy', x: item.x + item.canopy, y: item.y }]
    case 'shrub': return [{ name: 'r', x: item.x + item.r, y: item.y }]
    case 'obstacle': return [{ name: 'size', x: item.x + item.w, y: item.y + item.h }]
    case 'sprinkler': {
      const out: Handle[] = [{ name: 'reach', ...polar(item, item.r, item.dir) }]
      if (item.sweep < 360) {
        out.push({ name: 'edge', ...polar(item, item.r * 0.6, item.dir - item.sweep / 2) })
        out.push({ name: 'edge', ...polar(item, item.r * 0.6, item.dir + item.sweep / 2) })
      }
      return out
    }
    case 'drip': return item.pts.map((p, i) => ({ name: 'pt:' + i, ...p }))
  }
}

function dragHandle(item: Item, name: string, to: Point): Item {
  switch (item.kind) {
    case 'tree': return { ...item, canopy: clamp(snap(dist(item, to)), LIMITS.canopy) }
    case 'shrub': return { ...item, r: clamp(snap(dist(item, to)), LIMITS.shrub) }
    case 'obstacle': return { ...item, w: clamp(snap(to.x - item.x), LIMITS.side), h: clamp(snap(to.y - item.y), LIMITS.side) }
    case 'sprinkler': {
      const angle = angleTo(item, to)
      if (name === 'edge') {
        const sweep = Math.round(Math.abs(turn(angle, item.dir)) * 2 / 5) * 5
        return { ...item, sweep: sweep >= 355 ? 360 : clamp(sweep, LIMITS.sweep) }
      }
      // The direction settles on the eight compass points when it comes near one.
      const compass = Math.round(angle / 45) * 45
      const dir = Math.abs(turn(angle, compass)) < 4 ? compass : Math.round(angle)
      return { ...item, r: clamp(snap(dist(item, to)), LIMITS.reach), dir: ((dir % 360) + 360) % 360 }
    }
    case 'drip': {
      const index = Number(name.slice(3))
      return { ...item, pts: item.pts.map((p, i) => (i === index ? snapPoint(to) : p)) }
    }
  }
}

function moved(item: Item, dx: number, dy: number): Item {
  if (item.kind === 'drip') return { ...item, pts: item.pts.map(p => ({ x: snap(p.x + dx), y: snap(p.y + dy) })) }
  return { ...item, x: snap(item.x + dx), y: snap(item.y + dy) }
}

/** Near-duplicate neighbours out: a double click leaves two points in one place. */
function tidy(points: Point[], closed: boolean): Point[] {
  const out: Point[] = []
  for (const p of points) if (out.length === 0 || dist(out[out.length - 1], p) > 0.05) out.push(p)
  if (closed && out.length > 1 && dist(out[0], out[out.length - 1]) <= 0.05) out.pop()
  return out
}

const HINTS: Record<Tool, string> = {
  select: 'Щракни върху обект, за да го избереш, и го влачи, за да го преместиш. Влаченето на празно място мести изгледа, колелцето приближава.',
  boundary: 'Щракай по ъглите на двора. Затвори с щракване върху първата точка или с Enter.',
  tree: 'Щракни там, където е дървото. Esc връща към Избор.',
  shrub: 'Щракни там, където е храстът. Esc връща към Избор.',
  obstacle: 'Влачи, за да очертаеш постройка, пътека или друго, което не се полива.',
  sprinkler: 'Щракни там, където ще стои разпръсквачът. После нагласи обхвата и посоката с дръжките.',
  drip: 'Щракай по трасето на капковия маркуч. Завърши с двойно щракване или с Enter.'
}

export function PlanCanvas(props: Props) {
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const live = useRef(props)
  live.current = props

  const view = useRef({ scale: 30, ox: 60, oy: 60 })
  const size = useRef({ w: 0, h: 0 })
  const drag = useRef<Drag | null>(null)
  const draft = useRef<Point[]>([]) // a boundary or drip line being drawn
  const cursor = useRef<Point | null>(null)
  const vertex = useRef<number | null>(null) // the selected corner of the boundary
  const spaceHeld = useRef(false)
  const image = useRef<{ of: Coverage; canvas: HTMLCanvasElement } | null>(null)
  const frame = useRef(0)
  const [readout, setReadout] = useState('')
  const [panning, setPanning] = useState(false)
  const [drawing, setDrawing] = useState(false)

  const toWorld = (sx: number, sy: number): Point =>
    ({ x: (sx - view.current.ox) / view.current.scale, y: (sy - view.current.oy) / view.current.scale })
  const px = (pixels: number) => pixels / view.current.scale

  function schedule() {
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(draw)
  }

  function fit() {
    const { plan } = live.current
    const { w, h } = size.current
    if (w === 0 || h === 0) return
    const points: Point[] = [...plan.boundary]
    for (const item of plan.items) {
      if (item.kind === 'drip') points.push(...item.pts)
      else if (item.kind === 'obstacle') points.push(item, { x: item.x + item.w, y: item.y + item.h })
      else points.push(item)
    }
    // An empty plan opens on a 30 by 20 metre patch.
    if (points.length === 0) points.push({ x: 0, y: 0 }, { x: 30, y: 20 })
    const xs = points.map(p => p.x), ys = points.map(p => p.y)
    const minX = Math.min(...xs), minY = Math.min(...ys)
    const width = Math.max(Math.max(...xs) - minX, 5), height = Math.max(Math.max(...ys) - minY, 5)
    const scale = Math.max(2, Math.min(200, Math.min((w - 120) / width, (h - 120) / height)))
    view.current = { scale, ox: (w - width * scale) / 2 - minX * scale, oy: (h - height * scale) / 2 - minY * scale }
    schedule()
  }

  // ---- painting ----

  function coverageImage(coverage: Coverage): HTMLCanvasElement | null {
    if (coverage.cols === 0) return null
    if (image.current?.of === coverage) return image.current.canvas
    const element = image.current?.canvas ?? document.createElement('canvas')
    element.width = coverage.cols
    element.height = coverage.rows
    const context = element.getContext('2d')!
    const data = context.createImageData(coverage.cols, coverage.rows)
    for (let i = 0; i < coverage.counts.length; i++) {
      const state = cellState(coverage, i)
      if (state === 'out' || state === 'ground') continue
      data.data.set(COLORS[state], i * 4)
    }
    context.putImageData(data, 0, 0)
    image.current = { of: coverage, canvas: element }
    return element
  }

  function draw() {
    const element = canvas.current
    if (!element) return
    const { plan, coverage, showCoverage, selectedId, tool } = live.current
    const { scale, ox, oy } = view.current
    const { w, h } = size.current
    const dpr = window.devicePixelRatio || 1
    const ctx = element.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = COLORS.paper
    ctx.fillRect(0, 0, w, h)
    const S = (p: Point): Point => ({ x: ox + p.x * scale, y: oy + p.y * scale })
    const path = (points: Point[], close: boolean) => {
      ctx.beginPath()
      points.forEach((p, i) => { const s = S(p); if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y) })
      if (close) ctx.closePath()
    }
    const label = (text: string, at: Point, color: string = COLORS.ink) => {
      ctx.font = '12px system-ui, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const width = ctx.measureText(text).width + 8
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
      ctx.beginPath()
      ctx.roundRect(at.x - width / 2, at.y - 9, width, 18, 4)
      ctx.fill()
      ctx.fillStyle = color
      ctx.fillText(text, at.x, at.y + 0.5)
    }
    const dot = (at: Point, radius: number, fill: string, stroke: string) => {
      ctx.beginPath()
      ctx.arc(at.x, at.y, radius, 0, Math.PI * 2)
      ctx.fillStyle = fill
      ctx.fill()
      ctx.strokeStyle = stroke
      ctx.lineWidth = 1.5
      ctx.stroke()
    }

    const hasYard = plan.boundary.length >= 3
    if (hasYard) {
      path(plan.boundary, true)
      ctx.fillStyle = COLORS.yard
      ctx.fill()
    }

    // The grid: a line each metre once they are far enough apart, bolder each five or ten.
    const step = scale >= 14 ? 1 : scale >= 5 ? 5 : 10
    const bold = step === 1 ? 5 : step === 5 ? 10 : 50
    const first = toWorld(0, 0), last = toWorld(w, h)
    ctx.lineWidth = 1
    for (let x = Math.ceil(first.x / step) * step; x <= last.x; x += step) {
      ctx.strokeStyle = x % bold === 0 ? COLORS.gridBold : COLORS.gridFine
      ctx.beginPath(); ctx.moveTo(Math.round(ox + x * scale) + 0.5, 0); ctx.lineTo(Math.round(ox + x * scale) + 0.5, h); ctx.stroke()
    }
    for (let y = Math.ceil(first.y / step) * step; y <= last.y; y += step) {
      ctx.strokeStyle = y % bold === 0 ? COLORS.gridBold : COLORS.gridFine
      ctx.beginPath(); ctx.moveTo(0, Math.round(oy + y * scale) + 0.5); ctx.lineTo(w, Math.round(oy + y * scale) + 0.5); ctx.stroke()
    }

    const picture = showCoverage ? coverageImage(coverage) : null
    if (picture) {
      // Cut to the yard's outline, so the grid's steps do not show along a slanted side.
      ctx.save()
      path(plan.boundary, true)
      ctx.clip()
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(picture, ox + coverage.x0 * scale, oy + coverage.y0 * scale, coverage.cols * coverage.cell * scale, coverage.rows * coverage.cell * scale)
      ctx.restore()
    }

    const selected = (item: Item) => item.id === selectedId

    for (const item of plan.items) {
      if (item.kind !== 'obstacle') continue
      const a = S(item)
      ctx.fillStyle = 'rgba(120, 124, 120, 0.55)'
      ctx.fillRect(a.x, a.y, item.w * scale, item.h * scale)
      ctx.strokeStyle = selected(item) ? COLORS.accent : '#5c615c'
      ctx.lineWidth = selected(item) ? 2 : 1
      ctx.strokeRect(a.x, a.y, item.w * scale, item.h * scale)
    }

    if (hasYard) {
      path(plan.boundary, true)
      ctx.strokeStyle = COLORS.boundary
      ctx.lineWidth = 2
      ctx.stroke()
      plan.boundary.forEach((a, i) => {
        const b = plan.boundary[(i + 1) % plan.boundary.length]
        if (dist(a, b) * scale < 70) return
        label(fmt(dist(a, b)) + ' м', S({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }), COLORS.muted)
      })
    }

    for (const item of plan.items) {
      if (item.kind === 'drip') {
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        if (selected(item) || !showCoverage) {
          path(item.pts, false)
          ctx.strokeStyle = 'rgba(34, 160, 100, 0.25)'
          ctx.lineWidth = Math.max(2, item.width * scale)
          ctx.stroke()
        }
        path(item.pts, false)
        ctx.strokeStyle = selected(item) ? COLORS.accent : '#17794a'
        ctx.lineWidth = 2.5
        ctx.setLineDash([2, 6])
        ctx.stroke()
        ctx.setLineDash([])
        ctx.lineCap = 'butt'
      } else if (item.kind === 'tree') {
        const c = S(item)
        ctx.beginPath()
        ctx.arc(c.x, c.y, item.canopy * scale, 0, Math.PI * 2)
        ctx.fillStyle = 'rgba(70, 140, 70, 0.22)'
        ctx.fill()
        ctx.strokeStyle = selected(item) ? COLORS.accent : 'rgba(40, 100, 45, 0.8)'
        ctx.lineWidth = selected(item) ? 2 : 1.2
        ctx.setLineDash([6, 4])
        ctx.stroke()
        ctx.setLineDash([])
        dot(c, Math.max(3, item.trunk * scale), '#7a5230', '#4d3220')
      } else if (item.kind === 'shrub') {
        const c = S(item)
        dot(c, Math.max(3, item.r * scale), 'rgba(46, 110, 60, 0.75)', selected(item) ? COLORS.accent : '#1f5230')
      }
    }

    for (const item of plan.items) {
      if (item.kind !== 'sprinkler') continue
      const c = S(item)
      ctx.beginPath()
      if (item.sweep >= 360) ctx.arc(c.x, c.y, item.r * scale, 0, Math.PI * 2)
      else {
        ctx.moveTo(c.x, c.y)
        ctx.arc(c.x, c.y, item.r * scale, rad(item.dir - item.sweep / 2), rad(item.dir + item.sweep / 2))
        ctx.closePath()
      }
      ctx.strokeStyle = selected(item) ? COLORS.accent : 'rgba(28, 78, 170, 0.75)'
      ctx.lineWidth = selected(item) ? 2 : 1
      ctx.stroke()
      const report = coverage.sprinklers[item.id]
      const troubled = !!report && report.target > 0 && report.blocked / report.target > 0.03
      dot(c, 5, troubled ? '#d64541' : '#1c4eaa', '#ffffff')
      ctx.font = '600 11px system-ui, sans-serif'
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = COLORS.ink
      ctx.fillText(String(itemNumber(plan, item)), c.x + 8, c.y - 8)
    }

    // What is being drawn right now.
    const points = draft.current
    if (points.length > 0) {
      const tip = cursor.current ? snapPoint(cursor.current) : points[points.length - 1]
      path([...points, tip], false)
      ctx.strokeStyle = COLORS.accent
      ctx.lineWidth = 2
      ctx.setLineDash([6, 4])
      ctx.stroke()
      ctx.setLineDash([])
      points.forEach((p, i) => dot(S(p), i === 0 && tool === 'boundary' && points.length >= 3 ? 7 : 4, '#ffffff', COLORS.accent))
      const from = points[points.length - 1]
      if (dist(from, tip) > 0) label(fmt(dist(from, tip)) + ' м', S({ x: (from.x + tip.x) / 2, y: (from.y + tip.y) / 2 }), COLORS.accent)
    }
    const active = drag.current
    if (active?.type === 'rect') {
      const a = S(active.start), b = S(active.end)
      ctx.strokeStyle = COLORS.accent
      ctx.lineWidth = 2
      ctx.setLineDash([6, 4])
      ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y)
      ctx.setLineDash([])
      label(fmt(Math.abs(active.end.x - active.start.x)) + ' × ' + fmt(Math.abs(active.end.y - active.start.y)) + ' м', { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, COLORS.accent)
    }

    if (tool === 'select') {
      if (hasYard) plan.boundary.forEach((p, i) => dot(S(p), 4.5, i === vertex.current ? COLORS.accent : '#ffffff', COLORS.boundary))
      const item = plan.items.find(selected)
      if (item) {
        for (const handle of handlesOf(item)) dot(S(handle), 6, '#ffffff', COLORS.accent)
        if (item.kind === 'sprinkler') label(fmt(item.r) + ' м', S(polar(item, item.r / 2, item.dir)), COLORS.accent)
      }
    }

    // A scale bar, in a round number of metres.
    const metres = [0.5, 1, 2, 5, 10, 20, 50, 100, 200].find(m => m * scale >= 60) ?? 500
    const barX = w - 20 - metres * scale, barY = h - 22
    ctx.strokeStyle = COLORS.ink
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(barX, barY - 4); ctx.lineTo(barX, barY); ctx.lineTo(barX + metres * scale, barY); ctx.lineTo(barX + metres * scale, barY - 4)
    ctx.stroke()
    ctx.font = '12px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'bottom'
    ctx.fillStyle = COLORS.ink
    ctx.fillText(fmt(metres) + ' м', barX + metres * scale / 2, barY - 4)
  }

  // ---- finding what is under the pointer ----

  function itemAt(p: Point): Item | null {
    const { plan } = live.current
    const reach = px(HIT)
    const find = (test: (item: Item) => boolean) => plan.items.findLast(test) ?? null
    return find(i => i.kind === 'sprinkler' && dist(i, p) <= reach)
      ?? find(i => i.kind === 'drip' && distToPolyline(p, i.pts) <= Math.max(reach, i.width / 2))
      ?? find(i => i.kind === 'shrub' && dist(i, p) <= Math.max(reach, i.r))
      ?? find(i => i.kind === 'tree' && dist(i, p) <= Math.max(reach, i.trunk))
      ?? find(i => i.kind === 'obstacle' && pointInRect(p, i))
      ?? find(i => i.kind === 'tree' && dist(i, p) <= i.canopy)
  }

  // ---- changing the plan ----

  const replace = (item: Item) => {
    const { plan, onPlan } = live.current
    onPlan({ ...plan, items: plan.items.map(other => (other.id === item.id ? item : other)) })
  }

  function place(kind: 'tree' | 'shrub' | 'sprinkler', at: Point) {
    const { plan, onGesture, onPlan, onSelect } = live.current
    const base = { id: newId(kind), ...snapPoint(at) }
    // A new one takes after the last of its kind: a row of like sprinklers is set once.
    const like = plan.items.findLast(other => other.kind === kind)
    let item: Item
    if (kind === 'tree') item = { ...DEFAULTS.tree, ...(like?.kind === 'tree' ? { canopy: like.canopy, trunk: like.trunk } : {}), ...base, kind }
    else if (kind === 'shrub') item = { ...DEFAULTS.shrub, ...(like?.kind === 'shrub' ? { r: like.r } : {}), ...base, kind }
    else item = { ...DEFAULTS.sprinkler, ...(like?.kind === 'sprinkler' ? { r: like.r, dir: like.dir, sweep: like.sweep } : {}), ...base, kind }
    onGesture()
    onPlan({ ...plan, items: [...plan.items, item] })
    onSelect(item.id)
  }

  function setDraft(points: Point[]) {
    draft.current = points
    setDrawing(points.length > 0)
    schedule()
  }

  function finishDraft() {
    const { plan, tool, onGesture, onPlan, onSelect, onTool } = live.current
    if (tool === 'boundary') {
      const points = tidy(draft.current, true)
      if (points.length < 3) return
      onGesture()
      onPlan({ ...plan, boundary: points })
      setDraft([])
      onTool('select')
    } else if (tool === 'drip') {
      const points = tidy(draft.current, false)
      if (points.length < 2) return
      const like = plan.items.findLast((other): other is Drip => other.kind === 'drip')
      const item: Drip = { id: newId('drip'), kind: 'drip', pts: points, width: like?.width ?? DEFAULTS.drip.width }
      onGesture()
      onPlan({ ...plan, items: [...plan.items, item] })
      onSelect(item.id)
      setDraft([])
    }
  }

  function removeSelection() {
    const { plan, selectedId, onGesture, onPlan, onSelect } = live.current
    if (vertex.current !== null) {
      if (plan.boundary.length <= 3) return
      const index = vertex.current
      onGesture()
      onPlan({ ...plan, boundary: plan.boundary.filter((_, i) => i !== index) })
      vertex.current = null
    } else if (selectedId) {
      onGesture()
      onPlan({ ...plan, items: plan.items.filter(item => item.id !== selectedId) })
      onSelect(null)
    }
  }

  // ---- the pointer ----

  const local = (event: { clientX: number; clientY: number }) => {
    const box = canvas.current!.getBoundingClientRect()
    return { sx: event.clientX - box.left, sy: event.clientY - box.top }
  }

  function begin(next: Drag) {
    drag.current = next
    if (next.type === 'pan') setPanning(true)
  }

  function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    const { sx, sy } = local(event)
    const p = toWorld(sx, sy)
    const { plan, tool, selectedId, onSelect } = live.current
    event.currentTarget.setPointerCapture(event.pointerId)
    if (event.button === 1 || (event.button === 0 && spaceHeld.current)) {
      begin({ type: 'pan', sx, sy, ox: view.current.ox, oy: view.current.oy })
      return
    }
    if (event.button !== 0) return

    if (tool === 'select') {
      const reach = px(HIT)
      const current = plan.items.find(item => item.id === selectedId)
      const handle = current && handlesOf(current).find(candidate => dist(candidate, p) <= reach)
      if (current && handle) {
        begin({ type: 'handle', id: current.id, name: handle.name, moved: false })
        return
      }
      const corner = plan.boundary.findIndex(candidate => dist(candidate, p) <= reach)
      if (plan.boundary.length >= 3 && corner >= 0) {
        vertex.current = corner
        onSelect(null)
        begin({ type: 'vertex', index: corner, moved: false })
        schedule()
        return
      }
      vertex.current = null
      const item = itemAt(p)
      if (item) {
        onSelect(item.id)
        begin({ type: 'item', start: p, original: item, moved: false })
      } else {
        onSelect(null)
        begin({ type: 'pan', sx, sy, ox: view.current.ox, oy: view.current.oy })
      }
      schedule()
      return
    }

    if (tool === 'boundary' || tool === 'drip') {
      const points = draft.current
      if (tool === 'boundary' && points.length >= 3 && dist(points[0], p) <= px(HIT + 3)) finishDraft()
      else setDraft([...points, snapPoint(p)])
      return
    }
    if (tool === 'obstacle') {
      begin({ type: 'rect', start: snapPoint(p), end: snapPoint(p) })
      return
    }
    place(tool, p)
  }

  function onPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    const { sx, sy } = local(event)
    const p = toWorld(sx, sy)
    cursor.current = p
    setReadout(fmt(snap(p.x)) + ' ; ' + fmt(snap(p.y)) + ' м')
    const active = drag.current
    const { plan, onGesture, onPlan, onDragging } = live.current
    if (!active) {
      if (draft.current.length > 0) schedule()
      return
    }
    if (active.type === 'pan') {
      view.current = { ...view.current, ox: active.ox + sx - active.sx, oy: active.oy + sy - active.sy }
    } else if (active.type === 'rect') {
      active.end = snapPoint(p)
    } else {
      // A press that barely moves is a click, not a drag.
      if (!active.moved) {
        if (active.type === 'item' && dist(active.start, p) < px(3)) return
        active.moved = true
        onGesture()
        onDragging(true)
      }
      if (active.type === 'item') replace(moved(active.original, p.x - active.start.x, p.y - active.start.y))
      else if (active.type === 'vertex') onPlan({ ...plan, boundary: plan.boundary.map((corner, i) => (i === active.index ? snapPoint(p) : corner)) })
      else {
        const item = plan.items.find(candidate => candidate.id === active.id)
        if (item) replace(dragHandle(item, active.name, p))
      }
    }
    schedule()
  }

  function onPointerUp() {
    const active = drag.current
    drag.current = null
    setPanning(false)
    if (!active) return
    const { plan, onGesture, onPlan, onSelect, onDragging } = live.current
    if (active.type === 'rect') {
      let x = Math.min(active.start.x, active.end.x), y = Math.min(active.start.y, active.end.y)
      let w = Math.abs(active.end.x - active.start.x), h = Math.abs(active.end.y - active.start.y)
      // A plain click drops one of the usual size around the point.
      if (w < 0.3 || h < 0.3) {
        w = DEFAULTS.obstacle.w; h = DEFAULTS.obstacle.h
        x = snap(active.start.x - w / 2); y = snap(active.start.y - h / 2)
      }
      const item: Item = { id: newId('obstacle'), kind: 'obstacle', x, y, w: snap(w), h: snap(h) }
      onGesture()
      onPlan({ ...plan, items: [...plan.items, item] })
      onSelect(item.id)
    } else if (active.type !== 'pan' && active.moved) {
      onDragging(false)
    }
    schedule()
  }

  function onDoubleClick(event: React.MouseEvent<HTMLCanvasElement>) {
    const { plan, tool, onGesture, onPlan } = live.current
    if (tool === 'boundary' || tool === 'drip') {
      finishDraft()
      return
    }
    if (tool !== 'select' || plan.boundary.length < 3) return
    // On an edge of the boundary: a new corner there.
    const { sx, sy } = local(event)
    const p = toWorld(sx, sy)
    if (itemAt(p)) return
    const count = plan.boundary.length
    for (let i = 0; i < count; i++) {
      const a = plan.boundary[i], b = plan.boundary[(i + 1) % count]
      if (distToSegment(p, a, b) > px(HIT) || dist(a, p) <= px(HIT) || dist(b, p) <= px(HIT)) continue
      onGesture()
      onPlan({ ...plan, boundary: [...plan.boundary.slice(0, i + 1), snapPoint(p), ...plan.boundary.slice(i + 1)] })
      vertex.current = i + 1
      return
    }
  }

  // ---- wiring ----

  useEffect(() => {
    const element = canvas.current!, holder = wrap.current!
    const resize = () => {
      const firstTime = size.current.w === 0
      const box = holder.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      size.current = { w: box.width, h: box.height }
      element.width = Math.round(box.width * dpr)
      element.height = Math.round(box.height * dpr)
      if (firstTime) fit()
      else draw()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(holder)

    // React listens to the wheel passively, and zooming has to stop the page scrolling.
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const { sx, sy } = local(event)
      const before = toWorld(sx, sy)
      const scale = Math.max(2, Math.min(400, view.current.scale * Math.exp(-event.deltaY * 0.0015)))
      view.current = { scale, ox: sx - before.x * scale, oy: sy - before.y * scale }
      schedule()
    }
    element.addEventListener('wheel', wheel, { passive: false })

    const typing = (target: EventTarget | null) => target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)
    const keydown = (event: KeyboardEvent) => {
      if (typing(event.target)) return
      const { tool, selectedId, onTool, onSelect } = live.current
      if (event.key === ' ') { spaceHeld.current = true; event.preventDefault() }
      else if (event.key === 'Enter') finishDraft()
      else if (event.key === 'Escape') {
        if (draft.current.length > 0) setDraft([])
        else if (tool !== 'select') onTool('select')
        else if (selectedId) onSelect(null)
        vertex.current = null
        schedule()
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        if (draft.current.length > 0) setDraft(draft.current.slice(0, -1))
        else removeSelection()
      }
    }
    const keyup = (event: KeyboardEvent) => { if (event.key === ' ') spaceHeld.current = false }
    window.addEventListener('keydown', keydown)
    window.addEventListener('keyup', keyup)
    return () => {
      observer.disconnect()
      element.removeEventListener('wheel', wheel)
      window.removeEventListener('keydown', keydown)
      window.removeEventListener('keyup', keyup)
      cancelAnimationFrame(frame.current)
    }
    // Everything inside reads the latest props through `live`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // A line half drawn belongs to the tool that started it.
  useEffect(() => {
    setDraft([])
    vertex.current = null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.tool])

  useEffect(() => {
    if (props.selectedId) vertex.current = null
  }, [props.selectedId])

  useEffect(() => {
    fit()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.fitKey])

  useEffect(schedule)

  let hint = HINTS[props.tool]
  if (props.tool === 'boundary' && !drawing && props.plan.boundary.length >= 3) hint = 'Дворът вече има граница. Нова, начертана оттук, ще я замени, щом я затвориш. Ъглите на сегашната се местят с Избор.'
  if (props.tool === 'select' && props.plan.boundary.length < 3) hint = 'Започни с Граница: щракай по ъглите на двора, за да го очертаеш.'

  return (
    <div className="stage" ref={wrap}>
      <canvas
        ref={canvas}
        style={{ cursor: panning ? 'grabbing' : props.tool === 'select' ? 'default' : 'crosshair' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => { cursor.current = null; setReadout(''); schedule() }}
        onDoubleClick={onDoubleClick}
        onContextMenu={event => event.preventDefault()}
      />
      <div className="hint">{hint}</div>
      {readout && <div className="readout">{readout}</div>}
      <button className="fit" onClick={fit} title="Покажи целия двор">Целият двор</button>
    </div>
  )
}
