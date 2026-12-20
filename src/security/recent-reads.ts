import type { Reader } from './audit.js'
import type { SealedRef } from './vault.js'

const DAY = 24 * 60 * 60 * 1000

export class RecentReads {
  private readonly seen = new Map<string, number>()

  constructor(
    private readonly windowMs = DAY,
    private readonly now: () => number = Date.now,
  ) {}

  firstTime(reader: Reader, ref: SealedRef): boolean {
    const at = this.now()
    const who = 'personId' in reader ? `person:${reader.personId}` : `agent:${reader.agent}`
    const key = [who, reader.purpose, ref.subject.kind, ref.subject.id, ref.field, ref.scope ?? ''].join('|')
    const last = this.seen.get(key)
    if (last !== undefined && at - last < this.windowMs) return false
    this.seen.set(key, at)
    if (this.seen.size > 50_000) this.prune(at)
    return true
  }

  private prune(at: number) {
    for (const [key, last] of this.seen) if (at - last >= this.windowMs) this.seen.delete(key)
  }
}
