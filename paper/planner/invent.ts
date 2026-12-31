// node invent.mjs <what to build> <library folder> <block list> <claude program> <model> [bridge]
// Asks Claude to write a new design, tries it out safely, and keeps it for next time.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { keep, note } from './log.ts'
import type { Gap } from './pieces.ts'

export type Op = [number, number, number, number, number, number, string]
export interface Design { name: string; say: string; request: string; code: string }
const FORBIDDEN = /command_block|structure_|jigsaw|barrier|bedrock|portal|gateway|spawner|vault|^tnt$|fire$|lava|piston_head|moving_piston|respawn_anchor|infested|sculk_s|^light$|test_|dragon_egg|wither|_shulker_box|budding/

const run = (cmd: string, args: string[], input: string, ms: number, cwd?: string) => new Promise<{ code: number | null; out: string; err: string }>((done, fail) => {
  const p = spawn(cmd, args, { cwd, stdio: 'pipe' }); let out = ''; let err = ''; const t = setTimeout(() => p.kill('SIGKILL'), ms)
  p.stdout.on('data', d => { out += d; if (out.length > 3e7) p.kill('SIGKILL') }); p.stderr.on('data', d => { err += d }); p.on('error', fail); p.on('close', code => { clearTimeout(t); done({ code, out, err }) }); p.stdin.on('error', () => {}); p.stdin.end(input)
})

/** Runs a design's code locked in, and returns the boxes it drew. */
export async function draw(code: string, gap?: Gap): Promise<Op[]> {
  const jail = join(dirname(fileURLToPath(import.meta.url)), 'sandbox.mjs')
  const r = await run(process.execPath, ['--permission', `--allow-fs-read=${jail}`, '--max-old-space-size=512', jail], (gap ? `//GAP ${JSON.stringify(gap)}\n` : '') + code, 15000); let said: { ops?: Op[]; problem?: string }
  try { said = JSON.parse(r.out) } catch { throw new Error(`the design crashed or took too long: ${r.err.slice(-200)}`) }
  if (!said.ops) throw new Error(said.problem); return said.ops
}

/** Everything wrong with a drawing, in words its designer can act on. */
export function inspect(ops: Op[], blocks: Set<string>): string[] {
  const bad = new Set<string>(); const names = new Set(ops.map(o => o[6].replace(/\[.*/, ''))); for (const n of names) if (FORBIDDEN.test(n)) bad.add(`${n} is not allowed`); else if (!blocks.has(n)) bad.add(`there is no block called ${n}`)
  const cells = new Map<string, string>(); for (const [a, b, c, d, e, f, s] of ops) for (let x = a; x <= d; x++) for (let y = b; y <= e; y++) for (let z = c; z <= f; z++) { const k = `${x},${y},${z}`; if (s === 'air') cells.delete(k); else cells.set(k, s) }
  const lim = (i: number) => { let m = 0; for (const k of cells.keys()) m = Math.max(m, Math.abs(Number(k.split(',')[i]))); return m }
  if (cells.size < 40) bad.add('that is almost nothing; draw the whole thing'); if (lim(0) > 32 || lim(2) > 32) bad.add('it must stay within 32 blocks of the middle in u and v'); let low = 0; for (const k of cells.keys()) { const y = Number(k.split(',')[1]); if (y > 90) { bad.add('it must be under 90 blocks tall'); break } low = Math.min(low, y) } if (low < -6) bad.add('it must not go more than 6 blocks underground')
  const seen = new Set<string>(); const q = [...cells.keys()].filter(k => Number(k.split(',')[1]) <= 1); q.forEach(k => seen.add(k)); if (!q.length) bad.add('nothing touches the ground (h = 0 or 1)')
  while (q.length) { const [x, y, z] = q.pop()!.split(',').map(Number) as [number, number, number]; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) { const k = `${x + a},${y + b},${z + c}`; if (cells.has(k) && !seen.has(k)) { seen.add(k); q.push(k) } } }
  const loose = cells.size - seen.size; if (loose > cells.size * 0.02) bad.add(`${loose} blocks float in the air, joined to nothing`)
  return [...bad].slice(0, 12)
}

/** Crossings every new kind of bridge is tried on: short, sloping and deep, and long. */
export const GAPS: Gap[] = [[24, 0, -9], [52, -11, null], [100, 3, -30]].map(([length, far, deep]) => ({ length: length!, far: far!, bed: Array.from({ length: length! + 1 }, (_, v) => Array<number | null>(25).fill(v < 2 ? 0 : v > length! - 2 ? far! : deep!)) }))

/** What's wrong with a bridge drawn for a crossing. */
export function inspectBridge(ops: Op[], blocks: Set<string>, gap: Gap): string[] {
  const bad = new Set<string>(); const on = `(on a crossing with length ${gap.length} and far ${gap.far}) `; for (const n of new Set(ops.map(o => o[6].replace(/\[.*/, '')))) if (FORBIDDEN.test(n)) bad.add(`${n} is not allowed`); else if (!blocks.has(n)) bad.add(`there is no block called ${n}`)
  const cells = new Map<string, string>(); for (const [a, b, c, d, e, f, s] of ops) for (let x = a; x <= d; x++) for (let y = b; y <= e; y++) for (let z = c; z <= f; z++) if (s === 'air') cells.delete(`${x},${y},${z}`); else cells.set(`${x},${y},${z}`, s.replace(/\[.*/, ''))
  for (const k of cells.keys()) { const [x, y, z] = k.split(',').map(Number) as [number, number, number]; if (Math.abs(x) > 12) bad.add(`${on}it must stay within u = -12 to 12`); if (z < -2 || z > gap.length + 2) bad.add(`${on}it must stay between v = -2 and v = length + 2`); if (y > 70) bad.add(`${on}it must be under 70 blocks tall`) }
  const soft = (n?: string) => !n || /rail$|carpet|torch|button|_sign$|^ladder$|vine/.test(n); const stand = (x: number, y: number, z: number) => !soft(cells.get(`${x},${y},${z}`)) && !/fence|wall$|lantern|bars|pane|chain/.test(cells.get(`${x},${y},${z}`)!) && soft(cells.get(`${x},${y + 1},${z}`)) && soft(cells.get(`${x},${y + 2},${z}`))
  const seen = new Set<string>(); const q: [number, number, number][] = []; for (let u = -3; u <= 3; u++) for (let z = -1; z <= 1; z++) for (const y of [-1, 0, 1]) if (stand(u, y, z)) { q.push([u, y, z]); seen.add(`${u},${y},${z}`) }; let far = -1; let end = false
  while (q.length) { const [x, y, z] = q.shift()!; far = Math.max(far, z); if (z >= gap.length - 1 && Math.abs(y - gap.far) <= 1) end = true; for (const [a, c] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) for (const b of [0, 1, -1]) { const k = `${x + a},${y + b},${z + c}`; if (!seen.has(k) && stand(x + a, y + b, z + c)) { seen.add(k); q.push([x + a, y + b, z + c]) } } }
  if (!end) bad.add(`${on}a person can't walk across: starting at v = 0, h = 0 the deck stops being walkable around v = ${far}. It needs an unbroken path near u = 0 with two empty blocks above, rising or falling at most one block per step, ending at h = far when v = length`)
  return [...bad].slice(0, 8)
}

export const SYSTEM = `You design buildings and objects for Minecraft Java 1.21.10 by writing plain JavaScript that draws them block by block.
Coordinates: u = left to right (east is +), h = height (h = 0 is the ground layer itself, h = 1 is the first block above it), v = back to front (south is +). The middle is u = 0, v = 0. The FRONT faces +v (south): put the entrance there.
Functions you may call (nothing else exists except standard JavaScript and Math; no imports, no console, no output):
box(u0,h0,v0,u1,h1,v1,block)  solid box, corners included | dot(u,h,v,block) | line(u0,h0,v0,u1,h1,v1,block)
disc(u,v,radius,h0,h1,block)  filled cylinder | ring(u,v,radius,h0,h1,block)  hollow cylinder | cone(u,v,radius,h,tall,block) | sphere(u,h,v,radius,block,hollow) | random()  0 to 1
Later calls overwrite earlier ones. Use 'air' to carve. Blocks are Java names with optional states: 'oak_stairs[facing=south,half=bottom]', 'lantern[hanging=true]', 'spruce_log[axis=x]', 'oak_slab[type=top]'.
Rules of the game: stairs' facing is the direction you walk to go UP them; a roof slope on the north side uses facing=south. Fences, panes, bars and walls join by themselves, so give them no states. Doors need two dots: [facing=north,half=lower] and [facing=north,half=upper] for a door in the front wall. Ladders, wall torches and wall signs need a solid block behind them: facing is away from that block. Leaves need [persistent=true]. Beds need [part=foot] and [part=head]. Any water must be held in on every side and below. No lava, fire, TNT or command blocks.
Make it something a proud builder would show off: the right real-world proportions and size (usually 15 to 45 blocks tall for a big structure, smaller for a small thing), a clear silhouette, three to five matching materials, depth in the walls (frames, trims, overhangs), lights so no monsters spawn, and a way in, floors, stairs or ladders and furniture wherever a person would go inside. Everything must be joined together and rest on the ground, on a neat base at h = 0. Stay within 32 blocks of the middle in u and v, and under 90 tall.
Keep the code under 200 lines. It is for a family's world: keep it friendly for children.`
const BRIDGE = `

THIS TIME you are designing a BRIDGE that must fit any crossing. The meaning of v changes: v runs ALONG the bridge from v = 0 (the near bank) to v = length (the far bank), and u is across it. h = 0 is the ground layer of the near bank, and the far bank's ground layer is h = far. These extra constants exist: length (10 to 120), far (about -30 to 30, whole number), and bed(v, u), the height of the ground or river bottom there (usually well below 0), or null when it's too deep to see (then take supports down to about h = -45).
Write code that works for ANY length and far, using loops and proportions, never fixed numbers for them. The deck must start at v = 0 at h = 0 and end at v = length at h = far, be a continuous walkable path near u = 0, 3 to 7 blocks wide, with two empty blocks above it, and change height by at most one block per step (stairs or slabs make it smoother). Lay out supports, towers, arches and repeats in proportion to length. Supports go down to bed(v, u). Add railings and lights. Stay within u = -12 to 12 and v = -2 to length + 2. Stairs facing=south climb toward +v. For logs lying along the bridge use axis=z, across it axis=x. Rails along the bridge use shape=north_south, and only if a railway was asked for.
Give it the real look of the style that was asked for. The "say" text must not mention a length.`
const SCHEMA = { type: 'object', additionalProperties: false, required: ['say', 'code'], properties: { say: { type: 'string', description: 'What it is, under 90 characters, starting with "a" or "an", no full stop' }, code: { type: 'string', description: 'The JavaScript' } } }
/** A file name for a request. Long ones end in a fingerprint, so that two that start alike stay apart. Works.slug in the plugin must match. */
export const slug = (s: string) => { const t = s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''); return t.length <= 40 ? t : `${t.slice(0, 40)}_${createHash('sha1').update(t).digest('hex').slice(0, 6)}` }

export async function invent(request: string, library: string, blocks: Set<string>, ask: (prompt: string) => Promise<{ say: string; code: string }>, crosses = false, name = slug(request)): Promise<string> {
  let prompt = `Design this: ${request}`; let last = ''
  for (let go = 0; go < 3; go++) {
    const d = await ask(prompt); let wrong: string[]
    try { wrong = []; if (crosses) for (const g of GAPS) wrong.push(...inspectBridge(await draw(d.code, g), blocks, g)); else wrong = inspect(await draw(d.code), blocks) } catch (e) { wrong = [(e as Error).message] }
    note(wrong.length ? 'REJECTED' : 'DESIGNED', `${name}, try ${go + 1} of 3: ${wrong.length ? wrong.join('; ') : d.say}`)
    if (!wrong.length) { mkdirSync(library, { recursive: true }); const file = join(library, `${crosses ? 'bridge_' : ''}${name}.json`); const say = d.say.replace(/[^\w ,.'()-]/g, '').slice(0, 110); writeFileSync(file, JSON.stringify({ name, say: /^an? /i.test(say) ? say : `a ${request}`, request, code: d.code } satisfies Design, null, 1)); return file }
    last = wrong.join('; '); prompt = `Design this: ${request}\n\nYour last try had these problems: ${last}\nHere is that code. Fix the problems and send the whole thing again.\n\n${d.code}`
  }
  throw new Error(`it kept going wrong: ${last}`)
}

/** Puts one question to Claude and gets an answer in the shape asked for. No tools, no settings, no saved session: it can only answer. */
export async function ask<T>(program: string, model: string, system: string, schema: object = SCHEMA, prompt: string, about = 'design', ms = 600000, effort = ''): Promise<T> {
  const from = Date.now(); note('ASKED', `${model} (${about}): ${prompt.slice(0, 160)}`)
  const r = await run(program, ['-p', '--model', model, '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--disable-slash-commands', '--no-session-persistence', ...(effort ? ['--effort', effort] : []), '--system-prompt', system, '--output-format', 'json', '--json-schema', JSON.stringify(schema)], prompt, ms, mkdtempSync(join(tmpdir(), 'sparky-')))
  let a: { is_error?: boolean; result?: string; structured_output?: T; usage?: { output_tokens?: number } } | undefined; try { a = JSON.parse(r.out) } catch { /* told apart below */ }
  note(a && !a.is_error && a.structured_output ? 'ANSWERED' : 'NO ANSWER', `${model} (${about}) after ${((Date.now() - from) / 1000).toFixed(1)} s, ${a?.usage?.output_tokens ?? '?'} tokens, all of it in ${keep(about, { model, system, prompt, seconds: (Date.now() - from) / 1000, answer: a ?? r.out.slice(0, 20000), errors: r.err.slice(0, 5000), exit: r.code })}`)
  if (!a) throw new Error(r.code === null ? `Claude took longer than ${ms / 1000} seconds` : `Claude didn't answer: ${(r.err || r.out).slice(0, 200)}`)
  if (a.is_error || !a.structured_output) throw new Error(`Claude couldn't: ${String(a.result).slice(0, 200)}`); return a.structured_output
}

if (process.argv[1] && /invent\.(mjs|ts)$/.test(process.argv[1]) && process.argv.length > 6) {
  const [, , request, library, list, program, model, sort] = process.argv as string[]; const crosses = sort === 'bridge'
  try { if (!existsSync(list!)) throw new Error('no block list'); console.log(JSON.stringify({ file: await invent(request!, library!, new Set(readFileSync(list!, 'utf8').split('\n')), p => ask(program!, model!, SYSTEM + (crosses ? BRIDGE : ''), SCHEMA, p), crosses) })) } catch (e) { note('ERROR', `no design: ${(e as Error).message}`); console.log(JSON.stringify({ problem: (e as Error).message })) }
}
