// node invent.mjs <what to build> <library folder> <block list> <claude program> <model>
// Asks Claude to write a new design, tries it out safely, and keeps it for next time.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export type Op = [number, number, number, number, number, number, string]
export interface Design { name: string; say: string; request: string; code: string }
const FORBIDDEN = /command_block|structure_|jigsaw|barrier|bedrock|portal|gateway|spawner|vault|^tnt$|fire$|lava|piston_head|moving_piston|respawn_anchor|infested|sculk_s|^light$|test_|dragon_egg|wither|_shulker_box|budding/

const run = (cmd: string, args: string[], input: string, ms: number, cwd?: string) => new Promise<{ code: number | null; out: string; err: string }>((done, fail) => {
  const p = spawn(cmd, args, { cwd, stdio: 'pipe' }); let out = ''; let err = ''; const t = setTimeout(() => p.kill('SIGKILL'), ms)
  p.stdout.on('data', d => { out += d; if (out.length > 3e7) p.kill('SIGKILL') }); p.stderr.on('data', d => { err += d }); p.on('error', fail); p.on('close', code => { clearTimeout(t); done({ code, out, err }) }); p.stdin.on('error', () => {}); p.stdin.end(input)
})

/** Runs a design's code locked in, and returns the boxes it drew. */
export async function draw(code: string): Promise<Op[]> {
  const jail = join(dirname(fileURLToPath(import.meta.url)), 'sandbox.mjs')
  const r = await run(process.execPath, ['--permission', `--allow-fs-read=${jail}`, '--max-old-space-size=512', jail], code, 15000); let said: { ops?: Op[]; problem?: string }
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

const SYSTEM = `You design buildings and objects for Minecraft Java 1.21.10 by writing plain JavaScript that draws them block by block.
Coordinates: u = left to right (east is +), h = height (h = 0 is the ground layer itself, h = 1 is the first block above it), v = back to front (south is +). The middle is u = 0, v = 0. The FRONT faces +v (south): put the entrance there.
Functions you may call (nothing else exists except standard JavaScript and Math; no imports, no console, no output):
box(u0,h0,v0,u1,h1,v1,block)  solid box, corners included | dot(u,h,v,block) | line(u0,h0,v0,u1,h1,v1,block)
disc(u,v,radius,h0,h1,block)  filled cylinder | ring(u,v,radius,h0,h1,block)  hollow cylinder | cone(u,v,radius,h,tall,block) | sphere(u,h,v,radius,block,hollow) | random()  0 to 1
Later calls overwrite earlier ones. Use 'air' to carve. Blocks are Java names with optional states: 'oak_stairs[facing=south,half=bottom]', 'lantern[hanging=true]', 'spruce_log[axis=x]', 'oak_slab[type=top]'.
Rules of the game: stairs' facing is the direction you walk to go UP them; a roof slope on the north side uses facing=south. Fences, panes, bars and walls join by themselves, so give them no states. Doors need two dots: [facing=north,half=lower] and [facing=north,half=upper] for a door in the front wall. Ladders, wall torches and wall signs need a solid block behind them: facing is away from that block. Leaves need [persistent=true]. Beds need [part=foot] and [part=head]. Any water must be held in on every side and below. No lava, fire, TNT or command blocks.
Make it something a proud builder would show off: the right real-world proportions and size (usually 15 to 45 blocks tall for a big structure, smaller for a small thing), a clear silhouette, three to five matching materials, depth in the walls (frames, trims, overhangs), lights so no monsters spawn, and a way in, floors, stairs or ladders and furniture wherever a person would go inside. Everything must be joined together and rest on the ground, on a neat base at h = 0. Stay within 32 blocks of the middle in u and v, and under 90 tall.
Keep the code under 200 lines. It is for a family's world: keep it friendly for children.`
const SCHEMA = { type: 'object', additionalProperties: false, required: ['say', 'code'], properties: { say: { type: 'string', description: 'What it is, under 90 characters, starting with "a" or "an", no full stop' }, code: { type: 'string', description: 'The JavaScript' } } }
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40)

export async function invent(request: string, library: string, blocks: Set<string>, ask: (prompt: string) => Promise<{ say: string; code: string }>): Promise<string> {
  let prompt = `Design this: ${request}`; let last = ''
  for (let go = 0; go < 3; go++) {
    const d = await ask(prompt); let wrong: string[]
    try { wrong = inspect(await draw(d.code), blocks) } catch (e) { wrong = [(e as Error).message] }
    if (!wrong.length) { mkdirSync(library, { recursive: true }); const file = join(library, `${slug(request)}.json`); const say = d.say.replace(/[^\w ,.'()-]/g, '').slice(0, 110); writeFileSync(file, JSON.stringify({ name: slug(request), say: /^an? /i.test(say) ? say : `a ${request}`, request, code: d.code } satisfies Design, null, 1)); return file }
    last = wrong.join('; '); prompt = `Design this: ${request}\n\nYour last try had these problems: ${last}\nHere is that code. Fix the problems and send the whole thing again.\n\n${d.code}`
  }
  throw new Error(`it kept going wrong: ${last}`)
}

const askClaude = (program: string, model: string) => async (prompt: string) => {
  // no tools, no settings, no saved session: it can only answer
  const r = await run(program, ['-p', '--model', model, '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--disable-slash-commands', '--no-session-persistence', '--system-prompt', SYSTEM, '--output-format', 'json', '--json-schema', JSON.stringify(SCHEMA)], prompt, 420000, mkdtempSync(join(tmpdir(), 'sparky-')))
  let a: { is_error?: boolean; result?: string; structured_output?: { say: string; code: string } }; try { a = JSON.parse(r.out) } catch { throw new Error(`Claude didn't answer: ${(r.err || r.out).slice(0, 200)}`) }
  if (a.is_error || !a.structured_output) throw new Error(`Claude couldn't: ${String(a.result).slice(0, 200)}`); return a.structured_output
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1] && process.argv.length > 6) {
  const [, , request, library, list, program, model] = process.argv as string[]
  try { if (!existsSync(list!)) throw new Error('no block list'); console.log(JSON.stringify({ file: await invent(request!, library!, new Set(readFileSync(list!, 'utf8').split('\n')), askClaude(program!, model!)) })) } catch (e) { console.log(JSON.stringify({ problem: (e as Error).message })) }
}
