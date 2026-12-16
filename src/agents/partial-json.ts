export type Entry = readonly [string, unknown]

export function completedEntries(text: string): Entry[] {
  const start = text.indexOf('{')
  if (start < 0) return []
  const entries: Entry[] = []
  let depth = 0
  let inString = false
  let escaped = false
  let segmentStart = start + 1
  for (let index = start; index < text.length; index++) {
    const char = text[index]
    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') {
      inString = true
      continue
    }
    if (char === '{' || char === '[') {
      depth += 1
      continue
    }
    if (char === '}' || char === ']') {
      depth -= 1
      if (depth === 0) {
        pushEntry(entries, text.slice(segmentStart, index))
        return entries
      }
      continue
    }
    if (char === ',' && depth === 1) {
      pushEntry(entries, text.slice(segmentStart, index))
      segmentStart = index + 1
    }
  }
  return entries
}

function pushEntry(entries: Entry[], segment: string): void {
  if (!segment.trim()) return
  try {
    const parsed = JSON.parse(`{${segment}}`) as Record<string, unknown>
    for (const [key, value] of Object.entries(parsed)) entries.push([key, value])
  } catch {
    return
  }
}
