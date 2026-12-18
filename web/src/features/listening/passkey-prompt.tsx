import { Fingerprint } from '@phosphor-icons/react'
import { useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { Button } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { listeningMessages } from './messages.js'
import {
  cancelledByPerson,
  confirmWithPasskey,
  createPasskey,
  loadPasskeyStatus,
  type PasskeyMode,
  passkeyModeOf,
} from './passkey-api.js'

const text = listeningMessages.passkey

export type PromptState = 'idle' | 'busy' | 'cancelled' | 'failed'

export function PasskeyPromptView({
  mode,
  state,
  onStart,
}: {
  mode: PasskeyMode
  state: PromptState
  onStart: () => void
}) {
  const copy = text[mode]
  const problem = state === 'cancelled' || state === 'failed' ? text[state] : null
  return (
    <EmptyState
      look="card"
      icon={Fingerprint}
      title={copy.title}
      text={copy.text}
      action={
        mode === 'closed' ? undefined : (
          <>
            <Button variant="primary" onClick={onStart} disabled={state === 'busy'}>
              {state === 'busy' ? text.busy : text[mode].action}
            </Button>
            {problem ? (
              <p className="ls-problem" role="alert">
                {problem}
              </p>
            ) : null}
          </>
        )
      }
    />
  )
}

export function PasskeyPrompt({ onDone }: { onDone: () => void }) {
  const status = useResource(loadPasskeyStatus)
  const [state, setState] = useState<PromptState>('idle')
  if (status.status === 'loading') return <p className="e-muted">{text.loading}</p>
  if (status.status === 'error')
    return (
      <p className="ls-problem" role="alert">
        {text.statusFailed}
      </p>
    )
  const mode = passkeyModeOf(status.data)
  const start = async () => {
    setState('busy')
    try {
      await (mode === 'create' ? createPasskey() : confirmWithPasskey())
      onDone()
    } catch (error) {
      setState(cancelledByPerson(error) ? 'cancelled' : 'failed')
    }
  }
  return <PasskeyPromptView mode={mode} state={state} onStart={() => void start()} />
}
