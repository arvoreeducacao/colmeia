import {
  ArrowsInLineHorizontal,
  ArrowsOutLineHorizontal,
  Browser,
  ChatCircleText,
  FileText,
  Flask,
  FolderSimple,
  GitDiff,
  GitMerge,
  type Icon,
  PaperPlaneTilt,
  SidebarSimple,
  X,
} from '@phosphor-icons/react'
import { type PointerEvent, useCallback, useEffect, useMemo, useState } from 'react'
import {
  type CandidateAgent,
  type CodingOverview,
  codingApi,
  TrialRequestError,
  type WorkspaceFile,
} from '../api.js'
import { BriefText } from '../brief.js'
import { budgetUsed, dollars, failureOf, remaining, setPlace, watchingText } from '../copy.js'
import { InstalledButton } from '../setup/installed.js'
import { TeamMessages } from '../team-messages.js'
import { AgentDeck } from './agent-deck.js'
import { agentFailure, agentName, MAIN_AGENT, mergedText, pendingText, useAgents } from './agents.js'
import { BrowserPanel, type BrowserRequest } from './browser-panel.js'
import { ConfirmDialog } from './dialog.js'
import { kindOf } from './file-kinds.js'
import { FilesPanel, loadEditor } from './files-panel.js'
import { ChangesPanel, passedText, TestsPanel, useChanges, useVisibleTests } from './panels.js'
import { shortcut, useDark } from './theme.js'
import { useFileTabs, workspaceSource, workspaceStore } from './use-file-tabs.js'
import './files.css'
import './workspace.css'
import { say } from '../i18n.js'

type Tab = 'brief' | 'files' | 'changes' | 'tests' | 'browser'

const tabs = (): { id: Tab; label: string; icon: Icon }[] => [
  { id: 'brief', label: say('Enunciado', 'Brief'), icon: FileText },
  { id: 'files', label: say('Arquivos', 'Files'), icon: FolderSimple },
  { id: 'changes', label: say('Mudanças', 'Changes'), icon: GitDiff },
  { id: 'tests', label: say('Testes', 'Tests'), icon: Flask },
  { id: 'browser', label: say('Navegador', 'Browser'), icon: Browser },
]

const PANEL_KEY = 'colmeia:coding-panel'
const MIN_PANEL = 340
const MAX_PANEL = 980
const WIDE_PANEL = 640
const LOW_TIME_MS = 5 * 60_000
const FILES_MS = 5_000

export type PanelShape = { width: number; open: boolean }
const defaultShape: PanelShape = { width: 460, open: true }

export function readShape(raw: string | null): PanelShape {
  try {
    const saved = JSON.parse(raw ?? '') as Partial<PanelShape>
    if (typeof saved.width !== 'number' || typeof saved.open !== 'boolean') return defaultShape
    return { width: Math.min(MAX_PANEL, Math.max(MIN_PANEL, saved.width)), open: saved.open }
  } catch {
    return defaultShape
  }
}

const stored = () => {
  try {
    return window.localStorage.getItem(PANEL_KEY)
  } catch {
    return null
  }
}

const maxWidth = () => Math.max(MIN_PANEL, Math.min(MAX_PANEL, window.innerWidth - 500))

function Clock({ deadlineAt }: { deadlineAt: string }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const late = Date.parse(deadlineAt) - now < LOW_TIME_MS
  const text = remaining(deadlineAt, now)
  return (
    <span
      className={late ? 'w-clock late' : 'w-clock'}
      role="timer"
      aria-label={say(`Tempo que falta: ${text}`, `Time left: ${text}`)}
    >
      {text}
    </span>
  )
}

function SubmitDialog({
  overview,
  practice,
  tests,
  pending,
  onSubmit,
  onClose,
}: {
  overview: CodingOverview
  practice: boolean
  tests: string | null
  pending: string | null
  onSubmit: () => Promise<void>
  onClose: () => void
}) {
  const { position, total } = overview.set
  const last = position + 1 >= total
  const title = practice
    ? say('Encerrar o treino?', 'End the practice?')
    : total > 1
      ? say(`Entregar o desafio ${position + 1}?`, `Submit challenge ${position + 1}?`)
      : say('Entregar a prova?', 'Submit the interview?')
  return (
    <ConfirmDialog
      title={title}
      stay={say('Continuar aqui', 'Keep working')}
      confirm={practice ? say('Encerrar', 'End') : say('Entregar', 'Submit')}
      busy={practice ? say('Encerrando…', 'Ending…') : say('Entregando…', 'Submitting…')}
      failureOf={failureOf}
      onConfirm={onSubmit}
      onClose={onClose}
    >
      <p>
        {practice
          ? say(
              'O ambiente fecha. A prova começa quando você quiser.',
              'The environment closes. The interview starts when you want.',
            )
          : last
            ? say(
                'O ambiente fecha e não dá para mudar mais nada.',
                'The environment closes and nothing can change after that.',
              )
            : say(
                'Você não volta a este desafio. O próximo abre em seguida.',
                'You cannot come back to this challenge. The next one opens right after.',
              )}
      </p>
      {tests ? (
        <p>
          <b>{tests}</b> {say('testes passaram na última vez.', 'tests passed in the last run.')}
        </p>
      ) : null}
      {pending && !practice ? (
        <p className="w-warn">
          <i className="e-dot warn" />
          {pending}
        </p>
      ) : null}
    </ConfirmDialog>
  )
}

function AgentScope({
  agents,
  scope,
  onScope,
}: {
  agents: CandidateAgent[]
  scope: string
  onScope: (key: string) => void
}) {
  return (
    <fieldset className="w-scope" aria-label={say('De quem são as mudanças', 'Whose changes')}>
      <div className="w-modes">
        {agents.map((agent) => (
          <button
            key={agent.key}
            type="button"
            aria-pressed={agent.key === scope}
            onClick={() => onScope(agent.key)}
          >
            {agent.name ?? say('Projeto', 'Project')}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

type MergeNote = { kind: 'ok' | 'warn'; text: string; conflicts?: string[]; agent: string }

function MergeBar({
  token,
  agent,
  empty,
  onMerged,
}: {
  token: string
  agent: CandidateAgent
  empty: boolean
  onMerged: () => Promise<void>
}) {
  const [merging, setMerging] = useState(false)
  const [note, setNote] = useState<MergeNote | null>(null)
  const name = agentName(agent)
  const merge = async () => {
    setMerging(true)
    setNote(null)
    try {
      const result = await codingApi.mergeAgent(token, agent.key)
      await onMerged()
      setNote(
        result.merged
          ? { kind: 'ok', text: mergedText(name, result.files), agent: agent.key }
          : { kind: 'warn', text: '', conflicts: result.conflicts, agent: agent.key },
      )
    } catch (error) {
      setNote({ kind: 'warn', text: agentFailure(error), agent: agent.key })
    } finally {
      setMerging(false)
    }
  }
  return (
    <>
      <div className="w-merge">
        <p>{say('O que este agente mudou na cópia dele.', 'What this agent changed in its copy.')}</p>
        <button
          type="button"
          className="e-btn e-btn-primary"
          onClick={() => void merge()}
          disabled={merging || empty}
        >
          <GitMerge size={14} weight="bold" />{' '}
          {merging ? say('Juntando…', 'Merging…') : say('Juntar no projeto', 'Merge into the project')}
        </button>
      </div>
      {note ? (
        <div className="w-band" role="status">
          <i className={`e-dot ${note.kind}`} />
          <p>
            {note.conflicts ? (
              <>
                {say('Os dois lados mudaram', 'Both sides changed')}{' '}
                <code className="w-model">{note.conflicts.join(', ')}</code>.{' '}
                {say('Nada foi juntado. Peça ao Principal:', 'Nothing was merged. Ask Main:')}{' '}
                <code className="w-model">git merge agent/{note.agent}</code>
              </>
            ) : (
              note.text
            )}
          </p>
          <button
            type="button"
            className="w-icon"
            onClick={() => setNote(null)}
            aria-label={say('Fechar o aviso', 'Close the notice')}
          >
            <X size={12} weight="bold" />
          </button>
        </div>
      ) : null}
    </>
  )
}

function AgentChanges({
  token,
  agent,
  round,
  onMerged,
}: {
  token: string
  agent: CandidateAgent
  round: number
  onMerged: () => Promise<void>
}) {
  const files = useChanges(token, true, agent.key, round)
  return (
    <>
      <MergeBar token={token} agent={agent} empty={!files?.length} onMerged={onMerged} />
      <ChangesPanel files={files} />
    </>
  )
}

export function Workspace({
  token,
  overview,
  onSubmit,
  practice = false,
}: {
  token: string
  overview: CodingOverview
  onSubmit: () => Promise<void>
  practice?: boolean
}) {
  const attempt = practice ? overview.practice : overview.attempt
  const title = practice
    ? (overview.prep.practice?.title ?? say('Treino', 'Practice'))
    : overview.challenge.title
  const brief = practice ? (overview.prep.practice?.brief ?? '') : overview.challenge.brief
  const [shape, setShape] = useState(() => readShape(stored()))
  const [tab, setTab] = useState<Tab>('brief')
  const [dragging, setDragging] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [files, setFiles] = useState<WorkspaceFile[]>([])
  const [searchFocus, setSearchFocus] = useState(false)
  const searchFocused = useCallback(() => setSearchFocus(false), [])
  const [request, setRequest] = useState<BrowserRequest | null>(null)
  const [browserUsed, setBrowserUsed] = useState(false)
  const [read, setRead] = useState(overview.messages.at(-1)?.id ?? null)
  const [messagesOpen, setMessagesOpen] = useState(false)
  const dark = useDark()
  const store = useMemo(() => workspaceStore(token), [token])
  const onOpened = useCallback(
    (path: string) => void codingApi.event(token, { kind: 'file_open', path }).catch(() => undefined),
    [token],
  )
  const source = useMemo(() => workspaceSource(token), [token])
  const fileTabs = useFileTabs(store, onOpened)
  const tests = useVisibleTests(token, fileTabs.flush)
  const agents = useAgents(token)
  const [activeAgent, setActiveAgent] = useState(MAIN_AGENT)
  const [scope, setScope] = useState(MAIN_AGENT)
  const [round, setRound] = useState(0)
  const active = agents.list.some((agent) => agent.key === activeAgent) ? activeAgent : MAIN_AGENT
  const scoped = agents.list.find((agent) => agent.key === scope && scope !== MAIN_AGENT) ?? null
  const changesOpen = shape.open && tab === 'changes'
  const changes = useChanges(token, changesOpen, MAIN_AGENT, round)
  const command = overview.workspace?.testCommand ?? null

  useEffect(() => {
    void loadEditor()
  }, [])

  useEffect(() => {
    try {
      window.localStorage.setItem(PANEL_KEY, JSON.stringify(shape))
    } catch {
      return
    }
  }, [shape])

  useEffect(() => {
    let alive = true
    const load = async () => {
      const answer = await codingApi.files(token).catch(() => null)
      if (!alive || !answer) return
      setFiles((before) => (JSON.stringify(before) === JSON.stringify(answer.files) ? before : answer.files))
    }
    void load()
    const timer = setInterval(() => void load(), FILES_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [token])

  const show = (next: Tab) => {
    setTab(next)
    setShape((before) => ({ ...before, open: true }))
    if (next === 'browser') setBrowserUsed(true)
  }
  const runTests = () => {
    if (!command) return
    show('tests')
    void tests.start()
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || confirming) return
      const key = event.key.toLowerCase()
      const act =
        key === 'enter'
          ? runTests
          : key === 'p'
            ? () => {
                show('files')
                setSearchFocus(true)
              }
            : key === 'b'
              ? () => setShape((before) => ({ ...before, open: !before.open }))
              : key === 's'
                ? () => void fileTabs.flush()
                : null
      if (!act) return
      event.preventDefault()
      event.stopPropagation()
      act()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  if (!attempt) return null
  const used = budgetUsed(attempt.spentUsd, attempt.budgetUsd)
  const width = Math.min(shape.width, maxWidth())
  const wide = width >= WIDE_PANEL
  const setWidth = (next: number) =>
    setShape({ open: true, width: Math.round(Math.min(maxWidth(), Math.max(MIN_PANEL, next))) })
  const drag = (event: PointerEvent<HTMLHRElement>) => {
    event.preventDefault()
    const handle = event.currentTarget
    const from = event.clientX
    handle.setPointerCapture(event.pointerId)
    setDragging(true)
    const move = (moved: globalThis.PointerEvent) => setWidth(width + from - moved.clientX)
    const stop = () => {
      setDragging(false)
      handle.removeEventListener('pointermove', move)
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('lostpointercapture', stop, { once: true })
  }
  const failed = tests.run ? tests.run.passed < tests.run.total : false
  const label = tabs().find((item) => item.id === tab)?.label ?? ''
  const newest = overview.messages.at(-1)
  const unread = newest !== undefined && newest.id !== read
  const messagesShown = messagesOpen || unread
  const counts: Partial<Record<Tab, string>> = {
    files: files.length ? String(files.length) : '',
    changes:
      !scoped && changes?.length
        ? changes.length === 1
          ? say('1 arquivo', '1 file')
          : say(`${changes.length} arquivos`, `${changes.length} files`)
        : '',
  }
  const place = practice
    ? say('Treino, não conta para a avaliação', 'Practice, not graded')
    : overview.set.total > 1
      ? `${overview.openingTitle} · ${setPlace(overview.set.position, overview.set.total)}`
      : overview.openingTitle

  return (
    <div
      className={dragging ? 'w-app dragging' : 'w-app'}
      data-theme={dark ? 'dark' : 'light'}
      data-cera-palette="indigo"
    >
      <header className="w-head">
        <div className="w-title">
          <h1>{title}</h1>
          <span>{place}</span>
        </div>
        <div className="w-facts">
          {overview.messages.length > 0 && !messagesShown ? (
            <button type="button" className="e-btn e-btn-quiet" onClick={() => setMessagesOpen(true)}>
              <ChatCircleText size={16} weight="bold" /> {say('Mensagens', 'Messages')}
            </button>
          ) : null}
          {overview.watching.length > 0 ? (
            <span className="w-fact" role="status">
              <i className="e-dot agent" />
              {watchingText(overview.watching)}
            </span>
          ) : null}
          {overview.installed ? <InstalledButton installed={overview.installed} /> : null}
          {practice ? null : (
            <span className="w-fact">
              <i className="e-dot risk" />
              {say('Gravando', 'Recording')}
            </span>
          )}
          <span
            className="w-fact"
            title={say('Quanto da cota de IA você já usou', 'How much of your AI budget you used')}
          >
            {attempt.aiCut ? (
              say('IA desligada', 'AI is off')
            ) : (
              <>
                <span>
                  {say('IA', 'AI')} {dollars(attempt.spentUsd)}
                  <span className="w-fact-of">
                    {' '}
                    {say('de', 'of')} {dollars(attempt.budgetUsd)}
                  </span>
                </span>
                <span className={used > 85 ? 'w-meter high' : 'w-meter'}>
                  <i style={{ width: `${used}%` }} />
                </span>
              </>
            )}
          </span>
          <Clock deadlineAt={attempt.deadlineAt} />
          <button type="button" className="e-btn e-btn-primary" onClick={() => setConfirming(true)}>
            <PaperPlaneTilt size={15} weight="bold" />{' '}
            {practice ? say('Encerrar o treino', 'End practice') : say('Entregar', 'Submit')}
          </button>
        </div>
      </header>
      <main className="w-body">
        <AgentDeck
          token={token}
          model={overview.workspace?.model ?? null}
          aiCut={attempt.aiCut}
          restartedAt={attempt.restartedAt}
          agents={agents}
          active={active}
          onSelect={setActiveAgent}
        />
        {shape.open ? (
          <hr
            className="w-resizer"
            aria-orientation="vertical"
            aria-label={say('Largura do painel', 'Panel width')}
            aria-valuenow={width}
            aria-valuemin={MIN_PANEL}
            aria-valuemax={MAX_PANEL}
            tabIndex={0}
            onPointerDown={drag}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft') setWidth(width + 40)
              if (event.key === 'ArrowRight') setWidth(width - 40)
            }}
          />
        ) : null}
        <aside className="w-panel" style={{ width }} hidden={!shape.open} aria-label={label}>
          <header className="w-bar">
            <h2>{label}</h2>
            {counts[tab] ? <span className="w-count">{counts[tab]}</span> : null}
            <span className="w-end">
              <button
                type="button"
                className="w-icon"
                onClick={() => setWidth(wide ? defaultShape.width : window.innerWidth * 0.55)}
                aria-label={
                  wide
                    ? say('Estreitar o painel', 'Narrow the panel')
                    : say('Alargar o painel', 'Widen the panel')
                }
                title={
                  wide
                    ? say('Estreitar o painel', 'Narrow the panel')
                    : say('Alargar o painel', 'Widen the panel')
                }
              >
                {wide ? (
                  <ArrowsInLineHorizontal size={16} weight="bold" />
                ) : (
                  <ArrowsOutLineHorizontal size={16} weight="bold" />
                )}
              </button>
              <button
                type="button"
                className="w-icon"
                onClick={() => setShape({ ...shape, open: false })}
                aria-label={say('Fechar o painel', 'Close the panel')}
                title={`${say('Fechar o painel', 'Close the panel')} (${shortcut('B')})`}
              >
                <X size={16} weight="bold" />
              </button>
            </span>
          </header>
          {tab === 'brief' ? (
            <div className="w-scroll">
              <div className="w-brief">
                <BriefText text={brief} titled />
              </div>
            </div>
          ) : null}
          {tab === 'files' ? (
            <FilesPanel
              source={source}
              files={files}
              tabs={fileTabs}
              wide={wide}
              searchFocus={searchFocus}
              onSearchFocused={searchFocused}
              onOpenInBrowser={(path) => {
                setRequest({ address: { port: 0, path: `/${path}` }, nonce: Date.now() })
                show('browser')
              }}
            />
          ) : null}
          {tab === 'changes' ? (
            <>
              {agents.list.length > 1 ? (
                <AgentScope agents={agents.list} scope={scoped?.key ?? MAIN_AGENT} onScope={setScope} />
              ) : null}
              {scoped ? (
                <AgentChanges
                  key={scoped.key}
                  token={token}
                  agent={scoped}
                  round={round}
                  onMerged={async () => {
                    setRound((before) => before + 1)
                    await agents.refresh()
                  }}
                />
              ) : (
                <ChangesPanel
                  files={changes}
                  onOpen={(path) => {
                    fileTabs.open(path)
                    show('files')
                  }}
                />
              )}
            </>
          ) : null}
          {tab === 'tests' ? <TestsPanel command={command} state={tests} onRun={runTests} /> : null}
          {browserUsed ? (
            <div className="w-pane" hidden={tab !== 'browser'}>
              <BrowserPanel
                token={token}
                visible={shape.open && tab === 'browser'}
                request={request}
                htmlFiles={files.map((file) => file.path).filter((path) => kindOf(path) === 'html')}
              />
            </div>
          ) : null}
        </aside>
        <nav className="w-rail" aria-label={say('Painéis', 'Panels')}>
          {tabs().map(({ id, label: name, icon: Mark }) => {
            const on = shape.open && tab === id
            return (
              <button
                key={id}
                type="button"
                className={on ? 'w-icon on' : 'w-icon'}
                onClick={() => (on ? setShape({ ...shape, open: false }) : show(id))}
                aria-pressed={on}
                aria-label={
                  id === 'tests' && tests.run
                    ? say(
                        `${name}, ${passedText(tests.run)} passando`,
                        `${name}, ${passedText(tests.run)} passing`,
                      )
                    : name
                }
                title={name}
              >
                <Mark size={18} weight="bold" />
                {id === 'changes' && changes?.length ? (
                  <span className="w-badge">{changes.length}</span>
                ) : null}
                {id === 'tests' && tests.run ? <i className={failed ? 'e-dot risk' : 'e-dot ok'} /> : null}
              </button>
            )
          })}
          <button
            type="button"
            className="w-icon"
            onClick={() => setShape({ ...shape, open: !shape.open })}
            aria-label={
              shape.open ? say('Fechar o painel', 'Close the panel') : say('Abrir o painel', 'Open the panel')
            }
            title={`${shape.open ? say('Fechar o painel', 'Close the panel') : say('Abrir o painel', 'Open the panel')} (${shortcut('B')})`}
          >
            <SidebarSimple size={18} weight="bold" style={{ transform: 'scaleX(-1)' }} />
          </button>
        </nav>
        {messagesShown ? (
          <div className="w-ask w-toast">
            <TeamMessages messages={overview.messages} />
            <button
              type="button"
              className="e-btn"
              onClick={() => {
                setRead(newest?.id ?? null)
                setMessagesOpen(false)
              }}
            >
              {say('Fechar', 'Close')}
            </button>
          </div>
        ) : null}
      </main>
      <footer className="w-foot">
        <span>{say('Os arquivos se salvam sozinhos', 'Files save by themselves')}</span>
        <span className="w-push">
          <kbd className="w-kbd">{shortcut('↵')}</kbd>
          {say('rodar os testes', 'run the tests')}
        </span>
        <span>
          <kbd className="w-kbd">{shortcut('P')}</kbd>
          {say('achar arquivo', 'find a file')}
        </span>
        <span>
          <kbd className="w-kbd">{shortcut('B')}</kbd>
          {shape.open ? say('fechar o painel', 'close the panel') : say('abrir o painel', 'open the panel')}
        </span>
      </footer>
      {confirming ? (
        <SubmitDialog
          overview={overview}
          practice={practice}
          tests={tests.run ? passedText(tests.run) : null}
          pending={pendingText(agents.list)}
          onClose={() => setConfirming(false)}
          onSubmit={async () => {
            if (!(await fileTabs.flush())) throw new TrialRequestError(0, 'unsaved')
            await onSubmit()
          }}
        />
      ) : null}
    </div>
  )
}
