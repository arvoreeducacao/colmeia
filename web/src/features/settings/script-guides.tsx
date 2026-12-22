import { ArrowCounterClockwise, ClockCounterClockwise, Sparkle } from '@phosphor-icons/react'
import { useEffect, useId, useRef, useState } from 'react'
import {
  defaultGuide,
  guideTitle,
  MAX_GUIDE_LENGTH,
  type ScriptDecider,
  type ScriptExample,
  scriptDeciders,
} from '../../../../src/offboarding/script-guide.js'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { Textarea } from '../../ui/input.js'
import { type FlowDefinition, loadScriptExample, type TemplateVersion } from './api.js'
import { messages } from './messages.js'

const t = messages.guide
type Documents = FlowDefinition['documents']

const when = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})

const written = (definition: FlowDefinition, title: string) =>
  definition.documents.find((document) => document.title === title)

export function withGuide(
  definition: Pick<FlowDefinition, 'documents' | 'contract'>,
  saved: Documents,
  decidedBy: ScriptDecider,
  body: string,
): Documents {
  const { documents } = definition
  const title = guideTitle(decidedBy)
  const others = documents.filter((document) => document.title !== title)
  const place = documents.findIndex((document) => document.title === title)
  const untouched =
    body === defaultGuide(definition, decidedBy) && !saved.some((document) => document.title === title)
  if (untouched) return others
  if (place < 0) return [...documents, { title, body }]
  return documents.map((document) => (document.title === title ? { ...document, body } : document))
}

type Change = NonNullable<Documents[number]['changed']>

const signatureOf = (change: Change, editors: Record<string, string>) =>
  interpolate(t.changed, {
    name: editors[change.by] ?? t.someone,
    when: when.format(new Date(change.at)).replace(', ', ' às '),
  })

export type PastGuide = { version: number; body: string; changed: Change | undefined }

export function guideHistory(
  versions: readonly Pick<TemplateVersion, 'version' | 'definition'>[],
  decidedBy: ScriptDecider,
): PastGuide[] {
  const texts: PastGuide[] = []
  for (const { version, definition } of [...versions].sort((a, b) => a.version - b.version)) {
    const document = written(definition, guideTitle(decidedBy))
    const body = document?.body ?? defaultGuide(definition, decidedBy)
    if (texts.at(-1)?.body !== body) texts.push({ version, body, changed: document?.changed })
  }
  return texts.slice(0, -1).reverse()
}

export function guideState(
  definition: FlowDefinition,
  saved: FlowDefinition,
  editors: Record<string, string>,
  decidedBy: ScriptDecider,
): string {
  const title = guideTitle(decidedBy)
  const before = written(saved, title)
  const body = written(definition, title)?.body ?? defaultGuide(definition, decidedBy)
  if (body !== (before?.body ?? defaultGuide(definition, decidedBy))) return t.unsaved
  const change = before?.changed
  const signature = change ? signatureOf(change, editors) : null
  if (body !== defaultGuide(definition, decidedBy)) return signature ?? ''
  return [t.original, signature].filter(Boolean).join('. ')
}

export function ScriptExampleView({ example, onClose }: { example: ScriptExample; onClose: () => void }) {
  return (
    <section className="tp-guide-example" aria-label={t.exampleTitle}>
      <div className="tp-test-head">
        <h4 className="tp-panel-title">{t.exampleTitle}</h4>
        <Button size="sm" variant="quiet" onClick={onClose}>
          {t.close}
        </Button>
      </div>
      {example.replaced ? <p className="tp-doc-missing">{t.replaced}</p> : null}
      <ol>
        {example.points.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ol>
    </section>
  )
}

export function GuideHistory({
  past,
  editors,
  onUse,
}: {
  past: readonly PastGuide[]
  editors: Record<string, string>
  onUse: (body: string) => void
}) {
  return (
    <section className="tp-guide-example" aria-label={t.historyTitle}>
      <h4 className="tp-panel-title">{t.historyTitle}</h4>
      <ul className="tp-guide-past">
        {past.map((item) => (
          <li key={item.version}>
            <span className="tp-guide-state">
              {item.changed ? signatureOf(item.changed, editors) : t.original}
            </span>
            <p>{item.body}</p>
            <Button size="sm" onClick={() => onUse(item.body)}>
              {t.use}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Guide({
  decidedBy,
  definition,
  saved,
  editors,
  past,
  focused,
  onChange,
}: {
  decidedBy: ScriptDecider
  definition: FlowDefinition
  saved: FlowDefinition
  editors: Record<string, string>
  past: readonly PastGuide[]
  focused: boolean
  onChange: (documents: Documents) => void
}) {
  const id = useId()
  const title = guideTitle(decidedBy)
  const body = written(definition, title)?.body ?? defaultGuide(definition, decidedBy)
  const [example, setExample] = useState<{ body: string; script: ScriptExample } | null>(null)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const [showPast, setShowPast] = useState(false)
  const latest = useRef(body)
  latest.current = body
  useEffect(() => {
    if (!focused) return
    const field = document.getElementById(id)
    field?.scrollIntoView({ block: 'center' })
    field?.focus()
  }, [id, focused])
  const change = (next: string) => {
    setState('idle')
    onChange(withGuide(definition, saved.documents, decidedBy, next))
  }
  const show = async () => {
    if (state === 'busy') return
    setState('busy')
    try {
      const script = await loadScriptExample({ decidedBy, definition })
      if (latest.current === body) setExample({ body, script })
      setState('idle')
    } catch {
      setState('failed')
    }
  }
  const empty = body.trim() === ''
  return (
    <li className="tp-doc tp-guide">
      <label htmlFor={id}>{title}</label>
      <small className="tp-guide-state" id={`${id}-state`}>
        {empty ? t.empty : guideState(definition, saved, editors, decidedBy)}
      </small>
      <Textarea
        id={id}
        rows={9}
        maxLength={MAX_GUIDE_LENGTH}
        aria-describedby={`${id}-state`}
        aria-invalid={empty || undefined}
        value={body}
        onChange={(event) => change(event.target.value)}
      />
      <div className="tp-guide-actions">
        <Button
          size="sm"
          disabled={empty}
          aria-busy={state === 'busy' || undefined}
          onClick={() => void show()}
        >
          <Sparkle aria-hidden="true" />
          {state === 'busy' ? t.writing : t.example}
        </Button>
        {body === defaultGuide(definition, decidedBy) ? null : (
          <Button size="sm" variant="quiet" onClick={() => change(defaultGuide(definition, decidedBy))}>
            <ArrowCounterClockwise aria-hidden="true" />
            {t.restore}
          </Button>
        )}
        {past.length > 0 ? (
          <Button
            size="sm"
            variant="quiet"
            aria-expanded={showPast}
            onClick={() => setShowPast((value) => !value)}
          >
            <ClockCounterClockwise aria-hidden="true" />
            {t.history}
          </Button>
        ) : null}
      </div>
      {state === 'failed' ? (
        <p className="tp-error" role="alert">
          {t.failed}
        </p>
      ) : null}
      {example && example.body === body ? (
        <ScriptExampleView example={example.script} onClose={() => setExample(null)} />
      ) : null}
      {showPast && past.length > 0 ? (
        <GuideHistory
          past={past}
          editors={editors}
          onUse={(next) => {
            change(next)
            setShowPast(false)
          }}
        />
      ) : null}
    </li>
  )
}

export function ScriptGuides({
  definition,
  saved,
  editors,
  versions,
  focus,
  onChange,
}: {
  definition: FlowDefinition
  saved: FlowDefinition
  editors: Record<string, string>
  versions: readonly TemplateVersion[]
  focus: string | null
  onChange: (documents: Documents) => void
}) {
  return (
    <>
      <li className="tp-guide-rules">{t.rules}</li>
      {scriptDeciders.map((decidedBy) => (
        <Guide
          key={decidedBy}
          decidedBy={decidedBy}
          definition={definition}
          saved={saved}
          editors={editors}
          past={guideHistory(versions, decidedBy)}
          focused={focus === guideTitle(decidedBy)}
          onChange={onChange}
        />
      ))}
    </>
  )
}
