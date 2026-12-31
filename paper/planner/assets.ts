import { readFileSync } from 'node:fs'
import { inflateRawSync, inflateSync } from 'node:zlib'

/** Reads files out of a jar, which is a zip. */
export class Jar {
  private buf: Buffer; private at = new Map<string, number>()
  constructor(path: string) {
    const b = this.buf = readFileSync(path); let e = b.length - 22; while (b.readUInt32LE(e) !== 0x06054b50) e--
    let p = b.readUInt32LE(e + 16); for (let n = b.readUInt16LE(e + 10); n > 0; n--) { const [a, x, c] = [b.readUInt16LE(p + 28), b.readUInt16LE(p + 30), b.readUInt16LE(p + 32)]; this.at.set(b.toString('utf8', p + 46, p + 46 + a), p); p += 46 + a + x + c }
  }
  get(name: string): Buffer | null {
    const p = this.at.get(name); if (p === undefined) return null; const b = this.buf; const o = b.readUInt32LE(p + 42); const start = o + 30 + b.readUInt16LE(o + 26) + b.readUInt16LE(o + 28); const raw = b.subarray(start, start + b.readUInt32LE(p + 20)); return b.readUInt16LE(p + 10) ? inflateRawSync(raw) : raw
  }
}

export interface Image { w: number; h: number; px: Uint8Array; clear: boolean; glassy: boolean }
/** A PNG as plain RGBA. Animated textures give their first frame. */
export function readPng(b: Buffer): Image {
  let p = 8; let [w, h, depth, type] = [0, 0, 8, 6]; let pal: Buffer | null = null; let trans: Buffer | null = null; const data: Buffer[] = []
  while (p < b.length) { const n = b.readUInt32BE(p); const t = b.toString('latin1', p + 4, p + 8); const d = b.subarray(p + 8, p + 8 + n); if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); depth = d[8]!; type = d[9]! } else if (t === 'PLTE') pal = d; else if (t === 'tRNS') trans = d; else if (t === 'IDAT') data.push(d); p += 12 + n }
  const raw = inflateSync(Buffer.concat(data)); const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type]!; const bpp = Math.max(1, ch * depth >> 3); const row = Math.ceil(w * ch * depth / 8); const out = new Uint8Array(row * h)
  for (let y = 0, s = 0; y < h; y++) { const f = raw[s++]!; for (let x = 0; x < row; x++, s++) { const a = x >= bpp ? out[y * row + x - bpp]! : 0; const u = y ? out[(y - 1) * row + x]! : 0; const c = x >= bpp && y ? out[(y - 1) * row + x - bpp]! : 0; let v = raw[s]!; if (f === 1) v += a; else if (f === 2) v += u; else if (f === 3) v += (a + u) >> 1; else if (f === 4) { const q = a + u - c; const [i, j, k] = [Math.abs(q - a), Math.abs(q - u), Math.abs(q - c)]; v += i <= j && i <= k ? a : j <= k ? u : c } out[y * row + x] = v } }
  const H = Math.min(h, w); const px = new Uint8Array(w * H * 4); let clear = false; let glassy = false
  for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) {
    const get = (c: number) => { const bit = (x * ch + c) * depth; const v = out[y * row + (bit >> 3)]!; return depth === 8 ? v : depth === 16 ? v : (v >> (8 - depth - (bit & 7))) & ((1 << depth) - 1) }
    const i = (y * w + x) * 4; const max = depth < 8 ? (1 << depth) - 1 : 255; let [r, g, l, a] = [0, 0, 0, 255]
    if (type === 3) { const k = get(0); r = pal![k * 3]!; g = pal![k * 3 + 1]!; l = pal![k * 3 + 2]!; a = trans && k < trans.length ? trans[k]! : 255 } else if (type === 0 || type === 4) { const v = get(0); r = g = l = v * 255 / max; a = type === 4 ? get(1) : trans && trans.readUInt16BE(0) === v ? 0 : 255 } else { r = get(0); g = get(1); l = get(2); a = type === 6 ? get(3) : 255 }
    px.set([r, g, l, a], i); if (a < 20) clear = true; else if (a < 245) glassy = true
  }
  return { w, h: H, px, clear, glassy }
}

export interface Quad { p: number[][]; uv: number[][]; tex: Image; tint: boolean; cull: number[] | null; n: number[]; shade: boolean }
export interface Shape { quads: Quad[]; opaque: boolean }
type Json = Record<string, any> // eslint-disable-line
const DIRS: Record<string, number[]> = { up: [0, 1, 0], down: [0, -1, 0], north: [0, 0, -1], south: [0, 0, 1], west: [-1, 0, 0], east: [1, 0, 0] }
const WOOL = /^(white|orange|magenta|light_blue|yellow|lime|pink|gray|light_gray|cyan|purple|blue|brown|green|red|black)_/

/** Works out what every block looks like from the game's own files. */
export class Looks {
  private jar: Jar; private models = new Map<string, Json>(); private pics = new Map<string, Image>(); private shapes = new Map<string, Shape>()
  constructor(jar: Jar) { this.jar = jar }
  private json(path: string): Json | null { const b = this.jar.get(`assets/minecraft/${path}.json`); return b ? JSON.parse(b.toString()) : null }
  private model(name: string): Json { name = name.replace('minecraft:', ''); let m = this.models.get(name); if (m) return m; const own = this.json(`models/${name}`) ?? {}; const up = own.parent && !own.parent.includes('builtin') ? this.model(own.parent) : {}; m = { elements: own.elements ?? up.elements, textures: { ...up.textures, ...own.textures } }; this.models.set(name, m); return m }
  picture(name: string): Image { name = name.replace('minecraft:', ''); let i = this.pics.get(name); if (!i) { const b = this.jar.get(`assets/minecraft/textures/${name}.png`); i = b ? readPng(b) : { w: 1, h: 1, px: new Uint8Array([200, 0, 200, 255]), clear: false, glassy: false }; this.pics.set(name, i) } return i }

  shape(state: string): Shape {
    let s = this.shapes.get(state); if (!s) { s = this.work(state); this.shapes.set(state, s) } return s
  }
  private work(state: string): Shape {
    const [, name, props] = state.match(/^(?:minecraft:)?(\w+)(?:\[(.*)\])?$/)!; const has = Object.fromEntries((props ?? '').split(',').filter(Boolean).map(p => p.split('='))) as Record<string, string>; const quads: Quad[] = []
    if (/^(air|cave_air|void_air|light|barrier|moving_piston|structure_void)$/.test(name!)) return { quads, opaque: false }
    if (/^(water|lava|bubble_column)$/.test(name!)) { const top = has.level && +has.level > 0 && +has.level < 8 ? 14 - +has.level * 1.6 : 14.2; const deep = +(has.level ?? 0) >= 8; this.box(quads, [0, 0, 0], [16, deep ? 16 : top, 16], name === 'lava' ? 'block/lava_still' : 'block/water_still', name !== 'lava'); return { quads, opaque: false } }
    const wool = name!.match(WOOL)?.[1]
    if (/_bed$/.test(name!)) { this.box(quads, [0, 3, 0], [16, 9, 16], `block/${has.part === 'head' ? 'white' : wool}_wool`); return { quads, opaque: false } }
    if (/chest$/.test(name!)) { this.box(quads, [1, 0, 1], [15, 14, 15], name === 'ender_chest' ? 'block/obsidian' : 'block/oak_planks'); return { quads, opaque: false } }
    if (/_banner$/.test(name!)) { this.box(quads, [1, 0, 7], [15, 16, 9], `block/${wool}_wool`); return { quads, opaque: false } }
    if (/_sign$/.test(name!)) { this.box(quads, [0, 7, 7], [16, 15, 9], `block/${name!.replace(/_(wall_)?(hanging_)?sign$/, '')}_planks`); return { quads, opaque: false } }
    const bs = this.json(`blockstates/${name}`); if (!bs) return { quads, opaque: false }
    const fits = (w: Json): boolean => (w.OR ? w.OR.some(fits) : w.AND ? w.AND.every(fits) : Object.entries(w).every(([k, v]) => String(v).split('|').includes(has[k] ?? 'false')))
    const use: Json[] = []; const first = (a: Json | Json[]) => (Array.isArray(a) ? a[0]! : a)
    if (bs.variants) { for (const [k, v] of Object.entries(bs.variants)) if (k === '' || k.split(',').every(p => { const [a, b] = p.split('='); return has[a!] === undefined || has[a!] === b })) { use.push(first(v as Json)); break } } else for (const part of bs.multipart ?? []) if (!part.when || fits(part.when)) use.push(first(part.apply))
    let opaque = false
    for (const u of use) {
      const m = this.model(u.model); for (const e of m.elements ?? []) {
        const full = e.from.every((v: number) => v === 0) && e.to.every((v: number) => v === 16); let solid = full && Object.keys(e.faces).length === 6
        for (const [dir, f] of Object.entries(e.faces) as [string, Json][]) { let t = f.texture as string; for (let i = 0; i < 9 && t?.startsWith('#'); i++) t = m.textures[t.slice(1)]; const q = this.face(e, dir, f, this.picture(typeof t === 'object' ? (t as Json).sprite : t ?? 'missing'), u); quads.push(q); if (q.tex.clear || q.tex.glassy) solid = false }
        if (solid && !e.rotation) opaque = true
      }
    }
    if (has.waterlogged === 'true' || /^(kelp|kelp_plant|seagrass|tall_seagrass)$/.test(name!)) this.box(quads, [0, 0, 0], [16, 14.2, 16], 'block/water_still', true)
    return { quads, opaque }
  }
  private box(quads: Quad[], from: number[], to: number[], tex: string, tint = false) { for (const d of Object.keys(DIRS)) quads.push(this.face({ from, to }, d, tint ? { cullface: d, tintindex: 0 } : {}, this.picture(tex), {})) }

  private face(e: Json, dir: string, f: Json, tex: Image, u: Json): Quad {
    const [x0, y0, z0] = e.from as [number, number, number]; const [x1, y1, z1] = e.to as [number, number, number]
    const [p, d] = ({ up: [[[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [x0, z0, x1, z1]], down: [[[x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0]], [x0, 16 - z1, x1, 16 - z0]], north: [[[x1, y1, z0], [x0, y1, z0], [x0, y0, z0], [x1, y0, z0]], [16 - x1, 16 - y1, 16 - x0, 16 - y0]], south: [[[x0, y1, z1], [x1, y1, z1], [x1, y0, z1], [x0, y0, z1]], [x0, 16 - y1, x1, 16 - y0]], west: [[[x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [x0, y0, z0]], [z0, 16 - y1, z1, 16 - y0]], east: [[[x1, y1, z1], [x1, y1, z0], [x1, y0, z0], [x1, y0, z1]], [16 - z1, 16 - y1, 16 - z0, 16 - y0]] } as Record<string, [number[][], number[]]>)[dir]!
    const [a, b, c, g] = (f.uv ?? d) as [number, number, number, number]; let uv = [[a, b], [c, b], [c, g], [a, g]]; const r = (f.rotation ?? 0) / 90; uv = uv.map((_, i) => uv[(i + 4 - r) % 4]!)
    let n = [...DIRS[dir]!]; let pts = p.map(v => [...v])
    if (e.rotation?.axis) { const { origin: o, axis, angle, rescale } = e.rotation; const t = angle * Math.PI / 180; const k = rescale ? 1 / Math.cos(t) : 1; const [i, j] = axis === 'x' ? [1, 2] : axis === 'y' ? [2, 0] : [0, 1]; const turn = (v: number[], c0: number[], s: number) => { const [q, w] = [(v[i]! - c0[i]!) * s, (v[j]! - c0[j]!) * s]; const out = [...v]; out[i] = c0[i]! + q * Math.cos(t) - w * Math.sin(t); out[j] = c0[j]! + q * Math.sin(t) + w * Math.cos(t); return out }; pts = pts.map(v => turn(v, o, k)); n = turn(n, [0, 0, 0], 1) }
    const spin = (v: number[], m: number) => { let [x, y, z] = v.map(q => q - m) as [number, number, number]; for (let i = 0; i < (u.x ?? 0) / 90; i++) [y, z] = [z, -y]; for (let i = 0; i < (u.y ?? 0) / 90; i++) [x, z] = [-z, x]; return [x + m, y + m, z + m] }
    return { p: pts.map(v => spin(v, 8).map(q => q / 16)), uv: uv.map(v => [v[0]! / 16, v[1]! / 16]), tex, tint: f.tintindex !== undefined, cull: f.cullface ? spin(DIRS[f.cullface === 'bottom' ? 'down' : f.cullface]!, 0).map(Math.round) : null, n: spin(n, 0), shade: e.shade !== false }
  }
}
