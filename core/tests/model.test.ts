import { test } from 'vitest'
import assert from 'node:assert/strict'
import {
  type Point, type Sprinkler, type Tree, type Shrub,
  polygonArea, pointInPolygon, distToSegment, segmentHitsCircle, segmentHitsRect, inSector,
  overspray, computeCoverage, cellState, sanitizePlan, samplePlan
} from '../src/model.ts'

const square = (side: number): Point[] => [{ x: 0, y: 0 }, { x: side, y: 0 }, { x: side, y: side }, { x: 0, y: side }]
const near = (actual: number, expected: number, tolerance: number) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`)

test('polygon area and containment', () => {
  assert.equal(polygonArea(square(10)), 100)
  assert.equal(polygonArea([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 3 }]), 6)
  assert.equal(pointInPolygon({ x: 5, y: 5 }, square(10)), true)
  assert.equal(pointInPolygon({ x: 11, y: 5 }, square(10)), false)
  const ell = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 4 }, { x: 4, y: 4 }, { x: 4, y: 10 }, { x: 0, y: 10 }]
  assert.equal(pointInPolygon({ x: 8, y: 8 }, ell), false)
  assert.equal(pointInPolygon({ x: 2, y: 8 }, ell), true)
})

test('segments against circles and rectangles', () => {
  const a = { x: 0, y: 0 }, b = { x: 10, y: 0 }
  assert.equal(distToSegment({ x: 5, y: 3 }, a, b), 3)
  assert.equal(distToSegment({ x: -4, y: 3 }, a, b), 5)
  assert.equal(segmentHitsCircle(a, b, { x: 5, y: 0.5 }, 1), true)
  assert.equal(segmentHitsCircle(a, b, { x: 5, y: 2 }, 1), false)
  assert.equal(segmentHitsCircle(a, b, { x: 12, y: 0 }, 1), false)
  const rect = { x: 4, y: -1, w: 2, h: 2 }
  assert.equal(segmentHitsRect(a, b, rect), true)
  assert.equal(segmentHitsRect(a, { x: 3, y: 0 }, rect), false)
  assert.equal(segmentHitsRect({ x: 0, y: 5 }, { x: 10, y: 5 }, rect), false)
  assert.equal(segmentHitsRect({ x: 5, y: 0 }, { x: 5, y: 9 }, rect), true)
})

test('a sprinkler arc', () => {
  const quarter = { x: 0, y: 0, r: 5, dir: 45, sweep: 90 }
  assert.equal(inSector(quarter, { x: 2, y: 2 }), true)
  assert.equal(inSector(quarter, { x: 4, y: 4 }), false)
  assert.equal(inSector(quarter, { x: -2, y: 2 }), false)
  assert.equal(inSector({ ...quarter, dir: 180, sweep: 180 }, { x: -3, y: -1 }), true)
  assert.equal(inSector({ ...quarter, dir: 180, sweep: 180 }, { x: 3, y: 1 }), false)
  assert.equal(inSector({ ...quarter, dir: -170, sweep: 60 }, { x: -3, y: 0.5 }), true)
  assert.equal(inSector({ ...quarter, sweep: 360 }, { x: -3, y: -3 }), true)
})

test('overspray is the share of the arc outside the yard', () => {
  near(overspray({ x: 5, y: 5, r: 3, dir: 0, sweep: 360 }, square(10)), 0, 0.001)
  near(overspray({ x: 0, y: 5, r: 3, dir: 0, sweep: 360 }, square(10)), 0.5, 0.03)
  near(overspray({ x: 0, y: 5, r: 3, dir: 0, sweep: 180 }, square(10)), 0, 0.001)
  assert.equal(overspray({ x: 0, y: 0, r: 3, dir: 0, sweep: 360 }, []), 0)
})

test('one sprinkler in an open yard waters its circle', () => {
  const coverage = computeCoverage({ boundary: square(10), items: [{ id: 's', kind: 'sprinkler', x: 5, y: 5, r: 3, dir: 0, sweep: 360 }] })
  assert.equal(coverage.stats.yard, 100)
  near(coverage.stats.plantable, 100, 0.5)
  near(coverage.stats.watered, Math.PI * 9, 1)
  near(coverage.stats.dry, 100 - Math.PI * 9, 1)
  assert.equal(coverage.stats.overlap, 0)
  assert.equal(coverage.sprinklers.s.blocked, 0)
})

test('a shrub throws a dry shadow, and is named for it', () => {
  const sprinkler: Sprinkler = { id: 's', kind: 'sprinkler', x: 2, y: 5, r: 7, dir: 0, sweep: 360 }
  const open = computeCoverage({ boundary: square(10), items: [sprinkler] })
  const shaded = computeCoverage({ boundary: square(10), items: [sprinkler, { id: 'bush', kind: 'shrub', x: 4, y: 5, r: 0.5, height: 1 }] })
  assert.ok(shaded.stats.watered < open.stats.watered - 2)
  assert.ok(shaded.sprinklers.s.blocked > 0)
  assert.deepEqual(shaded.sprinklers.s.blockers, ['bush'])
  const at = (x: number, y: number) => cellState(shaded, Math.floor(y / shaded.cell) * shaded.cols + Math.floor(x / shaded.cell))
  assert.equal(at(8, 5), 'dry')
  assert.equal(at(4, 5), 'once')
  assert.equal(at(2, 8), 'once')
})

test('a tree stops water only at its trunk', () => {
  const sprinkler: Sprinkler = { id: 's', kind: 'sprinkler', x: 2, y: 5, r: 7, dir: 0, sweep: 360 }
  const tree: Tree = { id: 't', kind: 'tree', x: 5, y: 5, canopy: 3, trunk: 0.2, height: 5 }
  const coverage = computeCoverage({ boundary: square(10), items: [sprinkler, tree] })
  const at = (x: number, y: number) => cellState(coverage, Math.floor(y / coverage.cell) * coverage.cols + Math.floor(x / coverage.cell))
  assert.equal(at(8, 5.05), 'dry')
  assert.equal(at(5, 7), 'once')
})

test('an obstacle needs no water, and overlap and drip are counted', () => {
  const coverage = computeCoverage({
    boundary: square(10),
    items: [
      { id: 'shed', kind: 'obstacle', x: 0, y: 0, w: 5, h: 2, height: 2 },
      { id: 'a', kind: 'sprinkler', x: 3, y: 6, r: 2, dir: 0, sweep: 360 },
      { id: 'b', kind: 'sprinkler', x: 5, y: 6, r: 2, dir: 0, sweep: 360 },
      { id: 'd', kind: 'drip', pts: [{ x: 0, y: 9.5 }, { x: 10, y: 9.5 }], width: 1 }
    ]
  })
  near(coverage.stats.plantable, 90, 0.5)
  assert.ok(coverage.stats.overlap > 1)
  near(coverage.stats.drip, 10, 0.5)
  near(coverage.stats.watered + coverage.stats.dry, coverage.stats.plantable, 0.001)
})

test('a plan without a yard computes to nothing', () => {
  const coverage = computeCoverage({ boundary: [{ x: 0, y: 0 }, { x: 1, y: 1 }], items: [] })
  assert.equal(coverage.cols, 0)
  assert.equal(coverage.stats.yard, 0)
})

test('a large park stays within the cell budget', () => {
  const coverage = computeCoverage({ boundary: square(400), items: [] }, 20000)
  assert.ok(coverage.cols * coverage.rows <= 20500)
  near(coverage.stats.plantable, 160000, 2000)
})

test('a plan from outside is made safe', () => {
  const plan = sanitizePlan({
    boundary: [{ x: 1, y: 2 }, { x: 'no', y: 1e99 }, null],
    items: [
      { kind: 'sprinkler', id: '<script>', x: 1, y: 1, r: -5, sweep: 9999, dir: NaN },
      { kind: 'rocket', x: 0, y: 0 },
      { kind: 'tree', id: 'same', x: 1, y: 1 },
      { kind: 'shrub', id: 'same', x: 2, y: 2, r: 'big' },
      { kind: 'drip', pts: [{ x: 0, y: 0 }] },
      'junk'
    ]
  })
  assert.deepEqual(plan.boundary, [{ x: 1, y: 2 }, { x: 0, y: 10000 }, { x: 0, y: 0 }])
  assert.equal(plan.items.length, 3)
  const [sprinkler, tree, shrub] = plan.items as [Sprinkler, Tree, Shrub]
  assert.match(sprinkler.id, /^sprinkler-/)
  assert.deepEqual([sprinkler.r, sprinkler.sweep, sprinkler.dir], [0.3, 360, 0])
  assert.equal(tree.canopy, 2)
  // A plan saved before heights existed gets the usual ones.
  assert.deepEqual([tree.height, shrub.height], [5, 1.2])
  assert.notEqual(tree.id, shrub.id)
  assert.equal(shrub.r, 0.6)
  assert.deepEqual(sanitizePlan(null), { version: 1, boundary: [], items: [] })
})

test('the sample plan is valid and has something to fix', () => {
  const plan = samplePlan()
  assert.deepEqual(sanitizePlan(JSON.parse(JSON.stringify(plan))), plan)
  const coverage = computeCoverage(plan)
  assert.ok(coverage.stats.dry > 1)
  assert.ok(coverage.stats.watered > coverage.stats.dry)
  assert.ok(Object.values(coverage.sprinklers).some(info => info.blocked > 0))
})
