export type DiffLine = { id: number; kind: 'add' | 'del' | 'ctx' | 'hunk'; text: string }
export type DiffFile = {
  path: string
  change: 'added' | 'removed' | 'changed'
  added: number
  removed: number
  lines: DiffLine[]
}

const fileHeader = /^diff --git a\/(.+?) b\/(.+)$/

export function parseDiff(diff: string | null): DiffFile[] {
  if (!diff) return []
  const files: DiffFile[] = []
  let current: DiffFile | null = null
  let inHunk = false
  for (const line of diff.split('\n')) {
    const header = fileHeader.exec(line)
    if (header) {
      current = { path: header[2] ?? header[1] ?? '', change: 'changed', added: 0, removed: 0, lines: [] }
      files.push(current)
      inHunk = false
      continue
    }
    if (!current) continue
    if (!inHunk) {
      if (line.startsWith('new file')) current.change = 'added'
      else if (line.startsWith('deleted file')) current.change = 'removed'
      if (!line.startsWith('@@')) continue
    }
    if (line.startsWith('@@')) {
      inHunk = true
      current.lines.push({ id: current.lines.length, kind: 'hunk', text: line })
    } else if (line.startsWith('+')) {
      current.added += 1
      current.lines.push({ id: current.lines.length, kind: 'add', text: line.slice(1) })
    } else if (line.startsWith('-')) {
      current.removed += 1
      current.lines.push({ id: current.lines.length, kind: 'del', text: line.slice(1) })
    } else if (!line.startsWith('\\')) {
      current.lines.push({
        id: current.lines.length,
        kind: 'ctx',
        text: line.startsWith(' ') ? line.slice(1) : line,
      })
    }
  }
  for (const file of files) {
    while (file.lines.at(-1)?.kind === 'ctx' && file.lines.at(-1)?.text === '') file.lines.pop()
  }
  return files
}
