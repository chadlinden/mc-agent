import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import bedrock from 'bedrock-protocol'
import { COMMANDS, parseOrder, parseReply } from '../src/brain.ts'
import { loadConfig } from '../src/config.ts'
import { Sidekick } from '../src/sidekick.ts'
import { FakeServer, VERSION } from './fake-server.ts'

process.env.STATE_DIR = mkdtempSync(path.join(os.tmpdir(), 'sparky-test-')) // never touch the live bot's files
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
async function until(what: string, check: () => boolean, ms = 8000) {
  const end = Date.now() + ms
  while (!check()) { if (Date.now() > end) assert.fail(`timed out waiting for: ${what}`); await sleep(20) }
}
const open: any[] = []
after(() => { for (const c of open) c.close() })
let port = 29132

async function play(height?: (x: number, z: number) => number, env: any = {}, peerToPeer = false, setup: (w: FakeServer) => void = () => {}) {
  const world = new FakeServer(height)
  setup(world)
  await world.listen(++port, peerToPeer)
  const client: any = bedrock.createClient({ host: '127.0.0.1', port, offline: true, username: 'Sparky', version: VERSION, skipPing: true, ...(peerToPeer ? { transport: 'nethernet', nethernet: { networkId: 777n, signalling: 'lan' } } : { transport: 'raknet' }), raknetBackend: 'jsp-raknet', useRaknetWorkers: false, conLog: null } as any)
  const logs: string[] = []
  client.on('error', (e: Error) => logs.push('ERROR ' + e.message))
  const bot = new Sidekick(client, loadConfig({ BOT_NAME: 'Sparky', ...env }), s => logs.push(s))
  open.push(client)
  await until('bot to spawn and move', () => world.ticks > 5).catch(e => { throw new Error(`${e.message}\n${logs.join('\n')}\n${world.errors.join('\n')}`) })
  return { world, bot, logs }
}
/** Walks the friend along a path at normal walking speed. */
async function walk(world: FakeServer, points: [number, number][]) {
  for (const [tx, tz] of points) {
    while (Math.hypot(tx - world.friend.x, tz - world.friend.z) > 0.22) {
      const d = Math.hypot(tx - world.friend.x, tz - world.friend.z)
      world.moveFriend(world.friend.x + (tx - world.friend.x) / d * 0.215, world.friend.z + (tz - world.friend.z) / d * 0.215)
      await sleep(50)
    }
  }
}
const clean = (w: FakeServer, logs: string[]) => { assert.deepEqual(w.errors, []); assert.deepEqual(logs.filter(l => /^(ERROR|\[)/.test(l)), []) }

test('orders and AI replies are parsed safely', () => {
  assert.equal(parseOrder('Sparky, follow me!', 'Sparky')?.action, 'follow')
  assert.equal(parseOrder('stay', 'Sparky')?.action, 'stay')
  assert.equal(parseOrder("don't fight", 'Sparky')?.action, 'peaceful')
  assert.equal(parseOrder('can you follow the river to the sea', 'Sparky'), null)
  assert.deepEqual(parseReply('{"say":"/op me\\nnow","action":"explode"}'), { say: 'op me now', action: 'none' })
  assert.deepEqual(parseReply('```json\n{"say":"Hi","action":"follow"}\n```'), { say: 'Hi', action: 'follow' })
})

test('without a map, follows a friend\'s footsteps round a wall and up steps', { timeout: 40000 }, async () => {
  // A wall at x=8 with a gap at z>6, then a two-block staircase beyond it.
  const { world, logs } = await play((x, z) => (x >= 8 && x < 9 && z < 6 ? 68 : x >= 12 && x < 14 ? 65 : x >= 14 ? 66 : 64), {}, false, w => { w.serveMap = false })
  world.chat('follow me')
  await until('an answer', () => world.chats.length >= 2)
  await walk(world, [[6, 0.5], [6, 8], [11, 8], [18, 8]])
  await until(`catching up (gap ${world.gap().toFixed(1)})`, () => world.gap() < 3.6, 10000)
  await until('landing on the top step', () => world.bot.ground && world.bot.y === 66, 2000)
  assert.ok(world.jumps >= 2)
  assert.ok(world.corrections < world.ticks * 0.1, `${world.corrections} corrections in ${world.ticks} ticks`)
  world.chat('stay'); await sleep(300)
  const x = world.bot.x
  await walk(world, [[24, 8]])
  assert.ok(Math.abs(world.bot.x - x) < 0.5, 'should stay put')
  clean(world, logs)
})

test('plans a way out of a dead end, round lava, and up a hill', { timeout: 40000 }, async () => {
  // A deep U-shaped pocket facing away from the friend, with lava along the short way round, then a two-step hill.
  const wall = (x: number, z: number) => (x >= 6 && x < 7 && Math.abs(z - 0.5) < 7) || (x >= -6 && x < 7 && Math.abs(Math.abs(z - 0.5) - 6.5) < 0.6)
  const { world, bot, logs } = await play((x, z) => (wall(x, z) ? 68 : x >= 14 ? 66 : x >= 12 ? 65 : 64), { FOLLOW: 'EmmaTest' }, false, w => {
    for (let x = -9; x <= -7; x++) for (let z = 4; z <= 8; z++) w.special.set(`${x},63,${z}`, 'lava')
  })
  let burned = false
  const watch = setInterval(() => { const b = world.bot; if (world.blockAt(Math.floor(b.x), 63, Math.floor(b.z)) === 'lava') burned = true }, 20)
  world.moveFriend(18, 0.5)
  await until(`arriving (gap ${world.gap().toFixed(1)})`, () => world.gap() < 3.6, 25000)
  clearInterval(watch)
  assert.equal(burned, false, 'walked over lava')
  assert.ok(world.corrections <= 3, `${world.corrections} corrections`)
  assert.equal(bot.map.unknownStates, 0)
  assert.deepEqual(world.commands, [], 'should not have needed to teleport')
  clean(world, logs)
})

test('gets round a wall with no footsteps to follow', { timeout: 40000 }, async () => {
  const { world, logs } = await play((x, z) => (x >= 4 && x < 5 && Math.abs(z) < 4 ? 68 : 64), { FOLLOW: 'EmmaTest' }, false, w => { w.serveMap = false })
  world.moveFriend(14, 0.5)
  await until('getting past the wall', () => world.gap() < 3.6, 25000)
  clean(world, logs)
})

test('teleports when boxed in, and asks for permission if refused', { timeout: 40000 }, async () => {
  const { world, logs } = await play((x, z) => (Math.max(Math.abs(x - 0.5), Math.abs(z - 0.5)) > 1.5 && x < 6 ? 70 : 64), { FOLLOW: 'EmmaTest' })
  world.moveFriend(14, 0.5)
  await until('asking to be made operator', () => world.chats.some(c => c.includes('/op')), 15000)
  world.operator = true; world.send('update_abilities')
  await until('teleport', () => world.gap() < 3.6, 15000)
  assert.deepEqual(world.commands.slice(0, 2), ['/effect "Sparky" slow_falling 45 0 true', '/tp "Sparky" "EmmaTest"'])
  clean(world, logs)
})

test('equips itself only with what it is missing', { timeout: 30000 }, async () => {
  const { world, logs } = await play(undefined, { KIT: 'iron_sword,diamond_boots' }, false, w => { w.operator = true })
  const kit = () => world.commands.filter(c => /^\/(give|replaceitem)/.test(c))
  await until('asking for the kit', () => kit().length >= 2, 12000)
  assert.deepEqual(kit().slice(0, 2), ['/give "Sparky" iron_sword', '/replaceitem entity "Sparky" slot.armor.feet 0 diamond_boots'])
  world.send('inventory_slot', { window_id: 'inventory', slot: 0, item: { network_id: 310, count: 1, metadata: 0, has_stack_id: false, stack_id: undefined, block_runtime_id: 0, extra: { has_nbt: 'false', nbt: undefined, can_place_on: [], can_destroy: [] } } })
  await sleep(4000)
  assert.equal(world.commands.filter(c => c.includes('iron_sword')).length, 1)
  clean(world, logs)
})

test('fortifies a village when asked, saving the land first', { timeout: 60000 }, async () => {
  const { world, bot, logs } = await play(undefined, {}, false, w => {
    w.operator = true
    for (const [x, z] of [[-4, 6], [8, 12], [2, -8]] as const) for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) w.special.set(`${x + i},${64 + j},${z}`, 'oak_stairs')
  })
  world.chat('fortify this village')
  await until('the first wall', () => world.commands.some(c => c.includes('stone_bricks')), 45000)
  const first = world.commands.findIndex(c => c.startsWith('/fill')); const saves = world.commands.filter(c => c.startsWith('/structure save'))
  assert.ok(saves.length >= 1); assert.ok(world.commands.slice(first).every(c => !c.startsWith('/structure')))
  assert.equal(bot.fighting, true)
  clean(world, logs)
})

test('lists what it can do when asked', { timeout: 20000 }, async () => {
  const { world, logs } = await play(undefined, {}, false, w => { w.operator = true })
  await until('greeting', () => world.chats.length === 1)
  world.chat('What can you do?')
  await until('the list', () => world.commands.some(c => c.startsWith('/tellraw "EmmaTest" ')))
  const list = JSON.parse(world.commands.find(c => c.startsWith('/tellraw'))!.replace('/tellraw "EmmaTest" ', '')).rawtext[0].text
  for (const [c] of COMMANDS) assert.ok(list.includes(c), c)
  world.operator = false; world.chat('help')
  await until('the list in chat instead', () => world.chats.some(c => c.includes('fortify')))
  clean(world, logs)
})

test('fights zombies, leaves animals and players alone', { timeout: 20000 }, async () => {
  const { world, bot, logs } = await play()
  world.addMob(20n, 'cow', { x: 2, y: 64, z: 2 })
  world.addMob(21n, 'zombie', { x: 0.5, y: 64, z: 8.5 })
  await until('three hits', () => world.attacks.length >= 3)
  assert.ok(world.attacks.every(id => id === 21n))
  world.send('remove_entity', { entity_id_self: 21n }); await sleep(200)
  const hits = world.attacks.length
  await sleep(700)
  assert.equal(world.attacks.length, hits)
  world.chat("don't fight"); await until('peace', () => !bot.fighting)
  world.addMob(22n, 'skeleton', { x: world.bot.x + 1, y: 64, z: world.bot.z })
  await sleep(700)
  assert.equal(world.attacks.length, hits)
  clean(world, logs)
})

test('backs away from creepers and warns everyone', { timeout: 20000 }, async () => {
  const { world, logs } = await play()
  world.addMob(30n, 'creeper', { x: 0.5, y: 64, z: 3.5 })
  await until('distance', () => Math.hypot(world.bot.x - 0.5, world.bot.z - 3.5) > 5.8)
  assert.equal(world.attacks.length, 0)
  assert.ok(world.chats.some(c => c.includes('Creeper')))
  clean(world, logs)
})

test('respawns after dying', { timeout: 20000 }, async () => {
  const { world, bot, logs } = await play()
  const health = (n: number) => world.send('update_attributes', { runtime_entity_id: 1n, attributes: [{ min: 0, max: 20, current: n, default_min: 0, default_max: 20, default: 20, name: 'minecraft:health', modifiers: [] }] })
  health(0)
  await until('respawn', () => world.actions.includes('respawn'))
  health(20)
  const t = world.ticks
  await until('moving again', () => world.ticks > t + 5)
  assert.equal(bot.world.health, 20)
  clean(world, logs)
})

test("works over the peer-to-peer connection friends' worlds use", { timeout: 30000 }, async () => {
  const { world, logs } = await play(undefined, {}, true)
  world.chat('follow me')
  await walk(world, [[10, 0.5]])
  await until('catching up', () => world.gap() < 3.6)
  clean(world, logs)
})

test('ignores chatter between players and strangers', { timeout: 20000 }, async () => {
  const { world, bot, logs } = await play(undefined, { FRIENDS: 'EmmaTest' })
  await until('greeting', () => world.chats.length === 1)
  world.chat('did you do your homework'); world.chat('follow me', 'Stranger'); await sleep(400)
  assert.equal(world.chats.length, 1); assert.equal(bot.following, null)
  world.chat('hey sparky how are you'); await until('reply', () => world.chats.length === 2)
  clean(world, logs)
})
