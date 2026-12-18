import { Copy, FileText, LockSimple } from '@phosphor-icons/react'
import { useId, useState } from 'react'
import { Button } from '../../ui/button.js'
import { StatusDot } from '../../ui/status-dot.js'
import { type DocumentRow, newLink, openDocument } from './api.js'
import { messages } from './messages.js'

const text = messages.documents

const dotOf = { requested: 'idle', received: 'ok', unchecked: 'warn', refused: 'risk' } as const

type OpenState = 'idle' | 'opening' | 'payroll_only' | 'missing' | 'failed'

function DocumentFileButton({ requestId, document }: { requestId: string; document: DocumentRow }) {
  const [state, setState] = useState<OpenState>('idle')
  if (document.status !== 'received' && document.status !== 'unchecked') return null
  if (state === 'payroll_only') {
    return (
      <span className="adm-doc-locked" title={text.payrollOnlyHint}>
        <LockSimple aria-hidden="true" />
        {text.payrollOnly}
        <span className="e-visually-hidden">. {text.payrollOnlyHint}</span>
      </span>
    )
  }
  const open = async () => {
    setState('opening')
    const result = await openDocument(requestId, document.key)
    if (result.status !== 'ok') {
      setState(result.status)
      return
    }
    const url = URL.createObjectURL(result.file)
    window.open(url, '_blank', 'noopener')
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
    setState('idle')
  }
  return (
    <span className="adm-doc-open">
      <Button size="sm" disabled={state === 'opening'} onClick={() => void open()}>
        <FileText aria-hidden="true" />
        {state === 'opening' ? text.opening : text.open}
        <span className="e-visually-hidden"> {document.name}</span>
      </Button>
      {state === 'missing' || state === 'failed' ? (
        <span className="adm-error" role="alert">
          {state === 'missing' ? text.missing : text.openFailed}
        </span>
      ) : null}
    </span>
  )
}

function NewLink({ requestId }: { requestId: string }) {
  const id = useId()
  const [state, setState] = useState<'idle' | 'working' | 'failed'>('idle')
  const [link, setLink] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const make = async () => {
    setState('working')
    setCopied(false)
    try {
      setLink((await newLink(requestId)).link)
      setState('idle')
    } catch {
      setState('failed')
    }
  }
  const copy = async () => {
    if (!link) return
    await navigator.clipboard?.writeText(link).catch(() => undefined)
    setCopied(true)
  }
  return (
    <div className="adm-link">
      <Button size="sm" disabled={state === 'working'} onClick={() => void make()}>
        {state === 'working' ? text.link.working : text.link.action}
      </Button>
      {link ? (
        <div className="adm-link-box">
          <p id={`${id}-lead`} className="e-muted">
            {text.link.lead}
          </p>
          <div className="adm-link-row">
            <code aria-describedby={`${id}-lead`}>{link}</code>
            <Button size="sm" variant="quiet" onClick={() => void copy()}>
              <Copy aria-hidden="true" />
              {copied ? text.link.copied : text.link.copy}
            </Button>
          </div>
        </div>
      ) : null}
      {state === 'failed' ? (
        <p className="adm-error" role="alert">
          {text.link.failed}
        </p>
      ) : null}
    </div>
  )
}

export function DocumentsPanel({
  requestId,
  documents,
  canMakeLink,
}: {
  requestId: string
  documents: readonly DocumentRow[]
  canMakeLink: boolean
}) {
  const id = useId()
  return (
    <section className="adm-docs" aria-labelledby={`${id}-title`}>
      <div className="adm-docs-head">
        <h2 id={`${id}-title`} className="adm-phase">
          {text.title}
        </h2>
        {canMakeLink ? <NewLink requestId={requestId} /> : null}
      </div>
      <table className="e-tbl adm-docs-tbl">
        <caption className="e-visually-hidden">{text.caption}</caption>
        <thead>
          <tr>
            <th scope="col">{text.columns.name}</th>
            <th scope="col">{text.columns.state}</th>
            <th scope="col">
              <span className="e-visually-hidden">{text.columns.action}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {documents.map((document) => (
            <tr key={document.key}>
              <td>
                <b className="adm-doc-name">{document.name}</b>
                {document.required ? null : <span className="e-muted"> · {text.optional}</span>}
                {document.tier === 'health' ? <span className="e-chip adm-chip">{text.health}</span> : null}
              </td>
              <td>
                <span className="adm-doc-state">
                  <StatusDot status={dotOf[document.status]} />
                  {text.states[document.status]}
                </span>
                {document.issue ? <small className="adm-doc-issue">{document.issue}</small> : null}
              </td>
              <td className="adm-doc-action">
                <DocumentFileButton requestId={requestId} document={document} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
