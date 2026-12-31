import { createRequire } from 'node:module'
import bedrock from 'bedrock-protocol'
import { BlockTypes } from '../src/blocks.ts'
const require = createRequire(import.meta.url)
export const VERSION = '1.26.70'
const types = require('minecraft-data')('bedrock_' + VERSION).protocol.types

/** Builds a packet with every field zeroed, so tests only spell out what matters. */
export function blank(type: any, over: any = {}): any {
  if (typeof type === 'string') {
    if (types[type] && types[type] !== 'native') return blank(types[type], over)
    if (/64$/.test(type)) return 0n
    if (type === 'bool') return false
    if (type === 'uuid') return '00000000-0000-0000-0000-000000000000'
    if (/string/i.test(type)) return ''
    if (/nbt/i.test(type)) return { type: 'compound', name: '', value: {} }
    if (type === 'void') return undefined
    return 0
  }
  const [kind, arg] = type
  if (kind === 'container') {
    const out: any = {}
    for (const f of arg) {
      let t = f.type
      if (Array.isArray(t) && t[0] === 'switch') t = t[1].fields[String(out[t[1].compareTo])] ?? t[1].default ?? 'void'
      if (f.anon) { Object.assign(out, blank(t, over)); continue }
      out[f.name] = f.name in over ? (isPlain(over[f.name]) ? { ...asObject(blank(t, over[f.name])), ...over[f.name] } : over[f.name]) : blank(t)
    }
    return out
  }
  if (kind === 'mapper') return Object.values(arg.mappings)[0]
  if (/array/i.test(kind)) return []
  if (kind === 'encapsulated') return blank(arg.type, over)
  if (kind === 'bitflags') return {}
  if (kind === 'pstring') return ''
  return undefined
}
const isPlain = (v: any) => v && typeof v === 'object' && !Array.isArray(v)
const asObject = (v: any) => (isPlain(v) ? v : {})
const EYE = 1.62001
const blockTypes = new BlockTypes(VERSION)
const hashes = new Map<string, number>()
const hashOf = (name: string) => hashes.get(name) ?? hashes.set(name, blockTypes.hashOf(name)).get(name)!

/** A stand-in host: its own physics and terrain, driven only by the inputs the bot sends. */
export class FakeServer {
  bot = { x: 0.5, y: 64, z: 0.5, vx: 0, vy: 0, vz: 0, ground: true }
  friend = { x: 3.5, y: 64, z: 0.5 }
  attacks: bigint[] = []; chats: string[] = []; actions: string[] = []; commands: string[] = []; operator = false; errors: string[] = []
  corrections = 0; ticks = 0; jumps = 0; player: any; server: any; respawnAsks = 0
  height: (x: number, z: number) => number
  serveMap = true
  special = new Map<string, string>() // "x,y,z" -> block name
  constructor(height: (x: number, z: number) => number = () => 64) { this.height = height }

  async listen(port: number, peerToPeer = false) {
    this.server = bedrock.createServer({ host: '127.0.0.1', port, offline: true, version: VERSION, ...(peerToPeer ? { transport: 'nethernet', nethernet: { networkId: 777n, signalling: 'lan' } } : { transport: 'raknet' }), raknetBackend: 'jsp-raknet', conLog: null } as any)
    this.server.on('error', (e: Error) => this.errors.push(e.message))
    this.server.on('connect', (c: any) => {
      c.on('error', (e: Error) => this.errors.push(e.message))
      c.on('join', () => {
        this.player = c
        this.send('resource_packs_info'); this.send('resource_pack_stack', { game_version: '*' })
        let started = false
        c.on('resource_pack_client_response', () => { if (!started) { started = true; this.begin() } })
        c.on('player_auth_input', (p: any) => this.input(p))
        c.on('inventory_transaction', (p: any) => this.attacks.push(BigInt(p.transaction.transaction_data.entity_runtime_id)))
        c.on('subchunk_request', (p: any) => this.sendMap(p))
        c.on('command_request', (p: any) => {
          this.commands.push(p.command)
          this.send('command_output', { origin: p.origin, success_count: this.operator ? 1 : 0, output: this.operator ? [] : [{ message_id: 'commands.generic.error.permissions', success: false, parameters: [], raw_message: undefined }] })
          if (!this.operator || !p.command.startsWith('/tp')) return
          Object.assign(this.bot, this.friend, { vx: 0, vy: 0, vz: 0, ground: true })
          this.send('move_player', { runtime_id: 1, position: { ...this.friend, y: this.friend.y + EYE }, on_ground: true, mode: 'teleport' })
        })
        c.on('text', (p: any) => this.chats.push(p.message))
        c.on('player_action', (p: any) => this.actions.push(p.action))
        c.on('respawn', () => { if (++this.respawnAsks < 2) return; this.send('respawn', { position: { x: 0.5, y: 64 + EYE, z: 0.5 }, state: 1 }) })
      })
    })
  }

  send(name: string, over: any = {}) { this.player.queue(name, blank('packet_' + name, over)) }

  begin() {
    this.send('start_game', { entity_id: 1n, runtime_entity_id: 1n, block_network_ids_are_hashes: true, player_position: { x: 0.5, y: 64 + EYE, z: 0.5 }, game_version: '*', level_id: 'test', world_name: 'test', engine: '*' })
    this.send('item_registry', { itemstates: [{ name: 'minecraft:iron_sword', runtime_id: 310, component_based: false, version: 'legacy', nbt: { type: 'compound', name: '', value: {} } }] })
    this.addPlayer(2n, 'EmmaTest', this.friend)
    this.send('play_status', { status: 'player_spawn' })
  }

  addPlayer(id: bigint, username: string, pos: any) { this.send('add_player', { runtime_id: id, unique_id: id, username, position: pos }) }
  addMob(id: bigint, type: string, pos: any) { this.send('add_entity', { runtime_id: id, unique_id: id, entity_type: 'minecraft:' + type, position: pos }) }
  chat(message: string, from = 'EmmaTest') { this.send('text', { category: 'authored', type: 'chat', source_name: from, message }) }

  moveFriend(x: number, z: number) {
    this.friend = { x, y: this.height(x, z), z }
    this.send('move_player', { runtime_id: 2, position: { x, y: this.friend.y + EYE, z }, on_ground: true, mode: 'normal' })
  }

  input(p: any) {
    this.ticks++
    const b = this.bot; const rad = p.yaw * Math.PI / 180
    const sprint = p.input_data.includes('sprinting'); const jump = p.input_data.includes('jumping')
    const grounded = b.ground
    if (jump && grounded) { this.jumps++; b.vy = 0.42; b.ground = false; if (sprint) { b.vx -= Math.sin(rad) * 0.2; b.vz += Math.cos(rad) * 0.2 } }
    const a = (grounded ? 0.098 : 0.0196) * (sprint ? 1.3 : 1) * p.move_vector.z
    b.vx -= Math.sin(rad) * a; b.vz += Math.cos(rad) * a
    // Walls: blocks more than a half step above the feet stop horizontal movement.
    const wall = (x: number, z: number) => Math.max(...[-0.3, 0.3].flatMap(dx => [-0.3, 0.3].map(dz => this.height(x + dx, z + dz))))
    if (wall(b.x + b.vx, b.z) > b.y + 0.5625) b.vx = 0; else b.x += b.vx
    if (wall(b.x, b.z + b.vz) > b.y + 0.5625) b.vz = 0; else b.z += b.vz
    b.y += b.vy
    const floor = wall(b.x, b.z)
    if (b.y <= floor && b.vy <= 0) { b.y = floor; b.vy = 0; b.ground = true } else { b.ground = false; b.vy = (b.vy - 0.08) * 0.98 }
    const f = grounded ? 0.546 : 0.91; b.vx *= f; b.vz *= f
    if (Math.hypot(p.position.x - b.x, p.position.y - EYE - b.y, p.position.z - b.z) > 0.5) {
      this.corrections++
      this.send('correct_player_move_prediction', { prediction_type: 'player', position: { x: b.x, y: b.y + EYE, z: b.z }, delta: { x: b.vx, y: b.vy, z: b.vz }, on_ground: b.ground, tick: p.tick })
    }
  }

  blockAt(x: number, y: number, z: number) { return this.special.get(`${x},${y},${z}`) ?? (y < this.height(x + 0.5, z + 0.5) ? 'stone' : 'air') }

  /** One 16x16x16 section in the game's own format: 4 bits per block and a palette of hashed ids. */
  section(cx: number, cy: number, cz: number) {
    const palette: string[] = []; const words = Buffer.alloc(2048)
    for (let i = 0; i < 4096; i++) {
      const name = this.blockAt(cx * 16 + (i >> 8), cy * 16 + (i & 15), cz * 16 + ((i >> 4) & 15))
      let n = palette.indexOf(name); if (n < 0) n = palette.push(name) - 1
      const at = Math.floor(i / 8) * 4
      words.writeUInt32LE((words.readUInt32LE(at) | (n << ((i % 8) * 4))) >>> 0, at)
    }
    const varint = (v: number) => { let n = ((v << 1) ^ (v >> 31)) >>> 0; const out = []; do { out.push((n & 127) | (n > 127 ? 128 : 0)); n >>>= 7 } while (n); return Buffer.from(out) }
    return Buffer.concat([Buffer.from([9, 1, cy & 255, (4 << 1) | 1]), words, varint(palette.length), ...palette.map(n => varint(hashOf(n)))])
  }

  sendMap(p: any) {
    if (!this.serveMap) return
    const entries = p.requests.map((r: any) => ({ dx: r.x, dy: r.y, dz: r.z, result: 'success', payload: this.section(p.origin.x + r.x, p.origin.y + r.y, p.origin.z + r.z), heightmap_type: 'no_data', heightmap: undefined, render_heightmap_type: 'no_data', render_heightmap: undefined, blob_id: undefined }))
    this.send('subchunk', { cache_enabled: false, dimension: 0, origin: p.origin, entries })
  }

  gap() { return Math.hypot(this.bot.x - this.friend.x, this.bot.y - this.friend.y, this.bot.z - this.friend.z) }
}
