import type { Reader } from './audit.js'
import type { SealedRef } from './vault.js'

const WINDOW = 90 * 1000
const LIMIT = 20_000

export class RecentReads {
  private readonly seen = new Map<string, number>()

  constructor(
    private readonly windowMs = WINDOW,
    private readonly limit = LIMIT,
    private readonly now: () => number = Date.now,
  ) {}

  unseen(reader: Reader, ref: SealedRef): string | null {
    const at = this.now()
    const key = this.key(reader, ref)
    const last = this.seen.get(key)
    if (last === undefined || at - last >= this.windowMs) return key
    this.touch(key, at)
    return null
  }

  remember(keys: readonly string[]): void {
    const at = this.now()
    for (const key of keys) this.touch(key, at)
  }

  get size(): number {
    return this.seen.size
  }

  private touch(key: string, at: number) {
    this.seen.delete(key)
    this.seen.set(key, at)
    while (this.seen.size > this.limit) {
      const oldest = this.seen.keys().next().value
      if (oldest === undefined) break
      this.seen.delete(oldest)
    }
  }

  private key(reader: Reader, ref: SealedRef): string {
    const who = 'personId' in reader ? `person:${reader.personId}` : `agent:${reader.agent}`
    return [who, reader.purpose, ref.subject.kind, ref.subject.id, ref.field, ref.scope ?? ''].join('|')
  }
}
