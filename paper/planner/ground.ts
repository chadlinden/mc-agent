import type { Order, Phase } from '../../bedrock/src/fort.ts'
import { groundAt } from '../../bedrock/src/village.ts'
import type { Volume } from './volume.ts'

/** One column of land: g is the solid ground (or the bottom, under water) and top is what you'd stand or float on. */
export interface Column { g: number; top: number; wet: boolean }
export interface Ground { x: number; z: number; y: number; high: number; low: number; cost: number }

const seen = new WeakMap<Volume, Map<number, Column | null>>()
/** The land at a spot, however high or deep it is. Null when it can't be seen. */
export function column(map: Volume, x: number, z: number): Column | null {
  let m = seen.get(map); if (!m) { m = new Map(); seen.set(map, m) } const k = (x + 500000) * 1000003 + z; let c = m.get(k); if (c !== undefined) return c
  const up = map.min[1]! + map.size[1]! - 46; let g: number | null = null; for (let from = up; g === null && from > map.min[1]! - 44; from -= 88) g = groundAt(map as never, x, z, from)
  if (g === null) c = null; else { let top = g; while (map.isWater(x, top + 1, z)) top++; c = { g, top, wet: top > g } }
  m.set(k, c); return c
}
const isBuilt = (map: Volume, x: number, z: number, from: number, to: number) => { for (let h = Math.max(map.min[1]!, from); h <= Math.min(to, map.min[1]! + map.size[1]! - 1); h++) if (!map.isNatural(x, h, z)) return true; return false }

/** The best square close to a spot. Any land will do, hilly or wet, as long as nobody has built on it. */
export function flatGround(map: Volume, near: { x: number; y: number; z: number }, half: number): Ground | string {
  let best: Ground | null = null; let blocked = false
  for (let dx = -40; dx <= 40; dx += 8) for (let dz = -40; dz <= 40; dz += 8) {
    const [cx, cz] = [near.x + dx, near.z + dz]; const hs: number[] = []; let low = Infinity; let wet = 0; let bad = false
    for (let x = cx - half; x <= cx + half && !bad; x += 3) for (let z = cz - half; z <= cz + half; z += 3) { const c = column(map, x, z); if (!c) { bad = true; break } hs.push(c.top); low = Math.min(low, c.g); if (c.wet) wet++ }
    if (bad) continue
    hs.sort((a, b) => a - b); const y = hs[hs.length >> 1]!; const high = hs.at(-1)!
    const cost = hs.reduce((s, h) => s + Math.abs(h - y), 0) / hs.length + (high - hs[0]!) * 0.15 + wet / hs.length * 14 + Math.hypot(dx, dz) * 0.12
    if (best && cost >= best.cost) continue
    let built = false; for (let x = cx - half; x <= cx + half && !built; x++) for (let z = cz - half; z <= cz + half; z++) { const c = column(map, x, z); if (!c || isBuilt(map, x, z, c.g - 4, c.top + 30)) { built = true; break } }
    if (built) { blocked = true; continue }
    const all = [...Array(2 * half + 1).keys()].flatMap(i => [...Array(2 * half + 1).keys()].map(j => column(map, cx - half + i, cz - half + j)!)); best = { x: cx, z: cz, y, high: Math.max(...all.map(c => c.top)), low: Math.min(...all.map(c => c.g)), cost }
  }
  return best ?? (blocked ? "Someone has already built around here, and I don't want to flatten it. Try an emptier spot." : "I can't make out the ground here. Try another spot.")
}

const TOPS = /^(grass_block|sand|red_sand|podzol|mycelium|stone|coarse_dirt)$/
/** Slopes the land around a level square up or down to meet the hills, so it doesn't end in a cliff. Leaves alone anything that was built. */
export function blend(map: Volume, x0: number, z0: number, x1: number, z1: number, y: number, reach = 30): Phase {
  const orders: Order[] = []; const at = { x: 0, y: 0, z: 0 }; const ceiling = map.min[1]! + map.size[1]! - 1
  const fill = (x: number, a: number, z: number, b: number, block: string) => { if (b >= a) orders.push({ text: `/fill ${x} ${a} ${z} ${x} ${b} ${z} ${block}`, at }) }
  for (let x = x0 - reach; x <= x1 + reach; x++) for (let z = z0 - reach; z <= z1 + reach; z++) {
    const d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)); if (d === 0 || d > reach) continue
    const c = column(map, x, z); if (!c) continue
    const give = Math.max(0, Math.floor((d - 1) * 0.8 + 1.4 * Math.sin(x / 5) + 1.4 * Math.sin(z / 6 + 1))) // how far the land may still be from level here
    if (c.g > y + give) { // too high: cut it back
      const to = y + give; if (isBuilt(map, x, z, to, c.top + 30)) continue; const top = map.name(x, c.g, z); let h = c.g; while (h < Math.min(ceiling, c.g + 34) && (h <= c.g || !/^(air|unknown)$/.test(map.name(x, h, z)) || h < c.g + 12)) h++
      fill(x, to + 1, z, h, 'air'); fill(x, to, z, to, TOPS.test(top) ? top : 'grass_block'); fill(x, to - 2, z, to - 1, top === 'stone' ? 'stone' : 'dirt')
    } else if (c.g < y - give && (!c.wet || y - give > c.top - 3)) { // too low: build it up
      const to = y - give; if (isBuilt(map, x, z, c.g, Math.max(to, c.top) + 12)) continue; const top = map.name(x, c.g, z); fill(x, c.g, z, to - 1, 'dirt'); fill(x, to, z, to, to < c.top ? 'sand' : TOPS.test(top) && !c.wet ? top : 'grass_block'); if (to >= c.top && /^(air|water)$/.test(map.name(x, to + 1, z)) === false && !/_(log|leaves)$/.test(map.name(x, to + 1, z))) fill(x, to + 1, z, to + 1, 'air')
    }
  }
  return { name: 'shaping the land', orders }
}
