export type KeyInput = {
  key: string
  code: string
  keyCode: number
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
}

const buttons = ['left', 'middle', 'right'] as const

export const modifiersOf = (event: Pick<KeyInput, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>): number =>
  (event.altKey ? 1 : 0) + (event.ctrlKey || event.metaKey ? 2 : 0) + (event.shiftKey ? 8 : 0)

export const buttonOf = (button: number): 'left' | 'middle' | 'right' | 'none' => buttons[button] ?? 'none'

export function keyMessage(event: KeyInput, phase: 'down' | 'up') {
  const printable = event.key.length === 1 && !event.ctrlKey && !event.metaKey
  const text = printable ? event.key : event.key === 'Enter' ? '\r' : ''
  return {
    type: 'key',
    event: phase === 'up' ? 'keyUp' : text ? 'keyDown' : 'rawKeyDown',
    key: event.key === 'Meta' ? 'Control' : event.key,
    code: event.code,
    keyCode: event.keyCode,
    modifiers: modifiersOf(event),
    ...(phase === 'down' && text ? { text } : {}),
  }
}

export function pointIn(
  point: { x: number; y: number },
  box: { left: number; top: number; width: number; height: number },
  frame: { width: number; height: number },
): { x: number; y: number } {
  const scale = Math.max(frame.width / box.width, frame.height / box.height)
  return { x: Math.round((point.x - box.left) * scale), y: Math.round((point.y - box.top) * scale) }
}
