import { useEffect, useMemo, useRef, useState } from 'react'
import { LIMITS, computeCoverage, dist, pointInPolygon, pointInRect, type Coverage, type Item, type Plan } from '../../core/src/model.ts'
import { PlanCanvas } from './PlanCanvas.tsx'
import { IsoView } from './IsoView.tsx'
import { TOOLS, area, itemLabel, metres, percent, type Tool } from './labels.ts'
import { tr, useT } from './i18n.ts'
import { LanguagePicker } from './LanguagePicker.tsx'

/** Where a project is kept: the server for an account, the browser for the demo. */
export interface ProjectStore {
  load(): Promise<{ name: string; plan: Plan }>
  save(data: { name: string; plan: Plan }): Promise<void>
  /** Kept in this browser rather than in an account; the editor says so instead of the save state. */
  local?: boolean
}

type SaveState = 'saved' | 'dirty' | 'saving' | 'error'

interface Warning { text: string; id?: string; ok?: boolean }

function warningsFor(plan: Plan, coverage: Coverage): Warning[] {
  const t = tr().warn
  if (plan.boundary.length < 3) return [{ text: t.drawBoundary }]
  const out: Warning[] = []
  const obstacles = plan.items.filter(item => item.kind === 'obstacle')
  for (const item of plan.items) {
    if (item.kind !== 'sprinkler') continue
    const name = itemLabel(plan, item.id)
    const report = coverage.sprinklers[item.id]
    if (!pointInPolygon(item, plan.boundary)) out.push({ id: item.id, text: t.outside(name) })
    else if (obstacles.some(rect => pointInRect(item, rect))) out.push({ id: item.id, text: t.onObstacle(name) })
    if (!report) continue
    if (report.target > 0 && report.blocked / report.target > 0.03) {
      const blockers = report.blockers.map(id => itemLabel(plan, id).toLowerCase()).join(', ')
      out.push({ id: item.id, text: t.blocked(name, percent(report.blocked, report.target), blockers) })
    }
    if (report.overspray > 0.1) out.push({ id: item.id, text: t.overspray(name, Math.round(report.overspray * 100) + '%') })
  }
  const { stats } = coverage
  if (stats.plantable > 0 && stats.dry / stats.plantable > 0.005) out.push({ text: t.dry(area(stats.dry), percent(stats.dry, stats.plantable)) })
  if (out.length === 0) out.push({ ok: true, text: plan.items.some(item => item.kind === 'sprinkler' || item.kind === 'drip') ? t.allGood : t.addWatering })
  return out
}

function NumberField(props: { label: string; value: number; range: readonly [number, number]; step?: number; onChange(value: number): void }) {
  const [text, setText] = useState(String(props.value))
  const [focused, setFocused] = useState(false)
  // While typing, the box shows what was typed; otherwise it follows the plan (a drag, an undo).
  useEffect(() => { if (!focused) setText(String(props.value)) }, [props.value, focused])
  return (
    <label>
      <span>{props.label}</span>
      <input
        type="number" value={text} min={props.range[0]} max={props.range[1]} step={props.step ?? 0.1}
        onFocus={() => setFocused(true)}
        onBlur={() => { setFocused(false); setText(String(props.value)) }}
        onChange={event => {
          setText(event.target.value)
          const value = Number(event.target.value)
          if (event.target.value !== '' && Number.isFinite(value) && value >= props.range[0] && value <= props.range[1]) props.onChange(value)
        }}
      />
    </label>
  )
}

function Properties({ plan, item, onChange, onDelete }: { plan: Plan; item: Item; onChange(item: Item, field: string): void; onDelete(): void }) {
  const position = [-10000, 10000] as const
  const t = useT().props
  return (
    <div className="props">
      <p className="what">{itemLabel(plan, item.id)}</p>
      {item.kind === 'tree' && <>
        <NumberField label={t.canopy} value={item.canopy} range={LIMITS.canopy} onChange={canopy => onChange({ ...item, canopy }, 'canopy')} />
        <NumberField label={t.trunk} value={item.trunk} range={LIMITS.trunk} step={0.05} onChange={trunk => onChange({ ...item, trunk }, 'trunk')} />
        <NumberField label={t.height} value={item.height} range={LIMITS.height} onChange={height => onChange({ ...item, height }, 'height')} />
        <p>{t.treeNote} {t.heightNote}</p>
      </>}
      {item.kind === 'shrub' && <>
        <NumberField label={t.radius} value={item.r} range={LIMITS.shrub} onChange={r => onChange({ ...item, r }, 'r')} />
        <NumberField label={t.height} value={item.height} range={LIMITS.height} onChange={height => onChange({ ...item, height }, 'height')} />
        <p>{t.shrubNote} {t.heightNote}</p>
      </>}
      {item.kind === 'obstacle' && <>
        <NumberField label={t.width} value={item.w} range={LIMITS.side} onChange={w => onChange({ ...item, w }, 'w')} />
        <NumberField label={t.length} value={item.h} range={LIMITS.side} onChange={h => onChange({ ...item, h }, 'h')} />
        <NumberField label={t.height} value={item.height} range={LIMITS.height} onChange={height => onChange({ ...item, height }, 'height')} />
        <p>{t.obstacleNote} {t.heightNote}</p>
      </>}
      {item.kind === 'sprinkler' && <>
        <NumberField label={t.reach} value={item.r} range={LIMITS.reach} onChange={r => onChange({ ...item, r }, 'r')} />
        <NumberField label={t.sweep} value={item.sweep} range={LIMITS.sweep} step={5} onChange={sweep => onChange({ ...item, sweep }, 'sweep')} />
        <div className="presets">
          {[90, 180, 270, 360].map(sweep => (
            <button key={sweep} className={item.sweep === sweep ? 'active' : ''} onClick={() => onChange({ ...item, sweep }, 'sweep-preset' + sweep)}>{sweep}°</button>
          ))}
        </div>
        <NumberField label={t.direction} value={item.dir} range={[-360, 360]} step={5} onChange={dir => onChange({ ...item, dir }, 'dir')} />
        <p>{t.directionNote}</p>
      </>}
      {item.kind === 'drip' && <>
        <NumberField label={t.dripWidth} value={item.width} range={LIMITS.dripWidth} onChange={width => onChange({ ...item, width }, 'width')} />
        <p>{t.dripLength(metres(item.pts.slice(1).reduce((sum, p, i) => sum + dist(item.pts[i], p), 0)))}</p>
      </>}
      {item.kind !== 'drip' && <>
        <NumberField label={t.x} value={item.x} range={position} onChange={x => onChange({ ...item, x }, 'x')} />
        <NumberField label={t.y} value={item.y} range={position} onChange={y => onChange({ ...item, y }, 'y')} />
      </>}
      <button className="danger" onClick={onDelete}>{t.remove}</button>
    </div>
  )
}

export function Editor({ store, onBack }: { store: ProjectStore; onBack(): void }) {
  const [phase, setPhase] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [name, setName] = useState('')
  const [plan, setPlan] = useState<Plan>({ version: 1, boundary: [], items: [] })
  const [tool, setTool] = useState<Tool>('select')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showCoverage, setShowCoverage] = useState(true)
  const [view, setView] = useState<'plan' | 'iso'>('plan')
  const [dragging, setDragging] = useState(false)
  const [saveState, setSaveState] = useState<SaveState>('saved')
  const [fitKey, setFitKey] = useState(0)
  const [, setHistoryVersion] = useState(0)
  const t = useT()
  const e = t.editor

  const latest = useRef({ name, plan })
  latest.current = { name, plan }
  const history = useRef<{ past: Plan[]; future: Plan[]; lastKey: string; lastAt: number }>({ past: [], future: [], lastKey: '', lastAt: 0 })
  const saver = useRef({ timer: 0, saving: false, again: false, dirty: false })

  useEffect(() => {
    let current = true
    store.load().then(project => {
      if (!current) return
      setName(project.name)
      setPlan(project.plan)
      setPhase('ready')
      setFitKey(key => key + 1)
    }, () => { if (current) setPhase('failed') })
    return () => { current = false }
  }, [store])

  // ---- saving: a little after the last change, one request at a time ----

  async function flush() {
    const state = saver.current
    window.clearTimeout(state.timer)
    if (!state.dirty) return
    if (state.saving) { state.again = true; return }
    state.saving = true
    state.dirty = false
    setSaveState('saving')
    try {
      await store.save(latest.current)
      setSaveState(state.dirty ? 'dirty' : 'saved')
    } catch {
      state.dirty = true
      setSaveState('error')
    }
    state.saving = false
    if (state.again) { state.again = false; void flush() }
  }

  function touch() {
    const state = saver.current
    state.dirty = true
    setSaveState('dirty')
    window.clearTimeout(state.timer)
    state.timer = window.setTimeout(() => void flush(), 800)
  }

  useEffect(() => {
    const leaving = () => void flush()
    window.addEventListener('pagehide', leaving)
    return () => { window.removeEventListener('pagehide', leaving); leaving() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---- undo: whole plans, one per gesture ----

  /** Remember the plan as it is now. Changes with the same key in quick succession (typing a number) count as one. */
  function checkpoint(key = '') {
    const h = history.current
    const now = Date.now()
    if (key && key === h.lastKey && now - h.lastAt < 1500) { h.lastAt = now; return }
    h.past.push(latest.current.plan)
    if (h.past.length > 200) h.past.shift()
    h.future = []
    h.lastKey = key
    h.lastAt = now
    setHistoryVersion(v => v + 1)
  }

  function change(next: Plan) {
    latest.current = { ...latest.current, plan: next }
    setPlan(next)
    touch()
  }

  function step(from: Plan[], to: Plan[]) {
    const next = from.pop()
    if (!next) return
    to.push(latest.current.plan)
    history.current.lastKey = ''
    if (selectedId && !next.items.some(item => item.id === selectedId)) setSelectedId(null)
    change(next)
    setHistoryVersion(v => v + 1)
  }
  const undo = () => step(history.current.past, history.current.future)
  const redo = () => step(history.current.future, history.current.past)

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)
      if (typing) return
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) redo(); else undo()
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault()
        redo()
      } else if (!event.ctrlKey && !event.metaKey && !event.altKey) {
        if (event.key.toLowerCase() === 'v') setView(now => (now === 'plan' ? 'iso' : 'plan'))
        const picked = TOOLS.find(entry => entry.key === event.key)
        if (picked && view === 'plan') setTool(picked.tool)
      }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  })

  // While something is being dragged over a large park the grid is coarser, so the picture keeps up.
  const coverage = useMemo(() => computeCoverage(plan, dragging ? 40000 : 160000), [plan, dragging])
  const warnings = useMemo(() => warningsFor(plan, coverage), [plan, coverage])
  const selected = plan.items.find(item => item.id === selectedId) ?? null
  const { stats } = coverage
  const count = (kind: Item['kind']) => plan.items.filter(item => item.kind === kind).length

  if (phase === 'loading') return <div className="center">{t.loading}</div>
  if (phase === 'failed') return <div className="center"><p>{e.cannotOpen}</p><button onClick={onBack}>{e.toProjects}</button></div>

  return (
    <div className="editor">
      <header>
        <button onClick={() => { void flush().then(onBack) }}>{e.back}</button>
        <input
          className="name" value={name} maxLength={100} aria-label={e.projectName}
          onChange={event => { latest.current = { ...latest.current, name: event.target.value }; setName(event.target.value); if (event.target.value.trim()) touch() }}
        />
        <span className={'save ' + saveState}>{store.local ? t.demoNote : t.save[saveState]}</span>
        <span className="gap" />
        <span className="views">
          <button className={view === 'plan' ? 'active' : ''} onClick={() => setView('plan')} title={t.shortcut('V')}>{e.plan}</button>
          <button className={view === 'iso' ? 'active' : ''} onClick={() => setView('iso')} title={t.shortcut('V')}>{e.iso}</button>
        </span>
        <button onClick={undo} disabled={history.current.past.length === 0} title="Ctrl+Z">{e.undo}</button>
        <button onClick={redo} disabled={history.current.future.length === 0} title="Ctrl+Shift+Z">{e.redo}</button>
        <label className="check"><input type="checkbox" checked={showCoverage} onChange={event => setShowCoverage(event.target.checked)} /> {e.coverage}</label>
        <LanguagePicker />
      </header>

      <nav className="tools">
        {TOOLS.map(entry => (
          <button key={entry.tool} disabled={view === 'iso'} className={tool === entry.tool && view === 'plan' ? 'active' : ''} onClick={() => setTool(entry.tool)} title={t.shortcut(entry.key)}>
            <i className={'icon ' + entry.tool} />{t.tools[entry.tool]}
          </button>
        ))}
      </nav>

      <main>
        {view === 'iso' ? <IsoView plan={plan} coverage={coverage} showCoverage={showCoverage} /> : <PlanCanvas
          plan={plan} coverage={coverage} showCoverage={showCoverage} tool={tool} selectedId={selectedId} fitKey={fitKey}
          onSelect={setSelectedId} onTool={setTool} onGesture={() => checkpoint()} onPlan={change} onDragging={setDragging}
        />}
      </main>

      <aside>
        <h2>{e.selected}</h2>
        {selected
          ? <Properties
              key={selected.id} plan={plan} item={selected}
              onChange={(item, field) => { checkpoint(item.id + ' ' + field); change({ ...plan, items: plan.items.map(other => (other.id === item.id ? item : other)) }) }}
              onDelete={() => { checkpoint(); change({ ...plan, items: plan.items.filter(item => item.id !== selected.id) }); setSelectedId(null) }}
            />
          : <p className="quiet">{e.nothingSelected}</p>}

        <h2>{e.coverage}</h2>
        <dl className="stats">
          <dt>{e.yardArea}</dt><dd>{area(stats.yard)}</dd>
          <dt>{e.plantable}</dt><dd>{area(stats.plantable)}</dd>
          <dt className="total">{e.watered}</dt><dd className="total">{area(stats.watered)} · {percent(stats.watered, stats.plantable)}</dd>
          <dt>{e.dry}</dt><dd>{area(stats.dry)} · {percent(stats.dry, stats.plantable)}</dd>
          <dt>{e.overlap}</dt><dd>{area(stats.overlap)}</dd>
          <dt>{e.withDrip}</dt><dd>{area(stats.drip)}</dd>
        </dl>
        <ul className="legend">
          <li><i className="once" />{e.legendOnce}</li>
          <li><i className="twice" />{e.legendTwice}</li>
          <li><i className="drip" />{e.legendDrip}</li>
          <li><i className="dry" />{e.legendDry}</li>
        </ul>

        <h2>{e.inTheWay}</h2>
        <ul className="warnings">
          {warnings.map((warning, i) => (
            <li
              key={i} className={(warning.ok ? 'ok' : '') + (warning.id ? ' link' : '')}
              onClick={warning.id ? () => { setTool('select'); setSelectedId(warning.id!) } : undefined}
            >{warning.text}</li>
          ))}
        </ul>

        <h2>{e.inPlan}</h2>
        <dl className="stats">
          {(['sprinkler', 'drip', 'tree', 'shrub', 'obstacle'] as const).map(kind => <Row key={kind} label={t.kinds[kind]} value={count(kind)} />)}
        </dl>
      </aside>
    </div>
  )
}

function Row({ label, value }: { label: string; value: number }) {
  return <><dt>{label}</dt><dd>{value}</dd></>
}
