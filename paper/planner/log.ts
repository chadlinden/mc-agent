// The planner's side of the log. The plugin says where the log is and which order this is for; with neither, nothing is written.
import { appendFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const folder = process.env.SPARKY_LOGS; const order = process.env.SPARKY_ORDER ?? '-'; let n = 0
const now = () => { const d = new Date(); const p = (v: number) => String(v).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}` }
/** One line in the log, such as "2026-12-31 17:13:23 #171323 ASKED ...". */
export function note(what: string, text: string): void { if (folder) try { appendFileSync(join(folder, 'sparky.log'), `${now()} #${order} ${what.padEnd(10)} ${text.replace(/\s*\n\s*/g, ' | ')}\n`) } catch { /* a log must never stop the work */ } }
/** Everything that went to Claude and came back, in a file of its own. Returns its name. */
export function keep(about: string, all: unknown): string {
  if (!folder) return ''; const asks = join(folder, 'asks'); const file = `${order}-${process.pid}-${String(++n).padStart(2, '0')}-${about}.json`
  try { mkdirSync(asks, { recursive: true }); writeFileSync(join(asks, file), JSON.stringify(all, null, 1)); const old = readdirSync(asks).sort(); for (const f of old.slice(0, Math.max(0, old.length - 400))) rmSync(join(asks, basename(f)), { force: true }) } catch { /* same */ }
  return `asks/${file}`
}
