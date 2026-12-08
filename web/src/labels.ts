import type { Item, Kind, PlanShape } from '../../core/src/model.ts'

export type Tool = 'select' | 'boundary' | Kind

export const TOOLS: { tool: Tool; label: string; key: string }[] = [
  { tool: 'select', label: 'Избор', key: '1' },
  { tool: 'boundary', label: 'Граница', key: '2' },
  { tool: 'tree', label: 'Дърво', key: '3' },
  { tool: 'shrub', label: 'Храст', key: '4' },
  { tool: 'obstacle', label: 'Препятствие', key: '5' },
  { tool: 'sprinkler', label: 'Разпръсквач', key: '6' },
  { tool: 'drip', label: 'Капково', key: '7' }
]

export const KIND_NAME: Record<Kind, string> = {
  tree: 'Дърво', shrub: 'Храст', obstacle: 'Препятствие', sprinkler: 'Разпръсквач', drip: 'Капкова линия'
}

/** Items are numbered within their kind, in the order they were placed. */
export function itemNumber(plan: PlanShape, item: Item): number {
  let n = 0
  for (const other of plan.items) {
    if (other.kind === item.kind) n++
    if (other.id === item.id) break
  }
  return n
}

export function itemLabel(plan: PlanShape, id: string): string {
  const item = plan.items.find(candidate => candidate.id === id)
  return item ? KIND_NAME[item.kind] + ' ' + itemNumber(plan, item) : '?'
}

const numberFormat = new Intl.NumberFormat('bg-BG', { maximumFractionDigits: 1 })
export const fmt = (value: number) => numberFormat.format(value)
export const area = (value: number) => fmt(value) + ' м²'
export const percent = (part: number, whole: number) => (whole > 0 ? Math.round(100 * part / whole) : 0) + '%'
