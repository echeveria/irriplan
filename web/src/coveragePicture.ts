import { cellState, type Coverage } from '../../core/src/model.ts'

// The coverage grid as a small picture, one pixel a cell, for either view to
// stretch over the yard. Made once per computed coverage.

const RGBA = {
  once: [52, 140, 219, 97], twice: [28, 78, 170, 140], drip: [34, 160, 100, 128], dry: [214, 69, 65, 102]
} as const

const made = new WeakMap<Coverage, HTMLCanvasElement>()

export function coveragePicture(coverage: Coverage): HTMLCanvasElement | null {
  if (coverage.cols === 0) return null
  let picture = made.get(coverage)
  if (picture) return picture
  picture = document.createElement('canvas')
  picture.width = coverage.cols
  picture.height = coverage.rows
  const context = picture.getContext('2d')!
  const data = context.createImageData(coverage.cols, coverage.rows)
  for (let i = 0; i < coverage.counts.length; i++) {
    const state = cellState(coverage, i)
    if (state === 'out' || state === 'ground') continue
    data.data.set(RGBA[state], i * 4)
  }
  context.putImageData(data, 0, 0)
  made.set(coverage, picture)
  return picture
}
