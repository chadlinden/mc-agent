import type { Order, Phase } from '../../bedrock/src/fort.ts'
import { column } from './ground.ts'
import type { Rect } from './pieces.ts'
import type { Volume } from './volume.ts'

interface Look { road: string; half: string; line: string; edge: string; post: string; lamp: string; under: string }
export const ROADS = {
  modern: { road: 'polished_deepslate', half: 'polished_deepslate_slab', line: 'sea_lantern', edge: 'smooth_quartz', post: 'iron_bars', lamp: 'sea_lantern', under: 'light_gray_concrete' },
  stone: { road: 'stone_bricks', half: 'stone_brick_slab', line: 'stone_bricks', edge: 'polished_andesite', post: 'stone_brick_wall', lamp: 'lantern', under: 'stone_bricks' },
  cobble: { road: 'cobblestone', half: 'cobblestone_slab', line: 'cobblestone', edge: 'stone_bricks', post: 'spruce_fence', lamp: 'lantern', under: 'cobblestone' },
  timber: { road: 'spruce_planks', half: 'spruce_slab', line: 'spruce_planks', edge: 'dark_oak_planks', post: 'dark_oak_fence', lamp: 'lantern', under: 'dark_oak_planks' },
  sandstone: { road: 'smooth_sandstone', half: 'smooth_sandstone_slab', line: 'cut_sandstone', edge: 'cut_sandstone', post: 'sandstone_wall', lamp: 'lantern', under: 'sandstone' },
} satisfies Record<string, Look>
export type RoadStyle = keyof typeof ROADS
type P = { x: number; y: number; z: number }; const STEP = 4

/** A road from one door to another: round the buildings, easy on the hills, and over water on a viaduct. */
export function layRoad(map: Volume, a: P, b: P, used: Rect[], look: Look, paved: Set<string>): { phase: Phase; lots: { x: number; z: number; look: number }[]; way: P[] } | null {
  const inside = (x: number, z: number, m: number) => used.some(r => x >= r.x0 - m && x <= r.x1 + m && z >= r.z0 - m && z <= r.z1 + m); const ends = (x: number, z: number) => Math.min(Math.hypot(x - a.x, z - a.z), Math.hypot(x - b.x, z - b.z)) <= 9
  const memo = new Map<number, { h: number; wet: boolean } | null>(); const land = (x: number, z: number) => { const k = (x + 5e5) * 1000003 + z; let v = memo.get(k); if (v === undefined) { const c = column(map, x, z); let built = !c; if (c) for (let h = c.top; h < c.top + 6; h++) if (!map.isNatural(x, h, z)) built = true; v = built || !c ? null : { h: c.wet ? c.top + 3 : c.top, wet: c.wet }; memo.set(k, v) } return v }
  // ---- the way: cheapest path over a grid, starting and ending at the doors
  const at = (i: number, j: number): [number, number] => [a.x + i * STEP, a.z + j * STEP]; const key = (i: number, j: number) => i * 4096 + j; const goal = [Math.round((b.x - a.x) / STEP), Math.round((b.z - a.z) / STEP)] as const
  const open: [number, number, number][] = [[0, 0, 0]]; const cost = new Map([[key(0, 0), 0]]); const from = new Map<number, [number, number]>(); let end: [number, number] | null = null
  const push = (n: [number, number, number]) => { open.push(n); let c = open.length - 1; while (c && open[(c - 1) >> 1]![0] > open[c]![0]) { const p = (c - 1) >> 1; [open[p], open[c]] = [open[c]!, open[p]!]; c = p } }
  const pop = () => { const t = open[0]!; const l = open.pop()!; if (open.length) { open[0] = l; let c = 0; for (;;) { let k = 2 * c + 1; if (k >= open.length) break; if (k + 1 < open.length && open[k + 1]![0] < open[k]![0]) k++; if (open[k]![0] >= open[c]![0]) break; [open[k], open[c]] = [open[c]!, open[k]!]; c = k } } return t }
  for (let n = 0; open.length && n < 60000; n++) {
    const [, i, j] = pop(); if (Math.hypot(at(i, j)[0] - b.x, at(i, j)[1] - b.z) < STEP) { end = [i, j]; break } /* the grid rarely lands right on the door */ const c0 = cost.get(key(i, j))!; const h0 = land(...at(i, j))
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
      const [x, z] = at(i + di, j + dj); const l = land(x, z); if (!l || (inside(x, z, 3) && !ends(x, z)) || used.some(r => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1)) continue
      const rise = Math.abs(l.h - (h0?.h ?? l.h)); const c = c0 + Math.hypot(di, dj) * (paved.has(`${x >> 2},${z >> 2}`) ? 0.35 : 1) + Math.max(0, rise - 1) * 0.9 + (l.wet ? 0.7 : 0); const k = key(i + di, j + dj); if (c >= (cost.get(k) ?? Infinity)) continue
      cost.set(k, c); from.set(k, [i, j]); push([c + Math.hypot(goal[0] - i - di, goal[1] - j - dj) * 0.35, i + di, j + dj])
    }
  }
  if (!end) return null
  const nodes: [number, number][] = [[b.x, b.z]]; for (let q: [number, number] | undefined = end; q; q = from.get(key(...q))) nodes.push(at(...q)); nodes.reverse()
  for (let k = 0; k < 2; k++) for (let i = 2; i < nodes.length - 2; i++) nodes[i] = [0, 1].map(q => (nodes[i - 1]![q as 0]! + nodes[i]![q as 0]! * 2 + nodes[i + 1]![q as 0]!) / 4) as [number, number] // round off the corners
  const way: P[] = []; for (let i = 1; i < nodes.length; i++) { const [p, q] = [nodes[i - 1]!, nodes[i]!]; const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]))); for (let k = i === 1 ? 0 : 1; k <= n; k++) way.push({ x: p[0] + (q[0] - p[0]) * k / n, y: 0, z: p[1] + (q[1] - p[1]) * k / n }) }
  // ---- how high: follow the land, but never climb more than half a block a step
  way.forEach((p, i) => { p.y = land(Math.round(p.x), Math.round(p.z))?.h ?? (i ? way[i - 1]!.y : a.y - 1) }); const ground = way.map(p => p.y); for (let k = 0; k < 6; k++) for (let i = 1; i < way.length - 1; i++) way[i]!.y = (way[i - 1]!.y + way[i]!.y * 2 + way[i + 1]!.y) / 4
  const G = 0.5; way[0]!.y = a.y - 1; way.at(-1)!.y = b.y - 1; const n = way.length
  for (let i = 0; i < n; i++) { const lo = Math.max(a.y - 1 - i * G, b.y - 1 - (n - 1 - i) * G); const hi = Math.min(a.y - 1 + i * G, b.y - 1 + (n - 1 - i) * G); way[i]!.y = lo > hi ? (a.y - 1) + (b.y - a.y) * i / (n - 1) : Math.max(lo, Math.min(hi, way[i]!.y)) }
  const mean = way.map(p => p.y); for (let k = 0; k < 40; k++) { for (let i = 1; i < n - 1; i++) mean[i] = Math.min(mean[i]!, mean[i - 1]! + G); for (let i = n - 2; i > 0; i--) mean[i] = Math.min(mean[i]!, mean[i + 1]! + G) } for (let i = 1; i < n - 1; i++) mean[i] = Math.max(mean[i]!, mean[i - 1]! - G); for (let i = n - 2; i > 0; i--) mean[i] = Math.max(mean[i]!, mean[i + 1]! - G)
  for (let i = 1; i < n - 1; i++) way[i]!.y = Math.round(mean[i]! * 2) / 2
  // ---- paving
  const cells = new Map<string, { d: number; i: number }>(); way.forEach((p, i) => { for (let u = -4; u <= 4; u++) for (let v = -4; v <= 4; v++) { const [x, z] = [Math.round(p.x) + u, Math.round(p.z) + v]; const d = Math.hypot(x - p.x, z - p.z); if (d > 3.7) continue; const k = `${x},${z}`; const c = cells.get(k); if (!c || d < c.d) cells.set(k, { d, i }) } })
  const orders: Order[] = []; const zero = { x: 0, y: 0, z: 0 }; const fill = (x: number, y0: number, z: number, y1: number, block: string) => { if (y1 >= y0) orders.push({ text: `/fill ${x} ${y0} ${z} ${x} ${y1} ${z} ${block}`, at: zero }) }
  const lamps: (() => void)[] = []; for (const [k, { d, i }] of cells) {
    const [x, z] = k.split(',').map(Number) as [number, number]; if (used.some(r => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1)) continue; const l = column(map, x, z); if (!l) continue; const y = way[i]!.y; const h = Math.floor(y); const half = y % 1 !== 0; const crossing = paved.has(`c${k}`)
    if (!crossing) fill(x, h + 1, z, h + 6, 'air'); const kerb = d > 2.7; fill(x, h, z, h, kerb ? look.edge : d < 0.6 && i % 6 < 3 && !half ? look.line : look.road); if (half) fill(x, h + 1, z, h + 1, kerb ? look.edge : `${look.half}[type=bottom]`)
    if (l.g < h - 5) { fill(x, h - 1, z, h - 1, look.under); if (i % 14 < 2 && d > 1 && d < 3) fill(x, l.g - 1, z, h - 2, look.under); if (kerb) lamps.push(() => fill(x, h + (half ? 2 : 1), z, h + (half ? 2 : 1), look.post)) } else fill(x, l.g - 1, z, h - 1, l.wet ? look.under : 'dirt')
    if (kerb && i % 16 === 8 && d > 3.2) lamps.push(() => { fill(x, h + (half ? 2 : 1), z, h + 3, look.post); fill(x, h + 4, z, h + 4, look.lamp) }); paved.add(`${x >> 2},${z >> 2}`); paved.add(`c${k}`)
  }
  lamps.forEach(f => f())
  // ---- building lots on both sides, facing the road
  const lots: { x: number; z: number; look: number }[] = []; for (let i = 12; i < n - 12; i += 9) { const [p, q] = [way[i - 4]!, way[i + 4]!]; const [dx, dz] = [q.x - p.x, q.z - p.z]; if (Math.abs(way[i]!.y - ground[i]!) > 5) continue; const eastWest = Math.abs(dx) > Math.abs(dz); for (const side of [0, 2]) lots.push({ x: way[i]!.x, z: way[i]!.z, look: (eastWest ? 0 : 1) + side }) }
  return { phase: { name: 'the roads', orders }, lots, way }
}
