import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compare, expected } from '../src/check.ts'
import { Pathfinder, spot } from '../src/pathfinder.ts'
import { findPlace } from '../src/site.ts'
import { KIND, planVenice, SIZE } from '../src/venice.ts'
import { TestWorld } from './test-world.ts'

const site = { x: 1000, z: -500, y: 64, low: 60, high: 70 }
const build = () => {
  const w = new TestWorld((x, z) => 64 + Math.round(3 * Math.sin(x / 30) + 2 * Math.cos(z / 25)))
  const city = planVenice(site, 'test')
  for (const p of city.phases) for (const o of p.orders) if (!/^\/(structure|summon)/.test(o.text)) w.run(o.text)
  return { w, city }
}

test('venice: every front door and every canal walk can be reached from the square', () => {
  const { w, city } = build(); const finder: any = new Pathfinder(w)
  // On foot only: a route that needs a swim is not a street.
  const start = city.square; const seen = new Set([spot(start.x, start.y, start.z)]); const queue = [{ ...start, h: finder.stand(start.x, start.y, start.z) }]
  assert.notEqual(queue[0]!.h, null)
  while (queue.length) for (const [x, y, z, h] of finder.steps(queue.shift()!)) {
    if (x < site.x || z < site.z || x >= site.x + SIZE || z >= site.z + SIZE || w.isWater(x, y, z) || seen.has(spot(x, y, z))) continue
    seen.add(spot(x, y, z)); queue.push({ x, y, z, h })
  }
  const lost = city.doors.filter(d => !seen.has(spot(d.x, d.y, d.z)))
  assert.deepEqual(lost.map(d => `${d.x - site.x},${d.z - site.z}`), [], `${lost.length} of ${city.doors.length} doors cut off`)
  assert.ok(city.doors.length > 90)
})

test('venice: canals hold their water, houses stay dry, and nothing leaves the site', () => {
  const { w, city } = build(); let wet = 0
  for (let u = 0; u < SIZE; u++) for (let v = 0; v < SIZE; v++) {
    const [x, z] = [site.x + u, site.z + v]; const k = city.kind[u * SIZE + v]
    if (k === KIND.WATER) {
      if (w.name(x, 63, z) === 'water') wet++
      assert.notEqual(w.name(x, 60, z), 'air')
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) for (const y of [61, 62, 63]) assert.notEqual(w.name(x + a, y, z + b), 'air', `leak at ${u + a},${v + b}`)
    } else if (k === KIND.HOUSE) assert.equal(w.isWater(x, 65, z), false)
  }
  assert.ok(wet > 2500)
  for (const k of w.placed.keys()) { const [x, , z] = k.split(',').map(Number); assert.ok(x! >= site.x && z! >= site.z && x! < site.x + SIZE && z! < site.z + SIZE, k) }
  for (const p of city.phases) for (const o of p.orders) assert.doesNotMatch(o.text, /undefined|NaN|\.\d/)
})

test('venice: the checker passes a finished city and finds a missing block', () => {
  const { w, city } = build(); const want = expected(city.phases)
  assert.equal(compare(w, want).wrong.length, 0)
  const d = city.doors[0]!; w.put(d.x, d.y - 1, d.z, 'dirt')
  assert.equal(compare(w, want).wrong.length, 1)
})

test('venice: the scout picks flat land over hills', () => {
  const w = new TestWorld((x, z) => (x > 0 ? 70 : 70 + Math.round(12 * Math.abs(Math.sin(x / 20) * Math.cos(z / 20)))))
  const place = findPlace(w, { x: 20, y: 90, z: 0 }, 104, SIZE)!
  assert.ok(place.cost < 4, String(place.cost)); assert.ok(place.x >= -30, String(place.x)); assert.equal(place.y, 70)
})
