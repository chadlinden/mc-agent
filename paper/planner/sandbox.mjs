// Runs one design with no way out: node starts this with --permission, so it has no files, network or other programs.
import vm from 'node:vm'
let code = ''; for await (const c of process.stdin) code += c
const gap = code.startsWith('//GAP ') ? JSON.parse(code.slice(6, code.indexOf('\n'))) : null // for a bridge: what it has to cross
const ops = []; let cells = 0; let seed = 7
const n = v => { const i = Math.round(Number(v)); if (!Number.isFinite(i) || Math.abs(i) > 500) throw new Error(`bad coordinate: ${v}`); return i }
const box = (u0, h0, v0, u1, h1, v1, block) => {
  const a = [u0, h0, v0, u1, h1, v1].map(n); const b = String(block).replace(/^minecraft:/, '').replace(/\s/g, ''); if (!/^[a-z0-9_]+(\[[a-z0-9_=,]+\])?$/.test(b)) throw new Error(`bad block: ${String(block).slice(0, 60)}`)
  const o = [Math.min(a[0], a[3]), Math.min(a[1], a[4]), Math.min(a[2], a[5]), Math.max(a[0], a[3]), Math.max(a[1], a[4]), Math.max(a[2], a[5]), b]
  cells += (o[3] - o[0] + 1) * (o[4] - o[1] + 1) * (o[5] - o[2] + 1); ops.push(o); if (cells > 1500000 || ops.length > 80000) throw new Error('that design is far too big')
}
const dot = (u, h, v, b) => box(u, h, v, u, h, v, b)
const round = (u, v, r, h0, h1, b, keep) => { const R = Math.ceil(r); for (let x = -R; x <= R; x++) for (let z = -R; z <= R; z++) if (keep(Math.hypot(x, z))) box(u + x, h0, v + z, u + x, h1, v + z, b) }
const disc = (u, v, r, h0, h1, b) => round(u, v, r, h0, h1, b, d => d <= r + 0.3)
const ring = (u, v, r, h0, h1, b) => round(u, v, r, h0, h1, b, d => d <= r + 0.3 && d > r - 0.7)
const cone = (u, v, r, h, tall, b) => { for (let i = 0; i < tall; i++) disc(u, v, r * (1 - i / tall), h + i, h + i, b) }
const sphere = (u, h, v, r, b, hollow = false) => { const R = Math.ceil(r); for (let x = -R; x <= R; x++) for (let y = -R; y <= R; y++) for (let z = -R; z <= R; z++) { const d = Math.hypot(x, y, z); if (d <= r + 0.3 && (!hollow || d > r - 0.8)) dot(u + x, h + y, v + z, b) } }
const line = (u0, h0, v0, u1, h1, v1, b) => { const s = Math.max(Math.abs(u1 - u0), Math.abs(h1 - h0), Math.abs(v1 - v0), 1); for (let i = 0; i <= s; i++) dot(u0 + (u1 - u0) * i / s, h0 + (h1 - h0) * i / s, v0 + (v1 - v0) * i / s, b) }
// ---- redstone
const WAYS = { east: [1, 0], west: [-1, 0], south: [0, 1], north: [0, -1] }; const BACK = { east: 'west', west: 'east', south: 'north', north: 'south' }; const trials = []
const wayOf = (du, dv) => Object.keys(WAYS).find(k => WAYS[k][0] === Math.sign(du) && WAYS[k][1] === Math.sign(dv))
const trial = (name, steps, expects, once = false) => {
  const st = (Array.isArray(steps[0]) ? steps : [steps]).map(s => [n(s[0]), n(s[1]), n(s[2]), String(s[3] ?? 'use').slice(0, 60)]); const ex = (Array.isArray(expects[0]) ? expects : [expects]).map(s => [n(s[0]), n(s[1]), n(s[2]), String(s[3] ?? 'changes').slice(0, 120)])
  for (const s of st) if (!/^(use|step|wait|(put|drop):[a-z0-9_]+)$/.test(s[3])) throw new Error(`trial "${name}": "${s[3]}" isn't something I can do. Use 'use', 'step', 'wait', 'put:item' or 'drop:item'`)
  if (trials.length >= 24) throw new Error('at most 24 trials'); trials.push({ name: String(name).replace(/[^\w ,.'-]/g, '').slice(0, 60), steps: st, expects: ex, once: !!once })
}
/** Dust along a path of corners, on its own supports, with a repeater before it fades. */
const wire = (path, base = 'smooth_stone') => {
  const c = [path[0].map(n)]; for (let i = 1; i < path.length; i++) { const b = path[i].map(n); const a = c.at(-1); const [du, dh, dv] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const far = Math.abs(du) + Math.abs(dv); if ((du && dv) || !far || Math.abs(dh) > far) throw new Error(`wire: from ${a} to ${b} must run straight along u or v, rising at most one block per step`); for (let k = 1; k <= far; k++) c.push([a[0] + Math.sign(du) * k, a[1] + Math.sign(dh) * Math.min(k, Math.abs(dh)), a[2] + Math.sign(dv) * k]) }
  let run = 0; c.forEach((q, i) => {
    const p = c[i - 1]; const x = c[i + 1]; run++; dot(q[0], q[1] - 1, q[2], base); const way = x && wayOf(x[0] - q[0], x[2] - q[2])
    if ((p && p[1] > q[1]) || (x && x[1] > q[1])) dot(q[0], q[1] + 1, q[2], 'air')
    if (run >= 12 && p && x && p[1] === q[1] && x[1] === q[1] && way === wayOf(q[0] - p[0], q[2] - p[2]) && i < c.length - 2) { dot(q[0], q[1], q[2], `repeater[facing=${BACK[way]}]`); run = 0 } else { if (run > 15) throw new Error('wire: a signal dies after 15 blocks; leave a straight, level stretch of 3 for a repeater'); dot(q[0], q[1], q[2], 'redstone_wire') }
  }); return c.at(-1)
}
/** Draws a part as if it ran along u, and turns it for one that runs along v. */
const along = (o, draw) => { const [U, V] = [n(o.u), n(o.v)]; const t = o.along === 'v'; const at = (a, b) => (t ? [U - b, V + a] : [U + a, V + b]); const face = f => (t ? { east: 'south', south: 'west', west: 'north', north: 'east' }[f] : f); const put = (a, h, b, s) => { const [x, z] = at(a, b); dot(x, n(o.h) + h, z, s.replace(/facing=(\w+)/, (_, f) => `facing=${face(f)}`)) }; draw(put); return (a, h, b) => { const [x, z] = at(a, b); return [x, n(o.h) + h, z] } }
/** A hidden door, 2 wide and 2 tall, in the line of a wall. Shut until it gets a signal. */
const slideDoor = ({ block = 'stone_bricks', wall = block, floor = wall, ...o }) => {
  const at = along(o, put => {
    for (let a = -4; a <= 5; a++) { put(a, -2, 0, floor); put(a, 0, 0, floor); for (const h of [1, 2, 3]) if (a < 0 || a > 1 || h === 3) put(a, h, 0, wall) }
    for (let a = -2; a <= 3; a++) put(a, -1, 0, 'redstone_wire')
    for (const [s, p, d, f] of [[-3, -2, -1, 'east'], [4, 3, 2, 'west']]) { put(s, -1, 0, floor); put(s, 0, 0, 'redstone_torch'); put(s, 1, 0, wall); put(s, 2, 0, 'redstone_wire'); for (const h of [1, 2]) { put(p, h, 0, `sticky_piston[facing=${f}]`); put(d, h, 0, block) } }
    for (const a of [0, 1]) for (const h of [1, 2]) put(a, h, 0, 'air')
  }); return { in: at(0, -1, 0), cells: [at(0, 1, 0), at(1, 1, 0), at(0, 2, 0), at(1, 2, 0)] }
}
/** A 2 by 2 hatch that slides open one block under the floor. Shut until it gets a signal. */
const hatch = ({ block = 'stone_bricks', floor = block, ...o }) => {
  const at = along(o, put => {
    for (let a = -5; a <= 6; a++) for (let b = -3; b <= 2; b++) { const hole = (a === 0 || a === 1) && (b === 0 || b === 1); put(a, 0, b, hole ? 'air' : floor); if (!hole) { put(a, -1, b, 'smooth_stone'); put(a, -2, b, 'smooth_stone'); put(a, -3, b, 'smooth_stone'); put(a, -4, b, 'smooth_stone') } else put(a, -1, b, 'air') }
    for (let a = -4; a <= 5; a++) put(a, -3, -2, 'redstone_wire'); for (const a of [-4, 5]) put(a, -3, -1, 'redstone_wire') // two away from the blocks the repeaters power, or it would feed itself
    for (const [c, r, t, d, f, g] of [[-4, -3, -2, -1, 'east', 'west'], [5, 4, 3, 2, 'west', 'east']]) for (const b of [0, 1]) { put(c, -3, b, 'redstone_wire'); put(r, -3, b, `repeater[facing=${g}]`); put(t, -2, b, 'redstone_torch'); put(t, -1, b, `sticky_piston[facing=${f}]`); put(d, -1, b, block) }
  }); return { in: at(0, -3, -2), cells: [at(0, -1, 0), at(1, -1, 0), at(0, -1, 1), at(1, -1, 1)] }
}
/** Each pulse in flips the signal out: on, off, on. */
const toggle = o => { const at = along(o, put => { for (let a = -2; a <= 2; a++) put(a, -1, 0, 'smooth_stone'); put(-2, 0, 0, 'redstone_wire'); put(-1, 0, 0, 'repeater[facing=west]'); put(0, 0, 0, 'copper_bulb'); put(1, 0, 0, 'comparator[facing=west]'); put(2, 0, 0, 'redstone_wire') }); return { in: at(-2, 0, 0), out: at(2, 0, 0) } }
/** A row of levers on a wall. The signal comes out only while every lever matches the code. */
const lock = ({ code, wall = 'stone_bricks', ...o }) => {
  const k = [...code].map(Number); const N = k.length; if (N < 2 || N > 6) throw new Error('lock: a code has 2 to 6 digits, each 0 or 1'); const X = 2 * N
  const at = along(o, put => {
    for (let a = -1; a <= X + 2; a++) { for (const h of [-1, 0, 1]) put(a, h, 0, wall); for (const b of [-1, -2]) { put(a, -1, b, 'smooth_stone'); put(a, 0, b, 'air') } }
    k.forEach((on, i) => { put(2 * i, 0, 1, 'lever[face=wall,facing=south]'); put(2 * i, 0, -1, on ? 'redstone_wall_torch[facing=north]' : 'repeater[facing=south]') })
    for (let a = 0; a < X; a++) put(a, 0, -2, 'redstone_wire'); put(X, 0, -2, wall); put(X + 1, 0, -2, 'redstone_wall_torch[facing=east]'); put(X + 2, 0, -2, 'redstone_wire')
  }); return { levers: k.map((_, i) => at(2 * i, 0, 1)), right: k.map((on, i) => (on ? at(2 * i, 0, 1) : null)).filter(Boolean), out: at(X + 2, 0, -2) }
}
const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
try { const c = vm.createContext(Object.assign(Object.create(null), { box, dot, disc, ring, cone, sphere, line, random, trial, wire, slideDoor, hatch, toggle, lock }, gap ? { length: gap.length, far: gap.far, bed: (v, u = 0) => gap.bed[Math.max(0, Math.min(gap.length, Math.round(v)))]?.[Math.max(0, Math.min(24, Math.round(u) + 12))] ?? null } : {})); vm.runInContext(`'use strict';\n${code}`, c, { timeout: 8000 }); process.stdout.write(JSON.stringify({ ops, trials })) } catch (e) { process.stdout.write(JSON.stringify({ problem: String(e?.message ?? e).slice(0, 300) })) }
