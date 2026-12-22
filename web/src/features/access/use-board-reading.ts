import { useCallback, useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { loadBoard, readNow } from './api.js'

export type ReadState = 'idle' | 'busy' | 'already' | 'off' | 'failed'

export function useBoardReading() {
  const [load, setLoad] = useState(() => loadBoard)
  const resource = useResource(load)
  const reload = useCallback(() => setLoad(() => (signal: AbortSignal) => loadBoard(signal)), [])
  const [readState, setReadState] = useState<ReadState>('idle')
  const run = async () => {
    setReadState('busy')
    try {
      const state = await readNow()
      setReadState(state === 'read' ? 'idle' : state === 'busy' ? 'already' : 'off')
      reload()
    } catch {
      setReadState('failed')
    }
  }
  return { resource, readState, reload, read: () => void run() }
}
