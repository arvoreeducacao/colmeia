import { ChartBar, Exam, NotePencil, Phone, Question, TerminalWindow, Wrench } from '@phosphor-icons/react'
import { type ComponentType, useCallback, useMemo, useState } from 'react'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { AiMarkIcon } from '../../ui/ai.js'
import { byNumber, byText, DataTable, dataColumns } from '../../ui/data-table.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterBar } from '../../ui/filter-bar.js'
import { ListEmpty } from '../../ui/list-empty.js'
import { matches } from '../../ui/listbox.js'
import { ModelHead } from '../../ui/model-head.js'
import { SearchField, SearchFieldBone } from '../../ui/search-field.js'
import { Select } from '../../ui/select.js'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import type { AssessmentRow } from './api/schemas.js'
import { CallBoardLink } from './call-nav.js'
import { ChallengesLink } from './challenges-page.js'
import { formatMoney, formatNumber, formatScore } from './format.js'
import { canWriteGuidance } from './guidance.js'
import { messages } from './messages.js'
import { ExampleDataTag, LoadError, useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'
import { WritingLibraryLink } from './writing-library-page.js'

const text = messages.assessments

export const assessmentsPageSize = 25

const kindIcons: Record<AssessmentRow['kind'], ComponentType<{ className?: string }>> = {
  ai_writing: AiMarkIcon,
  library_writing: NotePencil,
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

export type AssessmentFilter = { query: string; kind: AssessmentRow['kind'] | null }

export const noAssessmentFilter: AssessmentFilter = { query: '', kind: null }

export function filterAssessments(rows: readonly AssessmentRow[], filter: AssessmentFilter): AssessmentRow[] {
  return rows.filter(
    (row) =>
      (filter.kind === null || row.kind === filter.kind) &&
      matches([row.name, text.kinds[row.kind], ...row.openings].join(' '), filter.query),
  )
}

export function kindsIn(rows: readonly AssessmentRow[]): AssessmentRow['kind'][] {
  return [...new Set(rows.map((row) => row.kind))]
}

const column = dataColumns<AssessmentRow>()

export const assessmentColumns = column.columns([
  column.accessor('name', {
    id: 'assessment',
    header: text.columns.assessment,
    sortFn: byText,
    meta: { label: text.columns.assessment },
    cell: ({ row }) => {
      const KindIcon = kindIcons[row.original.kind]
      return (
        <span className="rc-assessment">
          <span
            className={row.original.kind === 'ai_writing' ? 'rc-assessment-icon is-ai' : 'rc-assessment-icon'}
            aria-hidden="true"
          >
            <KindIcon />
          </span>
          <span>
            <b className="rc-assessment-name">{row.original.name}</b>
            <small className="rc-assessment-meta">{assessmentSummary(row.original)}</small>
          </span>
        </span>
      )
    },
  }),
  column.accessor((row) => row.openings.join(', ') || undefined, {
    id: 'openings',
    header: text.columns.openings,
    sortFn: byText,
    sortUndefined: 'last',
    meta: { label: text.columns.openings },
    cell: ({ row }) => row.original.openings.join(', ') || <Missing />,
  }),
  column.accessor('takenLast30Days', {
    id: 'taken',
    header: text.columns.taken,
    sortFn: byNumber,
    meta: { label: text.columns.taken, numeric: true },
    cell: ({ row }) => formatNumber(row.original.takenLast30Days),
  }),
  column.accessor((row) => row.averageScore ?? undefined, {
    id: 'averageScore',
    header: text.columns.averageScore,
    sortFn: byNumber,
    sortUndefined: 'last',
    meta: { label: text.columns.averageScore, numeric: true },
    cell: ({ row }) =>
      row.original.averageScore === null ? <Missing /> : formatScore(row.original.averageScore),
  }),
  column.accessor((row) => row.aiCostCents ?? undefined, {
    id: 'aiCost',
    header: text.columns.aiCost,
    sortFn: byNumber,
    sortUndefined: 'last',
    meta: { label: text.columns.aiCost, numeric: true },
    cell: ({ row }) => aiCost(row.original.aiCostCents) ?? <Missing />,
  }),
  column.accessor((row) => (row.check === null ? text.notChecked : text.checks[row.check]), {
    id: 'check',
    header: text.columns.check,
    sortFn: byText,
    meta: { label: text.columns.check, help: { label: text.checkHelpLabel, text: text.checkHelp } },
    cell: ({ row }) => (
      <span className="rc-check-status">
        <StatusDot status={row.original.check === null ? 'idle' : checkStatus[row.original.check]} />
        {row.original.check === null ? text.notChecked : text.checks[row.original.check]}
      </span>
    ),
  }),
])

function AssessmentsToolbar({
  rows,
  filter,
  onFilter,
  count,
}: {
  rows: readonly AssessmentRow[]
  filter: AssessmentFilter
  onFilter: (filter: AssessmentFilter) => void
  count: number
}) {
  const filtering = filter.query.trim() !== '' || filter.kind !== null
  return (
    <FilterBar
      label={text.filters.label}
      count={plural(count, text.filters.count)}
      filtering={filtering}
      onClear={() => onFilter(noAssessmentFilter)}
      className="rc-assessments-toolbar"
    >
      <SearchField
        label={text.filters.search}
        value={filter.query}
        onChange={(query) => onFilter({ ...filter, query })}
      />
      <Select
        label={text.filters.kind}
        hideLabel
        size="sm"
        className="rc-assessments-kind"
        value={filter.kind ?? ''}
        options={[
          { value: '', label: text.filters.allKinds },
          ...kindsIn(rows).map((kind) => ({ value: kind, label: text.kinds[kind] })),
        ]}
        onChange={(kind) =>
          onFilter({ ...filter, kind: kind === '' ? null : (kind as AssessmentRow['kind']) })
        }
      />
    </FilterBar>
  )
}

const boneColumns = ['assessment', 'openings', 'taken', 'averageScore', 'aiCost', 'check'] as const
const assessmentBoneRows = ['first', 'second', 'third', 'fourth'] as const

export function AssessmentsTableBones() {
  return (
    <div className="e-body">
      <ModelHead eyebrow={messages.openings.eyebrow} title={text.title} pending />
      <SearchFieldBone />
      <div className="rc-assessments-loading" role="status" aria-busy="true">
        <span className="e-visually-hidden">{messages.loading}</span>
        <table className="e-tbl rc-assessments" aria-hidden="true">
          <thead>
            <tr>
              {boneColumns.map((column) => (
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
      <WritingLibraryLink />
      <CallBoardLink />
      <ChallengesLink />
    </>
  )
}

export function AssessmentsView({
  rows,
  canManageScenarios = false,
  initialFilter = noAssessmentFilter,
}: {
  rows: readonly AssessmentRow[]
  canManageScenarios?: boolean
  initialFilter?: AssessmentFilter
}) {
  const [filter, setFilter] = useState(initialFilter)
  const shown = useMemo(() => filterAssessments(rows, filter), [rows, filter])
  return (
    <>
      <PageHeader
        title={text.title}
        meta={<ExampleDataTag />}
        actions={canManageScenarios ? <ManageLinks /> : null}
      />
      <div className="e-body">
        <ModelHead
          eyebrow={messages.openings.eyebrow}
          title={text.title}
          summary={interpolate(text.summary.line, {
            total: plural(rows.length, text.summary.total),
            taken: plural(
              rows.reduce((sum, row) => sum + row.takenLast30Days, 0),
              text.summary.taken,
            ),
          })}
        />
        {rows.length === 0 ? (
          <EmptyState icon={Exam} title={text.empty.title} text={text.empty.text} />
        ) : (
          <>
            <AssessmentsToolbar rows={rows} filter={filter} onFilter={setFilter} count={shown.length} />
            {shown.length === 0 ? (
              <ListEmpty title={text.filters.none} onClear={() => setFilter(noAssessmentFilter)} />
            ) : (
              <DataTable
                className="rc-assessments"
                columns={assessmentColumns}
                rows={shown}
                rowId={(row) => row.id}
                pageSize={assessmentsPageSize}
              />
            )}
          </>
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
