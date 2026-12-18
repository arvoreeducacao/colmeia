import type { MeetingRecorder, RecorderState, TranscriptLine } from './client.js'

export function fakeRecorder() {
  const joins: { meetingUrl: string; endsAt: string; reference: string }[] = []
  const states = new Map<string, RecorderState>()
  const transcripts = new Map<string, TranscriptLine[]>()
  const erased: string[] = []
  const recorder: MeetingRecorder = {
    async join(input) {
      joins.push(input)
      const botId = `bot_${joins.length}`
      states.set(botId, { phase: 'waiting', failure: null, recordedSeconds: null })
      return { botId }
    },
    async state(botId) {
      return states.get(botId) ?? { phase: 'waiting', failure: null, recordedSeconds: null }
    },
    async transcript(botId) {
      return transcripts.get(botId) ?? []
    },
    async recording(botId) {
      return states.get(botId)?.phase === 'ended'
        ? { url: `https://files.example.com/${botId}.mp4`, startedAtMs: 0 }
        : null
    },
    async erase(botId) {
      erased.push(botId)
    },
  }
  return { recorder, joins, states, transcripts, erased }
}
