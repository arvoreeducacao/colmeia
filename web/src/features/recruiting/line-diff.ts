export type LineChange = { id: number; kind: 'add' | 'del' | 'ctx'; text: string }

export function lineDiff(before: string, after: string): LineChange[] {
  const a = before.trim().split('\n')
  const b = after.trim().split('\n')
  const common = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  const at = (i: number, j: number) => common[i]?.[j] ?? 0
  for (let i = a.length - 1; i >= 0; i--) {
    const row = common[i] as number[]
    for (let j = b.length - 1; j >= 0; j--) {
      row[j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1))
    }
  }
  const lines: LineChange[] = []
  const push = (kind: LineChange['kind'], text = '') => lines.push({ id: lines.length, kind, text })
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      push('ctx', a[i])
      i++
      j++
    } else if (i < a.length && (j >= b.length || at(i + 1, j) >= at(i, j + 1))) push('del', a[i++])
    else push('add', b[j++])
  }
  return lines
}
