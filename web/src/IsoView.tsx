import { useEffect, useRef, useState } from 'react'
import { dist, type Coverage, type Plan, type Point } from '../../core/src/model.ts'
import { itemNumber, metres } from './labels.ts'
import { useT } from './i18n.ts'
import { coveragePicture } from './coveragePicture.ts'

// The plan seen from a corner, for looking at rather than editing. The ground
// is the plan itself, turned and flattened (so the coverage picture and the
// sprinklers' circles are drawn through one transform); trees, shrubs and
// obstacles rise from it by their heights, painted from the back forwards.

interface Props { plan: Plan; coverage: Coverage; showCoverage: boolean }

const FLAT = 0.5 // how much the ground is squashed
const RISE = 0.866 // how much of a metre of height shows

const COLORS = {
  paper: '#f5f2ea', yard: '#fbfaf5', slab: '#cfcab8', grid: 'rgba(60, 70, 60, 0.09)', boundary: '#3d4a42',
  ink: '#26302b', muted: '#6c7770'
} as const

function points(plan: Plan): Point[] {
  const out: Point[] = [...plan.boundary]
  for (const item of plan.items) {
    if (item.kind === 'drip') out.push(...item.pts)
    else if (item.kind === 'obstacle') out.push(item, { x: item.x + item.w, y: item.y + item.h })
    else out.push(item)
  }
  return out.length > 0 ? out : [{ x: 0, y: 0 }, { x: 30, y: 20 }]
}

export function IsoView(props: Props) {
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const live = useRef(props)
  live.current = props
  const t = useT()
  const [quarter, setQuarter] = useState(0)
  const turned = useRef(0)
  turned.current = quarter
  const view = useRef({ scale: 30, ox: 0, oy: 0 })
  const size = useRef({ w: 0, h: 0 })
  const drag = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null)
  const frame = useRef(0)
  const [panning, setPanning] = useState(false)

  /** The plan's middle, which the view turns about, and the turn itself. */
  function frameOf(plan: Plan) {
    const all = points(plan)
    const xs = all.map(p => p.x), ys = all.map(p => p.y)
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2
    const angle = (45 + 90 * turned.current) * Math.PI / 180
    return { cx, cy, cos: Math.cos(angle), sin: Math.sin(angle) }
  }

  function schedule() {
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(draw)
  }

  function fit() {
    const { plan } = live.current
    const { w, h } = size.current
    if (w === 0 || h === 0) return
    const f = frameOf(plan)
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
    const take = (p: Point, z: number) => {
      const u = (p.x - f.cx) * f.cos - (p.y - f.cy) * f.sin, v = (p.x - f.cx) * f.sin + (p.y - f.cy) * f.cos
      minX = Math.min(minX, u); maxX = Math.max(maxX, u)
      minY = Math.min(minY, v * FLAT - z * RISE); maxY = Math.max(maxY, v * FLAT)
    }
    for (const p of points(plan)) take(p, 0)
    for (const item of plan.items) {
      if (item.kind === 'tree' || item.kind === 'shrub') take(item, item.height)
      else if (item.kind === 'obstacle') take({ x: item.x + item.w / 2, y: item.y + item.h / 2 }, item.height)
    }
    const scale = Math.max(2, Math.min(200, Math.min((w - 100) / Math.max(maxX - minX, 5), (h - 120) / Math.max(maxY - minY, 5))))
    view.current = { scale, ox: w / 2 - (minX + maxX) / 2 * scale, oy: h / 2 - (minY + maxY) / 2 * scale }
    schedule()
  }

  function draw() {
    const element = canvas.current
    if (!element) return
    const { plan, coverage, showCoverage } = live.current
    const { scale, ox, oy } = view.current
    const { w, h } = size.current
    const f = frameOf(plan)
    const dpr = window.devicePixelRatio || 1
    const ctx = element.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = COLORS.paper
    ctx.fillRect(0, 0, w, h)

    /** How near the viewer a point of the ground is: what is nearer is painted later. */
    const depth = (p: Point) => (p.x - f.cx) * f.sin + (p.y - f.cy) * f.cos
    const P = (p: Point, z = 0): Point => ({
      x: ox + scale * ((p.x - f.cx) * f.cos - (p.y - f.cy) * f.sin),
      y: oy + scale * (depth(p) * FLAT - z * RISE)
    })
    // The same as P for z = 0, as a matrix: shapes drawn through it in metres land on the ground.
    const a = scale * f.cos, b = scale * FLAT * f.sin, c = -scale * f.sin, d = scale * FLAT * f.cos
    const onGround = (build: () => void) => {
      ctx.save()
      ctx.transform(a, b, c, d, ox - a * f.cx - c * f.cy, oy - b * f.cx - d * f.cy)
      build()
      ctx.restore()
    }
    /** A path laid on the ground; stroked or filled afterwards it keeps an even line. */
    const groundPath = (build: () => void) => onGround(() => { ctx.beginPath(); build() })
    const path = (corners: Point[], z = 0, dy = 0) => {
      ctx.beginPath()
      corners.forEach((corner, i) => { const s = P(corner, z); if (i === 0) ctx.moveTo(s.x, s.y + dy); else ctx.lineTo(s.x, s.y + dy) })
      ctx.closePath()
    }
    const label = (text: string, at: Point, color: string = COLORS.muted) => {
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

    const hasYard = plan.boundary.length >= 3
    if (hasYard) {
      // The yard as a slab: its outline once lower for the edge, then the top.
      path(plan.boundary, 0, 9)
      ctx.fillStyle = COLORS.slab
      ctx.fill()
      path(plan.boundary)
      ctx.fillStyle = COLORS.yard
      ctx.fill()

      ctx.save()
      path(plan.boundary)
      ctx.clip()
      const xs = plan.boundary.map(p => p.x), ys = plan.boundary.map(p => p.y)
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
      const step = scale >= 14 ? 1 : scale >= 5 ? 5 : 10
      ctx.strokeStyle = COLORS.grid
      ctx.lineWidth = 1
      ctx.beginPath()
      for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) { const p = P({ x, y: y0 }), q = P({ x, y: y1 }); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y) }
      for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) { const p = P({ x: x0, y }), q = P({ x: x1, y }); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y) }
      ctx.stroke()
      const picture = showCoverage ? coveragePicture(coverage) : null
      if (picture) {
        onGround(() => {
          ctx.imageSmoothingEnabled = false
          ctx.drawImage(picture, coverage.x0, coverage.y0, coverage.cols * coverage.cell, coverage.rows * coverage.cell)
        })
      }
      ctx.restore()

      path(plan.boundary)
      ctx.strokeStyle = COLORS.boundary
      ctx.lineWidth = 2
      ctx.stroke()
    }

    // What lies flat: drip lines, the sprinklers' arcs, and a shadow under each plant.
    for (const item of plan.items) {
      if (item.kind === 'drip') {
        ctx.beginPath()
        item.pts.forEach((p, i) => { const s = P(p); if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y) })
        ctx.strokeStyle = '#17794a'
        ctx.lineWidth = 2.5
        ctx.setLineDash([2, 6])
        ctx.lineCap = 'round'
        ctx.stroke()
        ctx.setLineDash([])
        ctx.lineCap = 'butt'
      } else if (item.kind === 'sprinkler') {
        groundPath(() => {
          if (item.sweep >= 360) ctx.arc(item.x, item.y, item.r, 0, Math.PI * 2)
          else {
            const from = (item.dir - item.sweep / 2) * Math.PI / 180, to = (item.dir + item.sweep / 2) * Math.PI / 180
            ctx.moveTo(item.x, item.y)
            ctx.arc(item.x, item.y, item.r, from, to)
            ctx.closePath()
          }
        })
        ctx.strokeStyle = 'rgba(28, 78, 170, 0.7)'
        ctx.lineWidth = 1
        ctx.stroke()
      } else if (item.kind === 'tree' || item.kind === 'shrub') {
        const radius = item.kind === 'tree' ? item.canopy : item.r
        groundPath(() => ctx.arc(item.x, item.y, radius, 0, Math.PI * 2))
        ctx.fillStyle = 'rgba(30, 40, 30, 0.13)'
        ctx.fill()
      }
    }

    // What stands up, from the back forwards.
    const standing: { depth: number; paint(): void }[] = []
    /** A rounded mass, like a crown or a bush: wide as `radius`, tall as `tall`, resting at height `foot`. */
    const blob = (at: Point, radius: number, foot: number, tall: number, light: string, dark: string) => {
      const middle = P(at, foot + tall / 2)
      const rx = Math.max(3, radius * scale), ry = Math.max(3, Math.hypot(radius * FLAT, tall / 2 * RISE) * scale)
      const shade = ctx.createRadialGradient(middle.x - rx * 0.35, middle.y - ry * 0.45, Math.min(rx, ry) * 0.1, middle.x, middle.y, Math.max(rx, ry))
      shade.addColorStop(0, light)
      shade.addColorStop(1, dark)
      ctx.beginPath()
      ctx.ellipse(middle.x, middle.y, rx, ry, 0, 0, Math.PI * 2)
      ctx.fillStyle = shade
      ctx.fill()
      ctx.strokeStyle = 'rgba(20, 60, 30, 0.55)'
      ctx.lineWidth = 1
      ctx.stroke()
    }

    for (const item of plan.items) {
      if (item.kind === 'tree') {
        standing.push({
          depth: depth(item),
          paint() {
            // The crown takes the top of the tree, no taller than it is wide; the trunk reaches into it.
            const crown = Math.min(item.height, item.canopy * 2, Math.max(item.height * 0.6, 0.3))
            const foot = item.height - crown
            const base = P(item), top = P(item, foot + crown * 0.4)
            const half = Math.max(1.5, item.trunk * scale)
            ctx.fillStyle = '#7a5230'
            ctx.fillRect(base.x - half, top.y, half * 2, base.y - top.y)
            ctx.beginPath()
            ctx.ellipse(base.x, base.y, half, half * FLAT, 0, 0, Math.PI * 2)
            ctx.fill()
            ctx.globalAlpha = 0.85
            blob(item, item.canopy, foot, crown, '#8fca78', '#3d7d3a')
            ctx.globalAlpha = 1
          }
        })
      } else if (item.kind === 'shrub') {
        standing.push({ depth: depth(item), paint: () => blob(item, item.r, 0, item.height, '#6fae6c', '#2a6638') })
      } else if (item.kind === 'obstacle') {
        const corners = [{ x: item.x, y: item.y }, { x: item.x + item.w, y: item.y }, { x: item.x + item.w, y: item.y + item.h }, { x: item.x, y: item.y + item.h }]
        const normals = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }]
        standing.push({
          depth: depth({ x: item.x + item.w / 2, y: item.y + item.h / 2 }),
          paint() {
            normals.forEach((normal, i) => {
              // A wall shows when it faces the viewer; the one turned to the right is the lit one.
              if (normal.x * f.sin + normal.y * f.cos <= 0) return
              const from = corners[i], to = corners[(i + 1) % 4]
              const quad = [P(from), P(to), P(to, item.height), P(from, item.height)]
              ctx.beginPath()
              quad.forEach((s, n) => (n === 0 ? ctx.moveTo(s.x, s.y) : ctx.lineTo(s.x, s.y)))
              ctx.closePath()
              ctx.fillStyle = normal.x * f.cos - normal.y * f.sin > 0 ? '#8a8d88' : '#6f726d'
              ctx.fill()
              ctx.strokeStyle = '#4f524e'
              ctx.lineWidth = 1
              ctx.stroke()
            })
            path(corners, item.height)
            ctx.fillStyle = '#a9aca6'
            ctx.fill()
            ctx.strokeStyle = '#4f524e'
            ctx.lineWidth = 1
            ctx.stroke()
          }
        })
      } else if (item.kind === 'sprinkler') {
        standing.push({
          depth: depth(item),
          paint() {
            const base = P(item), head = P(item, 0.12)
            const report = coverage.sprinklers[item.id]
            const troubled = !!report && report.target > 0 && report.blocked / report.target > 0.03
            ctx.strokeStyle = '#2b2f2c'
            ctx.lineWidth = 3
            ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(head.x, head.y); ctx.stroke()
            ctx.beginPath()
            ctx.arc(head.x, head.y, 4.5, 0, Math.PI * 2)
            ctx.fillStyle = troubled ? '#d64541' : '#1c4eaa'
            ctx.fill()
            ctx.strokeStyle = '#ffffff'
            ctx.lineWidth = 1.5
            ctx.stroke()
            ctx.font = '600 11px system-ui, sans-serif'
            ctx.textAlign = 'left'
            ctx.textBaseline = 'middle'
            ctx.fillStyle = COLORS.ink
            ctx.fillText(String(itemNumber(plan, item)), head.x + 7, head.y - 7)
          }
        })
      }
    }
    standing.sort((first, second) => first.depth - second.depth)
    for (const thing of standing) thing.paint()

    if (hasYard) {
      plan.boundary.forEach((from, i) => {
        const to = plan.boundary[(i + 1) % plan.boundary.length]
        const s = P(from), e = P(to)
        if (Math.hypot(e.x - s.x, e.y - s.y) < 70) return
        label(metres(dist(from, to)), { x: (s.x + e.x) / 2, y: (s.y + e.y) / 2 + 9 })
      })
    }
  }

  const local = (event: { clientX: number; clientY: number }) => {
    const box = canvas.current!.getBoundingClientRect()
    return { sx: event.clientX - box.left, sy: event.clientY - box.top }
  }

  useEffect(() => {
    const element = canvas.current!, holder = wrap.current!
    const observer = new ResizeObserver(() => {
      const firstTime = size.current.w === 0
      const box = holder.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      size.current = { w: box.width, h: box.height }
      element.width = Math.round(box.width * dpr)
      element.height = Math.round(box.height * dpr)
      if (firstTime) fit()
      else draw()
    })
    observer.observe(holder)
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const { sx, sy } = local(event)
      const { scale, ox, oy } = view.current
      const next = Math.max(2, Math.min(400, scale * Math.exp(-event.deltaY * 0.0015)))
      view.current = { scale: next, ox: sx - (sx - ox) * next / scale, oy: sy - (sy - oy) * next / scale }
      schedule()
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => {
      observer.disconnect()
      element.removeEventListener('wheel', wheel)
      cancelAnimationFrame(frame.current)
    }
    // Everything inside reads the latest props through `live`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    fit()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quarter])

  useEffect(schedule)

  return (
    <div className="stage" ref={wrap}>
      <canvas
        ref={canvas}
        style={{ cursor: panning ? 'grabbing' : 'grab' }}
        onPointerDown={event => {
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = { ...local(event), ox: view.current.ox, oy: view.current.oy }
          setPanning(true)
        }}
        onPointerMove={event => {
          const from = drag.current
          if (!from) return
          const { sx, sy } = local(event)
          view.current = { ...view.current, ox: from.ox + sx - from.sx, oy: from.oy + sy - from.sy }
          schedule()
        }}
        onPointerUp={() => { drag.current = null; setPanning(false) }}
        onPointerCancel={() => { drag.current = null; setPanning(false) }}
        onContextMenu={event => event.preventDefault()}
      />
      <div className="hint">{t.hints.iso}</div>
      <button className="fit" onClick={fit} title={t.fitTitle}>{t.fit}</button>
      <button className="turn" onClick={() => setQuarter(q => (q + 1) % 4)} title={t.rotateTitle}>{t.rotate}</button>
    </div>
  )
}
