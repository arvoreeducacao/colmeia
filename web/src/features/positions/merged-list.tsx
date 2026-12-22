import { WarningCircle } from '@phosphor-icons/react'
import { useCallback, useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { byNumber, byText, DataTable, dataColumns, TableEmpty } from '../../ui/data-table.js'
import { Dialog } from '../../ui/dialog.js'
import { loadUndoPreview, MergeChanged, type MergeRecord, type UndoPreview, undoMerge } from './api.js'
import { joinNames, memberLabel } from './merge-words.js'
import { positionsMessages } from './messages.js'

const t = positionsMessages
const column = dataColumns<MergeRecord>()

const dayOf = (at: string) => formatCalendarDate(at.slice(0, 10), 'long')

export function UndoView({
  preview,
  busy,
  problem,
  onConfirm,
  onClose,
}: {
  preview: UndoPreview
  busy: boolean
  problem: string | null
  onConfirm: () => void
  onClose: () => void
}) {
  const lines = [
    { label: t.undo.accessGains, items: preview.access.gains },
    { label: t.undo.accessLosses, items: preview.access.losses },
    { label: t.undo.trackGains, items: preview.tracks.gains },
    { label: t.undo.trackLosses, items: preview.tracks.losses },
  ].filter((group) => group.items.length > 0)
  return (
    <div className="pos-form">
      <section className="pos-undo">
        <h3>{t.undo.back}</h3>
        <ul>
          <li>{t.undo.names}</li>
          <li>
            {interpolate(plural(preview.returning.length, t.undo.returning), {
              names: joinNames(preview.returning.map((person) => person.name)),
            })}
          </li>
          {preview.separated > 0 ? <li>{plural(preview.separated, t.undo.separated)}</li> : null}
        </ul>
        {lines.length > 0 ? (
          <dl className="pos-effects">
            {lines.map((group) => (
              <div key={group.label}>
                <dt>{group.label}</dt>
                {group.items.map((line) => (
                  <dd key={line.names.join()}>
                    {interpolate(plural(line.people, t.undo.line), { names: joinNames(line.names) })}
                  </dd>
                ))}
              </div>
            ))}
          </dl>
        ) : null}
      </section>
      <section className="pos-undo">
        <h3>{t.undo.notBack}</h3>
        <ul>
          <li>{t.undo.accessDone}</li>
          <li>{t.undo.tracksDone}</li>
          <li>{t.undo.newcomers}</li>
          {preview.staying > 0 ? <li>{plural(preview.staying, t.undo.staying)}</li> : null}
          {preview.keepsPackage ? <li>{t.undo.keepsPackage}</li> : null}
        </ul>
      </section>
      {problem ? (
        <p className="e-field-error" role="alert">
          <WarningCircle weight="fill" aria-hidden="true" />
          {problem}
        </p>
      ) : null}
      <div className="pos-form-actions">
        <Button variant="quiet" disabled={busy} onClick={onClose}>
          {t.undo.cancel}
        </Button>
        <Button variant="primary" disabled={busy} onClick={onConfirm}>
          {busy ? t.undo.busy : t.undo.confirm}
        </Button>
      </div>
    </div>
  )
}

function UndoBody({
  mergeId,
  onDone,
  onClose,
}: {
  mergeId: string
  onDone: () => void
  onClose: () => void
}) {
  const [round, setRound] = useState(0)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const load = useCallback(
    (signal: AbortSignal) => loadUndoPreview(mergeId, signal).then((preview) => ({ preview, round })),
    [mergeId, round],
  )
  const resource = useResource(load)
  if (resource.status === 'loading') return <p className="e-muted">{t.undo.loading}</p>
  if (resource.status === 'error') return <p className="e-field-error">{t.undo.loadFailed}</p>
  const { preview } = resource.data
  const confirm = async () => {
    setBusy(true)
    setProblem(null)
    try {
      await undoMerge(mergeId, preview.key)
      onDone()
    } catch (error) {
      const changed = error instanceof MergeChanged
      setProblem(changed ? t.undo.changed : t.undo.failed)
      if (changed) setRound((current) => current + 1)
      setBusy(false)
    }
  }
  return (
    <UndoView
      preview={preview}
      busy={busy}
      problem={problem}
      onConfirm={() => void confirm()}
      onClose={onClose}
    />
  )
}

const columnsFor = (onUndo: (merge: MergeRecord) => void) =>
  column.columns([
    column.accessor((row) => row.title, {
      id: 'kept',
      header: t.columns.kept,
      sortFn: byText,
      meta: { label: t.columns.kept },
      cell: ({ row }) => <b>{row.original.title}</b>,
    }),
    column.accessor((row) => joinNames(row.members.map(memberLabel)), {
      id: 'left',
      header: t.columns.left,
      sortFn: byText,
      meta: { label: t.columns.left },
      cell: ({ row }) => (
        <ul className="pos-before">
          {row.original.members.map((member) => (
            <li key={memberLabel(member)}>{memberLabel(member)}</li>
          ))}
        </ul>
      ),
    }),
    column.accessor((row) => row.people, {
      id: 'people',
      header: t.columns.people,
      sortFn: byNumber,
      meta: { label: t.columns.people, numeric: true },
    }),
    column.accessor((row) => row.at, {
      id: 'by',
      header: t.columns.by,
      sortFn: byText,
      meta: { label: t.columns.by },
      cell: ({ row }) => [row.original.by, dayOf(row.original.at)].filter(Boolean).join(', '),
    }),
    column.display({
      id: 'actions',
      header: t.columns.actions,
      meta: { label: t.columns.actions },
      cell: ({ row: { original: merge } }) => (
        <span className="pos-actions">
          {merge.undone ? (
            <span className="e-muted">
              {interpolate(merge.undone.by ? t.undo.doneBy : t.undo.done, {
                name: merge.undone.by ?? '',
                date: dayOf(merge.undone.at),
              })}
            </span>
          ) : merge.covered ? (
            <span className="e-muted">{t.undo.covered}</span>
          ) : (
            <Button
              size="sm"
              variant="tertiary"
              aria-label={interpolate(t.undo.openNamed, { name: merge.title })}
              onClick={() => onUndo(merge)}
            >
              {t.undo.open}
            </Button>
          )}
        </span>
      ),
    }),
  ])

export function MergedList({ merges, onUndone }: { merges: MergeRecord[]; onUndone: () => void }) {
  const [undoing, setUndoing] = useState<MergeRecord | null>(null)
  const close = () => setUndoing(null)
  return (
    <>
      <DataTable
        className="pos-table e-stack"
        columns={columnsFor(setUndoing)}
        rows={merges}
        rowId={(row) => row.id}
        pageSize={50}
        empty={<TableEmpty title={t.empty.merged} />}
      />
      <Dialog open={undoing !== null} onClose={close} title={t.undo.title} className="pos-dialog">
        {undoing ? (
          <UndoBody
            mergeId={undoing.id}
            onDone={() => {
              close()
              onUndone()
            }}
            onClose={close}
          />
        ) : null}
      </Dialog>
    </>
  )
}
