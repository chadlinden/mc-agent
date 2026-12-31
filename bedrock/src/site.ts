import type { BlockMap } from './blocks.ts'
import type { Site } from './venice.ts'
import { groundAt, isVillageBlock } from './village.ts'
import type { Vec } from './vec.ts'

export interface Place extends Site { cost: number; wet: number }
const STEP = 4

/** The best square of land in view for a city: flat ground or shallow water, with no village in the way. Lower cost is better. */
export function findPlace(map: BlockMap, near: Vec, reach: number, size: number, avoid: (x: number, z: number) => boolean = () => false): Place | null {
  const n = Math.floor((reach * 2) / STEP); const w = Math.ceil(size / STEP)
  const [ox, oz] = [Math.floor(near.x) - reach, Math.floor(near.z) - reach]
  const cells: ({ ground: number; top: number; bad: boolean } | null)[] = []
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const [x, z] = [ox + i * STEP, oz + j * STEP]; const g = groundAt(map, x, z, 85)
    if (g === null) { cells.push(null); continue }
    let top = g; while (map.isWater(x, top + 1, z)) top++
    cells.push({ ground: g, top, bad: avoid(x, z) || [1, 2, 3].some(h => isVillageBlock(map.name(x, g + h, z))) })
  }
  let best: Place | null = null
  for (let i = 0; i + w <= n; i += 2) for (let j = 0; j + w <= n; j += 2) {
    const part = []; let ok = true
    for (let a = i; a < i + w && ok; a++) for (let b = j; b < j + w; b++) { const c = cells[a * n + b]; if (!c) { ok = false; break } part.push(c) }
    if (!ok) continue
    const tops = part.map(c => c.top).sort((a, b) => a - b); const mid = tops[tops.length >> 1]!
    const wet = part.filter(c => c.top > c.ground).length / part.length
    const y = wet > 0.5 ? mid + 1 : mid // on water, the canals meet the sea level
    const cost = part.reduce((s, c) => s + Math.abs(c.top - mid) + Math.min(20, c.top - c.ground) * 0.08, 0) / part.length + (tops.at(-1)! - tops[0]!) * 0.12 + part.filter(c => c.bad).length * 2
    if (!best || cost < best.cost) best = { x: ox + i * STEP, z: oz + j * STEP, y, low: Math.min(...part.map(c => c.ground)) - 2, high: tops.at(-1)! + 2, cost, wet }
  }
  return best
}

/** Where to look, in order: here, then two widening rings. */
export function scoutStops(from: Vec): Vec[] {
  const out = [{ x: from.x, y: 95, z: from.z }]
  for (const [r, count] of [[220, 8], [450, 12]] as const) for (let i = 0; i < count; i++) { const a = i * 2 * Math.PI / count; out.push({ x: from.x + r * Math.cos(a), y: 95, z: from.z + r * Math.sin(a) }) }
  return out
}
