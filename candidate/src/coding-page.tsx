import { ArrowClockwise, FileText, FloppyDisk, PaperPlaneTilt, Play } from '@phosphor-icons/react'
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import {
  type CodingOverview,
  codingApi,
  LONG_PASTE_CHARS,
  TrialRequestError,
  type WorkspaceFile,
} from './api.js'
import { CodingTerminal } from './coding-terminal.js'
import {
  budgetUsed,
  challengeCount,
  codingFailures,
  deadline,
  fileSize,
  remaining,
  setPlace,
} from './copy.js'

type Load =
  { state: 'loading' } | { state: 'gone' } | { state: 'error' } | { state: 'ready'; overview: CodingOverview }

const failureOf = (error: unknown) =>
  codingFailures[error instanceof TrialRequestError ? error.code : 'connection'] ?? codingFailures.connection

function Shell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <main className={wide ? 'c-page c-page-wide' : 'c-page'}>
      <div className={wide ? 'c-wide' : 'c-column'}>{children}</div>
    </main>
  )
}

function Brief({ text }: { text: string }) {
  return (
    <div className="c-brief c-brief-text">
      {text
        .split(/\n{2,}/)
        .map((block) => block.trim())
        .filter(Boolean)
        .map((block) => (
          <p key={block}>{block}</p>
        ))}
    </div>
  )
}

function Intro({
  overview,
  onStart,
  token,
}: {
  overview: CodingOverview
  onStart: () => Promise<void>
  token: string
}) {
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const retry = overview.attempt?.failed === true
  return (
    <section className="c-card">
      <h2>{overview.challenge.title}</h2>
      <Brief text={overview.challenge.brief} />
      <h3>Como funciona</h3>
      <ul className="c-rules">
        {overview.set.total > 1 ? (
          <li>
            São {challengeCount(overview.set.total)} em sequência ({overview.set.titles.join(', ')}), com{' '}
            {overview.set.minutes} minutos para todos, contados a partir do momento em que o ambiente abrir.
            Ao entregar um, o próximo abre. Faça num computador, com tempo livre.
          </li>
        ) : (
          <li>
            Você terá {overview.challenge.durationMinutes} minutos, contados a partir do momento em que o
            ambiente abrir. Faça num computador, com tempo livre.
          </li>
        )}
        <li>
          Você recebe um ambiente só seu, com terminal, editor de arquivos e o Claude Code (digite{' '}
          <code>claude</code> no terminal). Usar a IA é esperado: avaliamos o resultado e como você conduz o
          trabalho.
        </li>
        <li>Quando terminar, clique em Entregar. Se o tempo acabar, entregamos o que estiver pronto.</li>
        <li>
          Guardamos o código entregue e as mensagens que você manda para a IA. Só o time de Gente e a
          liderança da vaga leem, para avaliar esta etapa.
        </li>
      </ul>
      {retry ? (
        <p className="c-alert" role="alert">
          O ambiente teve um problema do nosso lado e a tentativa anterior não valeu. Você pode começar de
          novo.
        </p>
      ) : null}
      {failure ? (
        <p className="c-alert" role="alert">
          {failure}
        </p>
      ) : null}
      <div className="c-actions">
        <button
          type="button"
          className="e-btn e-btn-primary e-btn-lg"
          disabled={sending}
          onClick={async () => {
            setSending(true)
            setFailure(null)
            try {
              if (!overview.consented) await codingApi.consent(token)
              await onStart()
            } catch (error) {
              setFailure(failureOf(error))
            }
            setSending(false)
          }}
        >
          <Play size={18} />
          {sending ? 'Preparando…' : overview.consented ? 'Começar agora' : 'Concordo e quero começar'}
        </button>
      </div>
    </section>
  )
}

function Countdown({ deadlineAt }: { deadlineAt: string }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const left = Date.parse(deadlineAt) - now
  return (
    <span className={left < 5 * 60_000 ? 'c-clock c-clock-late' : 'c-clock'} aria-live="off">
      {remaining(deadlineAt, now)} <span className="c-muted">restantes</span>
    </span>
  )
}

function Editor({ token }: { token: string }) {
  const [files, setFiles] = useState<WorkspaceFile[]>([])
  const [path, setPath] = useState<string | null>(null)
  const [content, setContent] = useState('')
  const [saved, setSaved] = useState('')
  const [busy, setBusy] = useState<'list' | 'open' | 'save' | null>('list')
  const [failure, setFailure] = useState<string | null>(null)
  const dirty = path !== null && content !== saved

  const list = useCallback(async () => {
    setBusy('list')
    try {
      setFiles((await codingApi.files(token)).files)
      setFailure(null)
    } catch (error) {
      setFailure(failureOf(error))
    }
    setBusy(null)
  }, [token])

  useEffect(() => {
    void list()
  }, [list])

  const open = async (next: string) => {
    setBusy('open')
    try {
      if (dirty && path) {
        await codingApi.save(token, path, content)
        setSaved(content)
      }
      const file = await codingApi.read(token, next)
      setPath(next)
      setContent(file.content)
      setSaved(file.content)
      setFailure(null)
    } catch (error) {
      setFailure(failureOf(error))
    }
    setBusy(null)
  }

  const save = async () => {
    if (!path || !dirty) return
    setBusy('save')
    try {
      await codingApi.save(token, path, content)
      setSaved(content)
      setFailure(null)
    } catch (error) {
      setFailure(failureOf(error))
    }
    setBusy(null)
  }

  return (
    <section className="c-editor" aria-label="Arquivos">
      <nav className="c-files" aria-label="Arquivos do projeto">
        <header className="c-pane-head">
          <h3>Arquivos</h3>
          <button
            type="button"
            className="e-btn e-btn-sm e-btn-ghost"
            onClick={() => void list()}
            disabled={busy === 'list'}
            aria-label="Atualizar a lista de arquivos"
          >
            <ArrowClockwise size={14} />
          </button>
        </header>
        <ul>
          {files.map((file) => (
            <li key={file.path}>
              <button
                type="button"
                className={file.path === path ? 'c-file on' : 'c-file'}
                onClick={() => void open(file.path)}
                aria-current={file.path === path ? 'true' : undefined}
                title={`${file.path} · ${fileSize(file.size)}`}
              >
                <FileText size={14} aria-hidden="true" />
                <span>{file.path}</span>
              </button>
            </li>
          ))}
          {files.length === 0 && busy !== 'list' ? (
            <li className="c-muted c-files-empty">Nenhum arquivo ainda.</li>
          ) : null}
        </ul>
      </nav>
      <div className="c-code">
        <header className="c-pane-head">
          <h3>{path ?? 'Escolha um arquivo'}</h3>
          <button
            type="button"
            className="e-btn e-btn-sm"
            onClick={() => void save()}
            disabled={!dirty || busy === 'save'}
          >
            <FloppyDisk size={14} />
            {busy === 'save' ? 'Salvando…' : dirty ? 'Salvar' : 'Salvo'}
          </button>
        </header>
        {failure ? (
          <p className="c-alert" role="alert">
            {failure}
          </p>
        ) : null}
        {path === null ? (
          <p className="c-code-empty c-muted">
            Escolha um arquivo à esquerda para ver e editar. O terminal ao lado também edita os arquivos.
          </p>
        ) : (
          <textarea
            className="c-code-area"
            aria-label={path ? `Conteúdo de ${path}` : 'Conteúdo do arquivo'}
            spellCheck={false}
            wrap="off"
            disabled={path === null || busy === 'open'}
            value={content}
            onChange={(event) => setContent(event.target.value)}
            onPaste={(event) => {
              const chars = event.clipboardData.getData('text').length
              if (chars >= LONG_PASTE_CHARS && path)
                void codingApi.paste(token, 'editor', path, chars).catch(() => undefined)
            }}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === 's') {
                event.preventDefault()
                void save()
              }
              if (event.key === 'Tab' && !event.shiftKey) {
                event.preventDefault()
                const target = event.currentTarget
                const { selectionStart, selectionEnd } = target
                setContent(`${content.slice(0, selectionStart)}  ${content.slice(selectionEnd)}`)
                requestAnimationFrame(() => target.setSelectionRange(selectionStart + 2, selectionStart + 2))
              }
            }}
          />
        )}
      </div>
    </section>
  )
}

function Workspace({
  token,
  overview,
  onSubmit,
}: {
  token: string
  overview: CodingOverview
  onSubmit: () => Promise<void>
}) {
  const attempt = overview.attempt
  const [confirming, setConfirming] = useState(false)
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [briefOpen, setBriefOpen] = useState(false)
  if (!attempt) return null
  const used = budgetUsed(attempt.spentUsd, attempt.budgetUsd)
  return (
    <div className="c-work">
      <header className="c-work-head">
        <div>
          <p className="c-eyebrow">
            {overview.set.total > 1
              ? `${overview.openingTitle} · ${setPlace(overview.set.position, overview.set.total)}`
              : overview.openingTitle}
          </p>
          <h1>{overview.challenge.title}</h1>
        </div>
        <div className="c-work-meta">
          <Countdown deadlineAt={attempt.deadlineAt} />
          {attempt.aiCut ? (
            <span className="c-budget">IA desligada</span>
          ) : (
            <span className="c-budget" title="Quanto da cota de IA desta entrevista já foi usado">
              IA: {used}% da cota
            </span>
          )}
          <button
            type="button"
            className="e-btn"
            onClick={() => setBriefOpen((open) => !open)}
            aria-expanded={briefOpen}
          >
            {briefOpen ? 'Esconder o enunciado' : 'Ver o enunciado'}
          </button>
          {confirming ? (
            <>
              <button type="button" className="e-btn" onClick={() => setConfirming(false)} disabled={sending}>
                Voltar
              </button>
              <button
                type="button"
                className="e-btn e-btn-primary"
                disabled={sending}
                onClick={async () => {
                  setSending(true)
                  setFailure(null)
                  try {
                    await onSubmit()
                  } catch (error) {
                    setFailure(failureOf(error))
                    setSending(false)
                  }
                }}
              >
                <PaperPlaneTilt size={16} />
                {sending ? 'Entregando…' : 'Confirmar a entrega'}
              </button>
            </>
          ) : (
            <button type="button" className="e-btn e-btn-primary" onClick={() => setConfirming(true)}>
              <PaperPlaneTilt size={16} /> Entregar
            </button>
          )}
        </div>
      </header>
      {confirming ? (
        <p className="c-note" role="status">
          {overview.set.position + 1 < overview.set.total
            ? `Depois de entregar, este desafio fecha e não dá para voltar a ele. O próximo, ${overview.set.titles[overview.set.position + 1]}, abre em seguida. Salve os arquivos abertos antes.`
            : 'Depois de entregar, o ambiente fecha e não dá para mudar mais nada. Salve os arquivos abertos antes.'}
        </p>
      ) : null}
      {failure ? (
        <p className="c-alert" role="alert">
          {failure}
        </p>
      ) : null}
      {attempt.aiCut ? (
        <p className="c-note" role="status">
          O time desligou a IA desta entrevista. O terminal e o editor continuam funcionando até o fim do
          tempo.
        </p>
      ) : null}
      {briefOpen ? <Brief text={overview.challenge.brief} /> : null}
      <div className="c-work-grid">
        <Editor token={token} />
        <CodingTerminal token={token} active />
      </div>
    </div>
  )
}

export function CodingPage({ token }: { token: string }) {
  const [load, setLoad] = useState<Load>({ state: 'loading' })

  const refresh = useCallback(async () => {
    try {
      setLoad({ state: 'ready', overview: await codingApi.overview(token) })
    } catch (error) {
      setLoad({ state: error instanceof TrialRequestError && error.status === 404 ? 'gone' : 'error' })
    }
  }, [token])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const overview = load.state === 'ready' ? load.overview : null
  const status = overview?.attempt?.status
  const waiting = status === 'starting' || status === 'grading'
  useEffect(() => {
    if (!waiting && status !== 'running') return
    const timer = setInterval(() => void refresh(), waiting ? 3000 : 15_000)
    return () => clearInterval(timer)
  }, [refresh, waiting, status])

  if (load.state === 'loading') {
    return (
      <Shell>
        <p className="c-muted" aria-busy="true">
          Carregando…
        </p>
      </Shell>
    )
  }
  if (load.state !== 'ready' || !overview) {
    return (
      <Shell>
        <section className="c-card">
          <h1>{load.state === 'gone' ? 'Este link não vale mais' : 'A página não carregou'}</h1>
          <p className="c-muted">
            {load.state === 'gone'
              ? 'O prazo acabou ou esta etapa já foi concluída. Se achar que é um engano, responda à mensagem que trouxe o link.'
              : 'Confira a internet e recarregue a página.'}
          </p>
        </section>
      </Shell>
    )
  }

  if (status === 'running' && !overview.finished) {
    return (
      <Shell wide>
        <Workspace
          token={token}
          overview={overview}
          onSubmit={async () => {
            await codingApi.submit(token)
            await refresh()
          }}
        />
      </Shell>
    )
  }

  return (
    <Shell>
      <header className="c-head">
        <p className="c-eyebrow">{overview.openingTitle}</p>
        <h1>Oi, {overview.firstName}! Esta é a entrevista de código.</h1>
        {overview.canStart ? <p className="c-muted">Comece até {deadline(overview.expiresAt)}.</p> : null}
      </header>
      {overview.finished || status === 'done' ? (
        <section className="c-card">
          <h2>Pronto, você terminou esta etapa</h2>
          <p className="c-muted">
            O time vai avaliar a sua entrega e te avisa do próximo passo pela mesma conversa.
          </p>
        </section>
      ) : status === 'grading' ? (
        <section className="c-card">
          <h2>Recebemos a sua entrega</h2>
          <p className="c-muted" aria-live="polite">
            Estamos rodando os testes e avaliando. Pode fechar esta página: o time te avisa do próximo passo.
          </p>
        </section>
      ) : status === 'starting' ? (
        <section className="c-card">
          <h2>
            {overview.set.position > 0
              ? `Abrindo o ${setPlace(overview.set.position, overview.set.total).toLowerCase()}: ${overview.challenge.title}`
              : 'Preparando o seu ambiente'}
          </h2>
          <p className="c-muted" aria-live="polite" aria-busy="true">
            {overview.set.position > 0
              ? 'Recebemos a entrega anterior. Isso leva até dois minutos, e o seu tempo fica parado até o ambiente abrir.'
              : 'Isso leva até dois minutos. O seu tempo só começa a contar de verdade quando o ambiente abrir.'}
          </p>
        </section>
      ) : overview.canStart ? (
        <Intro
          overview={overview}
          token={token}
          onStart={async () => {
            await codingApi.start(token)
            await refresh()
          }}
        />
      ) : (
        <section className="c-card">
          <h2>Esta etapa não pode começar agora</h2>
          <p className="c-muted">Responda à mensagem que trouxe o link e o time te ajuda.</p>
        </section>
      )}
    </Shell>
  )
}
