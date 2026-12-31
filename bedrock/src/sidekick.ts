import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { BlockMap, BlockTypes } from './blocks.ts'
import { Body, type Move } from './body.ts'
import { Brain, COMMANDS, isHelp, parseOrder, tidy, type Action } from './brain.ts'
import type { Config } from './config.ts'
import { Builder } from './builder.ts'
import { planFort, type Phase } from './fort.ts'
import { findPlace, scoutStops, type Place } from './site.ts'
import { planVenice, SIZE, type Site } from './venice.ts'
import { compare, expected } from './check.ts'
import { inspect, type Box } from './inspect.ts'
import { findVillage, sketch, type Village } from './village.ts'
import { Navigator } from './navigator.ts'
import { dist, toEyes, toFeet, type Vec } from './vec.ts'
import { cleanName, World, type Entity } from './world.ts'

const REACH = 2.8
const LEASH = 14   // never chase further than this from the friend
/** Notes that outlive a restart. Read each time, so tests can point it elsewhere. */
const note = (name: string) => path.join(process.env.STATE_DIR ?? path.join(import.meta.dirname, '..'), name)
const ZERO2 = { x: 0, z: 0 }

/** Ties a connected bedrock-protocol client to the body and brain. */
export class Sidekick {
  world = new World()
  body = new Body()
  following: string | null = null
  fighting = true
  map!: BlockMap
  nav!: Navigator
  corrections = 0
  private brain: Brain
  private tick = 0n
  private timer?: NodeJS.Timeout
  private wasJumping = false
  private wasSprinting = false
  private teleported = false
  private dead = false
  private heldSlot = -1
  private lastSwing = 0n
  private lastWarning = -10000n
  private talkingTo = new Map<string, number>()
  private client: any
  private config: Config
  private log: (s: string) => void

  constructor(client: any, config: Config, log: (s: string) => void = console.log) {
    this.client = client; this.config = config; this.log = log
    this.brain = new Brain(config)
    client.on('packet', (des: any) => {
      try { this.onPacket(des.data.name, des.data.params) } catch (e) { this.log(`[packet ${des.data.name}] ${(e as Error).message}`) }
    })
    client.on('spawn', () => this.start())
    client.on('close', () => this.stop())
  }

  private start() {
    if (this.timer) return
    this.log('In the world!')
    if (this.config.follow) this.following = this.config.follow
    // The real client reports its loading screen opening and closing; some hosts wait for that.
    this.client.queue('serverbound_loading_screen', { type: 1, loading_screen_id: undefined })
    this.client.queue('serverbound_loading_screen', { type: 2, loading_screen_id: undefined })
    this.say(`Hi! I'm ${this.config.botName}. Say "follow me", "stay" or "fight"!`)
    let next = performance.now()
    const loop = () => {
      try { this.onTick() } catch (e) { this.log(`[tick] ${(e as Error).message}`) }
      next = Math.max(next + 50, performance.now() - 200)
      this.timer = setTimeout(loop, Math.max(0, next - performance.now()))
    }
    this.timer = setTimeout(loop, 50)
  }

  stop() { clearTimeout(this.timer); this.timer = undefined }

  private doing = ''
  private lastSeen: Vec | null = null
  private lastMove: Move | null = null
  private catchUp = { best: Infinity, since: 0n, last: -10000n, wait: 100n, refused: false }

  /**
   * Like a tame wolf: if we stop getting closer to our friend for 6 seconds, or fall 40 blocks behind, teleport.
   * Needs operator permission and cheats; without them we keep walking.
   */
  private teleportIfLost(friend: Vec | undefined) {
    const c = this.catchUp
    const gap = friend ? dist(this.body.pos, friend) : Infinity // Infinity: too far away for the host to show us
    if (gap < 6 && this.body.onGround) c.wait = 100n
    if (gap < 6 || gap < c.best - 1) { c.best = gap; c.since = this.tick }
    const lost = gap > 40 || (gap >= 6 && this.tick - c.since > 120n)
    if (this.tick < 100n) return // give the host a moment to tell us who is here
    if (!lost || c.refused || this.tick - c.last < c.wait) return
    c.last = this.tick; c.since = this.tick; c.best = Infinity
    this.log(`Lost ${this.following} (${friend ? gap.toFixed(0) + ' blocks away' : 'out of sight'}), teleporting`)
    // They may be flying: arrive like a feather, not a rock.
    this.command('slow falling', `/effect "${this.client.username}" slow_falling 45 0 true`)
    this.command('teleport', `/tp "${this.client.username}" "${this.following!.replace(/["\\]/g, '')}"`)
  }

  /** Orders can also come from this computer: write a line to bedrock/.orders. */
  private readOrders() {
    if (this.tick < 100n || this.builder || this.scouting || this.surveying || this.checking || this.inspecting) return // one job at a time; the rest wait in the file
    const file = note('.orders')
    let text: string
    try { text = readFileSync(file, 'utf8'); rmSync(file) } catch { return }
    const [line, ...rest] = text.split('\n').map(l => l.trim()).filter(Boolean)
    if (rest.length) writeFileSync(file, rest.join('\n'))
    if (!line) return
    this.log(`Order: ${line}`)
    this.bigJob(line)
  }

  private surveying: 'look' | 'fortify' | null = null
  private inspecting: { box: Box; ticks: number } | null = null
  private secondLook = false
  private builder: Builder | null = null

  /** Orders that take minutes. True if the text was one. */
  private bigJob(text: string): boolean {
    const t = text.toLowerCase()
    if (this.builder || this.surveying || this.scouting) return /fortify|survey|venice/.test(t)
    if (/\b(unfortify|undo the fort)/.test(t)) {
      const undo = this.nearestUndo()
      if (undo) this.startBuilding([undo], 0)
      else this.announce("There is no fort of mine near here to undo")
      return true
    }
    if (/\bresume\b|\bkeep building\b/.test(t)) {
      try { this.startBuilding(JSON.parse(readFileSync(note('.building.json'), 'utf8')), 0) } catch { this.announce('There is nothing to pick up') }
      return true
    }
    const site = t.match(/^(check|repair) venice (-?\d+) (-?\d+) (-?\d+) (-?\d+) (-?\d+)$/)
    if (site) { // from .orders only in practice: corner x, z, then y, low, high
      const [x, z, y, low, high] = site.slice(2).map(Number) as [number, number, number, number, number]
      this.checking = { place: { x, z, y, low, high }, ticks: 0, repair: site[1] === 'repair' }
      this.goTo({ x: x + SIZE / 2, y: 82, z: z + SIZE / 2 })
      this.command('builder', `/effect "${this.client.username}" slow_falling 600 0 true`)
      return true
    }
    if (/\bvenice\b/.test(t)) {
      this.scouting = { stops: scoutStops(this.body.pos), best: null, ticks: 0, seen: 0, here: /\bhere\b/.test(t) }
      this.command('builder', `/effect "${this.client.username}" slow_falling 1200 0 true`)
      this.command('builder', `/effect "${this.client.username}" resistance 1200 4 true`)
      this.announce('Looking for a good place for a city')
      return true
    }
    if (/\bfortify\b/.test(t)) { this.surveying = 'fortify'; this.announce('Surveying the village'); return true }
    const look = t.match(/^inspect (-?\d+) (-?\d+) (-?\d+) (-?\d+)$/)?.slice(1).map(Number)
    if (look) {
      this.inspecting = { box: { minX: look[0]!, maxX: look[1]!, minZ: look[2]!, maxZ: look[3]! }, ticks: 0 }
      this.goTo({ x: (look[0]! + look[1]!) / 2, y: this.body.pos.y + 12, z: (look[2]! + look[3]!) / 2 })
      return true
    }
    if (/^survey$/.test(t)) { this.surveying = 'look'; return true }
    return false
  }

  private survey() {
    this.map.radius = 7
    if (this.map.missing(this.body.pos) > 0 && this.surveyTicks++ < 600) return
    this.surveyTicks = 0
    const v = findVillage(this.map, this.body.pos, 105)
    if (!v) { this.announce("I can't find a village here"); return this.endSurvey() }
    // Seen from the edge, part of it may be out of view: look again from the middle.
    if (!this.secondLook && Math.hypot(v.center.x - this.body.pos.x, v.center.z - this.body.pos.z) > 20 && this.surveying === 'fortify') {
      this.secondLook = true; this.goTo({ ...v.center, y: v.center.y + 15 }); this.surveyTicks = -60
      return
    }
    this.log(`Village x ${v.minX}..${v.maxX}, z ${v.minZ}..${v.maxZ} (${v.maxX - v.minX + 1} by ${v.maxZ - v.minZ + 1}), ${v.blocks} village blocks`)
    if (this.surveying === 'look') for (const row of sketch(this.map, v, 15)) this.log(row)
    else this.fortify(v)
    this.endSurvey()
  }

  private checkFort() {
    this.map.radius = 6
    const job = this.inspecting!
    if (++job.ticks < 60 || (this.map.missing(this.body.pos) > 0 && job.ticks < 600)) return
    this.log(`Inspection: ${JSON.stringify(inspect(this.map, job.box, Math.floor(this.body.pos.y) - 8))}`)
    this.inspecting = null; this.map.radius = 4
  }

  private scouting: { stops: Vec[]; best: Place | null; ticks: number; seen: number; here: boolean } | null = null

  /** Goes from place to place comparing land, then starts the city on the best of it. */
  private scout() {
    const job = this.scouting!; const spot = job.stops[0]!
    this.map.radius = 7
    if (job.ticks++ === 0) { this.goTo(spot); return }
    if (job.ticks < 60 || (this.map.missing(this.body.pos) > 0 && job.ticks < 500)) return
    const forts = this.builtHere()
    const place = findPlace(this.map, this.body.pos, 104, SIZE, (x, z) => forts.some(f => Math.abs(f.x - x) < 90 && Math.abs(f.z - z) < 90))
    this.log(`Looked at ${Math.round(spot.x)}, ${Math.round(spot.z)}: ${place ? `${place.x},${place.z} level ${place.y}, land ${place.low}..${place.high}, ${Math.round(place.wet * 100)}% water, cost ${place.cost.toFixed(2)}` : 'nothing big enough in view'}`)
    if (place && (!job.best || place.cost < job.best.cost)) job.best = place
    job.stops.shift(); job.ticks = 0; job.seen++
    if (job.stops.length && !job.here && !(job.best && job.best.cost < 1.6)) return
    this.scouting = null; this.map.radius = 4
    if (!job.best || job.best.cost > 14) { this.announce("I couldn't find land flat enough for a city"); return }
    const best = job.best; const city = planVenice(best, `venice_${best.x}_${best.z}`)
    writeFileSync(note(`.fort-venice_${best.x}_${best.z}.json`), JSON.stringify(city.undo))
    this.log(`City: north-west corner ${best.x},${best.y},${best.z}, square at ${Object.values(city.square).join(' ')}, ${city.count} commands`)
    this.startBuilding(city.phases, 1, 1)
  }

  /** Middles of everything we've built, from the undo notes. */
  private builtHere(): { x: number; z: number }[] {
    const dir = path.dirname(note('.x'))
    return readdirSync(dir).filter(f => /^\.fort-.*\.json$/.test(f)).map(f => {
      const at = (JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as Phase).orders.map(o => o.at)
      return { x: at.reduce((s, p) => s + p.x, 0) / at.length, z: at.reduce((s, p) => s + p.z, 0) / at.length }
    })
  }

  private checking: { place: Site; ticks: number; repair: boolean } | null = null
  private checkCity() {
    const job = this.checking!
    this.map.radius = 6
    if (++job.ticks < 60 || (this.map.missing(this.body.pos) > 0 && job.ticks < 500)) return
    this.checking = null; this.map.radius = 4
    const city = planVenice(job.place, 'check')
    const r = compare(this.map, expected(city.phases))
    this.log(`Checked ${r.checked} blocks, ${r.unseen} out of view, ${r.wrong.length} wrong: ${JSON.stringify(Object.fromEntries(Object.entries(r.summary).sort((a, b) => b[1] - a[1]).slice(0, 25)))}`)
    this.log(`For example: ${r.wrong.slice(0, 6).map(o => o.text).join(' | ')}`)
    if (job.repair && r.wrong.length) this.startBuilding([{ name: 'touching up', orders: r.wrong }], 0, 1)
  }

  private surveyTicks = 0
  private endSurvey() { this.surveying = null; this.secondLook = false; this.map.radius = 4 }

  private fortify(v: Village) {
    if (v.maxX - v.minX > 170 || v.maxZ - v.minZ > 170) { this.announce('This village is too big for me'); return }
    try {
      // Named after the place, and saved only once, so fortifying again can't overwrite the original land.
      const tag = `fort_${Math.round(v.center.x / 32)}_${Math.round(v.center.z / 32)}`
      const fort = planFort(this.map, v, tag)
      const file = note(`.fort-${tag}.json`) // one per fort, so a new one never replaces another's way back
      const saved = existsSync(file)
      if (saved) fort.phases.shift()
      else writeFileSync(file, JSON.stringify(fort.undo))
      this.log(`Plan: ${fort.box.maxX - fort.box.minX + 1} by ${fort.box.maxZ - fort.box.minZ + 1}, ${fort.count} commands, gates at ${fort.gates.map(g => `${g.x},${g.y},${g.z}`).join('  ')}`)
      this.startBuilding(fort.phases, saved ? 0 : 1)
    } catch (e) { this.announce(`I can't plan that: ${(e as Error).message}`) }
  }

  private nearestUndo(): Phase | null {
    const dir = path.dirname(note('.x')); let best: Phase | null = null; let bestGap = 150
    for (const f of readdirSync(dir).filter(f => /^\.fort-.*\.json$/.test(f))) {
      const undo = JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as Phase
      const gap = Math.min(...undo.orders.map(o => Math.hypot(o.at.x - this.body.pos.x, o.at.z - this.body.pos.z)))
      if (gap < bestGap) { best = undo; bestGap = gap }
    }
    return best
  }

  private startBuilding(phases: Phase[], strict: number, pace?: number) {
    const me = `"${this.client.username}"`
    // Builders get knocked about, and stand in midair a lot.
    this.command('builder', `/effect ${me} slow_falling 1200 0 true`)
    this.command('builder', `/effect ${me} resistance 1200 4 true`)
    this.command('builder', '/gamerule sendcommandfeedback false') // hundreds of "blocks filled" lines otherwise
    this.body.floating = 24000
    this.builder = new Builder(phases, strict, {
      run: (text, done) => this.command('build', text, done), goTo: p => this.goTo(p), log: t => this.log(t),
      tell: t => this.announce(t[0]!.toUpperCase() + t.slice(1)),
    }, pace)
  }

  private lastHeard = 0n
  private build() {
    if (this.commands.size && this.tick - this.lastHeard > 40n) return // nobody is answering: wait, don't pour commands into the void
    this.builder!.tick()
    if (this.tick % 100n === 0n) { writeFileSync(note('.building.json'), JSON.stringify(this.builder!.rest())); this.log(`Building: ${this.builder!.done} done${[...this.builder!.retries].map(([m, n]) => `, ${n}x ${m || 'blank'}`).join('')}, waiting on ${this.commands.size}`) }
    if (this.builder!.finished === 'no') return
    rmSync(note('.building.json'), { force: true })
    this.announce(this.builder!.finished === 'yes' ? 'All done! Come and look.' : "I couldn't save the land first, so I haven't touched anything")
    this.builder = null
  }

  private goTo(p: Vec) { this.command('builder', `/tp "${this.client.username}" ${p.x.toFixed(1)} ${p.y.toFixed(1)} ${p.z.toFixed(1)}`) }

  /** Says it in chat, and above everyone's hotbar in case chat isn't getting through. */
  private announce(text: string) {
    this.say(text)
    this.command('builder', `/title @a actionbar ${this.config.botName}: ${text.replace(/["\\]/g, '')}`)
  }

  private commands = new Map<string, { label: string; at: bigint; done?: (ok: boolean, message: string) => void }>()

  /** Runs a game command. Only ever fixed commands from this file: nothing players say in chat ends up here. */
  private command(label: string, command: string, done?: (ok: boolean, message: string) => void) {
    const uuid = randomUUID()
    this.commands.set(uuid, { label, at: this.tick, done })
    this.client.queue('command_request', { command, internal: false, version: 'latest', origin: { type: 'player', uuid, request_id: '', player_entity_id: 0n } })
  }

  private kitTries = new Map<string, number>()

  /** Gives itself whatever it's missing from KIT, wearing armour. Needs to be an operator. */
  private equip() {
    if (this.catchUp.refused || !this.config.kit.length) return
    const me = `"${this.client.username}"`
    if (this.world.health < 12 && !this.dead) this.command('healing', `/effect ${me} instant_health 1 3 true`)
    const armour: Record<string, string> = { helmet: 'head', chestplate: 'chest', leggings: 'legs', boots: 'feet' }
    for (const item of this.config.kit) {
      const tries = this.kitTries.get(item) ?? 0
      if (tries >= 3 || this.world.has(item)) continue
      this.kitTries.set(item, tries + 1)
      const slot = armour[item.split('_').at(-1)!]
      this.command(item, slot ? `/replaceitem entity ${me} slot.armor.${slot} 0 ${item}` : `/give ${me} ${item}`)
    }
  }

  private seen = new Map<string, number>()

  /** DEBUG=1: a line every 5 seconds with what the host is sending us and where we think everyone is. */
  private report() {
    const near = this.world.players().map(e => `${e.name}@${[e.pos.x, e.pos.y, e.pos.z].map(n => n.toFixed(1))}`).join(' ')
    const top = [...this.seen].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([n, c]) => `${n}:${c}`).join(' ')
    const { x, y, z } = this.body.pos
    this.log(`(debug) me@${[x, y, z].map(n => n.toFixed(1))} ground=${this.body.onGround} hp=${this.world.health} dead=${this.dead} following=${this.following} doing=${this.doing} fixes=${this.corrections} map=${this.map.size}/${this.map.unknownStates}? on=${this.map.name(Math.floor(x), Math.floor(y - 0.01), Math.floor(z))} route=${this.nav.path ? this.nav.path.points.length + (this.nav.path.complete ? '' : ' partial') : '-'} slowest=${this.nav.slowest.toFixed(0)}ms | players: ${near || 'none'} | ${top}`)
    this.seen.clear()
    if (process.env.DEBUG === '2') {
      const [bx, by, bz] = [Math.floor(x), Math.floor(y + 0.01), Math.floor(z)]
      const m = this.lastMove
      this.log(`(debug) pos ${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)} vel ${Object.values(this.body.vel).map(v => v.toFixed(3))} move f=${m?.forward} yaw=${m?.yaw.toFixed(0)} jump=${m?.jump} next=${(this.nav.path?.points ?? []).slice(0, 4).map(p => `${p.x},${p.y},${p.z}`).join(' ')}`)
      for (let dy = 2; dy >= -1; dy--) this.log(`(debug) y=${by + dy} ` + [-1, 0, 1].map(dz => [-1, 0, 1].map(dx => this.map.name(bx + dx, by + dy, bz + dz)).join(',')).join(' / '))
    }
  }

  private onPacket(name: string, p: any) {
    this.lastHeard = this.tick
    if (process.env.DEBUG) {
      this.seen.set(name, (this.seen.get(name) ?? 0) + 1)
      if (name === 'text') this.log(`(debug) text ${JSON.stringify({ category: p.category, type: p.type, from: p.source_name, message: p.message, parameters: p.parameters })}`)
    }
    if (name === 'start_game') {
      this.map = new BlockMap(new BlockTypes(this.client.options.version))
      this.body.map = this.map
      this.nav = new Navigator(this.body, this.map)
    }
    this.world.handle(name, p)
    this.map?.handle(name, p)
    switch (name) {
      case 'start_game': this.body.place(toFeet(p.player_position)); break
      case 'correct_player_move_prediction':
        this.corrections++
        if (p.prediction_type === 'player') this.body.place(toFeet(p.position), p.delta, p.on_ground)
        break
      case 'move_player':
        if (BigInt(p.runtime_id) === this.world.selfId) { this.body.place(toFeet(p.position)); this.body.resetTrail(); this.nav.forget(); this.teleported = true } else if (p.on_ground) this.track(BigInt(p.runtime_id))
        break
      case 'move_entity_delta': if (p.on_ground) this.track(BigInt(p.runtime_entity_id)); break
      case 'set_entity_motion':
        if (BigInt(p.runtime_entity_id) === this.world.selfId) { this.body.vel = { ...p.velocity }; if (p.velocity.y > 0) this.body.onGround = false }
        break
      case 'change_dimension':
        this.body.place(toFeet(p.position)); this.body.resetTrail()
        this.client.queue('player_action', this.action('dimension_change_ack'))
        break
      case 'respawn':
        if (p.state === 1) {
          this.body.place(toFeet(p.position)); this.body.resetTrail()
          this.client.queue('player_action', this.action('respawn'))
        }
        break
      case 'text': if (['chat', 'whisper', 'announcement'].includes(p.type)) void this.onChat(cleanName(p.source_name), p.message); break
    }
    if (name === 'command_output') {
      const lines = p.output.map((o: any) => `${o.message_id} ${o.parameters.join(' ')}`).join('; ')
      const sent = this.commands.get(p.origin.uuid); const label = sent?.label ?? 'command'
      this.commands.delete(p.origin.uuid)
      // /fill reports success with a count of zero, so go by the message too
      sent?.done?.(p.success_count > 0 || /\.success\b/.test(lines), lines)
      if (label !== 'build' && (label !== 'builder' || !p.success_count)) this.log(`${label} ${p.success_count ? 'worked' : 'refused'}: ${lines}`)
      if (label === 'slow falling' && p.success_count) this.body.floating = 900
      if (!p.success_count && /permission/.test(lines) && !this.catchUp.refused) {
        this.catchUp.refused = true
        this.say(`I need permission! Type /op ${this.client.username} so I can teleport to you.`)
      }
    }
    if (name === 'update_abilities' || name === 'set_commands_enabled') this.catchUp.refused = false // we may have just been made an operator
    if (this.world.health <= 0 && !this.dead) {
      this.dead = true
      this.log('Died, respawning')
      if (this.tick - this.catchUp.last < 400n) this.catchUp.wait = 1200n // teleporting killed us; don't do it on a loop
      this.askToRespawn()
    }
    if (this.world.health > 0 && this.dead) {
      this.dead = false
      this.nav.forget(); this.body.vel = { x: 0, y: 0, z: 0 }
      this.log('Respawned')
    }
  }

  private askToRespawn() {
    this.client.queue('respawn', { position: { x: 0, y: 0, z: 0 }, state: 2, runtime_entity_id: this.world.selfId })
  }

  private track(id: bigint) {
    const e = this.world.entities.get(id)
    if (e?.name && e.name === this.following) this.body.footprint(e.pos)
  }

  private action(action: string) {
    const zero = { x: 0, y: 0, z: 0 }
    return { runtime_entity_id: this.world.selfId, action, position: zero, result_position: zero, face: 0 }
  }

  private async onChat(player: string, message: string) {
    if (!player || player === this.client.username || player === this.client.profile?.name) return
    if (this.config.friends.length && !this.config.friends.includes(player.toLowerCase())) return
    this.log(`<${player}> ${message}`)
    if (isHelp(message, this.config.botName)) { this.listCommands(player); return }
    if (this.bigJob(message)) return
    const order = parseOrder(message, this.config.botName)
    const named = message.toLowerCase().includes(this.config.botName.toLowerCase())
    const inConversation = Date.now() - (this.talkingTo.get(player) ?? 0) < 20000
    if (!order && !named && !inConversation) return // players talking to each other
    const reply = order ?? await this.brain.reply(player, message, this.situation())
    if (named) this.talkingTo.set(player, Date.now())
    this.obey(reply.action, player)
    if (reply.say) this.say(reply.say)
  }

  /** Shown only to whoever asked. As an operator we can print it straight to their screen; otherwise it goes in chat. */
  private listCommands(player: string) {
    const lines = [`§e${this.config.botName} can do this. Whisper it: /tell ${this.client.username} <command>`, ...COMMANDS.map(([c, what]) => `§a${c}§r - ${what}`)]
    const inChat = () => { this.say('I can: ' + COMMANDS.map(([c]) => c).join(', ')) }
    if (this.catchUp.refused) return inChat()
    const text = JSON.stringify({ rawtext: [{ text: lines.join('\n') }] })
    this.command('list', `/tellraw "${player.replace(/["\\]/g, '')}" ${text}`, ok => { if (!ok) inChat() })
  }

  obey(action: Action, player: string) {
    if (action === 'follow') {
      const friend = this.world.findPlayer(player)
      if (!friend) { this.say(`I can't see you, ${player}. Come a bit closer!`); return }
      this.following = friend.name!
      this.lastSeen = null
      this.body.resetTrail()
    }
    if (action === 'stay') { this.following = null; this.body.resetTrail() }
    if (action === 'defend') this.fighting = true
    if (action === 'peaceful') this.fighting = false
  }

  situation(): string {
    const w = this.world
    const near = [...w.entities.values()].filter(e => dist(e.pos, this.body.pos) < 20)
    const people = near.filter(e => e.type === 'player').map(e => e.name)
    const mobs = [...new Set(near.filter(e => w.isHostile(e) || e.type === 'creeper').map(e => e.type.replaceAll('_', ' ')))]
    return `health ${Math.round(w.health)}/20, ${w.isNight() ? 'night' : 'day'}, ${this.following ? `following ${this.following}` : 'staying put'}, ` +
      `${this.fighting ? 'fighting monsters' : 'not fighting'}, players nearby: ${people.join(', ') || 'none'}, monsters nearby: ${mobs.join(', ') || 'none'}`
  }

  say(message: string) {
    const text = tidy(message)
    if (!text) return
    this.log(`<${this.config.botName}> ${text}`)
    this.client.queue('text', {
      needs_translation: false, category: 'authored', type: 'chat', source_name: this.client.username ?? this.config.botName,
      message: text, xuid: '', platform_chat_id: '', has_filtered_message: false,
    })
  }

  /** Decide what to do this tick: run from creepers, then fight, then follow. */
  private decide(): Move {
    const { world, body, nav } = this
    if (this.builder || this.scouting || this.checking || this.inspecting || this.surveying === 'fortify') { this.doing = 'build'; return body.idle() }
    const friend = this.following ? world.findPlayer(this.following) : undefined
    const creeper = world.nearest(body.pos, 6, e => e.type === 'creeper')
    if (creeper) {
      if (this.tick - this.lastWarning > 400n) { this.lastWarning = this.tick; this.say('Creeper! Back up!') }
      this.doing = 'flee'
      return nav.away(creeper.pos) ?? body.awayFrom(creeper.pos)
    }
    if (this.fighting && world.health > 7) {
      const anchor = friend?.pos ?? body.pos
      const enemy = world.nearest(body.pos, 10, e => world.isHostile(e) && dist(e.pos, anchor) < LEASH && Math.abs(e.pos.y - body.pos.y) < 4)
      if (enemy) {
        this.doing = `fight ${enemy.type}@${enemy.pos.x.toFixed(1)},${enemy.pos.y.toFixed(1)},${enemy.pos.z.toFixed(1)}`
        if (dist(body.pos, enemy.pos) > REACH) return nav.to(enemy.pos, 1.8, true) ?? body.walkTo(enemy.pos, true)
        const move = body.idle(enemy.pos)
        if (this.tick - this.lastSwing >= 10n) { this.lastSwing = this.tick; this.hit(enemy) }
        return move
      }
    }
    // Someone flying is followed along the ground.
    if (friend) this.lastSeen = { ...friend.pos }
    else if (this.lastSeen && dist(body.pos, this.lastSeen) < 5) this.lastSeen = null // got there and they're gone
    const spot = this.following ? friend?.pos ?? this.lastSeen : null
    const target = spot && nav.finder.ground(spot)
    if (this.following) this.teleportIfLost(friend && target ? target : undefined)
    this.doing = friend ? 'follow' : target ? 'search' : 'idle'
    if (target && dist(body.pos, target) > 3) {
      const move = nav.to(target, 2, dist(body.pos, target) > 6)
      if (move) return move
    }
    return target ? body.follow(target) : body.idle(world.nearest(body.pos, 8, e => e.type === 'player')?.pos)
  }

  private hit(enemy: Entity) {
    const { slot, item } = this.world.bestWeapon()
    const id = this.world.selfId
    if (slot !== this.heldSlot) {
      this.heldSlot = slot
      this.client.queue('mob_equipment', { runtime_entity_id: id, item, slot, selected_slot: slot, window_id: 'inventory' })
    }
    this.client.queue('animate', { action_id: 'swing_arm', runtime_entity_id: id, data: 0, has_swing_source: true, swing_source: 'attack', hand: 'main_hand' })
    this.client.queue('inventory_transaction', { transaction: {
      legacy: { legacy_request_id: 0, legacy_transactions: undefined }, transaction_type: 'item_use_on_entity', actions: [],
      transaction_data: { entity_runtime_id: enemy.id, action_type: 'attack', hotbar_slot: slot, hand: 'main_hand', held_item: item, player_pos: toEyes(this.body.pos), click_pos: { x: 0, y: 0, z: 0 } },
    } })
  }

  private onTick() {
    this.tick++
    if (process.env.DEBUG && this.tick % 100n === 0n) this.report()
    if (this.dead) {
      if (this.tick % 20n === 0n) this.askToRespawn() // asked too soon after dying, the host ignores it
      return
    }
    if (this.tick % 10n === 0n) { const want = this.map.wanted(this.body.pos, Number(this.tick)); if (want) this.client.queue('subchunk_request', want) }
    if (this.tick === 110n && this.config.kit.length) this.command('builder', '/gamerule sendcommandfeedback false') // keep our commands out of everyone's chat
    if (this.tick % 10n === 0n) this.readOrders()
    if (this.surveying) this.survey()
    if (this.scouting) this.scout()
    if (this.checking) this.checkCity()
    if (this.builder) this.build()
    if (this.inspecting) this.checkFort()
    if (this.tick % 20n === 0n && this.tick - this.lastHeard < 40n) for (const [id, c] of this.commands) if (this.tick - c.at > 60n) { this.commands.delete(id); c.done?.(true, 'no answer') } // answers can be turned off
    if (this.tick >= 100n && this.tick % 60n === 0n) this.equip()
    // Moving before the map arrives means walking blind into things; give it up to five seconds.
    const waiting = this.tick < 100n && !this.map.knownAt(this.body.pos)
    const move = waiting ? this.body.idle() : this.decide()
    if (!move.forward && this.map.inWater(this.body.pos)) move.jump = true // tread water
    this.lastMove = move
    const delta = this.body.step(move)
    this.sendInput(move, delta)
  }

  private sendInput(m: Move, delta: Vec) {
    const flags = ['block_breaking_delay_enabled']
    if (m.forward) flags.push('up')
    if (m.jump) { flags.push('jumping', 'jump_down', 'want_up', 'jump_current_raw'); if (!this.wasJumping) flags.push('start_jumping', 'jump_pressed_raw') } else if (this.wasJumping) flags.push('jump_released_raw')
    if (m.sprint) { flags.push('sprinting', 'sprint_down'); if (!this.wasSprinting) flags.push('start_sprinting') } else if (this.wasSprinting) flags.push('stop_sprinting')
    if (this.body.onGround) flags.push('vertical_collision')
    if (this.teleported) { flags.push('handled_teleport'); this.teleported = false }
    this.wasJumping = m.jump; this.wasSprinting = m.sprint
    const { yaw, pitch } = this.body
    const vector = { ...ZERO2, z: m.forward }
    const rad = yaw * Math.PI / 180; const tilt = pitch * Math.PI / 180
    this.client.queue('player_auth_input', {
      pitch, yaw, head_yaw: yaw, position: toEyes(this.body.pos), move_vector: vector, input_data: flags,
      input_mode: 'mouse', play_mode: 'screen', interaction_model: 'crosshair', interact_rotation: { x: pitch, z: yaw }, tick: this.tick, delta,
      transaction: undefined, item_stack_request: undefined, block_action: undefined, vehicle_rotation: undefined, predicted_vehicle: undefined,
      analogue_move_vector: vector, camera_orientation: { x: -Math.sin(rad) * Math.cos(tilt), y: -Math.sin(tilt), z: Math.cos(rad) * Math.cos(tilt) }, raw_move_vector: vector,
    })
  }
}
