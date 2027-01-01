// node planner.mjs <fort|venice|mine|garden|azumaya|office|bridge|made> <map file> <plan file> <x> <y> <z> [way the player looks, 0 to 3 from north] [design file, or empty] [the words used, for a bridge]
import { note } from './log.ts'
import { readFileSync, writeFileSync } from 'node:fs'
import { planFort, type Phase } from '../../bedrock/src/fort.ts'
import { findPlace } from '../../bedrock/src/site.ts'
import { planVenice, SIZE } from '../../bedrock/src/venice.ts'
import { findVillage } from '../../bedrock/src/village.ts'
import { planGarden } from './garden.ts'
import { blend } from './ground.ts'
import { planMine } from './mine.ts'
import { draw, drawn, type Design } from './invent.ts'
import { bridge, made, PIECES } from './pieces.ts'
import { Volume } from './volume.ts'

const LONGEST = 220
export interface Plan { say: string; phases: Phase[]; spot: { x: number; y: number; z: number }; regions?: { min: number[]; max: number[] }[] | 'tiles'; sites?: unknown; trials?: unknown[]; moves?: unknown[]; mine?: unknown; frame?: { min: number[]; max: number[] } }

export function fort(map: Volume, near: { x: number; y: number; z: number }, _look?: number): Plan | string {
  const v = findVillage(map as never, near, Math.floor(Math.min(map.size[0]!, map.size[2]!) / 2) - 24)
  if (!v || v.blocks < 40) return "I don't see a village here. Stand in the middle of one and ask me again."
  const [w, d] = [v.maxX - v.minX, v.maxZ - v.minZ]
  if (w > LONGEST || d > LONGEST) return `This place is ${w} by ${d} blocks, too big for me to wall in one go.`
  const f = planFort(map as never, v, 'x')
  const g = f.gates[0]!
  return { say: `a wall ${f.box.maxX - f.box.minX + 1} by ${f.box.maxZ - f.box.minZ + 1} blocks around this village, with four towers, four gates, lights and golems`, phases: f.phases.slice(1), spot: { x: g.x, y: g.y, z: g.z + 6 } }
}

export function venice(map: Volume, near: { x: number; y: number; z: number }, _look?: number): Plan | string {
  const TALL = 125 // the land search only sees up to 130, so a mountain would look like a plateau there
  const builtUp = (x: number, z: number) => { for (let y = TALL; y < TALL + 6; y++) if (map.known(x, y, z) && !/^(air|\w+_(log|leaves)|vine)$/.test(map.name(x, y, z))) return true; for (let y = Math.max(map.min[1]!, 50); y < map.min[1]! + map.size[1]!; y++) if (!map.isNatural(x, y, z)) return true; return false }
  const reach = Math.floor(Math.min(map.size[0]!, map.size[2]!) / 2) - 1
  const place = findPlace(map as never, near, reach, SIZE, builtUp)
  if (!place || place.cost > 30) return 'NOSITE'
  let found = 0 // the search samples every fourth block; this looks at all of them
  for (let x = place.x; x < place.x + SIZE; x++) for (let z = place.z; z < place.z + SIZE; z++) if (builtUp(x, z)) found++
  if (found) return 'NOSITE'
  const c = planVenice(place, 'x'); const phases = c.phases.slice(1); phases.splice(1, 0, blend(map, place.x, place.z, place.x + SIZE - 1, place.z + SIZE - 1, place.y))
  return { say: `a city like Venice, ${SIZE} by ${SIZE} blocks, with its middle at ${c.square.x} ${c.square.y} ${c.square.z}`, phases, spot: c.square, frame: { min: [place.x, place.y, place.z], max: [place.x + SIZE - 1, place.y + 45, place.z + SIZE - 1] } }
}

export function encode(map: Volume, plan: Plan): Buffer {
  const creatures = map.draw(plan.phases); const lists = map.changes(plan.phases.length)
  const built = lists.flat().filter(c => !map.isNatural(c.x, c.y, c.z)).length; const count = lists.reduce((s, l) => s + l.length, 0); const body = Buffer.alloc(count * 12); let o = 0
  for (const l of lists) for (const c of l) { body.writeInt32BE(c.x, o); body.writeInt32BE(c.z, o + 4); body.writeInt16BE(c.y, o + 8); body.writeUInt16BE(c.id, o + 10); o += 12 }
  const head = Buffer.from(JSON.stringify({ say: plan.say, spot: plan.spot, box: map.drawnBox(), regions: plan.regions === 'tiles' ? map.drawnTiles() : plan.regions, sites: plan.sites, trials: plan.trials, moves: plan.moves, mine: plan.mine, frame: plan.frame, count, built, creatures, palette: map.palette, phases: plan.phases.map((p, i) => ({ name: p.name, count: lists[i]!.length })) }))
  const n = Buffer.alloc(4); n.writeUInt32BE(head.length); return Buffer.concat([n, head, body])
}

/** A design from the library, with what its switches should do. */
const ready = async (d: Design) => { const { ops, trials } = await drawn(d.code); return made({ say: d.say, trials, moves: d.moves }, ops) }
const PLANNERS = { fort, venice, mine: planMine, garden: planGarden, ...PIECES }
if (/(main|planner)\.(ts|mjs)$/.test(process.argv[1] ?? '') && (process.argv[2]! in PLANNERS || process.argv[2] === 'made' || process.argv[2] === 'bridge')) {
  const [, , what, input, output, x, y, z, look, file, words] = process.argv; const map = Volume.read(readFileSync(input!))
  const design = file ? JSON.parse(readFileSync(file, 'utf8')) as Design : null; const from = { x: Number(x), y: Number(y), z: Number(z) }; const way = Number(look ?? 0)
  const plan = what === 'bridge' ? await bridge(map, from, way, words, design ?? undefined, design ? gap => draw(design.code, gap) : undefined) : (design ? await ready(design) : PLANNERS[what as keyof typeof PLANNERS])(map, from, way)
  note(typeof plan === 'string' ? 'NO PLAN' : 'PLANNED', `${what}${design ? ` (${design.name})` : ''} at ${x} ${y} ${z}: ${typeof plan === 'string' ? plan : plan.say}`)
  if (typeof plan === 'string') console.log(JSON.stringify({ problem: plan }))
  else { writeFileSync(output!, encode(map, plan)); console.log(JSON.stringify({ ok: true })) }
}
