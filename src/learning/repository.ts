import type { Track } from './content.js'
import type { LessonCompletion } from './model.js'

export type TrackCompletion = { id: string; personId: string; trackId: string; completedAt: string }

export type LearningRepository = {
  listTracks(): Promise<Track[]>
  saveTrack(track: Track): Promise<void>
  listLessonCompletions(personId?: string): Promise<LessonCompletion[]>
  addLessonCompletion(completion: LessonCompletion): Promise<void>
  addTrackCompletion(completion: TrackCompletion): Promise<TrackCompletion>
  listTrackCompletions(trackId?: string): Promise<TrackCompletion[]>
}

export class InMemoryLearningRepository implements LearningRepository {
  private readonly tracks = new Map<string, Track>()
  private readonly lessons: LessonCompletion[] = []
  private readonly finished = new Map<string, TrackCompletion>()

  constructor(tracks: readonly Track[] = []) {
    for (const track of tracks) this.tracks.set(track.id, structuredClone(track))
  }

  async listTracks() {
    return [...this.tracks.values()].map((track) => structuredClone(track))
  }

  async saveTrack(track: Track) {
    this.tracks.set(track.id, structuredClone(track))
  }

  async listLessonCompletions(personId?: string) {
    return this.lessons
      .filter((item) => personId === undefined || item.personId === personId)
      .map((item) => ({
        ...item,
      }))
  }

  async addLessonCompletion(completion: LessonCompletion) {
    this.lessons.push({ ...completion })
  }

  async addTrackCompletion(completion: TrackCompletion) {
    const key = `${completion.personId}:${completion.trackId}`
    const existing = this.finished.get(key)
    if (existing) return { ...existing }
    this.finished.set(key, { ...completion })
    return { ...completion }
  }

  async listTrackCompletions(trackId?: string) {
    return [...this.finished.values()]
      .filter((item) => trackId === undefined || item.trackId === trackId)
      .map((item) => ({ ...item }))
  }
}
