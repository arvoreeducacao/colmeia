import { Trash, UploadSimple } from '@phosphor-icons/react'
import { type DragEvent, type RefObject, useCallback, useEffect, useId, useRef, useState } from 'react'
import { type CandidateSetup, codingApi, type SkippedFile } from '../api.js'
import { setupFailure, skipReasons, setupText as text } from './messages.js'
import { SetupPreview } from './preview.js'
import './setup.css'

export type FlushRef = RefObject<(() => Promise<void>) | null>

const SAVE_DELAY_MS = 900
const MCP_EXAMPLE = `{
  "mcpServers": {
    "context7": { "command": "npx", "args": ["-y", "@upstash/context7-mcp"] }
  }
}`

export const hasSomething = (setup: CandidateSetup) =>
  setup.skills.length > 0 || setup.claudeMd !== null || setup.mcpServers.length > 0

export const setupShown = (setup: CandidateSetup) =>
  setup.locked
    ? hasSomething(setup)
    : setup.bring.skills || setup.bring.claudeMd || setup.bring.mcpServers || hasSomething(setup)

function Failure({ children }: { children: string | null }) {
  if (!children) return null
  return (
    <p className="c-alert" role="alert">
      {children}
    </p>
  )
}

function PasteSkill({
  onAdd,
  onClose,
}: {
  onAdd: (name: string, content: string) => Promise<boolean>
  onClose: () => void
}) {
  const nameId = useId()
  const hintId = useId()
  const bodyId = useId()
  const [name, setName] = useState('')
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)
  const first = useRef<HTMLInputElement>(null)
  useEffect(() => first.current?.focus(), [])
  return (
    <form
      className="s-paste"
      onSubmit={async (event) => {
        event.preventDefault()
        setSending(true)
        if (await onAdd(name, body)) onClose()
        else setSending(false)
      }}
    >
      <div className="e-field">
        <label className="e-label" htmlFor={nameId}>
          {text().pasteName}
        </label>
        <input
          ref={first}
          id={nameId}
          className="e-control e-control-md e-input"
          value={name}
          maxLength={200}
          autoComplete="off"
          aria-describedby={hintId}
          onChange={(event) => setName(event.target.value)}
        />
        <span id={hintId} className="e-field-hint">
          {text().pasteNameHint}
        </span>
      </div>
      <div className="e-field">
        <label className="e-label" htmlFor={bodyId}>
          {text().pasteBody}
        </label>
        <textarea
          id={bodyId}
          className="e-control e-textarea s-code"
          rows={8}
          value={body}
          spellCheck={false}
          onChange={(event) => setBody(event.target.value)}
        />
      </div>
      <div className="c-actions">
        <button type="submit" className="e-btn e-btn-primary" disabled={sending || !body.trim()}>
          {sending ? text().adding : text().add}
        </button>
        <button type="button" className="e-btn e-btn-quiet" onClick={onClose} disabled={sending}>
          {text().cancel}
        </button>
      </div>
    </form>
  )
}

function Skipped({ files }: { files: SkippedFile[] }) {
  if (!files.length) return null
  return (
    <div className="s-skipped" role="status">
      <p>{text().skipped}</p>
      <ul>
        {files.map((file) => (
          <li key={file.path}>
            <code>{file.path}</code> · {skipReasons()[file.reason]}
          </li>
        ))}
      </ul>
    </div>
  )
}

function Skills({
  token,
  setup,
  onChange,
}: {
  token: string
  setup: CandidateSetup
  onChange: (setup: CandidateSetup) => void
}) {
  const titleId = useId()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<'zip' | 'remove' | null>(null)
  const [pasting, setPasting] = useState(false)
  const [over, setOver] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [skipped, setSkipped] = useState<SkippedFile[]>([])
  const open = !setup.locked && setup.bring.skills

  const run = async (work: () => Promise<CandidateSetup & { skipped?: SkippedFile[] }>) => {
    setFailure(null)
    setSkipped([])
    try {
      const { skipped: left = [], ...next } = await work()
      onChange(next)
      setSkipped(left)
      return true
    } catch (error) {
      setFailure(setupFailure(error))
      return false
    }
  }
  const send = async (file: File | undefined) => {
    if (!file || busy) return
    setBusy('zip')
    await run(() => codingApi.sendSkills(token, file))
    setBusy(null)
  }
  const drop = {
    onDragOver: (event: DragEvent) => {
      event.preventDefault()
      setOver(true)
    },
    onDragLeave: () => setOver(false),
    onDrop: (event: DragEvent) => {
      event.preventDefault()
      setOver(false)
      void send(event.dataTransfer.files[0])
    },
  }

  return (
    <section
      className={over ? 's-part over' : 's-part'}
      aria-labelledby={titleId}
      aria-busy={busy !== null}
      {...(open ? drop : {})}
    >
      <div className="s-head">
        <h3 id={titleId}>{text().skills}</h3>
        {open ? (
          <div className="s-tools">
            <button
              type="button"
              className="e-btn"
              disabled={busy !== null}
              onClick={() => input.current?.click()}
            >
              <UploadSimple aria-hidden="true" />
              {busy === 'zip' ? text().sending : text().sendZip}
            </button>
            <button
              type="button"
              className="e-btn e-btn-quiet"
              aria-expanded={pasting}
              onClick={() => setPasting((before) => !before)}
            >
              {text().paste}
            </button>
            <input
              ref={input}
              type="file"
              accept=".zip,application/zip"
              hidden
              onChange={(event) => {
                const file = event.currentTarget.files?.[0]
                event.currentTarget.value = ''
                void send(file)
              }}
            />
          </div>
        ) : null}
      </div>
      {open && !setup.skills.length ? <p className="c-muted">{text().skillsHint}</p> : null}
      {open && pasting ? (
        <PasteSkill
          onAdd={(name, content) => run(() => codingApi.pasteSkill(token, name, content))}
          onClose={() => setPasting(false)}
        />
      ) : null}
      <Failure>{failure}</Failure>
      <Skipped files={skipped} />
      {setup.skills.length ? (
        <ul className="s-items">
          {setup.skills.map((skill) => (
            <li key={skill.name}>
              <div>
                <b>{skill.name}</b>
                <span>
                  {skill.description ? `${skill.description} · ` : ''}
                  {text().files(skill.files.length)}
                </span>
              </div>
              {setup.locked ? null : (
                <button
                  type="button"
                  className="e-btn e-btn-quiet s-remove"
                  aria-label={text().remove(skill.name)}
                  title={text().remove(skill.name)}
                  disabled={busy !== null}
                  onClick={async () => {
                    setBusy('remove')
                    await run(() => codingApi.removeSkill(token, skill.name))
                    setBusy(null)
                  }}
                >
                  <Trash aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}

function McpServers({
  token,
  setup,
  onChange,
}: {
  token: string
  setup: CandidateSetup
  onChange: (setup: CandidateSetup) => void
}) {
  const titleId = useId()
  const hintId = useId()
  const bodyId = useId()
  const [busy, setBusy] = useState<'add' | 'remove' | null>(null)
  const [adding, setAdding] = useState(false)
  const [body, setBody] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const open = !setup.locked && setup.bring.mcpServers
  useEffect(() => {
    if (adding) field.current?.focus()
  }, [adding])

  const run = async (kind: 'add' | 'remove', work: () => Promise<CandidateSetup>) => {
    setBusy(kind)
    setFailure(null)
    try {
      onChange(await work())
      return true
    } catch (error) {
      setFailure(setupFailure(error))
      return false
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="s-part" aria-labelledby={titleId} aria-busy={busy !== null}>
      <div className="s-head">
        <h3 id={titleId}>{text().mcp}</h3>
        {open ? (
          <button
            type="button"
            className="e-btn e-btn-quiet"
            aria-expanded={adding}
            onClick={() => setAdding((before) => !before)}
          >
            {text().mcpPaste}
          </button>
        ) : null}
      </div>
      {open && !setup.mcpServers.length ? (
        <p className="c-muted">{setup.remoteMcp ? text().mcpRemoteHint : text().mcpHint}</p>
      ) : null}
      {open && adding ? (
        <form
          className="s-paste"
          onSubmit={async (event) => {
            event.preventDefault()
            if (!(await run('add', () => codingApi.addMcpServers(token, body)))) return
            setBody('')
            setAdding(false)
          }}
        >
          <div className="e-field">
            <label className="e-label" htmlFor={bodyId}>
              {text().mcpBody}
            </label>
            <textarea
              ref={field}
              id={bodyId}
              className="e-control e-textarea s-code"
              rows={8}
              value={body}
              spellCheck={false}
              aria-describedby={hintId}
              placeholder={MCP_EXAMPLE}
              onChange={(event) => setBody(event.target.value)}
            />
            <span id={hintId} className="e-field-hint">
              {setup.remoteMcp ? text().mcpRemoteBodyHint : text().mcpBodyHint}
            </span>
          </div>
          <div className="c-actions">
            <button type="submit" className="e-btn e-btn-primary" disabled={busy !== null || !body.trim()}>
              {busy === 'add' ? text().adding : text().add}
            </button>
            <button
              type="button"
              className="e-btn e-btn-quiet"
              onClick={() => setAdding(false)}
              disabled={busy !== null}
            >
              {text().cancel}
            </button>
          </div>
        </form>
      ) : null}
      <Failure>{failure}</Failure>
      {setup.mcpServers.length ? (
        <ul className="s-items">
          {setup.mcpServers.map((server) => (
            <li key={server.name}>
              <div>
                <b>{server.name}</b>
                <span>{server.detail}</span>
              </div>
              {setup.locked ? null : (
                <button
                  type="button"
                  className="e-btn e-btn-quiet s-remove"
                  aria-label={text().remove(server.name)}
                  title={text().remove(server.name)}
                  disabled={busy !== null}
                  onClick={() => run('remove', () => codingApi.removeMcpServer(token, server.name))}
                >
                  <Trash aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}

type SaveState = 'clean' | 'dirty' | 'saving' | 'saved' | 'failed'

function ClaudeMd({
  token,
  setup,
  flush,
  onChange,
}: {
  token: string
  setup: CandidateSetup
  flush: FlushRef
  onChange: (setup: CandidateSetup) => void
}) {
  const fieldId = useId()
  const [value, setValue] = useState(setup.claudeMd ?? '')
  const [state, setState] = useState<SaveState>(setup.claudeMd ? 'saved' : 'clean')
  const [failure, setFailure] = useState<string | null>(null)
  const latest = useRef(value)
  const stored = useRef(setup.claudeMd ?? '')
  const saving = useRef<Promise<void> | null>(null)
  const locked = setup.locked || !setup.bring.claudeMd

  const save = useCallback(async () => {
    while (saving.current) await saving.current
    const content = latest.current
    if (content === stored.current) return
    setState('saving')
    saving.current = codingApi
      .saveClaudeMd(token, content)
      .then((next) => {
        stored.current = content
        setFailure(null)
        setState(latest.current === content ? (content.trim() ? 'saved' : 'clean') : 'dirty')
        onChange(next)
      })
      .catch((error: unknown) => {
        setState('failed')
        setFailure(setupFailure(error))
        throw error
      })
      .finally(() => {
        saving.current = null
      })
    await saving.current
  }, [token, onChange])

  useEffect(() => {
    if (locked) return
    flush.current = save
    return () => {
      flush.current = null
    }
  }, [flush, save, locked])

  useEffect(() => {
    if (value === stored.current) return
    const timer = setTimeout(() => void save().catch(() => undefined), SAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [value, save])

  const status =
    state === 'saving'
      ? text().saving
      : state === 'saved' && !setup.locked
        ? text().saved
        : state === 'failed'
          ? text().notSaved
          : ''

  return (
    <section className="s-part">
      <div className="s-head">
        <h3>
          <label htmlFor={fieldId}>CLAUDE.md</label>
        </h3>
        <span className="s-status" role="status">
          {status ? (
            <>
              <i className={state === 'saved' ? 'e-dot ok' : state === 'failed' ? 'e-dot risk' : 'e-dot'} />
              {status}
            </>
          ) : null}
        </span>
      </div>
      <p className="c-muted">{text().claudeMdHint}</p>
      <textarea
        id={fieldId}
        className="e-control e-textarea s-code"
        rows={5}
        value={value}
        readOnly={locked}
        spellCheck={false}
        placeholder={locked ? undefined : text().claudeMdPlaceholder}
        onChange={(event) => {
          latest.current = event.target.value
          setValue(event.target.value)
          setState('dirty')
        }}
        onBlur={() => void save().catch(() => undefined)}
      />
      <Failure>{failure}</Failure>
    </section>
  )
}

export type SetupState = {
  setup: CandidateSetup | null
  failed: boolean
  change: (setup: CandidateSetup) => void
}

export const broughtItems = (setup: CandidateSetup | null) =>
  setup ? setup.skills.length + setup.mcpServers.length + (setup.claudeMd === null ? 0 : 1) : 0

export function useCandidateSetup(token: string): SetupState {
  const [setup, setSetup] = useState<CandidateSetup | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    codingApi.setup(token).then(
      (loaded) => alive && setSetup(loaded),
      () => alive && setFailed(true),
    )
    return () => {
      alive = false
    }
  }, [token])
  return { setup, failed, change: setSetup }
}

export function BringSetup({
  token,
  state: { setup, failed, change },
  flush,
}: {
  token: string
  state: SetupState
  flush: FlushRef
}) {
  return (
    <div className="s-setup" aria-busy={!setup && !failed}>
      {failed ? <p className="c-muted">{text().loadFailed}</p> : null}
      {!setup && !failed ? <p className="c-muted">{text().loading}</p> : null}
      {setup && (setup.skills.length || (!setup.locked && setup.bring.skills)) ? (
        <Skills token={token} setup={setup} onChange={change} />
      ) : null}
      {setup && (setup.claudeMd !== null || (!setup.locked && setup.bring.claudeMd)) ? (
        <ClaudeMd token={token} setup={setup} flush={flush} onChange={change} />
      ) : null}
      {setup && (setup.mcpServers.length || (!setup.locked && setup.bring.mcpServers)) ? (
        <McpServers token={token} setup={setup} onChange={change} />
      ) : null}
      {setup && !setup.locked ? <SetupPreview setup={setup} /> : null}
    </div>
  )
}
