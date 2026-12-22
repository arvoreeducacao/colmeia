import { Warning } from '@phosphor-icons/react'
import { type ReactNode, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { ModelHead } from '../../ui/model-head.js'
import { Editor, markedParts, templateLink, unfinished } from './journey-step.js'
import { messages } from './messages.js'
import { dayLabel } from './view.js'
import '../recruiting/my-openings.css'

const text = messages.emails.page

export const lowerDay = (date: string) => {
  const label = dayLabel(date)
  return label.charAt(0).toLowerCase() + label.slice(1)
}

export type Letter = ReturnType<typeof useLetter>

export function useLetter(
  draft: string,
  opensUnfinished: boolean,
  onChanged: () => void,
  problemOf: (error: unknown) => string = () => text.failed,
  kept: string | null = null,
) {
  const [value, setValue] = useState(kept ?? draft)
  const [editing, setEditing] = useState(kept !== null || (opensUnfinished && unfinished(draft)))
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [tried, setTried] = useState(false)
  const edited = value.trim() !== draft.trim()
  const missing = unfinished(value)
  const send = async (work: () => Promise<unknown>) => {
    setBusy(true)
    setProblem(null)
    try {
      await work()
      setEditing(false)
      onChanged()
    } catch (error) {
      setProblem(problemOf(error))
    } finally {
      setBusy(false)
    }
  }
  return {
    draft,
    value,
    setValue,
    editing,
    busy,
    problem,
    tried,
    edited,
    missing,
    toggle: () => {
      if (editing) setValue(draft)
      setEditing(!editing)
    },
    run: (work: () => Promise<unknown>) => void send(work),
    submit: (work: (changed: string | null) => Promise<unknown>) => {
      if (missing || value.trim() === '') {
        setEditing(true)
        setTried(true)
        return
      }
      void send(() => work(edited ? value.trim() : null))
    },
  }
}

export function EditButton({ letter }: { letter: Letter }) {
  return (
    <Button disabled={letter.busy} onClick={letter.toggle}>
      {letter.editing ? (letter.edited ? text.undo : text.closeEditing) : text.adjust}
    </Button>
  )
}

export function CopyText({ value }: { value: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      onClick={() =>
        void navigator.clipboard.writeText(value).then(
          () => setCopied(true),
          () => setCopied(false),
        )
      }
    >
      {copied ? text.copied : text.copy}
    </Button>
  )
}

export function SideSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3>{title}</h3>
      {children}
    </section>
  )
}

export function TemplateSection({
  templateId,
  stepName,
  name,
}: {
  templateId: string
  stepName: string
  name: string
}) {
  return (
    <SideSection title={text.side.template}>
      <p>{interpolate(text.side.templateText, { name })}</p>
      <ButtonLink size="sm" to={templateLink(templateId, stepName)}>
        {text.side.openTemplate}
      </ButtonLink>
    </SideSection>
  )
}

function Body({ value }: { value: string }) {
  return (
    <div className="adm-email-text">
      {markedParts(value).map((part) =>
        part.mark ? <mark key={part.start}>{part.text}</mark> : <span key={part.start}>{part.text}</span>,
      )}
    </div>
  )
}

export function EmailSheet({
  crumb,
  title,
  summary,
  subject,
  letter,
  editable,
  byAi = true,
  actions,
  shown = (value) => value,
  empty = text.noText,
  children,
}: {
  crumb: ReactNode
  title: string
  summary: string
  subject: string
  letter: Letter
  editable: boolean
  byAi?: boolean
  actions: ReactNode
  shown?: (value: string) => string
  empty?: string
  children: ReactNode
}) {
  return (
    <>
      {crumb}
      <div className="e-body">
        <ModelHead title={title} summary={summary} actions={actions} />
        {letter.problem ? (
          <p className="adm-error" role="alert">
            {letter.problem}
          </p>
        ) : null}
        <div className="adm-email-page">
          <article className="adm-email-main">
            {letter.draft ? (
              <>
                <p className="adm-email-subject">{interpolate(text.subject, { subject })}</p>
                {letter.editing ? (
                  <Editor
                    label={text.field}
                    value={letter.value}
                    edited={letter.edited}
                    byAi={byAi}
                    onChange={letter.setValue}
                  />
                ) : (
                  <Body value={shown(letter.value)} />
                )}
                {editable && letter.missing ? (
                  <p className="adm-hint" role={letter.tried ? 'alert' : undefined}>
                    <Warning aria-hidden="true" weight="bold" />
                    {messages.journeyStep.missing}
                  </p>
                ) : null}
              </>
            ) : (
              <p className="mo-muted">{empty}</p>
            )}
          </article>
          <aside className="adm-email-side">{children}</aside>
        </div>
      </div>
    </>
  )
}
