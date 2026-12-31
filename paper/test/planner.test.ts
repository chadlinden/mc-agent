import assert from 'node:assert/strict'
import { test } from 'node:test'
import { encode, fort, venice } from '../planner/main.ts'
import { planMine } from '../planner/mine.ts'
import { toBedrock, toJava } from '../planner/translate.ts'
import { Volume } from '../planner/volume.ts'

/** A pretend map in the same shape the server sends. */
function land(size: number, height: (x: number, z: number) => number, extra: [number, number, number, string][] = [], floor = 30) {
  const palette = ['minecraft:air', 'minecraft:dirt', 'minecraft:grass_block[snowy=false]']; const min = [-size / 2, floor, -size / 2]; const sy = 191 - floor; const cells = new Uint16Array(size * size * sy)
  for (let x = 0; x < size; x++) for (let z = 0; z < size; z++) { const h = height(x + min[0]!, z + min[2]!) - floor; for (let y = 0; y <= h; y++) cells[(x * size + z) * sy + y] = y === h ? 2 : 1 }
  for (const [x, y, z, s] of extra) { let i = palette.indexOf(s); if (i < 0) i = palette.push(s) - 1; cells[((x - min[0]!) * size + z - min[2]!) * sy + y - floor] = i }
  return new Volume(min, [size, sy, size], palette, cells)
}
const decode = (b: Buffer) => { const n = b.readUInt32BE(0); const h = JSON.parse(b.subarray(4, 4 + n).toString()); const out = new Map<string, string>(); for (let o = 4 + n; o < b.length; o += 12) out.set(`${b.readInt32BE(o)},${b.readInt16BE(o + 8)},${b.readInt32BE(o + 4)}`, h.palette[b.readUInt16BE(o + 10)]); return { h, out } }

test('words are translated both ways', () => {
  assert.equal(toJava('stone_brick_stairs ["weirdo_direction"=3]'), 'stone_brick_stairs[facing=north]')
  assert.equal(toJava('dark_oak_door ["minecraft:cardinal_direction"="north","upper_block_bit"=true]'), 'dark_oak_door[facing=north,half=upper]')
  assert.equal(toJava('brick_block'), 'bricks'); assert.equal(toBedrock('minecraft:dirt_path'), 'grass_path'); assert.equal(toBedrock('minecraft:red_bed[part=foot]'), 'bed')
})
test('venice: finds clear land, draws it, and joins fences and panes', () => {
  const map = land(432, (x, z) => Math.round(70 + 2 * Math.sin(x / 40) + 2 * Math.cos(z / 50))); const p = venice(map, { x: 0, y: 70, z: 0 }); assert.ok(typeof p !== 'string', String(p))
  const { h, out } = decode(encode(map, p)); assert.ok(h.count > 50000); assert.equal(h.built, 0); assert.equal(h.creatures.length, 14)
  const panes = [...out.values()].filter(s => s.includes('glass_pane')); assert.ok(panes.length > 500); assert.ok(panes.filter(s => /=true/.test(s)).length / panes.length > 0.98, 'windows are loose')
  const doors = [...out].filter(([, s]) => s.includes('_door[')); assert.ok(doors.length > 200 && doors.length % 2 === 0)
})
test('venice: never on top of something someone built', () => {
  const built: [number, number, number, string][] = []; for (let x = -210; x < 210; x += 40) for (let z = -210; z < 210; z += 40) built.push([x, 71, z, 'minecraft:cobblestone'])
  assert.equal(venice(land(432, () => 70, built), { x: 0, y: 70, z: 0 }), 'NOSITE')
})
test('venice: not on or inside a mountain', () => { assert.equal(venice(land(432, (x, z) => Math.round(150 + x / 20)), { x: 0, y: 150, z: 0 }), 'NOSITE') })
test('fort: walls a village, and says no where there is none', () => {
  assert.match(fort(land(336, () => 70), { x: 0, y: 70, z: 0 }) as string, /don't see a village/)
  const v: [number, number, number, string][] = []; for (const [x, z] of [[-20, -18], [-6, -4], [6, 8], [15, -12], [22, 10], [-12, 16], [4, 26]] as const) for (let i = 0; i < 6; i++) for (let j = 1; j < 4; j++) { v.push([x + i, 70 + j, z, 'minecraft:oak_stairs[facing=east]'], [x, 70 + j, z + i, 'minecraft:oak_fence']) }
  const map = land(336, x => 70 + Math.round(2 * Math.sin(x / 20)), v); const p = fort(map, { x: 0, y: 70, z: 0 }); assert.ok(typeof p !== 'string', String(p))
  const { h, out } = decode(encode(map, p)); assert.equal(h.built, 0); assert.ok([...out.values()].some(s => s.includes('oak_fence_gate')) && h.creatures.length === 6)
})

test('mine: a railway without gaps from the storehouse to both levels, sealed off, in every direction', () => {
  const seen = new Set<string>()
  for (const wall of [[], [0], [0, 1], [0, 1, 2]]) { // block off directions one by one, so it has to turn
    const extra: [number, number, number, string][] = []; const DIR = [[0, -1], [1, 0], [0, 1], [-1, 0]]
    for (const k of wall) for (let a = -3; a <= 3; a++) for (let y = 0; y < 60; y++) { const [dx, dz] = DIR[k]!; for (let d = 40; d < 60; d++) extra.push([dx! * d + (dx ? 0 : a), y, dz! * d + (dz ? 0 : a), 'minecraft:cobblestone']) }
    for (let i = 0; i < 40; i++) extra.push([i - 20, 15, 70, 'minecraft:lava[level=0]'], [70, -53, i - 20, 'minecraft:water[level=0]'])
    const map = land(432, () => 70, extra, -64); const p = planMine(map, { x: 0, y: 70, z: 0 }); assert.ok(typeof p !== 'string', String(p)); seen.add(p.say.match(/going (\w+)/)![1]!)
    const { h, out } = decode(encode(map, p)); const { up, top, levels, barrels } = p.mine; const block = (x: number, y: number, z: number) => out.get(`${x},${y},${z}`)?.replace('minecraft:', '') ?? map.name(x, y, z)
    let { x, y, z } = top; let steps = 0; const stops = levels.map(l => l.stop)
    while (steps++ < 400) { // ride the rails down
      const s = block(x, y, z); assert.match(s, /rail\[/, `no rail at ${x} ${y} ${z}: ${s}`); assert.doesNotMatch(block(x, y - 1, z), /air|water|lava/); assert.equal(block(x, y + 1, z), 'air'); assert.equal(block(x, y + 2, z), 'air')
      const i = stops.findIndex(q => q.x === x && q.y === y && q.z === z); if (i >= 0) stops.splice(i, 1); if (!stops.length) break
      x -= up[0]; z -= up[1]; if (!/rail/.test(block(x, y, z))) y--
    }
    assert.equal(stops.length, 0, 'never reached every level'); assert.equal(barrels.length, 48); for (const b of barrels) assert.match(block(b.x, b.y, b.z), /^barrel/)
    for (const [k, s] of out) if (s === 'minecraft:air') { const [a, b, c] = k.split(',').map(Number) as [number, number, number]; if (b < 60) for (const [i, j, l] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) assert.doesNotMatch(block(a + i, b + j, c + l), /water|lava/, `leak at ${k}`) }
    for (const k of out.keys()) { const q = k.split(',').map(Number); const [a, b, c] = [q[0]!, q[1]!, q[2]!]; assert.ok(p.regions.some(r => a >= r.min[0]! && a <= r.max[0]! && b >= r.min[1]! && b <= r.max[1]! && c >= r.min[2]! && c <= r.max[2]!), `${k} would not be undone`) }
    assert.equal(h.mine.levels[0].branches.length, 40)
  }
  assert.equal(seen.size, 4, [...seen].join())
})
test('mine: leaves buildings alone', () => { const e: [number, number, number, string][] = []; for (let x = -100; x < 100; x += 10) for (let z = -100; z < 100; z += 10) e.push([x, 71, z, 'minecraft:cobblestone']); assert.match(planMine(land(432, () => 70, e, -64), { x: 0, y: 70, z: 0 }) as string, /already built/) })
