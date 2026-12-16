export type StreamEvent = { event: string; data: string }

export function parseEvents(chunk: string): { events: StreamEvent[]; rest: string } {
  const blocks = chunk.replace(/\r\n/g, '\n').split('\n\n')
  const rest = blocks.pop() ?? ''
  const events = blocks.flatMap((block) => {
    let event = 'message'
    const data: string[] = []
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim()
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
    }
    return data.length > 0 ? [{ event, data: data.join('\n') }] : []
  })
  return { events, rest }
}

export async function readEvents(response: Response, onEvent: (event: StreamEvent) => void): Promise<void> {
  if (!response.body) return
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    buffer += decoder.decode(value, { stream: !done })
    const { events, rest } = parseEvents(done ? `${buffer}\n\n` : buffer)
    buffer = rest
    for (const event of events) onEvent(event)
    if (done) return
  }
}
