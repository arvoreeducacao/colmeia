import { Scroll } from '@phosphor-icons/react'
import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { sectionsOf } from '../../../../src/policies/model.js'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { messages as shellMessages } from '../../shell/messages.js'
import { PageHeader } from '../../shell/page-header.js'
import { AiMark, AiTag } from '../../ui/ai.js'
import { useAutoGrow } from '../../ui/auto-grow.js'
import { Button } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { type Answer, askPolicies, loadReadable, type ReadablePolicy } from './api.js'
import { policiesMessages as t } from './messages.js'
import { anchorOf } from './view.js'

type Asked = Exclude<Answer, { status: 'no_policies' }>

export const FLASH_MS = 1100

export function showSection(id: string) {
  const target = document.getElementById(id)
  if (!target) return
  const details = target.closest('details')
  if (details) details.open = true
  const smooth = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  target.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' })
  target.classList.remove('e-flash')
  void target.offsetWidth
  target.classList.add('e-flash')
  window.setTimeout(() => target.classList.remove('e-flash'), FLASH_MS)
}

function AnswerCard({ answer }: { answer: Asked }) {
  return (
    <div className="po-answer e-enter" role="status">
      <p className="po-answer-head">
        <AiMark />
        <AiTag>{answer.status === 'unknown' ? t.mine.unknownTag : t.mine.answerTag}</AiTag>
      </p>
      <p className="po-answer-text">{answer.text}</p>
      {answer.status === 'answered' && answer.citations.length > 0 ? (
        <p className="po-sources">
          <span>{t.mine.source}</span>
          {answer.citations.map((citation) => (
            <a
              key={`${citation.policyId}:${citation.section}`}
              href={`#${anchorOf(citation.policyId, citation.section)}`}
              onClick={(event) => {
                event.preventDefault()
                showSection(anchorOf(citation.policyId, citation.section))
              }}
            >
              {citation.title} › {citation.section}
            </a>
          ))}
        </p>
      ) : null}
    </div>
  )
}

export function AskBox({ onAnswer }: { onAnswer?: (answer: Asked) => void }) {
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [short, setShort] = useState(false)
  const [answer, setAnswer] = useState<Asked | null>(null)
  const ref = useAutoGrow(question)
  const submit = async () => {
    setBusy(true)
    setError(false)
    try {
      const result = await askPolicies(question.trim())
      if (result.status === 'no_policies') return
      setAnswer(result)
      onAnswer?.(result)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="e-card po-card po-ask" aria-label={t.mine.askLabel}>
      <form
        className="po-ask-form"
        onSubmit={(event) => {
          event.preventDefault()
          if (busy) return
          if (question.trim().length < 3) return setShort(true)
          void submit()
        }}
      >
        <textarea
          ref={ref}
          className="e-control e-input e-textarea po-text"
          aria-label={t.mine.askLabel}
          placeholder={t.mine.askPlaceholder}
          value={question}
          rows={2}
          onChange={(event) => {
            setQuestion(event.target.value)
            setShort(false)
          }}
        />
        {busy ? null : (
          <Button type="submit" variant="primary">
            {t.mine.ask}
          </Button>
        )}
      </form>
      {busy ? (
        <p className="po-ai-line" role="status">
          <AiMark state="working" />
          {t.mine.asking}
        </p>
      ) : null}
      {short ? (
        <p className="e-field-error" role="alert">
          {t.mine.tooShort}
        </p>
      ) : null}
      {error ? (
        <p className="e-field-error" role="alert">
          {t.mine.failure}
        </p>
      ) : null}
      {answer && !busy ? <AnswerCard answer={answer} /> : null}
    </section>
  )
}

function PolicyText({ policy, open }: { policy: ReadablePolicy; open: boolean }) {
  return (
    <details className="e-card po-policy" open={open}>
      <summary>
        <b>{policy.title}</b>
        <span className="e-muted">
          {interpolate(t.mine.updated, {
            version: policy.version,
            date: formatCalendarDate(policy.publishedAt.slice(0, 10), 'long'),
          })}
          {policy.audience === 'leaders' ? ` · ${t.mine.leaders}` : ''}
        </span>
      </summary>
      {sectionsOf(policy.body).map((section, index) => (
        <div key={section.heading} className="po-policy-section" id={anchorOf(policy.id, section.heading)}>
          {index === 0 && !/^\s*#/.test(policy.body) ? null : <h3>{section.heading}</h3>}
          {section.text.split(/\n{2,}/).map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </div>
      ))}
    </details>
  )
}

export function MinePoliciesView({
  policies,
  focus,
  section = null,
}: {
  policies: readonly ReadablePolicy[]
  focus: string | null
  section?: string | null
}) {
  const [cited, setCited] = useState<Set<string>>(() => new Set(focus ? [focus] : []))
  useEffect(() => {
    if (focus && section) showSection(anchorOf(focus, section))
  }, [focus, section])
  if (policies.length === 0) return <EmptyState icon={Scroll} title={t.mine.noPolicies} />
  return (
    <>
      <AskBox
        onAnswer={(answer) =>
          answer.status === 'answered' && setCited(new Set(answer.citations.map((c) => c.policyId)))
        }
      />
      <section className="po-list" aria-labelledby="po-list-title">
        <h2 id="po-list-title" className="e-h2">
          {t.mine.list}
        </h2>
        {policies.map((policy) => (
          <PolicyText
            key={`${policy.id}:${cited.has(policy.id)}`}
            policy={policy}
            open={cited.has(policy.id)}
          />
        ))}
      </section>
    </>
  )
}

export function MyPoliciesPage() {
  const [params] = useSearchParams()
  const load = useCallback((signal: AbortSignal) => loadReadable(signal), [])
  const resource = useResource(load)
  return (
    <>
      <PageHeader title={t.mine.title} />
      <div className="e-body po-body">
        <ModelHead eyebrow={shellMessages.modes.me} title={t.mine.title} summary={t.mine.help} />
        <ResourceView
          resource={resource}
          loading={t.mine.loading}
          shape="rows"
          rows={4}
          error={t.board.failure}
        >
          {(policies) => (
            <MinePoliciesView
              policies={policies}
              focus={params.get('policy')}
              section={params.get('section')}
            />
          )}
        </ResourceView>
      </div>
    </>
  )
}
