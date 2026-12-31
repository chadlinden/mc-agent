import { dist, toFeet, type Vec } from './vec.ts'

export interface Entity { id: bigint; uniqueId: bigint; type: string; name?: string; pos: Vec }
export interface Item { network_id: number; count: number; [key: string]: unknown }

export const EMPTY_ITEM: Item = {
  network_id: 0, count: 0, metadata: 0, has_stack_id: false, stack_id: undefined, block_runtime_id: 0,
  extra: { has_nbt: 'false', nbt: undefined, can_place_on: [], can_destroy: [] },
}

// Mobs that attack on sight. Creepers are handled separately. Endermen, piglins, wolves, bees and
// golems are left out on purpose: hitting them starts a fight nobody asked for.
const HOSTILE = new Set(['zombie', 'zombie_villager', 'zombie_villager_v2', 'husk', 'drowned', 'skeleton', 'stray', 'bogged',
  'parched', 'spider', 'cave_spider', 'witch', 'slime', 'magma_cube', 'silverfish', 'endermite', 'phantom', 'pillager',
  'vindicator', 'evocation_illager', 'vex', 'ravager', 'blaze', 'wither_skeleton', 'hoglin', 'zoglin', 'piglin_brute',
  'breeze', 'frostbite'])
const WEAPONS = ['netherite_sword', 'diamond_sword', 'netherite_axe', 'diamond_axe', 'iron_sword', 'iron_axe', 'copper_sword',
  'stone_sword', 'stone_axe', 'golden_sword', 'wooden_sword', 'wooden_axe', 'golden_axe']

/** Everything the bot knows about the world, built up from packets. */
export class World {
  selfId = 0n
  health = 20
  food = 20
  time = 0
  entities = new Map<bigint, Entity>()
  itemNames = new Map<number, string>()
  inventory: Item[] = []
  armor: Item[] = []
  get hotbar() { return this.inventory.slice(0, 9) }

  handle(name: string, p: any): void {
    switch (name) {
      case 'start_game':
        this.selfId = BigInt(p.runtime_entity_id)
        this.entities.clear()
        break
      case 'change_dimension': this.entities.clear(); break
      case 'item_registry':
        for (const i of p.itemstates) this.itemNames.set(i.runtime_id, i.name.replace('minecraft:', ''))
        break
      case 'add_player':
        this.add({ id: BigInt(p.runtime_id), uniqueId: BigInt(p.unique_id), type: 'player', name: cleanName(p.username), pos: { ...p.position } })
        break
      case 'add_entity':
        this.add({ id: BigInt(p.runtime_id), uniqueId: BigInt(p.unique_id), type: p.entity_type.replace('minecraft:', ''), pos: { ...p.position } })
        break
      case 'remove_entity':
        for (const e of this.entities.values()) if (e.uniqueId === BigInt(p.entity_id_self)) this.entities.delete(e.id)
        break
      case 'move_player': this.move(p.runtime_id, toFeet(p.position)); break
      case 'move_entity': {
        const e = this.entities.get(BigInt(p.runtime_entity_id))
        if (e) e.pos = e.type === 'player' ? toFeet(p.position) : { ...p.position }
        break
      }
      case 'move_entity_delta': {
        const e = this.entities.get(BigInt(p.runtime_entity_id))
        if (!e) break
        const eye = e.type === 'player' ? toFeet({ x: 0, y: 0, z: 0 }).y : 0
        e.pos = { x: p.x ?? e.pos.x, y: p.y != null ? p.y + eye : e.pos.y, z: p.z ?? e.pos.z }
        break
      }
      case 'entity_event':
        if (p.event_id === 'death_animation' && this.entities.get(BigInt(p.runtime_entity_id))?.type !== 'player') {
          this.entities.delete(BigInt(p.runtime_entity_id))
        }
        break
      case 'update_attributes':
        if (BigInt(p.runtime_entity_id) !== this.selfId) break
        for (const a of p.attributes) {
          if (a.name === 'minecraft:health') this.health = a.current
          if (a.name === 'minecraft:player.hunger') this.food = a.current
        }
        break
      case 'set_health': this.health = p.health; break
      case 'set_time': this.time = p.time; break
      case 'inventory_content':
        if (p.window_id === 'inventory') this.inventory = p.input
        if (p.window_id === 'armor') this.armor = p.input
        break
      case 'inventory_slot':
        if (p.window_id === 'inventory') this.inventory[p.slot] = p.item
        if (p.window_id === 'armor') this.armor[p.slot] = p.item
        break
    }
  }

  private add(e: Entity) { if (e.id !== this.selfId) this.entities.set(e.id, e) }
  private move(id: bigint | number, pos: Vec) { const e = this.entities.get(BigInt(id)); if (e) e.pos = pos }

  players() { return [...this.entities.values()].filter(e => e.type === 'player') }
  findPlayer(name: string) {
    const n = name.toLowerCase()
    return this.players().find(p => p.name!.toLowerCase() === n) ?? this.players().find(p => p.name!.toLowerCase().includes(n))
  }

  nearest(from: Vec, range: number, test: (e: Entity) => boolean): Entity | undefined {
    let best: Entity | undefined; let bestDist = range
    for (const e of this.entities.values()) {
      const d = dist(from, e.pos)
      if (d <= bestDist && test(e)) { best = e; bestDist = d }
    }
    return best
  }

  isHostile = (e: Entity) => HOSTILE.has(e.type)
  isNight() { const t = this.time % 24000; return t > 13000 && t < 23000 }

  has(name: string) { return [...this.inventory, ...this.armor].some(i => i && this.itemNames.get(i.network_id) === name) }

  bestWeapon(): { slot: number; item: Item } {
    for (const weapon of WEAPONS) {
      const slot = this.hotbar.findIndex(i => i && this.itemNames.get(i.network_id) === weapon)
      if (slot >= 0) return { slot, item: this.hotbar[slot]! }
    }
    return { slot: 0, item: this.hotbar[0] ?? EMPTY_ITEM }
  }
}

export const cleanName = (s: string) => s.replace(/§./g, '').trim()
