import type { BlockMap } from './blocks.ts'
import type { Vec } from './vec.ts'

// Things villages have and wilderness doesn't. Not paths: those can wander off for a hundred blocks.
const VILLAGE = /^(bell|bed|composter|barrel|lectern|loom|smoker|blast_furnace|cartography_table|fletching_table|smithing_table|stonecutter_block|grindstone|brewing_stand|hay_block|farmland|bookshelf|glass_pane|(\w+_)?door|(white|yellow|orange|red|green|blue|brown|black|gray|light_blue|cyan)_terracotta|(oak|spruce|acacia|jungle|birch|dark_oak)_(stairs|fence|fence_gate)|cobblestone_wall|stone_stairs|smooth_sandstone_stairs|sandstone_stairs)$/
// What counts as ground, as opposed to trees, plants, water and buildings.
const GROUND = /^(grass_block|dirt|coarse_dirt|podzol|mycelium|dirt_with_roots|mud|grass_path|farmland|stone|granite|diorite|andesite|tuff|calcite|gravel|sand|red_sand|sandstone|red_sandstone|clay|snow|ice|packed_ice|blue_ice|moss_block|deepslate|(\w+_)?terracotta|hardened_clay|(\w+_)?ore|bedrock)$/

export const isVillageBlock = (name: string) => VILLAGE.test(name)

export interface Village { minX: number; maxX: number; minZ: number; maxZ: number; blocks: number; center: Vec }

/** The height of the natural ground: the y of the top ground block, or null if the map doesn't reach. */
export function groundAt(map: BlockMap, x: number, z: number, from: number): number | null {
  let seen = false
  for (let y = from + 45; y > from - 45; y--) {
    if (!map.known(x, y, z)) continue
    seen = true
    if (GROUND.test(map.name(x, y, z))) return y
  }
  return seen ? null : null
}

/** Finds the village around `near`: the cluster of village blocks reached without a gap of more than `gap` blocks. */
export function findVillage(map: BlockMap, near: Vec, reach: number, gap = 14): Village | null {
  const CELL = 4
  const cells = new Map<string, { cx: number; cz: number; n: number }>()
  const [ox, oy, oz] = [Math.floor(near.x), Math.floor(near.y), Math.floor(near.z)]
  for (let x = ox - reach; x <= ox + reach; x++) for (let z = oz - reach; z <= oz + reach; z++) for (let y = oy - 20; y <= oy + 25; y++) {
    if (!map.known(x, y, z)) { y |= 15; continue }
    if (!VILLAGE.test(map.name(x, y, z))) continue
    const [cx, cz] = [Math.floor(x / CELL), Math.floor(z / CELL)]
    const k = `${cx},${cz}`; const c = cells.get(k) ?? { cx, cz, n: 0 }
    c.n++; cells.set(k, c)
  }
  for (const [k, c] of cells) if (c.n < 2) cells.delete(k)
  if (!cells.size) return null
  const step = Math.ceil(gap / CELL)
  const left = new Set(cells.values())
  let best: { cx: number; cz: number; n: number }[] = []
  while (left.size) {
    const first = left.values().next().value!; left.delete(first)
    const group = [first]
    for (let i = 0; i < group.length; i++) for (const o of left) if (Math.abs(o.cx - group[i]!.cx) <= step && Math.abs(o.cz - group[i]!.cz) <= step) { left.delete(o); group.push(o) }
    const total = (g: typeof group) => g.reduce((s, c) => s + c.n, 0)
    if (total(group) > total(best)) best = group
  }
  const xs = best.map(c => c.cx * CELL); const zs = best.map(c => c.cz * CELL)
  const v = { minX: Math.min(...xs), maxX: Math.max(...xs) + CELL - 1, minZ: Math.min(...zs), maxZ: Math.max(...zs) + CELL - 1 }
  return { ...v, blocks: best.reduce((s, c) => s + c.n, 0), center: { x: Math.round((v.minX + v.maxX) / 2), y: oy, z: Math.round((v.minZ + v.maxZ) / 2) } }
}

/** A rough picture of the area for the log: # village block, ~ water, 0-9/a-z ground height above the lowest point. */
export function sketch(map: BlockMap, v: Village, margin: number, step = 3): string[] {
  const rows: string[] = []; const hs: (number | null)[][] = []
  for (let z = v.minZ - margin; z <= v.maxZ + margin; z += step) { const r = []; for (let x = v.minX - margin; x <= v.maxX + margin; x += step) r.push(groundAt(map, x, z, v.center.y)); hs.push(r) }
  const low = Math.min(...hs.flat().filter(h => h !== null) as number[])
  hs.forEach((r, i) => rows.push(r.map((h, j) => {
    const [x, z] = [v.minX - margin + j * step, v.minZ - margin + i * step]
    if (h === null) return '?'
    if (map.isWater(x, h + 1, z)) return '~'
    for (let y = h; y < h + 4; y++) if (VILLAGE.test(map.name(x, y, z)) || map.name(x, y, z) === 'grass_path') return '#'
    return Math.min(35, h - low).toString(36)
  }).join('')))
  return [`lowest ground y=${low}`, ...rows]
}
