import assert from 'node:assert/strict'
import { test } from 'node:test'
import { encode, fort, venice } from '../planner/main.ts'
import { toBedrock, toJava } from '../planner/translate.ts'
import { Volume } from '../planner/volume.ts'

/** A pretend map in the same shape the server sends. */
function land(size: number, height: (x: number, z: number) => number, extra: [number, number, number, string][] = []) {
  const palette = ['minecraft:air', 'minecraft:dirt', 'minecraft:grass_block[snowy=false]']; const min = [-size / 2, 30, -size / 2]; const sy = 161; const cells = new Uint16Array(size * size * sy)
  for (let x = 0; x < size; x++) for (let z = 0; z < size; z++) { const h = height(x + min[0]!, z + min[2]!) - 30; for (let y = 0; y <= h; y++) cells[(x * size + z) * sy + y] = y === h ? 2 : 1 }
  for (const [x, y, z, s] of extra) { let i = palette.indexOf(s); if (i < 0) i = palette.push(s) - 1; cells[((x - min[0]!) * size + z - min[2]!) * sy + y - 30] = i }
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
