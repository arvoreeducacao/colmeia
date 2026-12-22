import { Toolbox } from '@phosphor-icons/react'
import { useCallback, useState } from 'react'
import { interpolate, plural } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { Dialog } from '../../ui/dialog.js'
import type { RecruitingClient } from './api/client.js'
import type { BroughtSetup, SetupInstall } from './api/schemas.js'
import { messages } from './messages.js'
import { useLoader } from './use-loader.js'

const text = messages.broughtSetup

export type SetupClient = Pick<RecruitingClient, 'getBroughtSetup'>

const listed = new Intl.ListFormat('pt-BR', { type: 'conjunction' })

export const broughtSummary = (setup: SetupInstall): string =>
  listed.format(
    [
      setup.skills.length ? plural(setup.skills.length, text.skillCount) : '',
      setup.claudeMd ? 'CLAUDE.md' : '',
      setup.mcpServers.length ? plural(setup.mcpServers.length, text.mcpCount) : '',
    ].filter(Boolean),
  )

export function BroughtDetails({ setup, installed }: { setup: BroughtSetup; installed: SetupInstall }) {
  const names = new Set(installed.skills)
  const servers = new Set(installed.mcpServers)
  return (
    <div className="rc-brought">
      {installed.failed ? <p className="rc-error">{text.failed}</p> : null}
      {setup.skills.length ? (
        <ul>
          {setup.skills.map((skill) => (
            <li key={skill.name}>
              <b>{skill.name}</b>
              <span>
                {[
                  skill.description,
                  plural(skill.files.length, text.fileCount),
                  names.has(skill.name) ? null : text.leftOut,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {setup.claudeMd ? (
        <section>
          <h3>{installed.claudeMd ? 'CLAUDE.md' : text.claudeMdLeftOut}</h3>
          <pre>{setup.claudeMd}</pre>
        </section>
      ) : null}
      {setup.mcpServers.length ? (
        <section>
          <h3>{text.mcpServers}</h3>
          <ul>
            {setup.mcpServers.map((server) => (
              <li key={server.name}>
                <b>{server.name}</b>
                <span>
                  {[server.detail, servers.has(server.name) ? null : text.mcpLeftOut]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

function Loaded({
  client,
  sessionId,
  installed,
}: {
  client: SetupClient
  sessionId: string
  installed: SetupInstall
}) {
  const { state, reload } = useLoader(
    useCallback(() => client.getBroughtSetup(sessionId), [client, sessionId]),
  )
  if (state.status === 'loading')
    return (
      <div className="rc-brought" role="status" aria-busy="true">
        <span className="e-visually-hidden">{messages.loading}</span>
        {installed.skills.map((name) => (
          <i key={name} className="sk-bone rc-bone-line" />
        ))}
        {installed.claudeMd ? <i className="sk-bone rc-bone-textarea" /> : null}
      </div>
    )
  if (state.status === 'error')
    return (
      <div className="rc-brought">
        <p className="rc-error" role="alert">
          {text.loadFailed}
        </p>
        <span>
          <Button size="sm" onClick={reload}>
            {text.retry}
          </Button>
        </span>
      </div>
    )
  return <BroughtDetails setup={state.data} installed={installed} />
}

export function BroughtSetupButton({
  installed,
  sessionId,
  client,
}: {
  installed: SetupInstall | null
  sessionId: string
  client: SetupClient
}) {
  const [open, setOpen] = useState(false)
  if (!installed) return null
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <Toolbox aria-hidden="true" />
        {interpolate(text.brought, { what: broughtSummary(installed) })}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={text.title} description={text.description}>
        {open ? <Loaded client={client} sessionId={sessionId} installed={installed} /> : null}
      </Dialog>
    </>
  )
}
