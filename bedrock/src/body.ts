import type { BlockMap, Box } from './blocks.ts'
import { dist, flat, type Vec } from './vec.ts'

export interface Move { yaw: number; forward: number; jump: boolean; sprint: boolean }

const SKIN = 1e-4         // touching a block is not being inside it; positions arrive as 32-bit floats
const STOP_AT = 3        // how close to stand to a friend
const CRUMB_GAP = 0.8    // distance between footprints
const STEP_UP = 0.6      // anything higher needs a jump

/**
 * The bot's legs. The host runs the real physics and sends corrections; with a block map this predicts the same
 * collisions, so corrections stay rare. Routes come from the navigator. Where there is no map, it falls back to
 * walking where its friend walked, since every spot they stood is known to be reachable.
 */
export class Body {
  pos: Vec = { x: 0, y: 0, z: 0 }
  vel: Vec = { x: 0, y: 0, z: 0 }
  yaw = 0
  pitch = 0
  onGround = true
  floating = 0 // ticks of slow falling left
  trail: Vec[] = []
  map: BlockMap | null = null
  private floor = 0
  private best = Infinity
  private stuckTicks = 0
  private lastGoal: Vec | null = null
  private detour = { ticks: 0, side: 1, tries: 0 }

  place(pos: Vec, vel: Vec = { x: 0, y: 0, z: 0 }, onGround = true) {
    this.pos = { ...pos }; this.vel = { ...vel }; this.onGround = onGround
    if (onGround) this.floor = pos.y
    else this.floor = Math.min(this.floor, pos.y)
  }

  resetTrail() { this.trail = []; this.best = Infinity; this.stuckTicks = 0 }

  footprint(p: Vec) {
    const last = this.trail.at(-1)
    if (last && dist(last, p) > 12) this.trail = [] // they teleported; the old path leads nowhere
    if (!last || dist(last, p) >= CRUMB_GAP) this.trail.push({ ...p })
    if (this.trail.length > 600) this.trail.shift()
  }

  follow(target: Vec): Move {
    // Skip ahead to the newest footprint we are already standing on.
    for (let i = this.trail.length - 1; i >= 0; i--) {
      if (flat(this.trail[i]!, this.pos) < 0.9 && Math.abs(this.trail[i]!.y - this.pos.y) < 1.3) { this.trail.splice(0, i + 1); this.best = Infinity; break }
    }
    if (dist(this.pos, target) <= STOP_AT) return this.idle(target)
    const next = this.trail[0] ?? target
    return this.walkTo(next, dist(this.pos, target) > 6, () => this.trail.shift())
  }

  /** Walk straight at a point. Jumps for steps, and when something is in the way. */
  walkTo(goal: Vec, sprint = false, giveUp?: () => void): Move {
    if (!this.lastGoal || dist(goal, this.lastGoal) > 2) { this.best = Infinity; this.stuckTicks = 0 }
    this.lastGoal = { ...goal }
    const d = flat(this.pos, goal)
    if (d < this.best - 0.05) { this.best = d; this.stuckTicks = 0 } else this.stuckTicks++
    // Blocked and jumping didn't help: go round it, trying the other side and a longer way each time.
    if (this.stuckTicks > 30 && this.detour.ticks <= 0) {
      this.detour = { ticks: Math.min(20 + this.detour.tries * 12, 80), side: -this.detour.side, tries: this.detour.tries + 1 }
      this.stuckTicks = 0; this.best = Infinity
      if (this.detour.tries % 3 === 0) giveUp?.()
    }
    this.face(goal)
    if (this.detour.ticks > 0) {
      this.detour.ticks--
      this.best = Infinity; this.stuckTicks = 0
      this.yaw += this.detour.side * 80
      return { yaw: this.yaw, forward: 1, jump: this.detour.ticks % 12 < 3, sprint: false }
    }
    const stepUp = goal.y - this.pos.y > STEP_UP && d < 1.6
    return { yaw: this.yaw, forward: 1, jump: stepUp || this.stuckTicks > 12, sprint: sprint && this.stuckTicks < 12 }
  }

  awayFrom(danger: Vec): Move {
    const goal = { x: 2 * this.pos.x - danger.x, y: this.pos.y, z: 2 * this.pos.z - danger.z }
    this.face(goal)
    return { yaw: this.yaw, forward: 1, jump: false, sprint: true }
  }

  idle(lookAt?: Vec): Move {
    if (lookAt) this.face(lookAt)
    this.best = Infinity; this.stuckTicks = 0; this.detour.ticks = 0; this.detour.tries = 0
    return { yaw: this.yaw, forward: 0, jump: false, sprint: false }
  }

  face(p: Vec) {
    const dx = p.x - this.pos.x; const dz = p.z - this.pos.z
    if (Math.hypot(dx, dz) > 0.05) this.yaw = Math.atan2(-dx, dz) * 180 / Math.PI
    this.pitch = Math.max(-60, Math.min(60, -Math.atan2(p.y - this.pos.y, Math.max(0.5, Math.hypot(dx, dz))) * 180 / Math.PI))
  }

  private solids(x: number, y: number, z: number, w = 0.3, h = 1.8): number[][] {
    const out: number[][] = []
    for (let bx = Math.floor(x - w); bx <= Math.floor(x + w); bx++) for (let bz = Math.floor(z - w); bz <= Math.floor(z + w); bz++) for (let by = Math.floor(y) - 1; by <= Math.floor(y + h); by++) {
      for (const b of this.map!.boxes(bx, by, bz) as Box[]) {
        const c = [bx + b[0], by + b[1], bz + b[2], bx + b[3], by + b[4], bz + b[5]]
        if (c[0]! < x + w - SKIN && c[3]! > x - w + SKIN && c[2]! < z + w - SKIN && c[5]! > z - w + SKIN && c[1]! < y + h - SKIN && c[4]! > y + SKIN) out.push(c)
      }
    }
    return out
  }

  /** Part of us is inside a block: slip to a free spot, preferring the way we want to go. True while still wedged. */
  private squeezeOut(yaw: number): boolean {
    const { pos } = this
    if (!this.solids(pos.x, pos.y, pos.z).length) return false
    const [wx, wz] = [-Math.sin(yaw * Math.PI / 180), Math.cos(yaw * Math.PI / 180)]
    let best: [number, number] | null = null; let bestScore = Infinity
    for (let a = 0; a < 16; a++) for (let r = 0.05; r <= 1.4; r += 0.05) {
      const dx = Math.cos(a * Math.PI / 8); const dz = Math.sin(a * Math.PI / 8)
      if (this.solids(pos.x + dx * r, pos.y, pos.z + dz * r).length) continue
      const score = r - (dx * wx + dz * wz) * 0.7
      if (score < bestScore) { bestScore = score; best = [dx * Math.min(r, 0.12), dz * Math.min(r, 0.12)] }
      break
    }
    if (best) { pos.x += best[0]; pos.z += best[1] }
    return true
  }

  /** The same tick, colliding with the real blocks around us. */
  private stepOnMap(m: Move): Vec {
    const { pos, vel } = this; const before = { ...pos }
    if (this.floating > 0) this.floating--
    const wet = this.map!.inWater(pos); const grounded = this.onGround; const rad = m.yaw * Math.PI / 180
    if (m.jump && wet) vel.y += 0.04
    else if (m.jump && grounded) { vel.y = 0.42; if (m.sprint) { vel.x -= Math.sin(rad) * 0.2; vel.z += Math.cos(rad) * 0.2 } }
    const accel = (wet ? 0.02 : grounded ? 0.098 : 0.0196) * (m.sprint ? 1.3 : 1) * m.forward
    vel.x -= Math.sin(rad) * accel; vel.z += Math.cos(rad) * accel

    if (this.squeezeOut(m.yaw)) { vel.x = 0; vel.z = 0; return { x: pos.x - before.x, y: 0, z: pos.z - before.z } }
    if (grounded && vel.y === 0) vel.y = -0.0784 // gravity is what tells us the floor is there
    let dy = vel.y
    for (const c of this.solids(pos.x, pos.y + Math.min(dy, 0), pos.z, 0.3, 1.8 + Math.abs(dy))) {
      if (dy < 0 && c[4]! <= pos.y + SKIN) dy = Math.max(dy, c[4]! - pos.y)
      if (dy > 0 && c[1]! >= pos.y + 1.8 - SKIN) dy = Math.min(dy, c[1]! - pos.y - 1.8)
    }
    const landed = vel.y < 0 && dy !== vel.y
    pos.y += dy
    if (dy !== vel.y) vel.y = 0
    for (const axis of ['x', 'z'] as const) {
      const v = vel[axis]
      if (!v) continue
      const to = { ...pos, [axis]: pos[axis] + v }
      const hit = this.solids(to.x, to.y, to.z)
      if (!hit.length) { pos[axis] = to[axis]; continue }
      const top = Math.max(...hit.map(c => c[4]!))
      if ((landed || grounded) && top - pos.y <= 0.5625 && !this.solids(to.x, top, to.z).length) { pos[axis] = to[axis]; pos.y = top; continue }
      // Slide right up to whatever is in the way and stop there.
      const [lo, hi] = axis === 'x' ? [0, 3] : [2, 5]
      const edge = v > 0 ? Math.min(...hit.map(c => c[lo]!)) - 0.3 : Math.max(...hit.map(c => c[hi]!)) + 0.3
      if ((edge - pos[axis]) * v > 0) pos[axis] = edge
      vel[axis] = 0
    }
    this.onGround = landed
    if (landed) this.floor = pos.y
    if (wet) { vel.x *= 0.8; vel.z *= 0.8; vel.y = vel.y * 0.8 - 0.02 } else { vel.y = (vel.y - (this.floating > 0 && vel.y <= 0 ? 0.01 : 0.08)) * 0.98; const f = grounded ? 0.546 : 0.91; vel.x *= f; vel.z *= f }
    return { x: pos.x - before.x, y: pos.y - before.y, z: pos.z - before.z }
  }

  /** One 50 ms tick of vanilla player physics. Returns how far we moved. */
  step(m: Move): Vec {
    if (this.map?.knownAt(this.pos)) return this.stepOnMap(m)
    const before = { ...this.pos }
    const rad = m.yaw * Math.PI / 180
    const grounded = this.onGround
    if (m.jump && grounded) {
      this.vel.y = 0.42
      if (m.sprint) { this.vel.x -= Math.sin(rad) * 0.2; this.vel.z += Math.cos(rad) * 0.2 }
      this.onGround = false
    }
    const accel = (grounded ? 0.098 : 0.0196) * (m.sprint ? 1.3 : 1) * m.forward
    this.vel.x -= Math.sin(rad) * accel
    this.vel.z += Math.cos(rad) * accel
    this.pos.x += this.vel.x; this.pos.y += this.vel.y; this.pos.z += this.vel.z

    // Best guess at the ground: the footprint under us, else wherever the host last said we stood.
    const under = this.trail.find(p => flat(p, this.pos) < 0.7)
    if (under && under.y - this.pos.y < STEP_UP) this.floor = under.y
    if (this.pos.y <= this.floor && this.vel.y <= 0) { this.pos.y = this.floor; this.vel.y = 0; this.onGround = true } else {
      this.onGround = false
      this.vel.y = (this.vel.y - 0.08) * 0.98
    }
    const friction = grounded ? 0.546 : 0.91
    this.vel.x *= friction; this.vel.z *= friction
    return { x: this.pos.x - before.x, y: this.pos.y - before.y, z: this.pos.z - before.z }
  }
}
