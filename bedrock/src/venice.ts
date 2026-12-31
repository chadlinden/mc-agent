import type { Order, Phase } from './fort.ts'
import type { Vec } from './vec.ts'

/** Where to build: north-west corner, and the height of the pavement. `low` and `high` are the land's extremes there. */
export interface Site { x: number; z: number; y: number; low: number; high: number }
export interface City { phases: Phase[]; undo: Phase; count: number; kind: Uint8Array; doors: Vec[]; square: Vec }

export const SIZE = 144
const [LAND, WATER, QUAY, STREET, SQUARE, HOUSE] = [0, 1, 2, 3, 4, 5]
export const KIND = { LAND, WATER, QUAY, STREET, SQUARE, HOUSE } as const

const FACADES = ['orange_terracotta', 'yellow_terracotta', 'pink_terracotta', 'white_terracotta', 'red_terracotta', 'hardened_clay', 'smooth_sandstone', 'orange_terracotta', 'yellow_terracotta']
const PAVING = 'polished_andesite'
const EDGE = 'polished_diorite' // the pale stone along every canal
const WHITE = 'smooth_quartz'
const EDGE_WALK = 6 // promenade right round the city
const CLIMB = { east: 0, west: 1, south: 2, north: 3 } // the way stairs go up

function random(seed: number) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }

/** Centre line of the Grand Canal: one lazy S through the middle. */
const grand = (v: number) => 72 + 22 * Math.sin(2 * Math.PI * v / SIZE)

/**
 * A city in the style of Venice: islands cut by a winding Grand Canal and narrow side canals, arched bridges,
 * tightly packed coloured houses with brick roofs, and St Mark's with its square and bell tower.
 * Works in city coordinates (u east, v south, y above the pavement) and turns into ordinary game commands.
 */
export function planVenice(site: Site, tag: string, seed = 7): City {
  const rnd = random(seed); const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1)); const pick = <T>(list: T[]) => list[Math.floor(rnd() * list.length)]!
  const kind = new Uint8Array(SIZE * SIZE)
  const get = (u: number, v: number) => (u < 0 || v < 0 || u >= SIZE || v >= SIZE ? -1 : kind[u * SIZE + v]!)
  const set = (u: number, v: number, k: number) => { if (u >= 0 && v >= 0 && u < SIZE && v < SIZE) kind[u * SIZE + v] = k }
  const area = (u0: number, v0: number, w: number, d: number, test: (k: number) => boolean) => { for (let u = u0; u < u0 + w; u++) for (let v = v0; v < v0 + d; v++) if (!test(get(u, v))) return false; return true }
  const paint = (u0: number, v0: number, w: number, d: number, k: number, only?: number) => { for (let u = u0; u < u0 + w; u++) for (let v = v0; v < v0 + d; v++) if (only === undefined || get(u, v) === only) set(u, v, k) }

  // ---- the plan, seen from above
  const canalsV = [30, 114]; const canalsU = [58, 90] // side canals running south, and running east
  for (let u = EDGE_WALK; u < SIZE - EDGE_WALK; u++) for (let v = EDGE_WALK; v < SIZE - EDGE_WALK; v++) {
    if (Math.abs(u - grand(v)) <= 6 || canalsV.some(c => Math.abs(u - c) <= 2) || canalsU.some(c => Math.abs(v - c) <= 2)) set(u, v, WATER)
  }
  for (let u = 0; u < SIZE; u++) for (let v = 0; v < SIZE; v++) {
    if (get(u, v) !== LAND) continue
    let near = false
    for (let du = -2; du <= 2 && !near; du++) for (let dv = -2; dv <= 2; dv++) if (get(u + du, v + dv) === WATER) { near = true; break }
    if (near || u < 3 || v < 3 || u >= SIZE - 3 || v >= SIZE - 3) set(u, v, QUAY)
  }
  const spans = [{ v: 32, width: 7, grand: true }, { v: 105, width: 5, grand: false }].map(b => {
    let a = SIZE; let z = 0
    for (let v = b.v; v < b.v + b.width; v++) for (let u = 0; u < SIZE; u++) if (get(u, v) === WATER && Math.abs(u - grand(v)) <= 6.5) { a = Math.min(a, u); z = Math.max(z, u) }
    for (const [from, to] of [[a - 8, a - 1], [z + 1, z + 8]] as const) paint(from, b.v, to - from + 1, b.width, STREET, LAND)
    return { ...b, a, z }
  })
  const sq = { u: 62, v: 97, w: 28, d: 27 }; const church = { u: 90, v: 105, w: 17, d: 15 }; const tower = { u: 82, v: 98, w: 7 }; const hall = { u: 64, v: 126, w: 38, d: 8 }
  paint(sq.u, sq.v, sq.w, sq.d, SQUARE); paint(church.u, church.v, church.w, church.d, HOUSE); paint(tower.u, tower.v, tower.w, tower.w, HOUSE)
  paint(hall.u, hall.v - 2, hall.w, 2, STREET, LAND); paint(hall.u, hall.v, hall.w, hall.d, HOUSE)
  paint(church.u, church.v - 2, church.w, 2, STREET, LAND); paint(church.u, church.v + church.d, church.w, 2, STREET, LAND)

  interface Lot { u: number; v: number; w: number; d: number; floors: number; color: string; front: 1 | -1 }
  const lots: Lot[] = []
  const settle = (widths: [number, number], d: number) => {
    for (let v = 3; v < SIZE - d; v++) {
      let row = 0
      for (let u = 3; u < SIZE - 5; u++) {
        if (get(u, v) !== LAND) continue
        for (let w = int(...widths); w >= widths[0]; w--) {
          if (!area(u, v, w, d, k => k === LAND)) continue
          let color = pick(FACADES); while (lots.at(-1)?.color === color) color = pick(FACADES)
          lots.push({ u, v, w, d, floors: int(2, 4), color, front: rnd() < 0.5 ? 1 : -1 })
          paint(u, v, w, d, HOUSE)
          for (let x = u - 1; x < u + w + 1; x++) for (const y of [v - 2, v - 1, v + d, v + d + 1]) if (get(x, y) === LAND) set(x, y, STREET)
          if (++row % 3 === 0) paint(u + w, v, 2, d, STREET, LAND) // an alley between every few houses
          u += w - 1
          break
        }
      }
    }
  }
  settle([6, 9], 8); settle([5, 7], 6)
  lots.push({ ...hall, floors: 3, color: 'white_terracotta', front: -1 })

  // ---- turning it into blocks
  const phases: Phase[] = []; let out: Order[] = []
  const phase = (name: string) => { out = []; phases.push({ name, orders: out }) }
  const at = (u: number, v: number, y: number): Vec => ({ x: site.x + u + 0.5, y: site.y + y, z: site.z + v + 0.5 })
  const box = (u0: number, y0: number, v0: number, u1: number, y1: number, v1: number, block: string, mode = '') => {
    if (u1 < u0 || y1 < y0 || v1 < v0) return
    const layers = Math.max(1, Math.floor(32000 / ((u1 - u0 + 1) * (v1 - v0 + 1))))
    if (y1 - y0 + 1 > layers) { box(u0, y0, v0, u1, y0 + layers - 1, v1, block, mode); box(u0, y0 + layers, v0, u1, y1, v1, block, mode); return }
    const p = `${site.x + u0} ${site.y + y0} ${site.z + v0}`; const one = u0 === u1 && y0 === y1 && v0 === v1
    out.push({ text: one ? `/setblock ${p} ${block}` : `/fill ${p} ${site.x + u1} ${site.y + y1} ${site.z + v1} ${block}${mode && ' ' + mode}`, at: at((u0 + u1) / 2, (v0 + v1) / 2, Math.max(y1, 0) + 14) })
  }
  const dot = (u: number, y: number, v: number, block: string) => box(u, y, v, u, y, v, block)
  /** Covers every cell that passes the test with as few rectangles as is easy. */
  const cover = (test: (u: number, v: number) => boolean, emit: (u0: number, v0: number, u1: number, v1: number) => void) => {
    const used = new Uint8Array(SIZE * SIZE); const free = (u: number, v: number) => u < SIZE && v < SIZE && !used[u * SIZE + v] && test(u, v)
    for (let v = 0; v < SIZE; v++) for (let u = 0; u < SIZE; u++) {
      if (!free(u, v)) continue
      let w = 1; while (free(u + w, v)) w++
      let d = 1; while (d < 48) { let full = true; for (let x = u; x < u + w; x++) if (!free(x, v + d)) { full = false; break } if (!full) break; d++ }
      for (let x = u; x < u + w; x++) for (let y = v; y < v + d; y++) used[x * SIZE + y] = 1
      emit(u, v, u + w - 1, v + d - 1)
    }
  }
  const stairs = (kindOf: string, dir: number) => `${kindOf} ["weirdo_direction"=${dir}]`
  const TILE = 48
  const tiles: [number, number][] = []; for (let u = 0; u < SIZE; u += TILE) for (let v = 0; v < SIZE; v += TILE) tiles.push([u, v])

  phase('clearing the site')
  for (const [u, v] of tiles) {
    box(u, 1, v, u + TILE - 1, Math.max(8, site.high - site.y + 14), v + TILE - 1, 'air')
    box(u, Math.min(-5, site.low - site.y), v, u + TILE - 1, -1, v + TILE - 1, 'stone')
    box(u, 0, v, u + TILE - 1, 0, v + TILE - 1, PAVING)
  }

  phase('digging the canals')
  cover((u, v) => get(u, v) === WATER, (a, b, c, d) => { box(a, 0, b, c, 0, d, 'air'); box(a, -3, b, c, -1, d, 'water') })
  cover((u, v) => get(u, v) !== WATER && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => get(u + a!, v + b!) === WATER), (a, b, c, d) => box(a, -1, b, c, 0, d, EDGE))

  phase('St Mark\'s Square')
  for (let v = sq.v; v < sq.v + sq.d; v += 6) box(sq.u, 0, v, sq.u + sq.w - 1, 0, v, WHITE)
  for (let u = sq.u; u < sq.u + sq.w; u += 9) box(u, 0, sq.v, u, 0, sq.v + sq.d - 1, WHITE)
  { // the basilica
    const { u, v, w, d } = church; const [cu, cv] = [u + 8, v + 7]
    box(u, 0, v, u + w - 1, 10, v + d - 1, WHITE, 'hollow')
    box(u + 1, 0, v + 1, u + w - 2, 0, v + d - 2, 'polished_blackstone'); box(u + 1, 0, cv - 1, u + w - 2, 0, cv + 1, 'gold_block')
    for (const [off, half, tall] of [[0, 1, 5], [-4, 0, 3], [4, 0, 3], [-6, 0, 3], [6, 0, 3]] as const) {
      box(u, 1, cv + off - half, u, tall, cv + off + half, off ? 'iron_bars' : 'air')
      box(u, tall + 1, cv + off - half, u, tall + 1, cv + off + half, 'gold_block')
    }
    for (const off of [-5, -2, 2, 5]) box(u - 1, 1, cv + off, u - 1, 6, cv + off, 'quartz_pillar')
    box(u - 1, 7, v, u - 1, 7, v + d - 1, stairs('smooth_quartz_stairs', CLIMB.east))
    for (const off of [-4, 0, 4]) box(u, 8, cv + off, u, 9, cv + off, 'glass_pane')
    for (const wall of [v, v + d - 1]) for (let x = u + 3; x < u + w - 1; x += 4) box(x, 4, wall, x, 7, wall, 'glass_pane')
    const dome = (a: number, b: number, r: number, y: number) => {
      const R = r + 0.45
      for (let h = 0; h <= r; h++) for (let off = -r; off <= r; off++) {
        const left = R * R - h * h - off * off
        if (left >= 0) { const half = Math.floor(Math.sqrt(left)); box(a - half, y + h, b + off, a + half, y + h, b + off, 'light_gray_concrete') }
      }
      box(a, y + r + 1, b, a, y + r + 2, b, 'gold_block')
    }
    for (const [a, b] of [[-5, -4], [5, -4], [-5, 4], [5, 4]] as const) dome(cu + a, cv + b, 2, 11)
    box(cu - 3, 11, cv - 3, cu + 3, 13, cv + 3, WHITE); for (const o of [-2, 0, 2]) { for (const e of [-3, 3]) { dot(cu + o, 12, cv + e, 'glass_pane'); dot(cu + e, 12, cv + o, 'glass_pane') } }
    dome(cu, cv, 4, 14)
    for (const a of [-5, 0, 5]) for (const b of [-4, 4]) dot(cu + a, 9, cv + b, 'lantern ["hanging"=true]')
    box(u + w - 3, 1, cv - 1, u + w - 3, 1, cv + 1, 'gold_block')
  }
  { // the bell tower
    const { u, v, w } = tower; const e = u + w - 1; const f = v + w - 1; const c = u + 3; const g = v + 3
    box(u, 0, v, e, 27, f, 'brick_block', 'hollow'); box(u, 1, g, u, 2, g, 'air')
    for (const wall of [v, f]) for (const x of [u + 2, e - 2]) for (let y = 6; y < 26; y += 5) box(x, y, wall, x, y + 1, wall, 'glass_pane')
    box(u, 27, v, e, 27, f, WHITE); box(u, 28, v, e, 32, f, WHITE, 'hollow'); box(u + 1, 28, v + 1, e - 1, 28, f - 1, 'air')
    for (const wall of [v, f]) for (const x of [u + 1, c, e - 1]) box(x, 28, wall, x, 30, wall, x === c ? 'air' : 'iron_bars')
    for (const wall of [u, e]) for (const x of [v + 1, g, f - 1]) box(wall, 28, x, wall, 30, x, x === g ? 'air' : 'iron_bars')
    for (const wall of [v, f]) dot(c, 28, wall, 'stone_brick_wall')
    for (const wall of [u, e]) dot(wall, 28, g, 'stone_brick_wall')
    box(e - 1, 1, g, e - 1, 27, g, 'ladder ["facing_direction"=4]')
    dot(c, 28, g, 'gold_block'); dot(c - 1, 31, g, 'lantern ["hanging"=true]')
    for (let r = 3, y = 33; r >= 0; r--, y += 2) box(c - r, y, g - r, c + r, y + 1, g + r, 'waxed_oxidized_cut_copper')
    box(c, 41, g, c, 42, g, 'gold_block')
    for (let y = 4; y < 26; y += 7) dot(u + 1, y, v + 1, 'glowstone')
  }

  const doors: Vec[] = []
  const build = (l: Lot) => {
    const { u, v, w, d, color } = l; const [e, f] = [u + w - 1, v + d - 1]; const H = 4 * l.floors
    box(u, 0, v, e, H, f, color, 'hollow')
    box(u + 1, 0, v + 1, e - 1, 0, f - 1, 'spruce_planks')
    for (let n = 1; n <= l.floors; n++) { box(u, 4 * n, v, e, 4 * n, v, WHITE); box(u, 4 * n, f, e, 4 * n, f, WHITE) } // pale bands between the floors
    for (let n = 1; n < l.floors; n++) box(u + 1, 4 * n, v + 1, e - 1, 4 * n, f - 1, 'spruce_planks')
    const mid = u + Math.floor(w / 2)
    const open = (a: number, b: number) => { const k = get(a, b); return k === STREET || k === QUAY || k === SQUARE || k === LAND }
    if (!open(mid, l.front === 1 ? f + 1 : v - 1)) l.front = l.front === 1 ? -1 : 1 // never a front door onto someone's back wall
    const front = l.front === 1 ? f : v; const outside = front + l.front
    for (let n = 0; n < l.floors; n++) {
      for (const wall of [v, f]) for (let x = u + 1 + (w % 2); x < e; x += 2) {
        if (n === 0 && wall === front && Math.abs(x - mid) <= 1) continue
        box(x, 4 * n + 2, wall, x, 4 * n + 3, wall, 'glass_pane')
      }
      for (const [wall, beside] of [[u, u - 1], [e, e + 1]] as const) if (open(beside, v + 3) && open(beside, v + d - 3)) for (const z of [v + 2, v + d - 3]) box(wall, 4 * n + 2, z, wall, 4 * n + 3, z, 'glass_pane')
      dot(u + Math.floor(w / 2), 4 * n + 3, v + Math.floor(d / 2), 'lantern ["hanging"=true]')
    }
    // the door, its step and lintel
    const doorsAt = w > 20 ? [u + 6, mid, e - 6] : [mid]
    for (const x of doorsAt) {
      const face = l.front === 1 ? 'north' : 'south'
      box(x, 1, front, x, 2, front, 'air')
      for (const half of [0, 1]) dot(x, 1 + half, front, `dark_oak_door ["minecraft:cardinal_direction"="${face}","upper_block_bit"=${half === 1}]`)
      dot(x, 3, front, WHITE)
      doors.push({ x: site.x + x, y: site.y + 1, z: site.z + outside })
    }
    box(e - 1, 1, front - l.front, e - 1, H - 1, front - l.front, `ladder ["facing_direction"=${l.front === 1 ? 2 : 3}]`)
    if (w <= 20) {
      if (rnd() < 0.55) { // a balcony over the door
        box(mid - 1, 4, outside, mid + 1, 4, outside, 'smooth_quartz_slab'); box(mid - 1, 5, outside, mid + 1, 5, outside, 'iron_bars')
        box(mid, 5, front, mid, 6, front, 'air')
      }
      if (rnd() < 0.6) { const x = u + 1 + (w % 2); dot(x, 5, outside, 'azalea_leaves ["persistent_bit"=true]') }
      dot(u + 1, 1, front === f ? v + 1 : f - 1, pick(['barrel', 'bookshelf', 'crafting_table', 'loom']))
    }
    for (let k = 0; k < d / 2; k++) { // brick roof
      const y = H + 1 + k
      box(u, y, v + k, e, y, v + k, stairs('brick_stairs', CLIMB.south)); box(u, y, f - k, e, y, f - k, stairs('brick_stairs', CLIMB.north))
      if (f - v - 2 * k > 1) for (const x of [u, e]) box(x, y, v + k + 1, x, y, f - k - 1, color)
    }
    if (rnd() < 0.5) box(u + 1, H + 2, v + 1, u + 1, H + 4, v + 1, 'brick_wall')
  }
  phase('houses'); lots.forEach(build)

  phase('bridges')
  /** A small arched bridge: along === 'v' crosses a canal that runs east. */
  const footbridge = (along: 'u' | 'v', p: number, a: number, b: number) => {
    const put = (s0: number, y0: number, c0: number, s1: number, y1: number, c1: number, block: string) => (along === 'v' ? box(c0, y0, s0, c1, y1, s1, block) : box(s0, y0, c0, s1, y1, c1, block))
    const [up, down] = along === 'v' ? [CLIMB.south, CLIMB.north] : [CLIMB.east, CLIMB.west]
    put(a, 1, p - 2, a, 1, p + 2, 'stone_bricks'); put(b, 1, p - 2, b, 1, p + 2, 'stone_bricks')
    put(a, 2, p - 2, b, 2, p + 2, 'stone_bricks')
    put(a - 1, 1, p - 1, a - 1, 1, p + 1, stairs('stone_brick_stairs', up)); put(a, 2, p - 1, a, 2, p + 1, stairs('stone_brick_stairs', up))
    put(b + 1, 1, p - 1, b + 1, 1, p + 1, stairs('stone_brick_stairs', down)); put(b, 2, p - 1, b, 2, p + 1, stairs('stone_brick_stairs', down))
    for (const c of [p - 2, p + 2]) { put(a, 3, c, b, 3, c, 'stone_brick_wall'); put((a + b) / 2, 4, c, (a + b) / 2, 4, c, 'lantern') }
  }
  const fits = (along: 'u' | 'v', p: number, a: number, b: number) => {
    const k = (s: number, c: number) => (along === 'v' ? get(c, s) : get(s, c))
    for (let c = p - 2; c <= p + 2; c++) { for (let s = a; s <= b; s++) if (k(s, c) !== WATER) return false; for (const s of [a - 2, a - 1, b + 1, b + 2]) if (![QUAY, STREET, SQUARE].includes(k(s, c) as 2)) return false }
    return true
  }
  const crossings: { along: 'u' | 'v'; p: number; a: number; b: number }[] = []
  for (const [list, along] of [[canalsU, 'v'], [canalsV, 'u']] as const) for (const c of list) {
    let last = -99
    for (let p = 8; p < SIZE - 8; p++) {
      if (!fits(along, p, c - 2, c + 2) || !fits(along, Math.min(p + 3, SIZE - 9), c - 2, c + 2) && p - last < 40) continue
      if (p - last < 22) continue
      const q = fits(along, p + 3, c - 2, c + 2) ? p + 3 : p
      crossings.push({ along, p: q, a: c - 2, b: c + 2 }); last = q
    }
  }
  for (const c of crossings) footbridge(c.along, c.p, c.a, c.b)
  for (const s of spans) { // the two great bridges over the Grand Canal
    const top = 5; const [v0, v1] = [s.v, s.v + s.width - 1]; const stone = s.grand ? WHITE : 'dark_oak_planks'; const step = s.grand ? 'smooth_quartz_stairs' : 'dark_oak_stairs'
    const from = s.a - 3; const to = s.z + 3
    for (let u = from; u <= to; u++) {
      const h = Math.min(u - from + 1, to - u + 1, top); const climbing = h < top || u - from + 1 === top || to - u + 1 === top
      box(u, u < s.a || u > s.z ? 1 : Math.max(1, h - 1), v0, u, h, v1, stone)
      if (climbing) box(u, h, v0 + 1, u, h, v1 - 1, stairs(step, u - from < to - u ? CLIMB.east : CLIMB.west))
      for (const v of [v0, v1]) dot(u, h + 1, v, s.grand ? 'diorite_wall' : 'dark_oak_fence')
    }
    const [d0, d1] = [from + top, to - top]
    if (s.grand) { // a covered arcade across the crown
      for (let u = d0; u <= d1; u += 2) for (const v of [v0, v1]) box(u, top + 2, v, u, top + 4, v, 'quartz_pillar')
      box(d0 - 1, top + 5, v0, d1 + 1, top + 5, v1, WHITE)
      for (let k = 0; k < 3; k++) { box(d0 - 1, top + 6 + k, v0 + k, d1 + 1, top + 6 + k, v0 + k, stairs('brick_stairs', CLIMB.south)); box(d0 - 1, top + 6 + k, v1 - k, d1 + 1, top + 6 + k, v1 - k, stairs('brick_stairs', CLIMB.north)) }
      box(d0 - 1, top + 6, v0 + 3, d1 + 1, top + 8, v0 + 3, 'brick_block')
      for (const u of [d0 + 1, d1 - 1]) dot(u, top + 4, v0 + 3, 'lantern ["hanging"=true]')
    } else for (const u of [d0, d1]) for (const v of [v0, v1]) dot(u, top + 2, v, 'lantern')
  }

  phase('lamps, gondolas and gardens')
  const busy = (u: number, v: number) => spans.some(s => u >= s.a - 9 && u <= s.z + 9 && v >= s.v - 1 && v <= s.v + s.width) || crossings.some(c => { const [s, p] = c.along === 'v' ? [v, u] : [u, v]; return Math.abs(p - c.p) <= 4 && s >= c.a - 3 && s <= c.b + 3 })
  const lamps: [number, number][] = []
  for (let v = 1; v < SIZE - 1; v++) for (let u = 1; u < SIZE - 1; u++) {
    const edge = get(u, v) === QUAY && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => get(u + a!, v + b!) === WATER)
    if (!edge || busy(u, v) || lamps.some(([a, b]) => Math.abs(a - u) + Math.abs(b - v) < 11)) continue
    lamps.push([u, v]); box(u, 1, v, u, 3, v, 'dark_oak_fence'); dot(u, 4, v, 'lantern')
  }
  const glow: [number, number][] = []
  for (let v = 1; v < SIZE - 1; v += 1) for (let u = 1; u < SIZE - 1; u += 1) {
    const k = get(u, v)
    if ((k === STREET || k === LAND || k === QUAY || k === SQUARE) && ![...glow, ...lamps].some(([a, b]) => Math.abs(a - u) + Math.abs(b - v) < 9)) { glow.push([u, v]); dot(u, 0, v, 'sea_lantern') } // lights set into the paving
  }
  for (let v = 12, n = 0; v < SIZE - 10; v += 9, n++) { // striped mooring poles, and a gondola by every other one
    if ([...canalsU].some(c => Math.abs(v - c) < 6) || spans.some(s => v > s.v - 4 && v < s.v + s.width + 4)) continue
    const side = n % 2 ? 1 : -1; let u = Math.round(grand(v)); while (get(u + side, v) === WATER) u += side
    box(u, -3, v, u, 2, v, 'white_concrete'); for (const y of [0, 2]) dot(u, y, v, 'red_concrete')
    const g = u - side * 2
    if (![0, 1, 2, 3, 4, 5, 6].every(i => get(g, v - 3 + i) === WATER)) continue
    box(g, -1, v - 2, g, -1, v + 2, 'dark_oak_slab')
    dot(g, -1, v - 3, stairs('dark_oak_stairs', CLIMB.north)); dot(g, -1, v + 3, stairs('dark_oak_stairs', CLIMB.south))
    dot(g, 0, v - 3, 'dark_oak_fence'); dot(g, 0, v + 1, 'red_carpet')
  }
  const trees: [number, number][] = []
  for (let v = 4, wells = 0; v < SIZE - 8; v++) for (let u = 4; u < SIZE - 8; u++) {
    const size = wells < 5 && area(u, v, 5, 5, k => k === LAND) ? 5 : area(u, v, 3, 3, k => k === LAND) ? 3 : 0
    if (!size || (size === 3 && trees.some(([a, b]) => Math.abs(a - u) + Math.abs(b - v) < 8))) continue
    if (size === 3) trees.push([u, v])
    const c = Math.floor(size / 2)
    if (size === 5) { wells++; box(u + 1, 1, v + 1, u + 3, 1, v + 3, EDGE); dot(u + 2, 1, v + 2, 'water') } else {
      dot(u + c, 0, v + c, 'grass_block'); box(u + c, 1, v + c, u + c, 4, v + c, 'oak_log'); box(u, 4, v, u + 2, 5, v + 2, 'oak_leaves ["persistent_bit"=true]'); dot(u + c, 6, v + c, 'oak_leaves ["persistent_bit"=true]'); box(u + c, 4, v + c, u + c, 4, v + c, 'oak_log')
    }
    paint(u, v, size, size, STREET)
  }
  for (const [u, v] of [[sq.u + 5, sq.v + 6], [sq.u + 14, sq.v + 18], [sq.u + 22, sq.v + 22]] as const) { box(u, 1, v, u, 4, v, 'dark_oak_fence'); dot(u, 5, v, 'lantern') }

  phase('people moving in')
  for (let n = 0; n < 14; n++) { const d = doors[Math.floor((n + 0.5) * doors.length / 14)]!; out.push({ text: `/summon ${n % 5 === 4 ? 'cat' : 'villager_v2'} ${d.x} ${d.y} ${d.z}`, at: { x: d.x, y: d.y + 14, z: d.z } }) }

  const save: Phase = { name: 'saving the land, in case you want it back', orders: [] }; const undo: Phase = { name: 'putting the land back', orders: [] }
  const bottom = Math.min(site.y - 6, site.low) - 1; const ceiling = Math.max(site.y + 45, site.high + 16)
  tiles.forEach(([u, v], i) => {
    const p = at(u + TILE / 2, v + TILE / 2, 20)
    save.orders.push({ text: `/structure save sparky:${tag}_${i} ${site.x + u} ${bottom} ${site.z + v} ${site.x + u + TILE - 1} ${ceiling} ${site.z + v + TILE - 1} false disk true`, at: p })
    undo.orders.push({ text: `/structure load sparky:${tag}_${i} ${site.x + u} ${bottom} ${site.z + v}`, at: p })
  })
  phases.unshift(save)
  return { phases, undo, count: phases.reduce((s, p) => s + p.orders.length, 0), kind, doors, square: { x: site.x + sq.u + 10, y: site.y + 1, z: site.z + sq.v + 12 } }
}
