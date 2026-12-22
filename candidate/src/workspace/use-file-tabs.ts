import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { codingApi, LONG_PASTE_CHARS, TrialRequestError, type WorkspaceDoc } from '../api.js'

export type SaveState = 'saved' | 'saving' | 'error' | 'synced'
export type Doc = WorkspaceDoc | { missing: true }

export type FileStore = {
  read(path: string): Promise<Doc>
  save(path: string, text: string): Promise<void>
}

export type FileSource = {
  rawUrl(path: string, options?: { version?: number | null; download?: boolean }): string
  onPaste?: (path: string, chars: number) => void
}

type Pending = { text: string; timer: ReturnType<typeof setTimeout> | null; saving: Promise<boolean> | null }

const SAVE_MS = 700
const RETRY_MS = 3_000
const POLL_MS = 2_500

export const isMissing = (doc: Doc): doc is { missing: true } => 'missing' in doc

export function workspaceStore(token: string): FileStore {
  return {
    read: (path) =>
      codingApi.read(token, path).catch((error: unknown) => {
        if (error instanceof TrialRequestError && error.status === 404) return { missing: true }
        throw error
      }),
    save: async (path, text) => {
      await codingApi.save(token, path, text)
    },
  }
}

export function workspaceSource(token: string): FileSource {
  return {
    rawUrl: (path, options) => codingApi.rawUrl(token, path, options),
    onPaste: (path, chars) => {
      if (chars >= LONG_PASTE_CHARS) void codingApi.paste(token, 'editor', path, chars).catch(() => undefined)
    },
  }
}

export function createSaver(
  store: FileStore,
  {
    onState,
    saveMs = SAVE_MS,
    retryMs = RETRY_MS,
  }: { onState: (state: SaveState) => void; saveMs?: number; retryMs?: number },
) {
  const pending = new Map<string, Pending>()

  const saveNow = (path: string): Promise<boolean> => {
    const entry = pending.get(path)
    if (!entry) return Promise.resolve(true)
    if (entry.timer) clearTimeout(entry.timer)
    entry.timer = null
    if (entry.saving) return entry.saving.then(() => saveNow(path))
    const { text } = entry
    onState('saving')
    entry.saving = store
      .save(path, text)
      .then(
        () => true,
        () => false,
      )
      .then((ok) => {
        entry.saving = null
        if (ok && entry.text === text) {
          pending.delete(path)
          onState('saved')
        } else if (!ok) {
          onState('error')
          entry.timer ??= setTimeout(() => void saveNow(path), retryMs)
        }
        return ok
      })
    return entry.saving
  }

  return {
    has: (path: string) => pending.has(path),
    change(path: string, text: string) {
      const entry = pending.get(path) ?? { text, timer: null, saving: null }
      entry.text = text
      if (entry.timer) clearTimeout(entry.timer)
      entry.timer = setTimeout(() => void saveNow(path), saveMs)
      pending.set(path, entry)
    },
    saveNow,
    flush: async () => (await Promise.all([...pending.keys()].map(saveNow))).every(Boolean),
    stop() {
      for (const entry of pending.values()) if (entry.timer) clearTimeout(entry.timer)
    },
  }
}

export function useFileTabs(store: FileStore, onOpened: (path: string) => void) {
  const [tabs, setTabs] = useState<string[]>([])
  const [active, setActive] = useState<string | null>(null)
  const [docs, setDocs] = useState<Record<string, Doc>>({})
  const [saved, setSaved] = useState<SaveState>('saved')
  const seen = useRef(new Map<string, string>())
  const edits = useRef(new Map<string, number>())
  const saver = useMemo(() => createSaver(store, { onState: setSaved }), [store])

  const load = useCallback(
    async (path: string, polled = false) => {
      const edit = edits.current.get(path)
      const doc = await store.read(path).catch(() => null)
      if (!doc || saver.has(path) || edits.current.get(path) !== edit) return
      const content = isMissing(doc) ? null : doc.content
      const before = seen.current.get(path)
      if (content !== null) seen.current.set(path, content)
      setDocs((all) => (JSON.stringify(all[path]) === JSON.stringify(doc) ? all : { ...all, [path]: doc }))
      if (polled && content !== null && before !== undefined && content !== before) setSaved('synced')
    },
    [store, saver],
  )

  const activate = useCallback(
    (path: string) => {
      setActive(path)
      setSaved('saved')
      void load(path)
    },
    [load],
  )

  const open = useCallback(
    (path: string) => {
      setTabs((list) => (list.includes(path) ? list : [...list, path]))
      activate(path)
      onOpened(path)
    },
    [activate, onOpened],
  )

  const close = useCallback(
    (path: string) => {
      void saver.saveNow(path)
      const index = tabs.indexOf(path)
      const next = tabs.filter((item) => item !== path)
      setTabs(next)
      if (active !== path) return
      const neighbor = next[Math.min(index, next.length - 1)]
      if (neighbor) activate(neighbor)
      else setActive(null)
    },
    [tabs, active, activate, saver],
  )

  const change = useCallback(
    (path: string, text: string) => {
      if (!saver.has(path) && text === seen.current.get(path)) return
      edits.current.set(path, (edits.current.get(path) ?? 0) + 1)
      seen.current.set(path, text)
      setDocs((all) => {
        const doc = all[path]
        return doc && !isMissing(doc) ? { ...all, [path]: { ...doc, content: text } } : all
      })
      saver.change(path, text)
    },
    [saver],
  )

  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => void load(active, true), POLL_MS)
    return () => clearInterval(timer)
  }, [active, load])

  useEffect(() => {
    const leave = () => {
      if (document.visibilityState === 'hidden') void saver.flush()
    }
    document.addEventListener('visibilitychange', leave)
    return () => {
      document.removeEventListener('visibilitychange', leave)
      void saver.flush()
    }
  }, [saver])

  return { tabs, active, docs, saved, open, close, activate, change, flush: saver.flush }
}

export type FileTabs = ReturnType<typeof useFileTabs>
