import {
  ChartBar,
  Exam,
  type Icon,
  Phone,
  Question,
  Sparkle,
  TerminalWindow,
  Wrench,
} from '@phosphor-icons/react'
import { useCallback } from 'react'
import { ApiError } from '../../api/fetch-json.js'
import { plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import type { AssessmentRow } from './api/schemas.js'
import { formatMoney, formatNumber, formatScore } from './format.js'
import { canWriteGuidance } from './guidance.js'
import { messages } from './messages.js'
import { ExampleDataTag, LoadError, useRecruiting } from './recruiting-context.js'
import { ChallengesLink } from './challenges-page.js'
import { ScenariosLink } from './scenarios-page.js'
import { useLoader } from './use-loader.js'

const text = messages.assessments

const kindIcons: Record<AssessmentRow['kind'], Icon> = {
  ai_writing: Sparkle,
  simulated_call: Phone,
  ai_instructions: Wrench,
  code: TerminalWindow,
  data: ChartBar,
}

const checkStatus: Record<NonNullable<AssessmentRow['check']>, Status> = {
  passed: 'ok',
  reference_failed: 'warn',
  weak_passed: 'warn',
}

export function assessmentSummary(row: Pick<AssessmentRow, 'kind' | 'size'>): string {
  return `${text.kinds[row.kind]} · ${plural(row.size.value, text.size[row.size.unit])}`
}

export function catalogueMissing(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404
}

export function aiCost(cents: number | null): string | null {
  return cents === null ? null : formatMoney(Math.round(cents / 100))
}

function Missing() {
  return (
    <span className="e-muted">
      <span aria-hidden="true">—</span>
      <span className="e-visually-hidden">{text.noData}</span>
    </span>
  )
}

function Row({ row }: { row: AssessmentRow }) {
  const KindIcon = kindIcons[row.kind]
  const cost = aiCost(row.aiCostCents)
  return (
    <tr>
      <td className="rc-assessment-cell" data-label={text.columns.assessment}>
        <span className="rc-assessment">
          <span className="rc-assessment-icon" aria-hidden="true">
            <KindIcon />
          </span>
          <span>
            <b className="rc-assessment-name">{row.name}</b>
            <small className="rc-assessment-meta">{assessmentSummary(row)}</small>
          </span>
        </span>
      </td>
      <td data-label={text.columns.openings}>{row.openings.join(', ')}</td>
      <td className="e-num" data-label={text.columns.taken}>
        {formatNumber(row.takenLast30Days)}
      </td>
      <td className="e-num" data-label={text.columns.averageScore}>
        {row.averageScore === null ? <Missing /> : formatScore(row.averageScore)}
      </td>
      <td className="e-num" data-label={text.columns.aiCost}>
        {cost ?? <Missing />}
      </td>
      <td data-label={text.columns.check}>
        <span className="rc-check-status">
          <StatusDot status={row.check === null ? 'idle' : checkStatus[row.check]} />
          {row.check === null ? text.notChecked : text.checks[row.check]}
        </span>
      </td>
    </tr>
  )
}

const assessmentColumns = ['assessment', 'openings', 'taken', 'averageScore', 'aiCost', 'check'] as const
const assessmentBoneRows = ['first', 'second', 'third', 'fourth'] as const

export function AssessmentsTableBones() {
  return (
    <div className="e-body">
      <div className="rc-assessments-loading" role="status" aria-busy="true">
        <span className="e-visually-hidden">{messages.loading}</span>
        <table className="e-tbl rc-assessments" aria-hidden="true">
          <thead>
            <tr>
              {assessmentColumns.map((column) => (
                <th key={column} scope="col">
                  {column === 'check' ? (
                    <span className="rc-th-help">
                      {text.columns.check}
                      <span className="e-help">
                        <span className="e-help-button">
                          <Question />
                        </span>
                      </span>
                    </span>
                  ) : (
                    text.columns[column]
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {assessmentBoneRows.map((row) => (
              <tr key={row}>
                <td className="rc-assessment-cell" data-label={text.columns.assessment}>
                  <span className="rc-assessment">
                    <i className="sk-bone rc-assessment-icon" />
                    <span className="rc-bone-who">
                      <i className="sk-bone rc-bone-title" />
                      <i className="sk-bone rc-bone-meta" />
                    </span>
                  </span>
                </td>
                <td data-label={text.columns.openings}>
                  <i className="sk-bone rc-bone-openings" />
                </td>
                <td data-label={text.columns.taken}>
                  <i className="sk-bone rc-bone-number" />
                </td>
                <td data-label={text.columns.averageScore}>
                  <i className="sk-bone rc-bone-number" />
                </td>
                <td data-label={text.columns.aiCost}>
                  <i className="sk-bone rc-bone-number" />
                </td>
                <td data-label={text.columns.check}>
                  <i className="sk-bone rc-bone-check" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function ManageLinks() {
  return (
    <>
      <ScenariosLink />
      <ChallengesLink />
    </>
  )
}

export function AssessmentsView({
  rows,
  canManageScenarios = false,
}: {
  rows: readonly AssessmentRow[]
  canManageScenarios?: boolean
}) {
  return (
    <>
      <PageHeader
        title={text.title}
        meta={<ExampleDataTag />}
        actions={canManageScenarios ? <ManageLinks /> : null}
      />
      <div className="e-body">
        {rows.length === 0 ? (
          <EmptyState icon={Exam} title={text.empty.title} text={text.empty.text} />
        ) : (
          <table className="e-tbl rc-assessments">
            <thead>
              <tr>
                <th scope="col">{text.columns.assessment}</th>
                <th scope="col">{text.columns.openings}</th>
                <th scope="col">{text.columns.taken}</th>
                <th scope="col">{text.columns.averageScore}</th>
                <th scope="col">{text.columns.aiCost}</th>
                <th scope="col">
                  <span className="rc-th-help">
                    {text.columns.check}
                    <HelpTip label={text.checkHelpLabel} text={text.checkHelp} />
                  </span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <Row key={row.id} row={row} />
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  )
}

export function AssessmentsPage() {
  const { client } = useRecruiting()
  const load = useCallback(() => client.listAssessments(), [client])
  const { state, reload } = useLoader(load)
  const canManageScenarios = canWriteGuidance(useSession().roles)

  if (state.status === 'ready')
    return <AssessmentsView rows={state.data} canManageScenarios={canManageScenarios} />
  if (state.status === 'error' && catalogueMissing(state.error)) {
    return <AssessmentsView rows={[]} canManageScenarios={canManageScenarios} />
  }
  return (
    <>
      <PageHeader
        title={text.title}
        meta={<ExampleDataTag />}
        actions={canManageScenarios ? <ManageLinks /> : null}
      />
      {state.status === 'loading' ? <AssessmentsTableBones /> : <LoadError onRetry={reload} />}
    </>
  )
}
