import { createRequire } from 'node:module'
import type { Vec } from './vec.ts'

const require = createRequire(import.meta.url)
export type Box = readonly [number, number, number, number, number, number]

const DANGER = /^(lava|flowing_lava|fire|soul_fire|cactus|magma|sweet_berry_bush|wither_rose|powder_snow|campfire|soul_campfire|web|portal|end_portal)$/
const UNKNOWN = 65535

/** Block data for one game version: what every block state is called, its shape, and its id on the wire. */
export class BlockTypes {
  names: string[] = []
  boxes: Box[][] = []
  water: boolean[] = []
  danger: boolean[] = []
  private byHash = new Map<number, number>()
  air = 0

  constructor(version: string) {
    const data = require('minecraft-data')('bedrock_' + version)
    const { blocks, shapes } = data.blockCollisionShapes
    const count = new Map<string, number>()
    data.blockStates.forEach((state: any, i: number) => {
      const nth = count.get(state.name) ?? 0
      count.set(state.name, nth + 1)
      const shape = blocks[state.name]
      const open = state.states.open_bit?.value === 1 && /door$/.test(state.name) && !/trapdoor$/.test(state.name)
      this.names.push(state.name)
      this.boxes.push(open || shape === undefined ? [] : shapes[Array.isArray(shape) ? shape[nth] ?? shape[0] : shape] ?? [])
      this.water.push(/^(flowing_)?water$|^bubble_column$|^seagrass$|^kelp$/.test(state.name))
      this.danger.push(DANGER.test(state.name))
      this.byHash.set(stateHash(state), i)
      if (state.name === 'air') this.air = i
    })
  }

  fromHash(hash: number) { return this.byHash.get(hash >>> 0) ?? UNKNOWN }
  hashOf(name: string) {
    const i = this.names.indexOf(name)
    for (const [hash, index] of this.byHash) if (index === i) return hash | 0
    throw new Error(`no block ${name}`)
  }
}

/** Bedrock's block id: FNV-1a over the state written as little-endian NBT, properties in key order. */
export function stateHash(state: { name: string; states: Record<string, { type: string; value: any }> }) {
  const parts: Buffer[] = [Buffer.from([10, 0, 0])]
  const text = (s: string) => { const b = Buffer.from(s); const n = Buffer.alloc(2); n.writeUInt16LE(b.length); return Buffer.concat([n, b]) }
  parts.push(Buffer.from([8]), text('name'), text('minecraft:' + state.name.replace('minecraft:', '')), Buffer.from([10]), text('states'))
  for (const key of Object.keys(state.states).sort((a, b) => (a < b ? -1 : 1))) {
    const { type, value } = state.states[key]!
    if (type === 'string') parts.push(Buffer.from([8]), text(key), text(value))
    else if (type === 'int') { const n = Buffer.alloc(4); n.writeInt32LE(value); parts.push(Buffer.from([3]), text(key), n) } else parts.push(Buffer.from([1]), text(key), Buffer.from([value]))
  }
  parts.push(Buffer.from([0, 0]))
  let h = 0x811c9dc5
  for (const b of Buffer.concat(parts)) h = Math.imul(h ^ b, 0x01000193)
  return h >>> 0
}

interface Section { states: Uint16Array; wet: Uint8Array | null }
const DOWN = 2; const UP = 2
const key = (cx: number, cy: number, cz: number) => ((cx + 1048576) * 2097152 + (cz + 1048576)) * 64 + (cy + 32)
const at = (x: number, y: number, z: number) => ((x & 15) << 8) | ((z & 15) << 4) | (y & 15)

/** The blocks around the bot, asked for and decoded as it moves. */
export class BlockMap {
  types: BlockTypes
  changes = 0
  radius = 4 // chunks of map to keep loaded around the bot; raised for surveys
  unknownStates = 0
  private sections = new Map<number, Section>()
  private asked = new Map<number, number>()
  private hashed = true
  private dimension = 0

  constructor(types: BlockTypes) { this.types = types }
  get size() { return this.sections.size }

  handle(name: string, p: any) {
    switch (name) {
      case 'start_game': this.reset({ overworld: 0, nether: 1, end: 2 }[p.dimension as string] ?? 0); this.hashed = p.block_network_ids_are_hashes; break
      case 'change_dimension': this.reset(p.dimension); break
      case 'subchunk':
        if (p.dimension !== this.dimension) break
        for (const e of p.entries) {
          const k = key(p.origin.x + e.dx, p.origin.y + e.dy, p.origin.z + e.dz)
          if (e.result === 'success_all_air') this.sections.set(k, { states: new Uint16Array(4096).fill(this.types.air), wet: null })
          else if (e.result === 'success' && e.payload) this.sections.set(k, this.decode(e.payload))
        }
        this.changes++
        break
      case 'update_block': this.set(p.position, p.block_runtime_id, p.layer); break
      case 'update_subchunk_blocks':
        for (const b of p.blocks) this.set(b.position, b.runtime_id, 0)
        for (const b of p.extra) this.set(b.position, b.runtime_id, 1)
        break
    }
  }

  private reset(dimension: number) { this.dimension = dimension; this.sections.clear(); this.asked.clear(); this.changes++ }
  private state(id: number) { return this.hashed ? this.types.fromHash(id) : id < this.types.names.length ? id : UNKNOWN }

  private set(pos: Vec, id: number, layer: number) {
    const s = this.sections.get(key(pos.x >> 4, pos.y >> 4, pos.z >> 4))
    if (!s) return
    const i = at(pos.x, pos.y, pos.z); const state = this.state(id)
    if (layer === 0) s.states[i] = state
    else (s.wet ??= new Uint8Array(4096))[i] = this.types.water[state] ? 1 : 0
    this.changes++
  }

  private decode(buf: Buffer): Section {
    let o = 0
    const version = buf[o++]!
    const layers = version === 1 ? 1 : buf[o++]!
    if (version >= 9) o++
    const varint = () => { let n = 0; let shift = 0; let b; do { b = buf[o++]!; n |= (b & 127) << shift; shift += 7 } while (b & 128); return (n >>> 1) ^ -(n & 1) }
    const out: Section = { states: new Uint16Array(4096).fill(this.types.air), wet: null }
    for (let layer = 0; layer < layers; layer++) {
      const bits = buf[o++]! >> 1
      if (bits === 127) continue // same as the layer before
      const per = bits ? Math.floor(32 / bits) : 0
      const words = o
      if (bits) o += Math.ceil(4096 / per) * 4
      const palette = Array.from({ length: bits ? varint() : 1 }, () => this.state(varint()))
      this.unknownStates += palette.filter(s => s === UNKNOWN).length
      const mask = (1 << bits) - 1
      for (let i = 0; i < 4096; i++) {
        const state = palette[bits ? (buf.readUInt32LE(words + Math.floor(i / per) * 4) >>> ((i % per) * bits)) & mask : 0] ?? UNKNOWN
        if (layer === 0) out.states[i] = state
        else if (this.types.water[state]) (out.wet ??= new Uint8Array(4096))[i] = 1
      }
    }
    return out
  }

  /** Requests for the map sections near `pos` that we don't have yet, nearest first. */
  wanted(pos: Vec, tick: number): any | null {
    const [cx, cy, cz] = [Math.floor(pos.x) >> 4, Math.floor(pos.y) >> 4, Math.floor(pos.z) >> 4]
    const need: { x: number; y: number; z: number; d: number; k: number }[] = []
    for (let x = -this.radius; x <= this.radius; x++) for (let z = -this.radius; z <= this.radius; z++) for (let y = -DOWN; y <= UP; y++) {
      if (cy + y < -4 || cy + y > 19) continue
      const k = key(cx + x, cy + y, cz + z)
      if (!this.sections.has(k) && tick - (this.asked.get(k) ?? -1000) > 100) need.push({ x, y, z, d: x * x + z * z + y * y, k })
    }
    if (this.sections.size > 4000) { this.sections.clear(); this.asked.clear() } // wandered far; start afresh rather than grow forever
    if (!need.length) return null
    const batch = need.sort((a, b) => a.d - b.d).slice(0, 80)
    for (const n of batch) this.asked.set(n.k, tick)
    return { dimension: this.dimension, origin: { x: cx, y: cy, z: cz }, requests: batch.map(({ x, y, z }) => ({ x, y, z })) }
  }

  private index(x: number, y: number, z: number) {
    const s = this.sections.get(key(x >> 4, y >> 4, z >> 4))
    return s ? s.states[at(x, y, z)]! : UNKNOWN
  }

  /** How many sections near `pos` are still on their way. */
  missing(pos: Vec) {
    const [cx, cy, cz] = [Math.floor(pos.x) >> 4, Math.floor(pos.y) >> 4, Math.floor(pos.z) >> 4]
    let n = 0
    for (let x = -this.radius; x <= this.radius; x++) for (let z = -this.radius; z <= this.radius; z++) for (let y = -DOWN; y <= UP; y++) if (cy + y >= -4 && cy + y <= 19 && !this.sections.has(key(cx + x, cy + y, cz + z))) n++
    return n
  }

  known(x: number, y: number, z: number) { return this.sections.has(key(x >> 4, y >> 4, z >> 4)) }
  knownAt(p: Vec) { return this.known(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)) && this.known(Math.floor(p.x), Math.floor(p.y) - 1, Math.floor(p.z)) }
  name(x: number, y: number, z: number) { return this.types.names[this.index(x, y, z)] ?? 'unknown' }
  boxes(x: number, y: number, z: number): Box[] { return this.types.boxes[this.index(x, y, z)] ?? [[0, 0, 0, 1, 1, 1]] }
  isDanger(x: number, y: number, z: number) { return this.types.danger[this.index(x, y, z)] ?? false }
  isWater(x: number, y: number, z: number) {
    if (this.types.water[this.index(x, y, z)]) return true
    return !!this.sections.get(key(x >> 4, y >> 4, z >> 4))?.wet?.[at(x, y, z)]
  }

  inWater(p: Vec) { return this.isWater(Math.floor(p.x), Math.floor(p.y + 0.3), Math.floor(p.z)) }
}
