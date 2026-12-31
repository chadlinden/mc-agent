import type { BlockMap } from './blocks.ts'
import type { Vec } from './vec.ts'
import { groundAt, type Village } from './village.ts'

export interface Order { text: string; at: Vec }
export interface Phase { name: string; orders: Order[] }
export interface Fort { phases: Phase[]; undo: Phase; box: { minX: number; maxX: number; minZ: number; maxZ: number }; gates: Vec[]; walkway: Vec[]; count: number }

interface Side { name: string; at: (s: number, off: number) => [number, number]; from: number; to: number; up: number; down: number; gate: string; inward: number }

const WALL = 'stone_bricks'
const TRIM = 'deepslate_bricks'
const MARGIN = 6      // clear space between the village and the wall
const HEIGHT = 4      // walkway height above the ground on either side
const REACH_OUT = 4   // how far outside to look for high ground something could jump from
const TOWER = 7
const FULL = /^(grass_block|dirt|coarse_dirt|podzol|sand|red_sand|gravel|stone|snow|moss_block|andesite|diorite|granite)$/

/**
 * Plans a defended wall round a village: a walkway on top that steps with the terrain, a tower at each corner,
 * a gate on each side, lights everywhere and golems. Everything becomes ordinary fill, setblock and summon commands.
 */
export function planFort(map: BlockMap, v: Village, tag: string): Fort {
  const [X0, X1, Z0, Z1] = [v.minX - MARGIN - 3, v.maxX + MARGIN + 3, v.minZ - MARGIN - 3, v.maxZ + MARGIN + 3]
  const heights = new Map<string, number>()
  const ground = (x: number, z: number) => {
    const k = `${x},${z}`; let h = heights.get(k)
    if (h === undefined) {
      const g = groundAt(map, x, z, v.center.y)
      if (g === null) throw new Error(`I can't see the ground at ${x}, ${z}`)
      heights.set(k, h = g)
    }
    return h
  }
  // stairs data values: 0 climbs toward +x, 1 toward -x, 2 toward +z, 3 toward -z. Ladders: 2 faces -z, 3 +z, 4 -x, 5 +x.
  const sides: Side[] = [
    { name: 'north', at: (s, o) => [s, Z0 + o], from: X0, to: X1, up: 0, down: 1, gate: 'north', inward: 3 },
    { name: 'east', at: (s, o) => [X1 - o, s], from: Z0, to: Z1, up: 2, down: 3, gate: 'east', inward: 4 },
    { name: 'south', at: (s, o) => [s, Z1 - o], from: X0, to: X1, up: 0, down: 1, gate: 'south', inward: 2 },
    { name: 'west', at: (s, o) => [X0 + o, s], from: Z0, to: Z1, up: 2, down: 3, gate: 'west', inward: 5 },
  ]
  const towers = [[X0 - 1, Z0 - 1], [X1 - TOWER + 2, Z0 - 1], [X1 - TOWER + 2, Z1 - TOWER + 2], [X0 - 1, Z1 - TOWER + 2]].map(([x, z]) => ({ x: x!, z: z!, top: 0, base: 0 }))

  // Gates go where a village path meets the wall, or else on the flattest spot near the middle.
  const gates = sides.map(side => {
    let best = Math.round((side.from + side.to) / 2); let score = Infinity
    for (let s = side.from + TOWER + 6; s <= side.to - TOWER - 6; s++) {
      const hs = [-3, -2, -1, 0, 1, 2, 3].flatMap(o => [-1, 0, 1].map(d => ground(...side.at(s + d, o))))
      const path = [0, 1, 2, 3].some(o => { const [x, z] = side.at(s, o); return map.name(x, ground(x, z), z) === 'grass_path' })
      const wet = map.isWater(side.at(s, 1)[0], ground(...side.at(s, 1)) + 1, side.at(s, 1)[1])
      const value = (Math.max(...hs) - Math.min(...hs)) * 6 + Math.abs(s - (side.from + side.to) / 2) * 0.4 - (path ? 25 : 0) + (wet ? 100 : 0)
      if (value < score) { score = value; best = s }
    }
    return { s: best, floor: ground(...side.at(best, 1)) }
  })

  // Walkway height: clear of the ground on both sides, and never more than one step every three blocks.
  interface Stop { need: number; width: number; set: (top: number) => void }
  const tops = sides.map(() => new Map<number, number>())
  const ring: Stop[] = []
  const addSide = (i: number, reverse: boolean) => {
    const side = sides[i]!; const list: Stop[] = []
    for (let s = side.from + TOWER - 1; s <= side.to - TOWER + 1; s++) {
      let need = -Infinity
      for (let o = -REACH_OUT; o <= 3; o++) need = Math.max(need, ground(...side.at(s, o)) + HEIGHT)
      if (Math.abs(s - gates[i]!.s) <= 3) need = Math.max(need, gates[i]!.floor + 5)
      list.push({ need, width: 1, set: t => tops[i]!.set(s, t) })
    }
    ring.push(...(reverse ? list.reverse() : list))
  }
  const addTower = (i: number) => {
    const t = towers[i]!; let need = -Infinity; t.base = Infinity
    for (let x = t.x - 3; x < t.x + TOWER + 3; x++) for (let z = t.z - 3; z < t.z + TOWER + 3; z++) {
      const g = ground(x, z); need = Math.max(need, g + HEIGHT)
      if (x >= t.x && x < t.x + TOWER && z >= t.z && z < t.z + TOWER) t.base = Math.min(t.base, g)
    }
    ring.push({ need, width: 1, set: top => { t.top = top } })
  }
  addTower(0); addSide(0, false); addTower(1); addSide(1, false); addTower(2); addSide(2, true); addTower(3); addSide(3, true)
  const n = ring.length
  ring.forEach((stop, i) => {
    let top = -Infinity
    ring.forEach((o, j) => { const d = Math.min(Math.abs(i - j), n - Math.abs(i - j)); top = Math.max(top, o.need - Math.floor(d / 3)) })
    stop.set(top)
  })
  const towerAt: [number, number][] = [[0, 1], [1, 2], [3, 2], [0, 3]] // tower at the low and high end of each side
  const topOf = (i: number, s: number) => tops[i]!.get(s) ?? towers[towerAt[i]![s < (sides[i]!.from + sides[i]!.to) / 2 ? 0 : 1]!]!.top

  const phases: Phase[] = []
  const phase = (name: string) => { const p: Phase = { name, orders: [] }; phases.push(p); return p.orders }
  const box = (out: Order[], at: Vec, a: number[], b: number[], block: string) => {
    const lo = a.map((x, i) => Math.min(x, b[i]!)); const hi = a.map((x, i) => Math.max(x, b[i]!))
    if (hi[1]! < lo[1]!) return
    const one = lo.every((x, i) => x === hi[i])
    out.push({ text: one ? `/setblock ${lo.join(' ')} ${block}` : `/fill ${lo.join(' ')} ${hi.join(' ')} ${block}`, at })
  }
  const walkway: Vec[] = []

  const buildTower = (i: number) => {
    const t = towers[i]!; const out = phase(`tower ${i + 1} of 4`)
    const [x0, z0, x1, z1, T] = [t.x, t.z, t.x + TOWER - 1, t.z + TOWER - 1, t.top]
    const [cx, cz] = [x0 + 3, z0 + 3]; const at = { x: cx + 1.5, y: T + 7, z: cz + 1.5 }
    const put = (a: number[], b: number[], block: string) => box(out, at, a, b, block)
    put([x0, T + 1, z0], [x1, T + 10, z1], 'air')
    put([x0, t.base, z0], [x1, T, z1], WALL)
    for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]] as const) { put([x, t.base, z], [x, T + 6, z], TRIM); put([x, T + 7, z], [x, T + 7, z], 'lantern') }
    put([x0 + 1, T + 5, z0 + 1], [x1 - 1, T + 5, z1 - 1], WALL)
    for (const [a, b] of [[[x0 + 1, z0], [x1 - 1, z0]], [[x0 + 1, z1], [x1 - 1, z1]], [[x0, z0 + 1], [x0, z1 - 1]], [[x1, z0 + 1], [x1, z1 - 1]]] as const) put([a[0], T + 5, a[1]], [b[0], T + 6, b[1]], WALL)
    for (const d of [2, 4]) for (const [x, z] of [[x0 + d, z0], [x0 + d, z1], [x0, z0 + d], [x1, z0 + d]] as const) put([x, T + 6, z], [x, T + 6, z], 'air') // gaps to look out of
    // a low wall at walkway level on the two outer sides
    const [ox, oz] = [i === 0 || i === 3 ? x0 : x1, i < 2 ? z0 : z1]
    put([x0 + 1, T + 1, oz], [x1 - 1, T + 1, oz], WALL); put([ox, T + 1, z0 + 1], [ox, T + 1, z1 - 1], WALL)
    put([cx, T + 1, cz], [cx, T + 5, cz], TRIM)
    put([cx + 1, T + 1, cz], [cx + 1, T + 5, cz], 'ladder ["facing_direction"=5]')
    for (const [x, z] of [[cx - 2, cz - 2], [cx + 2, cz + 2]] as const) put([x, T + 4, z], [x, T + 4, z], 'lantern ["hanging"=true]')
    put([cx, T + 6, cz], [cx, T + 6, cz], 'lantern')
  }

  const buildSide = (i: number, reverse: boolean) => {
    const side = sides[i]!; const out = phase(`${side.name} wall`); const gate = gates[i]!
    const list = [...tops[i]!.keys()]; if (reverse) list.reverse()
    const cell = (s: number, o: number, y: number) => { const [x, z] = side.at(s, o); return [x, y, z] }
    for (let a = 0; a < list.length;) {
      const T = topOf(i, list[a]!); let b = a
      while (b + 1 < list.length && b - a < 7 && topOf(i, list[b + 1]!) === T) b++
      const [s0, s1] = [list[a]!, list[b]!]; const run = list.slice(a, b + 1)
      const gs = run.flatMap(s => [0, 1, 2].map(o => ground(...side.at(s, o))))
      const outside = Math.max(...run.flatMap(s => [-1, -2].map(o => ground(...side.at(s, o)))))
      const mid = side.at(s0, 1.5); const at = { x: mid[0] + 0.5, y: T + 1, z: mid[1] + 0.5 }
      const put = (p: number[], q: number[], block: string) => box(out, at, p, q, block)
      put(cell(s0, -2, outside + 1), cell(s1, -1, T + 6), 'air')
      put(cell(s0, 0, T + 1), cell(s1, 3, T + 6), 'air')
      put(cell(s0, 0, Math.min(...gs)), cell(s1, 2, T), WALL)
      put(cell(s0, -1, T), cell(s1, -1, T), WALL) // a lip, so spiders can't climb over
      put(cell(s0, 0, T + 1), cell(s1, 0, T + 1), WALL)
      for (const s of run) {
        if (s % 2 === 0) put(cell(s, 0, T + 2), cell(s, 0, T + 2), WALL)
        if (s % 8 === 0) {
          put(cell(s, 0, T + 3), cell(s, 0, T + 3), 'lantern')
          if (Math.abs(s - gate.s) > 3) put(cell(s, -1, ground(...side.at(s, -1))), cell(s, -1, T - 1), TRIM)
        }
        const w = side.at(s, 1); walkway.push({ x: w[0] + 0.5, y: T + 1, z: w[1] + 0.5 })
      }
      a = b + 1
    }
    // steps, wherever the walkway changes height, including where it meets the towers
    for (let s = side.from + TOWER - 2; s <= side.to - TOWER + 1; s++) {
      const [a, b] = [topOf(i, s), topOf(i, s + 1)]
      if (a === b) continue
      const low = a < b ? s : s + 1; const y = Math.min(a, b) + 1; const [x, z] = side.at(low, 1)
      box(out, { x: x + 0.5, y: y + 1, z: z + 0.5 }, cell(low, 1, y), cell(low, 2, y), `stone_brick_stairs ["weirdo_direction"=${a < b ? side.up : side.down}]`)
    }
    // the gate: two gates high, bars above, lit from the ceiling
    const { s, floor } = gate; const T = topOf(i, s); const [gx, gz] = side.at(s, 1); const at = { x: gx + 0.5, y: T + 1, z: gz + 0.5 }
    const put = (p: number[], q: number[], block: string) => box(out, at, p, q, block)
    put(cell(s - 1, -2, floor + 1), cell(s + 1, 4, floor + 3), 'air')
    put(cell(s - 1, -2, floor), cell(s + 1, 4, floor), WALL)
    for (const d of [-2, 2]) put(cell(s + d, -1, floor), cell(s + d, -1, T), TRIM)
    put(cell(s - 1, 1, floor + 1), cell(s + 1, 1, floor + 2), `fence_gate ["minecraft:cardinal_direction"="${side.gate}"]`)
    put(cell(s - 1, 1, floor + 3), cell(s + 1, 1, floor + 3), 'iron_bars')
    put(cell(s, 2, floor + 3), cell(s, 2, floor + 3), 'lantern ["hanging"=true]')
    put(cell(s, 0, floor + 3), cell(s, 0, floor + 3), 'lantern ["hanging"=true]')
    // a ladder up to the walkway, just inside
    const up = s + 5; const Tu = topOf(i, up)
    put(cell(up, 3, ground(...side.at(up, 3)) + 1), cell(up, 3, Tu), `ladder ["facing_direction"=${side.inward}]`)
  }

  buildTower(0); buildSide(0, false); buildTower(1); buildSide(1, false); buildTower(2); buildSide(2, true); buildTower(3); buildSide(3, true)

  // Lights: every block inside within a few steps of one, so nothing hostile spawns.
  const lights = phase('lights'); let row = 0
  for (let z = Z0 + 7; z <= Z1 - 7; z += 6, row++) {
    const xs = []; for (let x = X0 + 7; x <= X1 - 7; x += 6) xs.push(x)
    if (row % 2) xs.reverse()
    xs.forEach((x0, col) => {
      for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1], [2, 0], [0, 2]] as const) {
        const [x, zz] = [x0 + dx, z + dz]; const y = ground(x, zz)
        const free = (h: number) => /^(air|short_grass|fern|dandelion|poppy|snow_layer)$/.test(map.name(x, h, zz))
        if (!FULL.test(map.name(x, y, zz)) || !free(y + 1) || !free(y + 2)) continue
        const at = { x: x + 0.5, y: y + 6, z: zz + 0.5 }
        if ((row + col) % 3 === 0) { lights.push({ text: `/setblock ${x} ${y + 1} ${zz} oak_fence`, at }, { text: `/setblock ${x} ${y + 2} ${zz} lantern`, at }) } else lights.push({ text: `/setblock ${x} ${y + 1} ${zz} torch`, at })
        break
      }
    })
  }

  const golems = phase('golems'); const inside = gates.map((g, i) => sides[i]!.at(g.s, 8))
  for (const [x, z] of [...inside, [v.center.x, v.center.z], [v.center.x + 6, v.center.z + 6]] as [number, number][]) {
    const y = ground(x, z) + 2
    golems.push({ text: `/summon iron_golem ${x} ${y} ${z}`, at: { x: x + 0.5, y: y + 5, z: z + 0.5 } })
  }

  // Save the land first, in tiles small enough to be loaded all at once.
  const save = { name: 'saving the land, in case you want it back', orders: [] as Order[] }; const undo: Phase = { name: 'putting the land back', orders: [] }
  const low = Math.min(...heights.values()) - 1; const high = Math.max(...towers.map(t => t.top), ...tops.flatMap(t => [...t.values()])) + 10
  let tile = 0
  for (let x = X0 - 3; x <= X1 + 3; x += 48) for (let z = Z0 - 3; z <= Z1 + 3; z += 48, tile++) {
    const [ex, ez] = [Math.min(x + 47, X1 + 3), Math.min(z + 47, Z1 + 3)]; const at = { x: (x + ex) / 2, y: high, z: (z + ez) / 2 }
    save.orders.push({ text: `/structure save sparky:${tag}_${tile} ${x} ${low} ${z} ${ex} ${high} ${ez} false disk true`, at })
    undo.orders.push({ text: `/structure load sparky:${tag}_${tile} ${x} ${low} ${z}`, at })
  }
  phases.unshift(save)
  return { phases, undo, box: { minX: X0, maxX: X1, minZ: Z0, maxZ: Z1 }, gates: gates.map((g, i) => { const [x, z] = sides[i]!.at(g.s, 1); return { x, y: g.floor + 1, z } }), walkway, count: phases.reduce((s, p) => s + p.orders.length, 0) }
}
