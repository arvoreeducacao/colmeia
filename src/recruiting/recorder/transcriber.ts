import type { TranscriptLine } from './client.js'

export type AudioTranscriber = { transcribe(recordingUrl: string): Promise<TranscriptLine[]> }

type Word = { text?: string; type?: string; start?: number; speaker_id?: string }

export function diarizedLines(words: Word[], speakerLabel: (n: number) => string): TranscriptLine[] {
  const lines: (TranscriptLine & { id: string })[] = []
  for (const word of words) {
    if (word.type !== 'word' || !word.text) continue
    const id = word.speaker_id || 'speaker_0'
    const last = lines.at(-1)
    if (last?.id === id) {
      last.text += word.text.startsWith(' ') ? word.text : ` ${word.text}`
      continue
    }
    lines.push({ id, speaker: '', text: word.text, atSeconds: Math.max(0, Math.round(word.start ?? 0)) })
  }
  const labels = new Map<string, string>()
  return lines.map(({ id, text, atSeconds }) => {
    if (!labels.has(id)) labels.set(id, speakerLabel(labels.size + 1))
    return { speaker: labels.get(id) as string, text: text.trim(), atSeconds }
  })
}

export function createElevenLabsTranscriber(apiKey: string, fetcher: typeof fetch = fetch): AudioTranscriber {
  return {
    async transcribe(recordingUrl) {
      const form = new FormData()
      form.append('model_id', 'scribe_v2')
      form.append('cloud_storage_url', recordingUrl)
      form.append('language_code', 'pt')
      form.append('diarize', 'true')
      const response = await fetcher('https://api.elevenlabs.io/v1/speech-to-text', {
        method: 'POST',
        headers: { 'xi-api-key': apiKey },
        body: form,
        signal: AbortSignal.timeout(15 * 60_000),
      })
      if (!response.ok) throw new Error(`speech to text answered ${response.status}`)
      const body = (await response.json()) as { words?: Word[] }
      return diarizedLines(body.words ?? [], (n) => `Pessoa ${n}`)
    },
  }
}
