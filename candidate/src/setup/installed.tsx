import { Toolbox } from '@phosphor-icons/react'
import { useId } from 'react'
import type { InstalledSetup } from '../api.js'
import { setupText as text } from './messages.js'
import './setup.css'

export function InstalledButton({ installed }: { installed: InstalledSetup }) {
  const id = useId()
  return (
    <>
      <button type="button" className="e-btn e-btn-quiet" popoverTarget={id}>
        {installed.failed ? <i className="e-dot warn" /> : <Toolbox size={16} weight="bold" />}
        {text().installed}
      </button>
      <div id={id} popover="auto" className="s-popover">
        <h2>{text().installedTitle}</h2>
        {installed.failed ? (
          <p>{text().installFailed}</p>
        ) : (
          <>
            <ul>
              {installed.skills.map((name) => (
                <li key={name}>
                  <code>{name}</code>
                </li>
              ))}
              {installed.mcpServers.map((name) => (
                <li key={`mcp-${name}`}>
                  <code>{name}</code> (MCP)
                </li>
              ))}
              {installed.claudeMd ? (
                <li>
                  <code>CLAUDE.md</code>
                </li>
              ) : null}
            </ul>
            <p>{text().everyAgent}</p>
          </>
        )}
      </div>
    </>
  )
}
