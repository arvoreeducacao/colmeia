import { Check, Copy } from '@phosphor-icons/react'
import { useEffect, useId, useRef, useState } from 'react'
import { AiMark } from '../../ui/ai.js'
import { Button } from '../../ui/button.js'
import { messages } from './messages.js'
import type { HandoffDraft } from './view.js'

const text = messages.step.handoff
const copiedMs = 2000

export const handoffText = (draft: HandoffDraft) => `${draft.title}\n\n${draft.body}`

export function HandoffText({ draft }: { draft: HandoffDraft }) {
  const id = useId()
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = () => {
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(handoffText(draft)))
      .then(
        () => {
          setState('copied')
          clearTimeout(timer.current)
          timer.current = setTimeout(() => setState('idle'), copiedMs)
        },
        () => setState('failed'),
      )
  }
  return (
    <section className="adm-handoff" aria-labelledby={id}>
      <p className="adm-handoff-label" id={id}>
        <AiMark />
        {text.label}
      </p>
      <p className="adm-handoff-title">{draft.title}</p>
      <p className="adm-handoff-body">{draft.body}</p>
      <div className="adm-handoff-foot">
        <Button size="sm" onClick={copy}>
          {state === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {state === 'copied' ? text.copied : text.copy}
        </Button>
        {state === 'failed' ? (
          <span className="adm-error" role="alert">
            {text.copyFailed}
          </span>
        ) : null}
      </div>
    </section>
  )
}
