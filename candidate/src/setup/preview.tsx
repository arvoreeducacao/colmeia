import { useId } from 'react'
import type { CandidateSetup } from '../api.js'
import { formatBytes } from '../workspace/file-kinds.js'
import { setupText as text } from './messages.js'

const FILE_LIMIT = 50
const BYTE_LIMIT = 2 * 1024 * 1024

const bytesOf = (value: string) => new TextEncoder().encode(value).length

export function installPlan({ skills, claudeMd, mcpServers, bring, remoteMcp }: CandidateSetup) {
  const files = [
    ...(bring.skills
      ? skills.flatMap((skill) =>
          skill.files.map((file) => ({
            path: `~/.claude/skills/${skill.name}/${file.path}`,
            size: file.size,
          })),
        )
      : []),
    ...(bring.claudeMd && claudeMd ? [{ path: '~/.claude/CLAUDE.md', size: bytesOf(claudeMd) }] : []),
  ]
  const servers = bring.mcpServers
    ? mcpServers.filter(({ kind }) => remoteMcp || (kind !== 'http' && kind !== 'sse'))
    : []
  return { files, servers, bytes: files.reduce((sum, file) => sum + file.size, 0) }
}

function Usage({
  label,
  value,
  limit,
  shown,
}: {
  label: string
  value: number
  limit: number
  shown: string
}) {
  const id = useId()
  return (
    <div className="k-progress">
      <span id={id}>{label}</span>
      <span>{shown}</span>
      <progress aria-labelledby={id} max={limit} value={Math.min(value, limit)} />
    </div>
  )
}

export function SetupPreview({ setup }: { setup: CandidateSetup }) {
  const titleId = useId()
  const { files, servers, bytes } = installPlan(setup)
  return (
    <section className="s-part" aria-labelledby={titleId}>
      <div className="s-head">
        <h3 id={titleId}>{text().preview}</h3>
      </div>
      {files.length || servers.length ? (
        <>
          <p className="c-muted">{text().previewHint}</p>
          <ul className="s-plan">
            {files.map((file) => (
              <li key={file.path}>
                <code>{file.path}</code>
                <span>{formatBytes(file.size)}</span>
              </li>
            ))}
            {servers.map((server) => (
              <li key={server.name}>
                <code>MCP {server.name}</code>
                <span>{server.kind}</span>
              </li>
            ))}
            <li>
              <code>MCP playwright</code>
              <span>{text().previewBrowser}</span>
            </li>
          </ul>
          <Usage
            label={text().previewFiles}
            value={files.length}
            limit={FILE_LIMIT}
            shown={text().of(String(files.length), String(FILE_LIMIT))}
          />
          <Usage
            label={text().previewSize}
            value={bytes}
            limit={BYTE_LIMIT}
            shown={text().of(formatBytes(bytes), formatBytes(BYTE_LIMIT))}
          />
        </>
      ) : (
        <p className="c-muted">{text().previewEmpty}</p>
      )}
    </section>
  )
}
