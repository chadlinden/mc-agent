import { groundAt } from '../../bedrock/src/village.ts'
import type { Volume } from './volume.ts'

export interface Ground { x: number; z: number; y: number; high: number; low: number; cost: number }
/** The flattest empty square close to a spot, or the reason there isn't one. */
export function flatGround(map: Volume, near: { x: number; y: number; z: number }, half: number, what: string): Ground | string {
  let best: Ground | null = null; let blocked = false
  for (let dx = -24; dx <= 24; dx += 8) for (let dz = -24; dz <= 24; dz += 8) {
    const [cx, cz] = [near.x + dx, near.z + dz]; const hs: number[] = []; let wet = 0; let bad = false
    for (let x = cx - half; x <= cx + half && !bad; x += 3) for (let z = cz - half; z <= cz + half; z += 3) { const g = groundAt(map as never, x, z, near.y); if (g === null) { bad = true; break } hs.push(g); if (map.isWater(x, g + 1, z)) wet++ }
    if (bad) continue
    hs.sort((a, b) => a - b); const y = hs[hs.length >> 1]!; const [low, high] = [hs[0]!, hs.at(-1)!]
    const cost = hs.reduce((s, h) => s + Math.abs(h - y), 0) / hs.length + (high - low) * 0.15 + wet / hs.length * 25 + Math.hypot(dx, dz) * 0.03
    if (best && cost >= best.cost) continue
    let built = false
    for (let x = cx - half; x <= cx + half && !built; x++) for (let z = cz - half; z <= cz + half && !built; z++) for (let h = low - 4; h <= Math.min(high + 30, map.min[1]! + map.size[1]! - 1); h++) if (!map.isNatural(x, h, z)) { built = true; break }
    if (built) { blocked = true; continue }
    best = { x: cx, z: cz, y, high, low, cost }
  }
  if (!best) return blocked ? "Someone has already built around there, and I don't want to flatten it. Try an emptier spot." : "I can't make out the ground there. Try another spot."
  return best.cost > 7 ? `It's too hilly or too wet there for a ${what}. Try somewhere flatter.` : best
}
