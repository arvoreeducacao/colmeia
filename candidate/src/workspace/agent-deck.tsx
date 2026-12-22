import { Plus, X } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { type CandidateAgent, codingApi } from '../api.js'
import { say } from '../i18n.js'
import { AgentPane } from './agent-pane.js'
import { type Agents, agentFailure, agentName, closeText, MAIN_AGENT } from './agents.js'
import { ConfirmDialog } from './dialog.js'

const NOTICE_MS = 8_000
const dots: Record<CandidateAgent['status'], string> = {
  working: 'e-dot agent',
  waiting: 'e-dot',
  idle: 'e-dot',
}
const statusText = (): Record<CandidateAgent['status'], string> => ({
  working: say('trabalhando', 'working'),
  waiting: say('esperando você', 'waiting for you'),
  idle: say('pronto', 'ready'),
})
const tabShortcut = (index: number) =>
  `${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌥⌘' : 'Ctrl+Alt+'}${index + 1}`

function NameField({ name, onDone }: { name: string; onDone: (name: string | null) => void }) {
  return (
    <input
      className="w-agent-name"
      defaultValue={name}
      ref={(field) => field?.select()}
      maxLength={40}
      aria-label={say('Nome do agente', 'Agent name')}
      onBlur={(event) => onDone(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
        if (event.key === 'Escape') onDone(null)
      }}
    />
  )
}

export function AgentDeck({
  token,
  model,
  aiCut,
  restartedAt,
  agents,
  active,
  onSelect,
}: {
  token: string
  model: string | null
  aiCut: boolean
  restartedAt: string | null
  agents: Agents
  active: string
  onSelect: (key: string) => void
}) {
  const [seenRestart, setSeenRestart] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [closing, setClosing] = useState<CandidateAgent | null>(null)
  const { list, max, refresh } = agents
  const full = list.length >= max

  useEffect(() => {
    if (!failure) return
    const timer = setTimeout(() => setFailure(null), NOTICE_MS)
    return () => clearTimeout(timer)
  }, [failure])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || !event.altKey) return
      const target = list[Number(/^Digit([1-9])$/.exec(event.code)?.[1]) - 1]
      if (!target) return
      event.preventDefault()
      event.stopPropagation()
      onSelect(target.key)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [list, onSelect])

  const create = async () => {
    setCreating(true)
    setFailure(null)
    try {
      const { key } = await codingApi.openAgent(token)
      await refresh()
      onSelect(key)
    } catch (error) {
      setFailure(agentFailure(error))
    } finally {
      setCreating(false)
    }
  }
  const rename = async (agent: CandidateAgent, name: string | null) => {
    setRenaming(null)
    const next = name?.trim()
    if (!next || next === agent.name) return
    try {
      await codingApi.renameAgent(token, agent.key, next)
      await refresh()
    } catch (error) {
      setFailure(agentFailure(error))
    }
  }

  return (
    <>
      <section
        className="w-agent"
        data-theme="dark"
        data-cera-palette="indigo"
        aria-label={say('Agentes', 'Agents')}
      >
        <div className="w-agents">
          <div className="w-agent-tabs" role="tablist" aria-label={say('Agentes', 'Agents')}>
            {list.map((agent, index) => {
              const selected = agent.key === active
              const name = agentName(agent)
              return (
                <div
                  key={agent.key}
                  className={selected ? 'w-agent-tab on' : 'w-agent-tab'}
                  role="presentation"
                >
                  {renaming === agent.key ? (
                    <NameField name={name} onDone={(next) => void rename(agent, next)} />
                  ) : (
                    <button
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      ref={(tab) => {
                        if (selected) tab?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
                      }}
                      aria-label={`${name}, ${statusText()[agent.status]}`}
                      title={`${name} (${tabShortcut(index)})${agent.key === MAIN_AGENT ? '' : say(', clique duas vezes ou aperte F2 para mudar o nome', ', double-click or press F2 to rename')}`}
                      onClick={() => onSelect(agent.key)}
                      onDoubleClick={() => agent.key !== MAIN_AGENT && setRenaming(agent.key)}
                      onKeyDown={(event) => {
                        if (event.key === 'F2' && agent.key !== MAIN_AGENT) setRenaming(agent.key)
                      }}
                    >
                      <i className={dots[agent.status]} />
                      <span>{name}</span>
                      {list.length > 1 && !selected && agent.status === 'waiting' ? (
                        <small>{statusText().waiting}</small>
                      ) : null}
                    </button>
                  )}
                  {agent.key === MAIN_AGENT ? null : (
                    <button
                      type="button"
                      className="w-icon"
                      onClick={() => setClosing(agent)}
                      aria-label={say(`Fechar ${name}`, `Close ${name}`)}
                      title={say(`Fechar ${name}`, `Close ${name}`)}
                    >
                      <X size={12} weight="bold" />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
          <button
            type="button"
            className="e-btn e-btn-quiet"
            onClick={() => void create()}
            disabled={creating || full || aiCut}
            aria-label={say('Novo agente', 'New agent')}
            title={
              full
                ? say(
                    `Até ${max} agentes por vez. Feche um para abrir outro.`,
                    `Up to ${max} agents at a time. Close one to open another.`,
                  )
                : say(
                    'Abre outro Claude Code numa cópia própria do projeto',
                    'Opens another Claude Code in its own copy of the project',
                  )
            }
          >
            <Plus size={14} weight="bold" />{' '}
            <span>{creating ? say('Abrindo…', 'Opening…') : say('Novo agente', 'New agent')}</span>
          </button>
          {list.length > 1 ? (
            <span className="w-count w-push">
              {say(`${list.length} de ${max}`, `${list.length} of ${max}`)}
            </span>
          ) : null}
        </div>
        {failure ? (
          <div className="w-band" role="alert">
            <i className="e-dot warn" />
            <p>{failure}</p>
          </div>
        ) : null}
        {restartedAt && restartedAt !== seenRestart ? (
          <div className="w-band" role="status">
            <i className="e-dot warn" />
            <p>
              {say(
                'O ambiente reiniciou. Os seus arquivos estão salvos, e a conversa com o Claude começou de novo.',
                'The environment restarted. Your files are safe, and the conversation with Claude started over.',
              )}
            </p>
            <button
              type="button"
              className="w-icon"
              aria-label={say('Fechar o aviso', 'Close the notice')}
              onClick={() => setSeenRestart(restartedAt)}
            >
              <X size={12} weight="bold" />
            </button>
          </div>
        ) : null}
        {list.map((agent) => (
          <AgentPane
            key={agent.key}
            token={token}
            agent={agent.key}
            visible={agent.key === active}
            model={model}
            aiCut={aiCut}
          />
        ))}
      </section>
      {closing ? (
        <ConfirmDialog
          title={say(`Fechar “${agentName(closing)}”?`, `Close “${agentName(closing)}”?`)}
          stay={say('Manter aberto', 'Keep it open')}
          confirm={say('Fechar agente', 'Close agent')}
          busy={say('Fechando…', 'Closing…')}
          failureOf={agentFailure}
          onClose={() => setClosing(null)}
          onConfirm={async () => {
            await codingApi.closeAgent(token, closing.key)
            if (active === closing.key) onSelect(MAIN_AGENT)
            await refresh()
          }}
        >
          <p>{closeText(list.find((agent) => agent.key === closing.key) ?? closing)}</p>
        </ConfirmDialog>
      ) : null}
    </>
  )
}
