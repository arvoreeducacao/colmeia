import { createContext, useContext, useMemo, useState } from 'react'
import { interpolate, normalize, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { Card, CardAction, CardDescription, CardHeader, CardTitle } from '../../ui/card.js'
import { Checkbox } from '../../ui/checkbox.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import { byNumber, byText, DataTable, dataColumns, TableEmpty } from '../../ui/data-table.js'
import { Dialog } from '../../ui/dialog.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { useUrlChoice, useUrlValue } from '../../ui/list-link.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { SearchField } from '../../ui/search-field.js'
import { messages as settings } from '../settings/messages.js'
import { SettingsTabs } from '../settings/settings-tabs.js'
import { useReloadable } from '../time/use-reloadable.js'
import {
  archiveEntry,
  type Catalog,
  type CleanupGroup,
  createEntry,
  type EntryKind,
  loadCatalog,
  loadCleanup,
  loadMerges,
  type MergeRecord,
  orderSeniorities,
  type PositionEntry,
  renameEntry,
  type SeniorityEntry,
} from './api.js'
import { mixedNames } from './cleanup-words.js'
import { memberLabel } from './merge-words.js'
import { MergedList } from './merged-list.js'
import { positionsMessages } from './messages.js'
import { NameForm } from './name-form.js'

const t = positionsMessages

export const catalogTabs = ['positions', 'seniorities', 'archived', 'merged'] as const
export type CatalogTab = (typeof catalogTabs)[number]

export type Row = {
  kind: EntryKind
  id: string
  name: string
  level: string | null
  people: number
  uses: string
}

export function usesOf({ systems, tracks }: Pick<PositionEntry, 'systems' | 'tracks'>): string {
  return [plural(systems, t.uses.systems), plural(tracks, t.uses.tracks)].filter(Boolean).join(', ')
}

const positionRow = (entry: PositionEntry): Row => ({
  kind: 'position',
  id: entry.id,
  name: entry.title,
  level: entry.level,
  people: entry.people,
  uses: usesOf(entry),
})

const seniorityRow = (entry: SeniorityEntry): Row => ({
  kind: 'seniority',
  id: entry.id,
  name: entry.name,
  level: null,
  people: entry.people,
  uses: '',
})

export function rowsOf(catalog: Catalog, tab: CatalogTab): Row[] {
  if (tab === 'merged') return []
  const archived = tab === 'archived'
  return [
    ...(tab === 'seniorities'
      ? []
      : catalog.positions.filter((entry) => entry.archived === archived).map(positionRow)),
    ...(tab === 'positions'
      ? []
      : catalog.seniorities.filter((entry) => entry.archived === archived).map(seniorityRow)),
  ]
}

export function searchRows(rows: readonly Row[], query: string): Row[] {
  const words = normalize(query).split(/\s+/).filter(Boolean)
  return rows.filter((row) => {
    const text = normalize(`${row.name} ${row.level ?? ''}`)
    return words.every((word) => text.includes(word))
  })
}

export function moved(ids: readonly string[], id: string, step: 1 | -1): string[] {
  const from = ids.indexOf(id)
  const to = from + step
  if (from < 0 || to < 0 || to >= ids.length) return [...ids]
  const next = [...ids]
  next.splice(from, 1)
  next.splice(to, 0, id)
  return next
}

export function summaryOf(catalog: Catalog, tab: CatalogTab): string {
  if (tab === 'archived' || tab === 'merged') return t.summary[tab]
  const rows = rowsOf(catalog, tab)
  if (tab === 'seniorities') return plural(rows.length, t.summary.seniorities)
  const people = rows.reduce((sum, row) => sum + row.people, 0)
  return `${plural(rows.length, t.summary.positions)} ${plural(people, t.summary.people)}`
}

function ArchiveButton({
  row,
  busy,
  onArchive,
}: {
  row: Row
  busy: boolean
  onArchive: () => Promise<boolean>
}) {
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState(false)
  return (
    <ConfirmPopover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        setFailed(false)
      }}
      trigger={
        <Button
          size="sm"
          variant="tertiary"
          disabled={busy}
          aria-label={interpolate(t.actions.archiveNamed, { name: row.name })}
        >
          {t.actions.archive}
        </Button>
      }
      title={interpolate(t.archive.title, { name: row.name })}
      text={row.people > 0 ? plural(row.people, t.archive.used) : t.archive.unused}
      confirmLabel={t.actions.archive}
      cancelLabel={t.archive.cancel}
      busy={busy}
      error={failed ? t.actions.failed : null}
      onConfirm={() => {
        void onArchive().then((done) => {
          setFailed(!done)
          if (done) setOpen(false)
        })
      }}
    />
  )
}

export type CatalogActions = {
  rename: (row: Row) => void
  archive: (row: Row, archived: boolean) => Promise<boolean>
  order: (ids: string[]) => void
}

export const mergeLink = (ids: Iterable<string>) =>
  `/settings/positions/merge?${new URLSearchParams([...ids].map((id) => ['id', id]))}`

type List = {
  tab: CatalogTab
  order: readonly string[]
  busy: boolean
  picked: ReadonlySet<string>
  pick: (id: string, on: boolean) => void
  actions: CatalogActions
}

const ListContext = createContext<List | null>(null)
const useList = () => useContext(ListContext) as List

function NameCell({ row }: { row: Row }) {
  const { tab, picked, pick } = useList()
  const name = (
    <span className="pos-name">
      <b>{row.name}</b>
      {row.level ? <span className="e-muted"> {interpolate(t.level, { level: row.level })}</span> : null}
    </span>
  )
  if (tab !== 'positions') return name
  return (
    <Checkbox
      aria-label={interpolate(t.actions.pickNamed, {
        name: memberLabel({ title: row.name, level: row.level }),
      })}
      checked={picked.has(row.id)}
      onChange={(on) => pick(row.id, on)}
    >
      {name}
    </Checkbox>
  )
}

function RowActions({ row }: { row: Row }) {
  const { tab, order, busy, actions } = useList()
  const named = (template: string) => interpolate(template, { name: row.name })
  return tab === 'archived' ? (
    <span className="pos-actions">
      <Button
        size="sm"
        variant="tertiary"
        disabled={busy}
        aria-label={named(t.actions.restoreNamed)}
        onClick={() => void actions.archive(row, false)}
      >
        {t.actions.restore}
      </Button>
    </span>
  ) : (
    <span className="pos-actions">
      {tab === 'seniorities' ? (
        <>
          <Button
            size="sm"
            variant="tertiary"
            disabled={busy || order[0] === row.id}
            aria-label={named(t.actions.upNamed)}
            onClick={() => actions.order(moved(order, row.id, -1))}
          >
            {t.actions.up}
          </Button>
          <Button
            size="sm"
            variant="tertiary"
            disabled={busy || order.at(-1) === row.id}
            aria-label={named(t.actions.downNamed)}
            onClick={() => actions.order(moved(order, row.id, 1))}
          >
            {t.actions.down}
          </Button>
        </>
      ) : null}
      <Button
        size="sm"
        variant="tertiary"
        disabled={busy}
        aria-label={named(t.actions.renameNamed)}
        onClick={() => actions.rename(row)}
      >
        {t.actions.rename}
      </Button>
      <ArchiveButton row={row} busy={busy} onArchive={() => actions.archive(row, true)} />
    </span>
  )
}

const column = dataColumns<Row>()

function columnsOf(tab: CatalogTab) {
  const nameLabel =
    tab === 'positions' ? t.columns.position : tab === 'seniorities' ? t.columns.seniority : t.columns.name
  return column.columns([
    column.accessor((row) => `${row.name} ${row.level ?? ''}`, {
      id: 'name',
      header: nameLabel,
      sortFn: byText,
      meta: { label: nameLabel },
      cell: ({ row }) => <NameCell row={row.original} />,
    }),
    ...(tab === 'archived'
      ? [
          column.accessor((row) => t.kinds[row.kind], {
            id: 'kind',
            header: t.columns.kind,
            sortFn: byText,
            meta: { label: t.columns.kind },
          }),
        ]
      : []),
    column.accessor((row) => row.people, {
      id: 'people',
      header: t.columns.people,
      sortFn: byNumber,
      meta: { label: t.columns.people, numeric: true },
    }),
    ...(tab === 'positions'
      ? [
          column.accessor((row) => row.uses, {
            id: 'uses',
            header: t.columns.uses,
            sortFn: byText,
            meta: { label: t.columns.uses },
            cell: ({ row }) => <span className="pos-uses e-muted">{row.original.uses}</span>,
          }),
        ]
      : []),
    column.display({
      id: 'actions',
      header: t.columns.actions,
      meta: { label: t.columns.actions },
      cell: ({ row }) => <RowActions row={row.original} />,
    }),
  ])
}

function CleanupCard({ groups }: { groups: readonly CleanupGroup[] }) {
  const { count, names, more } = mixedNames(groups)
  if (count === 0) return null
  return (
    <Card className="pos-cleanup-card">
      <CardHeader>
        <CardTitle>{plural(count, t.cleanup.mixed)}</CardTitle>
        <CardDescription>{interpolate(plural(more, t.cleanup.more), { names })}</CardDescription>
        <CardAction>
          <ButtonLink to="/settings/positions/cleanup">{t.cleanup.review}</ButtonLink>
        </CardAction>
      </CardHeader>
    </Card>
  )
}

export function CatalogView({
  catalog,
  cleanup = [],
  merges = [],
  busy = false,
  failed = false,
  onCreate,
  onUndone = () => undefined,
  actions,
}: {
  catalog: Catalog
  cleanup?: CleanupGroup[]
  merges?: MergeRecord[]
  busy?: boolean
  failed?: boolean
  onCreate: (kind: EntryKind) => void
  onUndone?: () => void
  actions: CatalogActions
}) {
  const [tab, setTab] = useUrlChoice('tab', catalogTabs, 'positions')
  const [query, setQuery] = useUrlValue('q')
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const all = useMemo(() => rowsOf(catalog, tab), [catalog, tab])
  const searchable = tab === 'positions' || tab === 'archived'
  const chosen = tab === 'positions' ? all.filter((row) => picked.has(row.id)).map((row) => row.id) : []
  const toggle = (id: string, on: boolean) =>
    setPicked((current) => {
      const next = new Set(current)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  const rows = useMemo(() => (searchable ? searchRows(all, query) : all), [all, query, searchable])
  const columns = useMemo(() => columnsOf(tab), [tab])
  const kind: EntryKind = tab === 'seniorities' ? 'seniority' : 'position'
  return (
    <div className="pos">
      <ModelHead
        title={t.title}
        summary={summaryOf(catalog, tab)}
        actions={
          tab === 'archived' || tab === 'merged' ? null : (
            <Button variant="primary" onClick={() => onCreate(kind)}>
              {t.dialog[kind].create}
            </Button>
          )
        }
      />
      {tab === 'positions' ? <CleanupCard groups={cleanup} /> : null}
      <FilterTabs
        label={t.tabs.label}
        tabs={catalogTabs.map((id) => ({
          id,
          label: t.tabs[id],
          count:
            id === 'merged' ? merges.filter((merge) => !merge.undone).length : rowsOf(catalog, id).length,
        }))}
        value={tab}
        onChange={setTab}
      />
      {searchable && all.length > 0 ? (
        <div className="pos-bar">
          <SearchField
            label={t.search[tab === 'archived' ? 'archived' : 'positions']}
            value={query}
            onChange={setQuery}
          />
          {chosen.length > 0 ? (
            <div className="pos-picked" role="status">
              <span className="e-muted">
                {chosen.length === 1 ? t.pickAnother : plural(chosen.length, t.picked)}
              </span>
              <Button size="sm" variant="tertiary" onClick={() => setPicked(new Set())}>
                {t.actions.clear}
              </Button>
              {chosen.length > 1 ? (
                <ButtonLink size="sm" to={mergeLink(chosen)}>
                  {t.actions.merge}
                </ButtonLink>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
      {failed ? (
        <p className="e-field-error" role="alert">
          {t.actions.failed}
        </p>
      ) : null}
      {tab === 'merged' ? (
        <MergedList merges={merges} onUndone={onUndone} />
      ) : (
        <ListContext.Provider
          value={{ tab, order: all.map((row) => row.id), busy, picked, pick: toggle, actions }}
        >
          <DataTable
            key={tab}
            className="pos-table e-stack"
            columns={columns}
            rows={rows}
            rowId={(row) => row.id}
            rowClassName={(row) => (picked.has(row.id) ? 'pos-on' : undefined)}
            initialSorting={tab === 'seniorities' ? [] : [{ id: 'name', desc: false }]}
            pageSize={50}
            empty={
              <TableEmpty
                title={searchable && query ? interpolate(t.empty.search, { query }) : t.empty[tab]}
              />
            }
          />
        </ListContext.Provider>
      )}
    </div>
  )
}

type Editing = { kind: EntryKind; row: Row | null }

export function PositionsPage() {
  const { resource, reload } = useReloadable(
    () => (signal: AbortSignal) =>
      Promise.all([loadCatalog(signal), loadMerges(signal), loadCleanup(signal)]),
  )
  const [editing, setEditing] = useState<Editing | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const run = async (work: () => Promise<void>): Promise<boolean> => {
    setBusy(true)
    setFailed(false)
    try {
      await work()
      return true
    } catch {
      return false
    } finally {
      setBusy(false)
      reload()
    }
  }
  const quietly = (work: () => Promise<void>) => void run(work).then((done) => setFailed(!done))
  return (
    <>
      <PageHeader title={settings.title} />
      <SettingsTabs />
      <div className="e-body">
        <ResourceView resource={resource} loading={t.loading} shape="table" error={t.failure}>
          {([catalog, merges, cleanup]) => (
            <CatalogView
              catalog={catalog}
              cleanup={cleanup}
              merges={merges}
              onUndone={reload}
              busy={busy}
              failed={failed}
              onCreate={(kind) => setEditing({ kind, row: null })}
              actions={{
                rename: (row) => setEditing({ kind: row.kind, row }),
                archive: async (row, archived) => {
                  const done = await run(() => archiveEntry(row.kind, row.id, archived))
                  if (!archived) setFailed(!done)
                  return done
                },
                order: (ids) => quietly(() => orderSeniorities(ids)),
              }}
            />
          )}
        </ResourceView>
      </div>
      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing ? t.dialog[editing.kind][editing.row ? 'rename' : 'create'] : ''}
        className="pos-dialog"
      >
        {editing ? (
          <NameForm
            kind={editing.kind}
            name={editing.row?.name ?? null}
            save={async (name) => {
              if (editing.row) await renameEntry(editing.kind, editing.row.id, name)
              else await createEntry(editing.kind, name)
              reload()
            }}
            onClose={() => setEditing(null)}
          />
        ) : null}
      </Dialog>
    </>
  )
}
