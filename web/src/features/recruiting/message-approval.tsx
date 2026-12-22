import { useCallback, useState } from 'react'
import { AllSaved } from '../../ui/all-saved.js'
import { Button } from '../../ui/button.js'
import { ChoiceGroup } from '../../ui/choice-group.js'
import { HelpTip } from '../../ui/help-tip.js'
import { type MessageApproval, type MessageKind, messageKinds } from './api/schemas.js'
import { messages } from './messages.js'
import { useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'

const text = messages.messageApproval

const standardIs = (required: boolean) => (required ? text.changed.person : text.changed.agent)

export function MessageApprovalRows({
  approval,
  standard = null,
  editable = messageKinds,
  busy = false,
  onChange,
}: {
  approval: MessageApproval
  standard?: MessageApproval | null
  editable?: readonly MessageKind[]
  busy?: boolean
  onChange: (kind: MessageKind, required: boolean) => void
}) {
  return (
    <ul className="rc-approval-rows">
      {messageKinds.map((kind) => {
        const { title, sub, help } = text.kinds[kind]
        const changed = standard !== null && standard[kind] !== approval[kind]
        return (
          <li key={kind} className="rc-approval-row">
            <div className="rc-approval-what">
              <h3>
                {title}
                <HelpTip label={title} text={help} />
              </h3>
              <p className="rc-setup-sub">{sub}</p>
              {changed ? <p className="rc-setup-sub">{standardIs(standard[kind])}</p> : null}
            </div>
            <ChoiceGroup
              label={title}
              className="rc-approval-choice"
              choices={[
                { id: 'agent', label: text.agent },
                { id: 'person', label: text.person },
              ]}
              value={approval[kind] ? 'person' : 'agent'}
              disabled={busy || !editable.includes(kind)}
              onChange={(value) => onChange(kind, value === 'person')}
            />
          </li>
        )
      })}
    </ul>
  )
}

export function StandardApprovalForm({
  saved,
  onSave,
}: {
  saved: MessageApproval
  onSave: (approval: MessageApproval) => Promise<MessageApproval>
}) {
  const [approval, setApproval] = useState(saved)
  const [state, setState] = useState<'saved' | 'busy' | 'failed'>('saved')
  return (
    <>
      <MessageApprovalRows
        approval={approval}
        busy={state === 'busy'}
        onChange={(kind, required) => {
          const next = { ...approval, [kind]: required }
          setApproval(next)
          setState('busy')
          onSave(next).then(
            (stored) => {
              setApproval(stored)
              setState('saved')
            },
            () => {
              setApproval(approval)
              setState('failed')
            },
          )
        }}
      />
      {state === 'failed' ? (
        <p className="rc-error" role="alert">
          {text.failed}
        </p>
      ) : (
        <div className="rc-approval-state">{state === 'busy' ? null : <AllSaved />}</div>
      )}
    </>
  )
}

export function StandardApprovalSettings() {
  const { client } = useRecruiting()
  const load = useCallback(() => client.getStandardApproval(), [client])
  const { state, reload } = useLoader(load)
  if (state.status === 'loading') {
    return (
      <div className="rc-approval-rows sk" role="status" aria-busy="true" aria-label={messages.loading}>
        {messageKinds.map((kind) => (
          <div key={kind} className="rc-approval-row" aria-hidden="true">
            <i className="sk-bone rc-approval-bone" />
            <i className="sk-bone rc-approval-choice-bone" />
          </div>
        ))}
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <p className="rc-error" role="alert">
        {text.loadFailed}{' '}
        <Button size="sm" variant="quiet" onClick={reload}>
          {messages.loadError.retry}
        </Button>
      </p>
    )
  }
  return (
    <StandardApprovalForm saved={state.data} onSave={(approval) => client.setStandardApproval(approval)} />
  )
}
