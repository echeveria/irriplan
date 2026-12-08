import type { Item, Kind, PlanShape } from '../../core/src/model.ts'
import { tr } from './i18n.ts'

export type Tool = 'select' | 'boundary' | Kind

export const TOOLS: { tool: Tool; key: string }[] = [
  { tool: 'select', key: '1' },
  { tool: 'boundary', key: '2' },
  { tool: 'tree', key: '3' },
  { tool: 'shrub', key: '4' },
  { tool: 'obstacle', key: '5' },
  { tool: 'sprinkler', key: '6' },
  { tool: 'drip', key: '7' }
]

/** Items are numbered within their kind, in the order they were placed. */
export function itemNumber(plan: PlanShape, item: Item): number {
  let n = 0
  for (const other of plan.items) {
    if (other.kind === item.kind) n++
    if (other.id === item.id) break
  }
  return n
}

// These read the language in use as they run. Call them while drawing, from a
// component that follows the language, and what they return stays in step.

export function itemLabel(plan: PlanShape, id: string): string {
  const item = plan.items.find(candidate => candidate.id === id)
  return item ? tr().kinds[item.kind] + ' ' + itemNumber(plan, item) : '?'
}

const formats = new Map<string, Intl.NumberFormat>()
export function fmt(value: number): string {
  const locale = tr().locale
  let format = formats.get(locale)
  if (!format) formats.set(locale, format = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }))
  return format.format(value)
}
export const metres = (value: number) => fmt(value) + ' ' + tr().m
export const area = (value: number) => fmt(value) + ' ' + tr().m2
export const percent = (part: number, whole: number) => (whole > 0 ? Math.round(100 * part / whole) : 0) + '%'
