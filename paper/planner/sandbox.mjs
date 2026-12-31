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
const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
try { const c = vm.createContext(Object.assign(Object.create(null), { box, dot, disc, ring, cone, sphere, line, random }, gap ? { length: gap.length, far: gap.far, bed: (v, u = 0) => gap.bed[Math.max(0, Math.min(gap.length, Math.round(v)))]?.[Math.max(0, Math.min(24, Math.round(u) + 12))] ?? null } : {})); vm.runInContext(`'use strict';\n${code}`, c, { timeout: 8000 }); process.stdout.write(JSON.stringify({ ops })) } catch (e) { process.stdout.write(JSON.stringify({ problem: String(e?.message ?? e).slice(0, 300) })) }
