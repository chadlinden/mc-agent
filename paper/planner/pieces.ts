import type { Phase } from '../../bedrock/src/fort.ts'
import { groundAt } from '../../bedrock/src/village.ts'
import type { Volume } from './volume.ts'

const NAMES = ['north', 'east', 'south', 'west']; const TILE = 'deepslate_tile'
type Box = (u0: number, h0: number, v0: number, u1: number, h1: number, v1: number, block: string) => void
interface Piece { say: string; wide: number; deep: number; tall: number; roam: number; garden?: boolean; draw: (box: Box, dot: (u: number, h: number, v: number, block: string) => void, phase: (name: string) => void) => void }

/** An open-sided garden pavilion, with benches round three sides. Its front is on the south. */
const azumaya: Piece = {
  say: 'an azumaya, an open garden pavilion', wide: 11, deep: 11, tall: 12, roam: 56, garden: true,
  draw(box, dot, phase) {
    phase('the azumaya'); box(-4, 0, -4, 4, 0, 4, 'stone_bricks'); box(-3, 1, -3, 3, 1, 3, 'spruce_planks'); for (const s of [-4, 4]) { box(-4, 1, s, 4, 1, s, 'spruce_slab[type=bottom]'); box(s, 1, -4, s, 1, 4, 'spruce_slab[type=bottom]') }
    for (const u of [-3, 3]) for (const v of [-3, 3]) box(u, 1, v, u, 5, v, 'dark_oak_log')
    box(-2, 2, -3, 2, 2, -3, 'dark_oak_fence'); for (const u of [-3, 3]) box(u, 2, -2, u, 2, 2, 'dark_oak_fence')
    box(-2, 2, -2, 2, 2, -2, 'spruce_stairs[facing=north]'); dot(-2, 2, -1, 'spruce_stairs[facing=west]'); box(-2, 2, 0, -2, 2, 1, 'spruce_stairs[facing=west]'); box(2, 2, -1, 2, 2, 1, 'spruce_stairs[facing=east]')
    dot(0, 2, 0, 'dark_oak_fence'); dot(0, 3, 0, 'brown_carpet')
    for (const s of [-3, 3]) { box(-2, 5, s, 2, 5, s, 'dark_oak_planks'); box(s, 5, -2, s, 5, 2, 'dark_oak_planks') }
    for (let k = 0; k < 5; k++) { const [a, c] = [-5 + k, 5 - k]; const s = (f: string, shape = 'straight') => `${TILE}_stairs[facing=${f},shape=${shape}]`
      box(a + 1, 6 + k, a, c - 1, 6 + k, a, s('south')); box(a + 1, 6 + k, c, c - 1, 6 + k, c, s('north')); box(a, 6 + k, a + 1, a, 6 + k, c - 1, s('east')); box(c, 6 + k, a + 1, c, 6 + k, c - 1, s('west'))
      dot(a, 6 + k, a, s('south', 'outer_left')); dot(c, 6 + k, a, s('south', 'outer_right')); dot(a, 6 + k, c, s('north', 'outer_right')); dot(c, 6 + k, c, s('north', 'outer_left')) }
    dot(0, 11, 0, `${TILE}_wall`); box(0, 6, 0, 0, 10, 0, 'dark_oak_log'); dot(0, 5, 0, 'lantern[hanging=true]')
  },
}

const FLOORS = 8; const F = 5
/** A glass office tower: lobby, open-plan floors, meeting rooms, the boss's office and a helipad. Stairs all the way up. */
const office: Piece = {
  say: `an office building, ${FLOORS} floors of glass with a helipad on top`, wide: 23, deep: 17, tall: FLOORS * F + 6, roam: 72,
  draw(box, dot, phase) {
    const [W, D] = [10, 7]; const top = FLOORS * F
    phase('the frame'); box(-W - 1, 0, -D - 1, W + 1, 0, D + 1, 'smooth_stone'); box(-W, 0, -D, W, 0, D, 'polished_diorite')
    for (let n = 0; n < FLOORS; n++) {
      const h = n * F; if (n) box(-W, h, -D, W, h, D, 'white_concrete')
      for (const v of [-D, D]) box(-W, h + 1, v, W, h + 4, v, 'light_blue_stained_glass'); for (const u of [-W, W]) box(u, h + 1, -D, u, h + 4, D, 'light_blue_stained_glass')
      for (let u = -W; u <= W; u += 5) for (const v of [-D, D]) box(u, h + 1, v, u, h + 4, v, 'light_gray_concrete'); for (const u of [-W, W]) for (const v of [-D, -2, 2, D]) box(u, h + 1, v, u, h + 4, v, 'light_gray_concrete')
      if (n) box(-W + 1, h, -D + 1, W - 1, h, D - 1, n === FLOORS - 1 ? 'dark_oak_planks' : 'light_gray_concrete')
    }
    box(-W, top, -D, W, top, D, 'white_concrete'); box(-W + 1, top, -D + 1, W - 1, top, D - 1, 'gray_concrete')
    for (let n = 1; n <= FLOORS; n++) for (const u of [-6, -1, 4, 8]) for (const v of [0, 4]) dot(u, n * F, v, 'sea_lantern')
    phase('the stairs') // two lanes along the back wall, used turn and turn about
    for (let n = 0; n <= FLOORS; n++) { const h = n * F; if (n < FLOORS) { box(-4, h + 1, -2, 4, h + 4, -2, 'white_concrete') } }
    for (let n = 0; n < FLOORS; n++) {
      const h = n * F; const v = n % 2 ? -4 : -6 // up from west to east on both lanes, with room to walk back
      box(-1, h + F, v, 2, h + F, v + 1, 'air')
      for (let k = 0; k < F; k++) { box(-2 + k, h + 1 + k, v, -2 + k, h + 1 + k, v + 1, 'smooth_quartz_stairs[facing=east]'); if (k) box(-2 + k, h + 1, v, -2 + k, h + k, v + 1, 'white_concrete') }
      box(-2, h + F, v, -2, h + F, v + 1, 'light_gray_concrete')
      dot(-3, h + 4, -5, 'sea_lantern'); dot(3 + 1, h + 4, -5, 'sea_lantern')
    }
    phase('the lobby')
    box(-1, 1, D, 1, 3, D, 'air'); box(-3, 4, D + 1, 3, 4, D + 1, 'smooth_quartz_slab[type=top]'); box(-1, 0, D, 1, 0, D + 1, 'polished_blackstone'); box(-1, 3, D, 1, 3, D, 'white_stained_glass')
    for (const u of [-1, 0, 1]) for (const [y, half] of [[1, 'lower'], [2, 'upper']] as const) dot(u, y, D, `birch_door[facing=north,half=${half}]`)
    box(-1, 0, -1, 1, 0, D - 1, 'red_wool'); box(-2, 1, 0, 2, 1, 0, 'smooth_quartz'); dot(-2, 1, -1, 'smooth_quartz'); dot(2, 1, -1, 'smooth_quartz'); dot(1, 2, 0, 'black_stained_glass_pane'); dot(-1, 2, 0, 'potted_fern'); dot(0, 1, -1, 'dark_oak_stairs[facing=north]')
    box(5, 1, 5, 8, 1, 5, 'gray_wool'); box(5, 1, 2, 8, 1, 2, 'gray_wool'); box(6, 1, 3, 7, 1, 4, 'smooth_quartz_slab[type=top]'); for (const [u, v] of [[-8, 5], [-8, -1], [9, 6], [9, -1]] as const) { dot(u, 1, v, 'dirt'); dot(u, 2, v, 'azalea') }
    phase('desks')
    for (let n = 1; n < FLOORS; n++) {
      const h = n * F + 1
      if (n === FLOORS - 1) { // the boss
        box(-9, h, 6, -9, h + 1, -1, 'bookshelf'); box(-3, h - 1, 0, 5, h - 1, 5, 'red_wool'); box(-1, h, 3, 2, h, 3, 'dark_oak_planks'); dot(0, h + 1, 3, 'black_stained_glass_pane'); dot(2, h + 1, 3, 'potted_bamboo'); dot(0, h, 4, 'dark_oak_stairs[facing=south]'); for (const u of [-1, 2]) dot(u, h, 1, 'dark_oak_stairs[facing=north]'); box(7, h, 0, 7, h, 4, 'brown_wool'); box(-9, h, -1, -9, h + 3, 6, 'bookshelf')
      } else if (n % 3 === 0) { // meetings
        box(-5, h, 2, 5, h, 3, 'dark_oak_slab[type=top]'); for (let u = -5; u <= 5; u += 2) { dot(u, h, 1, 'gray_wool'); dot(u, h, 4, 'gray_wool') }; box(-7, h + 1, 2, -7, h + 2, 3, 'black_concrete'); box(-7, h, 2, -7, h, 3, 'smooth_quartz'); dot(8, h, 5, 'water_cauldron[level=3]')
      } else for (const v of [0, 4]) for (const u of [-8, -4, 0, 4]) { // open plan
        box(u, h, v, u + 1, h, v, 'birch_slab[type=top]'); dot(u, h + 1, v, 'black_stained_glass_pane'); dot(u, h, v + 1, 'dark_oak_stairs[facing=south]'); if (u % 8 === 0) dot(u + 1, h + 1, v, 'potted_fern')
      }
      dot(9, h, -6, 'barrel[facing=up]'); dot(8, h, -6, 'crafting_table'); dot(-9, h, -6, 'bookshelf')
    }
    phase('the roof')
    box(-W, top + 1, -D, W, top + 1, -D, 'light_gray_concrete'); box(-W, top + 1, D, W, top + 1, D, 'light_gray_concrete'); for (const u of [-W, W]) box(u, top + 1, -D, u, top + 1, D, 'light_gray_concrete')
    for (let u = -3; u <= 11; u++) for (let v = -5; v <= 5; v++) { const d = Math.hypot(u - 4, v - 1.0); if (v > -3 && d > 4 && d <= 5 && u < W && Math.abs(v) < D) dot(u, top, v, 'yellow_concrete') }
    box(2, top, -1, 2, top, 3, 'white_concrete'); box(6, top, -1, 6, top, 3, 'white_concrete'); box(3, top, 1, 5, top, 1, 'white_concrete')
    for (const v of [-1, 3]) { box(-8, top + 1, v, -6, top + 2, v + 1, 'iron_block'); dot(-7, top + 3, v, 'iron_trapdoor[half=bottom]') }
    for (const u of [-W, W]) for (const v of [-D, D]) dot(u, top + 2, v, 'redstone_lamp[lit=true]')
  },
}

/** Fits one building in near the player, facing them, on ground nobody has built on. */
export const place = (piece: Piece) => (map: Volume, near: { x: number; y: number; z: number }, look = 0) => {
  const spin = (k: number, u: number, w: number): [number, number] => (k === 0 ? [u, w] : k === 1 ? [-w, u] : k === 2 ? [-u, -w] : [w, -u])
  const [fx, fz] = spin(look, 0, -1); const ahead = Math.ceil(piece.deep / 2) + 4; const [ox, oz] = [near.x + fx * ahead, near.z + fz * ahead]
  const [rx, rz] = look % 2 ? [piece.deep >> 1, piece.wide >> 1] : [piece.wide >> 1, piece.deep >> 1]
  const columns = new Map<number, { g: number; trees: number; moss: boolean } | null>()
  /** One column of land, or null where he mustn't build. */
  const column = (x: number, z: number) => {
    const k = (x + 500000) * 1000003 + z; let c = columns.get(k); if (c !== undefined) return c
    const g = groundAt(map as never, x, z, near.y); c = g === null || map.isWater(x, g + 1, z) || !map.isNatural(x, g, z) || map.name(x, g, z) === 'gravel' ? null : { g, trees: 0, moss: map.name(x, g, z) === 'moss_block' }
    if (c) for (let h = c.g + 1; h <= c.g + piece.tall; h++) { if (!map.isNatural(x, h, z)) { c = null; break } if (/_(log|leaves)$/.test(map.name(x, h, z))) c.trees++ }
    columns.set(k, c); return c
  }
  let best: { x: number; z: number; y: number; low: number; cost: number } | null = null
  for (let dx = -piece.roam; dx <= piece.roam; dx += 2) for (let dz = -piece.roam; dz <= piece.roam; dz += 2) {
    const far = Math.hypot(dx, dz); if (far > piece.roam) continue
    const [cx, cz] = [ox + dx, oz + dz]; if (Math.abs(cx - near.x) <= rx + 1 && Math.abs(cz - near.z) <= rz + 1) continue // not on top of the player
    const hs: number[] = []; let trees = 0; let moss = 0; let bad = false
    for (let x = cx - rx - 1; x <= cx + rx + 1 && !bad; x++) for (let z = cz - rz - 1; z <= cz + rz + 1; z++) { const c = column(x, z); if (!c) { bad = true; break } hs.push(c.g); trees += c.trees; if (c.moss) moss++ }
    if (bad) continue
    hs.sort((a, b) => a - b); const y = hs[hs.length >> 1]!; const cost = far * 0.25 + Math.hypot(cx - near.x, cz - near.z) * 0.25 - (piece.garden ? Math.min(1, moss / hs.length * 3) * 6 : 0) + trees * 0.04 + (hs.at(-1)! - hs[0]!) * 2.5
    if (hs.at(-1)! - hs[0]! <= 6 + piece.wide / 8 && (!best || cost < best.cost)) best = { x: cx, z: cz, y, low: hs[0]!, cost }
  }
  if (!best) return "I can't fit that in near here. Stand by a clear, fairly flat spot and ask me again."
  const phases: Phase[] = []; const spot = best
  const box: Box = (u0, h0, v0, u1, h1, v1, block) => {
    const [a, b] = spin(look, u0, v0); const [c, d] = spin(look, u1, v1); const turned = block.replace(/facing=(\w+)/, (_, f) => `facing=${NAMES.includes(f) ? NAMES[(NAMES.indexOf(f) + look) % 4] : f}`)
    phases.at(-1)!.orders.push({ text: `/fill ${spot.x + Math.min(a, c)} ${spot.y + h0} ${spot.z + Math.min(b, d)} ${spot.x + Math.max(a, c)} ${spot.y + h1} ${spot.z + Math.max(b, d)} ${turned}`, at: near })
  }
  phases.push({ name: 'clearing the spot', orders: [] }); const [hw, hd] = [piece.wide >> 1, piece.deep >> 1]
  for (let h = 1; h <= piece.tall; h += 16) box(-hw, h, -hd, hw, Math.min(piece.tall, h + 15), hd, 'air'); if (spot.low <= spot.y) box(-hw + 1, spot.low - spot.y - 1, -hd + 1, hw - 1, -1, hd - 1, 'stone'); box(-hw, 0, -hd, hw, 0, hd, 'grass_block')
  piece.draw(box, (u, h, v, b) => box(u, h, v, u, h, v, b), name => { phases.push({ name, orders: [] }) })
  const [sx, sz] = spin(look, 0, hd + 1); return { say: `${piece.say}, at ${spot.x} ${spot.y + 1} ${spot.z}`, phases, spot: { x: spot.x + sx, y: spot.y + 1, z: spot.z + sz } }
}
export const PIECES = { azumaya: place(azumaya), office: place(office) }

/** A design from the library, made of the boxes it drew when it was run. */
export const made = (d: { say: string }, ops: [number, number, number, number, number, number, string][]) => {
  let [w, l, t] = [2, 2, 4]; for (const [a, , c, x, y, z] of ops) { w = Math.max(w, Math.abs(a), Math.abs(x)); l = Math.max(l, Math.abs(c), Math.abs(z)); t = Math.max(t, y) }
  return place({ say: d.say, wide: 2 * w + 1, deep: 2 * l + 1, tall: t + 1, roam: 64, draw: (box, _dot, phase) => { phase('the new design'); for (const o of ops) box(...o) } })
}
