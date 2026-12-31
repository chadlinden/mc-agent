import type { BlockMap } from './blocks.ts'
import type { Order, Phase } from './fort.ts'

/** What a list of fill and setblock commands should leave behind: "x,y,z" -> the block as written in the command. */
export function expected(phases: Phase[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const p of phases) for (const { text } of p.orders) {
    const set = text.match(/^\/setblock (-?\d+) (-?\d+) (-?\d+) (.+)$/)
    if (set) { out.set(`${set[1]},${set[2]},${set[3]}`, set[4]!); continue }
    const fill = text.match(/^\/fill (-?\d+) (-?\d+) (-?\d+) (-?\d+) (-?\d+) (-?\d+) (.+?)( hollow)?$/)
    if (!fill) continue
    const [x0, y0, z0, x1, y1, z1] = fill.slice(1, 7).map(Number) as [number, number, number, number, number, number]
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
      const shell = x === x0 || x === x1 || y === y0 || y === y1 || z === z0 || z === z1
      out.set(`${x},${y},${z}`, fill[8] && !shell ? 'air' : fill[7]!)
    }
  }
  return out
}

/** Every block that isn't what it should be, with a summary of the kinds of mistake. */
export function compare(map: BlockMap, want: Map<string, string>): { checked: number; unseen: number; wrong: Order[]; summary: Record<string, number> } {
  const wrong: Order[] = []; const summary: Record<string, number> = {}; let checked = 0; let unseen = 0
  for (const [k, block] of want) {
    const [x, y, z] = k.split(',').map(Number) as [number, number, number]
    if (!map.known(x, y, z)) { unseen++; continue }
    checked++
    const name = block.split(' ')[0]!; const real = map.name(x, y, z)
    if (real === name || (name === 'water' && map.isWater(x, y, z))) continue
    summary[`${name} -> ${real}`] = (summary[`${name} -> ${real}`] ?? 0) + 1
    wrong.push({ text: `/setblock ${x} ${y} ${z} ${block}`, at: { x: Math.floor(x / 16) * 16 + 8, y: y + 14, z: Math.floor(z / 16) * 16 + 8 } })
  }
  // floors before walls before things that hang on them, a chunk at a time
  wrong.sort((a, b) => a.at.x - b.at.x || a.at.z - b.at.z || a.at.y - b.at.y)
  return { checked, unseen, wrong, summary }
}
