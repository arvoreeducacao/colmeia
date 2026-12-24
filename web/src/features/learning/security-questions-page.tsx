import { ArrowLeft, ChatsCircle } from '@phosphor-icons/react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { ListEmpty } from '../../ui/list-empty.js'
import { ResourceView } from '../../ui/resource-view.js'
import { type AssistantVerdict, loadSecurityQuestions, type SecurityQuestions } from './assistant-api.js'
import { assistantMessages } from './assistant-messages.js'
import { messages } from './messages.js'
import './assistant.css'

const t = assistantMessages.questions
const verdicts = ['likely_scam', 'suspicious', 'safe'] as const
const longText = 280

const moment = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Sao_Paulo',
})

function QuestionText({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  if (text.length <= longText) return <p className="as-question">{text}</p>
  return (
    <>
      <p className="as-question">{open ? text : `${text.slice(0, longText).trimEnd()}…`}</p>
      <Button variant="tertiary" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? t.less : t.more}
      </Button>
    </>
  )
}

export function SecurityQuestionsView({ questions }: { questions: SecurityQuestions }) {
  const [filter, setFilter] = useState<AssistantVerdict | 'all'>('all')
  if (questions.length === 0)
    return <EmptyState icon={ChatsCircle} title={t.empty.title} text={t.empty.text} />
  const rows = questions.filter((item) => filter === 'all' || item.verdict === filter)
  return (
    <>
      <FilterTabs
        label={t.filter}
        value={filter}
        onChange={setFilter}
        tabs={(['all', ...verdicts] as const).map((id) => ({
          id,
          label: id === 'all' ? t.all : assistantMessages.verdicts[id],
          count: id === 'all' ? questions.length : questions.filter((item) => item.verdict === id).length,
        }))}
      />
      {rows.length === 0 ? (
        <ListEmpty title={t.none} />
      ) : (
        <table className="e-tbl as-questions">
          <thead>
            <tr>
              <th scope="col">{t.when}</th>
              <th scope="col">{t.verdict}</th>
              <th scope="col">{t.question}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((item) => (
              <tr key={item.id}>
                <td className="e-num">{moment.format(new Date(item.askedAt))}</td>
                <td>
                  <span className={`as-verdict as-${item.verdict}`}>
                    {assistantMessages.verdicts[item.verdict]}
                  </span>
                </td>
                <td>
                  <QuestionText text={item.text} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  )
}

export function SecurityQuestionsPage() {
  const { trackId = '' } = useParams()
  const resource = useResource(loadSecurityQuestions)
  return (
    <>
      <PageHeader title={t.title} />
      <div className="e-body lr-proof-body">
        <Link to={`/tracks/${encodeURIComponent(trackId)}`} className="lr-proof-back">
          <ArrowLeft aria-hidden="true" />
          {t.back}
        </Link>
        <p className="lr-proof-note">{t.summary}</p>
        <ResourceView
          resource={resource}
          loading={messages.loading}
          shape="table"
          error={{ title: t.loadError, ...messages.failure }}
        >
          {(questions) => <SecurityQuestionsView questions={questions} />}
        </ResourceView>
      </div>
    </>
  )
}
