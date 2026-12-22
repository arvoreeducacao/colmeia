import { useEffect, useMemo, useRef, useState } from 'react'
import { FilesPanel } from '../../../../candidate/src/workspace/files-panel.js'
import { type FileStore, useFileTabs } from '../../../../candidate/src/workspace/use-file-tabs.js'
import '../../../../candidate/src/workspace/files.css'
import { ApiError } from '../../api/fetch-json.js'
import { Checkbox } from '../../ui/checkbox.js'
import type { RecruitingClient } from './api/client.js'
import type { WatchedFile } from './api/schemas.js'
import { messages } from './messages.js'

const text = messages.live.code
const FILES_POLL_MS = 5_000
const nothing = () => undefined

export function LiveFiles({
  client,
  sessionId,
  focus,
  wide,
}: {
  client: RecruitingClient
  sessionId: string
  focus: string | null
  wide: boolean
}) {
  const [files, setFiles] = useState<WatchedFile[]>([])
  const [follow, setFollow] = useState(true)
  const followed = useRef<string | null>(null)
  const store = useMemo<FileStore>(
    () => ({
      read: (path) =>
        client.getAttemptFile(sessionId, path).catch((error: unknown) => {
          if (error instanceof ApiError && error.status === 404) return { missing: true }
          throw error
        }),
      save: async () => undefined,
    }),
    [client, sessionId],
  )
  const source = useMemo(
    () => ({
      rawUrl: (path: string, options?: { version?: number | null; download?: boolean }) =>
        client.attemptFileUrl(sessionId, path, options),
    }),
    [client, sessionId],
  )
  const tabs = useFileTabs(store, nothing)
  const { open } = tabs

  useEffect(() => {
    let alive = true
    const pull = () =>
      client.getAttemptFiles(sessionId).then(
        (found) => alive && setFiles(found),
        () => undefined,
      )
    void pull()
    const timer = setInterval(() => void pull(), FILES_POLL_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [client, sessionId])

  useEffect(() => {
    if (!follow || !focus || focus === followed.current) return
    followed.current = focus
    open(focus)
  }, [follow, focus, open])

  return (
    <FilesPanel
      key={wide ? 'wide' : 'narrow'}
      source={source}
      files={files}
      tabs={tabs}
      wide={wide}
      readOnly
      toolbar={
        <div className="rc-live-follow">
          <Checkbox
            checked={follow}
            onChange={(next) => {
              followed.current = null
              setFollow(next)
            }}
          >
            {text.follow}
          </Checkbox>
          {follow && focus ? <code>{focus}</code> : null}
        </div>
      }
    />
  )
}
