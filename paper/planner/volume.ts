import type { Phase } from '../../bedrock/src/fort.ts'
import { toBedrock, toJava, isNatural, isWaterState } from './translate.ts'

const UNKNOWN = 0xffff
const SIDES = [['north', 0, -1], ['east', 1, 0], ['south', 0, 1], ['west', -1, 0]] as const
const CONNECTS = /(_pane|_bars|_fence|_wall)$/
const NOT_SOLID = /^(air|water|lava|torch|ladder|\w*lantern|\w+_carpet|\w*_door|\w*_slab|\w*_stairs|\w*_leaves|\w*_sapling|snow|short_grass|tall_grass|fern|\w*_fence_gate|\w*_button|\w*_pressure_plate|\w*_trapdoor|dirt_path|farmland|bell|\w*_bed|chest|vine|dandelion|poppy|\w*chain|\w*_sign|rail|\w*_rail|lectern|cactus|bamboo|sugar_cane|pumpkin|melon|pink_petals|lily_pad|\w*azalea\w*|firefly_bush|potted_\w+|lightning_rod|flower_pot)$/

/** A box of the world, read from the server, that planners can look at and draw on. */
export class Volume {
  min: number[]; size: number[]; palette: string[]; cells: Uint16Array; phase: Uint8Array
  private before: Uint16Array; private bedrock: string[]; private wet: boolean[]; private wild: boolean[]; private ids = new Map<string, number>()
  constructor(min: number[], size: number[], palette: string[], cells: Uint16Array) {
    this.min = min; this.size = size; this.palette = [...palette]; this.cells = cells; this.before = cells.slice(); this.phase = new Uint8Array(cells.length)
    this.bedrock = palette.map(toBedrock); this.wet = palette.map(isWaterState); this.wild = palette.map(isNatural); palette.forEach((s, i) => this.ids.set(s, i))
  }

  static read(buf: Buffer) {
    const n = buf.readUInt32BE(0); const h = JSON.parse(buf.subarray(4, 4 + n).toString()); const body = Buffer.from(buf.subarray(4 + n)); body.swap16()
    return new Volume(h.min, h.size, h.palette, new Uint16Array(body.buffer, body.byteOffset, body.length / 2).slice())
  }

  index(x: number, y: number, z: number) {
    const [a, b, c] = [x - this.min[0]!, y - this.min[1]!, z - this.min[2]!]; const [sx, sy, sz] = this.size as [number, number, number]
    return a < 0 || b < 0 || c < 0 || a >= sx || b >= sy || c >= sz ? -1 : (a * sz + c) * sy + b
  }
  // What planners ask, always about the world as it was before drawing.
  private was(x: number, y: number, z: number) { const i = this.index(x, y, z); return i < 0 ? UNKNOWN : this.before[i]! }
  known(x: number, y: number, z: number) { return this.was(x, y, z) !== UNKNOWN }
  name(x: number, y: number, z: number) { return this.bedrock[this.was(x, y, z)] ?? 'unknown' }
  isWater(x: number, y: number, z: number) { return this.wet[this.was(x, y, z)] ?? false }
  isNatural(x: number, y: number, z: number) { return this.wild[this.was(x, y, z)] ?? true }

  /** Solid ground that stays put: not air, liquid, sand or plants. */
  isFirm(x: number, y: number, z: number) { const n = this.name(x, y, z); return this.isNatural(x, y, z) && /(stone|granite|diorite|andesite|tuff|calcite|deepslate|dirt|clay|basalt|_ore|_block|obsidian|bedrock|terracotta|unknown)$/.test(n) && !/slab|stairs|dripstone$|pointed/.test(n) }

  private id(state: string) { let i = this.ids.get(state); if (i === undefined) { i = this.palette.push(state) - 1; this.ids.set(state, i) } return i }
  private put(x: number, y: number, z: number, id: number, phase: number) {
    if (y < this.min[1]!) return // footings can stop at the bottom of the map: it's solid ground down there, or too deep to see
    const i = this.index(x, y, z); if (i < 0) throw new Error(`the plan reaches outside the mapped area at ${x} ${y} ${z}`)
    this.cells[i] = id; this.phase[i] = phase
  }

  /** Draws a plan. Returns the creatures it wants. */
  draw(phases: Phase[]) {
    const creatures: { type: string; x: number; y: number; z: number }[] = []
    phases.forEach(({ orders }, n) => {
      for (const { text } of orders) {
        const summon = text.match(/^\/summon (\w+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+)$/)
        if (summon) { creatures.push({ type: summon[1]!.replace('villager_v2', 'villager'), x: +summon[2]! + 0.5, y: +summon[3]!, z: +summon[4]! + 0.5 }); continue }
        const m = text.match(/^\/setblock (-?\d+) (-?\d+) (-?\d+) (.+)$/); const f = text.match(/^\/fill (-?\d+) (-?\d+) (-?\d+) (-?\d+) (-?\d+) (-?\d+) (.+?)( hollow)?$/)
        if (!m && !f) throw new Error(`I don't know how to do: ${text}`)
        const p = (m ?? f)!; const [x0, y0, z0] = p.slice(1, 4).map(Number) as [number, number, number]; const [x1, y1, z1] = m ? [x0, y0, z0] : f!.slice(4, 7).map(Number) as [number, number, number]
        const id = this.id('minecraft:' + toJava(m ? m[4]! : f![7]!)); const air = this.id('minecraft:air')
        for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) {
          const shell = x === x0 || x === x1 || y === y0 || y === y1 || z === z0 || z === z1
          this.put(x, y, z, f?.[8] && !shell ? air : id, n + 1)
        }
      }
    })
    this.connect()
    return creatures
  }

  private bare(x: number, y: number, z: number) { const i = this.index(x, y, z); return i < 0 ? 'air' : (this.palette[this.cells[i]!] ?? 'air').replace(/^minecraft:/, '').replace(/\[.*/, '') }

  /** Java writes a fence's or pane's joins into the block itself, so work them out from the finished picture. */
  private connect() {
    const todo: [number, string][] = []; const [sx, sy, sz] = this.size as [number, number, number]
    const solid = (n: string) => !NOT_SOLID.test(n) && !CONNECTS.test(n)
    for (let a = 0; a < sx; a++) for (let c = 0; c < sz; c++) for (let b = 0; b < sy; b++) {
      const i = (a * sz + c) * sy + b; if (!this.phase[i]) continue
      const state = this.palette[this.cells[i]!]!; const name = state.replace(/^minecraft:/, '').replace(/\[.*/, ''); const kind = name.match(CONNECTS)?.[1]; if (!kind) continue
      const [x, y, z] = [a + this.min[0]!, b + this.min[1]!, c + this.min[2]!]
      const joins = SIDES.map(([, dx, dz]) => {
        const n = this.bare(x + dx, y, z + dz)
        if (solid(n)) return true
        if (kind === '_fence') return /_fence$/.test(n) || /_fence_gate$/.test(n)
        return /(_pane|_bars|_wall)$/.test(n) || (kind === '_wall' && /_fence_gate$/.test(n))
      })
      if (kind !== '_wall') { todo.push([i, `minecraft:${name}[${SIDES.map(([s], k) => `${s}=${joins[k]}`).join(',')}]`]); continue }
      const above = this.bare(x, y + 1, z); const [n, e, s, w] = joins; const straight = (n && s && !e && !w) || (e && w && !n && !s)
      const tall = solid(above); const up = !straight || (above !== 'air' && !tall)
      todo.push([i, `minecraft:${name}[${SIDES.map(([d], k) => `${d}=${joins[k] ? (tall ? 'tall' : 'low') : 'none'}`).join(',')},up=${up}]`])
    }
    for (const [i, s] of todo) this.cells[i] = this.id(s)
  }

  /** Every drawn block that isn't already so, a phase at a time: clearing from the top down, building from the bottom up. */
  changes(phaseCount: number) {
    const [sx, sy, sz] = this.size as [number, number, number]; const lists: number[][] = Array.from({ length: phaseCount }, () => [])
    for (let i = 0; i < this.cells.length; i++) if (this.phase[i] && (this.cells[i] !== this.before[i])) lists[this.phase[i]! - 1]!.push(i)
    const y = (i: number) => i % sy; const chunk = (i: number) => (Math.floor(i / sy / sz) >> 4) * 4096 + ((Math.floor(i / sy) % sz) >> 4)
    const out = lists.map((l, n) => l.sort((p, q) => (n === 0 && phaseCount > 1 ? chunk(p) - chunk(q) || y(q) - y(p) : chunk(p) - chunk(q) || y(p) - y(q)) || p - q))
    return out.map(l => l.map(i => ({ x: Math.floor(i / sy / sz) + this.min[0]!, y: y(i) + this.min[1]!, z: Math.floor(i / sy) % sz + this.min[2]!, id: this.cells[i]! })))
  }
  /** The drawn area in squares, each only as tall as it needs to be, so that undo saves no more than it must. */
  drawnTiles(side = 48) {
    const [sx, sy, sz] = this.size as [number, number, number]; const out: { min: number[]; max: number[] }[] = []
    for (let a = 0; a < sx; a += side) for (let c = 0; c < sz; c += side) { let [lo, hi] = [Infinity, -Infinity]; for (let x = a; x < Math.min(sx, a + side); x++) for (let z = c; z < Math.min(sz, c + side); z++) { const o = (x * sz + z) * sy; for (let y = 0; y < sy; y++) if (this.phase[o + y]) { lo = Math.min(lo, y); hi = Math.max(hi, y) } } if (hi >= lo) out.push({ min: [a + this.min[0]!, Math.max(0, lo - 1) + this.min[1]!, c + this.min[2]!], max: [Math.min(sx, a + side) - 1 + this.min[0]!, Math.min(sy - 1, hi + 1) + this.min[1]!, Math.min(sz, c + side) - 1 + this.min[2]!] }) }
    return out
  }
  drawnBox() {
    const [, sy, sz] = this.size as [number, number, number]; const lo = [Infinity, Infinity, Infinity]; const hi = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < this.phase.length; i++) if (this.phase[i]) { const p = [Math.floor(i / sy / sz), i % sy, Math.floor(i / sy) % sz]; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, p[k]!); hi[k] = Math.max(hi[k]!, p[k]!) } }
    return { min: lo.map((v, k) => v + this.min[k]!), max: hi.map((v, k) => v + this.min[k]!) }
  }
}
