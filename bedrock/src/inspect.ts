import type { BlockMap } from './blocks.ts'
import { groundAt } from './village.ts'
import { Pathfinder, spot } from './pathfinder.ts'

export interface Box { minX: number; maxX: number; minZ: number; maxZ: number }
export interface Report { holes: string[]; waysIn: string[]; caves: number; gates: number; lights: number; dark: number; explored: number }

/** Checks a finished fort as an attacker would: gaps in the wall, and any way in on foot. */
export function inspect(map: BlockMap, box: Box, y: number): Report {
  const { minX, maxX, minZ, maxZ } = box
  const report: Report = { holes: [], waysIn: [], caves: 0, gates: 0, lights: 0, dark: 0, explored: 0 }
  const lit: [number, number][] = []
  for (let x = minX - 2; x <= maxX + 2; x++) for (let z = minZ - 2; z <= maxZ + 2; z++) for (let h = y - 25; h < y + 40; h++) {
    const n = map.name(x, h, z)
    if (n === 'fence_gate' && (x <= minX + 3 || x >= maxX - 3 || z <= minZ + 3 || z >= maxZ - 3)) report.gates++
    if (/^(torch|lantern)$/.test(n)) { report.lights++; lit.push([x, z]) }
  }
  const ring: [number, number][] = []
  for (let x = minX + 6; x <= maxX - 6; x++) ring.push([x, minZ + 1], [x, maxZ - 1])
  for (let z = minZ + 6; z <= maxZ - 6; z++) ring.push([minX + 1, z], [maxX - 1, z])
  for (const [x, z] of ring) {
    let tall = 0; for (let h = y - 25; h < y + 40; h++) if (map.name(x, h, z) === 'stone_bricks') tall++
    if (tall < 2) report.holes.push(`${x},${z}`)
  }
  for (let x = minX + 4; x <= maxX - 4; x += 2) for (let z = minZ + 4; z <= maxZ - 4; z += 2) if (!lit.some(([a, b]) => Math.abs(a - x) + Math.abs(b - z) <= 12)) report.dark++

  const finder: any = new Pathfinder(map)
  const seen = new Map<number, string>(); const queue: any[] = []
  for (const [x, z] of [[minX - 8, minZ - 8], [maxX + 8, minZ - 8], [maxX + 8, maxZ + 8], [minX - 8, maxZ + 8]] as const) for (let h = y + 30; h > y - 25; h--) {
    const top = finder.stand(x, h, z)
    if (top !== null) { queue.push({ x, y: h, z, h: top }); seen.set(spot(x, h, z), ''); break }
  }
  while (queue.length && seen.size < 60000) {
    const n = queue.shift()
    for (const [x, h, z, top] of finder.steps(n)) {
      const k = spot(x, h, z)
      if (seen.has(k) || x < minX - 12 || x > maxX + 12 || z < minZ - 12 || z > maxZ + 12) continue
      seen.set(k, '')
      if (x > minX + 3 && x < maxX - 3 && z > minZ + 3 && z < maxZ - 3) { if (h < (groundAt(map, x, z, y) ?? h) - 4) report.caves++; else if (report.waysIn.length < 6) report.waysIn.push(`${x},${h},${z} from ${n.x},${n.y},${n.z}`); continue }
      queue.push({ x, y: h, z, h: top })
    }
  }
  report.explored = seen.size
  return report
}
