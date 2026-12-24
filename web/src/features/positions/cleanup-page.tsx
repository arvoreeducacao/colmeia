import { CaretRight, WarningCircle } from '@phosphor-icons/react'
import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { interpolate, plural } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import { byText, DataTable, dataColumns, TableEmpty } from '../../ui/data-table.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { SearchField } from '../../ui/search-field.js'
import { useReloadable } from '../time/use-reloadable.js'
import {
  type CatalogOptions,
  type CleanupGroup,
  loadCatalogOptions,
  loadCleanup,
  type MergeInput,
  mergePositions,
} from './api.js'
import {
  applyCleanup,
  chooseLink,
  cleanupSummary,
  type SeniorityDrafts,
  searchGroups,
  seniorityFor,
} from './cleanup-words.js'
import { memberLabel } from './merge-words.js'
import { positionsMessages } from './messages.js'
import { SeniorityField } from './pick-fields.js'

const t = positionsMessages.cleanup
const column = dataColumns<CleanupGroup>()

type Running = { step: number; count: number }
type Outcome = { done: number; missed: number }

type Desk = {
  seniorities: CatalogOptions['seniorities']
  drafts: SeniorityDrafts
  left: ReadonlySet<string>
  problems: Record<string, string>
  busy: boolean
  pick: (positionId: string, on: boolean) => void
  draft: (memberId: string, value: string | null) => void
  apply: (groups: readonly CleanupGroup[]) => void
}

const DeskContext = createContext<Desk | null>(null)
const useDesk = () => useContext(DeskContext) as Desk

function KeptCell({ group }: { group: CleanupGroup }) {
  const { busy, left, problems, pick } = useDesk()
  const problem = problems[group.positionId]
  if (group.choice)
    return (
      <span className="pos-choice pos-unpicked">
        <b>{group.title}</b>
        <small>{t.choices[group.choice]}</small>
      </span>
    )
  return (
    <span className="pos-kept">
      <Checkbox
        aria-label={interpolate(t.pickNamed, { name: group.title })}
        checked={!left.has(group.positionId)}
        disabled={busy}
        onChange={(on) => pick(group.positionId, on)}
      >
        <b>{group.title}</b>
      </Checkbox>
      {problem ? (
        <span className="e-field-error" role="alert">
          <WarningCircle weight="fill" aria-hidden="true" />
          {problem}
        </span>
      ) : null}
    </span>
  )
}

function TodayCell({ group }: { group: CleanupGroup }) {
  const { seniorities, drafts, draft } = useDesk()
  return (
    <ul className="pos-rows pos-today">
      {group.members.map((member) => (
        <li key={member.id}>
          <span className="pos-choice">
            <span>{memberLabel(member)}</span>
            <small>{plural(member.people, positionsMessages.merge.people)}</small>
          </span>
          {group.choice ? (
            <span className="e-muted">
              {seniorities.find((item) => item.id === member.seniorityId)?.name ??
                positionsMessages.pick.noSeniority}
            </span>
          ) : (
            <SeniorityField
              label={interpolate(t.seniorityOf, { name: memberLabel(member) })}
              hideLabel
              hint=""
              placeholder={positionsMessages.pick.noSeniority}
              seniorities={seniorities}
              value={seniorityFor(member, drafts)}
              onChange={(value) => draft(member.id, value)}
            />
          )}
        </li>
      ))}
    </ul>
  )
}

function ActionCell({ group }: { group: CleanupGroup }) {
  const { busy, apply } = useDesk()
  return (
    <span className="pos-actions">
      {group.choice ? (
        <ButtonLink
          size="sm"
          variant="tertiary"
          to={chooseLink(group)}
          aria-label={interpolate(t.chooseNamed, { name: group.title })}
        >
          {t.choose}
        </ButtonLink>
      ) : (
        <Button
          size="sm"
          variant="tertiary"
          disabled={busy}
          aria-label={interpolate(t.applyNamed, { name: group.title })}
          onClick={() => apply([group])}
        >
          {t.apply}
        </Button>
      )}
    </span>
  )
}

const columns = column.columns([
  column.accessor((group) => group.title, {
    id: 'kept',
    header: t.columns.kept,
    sortFn: byText,
    meta: { label: t.columns.kept },
    cell: ({ row }) => <KeptCell group={row.original} />,
  }),
  column.accessor((group) => group.members.map(memberLabel).join(' '), {
    id: 'today',
    header: t.columns.today,
    sortFn: byText,
    meta: { label: t.columns.today },
    cell: ({ row }) => <TodayCell group={row.original} />,
  }),
  column.display({
    id: 'actions',
    header: t.columns.actions,
    meta: { label: t.columns.actions },
    cell: ({ row }) => <ActionCell group={row.original} />,
  }),
])

export function CleanupView({
  groups,
  seniorities,
  save,
  onApplied,
}: {
  groups: CleanupGroup[]
  seniorities: CatalogOptions['seniorities']
  save: (input: MergeInput) => Promise<unknown>
  onApplied: () => void
}) {
  const [drafts, setDrafts] = useState<SeniorityDrafts>({})
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set())
  const [problems, setProblems] = useState<Record<string, string>>({})
  const [running, setRunning] = useState<Running | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [asking, setAsking] = useState(false)
  const [query, setQuery] = useState('')
  const rows = useMemo(() => searchGroups(groups, query), [groups, query])
  const able = groups.filter((group) => group.choice === null)
  const picked = able.filter((group) => !left.has(group.positionId))
  const busy = running !== null

  const pick = (positionId: string, on: boolean) =>
    setLeft((current) => {
      const next = new Set(current)
      if (on) next.delete(positionId)
      else next.add(positionId)
      return next
    })
  const apply = async (chosen: readonly CleanupGroup[]) => {
    if (busy) return
    setAsking(false)
    setOutcome(null)
    setProblems({})
    setRunning({ step: 1, count: chosen.length })
    const found = await applyCleanup(chosen, drafts, save, (step) =>
      setRunning({ step, count: chosen.length }),
    )
    const missed = Object.keys(found).length
    setProblems(found)
    setOutcome({ done: chosen.length - missed, missed })
    setRunning(null)
    onApplied()
  }

  return (
    <div className="pos">
      <ModelHead
        title={t.heading}
        summary={groups.length > 0 ? cleanupSummary(groups, drafts) : undefined}
        actions={
          picked.length > 0 || running ? (
            <ConfirmPopover
              open={asking}
              onOpenChange={setAsking}
              trigger={
                <Button variant="primary" disabled={busy}>
                  {running
                    ? interpolate(t.applying, { step: running.step, count: running.count })
                    : plural(picked.length, t.applyPicked)}
                </Button>
              }
              title={plural(picked.length, t.confirmTitle)}
              text={`${cleanupSummary(picked, drafts)} ${t.confirmText}`}
              confirmLabel={t.apply}
              cancelLabel={t.cancel}
              onConfirm={() => void apply(picked)}
            />
          ) : null
        }
      />
      {outcome ? (
        <div className="pos-picked" role="status">
          <span>
            {[plural(outcome.done, t.done), plural(outcome.missed, t.missed)].filter(Boolean).join(' ')}
          </span>
          {outcome.done > 0 ? (
            <ButtonLink size="sm" to="/settings/positions?tab=merged">
              {t.seeMerged}
            </ButtonLink>
          ) : null}
        </div>
      ) : null}
      {groups.length > 0 ? (
        <div className="pos-bar">
          <SearchField label={t.search} value={query} onChange={setQuery} />
          {able.length > 0 ? (
            <Button
              size="sm"
              variant="tertiary"
              disabled={busy}
              onClick={() => setLeft(new Set(picked.length > 0 ? able.map((group) => group.positionId) : []))}
            >
              {picked.length > 0 ? t.clear : t.pickAll}
            </Button>
          ) : null}
        </div>
      ) : null}
      <DeskContext.Provider
        value={{
          seniorities,
          drafts,
          left,
          problems,
          busy,
          pick,
          draft: (memberId, value) => setDrafts((current) => ({ ...current, [memberId]: value })),
          apply: (chosen) => void apply(chosen),
        }}
      >
        <DataTable
          className="pos-table pos-cleanup e-stack"
          columns={columns}
          rows={rows}
          rowId={(group) => group.positionId}
          pageSize={50}
          empty={<TableEmpty title={query ? interpolate(t.emptySearch, { query }) : t.empty} />}
        />
      </DeskContext.Provider>
    </div>
  )
}

export function CleanupPage() {
  const { resource, reload } = useReloadable(
    () => (signal: AbortSignal) => Promise.all([loadCleanup(signal), loadCatalogOptions(signal)]),
  )
  useEffect(() => {
    document.title = pageTitle(t.title)
  }, [])
  return (
    <>
      <header className="e-top">
        <nav aria-label={positionsMessages.merge.crumb} className="rc-crumb">
          <Link className="rc-crumb-link" to="/settings/positions">
            {positionsMessages.title}
          </Link>
          <CaretRight aria-hidden="true" />
          <span aria-current="page">{t.title}</span>
        </nav>
      </header>
      <div className="e-body">
        <ResourceView
          resource={resource}
          loading={t.loading}
          shape="table"
          heading
          filters
          columns={3}
          error={positionsMessages.failure}
        >
          {([groups, options]) => (
            <CleanupView
              groups={groups}
              seniorities={options.seniorities}
              save={mergePositions}
              onApplied={reload}
            />
          )}
        </ResourceView>
      </div>
    </>
  )
}
