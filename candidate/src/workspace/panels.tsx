import { FileText, Flask, GitDiff, type Icon, Play } from '@phosphor-icons/react'
import { type ReactNode, useEffect, useState } from 'react'
import { type DiffFile, parseDiff } from '../../../web/src/features/recruiting/diff.js'
import { codingApi, type TestRun, TrialRequestError } from '../api.js'
import { failureOf } from '../copy.js'
import { say } from '../i18n.js'
import { ESCAPES, parseTestLines } from './test-lines.js'

const MAX_LINES = 1_200

export function Empty({ icon: Mark, title, children }: { icon: Icon; title: string; children?: ReactNode }) {
  return (
    <div className="w-empty">
      <Mark size={20} weight="bold" aria-hidden="true" />
      <b>{title}</b>
      {children}
    </div>
  )
}

const POLL_ACTIVE_MS = 4_000
const POLL_IDLE_MS = 12_000

export function useChanges(token: string, active: boolean, agent = 'main', round = 0): DiffFile[] | null {
  const [files, setFiles] = useState<DiffFile[] | null>(null)
  useEffect(() => {
    let alive = true
    let before: string | null = null
    void round
    const load = async () => {
      const answer = await codingApi.changes(token, agent).catch(() => null)
      if (!alive || !answer || answer.diff === before) return
      before = answer.diff
      setFiles(parseDiff(answer.diff))
    }
    void load()
    const timer = setInterval(() => void load(), active ? POLL_ACTIVE_MS : POLL_IDLE_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [token, active, agent, round])
  return files
}

export type NumberedLine = {
  id: number
  kind: 'add' | 'del' | 'ctx' | 'hunk'
  number: number | null
  text: string
}

export function numbered(file: DiffFile): NumberedLine[] {
  let before = 0
  let after = 0
  return file.lines.slice(0, MAX_LINES).map((line) => {
    if (line.kind === 'hunk') {
      const range = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line.text)
      before = Number(range?.[1] ?? 1)
      after = Number(range?.[2] ?? 1)
      return { ...line, number: null }
    }
    if (line.kind === 'del') return { ...line, number: before++ }
    if (line.kind === 'ctx') before++
    return { ...line, number: after++ }
  })
}

const signs = { add: '+', del: '−', ctx: ' ', hunk: '' }
const changeLabels = () => ({ added: say('novo', 'new'), removed: say('apagado', 'deleted'), changed: null })

export function ChangesPanel({
  files,
  onOpen,
}: {
  files: DiffFile[] | null
  onOpen?: (path: string) => void
}) {
  const [selected, setSelected] = useState<string | null>(null)
  if (!files) return <div className="w-pane" aria-busy="true" />
  const current = files.find((file) => file.path === selected) ?? files[0]
  if (!current)
    return (
      <Empty icon={GitDiff} title={say('Nada mudou ainda', 'Nothing changed yet')}>
        <p>
          {say('O que você e o Claude mudarem aparece aqui.', 'What you and Claude change shows up here.')}
        </p>
      </Empty>
    )
  return (
    <div className="w-pane">
      <div className="w-changes">
        {files.map((file) => (
          <button
            key={file.path}
            type="button"
            className={file === current ? 'w-row on' : 'w-row'}
            aria-current={file === current ? 'true' : undefined}
            onClick={() => setSelected(file.path)}
            title={file.path}
          >
            <FileText size={14} weight="bold" aria-hidden="true" />
            <span>{file.path}</span>
            {changeLabels()[file.change] ? (
              <span className="w-kind">{changeLabels()[file.change]}</span>
            ) : null}
            <span className="w-nums">
              {file.added ? <span className="w-add">+{file.added}</span> : null}
              {file.removed ? <span className="w-del">−{file.removed}</span> : null}
            </span>
          </button>
        ))}
      </div>
      <div className="w-path">
        <code>{current.path}</code>
        {onOpen && current.change !== 'removed' ? (
          <button type="button" className="e-btn e-btn-quiet" onClick={() => onOpen(current.path)}>
            {say('Abrir no editor', 'Open in the editor')}
          </button>
        ) : null}
      </div>
      <div className="w-scroll">
        <div className="w-diff">
          {numbered(current).map((line) =>
            line.kind === 'hunk' ? (
              line.id > 0 ? (
                <div key={line.id} className="w-gap">
                  …
                </div>
              ) : null
            ) : (
              <div key={line.id} className={`w-line ${line.kind}`}>
                <span>{line.number}</span>
                <span>{signs[line.kind]}</span>
                <span>{line.text}</span>
              </div>
            ),
          )}
          {current.lines.length > MAX_LINES ? (
            <div className="w-gap">{say('O resto está no editor.', 'The rest is in the editor.')}</div>
          ) : null}
          {current.lines.length === 0 ? (
            <div className="w-gap">{say('Este arquivo não é de texto.', 'This is not a text file.')}</div>
          ) : null}
        </div>
      </div>
    </div>
  )
}

export type TestState = { running: boolean; run: TestRun | null; failure: string | null }

export function useVisibleTests(token: string, flush: () => Promise<boolean>) {
  const [state, setState] = useState<TestState>({ running: false, run: null, failure: null })
  const run = async () => {
    if (state.running) return
    setState((before) => ({ ...before, running: true, failure: null }))
    try {
      if (!(await flush())) throw new TrialRequestError(0, 'unsaved')
      setState({ running: false, run: await codingApi.test(token), failure: null })
    } catch (error) {
      setState((before) => ({ ...before, running: false, failure: failureOf(error) }))
    }
  }
  return { ...state, start: run }
}

export const passedText = ({ passed, total }: Pick<TestRun, 'passed' | 'total'>) =>
  say(`${passed} de ${total}`, `${passed} of ${total}`)

export function TestsPanel({
  command,
  state,
  onRun,
}: {
  command: string | null
  state: TestState
  onRun: () => void
}) {
  if (!command)
    return (
      <Empty
        icon={Flask}
        title={say('Este desafio não tem testes prontos', 'This challenge has no ready-made tests')}
      >
        <p>
          {say(
            'Você pode escrever os seus e rodar no terminal.',
            'You can write your own and run them in the terminal.',
          )}
        </p>
      </Empty>
    )
  const { run, running, failure } = state
  const lines = run ? parseTestLines(run.output) : []
  const ordered = [...lines.filter((line) => !line.passed), ...lines.filter((line) => line.passed)]
  const output = run?.output.replace(ESCAPES, '').trim() ?? ''
  return (
    <div className="w-pane">
      <div className="w-command">
        <code title={command}>{command}</code>
        <button type="button" className="e-btn" onClick={onRun} disabled={running}>
          <Play size={14} weight="bold" />{' '}
          {running ? say('Rodando…', 'Running…') : say('Rodar os testes', 'Run the tests')}
        </button>
      </div>
      {failure ? (
        <div className="w-band" role="alert">
          <i className="e-dot risk" />
          <p>{failure}</p>
        </div>
      ) : null}
      {run ? (
        <div className="w-scroll" aria-busy={running}>
          <p className="w-score" role="status">
            <b>{passedText(run)}</b>
            <span className="w-count">
              {run.timedOut
                ? say(
                    'testes passando. A rodada parou no limite de tempo.',
                    'tests passing. The run stopped at the time limit.',
                  )
                : say('testes passando', 'tests passing')}
            </span>
          </p>
          <ul className="w-results">
            {ordered.map((line) => (
              <li key={`${line.name}:${line.passed}`}>
                <i className={line.passed ? 'e-dot ok' : 'e-dot risk'} />
                <span>{line.name}</span>
                {line.passed ? (
                  <span className="w-count">{line.meta ?? say('Passou', 'Passed')}</span>
                ) : (
                  <span className="w-del">{say('Falhou', 'Failed')}</span>
                )}
              </li>
            ))}
          </ul>
          <details className="w-raw" open={lines.length === 0 || undefined}>
            <summary>{say('Saída completa', 'Full output')}</summary>
            <pre className="w-output">
              {output || say('O comando não escreveu nada.', 'The command printed nothing.')}
            </pre>
          </details>
        </div>
      ) : (
        <Empty
          icon={Flask}
          title={
            running
              ? say('Rodando os testes', 'Running the tests')
              : say('Você ainda não rodou os testes', 'You have not run the tests yet')
          }
        />
      )}
    </div>
  )
}
