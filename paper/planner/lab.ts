// The test lab: a separate, empty world on the same server where real game physics shows whether a machine works.
// The plugin runs it. This side writes the drawing to a file, prints "TRY <file>", and reads one line back.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { note } from './log.ts'
import type { Trial } from './pieces.ts'
import { spin, turn } from './turn.ts'

type Op = [number, number, number, number, number, number, string]; export interface Verdict { problems: string[]; moves: [number, number, number][] }
/** Whether the plugin is there to run the lab. */
export const laboratory = process.env.SPARKY_LAB === '1'
const waiting = new Map<number, (v: Verdict) => void>(); let count = 0; let listening = false
function listen() { if (listening) return; listening = true; const r = createInterface({ input: process.stdin }); r.on('line', l => { const a = JSON.parse(l) as Verdict & { id: number }; waiting.get(a.id)?.(a); waiting.delete(a.id) }); r.on('close', () => { for (const f of waiting.values()) f({ problems: ['the test lab stopped'], moves: [] }); waiting.clear() }) }

/** Builds it in the lab, turned by look quarters, and tries every switch. Everything comes back in the design's own coordinates. */
export async function lab(ops: Op[], trials: Trial[], look: number): Promise<Verdict> {
  listen(); const id = ++count; const dir = mkdtempSync(join(tmpdir(), 'sparky-lab-')); const file = join(dir, 'try.json')
  let [w, l, low] = [2, 2, 0]; for (const [a, b, c, x, , z] of ops) { w = Math.max(w, Math.abs(a), Math.abs(x)); l = Math.max(l, Math.abs(c), Math.abs(z)); low = Math.min(low, b) }
  const land: Op[] = [[-w, low - 1, -l, w, -1, l, 'stone'], [-w, 0, -l, w, 0, l, 'grass_block']]
  const placed = [...land, ...ops].map(([a, b, c, x, y, z, s]) => { const [p, q] = spin(look, a, c); const [r, t] = spin(look, x, z); return [Math.min(p, r), b, Math.min(q, t), Math.max(p, r), y, Math.max(q, t), turn(s, look)] })
  const at = <T extends unknown[]>([u, h, v, ...more]: [number, number, number, ...T]) => { const [a, b] = spin(look, u, v); return [a, h, b, ...more] }
  writeFileSync(file, JSON.stringify({ id, look, ops: placed, trials: trials.map(t => ({ ...t, steps: t.steps.map(q => at(q)), expects: t.expects.map(([u, h, v, s]) => at([u, h, v, turn(s, look)])) })) }))
  const v = await new Promise<Verdict>(done => { waiting.set(id, done); console.log(`TRY ${file}`) }); rmSync(dir, { recursive: true, force: true })
  note('LAB', `facing ${['south', 'west', 'north', 'east'][look]}, ${trials.length} trials: ${v.problems.length ? v.problems.join('; ') : 'everything works'}`); return v
}
