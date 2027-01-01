import type { Phase } from '../../bedrock/src/fort.ts'
import { groundAt } from '../../bedrock/src/village.ts'
import { blend, column as landAt } from './ground.ts'
import { spin, turn } from './turn.ts'
import type { Volume } from './volume.ts'

const NAMES = ['north', 'east', 'south', 'west']; const TILE = 'deepslate_tile'
type Box = (u0: number, h0: number, v0: number, u1: number, h1: number, v1: number, block: string) => void
export interface Trial { name: string; steps: [number, number, number, string][]; expects: [number, number, number, string][]; once: boolean }
export interface Machine { trials?: Trial[]; moves?: [number, number, number][] }
interface Piece extends Machine { say: string; wide: number; deep: number; tall: number; roam: number; garden?: boolean; sealed?: number; draw: (box: Box, dot: (u: number, h: number, v: number, block: string) => void, phase: (name: string) => void) => void }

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

export interface Rect { x0: number; z0: number; x1: number; z1: number }
/** For a building with a set place: how far it may shift, what to keep clear of, and whether it may stand in water. */
export interface Fit { roam: number; used: Rect[]; wet: boolean; slope: number; gap?: number; keepOff: { x: number; z: number } }
/** Fits one building in near the player, facing them, on ground nobody has built on. */
export const place = (piece: Piece) => (map: Volume, near: { x: number; y: number; z: number }, look = 0, set?: Fit) => {
  const [fx, fz] = spin(look, 0, -1); const ahead = Math.ceil(piece.deep / 2) + 4; const [ox, oz] = set ? [near.x, near.z] : [near.x + fx * ahead, near.z + fz * ahead]; const stay = set?.keepOff ?? near; const gap = set?.gap ?? 2
  const [rx, rz] = look % 2 ? [piece.deep >> 1, piece.wide >> 1] : [piece.wide >> 1, piece.deep >> 1]
  const columns = new Map<number, { g: number; low: number; wet: boolean; trees: number; moss: boolean } | null>()
  /** One column of land, or null where he mustn't build. */
  const column = (x: number, z: number) => {
    const k = (x + 500000) * 1000003 + z; let c = columns.get(k); if (c !== undefined) return c
    const l = landAt(map, x, z); c = !l || !map.isNatural(x, l.g, z) || !set && map.name(x, l.g, z) === 'gravel' && !l.wet ? null : { g: l.top, low: l.g, wet: l.wet, trees: 0, moss: map.name(x, l.g, z) === 'moss_block' }
    if (c) for (let h = c.g + 1; h <= c.g + piece.tall; h++) { if (!map.isNatural(x, h, z)) { c = null; break } if (/_(log|leaves)$/.test(map.name(x, h, z))) c.trees++ }
    columns.set(k, c); return c
  }
  let best: { x: number; z: number; y: number; low: number; high: number; cost: number } | null = null
  for (let dx = -piece.roam; dx <= piece.roam; dx += 2) for (let dz = -piece.roam; dz <= piece.roam; dz += 2) {
    const far = Math.hypot(dx, dz); if (far > piece.roam) continue
    const [cx, cz] = [ox + dx, oz + dz]; if (Math.abs(cx - stay.x) <= rx + 1 && Math.abs(cz - stay.z) <= rz + 1) continue; if (set?.used.some(r => cx + rx + gap >= r.x0 && cx - rx - gap <= r.x1 && cz + rz + gap >= r.z0 && cz - rz - gap <= r.z1)) continue // not on top of the player
    const hs: number[] = []; let trees = 0; let moss = 0; let wet = 0; let low = Infinity; let bad = false
    for (let x = cx - rx - 1; x <= cx + rx + 1 && !bad; x++) for (let z = cz - rz - 1; z <= cz + rz + 1; z++) { const c = column(x, z); if (!c) { bad = true; break } hs.push(c.g); low = Math.min(low, c.low); if (c.wet) wet++; trees += c.trees; if (c.moss) moss++ }
    if (bad) continue
    hs.sort((a, b) => a - b); const y = hs[hs.length >> 1]!; const cost = far * 0.25 + Math.hypot(cx - near.x, cz - near.z) * 0.25 - (piece.garden ? Math.min(1, moss / hs.length * 3) * 6 : 0) + trees * 0.04 + (set?.wet ? 0 : wet / hs.length * 30) + (hs.at(-1)! - hs[0]!) * 2.5
    if (!best || cost < best.cost) best = { x: cx, z: cz, y, low, high: hs.at(-1)!, cost }
  }
  if (!best) return "I can't find room for that near here without knocking something down. Try an emptier spot."
  const phases: Phase[] = []; const spot = best
  const box: Box = (u0, h0, v0, u1, h1, v1, block) => {
    const [a, b] = spin(look, u0, v0); const [c, d] = spin(look, u1, v1); const turned = turn(block, look)
    phases.at(-1)!.orders.push({ text: `/fill ${spot.x + Math.min(a, c)} ${spot.y + h0} ${spot.z + Math.min(b, d)} ${spot.x + Math.max(a, c)} ${spot.y + h1} ${spot.z + Math.max(b, d)} ${turned}`, at: near })
  }
  phases.push({ name: 'clearing the spot', orders: [] }); const [hw, hd] = [piece.wide >> 1, piece.deep >> 1]
  const clear = Math.min(map.min[1]! + map.size[1]! - 1 - spot.y, Math.max(piece.tall, spot.high - spot.y + 16)); for (let h = 1; h <= clear; h += 16) box(-hw, h, -hd, hw, Math.min(clear, h + 15), hd, 'air'); if (spot.low <= spot.y) box(-hw + 1, spot.low - spot.y - 1, -hd + 1, hw - 1, -1, hd - 1, 'stone'); box(-hw, 0, -hd, hw, 0, hd, 'grass_block')
  if (piece.sealed !== undefined) box(-hw, piece.sealed, -hd, hw, -1, hd, 'stone')
  phases.push(blend(map, spot.x - rx, spot.z - rz, spot.x + rx, spot.z + rz, spot.y, set?.slope ?? 16))
  piece.draw(box, (u, h, v, b) => box(u, h, v, u, h, v, b), name => { phases.push({ name, orders: [] }) })
  const put = <T extends unknown[]>([u, h, v, ...more]: [number, number, number, ...T]): [number, number, number, ...T] => { const [a, b] = spin(look, u, v); return [spot.x + a, spot.y + h, spot.z + b, ...more] }
  const [sx, sz] = spin(look, 0, hd + 1); return { ...(piece.trials?.length ? { trials: piece.trials.map(t => ({ ...t, steps: t.steps.map(q => put(q)), expects: t.expects.map(([u, h, v, w]) => put([u, h, v, turn(w, look)])) })), moves: (piece.moves ?? []).map(q => put(q)) } : {}), say: `${piece.say}, at ${spot.x} ${spot.y + 1} ${spot.z}`, phases, spot: { x: spot.x + sx, y: spot.y + 1, z: spot.z + sz }, frame: { min: [spot.x - rx, spot.y, spot.z - rz], max: [spot.x + rx, spot.y + piece.tall, spot.z + rz] } }
}

/** The crossing the player is looking over: where it starts and ends, and how high each bank is. */
function crossing(map: Volume, near: { x: number; y: number; z: number }, look = 0) {
  const [fx, fz] = [[0, -1], [1, 0], [0, 1], [-1, 0]][look] as [number, number]; const [sx, sz] = [-fz, fx]
  const at = (s: number, v: number): [number, number] => [near.x + fx * s + sx * v, near.z + fz * s + sz * v]
  /** The ground at a step along the way. Too deep to see the bottom counts as a gap; null is land he can't see at all. */
  const land = (s: number, v = 0): { g: number; wet: boolean; deep?: boolean } | null => { const [x, z] = at(s, v); if (!map.known(x, near.y, z)) return null; const g = groundAt(map as never, x, z, near.y) ?? groundAt(map as never, x, z, near.y - 60); return g === null ? { g: map.min[1]!, wet: true, deep: true } : { g, wet: map.isWater(x, g + 1, z) } }
  const here = land(0); if (!here) return "I can't see far enough. Try again in a moment."; let from = 0; let y0 = here.g
  if (here.wet) return 'Stand on the bank, look across, and ask me again.'
  for (; from < 48; from++) { const n = land(from + 1); if (!n || n.wet || n.g < y0 - 2) break; y0 = n.g } if (from >= 48) return "I don't see any water or gap that way. Stand at the edge, look across it, and ask me again."
  let to = from + 2; let y1 = 0; for (; to < 118; to++) { const [a, b] = [land(to), land(to + 1)]; if (!a || !b) return "I can't see the other side from here. Try a narrower spot."; const low = y0 - 4 - (to - from) * 0.25; if (!a.wet && !b.wet && a.g >= low && b.g >= low) { y1 = a.g; break } } if (to >= 118) return "It's too far across there for one bridge. Try a narrower spot."
  let start = from - 1; let end = to + 1; while (Math.abs(y1 - y0) > (end - start) * 0.3 && end < 124) { end++; const l = land(end); if (l && !l.wet) y1 = l.g }
  return { at, land, from, to, start, end, y0, y1 }
}
type Crossing = Exclude<ReturnType<typeof crossing>, string>
/** Stone and timber: railings, lanterns, and piers down to the bottom. */
function stone(map: Volume, near: { x: number; y: number; z: number }, look: number, { at, land, from, to, start, end, y0, y1 }: Crossing) {
  const n = end - start; const rise = Math.min(7, Math.max(1, Math.round(n / 9))); const phases: Phase[] = [{ name: 'clearing the way', orders: [] }]; const put = (s0: number, h0: number, v0: number, s1: number, h1: number, v1: number, block: string) => { if (h1 < h0) return; const [a, b] = at(s0, v0); const [c, d] = at(s1, v1); phases.at(-1)!.orders.push({ text: `/fill ${Math.min(a, c)} ${h0} ${Math.min(b, d)} ${Math.max(a, c)} ${h1} ${Math.max(b, d)} ${block}`, at: near }) }
  const top = (s: number) => { const t = (s - start) / n; return Math.round((y0 + 1 + (y1 - y0) * t + 4 * rise * t * (1 - t)) * 2) / 2 } // walking height, half a block at a time
  for (let s = start; s <= end; s++) for (let v = -3; v <= 3; v++) for (let h = Math.floor(top(s)); h <= Math.floor(top(s)) + 5; h++) { const [x, z] = at(s, v); if (!map.isNatural(x, h, z)) return "Something's already built in the way there. Try a little to one side." }
  for (let s = start; s <= end; s++) put(s, Math.floor(top(s)), -3, s, Math.floor(top(s)) + 5, 3, 'air')
  phases.push({ name: 'the piers', orders: [] }); const span = Math.max(6, Math.round(n / Math.max(2, Math.round(n / 10)))); const deckAt = (s: number) => Math.ceil(top(s)) - 1
  for (let s = start; s <= end; s++) { const k = (s - start) % span; const middle = s > start + 2 && s < end - 2; if (middle && (k === 0 || k === 1)) for (const v of [-2, 2]) { const l = land(s, v); if (l && !l.deep) { put(s, l.g - 1, v, s, deckAt(s) - 1, v, 'stone_bricks'); put(s, deckAt(s) - 2, -1, s, deckAt(s) - 2, 1, 'stone_bricks') } } }
  phases.push({ name: 'the deck', orders: [] })
  for (let s = start; s <= end; s++) { const t = top(s); const half = t % 1 !== 0; const d = Math.floor(t); put(s, d - (half ? 1 : 2), -2, s, d - 1, 2, 'spruce_planks'); put(s, d - 2, -3, s, d - 1, -3, 'stone_bricks'); put(s, d - 2, 3, s, d - 1, 3, 'stone_bricks'); if (half) put(s, d, -2, s, d, 2, 'spruce_slab[type=bottom]')
    for (const v of [-3, 3]) { put(s, d, v, s, d, v, 'stone_bricks'); put(s, d + 1, v, s, d + 1, v, 'stone_brick_wall'); if ((s - start) % span === 0 || s === end) { put(s, d + 1, v, s, d + 1, v, 'chiseled_stone_bricks'); put(s, d + 2, v, s, d + 2, v, 'lantern') } } }
  const [px, pz] = at(start - 1, 0); return { say: `a bridge ${to - from - 1} blocks across, going ${NAMES[look]} to the other side`, phases, spot: { x: px, y: y0 + 1, z: pz } }
}

/** A timber railroad trestle: a working track, on braced wooden bents that spread toward the ground. */
function trestle(map: Volume, near: { x: number; y: number; z: number }, look: number, { at, land, from, to, start, end, y0, y1 }: Crossing) {
  const n = end - start; const phases: Phase[] = []; const phase = (name: string) => { phases.push({ name, orders: [] }) }
  const put = (s0: number, h0: number, v0: number, s1: number, h1: number, v1: number, block: string) => { if (h1 < h0) return; const [a, b] = at(s0, v0); const [c, d] = at(s1, v1); phases.at(-1)!.orders.push({ text: `/fill ${Math.min(a, c)} ${h0} ${Math.min(b, d)} ${Math.max(a, c)} ${h1} ${Math.max(b, d)} ${block}`, at: near }) }
  const [ahead, behind] = [NAMES[look]!, NAMES[(look + 2) % 4]!]; const [lengthways, sideways] = look % 2 ? ['x', 'z'] : ['z', 'x']; const track = look % 2 ? 'east_west' : 'north_south'
  const deck = Array.from({ length: n + 1 }, (_, i) => Math.round(y0 + (y1 - y0) * i / n)); const D = (s: number) => deck[s - start]! // the layer the track lies on
  const low = map.min[1]! + 1; const foot = (s: number, v: number) => { const l = land(s, v); return !l || l.deep ? low : l.g }
  for (let s = start; s <= end; s++) for (let v = -2; v <= 2; v++) for (let h = D(s); h <= D(s) + 5; h++) { const [x, z] = at(s, v); if (!map.isNatural(x, h, z)) return "Something's already built in the way there. Try a little to one side." }
  phase('clearing the way'); for (let s = start; s <= end; s++) put(s, D(s) + 1, -2, s, D(s) + 5, 2, 'air')
  phase('the bents'); const bents: number[] = []; const count = Math.max(1, Math.round((to - from) / 5)); for (let i = 0; i <= count; i++) { const s = Math.round(from + 1 + (to - from - 2) * i / count); if (!bents.includes(s)) bents.push(s) }
  const out = (s: number, h: number) => 2 + Math.floor((D(s) - 2 - h) / 6) // how far out the leaning legs are at a height
  for (const s of bents) {
    const top = D(s) - 2; put(s, top, -3, s, top, 3, `dark_oak_log[axis=${sideways}]`)
    for (const v of [-1, 1]) put(s, foot(s, v), v, s, top - 1, v, 'spruce_log[axis=y]')
    for (const side of [-1, 1]) for (let h = top - 1; h >= low; h--) { const v = side * out(s, h); if (h < foot(s, v)) break; put(s, h, v, s, h, v, 'dark_oak_log[axis=y]') }
    for (let h = top - 6; h > low; h -= 6) { const w = out(s, h); if (h <= foot(s, 0)) break; put(s, h, -w, s, h, w, `stripped_spruce_log[axis=${sideways}]`); for (let q = 1; q < 6; q++) { const v = Math.round(-w + 2 * w * q / 6); for (const side of [-1, 1]) { const [x, z] = at(s, v * side); if (h + q < top && Math.abs(v) !== 1 && h + q > foot(s, v * side)) { void x; void z; put(s, h + q, v * side, s, h + q, v * side, 'spruce_fence') } } } }
  }
  phase('the long braces'); for (let i = 1; i < bents.length; i++) { const [a, b] = [bents[i - 1]!, bents[i]!]; const top = Math.min(D(a), D(b)) - 2; for (let h = top - 6; h > low; h -= 6) for (const side of [-1, 1]) { const v = side * out(D(a) < D(b) ? a : b, h); let clear = true; for (let s = a; s <= b; s++) if (h <= foot(s, v)) clear = false; if (clear && b - a > 1) put(a + 1, h, v, b - 1, h, v, `spruce_log[axis=${lengthways}]`) } }
  phase('the track'); const lamps = Math.max(6, Math.round(n / Math.max(1, Math.round(n / 10))))
  for (let s = start; s <= end; s++) {
    const d = D(s); for (const v of [-2, 2]) put(s, d - 1, v, s, d - 1, v, `dark_oak_log[axis=${lengthways}]`); put(s, d - 1, -1, s, d - 1, 1, 'spruce_planks')
    put(s, d, -2, s, d, 2, (s - start) % 2 ? 'spruce_planks' : `stripped_dark_oak_log[axis=${sideways}]`)
    const power = (s - start) % 6 === 2; if (power) put(s, d, 0, s, d, 0, 'redstone_block')
    const shape = s < end && D(s + 1) > d ? `ascending_${ahead}` : s > start && D(s - 1) > d ? `ascending_${behind}` : track
    const near2 = power || (s - start) % 6 === 1 || (s - start) % 6 === 3; put(s, d + 1, 0, s, d + 1, 0, near2 ? `powered_rail[shape=${shape},powered=true]` : `rail[shape=${shape}]`)
    for (const v of [-2, 2]) { const post = (s - start) % lamps === 0 || s === end; put(s, d + 1, v, s, d + 1, v, post ? 'dark_oak_log[axis=y]' : 'dark_oak_fence'); if (post) put(s, d + 2, v, s, d + 2, v, 'lantern') }
  }
  const [cx, cz] = at(start, 0); phases.at(-1)!.orders.push({ text: `/summon minecart ${cx} ${D(start) + 1} ${cz}`, at: near })
  const [px, pz] = at(start - 1, 0); return { say: `a timber railroad trestle ${to - from - 1} blocks across, going ${NAMES[look]}, with a working track and a cart to ride`, phases, spot: { x: px, y: y0 + 1, z: pz } }
}

export interface Gap { length: number; far: number; bed: (number | null)[][] }
/** What a designer gets to know about a crossing: its length, how much higher the far bank is, and the ground under it. */
const gapOf = ({ land, start, end, y0, y1 }: Crossing): Gap => ({ length: end - start, far: y1 - y0, bed: Array.from({ length: end - start + 1 }, (_, i) => Array.from({ length: 25 }, (_, k) => { const l = land(start + i, k - 12); return !l || l.deep ? null : l.g - y0 })) })

type Design = { say: string }
/** A bridge in whatever style was asked for. Some are his own; the rest come from the library, drawn to fit this crossing. */
export async function bridge(map: Volume, near: { x: number; y: number; z: number }, look = 0, words = '', design?: Design, draw?: (gap: Gap) => Promise<Boxes>) {
  const c = crossing(map, near, look); if (typeof c === 'string') return c
  if (!design || !draw) return (/rail|train|trestle|trellis|track/.test(words) ? trestle : stone)(map, near, look, c)
  const ops = await draw(gapOf(c)); const phases: Phase[] = [{ name: 'clearing the way', orders: [] }, { name: 'the bridge', orders: [] }]; let [wide, top] = [1, 0]; for (const [a, , , x, y, , b] of ops) if (b !== 'air') { wide = Math.max(wide, Math.abs(a), Math.abs(x)); top = Math.max(top, y) }
  const put = (n: number, u0: number, h0: number, s0: number, u1: number, h1: number, s1: number, block: string) => { const [a, b] = c.at(c.start + s0, u0); const [d, e] = c.at(c.start + s1, u1); const turned = block.replace(/facing=(\w+)/, (_, f) => `facing=${NAMES.includes(f) ? NAMES[(NAMES.indexOf(f) + look + 2) % 4] : f}`).replace(/axis=([xz])/, (_, q) => `axis=${look % 2 ? (q === 'x' ? 'z' : 'x') : q}`); phases[n]!.orders.push({ text: `/fill ${Math.min(a, d)} ${c.y0 + h0} ${Math.min(b, e)} ${Math.max(a, d)} ${c.y0 + h1} ${Math.max(b, e)} ${turned}`, at: near }) }
  const deck: number[] = []; for (const [a, , s0, x, y, s1, b] of ops) if (b !== 'air' && a <= 0 && x >= 0) for (let s = Math.max(0, s0); s <= Math.min(c.end - c.start, s1); s++) if (deck[s] === undefined || y < deck[s]!) deck[s] = y
  for (let s = 0; s <= c.end - c.start; s++) for (let u = -wide; u <= wide; u++) { const [x, z] = c.at(c.start + s, u); const l = c.land(c.start + s, u); for (let h = (l && !l.deep ? l.g : c.y0) + 1; h <= c.y0 + top + 2; h++) { if (!map.isNatural(x, h, z)) return "Something's already built in the way there. Try a little to one side."; if (/_(log|leaves)$|vine|bamboo/.test(map.name(x, h, z))) put(0, u, h - c.y0, s, u, h - c.y0, s, 'air') } }
  for (const [a, b, s0, x, y, s1, block] of ops) put(1, a, b, s0, x, y, s1, block)
  const [px, pz] = c.at(c.start - 1, 0); return { say: `${design.say}, ${c.to - c.from - 1} blocks across, going ${NAMES[look]}`, phases, spot: { x: px, y: c.y0 + 1, z: pz } }
}
export const PIECES = { azumaya: place(azumaya), office: place(office) }

/** A design from the library, made of the boxes it drew when it was run. */
export type Boxes = [number, number, number, number, number, number, string][]
export const made = (d: { say: string } & Machine, ops: Boxes, roam = 64) => {
  let [w, l, t] = [2, 2, 4]; for (const [a, , c, x, y, z] of ops) { w = Math.max(w, Math.abs(a), Math.abs(x)); l = Math.max(l, Math.abs(c), Math.abs(z)); t = Math.max(t, y) }
  let sealed: number | undefined; if (d.trials?.length) { w += 2; l += 2; sealed = Math.min(0, ...ops.map(o => o[1])) - 2 } // a machine gets a jacket of stone, or ground water washes its redstone away
  return place({ say: d.say, sealed, trials: d.trials, moves: d.moves, wide: 2 * w + 1, deep: 2 * l + 1, tall: t + 1, roam, draw: (box, _dot, phase) => { phase('the new design'); for (const o of ops) box(...o) } })
}

export const fit = (d: { say: string; ops: Boxes } & Machine, map: Volume, at: { x: number; y: number; z: number }, look: number, set: Fit) => made(d, d.ops, set.roam)(map, at, look, set)
