import type { Phase } from '../../bedrock/src/fort.ts'
import { blend, flatGround } from './ground.ts'
import type { Volume } from './volume.ts'

const HALF = 40
const RED = 'mangrove_planks'; const TILE = 'deepslate_tile'

/** A Japanese stroll garden: raked sand and rocks, a koi pond with bridges, a tea house, a pagoda, bamboo and cherry trees. */
export function planGarden(map: Volume, near: { x: number; y: number; z: number }, _look?: number) {
  const site = flatGround(map, near, HALF + 2); if (typeof site === 'string') return site
  const Y = site.y; let seed = 11
  const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const pick = <T>(l: T[]) => l[Math.floor(rnd() * l.length)]!
  const phases: Phase[] = []; const at = { x: 0, y: 0, z: 0 }
  const phase = (name: string) => { phases.push({ name, orders: [] }) }
  const drawn = new Map<string, string>() // heights here are above the lawn, which is 0
  const box = (u0: number, h0: number, v0: number, u1: number, h1: number, v1: number, block: string) => {
    for (let u = u0; u <= u1; u++) for (let h = h0; h <= h1; h++) for (let v = v0; v <= v1; v++) drawn.set(`${u},${h},${v}`, block)
    phases.at(-1)!.orders.push({ text: `/fill ${site.x + u0} ${Y + h0} ${site.z + v0} ${site.x + u1} ${Y + h1} ${site.z + v1} ${block}`, at })
  }
  const dot = (u: number, h: number, v: number, block: string) => box(u, h, v, u, h, v, block)
  const has = (u: number, h: number, v: number) => { const b = drawn.get(`${u},${h},${v}`); return b !== undefined && b !== 'air' }
  const ground = (u: number, v: number) => drawn.get(`${u},0,${v}`) ?? ''

  phase('levelling the ground')
  for (let u = -HALF - 2; u <= HALF + 2; u += 17) for (let v = -HALF - 2; v <= HALF + 2; v += 17) box(u, 1, v, Math.min(u + 16, HALF + 2), Math.min(map.min[1]! + map.size[1]! - 1 - Y, Math.max(42, site.high - Y + 20)), Math.min(v + 16, HALF + 2), 'air')
  box(-HALF - 2, Math.min(-5, site.low - Y - 1), -HALF - 2, HALF + 2, -1, HALF + 2, 'dirt'); box(-HALF - 2, 0, -HALF - 2, HALF + 2, 0, HALF + 2, 'grass_block'); box(-HALF, 0, -HALF, HALF, 0, HALF, 'grass_block')
  for (let n = 0; n < 70; n++) { const [a, b, r] = [Math.floor(rnd() * 74 - 37), Math.floor(rnd() * 74 - 37), 1 + rnd() * 2.6]; for (let u = -3; u <= 3; u++) for (let v = -3; v <= 3; v++) if (Math.hypot(u, v) <= r) dot(a + u, 0, b + v, 'moss_block') }

  phases.push(blend(map, site.x - HALF - 2, site.z - HALF - 2, site.x + HALF + 2, site.z + HALF + 2, Y))
  phase('the garden wall')
  const gate = (n: number, side: number) => side > 0 && Math.abs(n) <= 2
  for (const s of [-HALF, HALF]) for (const flip of [false, true]) for (let n = -HALF; n <= HALF; n++) {
    if (!flip && gate(n, s)) continue
    const put = (h0: number, h1: number, off: number, b: string) => (flip ? box(s + off, h0, n, s + off, h1, n, b) : box(n, h0, s + off, n, h1, s + off, b))
    put(0, 0, 0, 'stone_bricks'); if ((n + HALF) % 8 === 0) put(1, 3, 0, 'dark_oak_log'); else { put(1, 1, 0, 'stone_bricks'); put(2, 3, 0, 'white_terracotta') }
    for (const o of [-1, 0, 1]) if (!has(flip ? s + o : n, 4, flip ? n : s + o)) put(4, 4, o, o ? `${TILE}_slab[type=bottom]` : `${TILE}s`)
  }
  for (const s of [-HALF, HALF]) for (let n = -HALF + 4; n < HALF; n += 16) for (const [u, v] of [[n, s - Math.sign(s)], [s - Math.sign(s), n]] as const) if (!(Math.abs(u) <= 3 && v > 0)) dot(u, 3, v, 'lantern[hanging=true]')

  // ---- water
  const pools = [[17, 5, 13, 9], [12, -3, 8, 8], [24, 11, 9, 7]] as const; const isle = (u: number, v: number) => Math.hypot(u - 17, v - 5) <= 3.7
  const wet = (u: number, v: number) => !isle(u, v) && pools.some(([a, b, c, d]) => ((u - a) / c) ** 2 + ((v - b) / d) ** 2 <= 1)
  phase('the koi pond')
  for (let u = 0; u <= 36; u++) for (let v = -14; v <= 21; v++) {
    if (wet(u, v)) { const deep = [[2, 0], [-2, 0], [0, 2], [0, -2]].every(([a, b]) => wet(u + a!, v + b!)); box(u, deep ? -3 : -2, v, u, -1, v, 'water'); dot(u, 0, v, 'air'); dot(u, deep ? -4 : -3, v, pick(['gravel', 'sand', 'clay', 'stone'])); if (!deep) dot(u, -4, v, 'stone') }
    else if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => wet(u + a!, v + b!))) { box(u, -3, v, u, 0, v, 'stone'); dot(u, 0, v, pick(['moss_block', 'moss_block', 'stone', 'andesite', 'mossy_cobblestone'])); if (rnd() < 0.22) dot(u, 1, v, pick(['mossy_cobblestone', 'andesite', 'cobblestone_slab[type=bottom]', 'moss_carpet'])) }
  }
  for (let u = 0; u <= 36; u++) for (let v = -9; v <= 21; v++) if (wet(u, v) && v !== 5 && rnd() < 0.07) dot(u, 0, v, 'lily_pad')
  // the rocks the water falls from
  for (let u = 4; u <= 20; u++) for (let v = -23; v <= -10; v++) { if (wet(u, v)) continue; const h = Math.floor(7.6 - Math.hypot(u - 12, (v + 16) * 1.1) * 1.05 + rnd() * 1.4); for (let k = 0; k <= Math.min(h, 6); k++) dot(u, k, v, pick(['stone', 'stone', 'andesite', 'mossy_cobblestone', 'tuff'])); if (h > 0 && rnd() < 0.4) dot(u, Math.min(h, 6) + 1, v, pick(['moss_carpet', 'moss_carpet', 'fern', 'azalea'].slice(0, 2))) }
  box(11, -2, -12, 13, 5, -12, 'stone'); for (const u of [11, 13]) { box(u, -2, -11, u, 5, -11, 'andesite'); dot(u, 6, -11, 'moss_carpet') }
  dot(12, 5, -12, 'water'); box(12, 6, -12, 12, 7, -12, 'air'); dot(12, 5, -11, 'water[level=1]'); box(12, 0, -11, 12, 4, -11, 'water[level=8]'); box(12, -2, -11, 12, -1, -11, 'water'); box(12, 5, -13, 12, 6, -13, 'stone'); box(11, 0, -10, 13, 0, -9, 'air')

  // ---- paths
  phase('paths')
  const routes = [[[0, 40], [0, 30], [-4, 22], [-4, 5], [-3, -8], [0, -20], [4, -28], [16, -31], [24, -33]], [[-2, 25], [8, 27], [22, 25], [35, 15], [35, -2], [32, -14], [25, -21]], [[-3, 5], [3, 5]], [[-4, -9], [-9, -8]], [[0, -21], [-12, -24], [-24, -23], [-31, -27]], [[34, 5], [31, 5]]] as [number, number][][]
  const near2 = (u: number, v: number) => { let m = 99; for (const r of routes) for (let i = 1; i < r.length; i++) { const [[a, b], [c, d]] = [r[i - 1]!, r[i]!]; const t = Math.max(0, Math.min(1, ((u - a) * (c - a) + (v - b) * (d - b)) / ((c - a) ** 2 + (d - b) ** 2))); m = Math.min(m, Math.hypot(u - a - t * (c - a), v - b - t * (d - b))) } return m }
  const path = (u: number, v: number) => near2(u, v) <= 1.5
  for (let u = -HALF + 1; u < HALF; u++) for (let v = -HALF + 1; v <= HALF; v++) if (path(u, v) && !wet(u, v) && !has(u, 1, v)) dot(u, 0, v, pick(['gravel', 'gravel', 'andesite', 'stone', 'gravel']))
  box(-2, 0, HALF - 1, 2, 0, HALF + 2, 'gravel')

  // ---- raked sand
  phase('raking the sand')
  const [a0, a1, b0, b1] = [-34, -9, -6, 19]
  box(a0 - 1, 0, b0 - 1, a1 + 1, 0, b1 + 1, 'polished_andesite')
  const rocks = [[-28, 0, 2.2, 3], [-14, 3, 1.6, 2], [-22, 9, 2.6, 4], [-30, 14, 1.7, 2], [-13, 15, 2.1, 3]] as const
  for (let u = a0; u <= a1; u++) for (let v = b0; v <= b1; v++) { // straight lines, turning to rings around each island
    const d = Math.min(...rocks.map(([x, z, r]) => Math.hypot(u - x, v - z) - r)); const line = d < 4.2 ? Math.floor(d + 20) % 2 === 0 : (v - b0) % 2 === 0
    dot(u, -1, v, 'stone'); dot(u, 0, v, line ? 'white_concrete_powder' : 'light_gray_concrete_powder')
  }
  for (const [x, z, r, h] of rocks) for (let u = -4; u <= 4; u++) for (let v = -4; v <= 4; v++) { const d = Math.hypot(u, v * 1.15); if (d > r) continue; dot(x + u, 0, z + v, 'moss_block'); const up = Math.round(h * (1 - d / (r + 0.4)) + rnd() * 0.6); if (up > 0) box(x + u, 1, z + v, x + u, up, z + v, pick(['stone', 'andesite', 'mossy_cobblestone', 'tuff'])); else if (rnd() < 0.5) dot(x + u, 1, z + v, 'moss_carpet') }

  // ---- buildings
  /** A roof sloping in from all four sides. Give it fewer layers and it stays open in the middle. */
  const roof = (u0: number, v0: number, u1: number, v1: number, h: number, layers = 99) => {
    let k = 0
    for (; k < layers && u0 + k < u1 - k && v0 + k < v1 - k; k++) { const [a, b, c, d, y] = [u0 + k, v0 + k, u1 - k, v1 - k, h + k]; const s = (f: string, shape = 'straight') => `${TILE}_stairs[facing=${f},shape=${shape}]`
      box(a + 1, y, b, c - 1, y, b, s('south')); box(a + 1, y, d, c - 1, y, d, s('north')); box(a, y, b + 1, a, y, d - 1, s('east')); box(c, y, b + 1, c, y, d - 1, s('west'))
      dot(a, y, b, s('south', 'outer_left')); dot(c, y, b, s('south', 'outer_right')); dot(a, y, d, s('north', 'outer_right')); dot(c, y, d, s('north', 'outer_left')) }
    if (layers === 99 && u0 + k <= u1 - k && v0 + k <= v1 - k) box(u0 + k, h + k, v0 + k, u1 - k, h + k, v1 - k, `${TILE}s`)
    return h + k
  }
  phase('the tea house')
  { const [u0, u1, v0, v1] = [-30, -13, -21, -12]
    box(u0 - 1, 0, v0 - 1, u1 + 1, 0, v1 + 3, 'stone_bricks'); box(u0, 1, v0, u1, 1, v1 + 2, 'spruce_planks'); box(u0 + 1, 1, v0 + 1, u1 - 1, 1, v1 - 1, 'bamboo_mosaic') // raised floor, with a veranda over the sand
    for (const v of [v0, v1]) box(u0, 2, v, u1, 4, v, v === v0 ? 'white_terracotta' : 'white_stained_glass_pane'); for (const u of [u0, u1]) box(u, 2, v0, u, 4, v1, 'white_terracotta')
    for (const u of [u0, u0 + 6, u1 - 6, u1]) { for (const v of [v0, v1]) box(u, 2, v, u, 4, v, 'dark_oak_log'); box(u, 2, v1 + 2, u, 4, v1 + 2, 'dark_oak_log') }
    box(u0 + 8, 2, v1, u1 - 8, 4, v1, 'air'); for (const u of [u0, u1]) box(u, 3, v0 + 3, u, 3, v1 - 3, 'white_stained_glass_pane')
    box(u0, 5, v0, u1, 5, v1 + 2, 'dark_oak_planks'); roof(u0 - 2, v0 - 2, u1 + 2, v1 + 4, 6)
    for (const u of [u0 + 3, u1 - 3]) { dot(u, 4, v1 + 1, 'lantern[hanging=true]'); dot(u, 4, v0 + 4, 'lantern[hanging=true]') }
    const [c, d] = [-22, -17]; box(c, 2, d, c + 1, 2, d, 'dark_oak_slab[type=bottom]'); for (const [x, z] of [[c - 1, d], [c + 2, d], [c, d - 1], [c + 1, d + 1]] as const) dot(x, 2, z, 'red_carpet')
    for (const u of [u0 + 1, u1 - 1]) { dot(u, 2, v0 + 1, 'dark_oak_planks'); dot(u, 3, v0 + 1, 'potted_azalea_bush') }; dot(-21, 2, v0 + 1, 'bookshelf'); dot(-22, 2, v0 + 1, 'bookshelf'); dot(-21, 3, v0 + 1, 'potted_cherry_sapling')
    box(-23, 0, v1 + 4, -20, 0, v1 + 4, 'stone_bricks'); box(-10, 0, -10, -8, 0, -8, 'gravel'); box(u1 + 1, 1, v1 + 1, u1 + 1, 1, v1 + 2, 'spruce_stairs[facing=west]') }

  phase('the pagoda')
  { const [c, d] = [24, -27]; box(c - 7, 0, d - 7, c + 7, 0, d + 7, 'stone_bricks'); let h = 1
    for (const [n, r] of [5, 4, 4, 3, 3].entries()) {
      box(c - r, h, d - r, c + r, h, d + r, 'spruce_planks')
      for (const s of [-r, r]) { box(c - r, h + 1, d + s, c + r, h + 3, d + s, 'white_terracotta'); box(c + s, h + 1, d - r, c + s, h + 3, d + r, 'white_terracotta') }
      box(c - r + 1, h + 1, d - r + 1, c + r - 1, h + 3, d + r - 1, 'air')
      for (const a of [-r, r]) for (const b of [-r, r]) box(c + a, h + 1, d + b, c + a, h + 3, d + b, 'stripped_mangrove_log')
      for (const s of [-r, r]) { box(c - 1, h + 2, d + s, c + 1, h + 2, d + s, 'white_stained_glass_pane'); box(c + s, h + 2, d - 1, c + s, h + 2, d + 1, 'white_stained_glass_pane') }
      if (n === 0) { box(c - 1, h + 1, d + r, c + 1, h + 3, d + r, 'air'); box(c - 1, h, d + r + 1, c + 1, h, d + r + 1, 'spruce_stairs[facing=north]') }
      box(c - r, h + 4, d - r, c + r, h + 4, d + r, RED); roof(c - r - 2, d - r - 2, c + r + 2, d + r + 2, h + 4, 2)
      for (const a of [-r - 2, r + 2]) for (const b of [-r - 2, r + 2]) dot(c + a, h + 3, d + b, 'lantern[hanging=true]')
      dot(c - 2, h + 3, d - 1, 'lantern[hanging=true]'); h += 5
    }
    const top = roof(c - 3, d - 3, c + 3, d + 3, h); box(c, 1, d, c, h - 1, d, 'dark_oak_log'); box(c, 2, d + 1, c, h - 2, d + 1, 'ladder[facing=south]')
    box(c, top, d, c, top + 1, d, 'gold_block'); dot(c, top + 2, d, 'lightning_rod[facing=up]') }

  phase('gates and bridges')
  const torii = (v: number, w: number, h: number) => { for (const s of [-w, w]) { box(s, 0, v, s, 1, v, 'polished_blackstone'); box(s, 2, v, s, h, v, 'stripped_mangrove_log') } box(-w - 1, h - 2, v, w + 1, h - 2, v, RED); dot(0, h - 1, v, RED); box(-w - 2, h, v, w + 2, h, v, RED); box(-w - 2, h + 1, v, w + 2, h + 1, v, `${TILE}_slab[type=bottom]`); for (const s of [-w - 3, w + 3]) dot(s, h + 1, v, `${TILE}_slab[type=top]`) }
  torii(HALF, 3, 7); torii(33, 3, 6); torii(28, 3, 6)
  for (const [from, to] of [[1, 17], [17, 34]] as const) { // red bridges to the island, half a block at a time
    let a = from; while (!wet(a, 5)) a++; let b = a; while (wet(b + 1, 5)) b++; a--; b++; const n = b - a + 1; if (to < a) continue
    for (let i = 0; i < n; i++) { const k = Math.min(i + 1, n - i, 4); const h = Math.floor((k - 1) / 2) + 1; for (let v = 4; v <= 6; v++) { box(a + i, 1, v, a + i, 2, v, 'air'); if (k % 2) { if (h > 1) dot(a + i, h - 1, v, RED); dot(a + i, h, v, 'mangrove_slab[type=bottom]') } else dot(a + i, h, v, RED) } for (const v of [3, 7]) { dot(a + i, h, v, RED); dot(a + i, h + 1, v, 'mangrove_fence') } }
    for (const u of [a, b]) for (const v of [3, 7]) dot(u, 3, v, 'lantern')
  }

  // ---- planting
  phase('stone lanterns')
  const lamps: [number, number][] = []
  for (let v = -HALF + 3; v < HALF - 2; v++) for (let u = -HALF + 3; u < HALF - 2; u++) { const d = near2(u, v); if (d < 1.9 || d > 2.7 || has(u, 1, v) || !/grass|moss/.test(ground(u, v)) || lamps.some(([a, b]) => Math.hypot(a - u, b - v) < 11)) continue; lamps.push([u, v]); dot(u, 1, v, 'stone_brick_wall'); dot(u, 2, v, 'lantern'); dot(u, 3, v, 'stone_brick_slab[type=bottom]') }

  phase('cherry trees')
  const trees: [number, number][] = []; const open = (u: number, v: number, r: number) => { for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) if (has(u + a, 1, v + b) || !/grass|moss/.test(ground(u + a, v + b))) return false; return Math.max(Math.abs(u), Math.abs(v)) < HALF - 3 }
  const cherry = (u: number, v: number, tall: number) => {
    trees.push([u, v]); box(u, 1, v, u, tall, v, 'cherry_log'); const puffs: [number, number, number, number][] = [[u, tall + 1, v, 3]]
    const turn = rnd() * 6.28; const n = tall > 6 ? 4 : 3
    for (let i = 0; i < n; i++) { const [c, s] = [Math.cos(turn + i * 6.28 / n), Math.sin(turn + i * 6.28 / n)]; const len = 2 + Math.floor(rnd() * 2) + (tall > 6 ? 1 : 0); const from = tall - 2 + Math.floor(rnd() * 2); let p: [number, number, number] = [u, from, v]
      for (let k = 1; k <= len; k++) { p = [u + Math.round(c * k), from + Math.floor(k / 2), v + Math.round(s * k)]; if (!has(...p)) dot(...p, `cherry_log[axis=${Math.abs(c) > Math.abs(s) ? 'x' : 'z'}]`) } puffs.push([p[0], p[1] + 1, p[2], tall > 6 ? 3 : 2.4]) }
    for (const [a, h, b, r] of puffs) for (let x = -4; x <= 4; x++) for (let y = -1; y <= 2; y++) for (let z = -4; z <= 4; z++) { const d = Math.hypot(x, y * 1.5, z); if (d > r + 0.3 || (d > r - 0.5 && rnd() < 0.3) || h + y < 3 || has(a + x, h + y, b + z)) continue; if (Math.max(Math.abs(a + x), Math.abs(b + z)) > HALF + 1) continue; dot(a + x, h + y, b + z, 'cherry_leaves[persistent=true,distance=1]') }
  }
  cherry(17, 5, 7) // the old tree on the island
  for (let v = -36; v <= 36; v++) for (let u = -36; u <= 36; u++) { if (u < -23 && v < -24) continue; if (Math.hypot(u + 21, v - 30) < 10 || Math.hypot(u - 15, v - 33) < 8.5) continue; const e = near2(u, v); if (e < 3 || !open(u, v, 1) || trees.some(([a, b]) => Math.hypot(a - u, b - v) < 11) || rnd() < 0.5) continue; cherry(u, v, 5 + Math.floor(rnd() * 3)) }

  phase('bamboo, moss and petals')
  for (let u = -38; u <= -25; u++) for (let v = -38; v <= -25; v++) if (!has(u, 1, v) && /grass|moss/.test(ground(u, v)) && near2(u, v) > 1.9 && rnd() < 0.34) { const h = 7 + Math.floor(rnd() * 6); if (Array.from({ length: h }, (_, k) => has(u, k + 1, v)).some(Boolean)) continue; box(u, 1, v, u, h, v, 'bamboo[age=1,leaves=none,stage=1]'); box(u, h - 2, v, u, h - 2, v, 'bamboo[age=1,leaves=small,stage=1]'); box(u, h - 1, v, u, h, v, 'bamboo[age=1,leaves=large,stage=1]') }
  for (let u = -HALF + 2; u < HALF - 1; u++) for (let v = -HALF + 2; v < HALF - 1; v++) {
    if (has(u, 1, v) || !/^(grass|moss)_block/.test(ground(u, v))) continue
    const d = Math.min(...trees.map(([a, b]) => Math.hypot(a - u, b - v))); const r = rnd()
    if (d < 5.5 && r < 0.5) dot(u, 1, v, `pink_petals[facing=${pick(['north', 'south', 'east', 'west'])},flower_amount=${1 + Math.floor(rnd() * 4)}]`)
    else if (r > 0.97) dot(u, 1, v, pick(['azalea', 'flowering_azalea', 'fern', 'firefly_bush'])); else if (r > 0.9) dot(u, 1, v, pick(['fern', 'short_grass', 'moss_carpet']))
  }

  phase('koi')
  for (const [u, v] of [[8, 5], [10, 0], [14, -4], [24, 12], [26, 5], [20, 12], [12, 9], [25, 9]] as const) if (wet(u, v)) phases.at(-1)!.orders.push({ text: `/summon tropical_fish ${site.x + u} ${Y - 1} ${site.z + v}`, at })
  phases.at(-1)!.orders.push({ text: `/summon panda ${site.x - 31} ${Y + 1} ${site.z - 27}`, at }, { text: `/summon cat ${site.x - 21} ${Y + 2} ${site.z - 11}`, at })
  return { say: `a Zen garden, ${2 * HALF + 1} by ${2 * HALF + 1} blocks, around ${site.x} ${Y + 1} ${site.z}, with ${trees.length} cherry trees`, phases, spot: { x: site.x, y: Y + 1, z: site.z + 36 }, frame: { min: [site.x - HALF - 2, Y, site.z - HALF - 2], max: [site.x + HALF + 2, Y + 40, site.z + HALF + 2] } }
}
