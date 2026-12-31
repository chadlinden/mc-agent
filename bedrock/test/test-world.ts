import assert from 'node:assert/strict'
import { BlockMap, BlockTypes } from '../src/blocks.ts'

const types = new BlockTypes('1.26.70')
const firstOf = new Map<string, number>(); types.names.forEach((n, i) => { if (!firstOf.has(n)) firstOf.set(n, i) })

/** A pretend world made from a height function, which fort commands can be run against. */
export class TestWorld extends BlockMap {
  placed = new Map<string, string>()
  height: (x: number, z: number) => number
  constructor(height: (x: number, z: number) => number) { super(types); this.height = height }
  states = new Map<string, string>()
  put(x: number, y: number, z: number, name: string, state?: string) { assert.ok(firstOf.has(name), `no such block: ${name}`); const k = `${x},${y},${z}`; this.placed.set(k, name); if (state?.startsWith('[')) this.states.set(k, state); else this.states.delete(k) }
  override known(_x: number, y: number) { return y > -60 && y < 300 }
  override name(x: number, y: number, z: number) {
    const own = this.placed.get(`${x},${y},${z}`)
    if (own) return own
    const h = this.height(x, z)
    return y > h ? (y <= 60 ? 'water' : 'air') : y === h ? 'grass_block' : 'dirt'
  }
  override boxes(x: number, y: number, z: number) { return types.boxes[firstOf.get(this.name(x, y, z))!]! }
  override isWater(x: number, y: number, z: number) { return this.name(x, y, z) === 'water' }
  override isDanger() { return false }
  run(text: string) {
    const [cmd, ...a] = text.split(' ')
    if (cmd === '/setblock') this.put(+a[0]!, +a[1]!, +a[2]!, a[3]!, a[4])
    else if (cmd === '/fill') {
      const hollow = a.at(-1) === 'hollow'
      const [x0, y0, z0, x1, y1, z1] = a.slice(0, 6).map(Number) as [number, number, number, number, number, number]
      assert.ok((x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) <= 32768, text)
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
        const shell = x === x0 || x === x1 || y === y0 || y === y1 || z === z0 || z === z1
        this.put(x, y, z, hollow && !shell ? 'air' : a[6]!, a[7])
      }
    }
  }
}

