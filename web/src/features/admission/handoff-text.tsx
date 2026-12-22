import { useId } from 'react'
import { AiMark } from '../../ui/ai.js'
import { CopyButton } from '../../ui/copy-button.js'
import { messages } from './messages.js'
import type { HandoffDraft } from './view.js'

const text = messages.step.handoff

export const handoffText = (draft: HandoffDraft) => `${draft.title}\n\n${draft.body}`

export function HandoffText({ draft }: { draft: HandoffDraft }) {
  const id = useId()
  return (
    <section className="adm-handoff" aria-labelledby={id}>
      <p className="adm-handoff-label" id={id}>
        <AiMark />
        {text.label}
      </p>
      <p className="adm-handoff-title">{draft.title}</p>
      <p className="adm-handoff-body">{draft.body}</p>
      <div className="adm-handoff-foot">
        <CopyButton
          size="sm"
          value={handoffText(draft)}
          label={text.copy}
          copiedLabel={text.copied}
          failedLabel={text.copyFailed}
        />
      </div>
    </section>
  )
}
