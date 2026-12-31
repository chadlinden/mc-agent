import type { BlockMap } from './blocks.ts'
import type { Vec } from './vec.ts'

export interface Path { points: Vec[]; complete: boolean }
interface Node { x: number; y: number; z: number; h: number; g: number; f: number; from: Node | null; done: boolean }

const JUMP = 1.25
const STEP = 0.6
const MAX_NODES = 4000
export const spot = (x: number, y: number, z: number) => ((x + 1048576) * 2097152 + (z + 1048576)) * 512 + (y + 64)
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const

/** Plans walks over the block map: steps, jumps, safe drops and swimming, keeping clear of lava and the like. */
export class Pathfinder {
  private map: BlockMap
  private cache = new Map<number, number | null>() // standing heights, good for one search
  constructor(map: BlockMap) { this.map = map }

  /** Can a body part pass through this block? */
  private open(x: number, y: number, z: number) { return this.map.known(x, y, z) && !this.map.boxes(x, y, z).length && !this.map.isDanger(x, y, z) }

  /** The height we'd stand at with our feet in this block, or null if we can't be here. */
  stand(x: number, y: number, z: number): number | null {
    const k = spot(x, y, z)
    let h = this.cache.get(k)
    if (h === undefined) this.cache.set(k, h = this.measure(x, y, z))
    return h
  }

  private measure(x: number, y: number, z: number): number | null {
    const { map } = this
    if (!map.known(x, y, z) || !map.known(x, y - 1, z) || map.isDanger(x, y, z) || !this.open(x, y + 1, z)) return null
    const boxes = map.boxes(x, y, z)
    if (boxes.length) {
      const top = Math.max(...boxes.map(b => b[4]))
      if (top >= 1 || (top > 0.2 && !this.open(x, y + 2, z))) return null
      return y + top
    }
    if (map.isWater(x, y, z)) return y
    if (map.isDanger(x, y - 1, z)) return null
    const under = map.boxes(x, y - 1, z)
    return under.length && Math.abs(Math.max(...under.map(b => b[4])) - 1) < 0.001 ? y : null
  }

  private *steps(n: Node): Generator<[number, number, number, number, number]> {
    const { map } = this
    const swimming = map.isWater(n.x, n.y, n.z)
    if (swimming) {
      for (const dy of [1, -1]) { const h = this.stand(n.x, n.y + dy, n.z); if (h !== null && map.isWater(n.x, n.y + dy, n.z)) yield [n.x, n.y + dy, n.z, h, 1.5] }
    }
    for (const [dx, dz] of DIRS) {
      const x = n.x + dx; const z = n.z + dz
      const diagonal = dx !== 0 && dz !== 0
      // Cutting a corner needs both sides clear, or we'd snag on it.
      if (diagonal && !(this.open(n.x, n.y, z) && this.open(n.x, n.y + 1, z) && this.open(x, n.y, n.z) && this.open(x, n.y + 1, n.z))) continue
      const base = diagonal ? 1.414 : 1
      const up = this.stand(x, n.y + 1, z)
      if (up !== null && up - n.h <= JUMP) {
        const jump = up - n.h > STEP
        if (!jump || (!diagonal && this.open(n.x, n.y + 2, n.z))) { yield [x, n.y + 1, z, up, base + (jump ? 0.8 : 0.1)]; continue }
      }
      const level = this.stand(x, n.y, z)
      if (level !== null && level - n.h <= STEP) { yield [x, n.y, z, level, base + (map.isWater(x, n.y, z) ? 1.5 : 0)]; continue }
      if (!this.open(x, n.y, z) || !this.open(x, n.y + 1, z)) continue
      for (let down = 1; down <= 10; down++) {
        const h = this.stand(x, n.y - down, z)
        if (h !== null) {
          if (n.h - h <= 3.2 || map.isWater(x, n.y - down, z)) yield [x, n.y - down, z, h, base + down * 0.4]
          break
        }
        if (!this.open(x, n.y - down, z)) break
      }
    }
  }

  private nearDanger(x: number, y: number, z: number) {
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 0; dy++) if (this.map.isDanger(x + dx, y + dy, z + dz)) return true
    return false
  }

  /** Where a route can begin: the block we stand in, or if we overhang or are wedged into something, any spot in reach. */
  private starts(p: Vec): Node[] {
    const [px, py, pz] = [Math.floor(p.x), Math.floor(p.y + 0.01), Math.floor(p.z)]
    const node = (x: number, y: number, z: number, h: number, g: number): Node => ({ x, y, z, h, g, f: 0, from: null, done: false })
    const own = this.stand(px, py, pz)
    if (own !== null && Math.abs(own - p.y) < 1.3) return [node(px, py, pz, own, 0)]
    const out: Node[] = []
    for (let dy = 1; dy >= -2; dy--) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const h = this.stand(px + dx, py + dy, pz + dz)
      if (h === null) continue
      const d = Math.hypot(px + dx + 0.5 - p.x, pz + dz + 0.5 - p.z) + Math.abs(h - p.y) * 1.5
      if (d < 1.9) out.push(node(px + dx, py + dy, pz + dz, h, d * 3))
    }
    return out
  }

  private search(from: Vec, score: (n: Node) => number, reached: (n: Node) => boolean, limit: number, avoid?: Set<number>): Path | null {
    this.cache.clear()
    const starts = this.starts(from)
    if (!starts.length) return null
    const wedged = starts[0]!.g > 0
    const nodes = new Map<number, Node>(); const heap: Node[] = []
    const push = (n: Node) => {
      let i = heap.push(n) - 1
      while (i > 0) { const p = (i - 1) >> 1; if (heap[p]!.f <= n.f) break; heap[i] = heap[p]!; i = p }
      heap[i] = n
    }
    const pop = () => {
      const top = heap[0]!; const last = heap.pop()!
      if (heap.length) {
        let i = 0
        for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1]!.f < heap[c]!.f) c++; if (heap[c]!.f >= last.f) break; heap[i] = heap[c]!; i = c }
        heap[i] = last
      }
      return top
    }
    for (const s of starts) { s.f = s.g + score(s); nodes.set(spot(s.x, s.y, s.z), s); push(s) }
    let best = starts[0]!; let bestScore = Infinity; let seen = 0; let found: Node | null = null
    while (heap.length && seen < limit) {
      const n = pop()
      if (n.done) continue
      n.done = true; seen++
      if (reached(n)) { found = n; break }
      const s = score(n)
      if (s < bestScore) { best = n; bestScore = s }
      for (const [x, y, z, h, cost] of this.steps(n)) {
        const k = spot(x, y, z)
        const g = n.g + cost + (this.nearDanger(x, y, z) ? 6 : 0) + (avoid?.has(k) ? 20 : 0)
        const old = nodes.get(k)
        if (old && (old.done || old.g <= g)) continue
        const next: Node = { x, y, z, h, g, f: 0, from: n, done: false }
        next.f = g + score(next)
        if (old) old.done = true
        nodes.set(k, next); push(next)
      }
    }
    const points: Vec[] = []
    for (let n: Node | null = found ?? best; n && (n.from || wedged); n = n.from) points.unshift({ x: n.x + 0.5, y: n.h, z: n.z + 0.5 })
    return { points, complete: !!found }
  }

  to(from: Vec, goal: Vec, reach: number, avoid?: Set<number>): Path | null {
    const far = (n: Node) => Math.hypot(n.x + 0.5 - goal.x, n.z + 0.5 - goal.z)
    return this.search(from, n => far(n) + Math.abs(n.h - goal.y), n => far(n) <= reach && Math.abs(n.h - goal.y) < 1.6, MAX_NODES, avoid)
  }

  /** Where someone flying or jumping would land. */
  ground(p: Vec): Vec {
    this.cache.clear()
    const [x, z] = [Math.floor(p.x), Math.floor(p.z)]
    for (let y = Math.floor(p.y + 0.01); y > p.y - 50 && this.map.known(x, y - 1, z); y--) {
      const h = this.stand(x, y, z)
      if (h !== null) return { x: p.x, y: h, z: p.z }
      if (!this.open(x, y, z)) break
    }
    return p
  }

  /** The best nearby place to get away from something, that we can actually reach. */
  away(from: Vec, danger: Vec): Path | null {
    const gap = (n: Node) => Math.hypot(n.x + 0.5 - danger.x, n.z + 0.5 - danger.z)
    return this.search(from, n => Math.max(0, 12 - gap(n)) * 1.5, n => gap(n) >= 10, 700)
  }

  /** Is the straight line between two points at the same height all safe floor? Lets us walk naturally, not in zigzags. */
  clear(a: Vec, b: Vec): boolean {
    this.cache.clear()
    if (Math.abs(a.y - b.y) > 0.1) return false
    const len = Math.hypot(b.x - a.x, b.z - a.z); const n = Math.ceil(len / 0.3)
    const [px, pz] = [(b.z - a.z) / (len || 1) * 0.35, -(b.x - a.x) / (len || 1) * 0.35]
    for (let i = 0; i <= n; i++) for (const side of [-1, 1]) {
      const x = Math.floor(a.x + (b.x - a.x) * i / n + px * side); const z = Math.floor(a.z + (b.z - a.z) * i / n + pz * side)
      const h = this.stand(x, Math.floor(a.y + 0.01), z)
      if (h === null || Math.abs(h - a.y) > 0.1 || this.nearDanger(x, Math.floor(a.y + 0.01), z)) return false
    }
    return true
  }
}
