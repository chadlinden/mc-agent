// node city.mjs <map file> <plan file> <folder for designs> <block list> <claude program> <model> <x> <y> <z> <what was asked for>
// Plans a whole place: surveys the land, asks Claude for a master plan and a design for each building, then fits it all together with roads.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Phase } from '../../bedrock/src/fort.ts'
import { column } from './ground.ts'
import { ask, drawn as sketch, invent, MACHINE, REDSTONE, slug, SYSTEM, type Design } from './invent.ts'
import { note } from './log.ts'
import { encode, type Plan } from './main.ts'
import { fit, type Boxes, type Rect, type Trial } from './pieces.ts'
import { ROADS, layRoad, type RoadStyle } from './road.ts'
import { Volume } from './volume.ts'

export type Need = 'water' | 'high' | 'flat' | 'any'
export interface Site { name: string; what: string; need: Need; x: number; z: number; wide: number; deep: number; tall: number; front: 'north' | 'east' | 'south' | 'west' }
export interface Master { name: string; say: string; style: string; road: RoadStyle; sites: Site[]; links: [number, number][]; fill: { name: string; what: string; count: number; wide: number; deep: number; tall: number }[] }
const CELL = 16; type P = { x: number; y: number; z: number }
const LOOK = { south: 0, west: 1, north: 2, east: 3 } as const // which way to turn a design so its front faces there

/** The land in squares of 16 blocks: how high, and whether it's water or already built on. */
export function survey(map: Volume, near: P) {
  const reach = Math.floor((Math.min(map.size[0]!, map.size[2]!) / 2 - 8) / CELL); const cells = new Map<string, { h: number; wet: number; built: boolean }>()
  for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) {
    const hs: number[] = []; let wet = 0; let built = false; for (let a = 2; a < CELL; a += 4) for (let b = 2; b < CELL; b += 4) { const [x, z] = [near.x + i * CELL - 8 + a, near.z + j * CELL - 8 + b]; const c = column(map, x, z); if (!c) continue; hs.push(c.top); if (c.wet) wet++; for (let h = c.g - 1; h < c.top + 12; h++) if (!map.isNatural(x, h, z)) built = true }
    if (hs.length > 8) cells.set(`${i},${j}`, { h: hs.sort((p, q) => p - q)[hs.length >> 1]!, wet: wet / hs.length, built })
  }
  const row = (j: number) => Array.from({ length: 2 * reach + 1 }, (_, k) => { const c = cells.get(`${k - reach},${j}`); return (c ? `${c.h}${c.wet > 0.5 ? '~' : c.wet > 0.1 ? '-' : ''}${c.built ? '#' : ''}` : '?').padStart(5) }).join('')
  const text = `Columns are x = ${-reach * CELL} to ${reach * CELL}, step ${CELL} (west to east). Rows are z, north to south.\n` + Array.from({ length: 2 * reach + 1 }, (_, k) => `z=${String((k - reach) * CELL).padStart(5)} |${row(k - reach)}`).join('\n'); return { cells, reach, text }
}
type Survey = ReturnType<typeof survey>

/** Places for something, best first and well apart: on the shore, up high, or level, near where the plan wanted it. */
export function spotFor(s: Survey, site: { x: number; z: number; need: Need; wide: number; deep: number }, taken: { x: number; z: number; r: number }[], anywhere = false) {
  const [ci, cj] = [Math.round(site.x / CELL), Math.round(site.z / CELL)]; const n = Math.max(1, Math.round(Math.max(site.wide, site.deep) / 2 / CELL)); const all: { x: number; z: number; cost: number }[] = []; const lim = s.reach - n
  for (let i = -lim; i <= lim; i++) for (let j = -lim; j <= lim; j++) {
    const far = Math.hypot(i - ci, j - cj); if (!anywhere && far > (site.need === 'water' || site.need === 'high' ? 12 : 5)) continue; const part = []; for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) part.push(s.cells.get(`${i + a},${j + b}`)); if (part.some(c => !c) || part.filter(c => c!.built).length > part.length * 0.25) continue
    if (taken.some(t => Math.hypot(t.x - i * CELL, t.z - j * CELL) < t.r + Math.max(site.wide, site.deep) / 2 + 10)) continue
    const hs = part.map(c => c!.h); const wet = part.reduce((q, c) => q + c!.wet, 0) / part.length; const mean = hs.reduce((q, h) => q + h, 0) / hs.length; const rough = Math.max(...hs) - Math.min(...hs)
    const cost = far * 2.2 + rough * 0.5 + (site.need === 'water' ? Math.abs(wet - 0.5) * 60 : wet * 40) - (site.need === 'high' ? mean * 0.9 : 0); all.push({ x: i * CELL, z: j * CELL, cost })
  }
  const best: typeof all = []; for (const p of all.sort((a, b) => a.cost - b.cost)) if (best.length < 12 && best.every(q => Math.hypot(p.x - q.x, p.z - q.z) > 24)) best.push(p); return best
}

const PLANNER = `You are the master planner for a Minecraft Java world. A player asks for a whole place. You decide what it is made of and where each part goes on the real land around them. Others will then design each building from your description, so describe each one so vividly and exactly that it can be drawn from your words alone.
You get a survey: the ground height of every square of 16 blocks, with ~ for water, - for partly water (a shore), # for something already built (never plan anything there) and ? for unknown. The player stands at x = 0, z = 0. North is -z, east is +x.
Give 4 to 12 sites, more only for a long request: the important, one-of-a-kind buildings, including every single thing the player asked for by name; when they list more than that, gather the smaller things into the sites and ordinary buildings they belong to, and say so in each "what" so that none is lost. Put each where the land suits it: need "water" for anything on a shore (its spot should be half water), "high" for hilltops and mountains, "flat" for big level things, "any" for the rest. x and z are the middle of the site. Keep sites at least 20 blocks apart, edge to edge, and within the survey. wide and deep are at most 63 each and tall at most 85; make the main ones big (45 to 63) and give the others room. front is the side with the entrance; face it toward the middle of the place.
links joins sites by road, by their position in your list (0 is the first): join them all into one network, with no more than sites + 2 links.
fill is 2 to 5 kinds of ordinary buildings (homes, shops, offices, parks, whatever suits) that line the roads, with how many of each: 8 to 24 in all, each 9 to 25 blocks wide and deep.
style is a short guide that every designer will follow, so that everything looks like one place: era, mood, shapes, and 5 to 8 exact Minecraft block names to build with, and what lights it. road is the kind of road that suits it.
In every "what", say its purpose, overall shape, main parts, materials, height and what is inside. Be ambitious and specific. name is two to four words. say is under 90 characters and starts with "a" or "an".`
const size = { type: 'integer', minimum: 9, maximum: 63 }; const text = { type: 'string' }; const obj = (properties: Record<string, unknown>) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties })
const PLAN_SCHEMA = obj({ name: text, say: text, style: text, road: { type: 'string', enum: Object.keys(ROADS) }, sites: { type: 'array', minItems: 1, maxItems: 12, items: obj({ name: text, what: text, need: { type: 'string', enum: ['water', 'high', 'flat', 'any'] }, x: { type: 'integer' }, z: { type: 'integer' }, wide: size, deep: size, tall: { type: 'integer', minimum: 4, maximum: 85 }, front: { type: 'string', enum: ['north', 'east', 'south', 'west'] } }) }, links: { type: 'array', items: { type: 'array', minItems: 2, maxItems: 2, items: { type: 'integer' } } }, fill: { type: 'array', maxItems: 6, items: obj({ name: text, what: text, count: { type: 'integer', minimum: 1, maximum: 12 }, wide: { type: 'integer', minimum: 7, maximum: 27 }, deep: { type: 'integer', minimum: 7, maximum: 27 }, tall: { type: 'integer', minimum: 3, maximum: 70 } }) } })

export interface Makers { plan: (survey: string) => Promise<Master>; design: (what: string, size: string) => Promise<{ say: string; ops: Boxes; trials?: Trial[]; moves?: [number, number, number][] }>; tell: (text: string) => void }
/** Puts a whole place together. The makers do the imagining; everything here is arithmetic. */
export async function raise(map: Volume, near: P, makers: Makers): Promise<Plan & Record<string, unknown> | string> {
  const s = survey(map, near); makers.tell("I've mapped the land. Now I'm drawing up a master plan."); const m = await makers.plan(s.text)
  makers.tell(`The plan: ${m.say}. It has ${m.sites.map(q => q.name).join(', ')}, and a town around them.`); makers.tell(`Now I'm designing ${m.sites.length + m.fill.length} different buildings. This is the slow part.`)
  const jobs = [...m.sites, ...m.fill]; const drawn: (Awaited<ReturnType<Makers['design']>> | null)[] = Array(jobs.length).fill(null); let next = 0; let done = 0
  await Promise.all(Array.from({ length: 4 }, async () => { while (next < jobs.length) { const i = next++; const j = jobs[i]!; try { drawn[i] = await makers.design(j.what, `at most ${j.wide} blocks wide (u from -${j.wide >> 1} to ${j.wide >> 1}), ${j.deep} deep (v from -${j.deep >> 1} to ${j.deep >> 1}) and ${j.tall} tall. Use most of that space`) } catch (e) { makers.tell(`I couldn't work out the ${j.name}, so I'm leaving it out.`); note('ERROR', `${j.name}: ${String(e)}`) } done++; if (done % 4 === 0 && done < jobs.length) makers.tell(`${done} of ${jobs.length} designed.`) } }))

  // ---- the main buildings, each on land that suits it
  const taken: { x: number; z: number; r: number }[] = []; const used: Rect[] = []; const shaping: Phase[] = []; const building: Phase[] = []; const doors: (P | null)[] = []; const sites: { name: string; min: number[]; max: number[]; front: number[] }[] = []
  const trials: unknown[] = []; const moves: unknown[] = []
  const put = (d: Awaited<ReturnType<Makers['design']>>, name: string, at: { x: number; z: number }, look: number, roam: number, wet: boolean, slope: number, gap = 2) => {
    const p = fit(d, map, { x: at.x, y: near.y, z: at.z }, look, { roam, used, wet, slope, gap, keepOff: near }); if (typeof p === 'string') return null
    shaping.push(...p.phases.filter(q => q.name === 'shaping the land')); building.push({ name, orders: p.phases.filter(q => q.name !== 'shaping the land').flatMap(q => q.orders) }); used.push({ x0: p.frame.min[0]! - 1, z0: p.frame.min[2]! - 1, x1: p.frame.max[0]! + 1, z1: p.frame.max[2]! + 1 }); if (p.trials) { trials.push(...(p.trials as Trial[]).map(t => ({ ...t, name: `${name}, ${t.name}` }))); moves.push(...p.moves!) } return p
  }
  const order = m.sites.map((_, i) => i).sort((a, b) => 'water high flat any'.split(' ').indexOf(m.sites[a]!.need) - 'water high flat any'.split(' ').indexOf(m.sites[b]!.need))
  for (const i of order) {
    const q = m.sites[i]!; const d = drawn[i]; doors[i] = null; if (!d) continue; let p: ReturnType<typeof put> = null; for (const any of [false, true]) for (const spot of spotFor(s, q, taken, any)) p ??= put(d, q.name, { x: near.x + spot.x, z: near.z + spot.z }, LOOK[q.front], 20, q.need === 'water', 14, 14)
    if (!p) { makers.tell(`There's no good place for the ${q.name}, so I'm leaving it out.`); continue }
    taken.push({ x: (p.frame.min[0]! + p.frame.max[0]!) / 2 - near.x, z: (p.frame.min[2]! + p.frame.max[2]!) / 2 - near.z, r: Math.max(q.wide, q.deep) / 2 }); doors[i] = p.spot; sites.push({ name: q.name, min: p.frame.min, max: p.frame.max, front: [p.spot.x, p.spot.z] })
  }
  if (!sites.length) return "I couldn't fit any of it on the land here. Try somewhere with more open space."
  // ---- roads, then the ordinary buildings along them
  makers.tell('Laying out the roads.'); const live = doors.map((d, i) => (d ? i : -1)).filter(i => i >= 0); const links = m.links.filter(([a, b]) => a !== b && doors[a] && doors[b]); const group = new Map(live.map(i => [i, i])); const root = (i: number): number => (group.get(i) === i ? i : root(group.get(i)!))
  for (const [a, b] of links) group.set(root(a), root(b)); for (const i of live) if (root(i) !== root(live[0]!)) { const [a, b] = live.filter(q => root(q) !== root(i)).map(q => [i, q] as [number, number]).sort((x, y) => Math.hypot(doors[x[0]]!.x - doors[x[1]]!.x, doors[x[0]]!.z - doors[x[1]]!.z) - Math.hypot(doors[y[0]]!.x - doors[y[1]]!.x, doors[y[0]]!.z - doors[y[1]]!.z))[0]!; links.push([a, b]); group.set(root(a), root(b)) }
  const roads: Phase[] = []; const lots: { x: number; z: number; look: number }[] = []; const paved = new Set<string>()
  for (const [a, b] of links) { const r = layRoad(map, doors[a]!, doors[b]!, used, ROADS[m.road] ?? ROADS.modern!, paved); if (!r) { makers.tell(`I couldn't find a way for a road between the ${m.sites[a]!.name} and the ${m.sites[b]!.name}.`); continue } roads.push(r.phase); lots.push(...r.lots) }
  let homes = 0; const kinds = m.fill.map((f, i) => ({ f, d: drawn[m.sites.length + i]!, left: f.count })).filter(k => k.d); let turn = 0
  for (const lot of lots) { const k = kinds.filter(q => q.left > 0)[turn % Math.max(1, kinds.filter(q => q.left > 0).length)]; if (!k) break; const back = (LOOK.south === lot.look || LOOK.north === lot.look ? k.f.deep : k.f.deep) / 2 + 6; const away = [[0, -1], [1, 0], [0, 1], [-1, 0]][lot.look]!
    if (put(k.d, k.f.name, { x: Math.round(lot.x + away[0]! * back), z: Math.round(lot.z + away[1]! * back) }, lot.look, 5, false, 8)) { k.left--; homes++; turn++ } }
  const first = sites[0]!; const min = [0, 1, 2].map(k => Math.min(...sites.map(q => q.min[k]!))); const max = [0, 1, 2].map(k => Math.max(...sites.map(q => q.max[k]!)))
  return { say: `${m.say}: ${sites.length} landmarks and ${homes} other buildings, joined by roads`, phases: [...shaping, { name: 'the roads', orders: roads.flatMap(r => r.orders) }, ...building], spot: doors[live[0]!]!, frame: { min, max }, sites, ...(trials.length ? { trials, moves } : {}), name: slug(m.name), regions: 'tiles', first }
}

if (/city\.(mjs|ts)$/.test(process.argv[1] ?? '') && process.argv.length > 11) {
  const [, , mapFile, out, folder, list, program, model, x, y, z, ...words] = process.argv as string[]; const request = words.join(' '); const tell = (t: string) => { console.log(`SAY ${t}`) }
  try {
    const map = Volume.read(readFileSync(mapFile!)); const blocks = new Set(readFileSync(list!, 'utf8').split('\n')); const home = join(folder!, createHash('sha1').update(request).digest('hex').slice(0, 10)); mkdirSync(home, { recursive: true }); let style = ''
    const plan = await raise(map, { x: Number(x), y: Number(y), z: Number(z) }, {
      tell,
      plan: async land => { const kept = join(home, 'plan.json'); const spot = `${x} ${z}`; const old = existsSync(kept) ? JSON.parse(readFileSync(kept, 'utf8')) as Master & { asked?: string } : null; const m = old?.asked && Math.hypot(...old.asked.split(' ').map((v, i) => Number(v) - Number(i ? z : x))) < 48 ? old : { ...await ask<Master>(program!, model!, PLANNER, PLAN_SCHEMA, `The player asks for: ${request}\n\nSurvey:\n${land}`, 'city-plan'), asked: spot }; style = m.style; writeFileSync(join(home, 'plan.json'), JSON.stringify(m, null, 1)); return m },
      design: async (what, limits) => { const machine = /redstone|piston|secret|hidden/i.test(request) && MACHINE.test(what); const key = createHash('sha1').update(what).digest('hex').slice(0, 12); const kept = join(home, `${key}.json`); const file = existsSync(kept) ? kept : await invent(`${what}\n\nIt is part of a larger place. Follow this style so that it matches the rest: ${style}\nIts size: ${limits}.`, home, blocks, async p => { const go = (ms: number, effort: string) => ask<{ say: string; code: string }>(program!, model!, SYSTEM + (machine ? REDSTONE : ''), undefined, p, `city-${key}`, machine ? ms * 2 : ms, machine ? '' : effort); try { return await go(240000, 'medium') } catch (e) { note('RETRYING', `${key} with less thought: ${(e as Error).message}`); return go(180000, 'low') } }, false, key, machine); const d = JSON.parse(readFileSync(file, 'utf8')) as Design; return { say: d.say, moves: d.moves, ...await sketch(d.code) } },
    })
    if (typeof plan === 'string') console.log(JSON.stringify({ problem: plan })); else { writeFileSync(out!, encode(map, plan)); console.log(JSON.stringify({ ok: true, name: plan.name })) } process.stdin.destroy()
  } catch (e) { note('ERROR', `no city: ${(e as Error).stack}`); console.log(JSON.stringify({ problem: "I couldn't finish planning that. Try asking again, or ask for something a little simpler.", why: String((e as Error).message).slice(0, 400) })) }
}
