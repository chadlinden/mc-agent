import type { BlockMap } from './blocks.ts'
import type { Body, Move } from './body.ts'
import { Pathfinder, spot, type Path } from './pathfinder.ts'
import { dist, flat, type Vec } from './vec.ts'

/** Turns "go there" into steps: plans a route, walks it, and plans again when the world or the goal moves. */
export class Navigator {
  finder: Pathfinder
  path: Path | null = null
  blocked = false // no way there on foot
  slowest = 0
  private body: Body
  private map: BlockMap
  private goal: Vec | null = null
  private mode = ''
  private age = 0
  private changes = -1
  private progress = { best: Infinity, ticks: 0 }
  private avoid = new Set<number>()

  constructor(body: Body, map: BlockMap) { this.body = body; this.map = map; this.finder = new Pathfinder(map) }

  forget() { this.path = null; this.goal = null; this.avoid.clear(); this.blocked = false }

  /** Null means we have no map here, or are already as close as the ground allows. */
  to(goal: Vec, reach: number, sprint: boolean): Move | null { return this.go('to', goal, sprint, () => this.finder.to(this.body.pos, goal, reach, this.avoid)) }
  away(danger: Vec): Move | null { return this.go('away', danger, true, () => this.finder.away(this.body.pos, danger)) }

  private go(mode: string, goal: Vec, sprint: boolean, plan: () => Path | null): Move | null {
    const { body, map } = this
    if (!map.knownAt(body.pos)) return null
    this.age++
    const moved = !this.goal || dist(goal, this.goal) > (mode === 'away' ? 1 : 1.5)
    const stale = this.mode !== mode || !this.path || moved || !this.path.points.length || (this.changes !== map.changes && this.age > 20) || this.age > 60
    if (stale && (this.age >= 8 || this.mode !== mode) && (body.onGround || map.inWater(body.pos))) {
      const t = performance.now()
      this.path = plan()
      this.slowest = Math.max(this.slowest, performance.now() - t)
      this.goal = { ...goal }; this.mode = mode; this.age = 0; this.changes = map.changes
      this.blocked = !!this.path && !this.path.complete
      this.progress = { best: Infinity, ticks: 0 }
    }
    if (!this.path) return null
    const { points } = this.path
    while (points.length && flat(points[0]!, body.pos) < 0.35 && Math.abs(points[0]!.y - body.pos.y) < 0.7) { points.shift(); this.progress = { best: Infinity, ticks: 0 } }
    if (!points.length) return body.idle(goal)

    let next = points[0]!; let run = 0
    if (body.onGround) for (let i = Math.min(points.length - 1, 8); i > 0; i--) if (this.finder.clear(body.pos, points[i]!)) { points.splice(0, i); next = points[0]!; run = i; break }

    const d = flat(next, body.pos)
    if (d < this.progress.best - 0.03) this.progress = { best: d, ticks: 0 }
    else if (++this.progress.ticks > 25) { // something the map didn't show, like another player: route around this spot
      this.avoid.add(spot(Math.floor(next.x), Math.floor(next.y + 0.01), Math.floor(next.z)))
      if (this.avoid.size > 40) this.avoid.clear()
      this.path = null; this.age = 100
      return body.idle(goal)
    }
    body.face({ x: next.x, y: next.y, z: next.z })
    const swim = map.inWater(body.pos) && next.y > body.pos.y - 0.4
    const hop = next.y - body.pos.y > 0.6 && d < 1.5
    return { yaw: body.yaw, forward: 1, jump: swim || hop, sprint: sprint && run >= 3 }
  }
}
