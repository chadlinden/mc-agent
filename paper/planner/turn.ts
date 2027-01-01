const NAMES = ['north', 'east', 'south', 'west']
/** Where a point of a design goes when the design is turned. */
export const spin = (k: number, u: number, w: number): [number, number] => (k === 0 ? [u, w] : k === 1 ? [-w, u] : k === 2 ? [-u, -w] : [w, -u])
/** The same block, turned by k quarters: facings, log axes, rails, signs, and blocks that list their sides. */
export function turn(block: string, k: number): string {
  const m = block.match(/^([^[]+)\[(.*)\]$/); if (!m || !k) return block; const side = (s: string) => (NAMES.includes(s) ? NAMES[(NAMES.indexOf(s) + k) % 4]! : s)
  return `${m[1]}[${m[2]!.split(',').map(p => {
    const [key, v] = p.split('=') as [string, string]
    if (NAMES.includes(key)) return `${side(key)}=${v}`; if (key === 'facing') return `facing=${side(v)}`; if (key === 'axis') return `axis=${k % 2 ? { x: 'z', z: 'x' }[v] ?? v : v}`; if (key === 'rotation') return `rotation=${(Number(v) + 4 * k) % 16}`
    if (key === 'orientation') return `orientation=${v.split('_').map(side).join('_')}`; if (key !== 'shape' || !/north|south|east|west/.test(v)) return p
    const a = v.split('_').map(side); return `shape=${a[0] === 'ascending' ? a.join('_') : a.sort((p, q) => 'north south east west'.indexOf(p) - 'north south east west'.indexOf(q)).join('_')}`
  }).join(',')}]`
}
