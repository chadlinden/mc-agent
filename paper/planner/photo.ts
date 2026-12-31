// node photo.mjs <map file> <game jar> <picture to write> <x0,y0,z0,x1,y1,z1 of the build> <x,z of its front>
import { readFileSync, writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'
import { Jar, Looks, type Image, type Quad } from './assets.ts'

export interface World { min: number[]; size: number[]; palette: string[]; cells: Uint16Array }
export function readWorld(b: Buffer): World { const n = b.readUInt32BE(0); const h = JSON.parse(b.subarray(4, 4 + n).toString()); const body = Buffer.from(b.subarray(4 + n)); body.swap16(); return { ...h, cells: new Uint16Array(body.buffer, body.byteOffset, body.length / 2) } }

const TINTS: [RegExp, number[]][] = [[/water|bubble|kelp|seagrass/, [0.25, 0.46, 0.9]], [/lily_pad/, [0.13, 0.5, 0.19]], [/spruce_leaves/, [0.38, 0.6, 0.38]], [/birch_leaves/, [0.5, 0.65, 0.33]], [/cherry_leaves|azalea|pale_oak/, [1, 1, 1]], [/leaves|vine/, [0.42, 0.65, 0.25]], [/redstone_wire/, [0.8, 0.1, 0.05]], [/grass|fern|bush|melon_stem|pumpkin_stem|sugar_cane/, [0.5, 0.74, 0.35]], [/pink_petals|wildflowers|leaf_litter/, [0.75, 0.9, 0.6]], [/./, [1, 1, 1]]]
const SUN = (() => { const v = [0.45, 0.8, 0.38]; const l = Math.hypot(...v); return v.map(q => q / l) })()
const GLOWS = /lantern|torch|glowstone|sea_lantern|shroomlight|campfire|redstone_lamp|froglight|end_rod|beacon|lava|fire/

export function takePhoto(world: World, looks: Looks, lo: number[], hi: number[], front: number[], W = 1600, H = 900, view?: { eye: number[]; yaw: number; pitch: number }): Buffer {
  const [SX, SY, SZ] = world.size as [number, number, number]; const [mx, my, mz] = world.min as [number, number, number]
  const id = (x: number, y: number, z: number) => { const [a, b, c] = [x - mx, y - my, z - mz]; return a < 0 || b < 0 || c < 0 || a >= SX || b >= SY || c >= SZ ? -1 : world.cells[(a * SZ + c) * SY + b]! }
  const shapes = world.palette.map(s => looks.shape(s)); const tint = world.palette.map(s => TINTS.find(([r]) => r.test(s.replace(/\[.*/, '')))![1]); const glow = world.palette.map(s => GLOWS.test(s)); const kin = world.palette.map(s => s.replace(/\[.*/, ''))
  const opaque = (x: number, y: number, z: number) => { const i = id(x, y, z); return i >= 0 && shapes[i]!.opaque }
  // ---- the camera: off the front corner, looking down a little, as close as it can be with everything in view
  let top = lo[1]!; for (let x = lo[0]!; x <= hi[0]!; x++) for (let z = lo[2]!; z <= hi[2]!; z++) for (let y = hi[1]!; y > top; y--) { const i = id(x, y, z); if (i >= 0 && shapes[i]!.quads.length) { top = y; break } } hi = [hi[0]!, top, hi[2]!] // leave out the empty air above
  const mid = lo.map((v, i) => (v + hi[i]! + 1) / 2); let [fx, fz] = [front[0]! + 0.5 - mid[0]!, front[1]! + 0.5 - mid[2]!]; if (Math.abs(fx) > Math.abs(fz)) { fx = Math.sign(fx); fz = 0 } else { fx = 0; fz = Math.sign(fz) || 1 }
  const wide = Math.max(hi[0]! - lo[0]!, hi[2]! - lo[2]!); const tall = hi[1]! - lo[1]!; const pitch = wide > tall * 1.8 ? 0.6 : 0.34; const away = Math.atan2(fz, fx) + 0.55
  let back = [Math.cos(away) * Math.cos(pitch), Math.sin(pitch), Math.sin(away) * Math.cos(pitch)]; let right = [Math.sin(away), 0, -Math.cos(away)]; let up = [-Math.cos(away) * Math.sin(pitch), Math.cos(pitch), -Math.sin(away) * Math.sin(pitch)]
  const dot = (a: number[], b: number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!; const F = view ? 1.35 : 1.75 // lens
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map(i => [i & 1 ? hi[0]! + 1 : lo[0]!, i & 2 ? hi[1]! + 1 : lo[1]!, i & 4 ? hi[2]! + 1 : lo[2]!]); let far = 4
  const spread = (axis: number[], d: number) => { const at = corners.map(c => { const r = c.map((v, k) => v - mid[k]!); return dot(r, axis) * F / Math.max(0.5, d - dot(r, back)) }); return [Math.min(...at), Math.max(...at)] as const }
  const fits = () => corners.every(q => far - dot(q.map((v, k) => v - mid[k]!), back) > 2) && [spread(right, far), spread(up, far)].every(([a, b], i) => Math.max(-a, b) < (i ? 0.88 : W / H * 0.94))
  while (!view && far < 900 && !fits()) far *= 1.03
  for (let go = 0; !view && go < 200; go++) { // centre what's in view, and step closer while it still fits
    for (const axis of [right, up]) { const [a, b] = spread(axis, far); for (let k = 0; k < 3; k++) mid[k]! += axis[k]! * (a + b) / 2 * far / F } far *= 0.985; if (!fits()) { far /= 0.985; if (go > 20) break }
  }
  if (view) { const [a, b] = [view.yaw * Math.PI / 180, view.pitch * Math.PI / 180]; back = [Math.sin(a) * Math.cos(b), Math.sin(b), -Math.cos(a) * Math.cos(b)]; right = [-Math.cos(a), 0, -Math.sin(a)]; up = [-Math.sin(a) * Math.sin(b), Math.cos(b), Math.cos(a) * Math.sin(b)] }
  const eye = view ? view.eye : mid.map((v, i) => v + back[i]! * far); const S = 2; const [w, h] = [W * S, H * S]; const rgb = new Float32Array(w * h * 3); const deep = new Float32Array(w * h).fill(Infinity)
  for (let y = 0; y < h; y++) { const t = Math.min(1, y / h * 1.25); for (let x = 0; x < w; x++) { const i = (y * w + x) * 3; rgb[i] = 120 + 80 * t; rgb[i + 1] = 168 + 50 * t; rgb[i + 2] = 232 + 12 * t } }
  const see = (p: number[]) => { const d = p.map((v, i) => v - eye[i]!); const z = -dot(d, back); return [w / 2 + dot(d, right) * F / z * h / 2, h / 2 - dot(d, up) * F / z * h / 2, z] }

  const sunny = (x: number, y: number, z: number, n: number[]) => { if (dot(n, SUN) <= 0) return false; let p = [x + n[0]! * 0.06, y + n[1]! * 0.06, z + n[2]! * 0.06]; for (let i = 0; i < 110; i++) { p = p.map((v, k) => v + SUN[k]! * 0.5); if (p[1]! > my + SY) return true; if (opaque(Math.floor(p[0]!), Math.floor(p[1]!), Math.floor(p[2]!))) return false } return true }
  const triangle = (a: number[], b: number[], c: number[], ua: number[], ub: number[], uc: number[], tex: Image, col: number[], blend: boolean) => {
    const area = (b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!); if (Math.abs(area) < 1e-6) return
    const [x0, x1] = [Math.max(0, Math.floor(Math.min(a[0]!, b[0]!, c[0]!))), Math.min(w - 1, Math.ceil(Math.max(a[0]!, b[0]!, c[0]!)))]; const [y0, y1] = [Math.max(0, Math.floor(Math.min(a[1]!, b[1]!, c[1]!))), Math.min(h - 1, Math.ceil(Math.max(a[1]!, b[1]!, c[1]!)))]
    const [ia, ib, ic] = [1 / a[2]!, 1 / b[2]!, 1 / c[2]!]
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const [px, py] = [x + 0.5, y + 0.5]; const wb = ((px - a[0]!) * (c[1]! - a[1]!) - (py - a[1]!) * (c[0]! - a[0]!)) / area; const wc = ((b[0]! - a[0]!) * (py - a[1]!) - (b[1]! - a[1]!) * (px - a[0]!)) / area; const wa = 1 - wb - wc; if (wa < -1e-5 || wb < -1e-5 || wc < -1e-5) continue
      const iz = wa * ia + wb * ib + wc * ic; const z = 1 / iz; const i = y * w + x; if (z >= deep[i]! - 1e-4) continue
      const u = (wa * ua[0]! * ia + wb * ub[0]! * ib + wc * uc[0]! * ic) * z; const v = (wa * ua[1]! * ia + wb * ub[1]! * ib + wc * uc[1]! * ic) * z
      const t = (Math.min(tex.h - 1, Math.max(0, Math.floor(v * tex.h))) * tex.w + Math.min(tex.w - 1, Math.max(0, Math.floor(u * tex.w)))) * 4; const al = tex.px[t + 3]!; if (al < 20) continue
      const k = blend ? al / 255 : 1; for (let q = 0; q < 3; q++) rgb[i * 3 + q] = rgb[i * 3 + q]! * (1 - k) + Math.min(255, tex.px[t + q]! * col[q]!) * k; if (!blend) deep[i] = z
    }
  }
  const glassy: { d: number; go: () => void }[] = []; const margin = 14; const floor = lo[1]!
  const draw = (x: number, y: number, z: number, i: number, q: Quad, bare: boolean) => {
    if (q.cull && !(bare && q.cull[1] === 1)) { const [a, b, c] = [x + q.cull[0]!, y + q.cull[1]!, z + q.cull[2]!]; const o = id(a, b, c); if (o >= 0 && (shapes[o]!.opaque || (kin[o] === kin[i] && (q.tex.glassy || q.tint) && !/leaves/.test(kin[i]!)))) return; if (o < 0) return }
    const pts = q.p.map(v => [v[0]! + x, v[1]! + y, v[2]! + z]); const m = pts[0]!.map((_, k) => (pts[0]![k]! + pts[2]![k]!) / 2); const flat = q.tex.clear && !q.cull // a plant or similar: seen from both sides
    if (!flat && dot(q.n, m.map((v, k) => eye[k]! - v)) <= 0) return
    const s = pts.map(see); if (s.some(v => v[2]! < 0.3)) return; if (s.every(v => v[0]! < 0) || s.every(v => v[0]! > w) || s.every(v => v[1]! < 0) || s.every(v => v[1]! > h)) return
    let light = 1.12; if (!glow[i]) { const n = q.n; const base = q.shade ? 0.62 + 0.2 * Math.max(0, n[1]!) + 0.1 * Math.abs(n[2]!) - 0.14 * Math.max(0, -n[1]!) : 0.8; light = base + (sunny(m[0]!, m[1]!, m[2]!, q.shade && !flat ? n : [0, 1, 0]) ? 0.34 : 0)
      let near = 0; for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]] as const) if (opaque(Math.floor(m[0]! + n[0]! * 0.5) + a, Math.floor(m[1]! + n[1]! * 0.5) + b, Math.floor(m[2]! + n[2]! * 0.5) + c)) near++; light -= near * 0.035 }
    const col = q.tint ? tint[i]!.map(v => v * light * 1.15) : [light, light, light]; const go = (b: boolean) => { triangle(s[0]!, s[1]!, s[2]!, q.uv[0]!, q.uv[1]!, q.uv[2]!, q.tex, col, b); triangle(s[0]!, s[2]!, s[3]!, q.uv[0]!, q.uv[2]!, q.uv[3]!, q.tex, col, b) }
    if (q.tex.glassy) glassy.push({ d: s.reduce((a, v) => a + v[2]!, 0), go: () => go(true) }); else go(false)
  }
  // the lie of the land right beside the build, so that only what stands in the way gets left out
  const beside = new Map<string, number>(); const edge = (x: number, z: number) => { const [a, c] = [Math.max(lo[0]! - 1, Math.min(hi[0]! + 1, x)), Math.max(lo[2]! - 1, Math.min(hi[2]! + 1, z))]; const k = `${a},${c}`; let y = beside.get(k); if (y === undefined) { y = Math.min(my + SY - 1, Math.floor(floor + (hi[1]! - floor) * 0.55)); while (y > floor && !opaque(a, y, c) && !/water/.test(kin[id(a, y, c)] ?? '')) y--; beside.set(k, y) } return y }
  for (let x = Math.max(mx, lo[0]! - margin); x <= Math.min(mx + SX - 1, hi[0]! + margin); x++) for (let z = Math.max(mz, lo[2]! - margin); z <= Math.min(mz + SZ - 1, hi[2]! + margin); z++) {
    const inside = view !== undefined || x >= lo[0]! && x <= hi[0]! && z >= lo[2]! && z <= hi[2]!; const before = !inside && (x + 0.5 - (lo[0]! + hi[0]!) / 2) * back[0]! + (z + 0.5 - (lo[2]! + hi[2]!) / 2) * back[2]! > 0 // trees and hills between the camera and the build stay out of the picture
    const limit = before ? Math.min(my + SY, edge(x, z) + 3 + Math.floor(Math.max(lo[0]! - x, x - hi[0]!, lo[2]! - z, z - hi[2]!) * Math.tan(pitch) * 0.8)) : my + SY; for (let y = my; y < limit; y++) { const i = id(x, y, z); if (i < 0) continue; for (const q of shapes[i]!.quads) draw(x, y, z, i, q, before && y === limit - 1) }
  }
  glassy.sort((a, b) => b.d - a.d).forEach(g => g.go())
  const out = Buffer.alloc((W * 3 + 1) * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let q = 0; q < 3; q++) { let v = 0; for (let a = 0; a < S; a++) for (let b = 0; b < S; b++) v += rgb[((y * S + a) * w + x * S + b) * 3 + q]!; out[y * (W * 3 + 1) + 1 + x * 3 + q] = Math.min(255, v / S / S) }
  const chunk = (t: string, d: Buffer) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length); b.write(t, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + d.length)), 8 + d.length); return b }
  const head = Buffer.alloc(13); head.writeUInt32BE(W); head.writeUInt32BE(H, 4); head.set([8, 2, 0, 0, 0], 8); return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(out)), chunk('IEND', Buffer.alloc(0))])
}

if (process.argv.length === 7 && /photo\.(mjs|ts)$/.test(process.argv[1]!)) {
  const [, , map, jar, out, box, front] = process.argv as string[]; const b = box!.split(',').map(Number); const look = front!.split(',').map(Number) // five numbers mean the player's own eyes: x, y, z, yaw, pitch
  writeFileSync(out!, takePhoto(readWorld(readFileSync(map!)), new Looks(new Jar(jar!)), b.slice(0, 3), b.slice(3), look, 1600, 900, look.length === 5 ? { eye: look.slice(0, 3), yaw: look[3]!, pitch: look[4]! } : undefined)); console.log('ok')
}
