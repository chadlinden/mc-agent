// node planner.mjs <fort|venice|mine|garden|azumaya|office|bridge|made> <map file> <plan file> <x> <y> <z> [way the player looks, 0 to 3 from north] [design file, for made]
import { readFileSync, writeFileSync } from 'node:fs'
import { planFort, type Phase } from '../../bedrock/src/fort.ts'
import { findPlace } from '../../bedrock/src/site.ts'
import { planVenice, SIZE } from '../../bedrock/src/venice.ts'
import { findVillage } from '../../bedrock/src/village.ts'
import { planGarden } from './garden.ts'
import { planMine } from './mine.ts'
import { draw, type Design } from './invent.ts'
import { made, PIECES } from './pieces.ts'
import { Volume } from './volume.ts'

const LONGEST = 220
export interface Plan { say: string; phases: Phase[]; spot: { x: number; y: number; z: number }; regions?: { min: number[]; max: number[] }[]; mine?: unknown }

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
  if (!place || place.cost > 8) return 'NOSITE'
  let found = 0 // the search samples every fourth block; this looks at all of them
  for (let x = place.x; x < place.x + SIZE; x++) for (let z = place.z; z < place.z + SIZE; z++) if (builtUp(x, z)) found++
  if (found) return 'NOSITE'
  const c = planVenice(place, 'x')
  return { say: `a city like Venice, ${SIZE} by ${SIZE} blocks, with its middle at ${c.square.x} ${c.square.y} ${c.square.z}`, phases: c.phases.slice(1), spot: c.square }
}

export function encode(map: Volume, plan: Plan): Buffer {
  const creatures = map.draw(plan.phases); const lists = map.changes(plan.phases.length)
  const built = lists.flat().filter(c => !map.isNatural(c.x, c.y, c.z)).length; const count = lists.reduce((s, l) => s + l.length, 0); const body = Buffer.alloc(count * 12); let o = 0
  for (const l of lists) for (const c of l) { body.writeInt32BE(c.x, o); body.writeInt32BE(c.z, o + 4); body.writeInt16BE(c.y, o + 8); body.writeUInt16BE(c.id, o + 10); o += 12 }
  const head = Buffer.from(JSON.stringify({ say: plan.say, spot: plan.spot, box: map.drawnBox(), regions: plan.regions, mine: plan.mine, count, built, creatures, palette: map.palette, phases: plan.phases.map((p, i) => ({ name: p.name, count: lists[i]!.length })) }))
  const n = Buffer.alloc(4); n.writeUInt32BE(head.length); return Buffer.concat([n, head, body])
}

const PLANNERS = { fort, venice, mine: planMine, garden: planGarden, ...PIECES }
if (process.argv[2]! in PLANNERS || process.argv[2] === 'made') {
  const [, , what, input, output, x, y, z, look, file] = process.argv; const map = Volume.read(readFileSync(input!))
  const design = what === 'made' ? JSON.parse(readFileSync(file!, 'utf8')) as Design : null
  const plan = (design ? made(design, await draw(design.code)) : PLANNERS[what as keyof typeof PLANNERS])(map, { x: Number(x), y: Number(y), z: Number(z) }, Number(look ?? 0))
  if (typeof plan === 'string') console.log(JSON.stringify({ problem: plan }))
  else { writeFileSync(output!, encode(map, plan)); console.log(JSON.stringify({ ok: true })) }
}
