import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import { encode, fort, venice } from '../planner/main.ts'
import { planGarden } from '../planner/garden.ts'
import { planMine } from '../planner/mine.ts'
import { draw, GAPS, inspectBridge, inspect, invent } from '../planner/invent.ts'
import { raise, survey, type Master } from '../planner/city.ts'
import { bridge, made, PIECES } from '../planner/pieces.ts'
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

/** Everywhere you can get to on foot. */
function walk(name: (x: number, y: number, z: number) => string, from: [number, number, number], far: number) {
  const soft = (n: string) => /^(air|pink_petals|moss_carpet|red_carpet|brown_carpet|fern|short_grass|ladder|firefly_bush|birch_door)/.test(n); const step = (n: string) => /slab\[type=bottom|stairs/.test(n)
  const stand = (x: number, y: number, z: number) => (step(name(x, y, z)) ? soft(name(x, y + 1, z)) && soft(name(x, y + 2, z)) : soft(name(x, y, z)) && soft(name(x, y + 1, z)) && !soft(name(x, y - 1, z)) && !/water|lily|fence|wall/.test(name(x, y - 1, z)))
  const seen = new Set<string>([from.join()]); const q = [from]
  while (q.length) { const [x, y, z] = q.shift()!; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) for (const u of [0, 1, -1]) {
    const k: [number, number, number] = [x + a, y + u, z + b]; if (u === 1 && !step(name(x, y, z)) ) continue
    if (Math.abs(k[0] - from[0]) > far * 2 || Math.abs(k[2] - from[2]) > far * 2 || seen.has(k.join()) || !stand(...k)) continue; seen.add(k.join()); q.push(k) } }
  return seen
}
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
const TOWER = "box(-4,0,-4,4,0,4,'stone_bricks'); for (const u of [-3,3]) for (const v of [-3,3]) box(u,1,v,u,12,v,'spruce_log'); disc(0,0,5,13,13,'spruce_planks'); ring(0,0,4,14,18,'spruce_planks'); cone(0,0,5,19,4,'spruce_slab')"
const BLOCKS = new Set(['stone_bricks', 'spruce_log', 'spruce_planks', 'spruce_slab', 'air', 'tnt'])
const HILLS = (x: number, z: number) => Math.round(84 + 16 * Math.sin(x / 19) + 13 * Math.cos(z / 23) + 6 * Math.sin((x + z) / 9))
/** Hills with a lake in the low places. */
const wild = () => { const water: [number, number, number, string][] = []; for (let x = -216; x < 216; x++) for (let z = -216; z < 216; z++) for (let y = HILLS(x, z) + 1; y <= 66; y++) water.push([x, y, z, 'minecraft:water[level=0]']); return land(432, HILLS, water, -64) }
test('any land will do: hills and lakes are shaped to fit, with no cliffs at the edge', async () => {
  const plans = { garden: planGarden, mine: planMine, azumaya: PIECES.azumaya, office: PIECES.office, tower: made({ say: 'a water tower' }, await draw(TOWER)) }
  for (const [what, make] of Object.entries(plans)) for (const [x, z] of [[0, 0], [60, -70]] as const) {
    const map = wild(); const p = make(map, { x, y: HILLS(x, z) + 1, z }, 0) as Exclude<ReturnType<typeof planGarden>, string>; assert.ok(typeof p !== 'string', `${what}: ${p}`); const { out, h } = decode(encode(map, p)); assert.equal(h.built, 0)
    const solid = (a: number, y: number, c: number) => !/^minecraft:(air|water|\w*torch|\w*lantern|pink_petals|\w*fern|\w*grass|\w*carpet|\w*bush|\w*azalea)$/.test((out.get(`${a},${y},${c}`) ?? 'minecraft:' + map.name(a, y, c)).replace(/\[.*/, '')); const top = (a: number, c: number) => { let y = 150; while (!solid(a, y, c)) y--; return y }
    const { min, max } = p.frame; let steep = 0; let looked = 0; for (let a = min[0]! - 1; a <= max[0]! + 1; a++) for (const c of [min[2]! - 2, max[2]! + 2]) { looked++; if (Math.abs(top(a, c) - min[1]!) > 6) steep++ } assert.ok(steep < looked * 0.05, `${what}: ${steep} of ${looked} edges are cliffs`)
    if (h.regions) for (const k of out.keys()) { const [a, b, c] = k.split(',').map(Number) as [number, number, number]; assert.ok(h.regions.some((r: { min: number[]; max: number[] }) => a >= r.min[0]! && a <= r.max[0]! && b >= r.min[1]! && b <= r.max[1]! && c >= r.min[2]! && c <= r.max[2]!), `${what}: ${k} would not be undone`) }
  }
})
test('mine: leaves buildings alone', () => { const e: [number, number, number, string][] = []; for (let x = -100; x < 100; x += 10) for (let z = -100; z < 100; z += 10) e.push([x, 71, z, 'minecraft:cobblestone']); assert.match(planMine(land(432, () => 70, e, -64), { x: 0, y: 70, z: 0 }) as string, /already built/) })
test('garden: a dry walk from the gate to everything, water that stays put, and trees that keep their leaves', () => {
  const map = land(432, () => 70); const p = planGarden(map, { x: 0, y: 70, z: 0 }); assert.ok(typeof p !== 'string', String(p)); const { h, out } = decode(encode(map, p)); assert.equal(h.built, 0)
  const name = (x: number, y: number, z: number) => (out.get(`${x},${y},${z}`) ?? 'minecraft:' + map.name(x, y, z)).replace('minecraft:', ''); const [cx, , cz] = [h.spot.x, h.spot.y, h.spot.z - 36]; const Y = h.spot.y - 1
  const seen = walk(name, [cx, Y + 1, cz + 38], 44)
  const reach = (u: number, v: number) => [...Array(6).keys()].some(i => seen.has([cx + u, Y + i, cz + v].join()))
  for (const [what, u, v] of [['tea house', -21, -15], ['island', 19, 5], ['far bank', 34, 5], ['pagoda', 23, -25], ['bamboo', -30, -27]] as const) assert.ok(reach(u, v), `can't walk to the ${what}`)
  for (const [k, s] of out) if (/^minecraft:water$/.test(s)) { const [x, y, z] = k.split(',').map(Number) as [number, number, number]; if (y > Y + 1) continue; for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) assert.notEqual(name(x + a, y + b, z + c), 'air', `leak at ${k}`) }
  for (const s of out.values()) if (s.includes('_leaves')) assert.match(s, /persistent=true/)
  assert.ok([...out.values()].filter(s => s.includes('cherry_log')).length > 100)
})

test('pieces: the azumaya fits into the garden, the office finds its own ground, and every floor can be reached', () => {
  const map = land(432, () => 70); const g = planGarden(map, { x: 0, y: 70, z: 0 }); assert.ok(typeof g !== 'string'); encode(map, g); const after = new Volume(map.min, map.size, map.palette, map.cells) // the world with the garden in it
  for (const look of [0, 1, 2, 3]) {
    const world = new Volume(after.min, after.size, after.palette, after.cells.slice()); const p = PIECES.azumaya(world, { x: g.spot.x - 3, y: 71, z: g.spot.z - 10 }, look); assert.ok(typeof p !== 'string', String(p)); const { h } = decode(encode(world, p)); assert.equal(h.built, 0)
    assert.ok(Math.abs(p.spot.x - g.spot.x) < 44 && Math.abs(p.spot.z - g.spot.z + 36) < 44, 'not in the garden')
    const w2 = new Volume(after.min, after.size, after.palette, after.cells.slice()); const o = PIECES.office(w2, { x: 0, y: 71, z: 60 }, look); assert.ok(typeof o !== 'string', String(o)); const d = decode(encode(w2, o)); assert.equal(d.h.built, 0)
    const name = (x: number, y: number, z: number) => (d.out.get(`${x},${y},${z}`) ?? 'minecraft:' + w2.name(x, y, z)).replace('minecraft:', '')
    const seen = walk(name, [o.spot.x, o.spot.y, o.spot.z], 30); const levels = new Set([...seen].map(k => Number(k.split(',')[1]))); for (let n = 0; n <= 8; n++) assert.ok(levels.has(71 + n * 5), `floor ${n} can't be reached facing ${look}`)
    for (let n = 0; n <= 8; n++) assert.ok([...seen].filter(k => Number(k.split(',')[1]) === 71 + n * 5).length > 60, `floor ${n} is cramped`)
  }
})

test('inventing: a new design is tried, corrected, saved and built', async () => {
  const asked: string[] = []; const dir = mkdtempSync(tmpdir() + '/sparky-'); const tries = ["dot(0,1,0,'wrong_block')", 'while (true) {}', TOWER]
  const file = await invent('water tower', dir, BLOCKS, async q => { asked.push(q); return { say: 'a water tower', code: tries[asked.length - 1]! } }); assert.equal(asked.length, 3); assert.match(asked[1]!, /no block called wrong_block/)
  const d = JSON.parse(readFileSync(file, 'utf8')); const map = land(272, () => 70); const p = made(d, await draw(d.code))(map, { x: 0, y: 71, z: 0 }, 1); assert.ok(typeof p !== 'string', String(p)); const { out, h } = decode(encode(map, p)); assert.equal(h.built, 0); assert.ok([...out.values()].some(s => s.includes('spruce_log')))
})
test('inventing: designs are locked in, and bad ones are refused', async () => {
  const out = tmpdir() + `/sparky-escape-${process.pid}`; const node = "const p = box.constructor('return process')();"
  await assert.rejects(draw(`${node} box(0,0,0,9,9,9,'stone_bricks'); p.getBuiltinModule('fs').writeFileSync('${out}','x')`)); await assert.rejects(draw(`${node} p.getBuiltinModule('fs').readFileSync('/etc/hosts')`)); await assert.rejects(draw(`${node} p.getBuiltinModule('child_process').execSync('touch ${out}')`)); assert.ok(!existsSync(out))
  await assert.rejects(draw("box(-400,0,-400,400,200,400,'stone_bricks')"), /too big/)
  assert.match(inspect(await draw("box(-9,1,-9,9,1,9,'tnt')"), BLOCKS).join(), /tnt is not allowed/); assert.match(inspect(await draw("box(-3,0,-3,3,1,3,'stone_bricks'); box(-3,20,-3,3,21,3,'stone_bricks')"), BLOCKS).join(), /float/)
})

test('bridge: from a hilltop down to a low bank, over water too deep to see the bottom of', async () => {
  const water: [number, number, number, string][] = []; for (let x = -60; x < 60; x++) for (let z = -54; z < -3; z++) for (let y = 30; y <= 62; y++) water.push([x, y, z, 'minecraft:water[level=0]'])
  const map = land(272, (_x, z) => (z >= -3 ? 73 : z > -54 ? 29 : 62), water); const p = await bridge(map, { x: 0, y: 74, z: 0 }, 0); assert.ok(typeof p !== 'string', String(p)); const { out } = decode(encode(map, p))
  const name = (x: number, y: number, z: number) => (out.get(`${x},${y},${z}`) ?? 'minecraft:' + map.name(x, y, z)).replace('minecraft:', ''); assert.ok([...walk(name, [0, 74, 0], 40)].some(k => Number(k.split(',')[2]) < -58), "can't cross")
})
test('bridge: reaches the other bank and can be walked, in every direction', async () => {
  for (const look of [0, 1, 2, 3]) {
    const [fx, fz] = [[0, -1], [1, 0], [0, 1], [-1, 0]][look]!; const along = (x: number, z: number) => x * fx! + z * fz!; const river: [number, number, number, string][] = []
    const bank = (s: number) => (s > 6 && s < 36 ? 60 : s >= 36 ? 73 : 70); for (let x = -50; x < 50; x++) for (let z = -50; z < 50; z++) { const s = along(x, z); if (s > 6 && s < 36) for (let y = 61; y <= 68; y++) river.push([x, y, z, 'minecraft:water[level=0]']) }
    const map = land(272, (x, z) => bank(along(x, z)), river); const p = await bridge(map, { x: 0, y: 71, z: 0 }, look); assert.ok(typeof p !== 'string', String(p)); const { h, out } = decode(encode(map, p)); assert.equal(h.built, 0)
    const name = (x: number, y: number, z: number) => (out.get(`${x},${y},${z}`) ?? 'minecraft:' + map.name(x, y, z)).replace('minecraft:', ''); const seen = walk(name, [0, 71, 0], 40); assert.ok([...seen].some(k => { const [x, , z] = k.split(',').map(Number); return along(x!, z!) > 40 }), `can't cross looking ${look}`)
  }
  assert.match((await bridge(land(272, () => 70), { x: 0, y: 71, z: 0 }, 0)) as string, /don't see any water/)
})

test('bridge: a railroad trestle has an unbroken track to the far bank, in every direction', async () => {
  for (const look of [0, 1, 2, 3]) {
    const [fx, fz] = [[0, -1], [1, 0], [0, 1], [-1, 0]][look] as [number, number]; const along = (x: number, z: number) => x * fx + z * fz; const map = land(272, (x, z) => { const s = along(x, z); return s <= 4 ? 73 : s < 50 ? 45 : 64 })
    const p = await bridge(map, { x: 0, y: 74, z: 0 }, look, 'railroad bridge and trellis'); assert.ok(typeof p !== 'string', String(p)); const { out, h } = decode(encode(map, p)); assert.equal(h.built, 0); assert.match(p.say, /trestle/)
    const name = (x: number, y: number, z: number) => (out.get(`${x},${y},${z}`) ?? 'minecraft:' + map.name(x, y, z)).replace('minecraft:', ''); let [x, y, z] = [p.spot.x + fx, 74, p.spot.z + fz]; const NAMES = ['north', 'east', 'south', 'west']; let s = 0
    for (;; s++) { const here = name(x, y, z); assert.match(here, /rail\[/, `no track at step ${s}: ${here}`); assert.equal(name(x, y + 1, z), 'air'); assert.doesNotMatch(name(x, y - 1, z), /^(air|water)/); if (along(x, z) >= 51) break; const up = here.includes(`ascending_${NAMES[look]}`); x += fx; z += fz; if (up) y++; else if (!/rail\[/.test(name(x, y, z))) { y--; assert.match(name(x, y, z), new RegExp(`ascending_${NAMES[(look + 2) % 4]}`), `track breaks at step ${s}`) } }
    assert.ok([...out.values()].filter(q => /log/.test(q)).length > 300)
  }
})
test('bridge: a new style is tried on several crossings, then fits the real one', async () => {
  const good = "for (let v = 0; v <= length; v++) { const h = Math.round(far * v / length); box(-2, h, v, 2, h, v, 'spruce_planks'); if (v % 8 === 4) for (const u of [-2, 2]) box(u, bed(v, u) ?? -45, v, u, h - 1, v, 'spruce_log') }"; const blocks = new Set(['spruce_planks', 'spruce_log'])
  for (const g of GAPS) { assert.deepEqual(inspectBridge(await draw(good, g), blocks, g), []); assert.match(inspectBridge(await draw("box(-2,0,0,2,0,9,'spruce_planks')", g), blocks, g).join(), /can't walk across/) }
  const map = land(272, (_x, z) => (z >= -4 ? 73 : z > -50 ? 45 : 64)); const p = await bridge(map, { x: 0, y: 74, z: 0 }, 0, '', { say: 'a plank bridge' }, g => draw(good, g)); assert.ok(typeof p !== 'string', String(p)); const { out } = decode(encode(map, p))
  const name = (x: number, y: number, z: number) => (out.get(`${x},${y},${z}`) ?? 'minecraft:' + map.name(x, y, z)).replace('minecraft:', ''); const seen = walk((x, y, z) => name(x, y, z), [0, 74, 0], 40); assert.ok(seen.size > 0); assert.equal(name(0, 73, -5), 'spruce_planks')
})

test('city: landmarks go where the land suits them, roads reach every door, and nothing overlaps', async () => {
  const map = wild(); const said: string[] = []; const block = (w: number, d: number, t: number, b: string) => ({ say: 'a hall', ops: [[-(w >> 1), 0, -(d >> 1), w >> 1, 0, d >> 1, 'smooth_stone'], [-(w >> 1), 1, -(d >> 1), w >> 1, t, d >> 1, b]] as [number, number, number, number, number, number, string][] })
  const site = (name: string, need: 'water' | 'high' | 'flat' | 'any', x: number, z: number, wide = 41) => ({ name, what: name, need, x, z, wide, deep: 31, tall: 20, front: 'south' as const })
  const m: Master = { name: 'Test City', say: 'a test city', style: '', road: 'modern', sites: [site('academy', 'flat', 0, -40, 55), site('seaport', 'water', 90, 60), site('spaceport', 'high', -90, -90), site('hall', 'any', -60, 80)], links: [[0, 1], [0, 2]], fill: [{ name: 'home', what: 'home', count: 8, wide: 11, deep: 11, tall: 12 }] }
  const p = await raise(map, { x: 0, y: HILLS(0, 0) + 1, z: 0 }, { tell: t => said.push(t), plan: async land => { assert.match(land, /~/); return m }, design: async what => (what === 'home' ? block(11, 11, 12, 'bricks') : block(what === 'academy' ? 55 : 41, 31, 20, 'white_concrete')) })
  assert.ok(typeof p !== 'string', String(p)); const sites = p.sites as { name: string; min: number[]; max: number[] }[]; assert.equal(sites.length, 4, said.join('\n')); const { out, h } = decode(encode(map, p)); assert.equal(h.built, 0)
  for (const a of sites) for (const b of sites) if (a !== b) assert.ok(a.max[0]! < b.min[0]! || b.max[0]! < a.min[0]! || a.max[2]! < b.min[2]! || b.max[2]! < a.min[2]!, `${a.name} overlaps ${b.name}`)
  const by = (n: string) => sites.find(s => s.name === n)!; const wetness = (s: { min: number[]; max: number[] }) => { let w = 0; let n = 0; for (let x = s.min[0]!; x <= s.max[0]!; x++) for (let z = s.min[2]!; z <= s.max[2]!; z++) { n++; if (HILLS(x, z) < 66) w++ } return w / n }
  assert.ok(wetness(by('seaport')) > 0.15, `the seaport is on dry land: ${wetness(by('seaport'))}`); assert.ok(by('spaceport').min[1]! > by('seaport').min[1]! + 15, 'the spaceport is not up high')
  const name = (x: number, y: number, z: number) => (out.get(`${x},${y},${z}`) ?? 'minecraft:' + map.name(x, y, z)).replace('minecraft:', ''); const seen = walk(name, [h.spot.x, h.spot.y, h.spot.z], 220)
  const doors = (h.sites as { name: string; front: number[]; min: number[] }[]); for (const d of doors) assert.ok([...Array(9).keys()].some(i => [-1, 0, 1, 2].some(e => seen.has(`${d.front[0]! + (i % 3) - 1},${d.min[1]! + e},${d.front[1]! + Math.floor(i / 3) - 1}`))), `can't walk to the ${d.name}`)
  for (const k of out.keys()) { const [a, b, c] = k.split(',').map(Number) as [number, number, number]; assert.ok(h.regions.some((r: { min: number[]; max: number[] }) => a >= r.min[0]! && a <= r.max[0]! && b >= r.min[1]! && b <= r.max[1]! && c >= r.min[2]! && c <= r.max[2]!), `${k} would not be undone`) }
  assert.match(p.say as string, /4 landmarks and [4-8] other/); assert.ok(survey(map, { x: 0, y: 80, z: 0 }).text.split('\n').length > 20)
})

test('the small model is held to what it was offered', async () => {
  const { settle } = await import('../planner/route.ts'); const { slug } = await import('../planner/invent.ts')
  const a = (action: string, thing = '', design = '') => settle({ action, thing, design, reply: 'Hi <there>!' }, ['lighthouse.json'])
  assert.equal(a('known', '', 'lighthouse.json').action, 'known'); assert.equal(a('known', 'a barn', '../../secret.json').action, 'create'); assert.equal(a('known', '', 'nope.json').action, 'none'); assert.equal(a('city').action, 'none'); assert.equal(a('none').reply, 'Hi there!'); assert.equal(a('create', 'a "big" $(barn)').thing, 'a big barn')
  assert.equal(a('create', 'railroad bridge and trellis').action, 'bridge'); assert.equal(a('create', 'a garden with a bridge').action, 'create')
  const long = 'year 2400 space and sea port with a science academy'; assert.notEqual(slug(long), slug(long + ' and a zoo')); assert.equal(slug('Water tower'), 'water_tower')
})

test('footings that reach below the map are cut off, not an error', () => {
  const v = new Volume([0, 30, 0], [4, 8, 4], ['minecraft:stone', 'minecraft:air'], new Uint16Array(128))
  v.draw([{ name: 'a', orders: [{ text: '/fill 1 27 1 1 32 1 oak_planks', at: { x: 0, y: 0, z: 0 } }] }]); assert.equal(v.changes(1).flat().length, 3)
  assert.throws(() => v.draw([{ name: 'a', orders: [{ text: '/fill 9 31 1 9 32 1 oak_planks', at: { x: 0, y: 0, z: 0 } }] }]), /outside/)
})
