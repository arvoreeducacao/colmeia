const WATCHING_MS = 25_000

export class Watchers {
  private readonly seen = new Map<string, Map<string, number>>()

  constructor(private readonly now: () => number = Date.now) {}

  mark(sessionId: string, personId: string): void {
    const people = this.seen.get(sessionId) ?? new Map<string, number>()
    people.set(personId, this.now())
    this.seen.set(sessionId, people)
  }

  current(sessionId: string): string[] {
    const people = this.seen.get(sessionId)
    if (!people) return []
    const cutoff = this.now() - WATCHING_MS
    for (const [personId, at] of people) if (at <= cutoff) people.delete(personId)
    if (!people.size) this.seen.delete(sessionId)
    return [...people.keys()]
  }
}
