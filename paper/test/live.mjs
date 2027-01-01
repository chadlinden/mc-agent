// A pretend player for the throwaway server started by live.sh. Usage: node live.mjs <folder holding mineflayer> <script name>
import { createRequire } from 'node:module'
import { appendFileSync } from 'node:fs'
const mineflayer = createRequire(process.argv[2] + '/')('mineflayer')
const bot = mineflayer.createBot({ host: '127.0.0.1', port: 25599, username: 'Tester', auth: 'offline', version: '1.21.9' })
const log = t => { console.log(new Date().toISOString().slice(11, 19), t) }
const wait = ms => new Promise(r => setTimeout(r, ms))
let heard = []
bot.on('messagestr', m => { if (m.includes('<Sparky>') || /Teleported|has the following/.test(m)) { heard.push(m); log(m) } })
bot.on('error', e => log('ERROR ' + e.message)); bot.on('kicked', r => { log('KICKED ' + JSON.stringify(r)); process.exit(1) })
const hear = async (re, secs) => { for (let i = 0; i < secs * 4; i++) { const m = heard.find(h => re.test(h)); if (m) return m; await wait(250) } throw new Error(`never heard ${re}`) }
const say = async (t, re, secs = 20) => { heard = []; log('> ' + t); bot.chat(t); return re ? hear(re, secs) : null }
const golem = () => Object.values(bot.entities).filter(e => e.name === 'iron_golem').sort((a, b) => a.position.distanceTo(bot.entity.position) - b.position.distanceTo(bot.entity.position))[0]
const scripts = {
  async body() {
    await say('sparky what can you do', /take me there/)
    await say('sparky follow me', /Right behind/); await wait(2500); const g = golem(); log(`sparky is ${g ? g.position.distanceTo(bot.entity.position).toFixed(1) : 'MISSING'} away`)
    const far = () => golem()?.position.distanceTo(bot.entity.position).toFixed(1)
    bot.chat('/fill 1000 199 1000 1060 199 1060 stone'); bot.chat('/tp @s 1005 200 1005'); await wait(1500); bot.chat('/fill 1000 199 1000 1060 199 1060 stone'); bot.chat('/tp @s 1005 200 1005'); await wait(5000); log(`after a long jump: ${far()}`)
    bot.chat('/tp @s 1020 200 1005'); await wait(5000); log(`after I moved 15: ${far()}`)
    bot.chat('/time set midnight'); bot.chat('/effect give @s resistance 600 5'); bot.chat('/summon zombie 1026 200 1008 {Tags:["t"],PersistenceRequired:1b}'); bot.chat('/summon creeper 1030 200 1015 {NoAI:1b,PersistenceRequired:1b}'); await wait(800); const there = () => Object.values(bot.entities).filter(e => ['zombie', 'creeper'].includes(e.name)).map(e => e.name).join(); log('monsters: ' + there()); await wait(9000); log('monsters left: ' + there())
    await say('sparky stay', /wait here/); await wait(500); const s = golem().position.clone(); bot.chat('/tp @s ~8 ~ ~'); await wait(3000); log(`moved while told to stay: ${golem()?.position.distanceTo(s).toFixed(1)}`)
    await say('sparky build me a rocket', /./)
  },
  async fight() {
    const ask = async sel => { heard = []; bot.chat(`/execute store result score n t if entity ${sel}`); bot.chat('/scoreboard players get n t'); await wait(700) ; return lastGet }
    let lastGet = '?'; bot.on('messagestr', m => { const g = m.match(/n has (\d+) \[t\]/); if (g) lastGet = g[1] })
    for (const c of ['/gamerule doMobSpawning false', '/scoreboard objectives add t dummy', '/time set midnight', '/difficulty easy', '/tp @s 1020 200 1005', '/kill @e[type=!player]']) { bot.chat(c); await wait(400) }
    await say('sparky follow me', /Right behind/); await wait(1500)
    bot.chat('/summon zombie 1027 200 1008 {Tags:["z"],PersistenceRequired:1b}'); bot.chat('/summon creeper 1029 200 1012 {Tags:["c"],NoAI:1b,PersistenceRequired:1b}'); bot.chat('/summon cow 1022 200 1004 {Tags:["w"]}'); await wait(600)
    log(`before: zombie ${await ask('@e[tag=z]')}, creeper ${await ask('@e[tag=c]')}, cow ${await ask('@e[tag=w]')}`); await wait(8000)
    log(`after: zombie ${await ask('@e[tag=z]')}, creeper ${await ask('@e[tag=c]')}, cow ${await ask('@e[tag=w]')}`)
    await say("sparky don't fight", /won't fight/); bot.chat('/summon zombie 1024 200 1008 {Tags:["y"],NoAI:1b,PersistenceRequired:1b}'); await wait(5000); log(`told not to fight, zombie ${await ask('@e[tag=y]')}`); await say('sparky fight', /your back/); await wait(6000); log(`told to fight, zombie ${await ask('@e[tag=y]')}`)
  },
  async venice() {
    await say('make a city like venice sparky', /yes|couldn't|wrong/, 400)
    await say('sparky yes', /All done|problem|busy/, 900); await say('sparky check it', /Every block|Fixed|problem/, 300)
    await say('sparky what have you built', /Venice/); await say('sparky take me there'); await wait(3000); log('now at ' + bot.entity.position.floored())
  },
  async mine() {
    bot.chat('/gamemode creative'); bot.chat('/gamerule doMobSpawning false'); await wait(500); let r = await say('sparky establish a mining town', /sparky yes|Try|wrong/, 300)
    for (const [x, z] of [[400, 0], [0, 400], [-400, 0], [0, -400], [700, 700], [-700, 700]]) { if (/sparky yes/.test(r)) break; r = await say(`sparky establish a mining town at ${x} ${z}`, /sparky yes|Try|wrong/, 300) }
    if (!/sparky yes/.test(r)) return; await say('sparky yes', /starting to dig|problem/, 900); await say('sparky take me to the mine'); await wait(6000)
    for (let i = 0; i < +(process.argv[4] ?? 14); i++) { await wait(10000); const c = Object.values(bot.entities).find(e => /chest_minecart/.test(e.name)); await say("sparky how's the mine", /Found so far|no mine/); if (c) log('cart in view at ' + c.position.floored()) }
    await say('sparky stop mining', /picks/)
  },
  async watch() { bot.chat('/gamemode creative'); for (let i = 0; i < 9; i++) { await say("sparky how's the mine", /Found so far|no mine/); await wait(5000) } },
  async twice() { // plan, build, undo and plan again: the same count means the land really went back
    bot.chat('/gamemode creative'); bot.chat('/gamerule doMobSpawning false'); const [x, z] = [process.argv[4], process.argv[5]]; const plan = () => say(`sparky establish a mining town at ${x} ${z}`, /sparky yes|Try|wrong/, 300)
    await plan(); await say('sparky yes', /starting to dig|problem/, 600); await wait(15000); await say("sparky how's the mine", /Found so far/); await say('sparky undo', /sparky yes|nothing/); await say('sparky yes', /back how it was|problem/, 200); await plan(); await say('sparky no', /never mind/)
  },
  async garden() {
    bot.chat('/gamemode creative'); bot.chat('/gamerule doMobSpawning false'); await wait(500); let r = await say('sparky make a zen garden', /sparky yes|Try|wrong/, 300)
    for (const [x, z] of [[-504, 85], [400, 0], [0, 400], [-400, 0], [0, -400], [700, 700], [-700, 700], [900, 0]]) { if (/sparky yes/.test(r)) break; r = await say(`sparky make a zen garden at ${x} ${z}`, /sparky yes|Try|wrong/, 300) }
    if (!/sparky yes/.test(r)) return; await say('sparky yes', /All done|problem/, 600); await wait(2000); await say('sparky check it', /Every block|Fixed|problem/, 200); bot.chat('/say visiting'); await say('sparky take me to the garden'); await wait(5000); log('at ' + bot.entity.position.floored())
    await say('okay sparky, now give me an azumaya here', /sparky yes|can't fit|wrong/, 200); await say('sparky yes', /All done|problem|Yes to what/, 200)
    await say('all right spark, now give me an office building', /sparky yes|can't fit|wrong/, 200); await say('sparky yes', /All done|problem|Yes to what/, 200)
    await say('sparky build me a lighthouse here', /sparky yes|can't fit|couldn't|wrong/, 700); await say('sparky yes', /All done|problem|Yes to what/, 200); await say('sparky check it', /Every block|Fixed|problem/, 100)
    await say('sparky what have you built', /./); await wait(1500); await say('sparky take me to the office'); await wait(3000); log('at ' + bot.entity.position.floored()); await say('sparky what can you do', /take me there/)
    await say('sparky undo', /sparky yes/); await say('sparky yes', /back how it was|problem/, 100)
  },
  async known() { bot.chat('/gamemode creative'); bot.chat('/tp @s 0 120 0'); await wait(6000); await say('spark now build me a lighthouse at -441 103', /sparky yes|can't fit|wrong|never built/, 100); await say('sparky yes', /All done|problem|Yes to what/, 100); await say('sparky undo', /sparky yes|nothing/); await say('sparky yes', /back how it was|problem/, 100) },
  async photos() {
    bot.chat('/gamemode creative'); bot.chat('/gamerule doMobSpawning false'); bot.chat('/time set day'); let r = ''
    for (const [x, z] of [[-504, 85], [-441, 103], [400, 0], [0, 400], [-400, 0]]) { r = await say(`sparky give me an office building at ${x} ${z}`, /sparky yes|can't fit|wrong/, 200); if (/sparky yes/.test(r)) break }
    await say('sparky yes', /took a picture|didn't come out|can't take/, 100); await say('sparky take me to the office'); await wait(4000); await say('sparky take a picture', /took a picture|didn't come out|can't take/, 60)
    bot.chat('/fill ~-20 ~40 ~-3 ~20 ~40 ~-30 stone'); bot.chat('/fill ~-20 ~40 ~-31 ~20 ~40 ~-34 grass_block'); bot.chat('/fill ~-20 ~40 ~3 ~20 ~40 ~-4 grass_block'); bot.chat('/fill ~-20 ~40 ~-5 ~20 ~40 ~-30 air'); bot.chat('/tp @s ~ ~41 ~ 180 0'); await wait(1500)
    r = await say('sparky build a bridge', /sparky yes|water|gap|built|far|see/, 60); if (/sparky yes/.test(r)) await say('sparky yes', /took a picture|didn't come out/, 60)
  },
  async rough() {
    bot.chat('/gamemode creative'); bot.chat('/gamerule doMobSpawning false'); bot.chat('/time set day'); await wait(500)
    for (const what of ['make a zen garden', 'give me a water tower', 'establish a mining town']) { const r = await say(`sparky ${what} at 1377 1070`, /sparky yes|room|built|wrong|make out/, 400); if (!/sparky yes/.test(r)) continue; await say('yes', /took a picture|didn't come out|problem/, 300); await say('sparky check it', /Every block|Fixed/, 100); await say('sparky undo', /sparky yes/); await say('sparky yes', /back how it was|problem/, 100) }
    bot.chat('/tp @s -441 80 103 180 0'); await wait(4000); bot.chat('/fill ~-12 70 ~-1 ~12 70 ~3 grass_block'); bot.chat('/fill ~-12 70 ~-45 ~12 70 ~-40 grass_block'); bot.chat('/fill ~-12 66 ~-39 ~12 90 ~-21 air'); bot.chat('/fill ~-12 66 ~-20 ~12 90 ~-2 air'); bot.chat('/tp @s -441 71 103 180 0'); await wait(2000)
    for (const what of ['railroad bridge and trellis', 'stone arch bridge']) { const r = await say(`sparky build a ${what}`, /sparky yes|water|gap|built|see|couldn't|wrong/, 700); if (!/sparky yes/.test(r)) continue; await say('sparky yes', /took a picture|didn't come out|problem/, 100); await say('sparky undo', /sparky yes/); await say('sparky yes', /back how it was|problem/, 60) }
  },
  async arch() { bot.chat('/gamemode creative'); bot.chat('/tp @s -441 71 103 180 0'); await wait(4000); const r = await say('sparky build a stone arch bridge', /sparky yes|water or|built in|can't see|couldn't|wrong/, 700); if (/sparky yes/.test(r)) await say('sparky yes', /took a picture|didn't come out|problem/, 100) },
  async city() { // node live.mjs <dir> city <x> <y> <z> <words...>
    const [x, y, z, ...words] = process.argv.slice(4); bot.chat('/gamemode creative'); bot.chat('/gamerule doMobSpawning false'); bot.chat('/time set day'); await wait(500); bot.chat(`/tp @s ${x} ${y} ${z}`); await wait(8000)
    const r = await say('sparky ' + words.join(' '), /"sparky yes"|couldn't finish|went wrong|open space/, 2400); if (!/sparky yes/.test(r)) return
    await say('sparky yes', /All done|problem/, 1800); await say('sparky check it', /Every block|Fixed|problem/, 600); await wait(170000)
  },
  async sure() { // -y builds without asking; without it he still asks; undo takes it too
    bot.chat('/gamemode creative'); bot.chat('/tp @s 6383 82 2607'); await wait(8000)
    await say('sparky generate a water tower -y', /All done|sparky yes|problem|wrong|fit/, 200); await say('sparky undo -y', /back how it was|sparky yes|problem/, 100)
    await say('sparky "a water tower"', /sparky yes|Saving|wrong|fit/, 100); await say('sparky no', /never mind/); await say('sparky spawn a water tower —y', /All done|sparky yes|problem|wrong|fit/, 200); await say('sparky undo', /sparky yes|back how/); await say('sparky yes', /back how it was|problem/, 100)
  },
  async long() { // orders too long for chat: from a book, a small file, a missing file, and one over the limit (stopped once the plan is in)
    const { writeFileSync, rmSync } = await import('node:fs'); const file = process.argv[4]; bot.chat('/gamemode creative'); bot.chat('/clear'); await wait(1500)
    await say('sparky build my book', /don't see a book/); bot.chat('/give @s written_book[written_book_content={title:"a",author:"b",pages:["a classic water","tower, please"]}]'); await wait(1500)
    await say('sparky build my book', /sparky yes|wrong|fit/, 100); await say('sparky no', /never mind/)
    rmSync(file, { force: true }); await say('sparky build my prompt', /is empty/); writeFileSync(file, 'one\n\nsmall lighthouse\n'); await say('sparky build my prompt', /sparky yes|wrong|fit/, 100); await say('sparky no', /never mind/)
    writeFileSync(file, 'A harbor town with these parts.\n' + '- **Docks**: wooden piers with cranes, 100 200 boats and a fish market\n- **Lighthouse**: red and white\n'.repeat(150) + 'THE END'); await say('sparky build my prompt', /The plan|wrong|couldn't/, 300); await say('sparky stop building', /stopped planning/); await wait(1500)
  },
  async machines() { // node live.mjs <dir> machines <names...>: with test/fake-claude.mjs as the "claude" in the config, so it costs nothing
    bot.chat('/gamemode creative'); bot.chat('/gamerule doMobSpawning false'); let i = 0
    for (const name of process.argv.slice(4)) { bot.chat(`/tp @s ${[300, -300, 0, 0][i % 4] + (i >> 2) * 300} 130 ${[0, 0, 300, -300][i % 4]} ${i % 4 * 90} 0`); i++; await wait(5000); try { await say(`sparky build machine ${name} -y`, /I tested|the way they should|couldn't work out|wrong|room|sparky yes/, 200) } catch (e) { log(e.message) } }
  },
  async dump() { // node live.mjs <dir> dump x0 y0 z0 x1 y1 z1 [name part]: what's really there
    const [a, b, c, d, e, f] = process.argv.slice(4, 10).map(Number); bot.chat('/gamemode creative'); bot.chat(`/tp @s ${a} ${e + 12} ${c}`); await wait(5000); const { Vec3 } = createRequire(process.argv[2] + '/')('vec3')
    for (let y = b; y <= e; y++) for (let x = a; x <= d; x++) for (let z = c; z <= f; z++) { const q = bot.blockAt(new Vec3(x, y, z)); if (q && q.name !== 'air') log(`${x} ${y} ${z} ${q.name} ${JSON.stringify(q.getProperties())}`) }
  },
  async orders() { // node live.mjs <dir> orders <file with one order per line>: each built in a fresh spot, with whatever "claude" the config names
    const { readFileSync } = await import('node:fs'); bot.chat('/gamemode creative'); bot.chat('/gamerule doMobSpawning false'); let i = 0
    for (const o of readFileSync(process.argv[4], 'utf8').split('\n').filter(Boolean)) { bot.chat(`/tp @s ${1000 + i * 300} 130 1000 180 0`); i++; await wait(6000); try { await say(o, /I tested|the way they should|couldn't work out|went wrong|find room|"sparky yes"/, 2400) } catch (e) { log(e.message) } }
  },
  async undo() { await say('sparky undo', /yes|nothing/); await say('sparky yes', /back how it was|problem/, 300); await wait(1500) },
  async again() { await say('sparky fortify this village', /yes|don't see|wrong|too big/, 200); await say('sparky no', /never mind/) },
  async fort() {
    bot.chat('/locate structure minecraft:village_plains'); const m = await new Promise(r => bot.on('messagestr', t => /nearest/.test(t) && r(t))); const [x, z] = m.match(/\[(-?\d+), ~, (-?\d+)\]/).slice(1); log('village at ' + x + ' ' + z)
    bot.chat(`/tp @s ${x} 120 ${z}`); bot.chat('/gamemode creative'); await wait(6000); bot.chat(`/execute positioned ${x} 0 ${z} positioned over motion_blocking run tp @s ~ ~ ~`); await wait(3000)
    const r = await say('sparky fortify this village', /yes|don't see|wrong|too big/, 200); if (!/yes/.test(r)) return
    await say('sparky yes', /All done|problem/, 600); await say('sparky check it', /Every block|Fixed|problem/, 200)
  },
}
bot.once('spawn', async () => { try { await wait(1500); await scripts[process.argv[3]](); log('SCRIPT DONE') } catch (e) { log('FAILED ' + e.message) } bot.quit(); setTimeout(() => process.exit(), 500) })
