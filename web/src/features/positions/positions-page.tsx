import { useMemo, useState } from 'react'
import { interpolate, normalize, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button } from '../../ui/button.js'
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
  createEntry,
  type EntryKind,
  loadCatalog,
  orderSeniorities,
  type PositionEntry,
  renameEntry,
  type SeniorityEntry,
} from './api.js'
import { positionsMessages } from './messages.js'
import { NameForm } from './name-form.js'

const t = positionsMessages

export const catalogTabs = ['positions', 'seniorities', 'archived'] as const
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
  if (tab === 'archived') return t.summary.archived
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

const column = dataColumns<Row>()

function columnsOf(tab: CatalogTab, rows: readonly Row[], busy: boolean, actions: CatalogActions) {
  const nameLabel =
    tab === 'positions' ? t.columns.position : tab === 'seniorities' ? t.columns.seniority : t.columns.name
  const ids = rows.map((row) => row.id)
  const named = (template: string, row: Row) => interpolate(template, { name: row.name })
  return column.columns([
    column.accessor((row) => `${row.name} ${row.level ?? ''}`, {
      id: 'name',
      header: nameLabel,
      sortFn: byText,
      meta: { label: nameLabel },
      cell: ({ row }) => (
        <span className="po-name">
          <b>{row.original.name}</b>
          {row.original.level ? (
            <span className="e-muted"> {interpolate(t.level, { level: row.original.level })}</span>
          ) : null}
        </span>
      ),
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
            cell: ({ row }) => <span className="po-uses e-muted">{row.original.uses}</span>,
          }),
        ]
      : []),
    column.display({
      id: 'actions',
      header: t.columns.actions,
      meta: { label: t.columns.actions },
      cell: ({ row: { original: row } }) =>
        tab === 'archived' ? (
          <span className="po-actions">
            <Button
              size="sm"
              variant="tertiary"
              disabled={busy}
              aria-label={named(t.actions.restoreNamed, row)}
              onClick={() => void actions.archive(row, false)}
            >
              {t.actions.restore}
            </Button>
          </span>
        ) : (
          <span className="po-actions">
            {tab === 'seniorities' ? (
              <>
                <Button
                  size="sm"
                  variant="tertiary"
                  disabled={busy || ids[0] === row.id}
                  aria-label={named(t.actions.upNamed, row)}
                  onClick={() => actions.order(moved(ids, row.id, -1))}
                >
                  {t.actions.up}
                </Button>
                <Button
                  size="sm"
                  variant="tertiary"
                  disabled={busy || ids.at(-1) === row.id}
                  aria-label={named(t.actions.downNamed, row)}
                  onClick={() => actions.order(moved(ids, row.id, 1))}
                >
                  {t.actions.down}
                </Button>
              </>
            ) : null}
            <Button
              size="sm"
              variant="tertiary"
              disabled={busy}
              aria-label={named(t.actions.renameNamed, row)}
              onClick={() => actions.rename(row)}
            >
              {t.actions.rename}
            </Button>
            <ArchiveButton row={row} busy={busy} onArchive={() => actions.archive(row, true)} />
          </span>
        ),
    }),
  ])
}

export function CatalogView({
  catalog,
  busy = false,
  failed = false,
  onCreate,
  actions,
}: {
  catalog: Catalog
  busy?: boolean
  failed?: boolean
  onCreate: (kind: EntryKind) => void
  actions: CatalogActions
}) {
  const [tab, setTab] = useUrlChoice('tab', catalogTabs, 'positions')
  const [query, setQuery] = useUrlValue('q')
  const all = useMemo(() => rowsOf(catalog, tab), [catalog, tab])
  const searchable = tab !== 'seniorities'
  const rows = useMemo(() => (searchable ? searchRows(all, query) : all), [all, query, searchable])
  const kind: EntryKind = tab === 'seniorities' ? 'seniority' : 'position'
  return (
    <div className="po">
      <ModelHead
        title={t.title}
        summary={summaryOf(catalog, tab)}
        actions={
          tab === 'archived' ? null : (
            <Button variant="primary" onClick={() => onCreate(kind)}>
              {t.dialog[kind].create}
            </Button>
          )
        }
      />
      <FilterTabs
        label={t.tabs.label}
        tabs={catalogTabs.map((id) => ({ id, label: t.tabs[id], count: rowsOf(catalog, id).length }))}
        value={tab}
        onChange={setTab}
      />
      {searchable && all.length > 0 ? (
        <SearchField
          label={t.search[tab === 'archived' ? 'archived' : 'positions']}
          value={query}
          onChange={setQuery}
        />
      ) : null}
      {failed ? (
        <p className="e-field-error" role="alert">
          {t.actions.failed}
        </p>
      ) : null}
      <DataTable
        key={tab}
        className="po-table e-stack"
        columns={columnsOf(tab, all, busy, actions)}
        rows={rows}
        rowId={(row) => row.id}
        initialSorting={tab === 'seniorities' ? [] : [{ id: 'name', desc: false }]}
        pageSize={50}
        empty={
          <TableEmpty title={searchable && query ? interpolate(t.empty.search, { query }) : t.empty[tab]} />
        }
      />
    </div>
  )
}

type Editing = { kind: EntryKind; row: Row | null }

export function PositionsPage() {
  const { resource, reload } = useReloadable(() => loadCatalog)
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
          {(catalog) => (
            <CatalogView
              catalog={catalog}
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
        className="po-dialog"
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
