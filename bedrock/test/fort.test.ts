import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BlockMap, BlockTypes } from '../src/blocks.ts'
import { planFort, type Fort } from '../src/fort.ts'
import { Pathfinder, spot } from '../src/pathfinder.ts'
import { findVillage } from '../src/village.ts'

const types = new BlockTypes('1.26.70')
const firstOf = new Map<string, number>(); types.names.forEach((n, i) => { if (!firstOf.has(n)) firstOf.set(n, i) })

/** A pretend world made from a height function, which fort commands can be run against. */
class TestWorld extends BlockMap {
  placed = new Map<string, string>()
  height: (x: number, z: number) => number
  constructor(height: (x: number, z: number) => number) { super(types); this.height = height }
  put(x: number, y: number, z: number, name: string) { assert.ok(firstOf.has(name), `no such block: ${name}`); this.placed.set(`${x},${y},${z}`, name) }
  override known(_x: number, y: number) { return y > -60 && y < 300 }
  override name(x: number, y: number, z: number) {
    const own = this.placed.get(`${x},${y},${z}`)
    if (own) return own
    const h = this.height(x, z)
    return y > h ? (y <= 60 ? 'water' : 'air') : y === h ? 'grass_block' : 'dirt'
  }
  override boxes(x: number, y: number, z: number) { return types.boxes[firstOf.get(this.name(x, y, z))!]! }
  override isWater(x: number, y: number, z: number) { return this.name(x, y, z) === 'water' }
  override isDanger() { return false }
  run(text: string) {
    const [cmd, ...a] = text.split(' ')
    if (cmd === '/setblock') this.put(+a[0]!, +a[1]!, +a[2]!, a[3]!)
    else if (cmd === '/fill') {
      const [x0, y0, z0, x1, y1, z1] = a.slice(0, 6).map(Number) as [number, number, number, number, number, number]
      assert.ok((x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) <= 32768, text)
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) this.put(x, y, z, a[6]!)
    }
  }
}

function build() {
  const w = new TestWorld((x, z) => Math.round(66 + 5 * Math.sin(x / 17) + 4 * Math.cos(z / 13) + (x < -30 ? (-30 - x) * 0.35 : 0) - (Math.hypot(x - 45, z + 20) < 12 ? 14 : 0)))
  for (const [x, z] of [[-20, -18], [-5, 10], [15, -12], [30, 15], [8, 28], [-22, 22], [4, -28]] as const) for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) { const y = w.height(x, z) + 1 + j; w.put(x + i, y, z, 'oak_stairs'); w.put(x, y, z + i, 'oak_fence') }
  const village = findVillage(w, { x: 0, y: 66, z: 0 }, 80)!
  const fort = planFort(w, village, 'test')
  for (const p of fort.phases) for (const o of p.orders) if (!o.text.startsWith('/structure') && !o.text.startsWith('/summon')) w.run(o.text)
  return { w, village, fort }
}
/** Every spot reachable on foot from a start. */
function flood(w: TestWorld, from: { x: number; y: number; z: number }, fort: Fort) {
  const finder: any = new Pathfinder(w)
  const h = finder.stand(from.x, from.y, from.z); assert.notEqual(h, null, `can't stand at ${JSON.stringify(from)}`)
  const seen = new Map<number, any>(); const queue = [{ ...from, h }]; seen.set(spot(from.x, from.y, from.z), queue[0])
  const { minX, maxX, minZ, maxZ } = fort.box
  while (queue.length) for (const [x, y, z, hh] of finder.steps(queue.shift()!)) {
    if (x < minX - 12 || x > maxX + 12 || z < minZ - 12 || z > maxZ + 12 || seen.has(spot(x, y, z))) continue
    const n = { x, y, z, h: hh }; seen.set(spot(x, y, z), n); queue.push(n)
  }
  return [...seen.values()]
}
const inside = (f: Fort, n: { x: number; z: number }, by: number) => n.x > f.box.minX + by && n.x < f.box.maxX - by && n.z > f.box.minZ + by && n.z < f.box.maxZ - by

test('fort: nothing can walk or jump in from outside', () => {
  const { w, fort } = build()
  const x = fort.box.minX - 8; const z = fort.box.minZ - 8
  const reached = flood(w, { x, y: w.height(x, z) + 1, z }, fort)
  assert.ok(reached.length > 5000, `only explored ${reached.length}`)
  assert.deepEqual(reached.filter(n => inside(fort, n, 3)).slice(0, 3), [])
  assert.deepEqual(reached.filter(n => w.name(n.x, n.y - 1, n.z) === 'stone_bricks' && n.y > w.height(n.x, n.z) + 3).slice(0, 3), [], 'got onto the wall')
})

test('fort: the walkway goes all the way round, through the towers', () => {
  const { w, fort } = build()
  const first = fort.walkway[0]!
  const reached = new Set(flood(w, { x: Math.floor(first.x), y: first.y, z: Math.floor(first.z) }, fort).map(n => `${n.x},${n.z}`))
  const missed = fort.walkway.filter(p => !reached.has(`${Math.floor(p.x)},${Math.floor(p.z)}`))
  assert.deepEqual(missed.slice(0, 3), [], `${missed.length} spots cut off`)
})

test('fort: gates are clear on both sides and the village is untouched', () => {
  const { w, village, fort } = build()
  assert.equal(fort.gates.length, 4)
  for (const g of fort.gates) { assert.equal(w.name(g.x, g.y, g.z), 'fence_gate'); assert.equal(w.name(g.x, g.y + 1, g.z), 'fence_gate'); assert.equal(w.name(g.x, g.y - 1, g.z), 'stone_bricks') }
  for (const [k, name] of w.placed) { const [x, , z] = k.split(',').map(Number); if (x! >= village.minX && x! <= village.maxX && z! >= village.minZ && z! <= village.maxZ) assert.match(name, /oak_stairs|oak_fence|torch|lantern/) }
  assert.ok(fort.count < 3000, `${fort.count} commands`)
})
