import type { Order, Phase } from './fort.ts'
import { flat, type Vec } from './vec.ts'

export interface Hands {
  run: (text: string, done: (ok: boolean, message: string) => void) => void
  goTo: (p: Vec) => void
  tell: (text: string) => void
  log: (text: string) => void
}

const PACE = 2     // ticks between commands
const MOST_PENDING = 60
const FINE = /noChange|fill\.failed|setblock\.noChange|commands\.setblock\.failed/ // already as we want it

/** Works through a building plan one command at a time, standing near each piece so the game has it loaded. */
export class Builder {
  readonly rest = () => this.todo.map(t => ({ name: t.phase, orders: [t.order] })) // what's left, to pick up again after a restart
  finished: 'yes' | 'no' | 'failed' = 'no'
  done = 0
  private todo: { order: Order; phase: string; strict: boolean; tries: number }[]
  private waiting = 0
  private pending = 0
  retries = new Map<string, number>()
  private spot: Vec | null = null
  private phase = ''
  private problems: string[] = []
  private hands: Hands
  private total: number
  private pace: number

  constructor(phases: Phase[], strictPhases: number, hands: Hands, pace = PACE) {
    this.pace = pace
    this.hands = hands
    this.todo = phases.flatMap((p, i) => p.orders.map(order => ({ order, phase: p.name, strict: i < strictPhases, tries: 0 })))
    this.total = this.todo.length
  }

  tick() {
    if (this.finished !== 'no') return
    if (this.waiting > 0) { this.waiting--; return }
    const next = this.todo[0]
    if (!next) {
      if (this.pending > 0) return
      this.finished = 'yes'
      this.hands.log(`Built: ${this.done} commands, ${this.problems.length} that didn't work${this.problems.length ? ': ' + this.problems.slice(0, 8).join(' | ') : ''}`)
      return
    }
    if (this.pending >= MOST_PENDING) return
    if ((next.strict || next.phase !== this.phase) && this.pending > 0) return // finish one stage before starting the next
    if (next.phase !== this.phase) { this.phase = next.phase; this.hands.tell(next.phase); this.hands.log(`${next.phase} (${this.done}/${this.total})`) }
    if (!this.spot || flat(this.spot, next.order.at) > 12) { this.spot = next.order.at; this.hands.goTo(this.spot); this.waiting = next.strict ? 40 : 8; return }
    this.todo.shift(); this.pending++; this.waiting = this.pace - 1
    this.hands.run(next.order.text, (ok, message) => {
      this.pending--
      // With feedback off, "nothing to change" comes back blank.
      if (ok || (!next.strict && !message.trim()) || FINE.test(message)) { this.done++; return }
      const key = message.split(' ')[0]!
      this.retries.set(key, (this.retries.get(key) ?? 0) + 1)
      if (++next.tries < 4) { this.todo.unshift(next); this.waiting = 20; this.spot = null; return }
      this.problems.push(`${next.order.text} -> ${message}`)
      if (next.strict) { this.finished = 'failed'; this.hands.log(`Stopped before building: ${this.problems[0]}`) }
    })
  }
}
