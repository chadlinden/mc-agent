import type { Order, Phase } from '../../bedrock/src/fort.ts'
import { groundAt } from '../../bedrock/src/village.ts'
import type { Volume } from './volume.ts'

type P = { x: number; y: number; z: number }
export interface MineWork { up: [number, number]; top: P; barrels: P[]; levels: { stop: P; branches: { x: number; z: number; dx: number; dz: number; from: number; to: number }[] }[] }
export interface MinePlan { say: string; phases: Phase[]; spot: P; regions: { min: number[]; max: number[] }[]; mine: MineWork }

const HALF = 22        // the town reaches this far from its middle
const LEVELS = [14, -54] // tunnel floors: good for iron, then for diamonds
const ARM = 42; const BRANCH = 28
const NAMES = ['north', 'east', 'south', 'west']
const AWAY = 3

/** A walled mining town, with a railway sloping down to two levels of branching tunnels. */
export function planMine(map: Volume, near: P): MinePlan | string {
  // ---- where: the flattest empty ground close by
  let best: { x: number; z: number; y: number; high: number; low: number; cost: number } | null = null; let blocked = false
  for (let dx = -24; dx <= 24; dx += 8) for (let dz = -24; dz <= 24; dz += 8) {
    const [cx, cz] = [near.x + dx, near.z + dz]; const hs: number[] = []; let wet = 0; let bad = false
    for (let x = cx - HALF - AWAY; x <= cx + HALF + AWAY && !bad; x += 3) for (let z = cz - HALF - AWAY; z <= cz + HALF + AWAY; z += 3) { const g = groundAt(map as never, x, z, near.y); if (g === null) { bad = true; break } hs.push(g); if (map.isWater(x, g + 1, z)) wet++ }
    if (bad) continue
    hs.sort((a, b) => a - b); const y = hs[hs.length >> 1]!; const [low, high] = [hs[0]!, hs.at(-1)!]
    const cost = hs.reduce((s, h) => s + Math.abs(h - y), 0) / hs.length + (high - low) * 0.15 + wet / hs.length * 25 + Math.hypot(dx, dz) * 0.03
    if (best && cost >= best.cost) continue
    let built = false
    for (let x = cx - HALF - AWAY; x <= cx + HALF + AWAY && !built; x++) for (let z = cz - HALF - AWAY; z <= cz + HALF + AWAY && !built; z++) for (let h = low - 4; h <= Math.min(high + 30, map.min[1]! + map.size[1]! - 1); h++) if (!map.isNatural(x, h, z)) { built = true; break }
    if (built) { blocked = true; continue }
    best = { x: cx, z: cz, y, high, low, cost }
  }
  if (!best) return blocked ? "Someone has already built around there, and I don't want to flatten it. Try an emptier spot." : "I can't make out the ground there. Try another spot."
  if (best.cost > 7) return "It's too hilly or too wet there for a town. Try somewhere flatter."
  if (best.y > 95) return "That's too high up for the railway to reach the diamonds. Try somewhere lower."
  const Y = best.y; const MOUTH = -6; const REST = 7 // each level's landing is this long

  // The railway: one long slope with a flat landing at each level. v runs south, so the mine goes toward -v.
  interface Cell { v: number; y: number; flat: boolean }
  const line: Cell[] = []; const landings: number[] = []; let v = MOUTH; let y = Y
  for (const floor of LEVELS) { while (y >= floor + 1) line.push({ v: v--, y: y--, flat: false }); y = floor + 1; landings.push(v - 3); for (let i = 0; i < REST; i++) line.push({ v: v--, y, flat: true }); y-- }
  const END = v

  // ---- which way: whichever of the four directions runs into the least that someone built
  const spin = (k: number, u: number, w: number): [number, number] => k === 0 ? [u, w] : k === 1 ? [-w, u] : k === 2 ? [-u, -w] : [w, -u]
  let turn = 0; let fewest = Infinity
  for (let k = 0; k < 4; k++) {
    let hits = 0; const look = (u: number, h: number, w: number) => { const [a, b] = spin(k, u, w); const [x, z] = [best!.x + a, best!.z + b]; if (map.index(x, h, z) < 0) hits += 1000; else if (!map.isNatural(x, h, z)) hits++ }
    for (const c of line) for (let u = -2; u <= 2; u++) for (let h = c.y - 1; h <= c.y + 6; h++) look(u, h, c.v)
    LEVELS.forEach((f, i) => { for (let u = -ARM; u <= ARM; u++) for (let w = -BRANCH; w <= BRANCH; w += 2) look(u, f + 1, landings[i]! + w) })
    if (hits < fewest) { fewest = hits; turn = k }
  }
  if (fewest >= 1000) return "I can't see far enough underground there. Try another spot."

  // ---- drawing, in town coordinates
  const at = (u: number, w: number): [number, number] => { const [a, b] = spin(turn, u, w); return [best!.x + a, best!.z + b] }
  const way = (d: string) => NAMES[(NAMES.indexOf(d) + turn) % 4]!
  const phases: Phase[] = []; let out: Order[] = []
  const phase = (name: string) => { out = []; phases.push({ name, orders: out }) }
  const nowhere = { x: 0, y: 0, z: 0 }
  const box = (u0: number, y0: number, w0: number, u1: number, y1: number, w1: number, block: string) => {
    const [a, b] = at(u0, w0); const [c, d] = at(u1, w1); if (y1 < y0) return
    const turned = block.replace(/(facing|shape)=(\w+)/, (_, k, s) => `${k}=${k === 'facing' ? (NAMES.includes(s) ? way(s) : s) : s.startsWith('ascending_') ? 'ascending_' + way(s.slice(10)) : (turn % 2 ? { north_south: 'east_west', east_west: 'north_south' }[s as string] : s)}`)
    out.push({ text: `/fill ${Math.min(a, c)} ${y0} ${Math.min(b, d)} ${Math.max(a, c)} ${y1} ${Math.max(b, d)} ${turned}`, at: nowhere })
  }
  const dot = (u: number, h: number, w: number, block: string) => box(u, h, w, u, h, w, block)
  const brick = (h: number) => (h > 0 ? 'stone_bricks' : 'deepslate_bricks')
  const firm = (u: number, h: number, w: number) => { const [x, z] = at(u, w); return map.isFirm(x, h, z) }
  const [S, N] = [HALF, -HALF]

  phase('levelling the ground')
  for (let u = N - AWAY; u <= S + AWAY; u += 17) for (let w = N - AWAY; w <= S + AWAY; w += 17) box(u, Y + 1, w, Math.min(u + 16, S + AWAY), Math.max(Y + 24, best.high + 18), Math.min(w + 16, S + AWAY), 'air')
  box(N, Math.min(Y - 3, best.low - 1), N, S, Y - 1, S, 'dirt'); box(N, Y, N, S, Y, S, 'grass_block')

  phase('the mine shaft')
  for (const c of line) { box(-2, c.y - 1, c.v, 2, Math.min(c.y + 6, Y), c.v, brick(c.y)) }
  LEVELS.forEach((f, i) => { // galleries, lined on the floor and sealed wherever they meet a cave
    const c = landings[i]!; box(-ARM, f, c - 1, ARM, f, c + 1, brick(f)); box(-ARM - 1, f, c - 1, -ARM - 1, f + 4, c + 1, brick(f)); box(ARM + 1, f, c - 1, ARM + 1, f + 4, c + 1, brick(f))
    for (let u = -ARM; u <= ARM; u++) { for (let h = f + 1; h <= f + 4; h++) for (const w of [c - 2, c + 2]) if (!firm(u, h, w)) dot(u, h, w, brick(f)); for (let w = c - 1; w <= c + 1; w++) if (!firm(u, f + 5, w)) dot(u, f + 5, w, brick(f)) }
  })
  for (const c of line) box(-1, c.y + (c.flat ? 0 : 0), c.v, 1, c.y + 5, c.v, 'air')
  const levels: MineWork['levels'] = []
  LEVELS.forEach((f, i) => {
    const c = landings[i]!; box(-ARM, f + 1, c - 1, ARM, f + 4, c + 1, 'air'); const branches: MineWork['levels'][number]['branches'] = []
    for (let n = 6; n <= ARM; n += 4) for (const u of [n, -n]) for (const s of [-1, 1]) {
      for (let k = 2; k <= 4; k++) { // the first few blocks of every tunnel
        box(u, f + 1, c + s * k, u, f + 2, c + s * k, 'air')
        for (const [a, h] of [[u - 1, f + 1], [u - 1, f + 2], [u + 1, f + 1], [u + 1, f + 2], [u, f], [u, f + 3]] as const) if (!firm(a, h, c + s * k)) dot(a, h, c + s * k, brick(f))
      }
      for (const h of [f + 1, f + 2]) if (!firm(u, h, c + s * 5)) dot(u, h, c + s * 5, brick(f))
      dot(u, f + 1, c + s * 3, 'torch')
      const [x, z] = at(u, c); const [x1, z1] = at(u, c + s); branches.push({ x, z, dx: x1 - x, dz: z1 - z, from: 5, to: BRANCH })
    }
    for (let n = 8; n <= ARM; n += 8) for (const u of [n, -n]) { for (const w of [c - 2, c + 2]) box(u, f + 1, w, u, f + 4, w, 'dark_oak_log'); box(u, f + 5, c - 2, u, f + 5, c + 2, `dark_oak_log[axis=${turn % 2 ? 'x' : 'z'}]`); dot(u, f + 4, c, 'lantern[hanging=true]') }
    const [x, z] = at(-1, c); levels.push({ stop: { x, y: f + 1, z }, branches })
    for (const w of [c + 2, c + 3]) dot(1, f + 1, w, 'barrel[facing=up]')
  })
  line.forEach((c, i) => { // track on the left, steps on the right
    if (c.flat) { dot(-1, c.y, c.v, 'rail[shape=north_south]'); return }
    if (i % 4 === 0 || line[i - 1]?.flat || line[i + 1]?.flat) dot(-1, c.y - 1, c.v, 'redstone_block')
    dot(-1, c.y, c.v, 'powered_rail[shape=ascending_south,powered=true]'); box(0, c.y, c.v, 1, c.y, c.v, `${c.y > 0 ? 'stone_brick' : 'deepslate_brick'}_stairs[facing=south]`)
    if (i % 8 === 0 && c.y < Y - 6) { for (const u of [-2, 2]) box(u, c.y, c.v, u, c.y + 5, c.v, 'dark_oak_log'); box(-2, c.y + 6, c.v, 2, c.y + 6, c.v, `dark_oak_log[axis=${turn % 2 ? 'z' : 'x'}]`); dot(0, c.y + 5, c.v, 'lantern[hanging=true]') }
  })
  LEVELS.forEach((f, i) => { for (const w of [landings[i]! - 3, landings[i]! + 3]) dot(0, f + 5, w, 'lantern[hanging=true]') })

  phase('streets')
  box(-2, Y, 3, 2, Y, S, 'gravel'); box(N + 4, Y, 7, S - 4, Y, 9, 'gravel'); box(3, Y, -14, 4, Y, 8, 'gravel'); box(-5, Y, -14, -4, Y, 8, 'gravel')

  phase('the town wall')
  const T = Y + 4
  for (const s of [-1, 1]) { const [a, b] = s < 0 ? [N, N + 2] : [S - 2, S]; box(N, Y - 1, a, S, T, b, 'stone_bricks'); box(a, Y - 1, N, b, T, S, 'stone_bricks'); box(N, T + 1, s * S, S, T + 1, s * S, 'stone_bricks'); box(s * S, T + 1, N, s * S, T + 1, S, 'stone_bricks') }
  for (let n = N; n <= S; n += 2) for (const s of [N, S]) { dot(n, T + 2, s, n % 8 ? 'stone_brick_wall' : 'lantern'); dot(s, T + 2, n, n % 8 ? 'stone_brick_wall' : 'lantern') }
  for (let n = N + 4; n <= S - 4; n += 6) for (const s of [N, S]) { box(n, Y, s, n, T, s, 'deepslate_bricks'); box(s, Y, n, s, T, n, 'deepslate_bricks') }
  for (const a of [N, S - 4]) for (const b of [N, S - 4]) { // corner towers
    for (const p of [a, a + 4]) for (const q of [b, b + 4]) box(p, Y, q, p, T + 4, q, 'dark_oak_log')
    for (let k = 0; k < 3; k++) box(a - 1 + k, T + 5 + k, b - 1 + k, a + 5 - k, T + 5 + k, b + 5 - k, k === 0 ? 'spruce_slab' : 'spruce_planks')
    dot(a + 2, T + 4, b + 2, 'lantern[hanging=true]')
    box(a, T, b, a + 4, T, b + 4, 'stone_bricks')
  }
  box(-1, Y + 1, S - 2, 1, Y + 3, S, 'air'); box(-1, Y, S - 2, 1, Y, S + AWAY, 'gravel') // the gate
  for (const u of [-2, 2]) box(u, Y, S, u, T + 3, S, 'dark_oak_log'); box(-2, T + 3, S, 2, T + 3, S, `dark_oak_log[axis=${turn % 2 ? 'z' : 'x'}]`)
  box(-1, Y + 1, S - 1, 1, Y + 2, S - 1, 'spruce_fence_gate[facing=south]'); box(-1, Y + 3, S - 1, 1, Y + 3, S - 1, 'iron_bars')
  for (const u of [-1, 1]) dot(u, T + 2, S, 'lantern[hanging=true]')
  for (const u of [-5, 5]) box(u, Y + 1, S - 3, u, T, S - 3, 'ladder[facing=north]')
  for (const [u, d] of [[N + 3, 'east'], [S - 3, 'west']] as const) box(u, Y + 1, 0, u, T, 0, `ladder[facing=${d}]`)

  phase('the headframe')
  box(-1, Y + 1, MOUTH - 5, 1, Y + 8, MOUTH + 1, 'air')
  for (const u of [-2, 2]) box(u, Y + 1, MOUTH - 5, u, Y + 1, MOUTH, 'dark_oak_fence'); box(-2, Y + 1, MOUTH - 6, 2, Y + 1, MOUTH - 6, 'dark_oak_fence')
  for (const u of [-3, 3]) for (const w of [MOUTH - 6, MOUTH + 1]) box(u, Y, w, u, Y + 9, w, 'dark_oak_log')
  for (const w of [MOUTH - 6, MOUTH + 1]) for (const h of [5, 9]) box(-3, Y + h, w, 3, Y + h, w, `dark_oak_log[axis=${turn % 2 ? 'z' : 'x'}]`)
  for (const u of [-3, 3]) for (const h of [5, 9]) box(u, Y + h, MOUTH - 5, u, Y + h, MOUTH, `dark_oak_log[axis=${turn % 2 ? 'x' : 'z'}]`)
  box(-4, Y + 10, MOUTH - 7, 4, Y + 10, MOUTH + 2, 'spruce_slab'); box(-3, Y + 10, MOUTH - 6, 3, Y + 10, MOUTH + 1, 'spruce_planks'); box(-2, Y + 11, MOUTH - 5, 2, Y + 11, MOUTH, 'spruce_slab')
  for (const w of [MOUTH - 4, MOUTH]) dot(0, Y + 9, w, 'lantern[hanging=true]')
  for (const u of [-3, 3]) dot(u, Y + 4, MOUTH + 2, 'wall_torch[facing=south]')

  phase('the storehouse and station')
  box(-1, Y, MOUTH + 1, -1, Y, 6, 'stone_bricks'); box(-1, Y + 1, MOUTH + 1, -1, Y + 1, 5, 'rail[shape=north_south]'); dot(-1, Y + 1, 6, 'dark_oak_log')
  const barrels: P[] = []
  { const [a, b, c, d] = [-15, -5, -5, 5] // u from a to b, v from c to d, open to the track on its east side
    box(a, Y, c, b, Y, d, 'spruce_planks'); box(a, Y + 1, c, a, Y + 5, d, 'spruce_planks'); box(a, Y + 1, c, b, Y + 5, c, 'spruce_planks'); box(a, Y + 1, d, b, Y + 5, d, 'spruce_planks')
    for (const w of [c, 0, d]) for (const u of [a, b]) box(u, Y + 1, w, u, Y + 5, w, 'dark_oak_log'); box(b, Y + 5, c, b, Y + 5, d, `dark_oak_log[axis=${turn % 2 ? 'x' : 'z'}]`)
    for (let k = 0; k <= 5; k++) { box(a - 1, Y + 6 + k, c - 1 + k, b + 1, Y + 6 + k, c - 1 + k, 'spruce_stairs[facing=south]'); box(a - 1, Y + 6 + k, d + 1 - k, b + 1, Y + 6 + k, d + 1 - k, 'spruce_stairs[facing=north]'); if (k && k < 6) for (const u of [a, b]) box(u, Y + 5 + k, c + k - 1, u, Y + 5 + k, d - k + 1, 'spruce_planks') }
    box(a - 1, Y + 12, 0, b + 1, Y + 12, 0, 'spruce_slab')
    for (const w of [c + 1, d - 1]) for (let u = a + 1; u < b - 1; u++) for (let h = 1; h <= 3; h++) { const face = w < 0 ? 'south' : 'north'; dot(u, Y + h, w, `barrel[facing=${face}]`); const [x, z] = at(u, w); barrels.push({ x, y: Y + h, z }) }
    for (const u of [a + 3, a + 7]) dot(u, Y + 5, 0, 'lantern[hanging=true]'); for (const u of [a + 3, a + 7]) box(u, Y + 6, 0, u, Y + 6, 0, 'dark_oak_log')
    box(-4, Y, c, -2, Y, d, 'stone_bricks')
    dot(a + 1, Y + 1, 0, 'crafting_table'); dot(a + 1, Y + 1, 1, 'cartography_table') }

  phase('the smithy')
  { const [a, b, c, d] = [7, 14, -8, 1]
    box(a, Y, c, b, Y, d, 'cobblestone'); for (const u of [a, b]) for (const w of [c, d]) box(u, Y + 1, w, u, Y + 4, w, 'dark_oak_log'); box(b, Y + 1, c + 1, b, Y + 4, d - 1, 'cobblestone')
    box(a - 1, Y + 5, c - 1, b + 1, Y + 5, d + 1, 'spruce_slab'); box(a, Y + 5, c, b, Y + 5, d, 'spruce_planks'); box(b, Y + 5, -4, b, Y + 9, -3, 'cobblestone'); for (const w of [-4, -3]) dot(b, Y + 10, w, 'campfire[lit=true,facing=west]')
    for (const w of [-6, -4, -3, -1]) dot(b - 1, Y + 1, w, w === -4 || w === -3 ? 'blast_furnace[facing=west]' : 'furnace[facing=west]')
    dot(a + 2, Y + 1, -5, 'anvil[facing=north]'); dot(a + 2, Y + 1, -2, 'smithing_table'); dot(a + 4, Y + 1, d - 1, 'grindstone[face=floor,facing=north]'); dot(a + 4, Y + 1, c + 1, 'water_cauldron[level=3]'); for (const w of [-6, -1]) dot(a + 3, Y + 4, w, 'lantern[hanging=true]') }

  phase('cabins')
  const cabin = (a: number, c: number, door: 'north' | 'south', bed: string) => { // 7 wide, 6 deep
    const [b, d] = [a + 6, c + 5]; const front = door === 'north' ? c : d; const out = door === 'north' ? c - 1 : d + 1
    box(a, Y, c, b, Y, d, 'cobblestone'); box(a + 1, Y, c + 1, b - 1, Y, d - 1, 'spruce_planks')
    for (const w of [c, d]) box(a, Y + 1, w, b, Y + 4, w, 'spruce_planks'); for (const u of [a, b]) box(u, Y + 1, c, u, Y + 4, d, 'spruce_planks')
    for (const u of [a, b]) for (const w of [c, d]) box(u, Y + 1, w, u, Y + 4, w, 'dark_oak_log')
    for (const w of [c, d]) for (const u of [a + 1, b - 1]) box(u, Y + 2, w, u, Y + 3, w, 'glass_pane'); for (const u of [a, b]) box(u, Y + 2, c + 2, u, Y + 3, c + 3, 'glass_pane')
    const face = door === 'north' ? 'south' : 'north'
    dot(a + 3, Y + 1, front, `spruce_door[facing=${face},half=lower]`); dot(a + 3, Y + 2, front, `spruce_door[facing=${face},half=upper]`); dot(a + 3, Y, out, 'gravel'); dot(a + 2, Y + 3, out, `wall_torch[facing=${door}]`)
    for (let k = 0; k < 4; k++) { box(a - 1, Y + 4 + k, c - 1 + k, b + 1, Y + 4 + k, c - 1 + k, 'dark_oak_stairs[facing=south]'); box(a - 1, Y + 4 + k, d + 1 - k, b + 1, Y + 4 + k, d + 1 - k, 'dark_oak_stairs[facing=north]'); if (k) for (const u of [a, b]) box(u, Y + 4 + k, c + k - 0, u, Y + 4 + k, d - k, 'spruce_planks') }
    const back = door === 'north' ? d - 1 : c + 1; const foot = door === 'north' ? back - 1 : back + 1
    dot(a + 1, Y + 1, back, `${bed}_bed[facing=${face},part=head]`); dot(a + 1, Y + 1, foot, `${bed}_bed[facing=${face},part=foot]`)
    dot(b - 1, Y + 1, back, `furnace[facing=${door}]`); dot(b - 2, Y + 1, back, 'crafting_table'); dot(a + 3, Y + 4, c + 3, 'lantern[hanging=true]')
  }
  cabin(-17, 11, 'north', 'red'); cabin(-9, 11, 'north', 'yellow'); cabin(4, 11, 'north', 'blue'); cabin(12, 11, 'north', 'green'); cabin(-15, -16, 'south', 'white'); cabin(8, -17, 'south', 'orange')

  phase('lamps')
  for (const [u, w] of [[-3, 4], [3, 4], [-3, 10], [3, 10], [-3, 17], [3, 17], [-18, 8], [-10, 6], [10, 6], [18, 8], [5, -14], [-6, -14], [-18, -7], [17, -5], [-18, 0], [17, -13], [0, -17], [-6, -18], [5, -18]] as const) { box(u, Y + 1, w, u, Y + 3, w, 'dark_oak_fence'); dot(u, Y + 4, w, 'lantern') }

  phase('settlers')
  for (const [t, u, w] of [['villager', 0, 12], ['villager', -10, 8], ['villager', 10, 8], ['villager', 5, 3], ['cat', -3, 2], ['iron_golem', 0, 16], ['iron_golem', -5, -16]] as const) { const [x, z] = at(u, w); out.push({ text: `/summon ${t} ${x} ${Y + 1} ${z}`, at: nowhere }) }

  const region = (u0: number, y0: number, w0: number, u1: number, y1: number, w1: number) => { const [a, b] = at(u0, w0); const [c, d] = at(u1, w1); return { min: [Math.min(a, c), Math.max(-64, y0), Math.min(b, d)], max: [Math.max(a, c), y1, Math.max(b, d)] } }
  const regions = [region(N - AWAY, Math.min(Y - 3, best.low - 1) - 1, N - AWAY, S + AWAY, Math.max(Y + 24, best.high + 18), S + AWAY)]
  for (let i = 0; i < line.length; i += 24) { const part = line.slice(i, i + 24); regions.push(region(-3, Math.min(...part.map(c => c.y)) - 2, part.at(-1)!.v - 1, 3, Math.max(...part.map(c => c.y)) + 7, part[0]!.v)) }
  LEVELS.forEach((f, i) => regions.push(region(-ARM - 4, f - 4, landings[i]! - BRANCH - 4, ARM + 4, f + 9, landings[i]! + BRANCH + 4)))
  const [ux, uz] = spin(turn, 0, 1); const [tx, tz] = at(-1, 4); const [gx, gz] = at(0, 14)
  return {
    say: `a walled mining town at ${best.x} ${Y + 1} ${best.z}, with a railway going ${way('north')} down to two levels of tunnels, at heights ${LEVELS[0]! + 1} and ${LEVELS[1]! + 1}`,
    phases, spot: { x: gx, y: Y + 1, z: gz }, regions, mine: { up: [ux, uz], top: { x: tx, y: Y + 1, z: tz }, barrels, levels },
  }
}
